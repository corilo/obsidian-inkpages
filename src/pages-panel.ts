// Pages panel (BOOX-style): slides in over the right half of the notebook
// (or the whole width), with three tabs:
//   • Pages   — rendered thumbnails (PDF page + template + ink), "go to page",
//               a ⋮ menu per page (rename, insert, duplicate, move, delete)
//   • Outline — the PDF's own table of contents, plus pages you titled
//   • Tags    — notebook tags and the pages / handwriting carrying each tag
//   • Bookmarks (v0.35) — bookmarked pages
//   • Search  (v0.35) — titles, typed text, tables and recognized handwriting
// Thumbnails are drawn lazily (only those scrolled into view, one at a time)
// and cached by the view, so a 300-page PDF opens instantly.

import { App, Menu, Modal, setIcon } from "obsidian";
import { Page } from "./model";

export interface OutlineEntry {
  title: string;
  pdfPage: number; // 1-based page of the source PDF; -1 = unknown
  level: number;
}

export interface PagesPanelHost {
  app: App;
  pages(): Page[];
  current(): number;
  thumbUrl(p: Page, width: number): Promise<string | null>;
  hasPdf(): boolean;
  pdfOutline(): Promise<OutlineEntry[]>;
  notebookTags(): string[];
  go(i: number): void;
  rename(i: number, title: string): void;
  insertAfter(i: number): void;
  duplicate(i: number): void;
  move(from: number, to: number): void;
  remove(i: number): void;
  openTag(tag: string): void;
  toggleBookmark(i: number): void;
  // pages whose text matches (titles, text boxes, tables, handwriting)
  search?(q: string): { index: number; where: string; snippet: string }[];
  onClosed(): void;
}

type Tab = "pages" | "outline" | "tags" | "bookmarks" | "search";

export class PagesPanel {
  el: HTMLElement;
  private body: HTMLElement;
  private tabBtns: Partial<Record<Tab, HTMLElement>> = {};
  private expandBtn: HTMLElement;
  private tab: Tab = "pages";
  private full = false;
  private cells: { cell: HTMLElement; img: HTMLImageElement; page: Page }[] = [];
  private observer: IntersectionObserver | null = null;
  private visible = new Set<number>();
  private queue: number[] = [];
  private working = false;
  private gen = 0;
  private gotoEl: HTMLElement | null = null;
  private shownCurrent = -1;

  constructor(parent: HTMLElement, private host: PagesPanelHost) {
    this.el = parent.createDiv({ cls: "ip-panel" });
    this.el.style.display = "none";
    // keep pen/finger input inside the panel away from the page underneath
    this.el.addEventListener("pointerdown", (e) => e.stopPropagation());

    const head = this.el.createDiv({ cls: "ip-panel-head" });
    const back = head.createEl("button", { cls: "ip-panel-back" });
    setIcon(back.createSpan({ cls: "ip-panel-ic" }), "arrow-left");
    back.createSpan({ text: "Back" });
    back.onclick = () => this.close();
    head.createDiv({ cls: "ip-panel-spacer" });
    this.expandBtn = head.createEl("button", { cls: "ip-panel-iconbtn" });
    this.expandBtn.onclick = () => this.setFull(!this.full);
    this.setFull(false);

    const tabs = this.el.createDiv({ cls: "ip-panel-tabs" });
    const tab = (t: Tab, icon: string, label: string) => {
      const b = tabs.createEl("button", { cls: "ip-panel-tab" });
      setIcon(b, icon);
      b.setAttr("aria-label", label);
      b.onclick = () => this.show(t);
      this.tabBtns[t] = b;
    };
    tab("pages", "layout-grid", "Pages");
    tab("outline", "list-tree", "Outline");
    tab("tags", "tag", "Tags");
    tab("bookmarks", "bookmark", "Bookmarks");
    if (this.host.search) tab("search", "search", "Search");

    this.body = this.el.createDiv({ cls: "ip-panel-body" });
  }

  isOpen() {
    return this.el.style.display !== "none";
  }
  private query = "";
  open(tab?: Tab) {
    this.el.style.display = "";
    this.show(tab || this.tab);
  }
  close() {
    if (!this.isOpen()) return;
    this.el.style.display = "none";
    this.teardown();
    this.body.empty();
    this.host.onClosed();
  }
  toggle() {
    if (this.isOpen()) this.close();
    else this.open();
  }
  // Tags changed somewhere: the Tags tab, if it is showing, lists them anew.
  refreshTags() {
    if (this.isOpen() && this.tab === "tags") this.show("tags");
  }
  // Pages were added / removed / reordered: rebuild the current tab.
  refresh() {
    if (this.isOpen()) this.show(this.tab);
  }
  // The view moved to another page: move the highlight, and redraw the
  // thumbnail of the page you left (it may have new ink).
  setCurrent(i: number) {
    if (!this.isOpen()) return;
    if (this.tab !== "pages") {
      this.show(this.tab);
      return;
    }
    const prev = this.shownCurrent;
    this.cells[prev]?.cell.removeClass("ip-th-current");
    this.cells[i]?.cell.addClass("ip-th-current");
    this.shownCurrent = i;
    if (prev >= 0 && prev !== i) this.enqueue(prev, true);
    this.updateGoto();
  }

  private setFull(full: boolean) {
    this.full = full;
    this.el.toggleClass("ip-full", full);
    this.expandBtn.empty();
    setIcon(this.expandBtn, full ? "minimize-2" : "maximize-2");
    this.expandBtn.setAttr("aria-label", full ? "Half width" : "Full width");
    if (this.isOpen() && this.tab === "pages") this.show("pages"); // thumbnails may need more pixels
  }

  private show(t: Tab) {
    this.tab = t;
    for (const [k, b] of Object.entries(this.tabBtns)) b!.toggleClass("ip-active", k === t);
    this.teardown();
    this.body.empty();
    if (t === "pages") this.renderPages();
    else if (t === "outline") void this.renderOutline();
    else if (t === "bookmarks") this.renderBookmarks();
    else if (t === "search") this.renderSearch();
    else this.renderTags();
  }
  private teardown() {
    this.gen++;
    this.observer?.disconnect();
    this.observer = null;
    this.cells = [];
    this.visible.clear();
    this.queue = [];
    this.gotoEl = null;
  }

  // ---- Pages tab ----------------------------------------------------------
  private renderPages() {
    const pages = this.host.pages();
    const cur = this.host.current();
    this.gotoEl = this.body.createDiv({ cls: "ip-panel-goto" });
    this.updateGoto();

    const grid = this.body.createDiv({ cls: "ip-th-grid" });
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              for (const e of entries) {
                const i = Number((e.target as HTMLElement).dataset.i);
                if (e.isIntersecting) {
                  this.visible.add(i);
                  this.enqueue(i);
                } else this.visible.delete(i);
              }
            },
            { root: this.body, rootMargin: "400px 0px" }
          )
        : null;
    this.observer = io;
    pages.forEach((p, i) => {
      const cell = grid.createDiv({ cls: "ip-tcell" });
      cell.dataset.i = String(i);
      if (i === cur) cell.addClass("ip-th-current");
      const frame = cell.createDiv({ cls: "ip-th-frame" });
      frame.style.aspectRatio = `${p.w || 1240} / ${p.h || 1754}`;
      const img = frame.createEl("img", { cls: "ip-th-img" });
      img.alt = "";
      frame.onclick = () => this.pick(i);
      const foot = cell.createDiv({ cls: "ip-th-foot" });
      foot.createSpan({ cls: "ip-th-num", text: String(i + 1) });
      if (p.bookmark) {
        const bm = foot.createSpan({ cls: "ip-th-bm", attr: { "aria-label": "Bookmarked" } });
        setIcon(bm, "bookmark");
      }
      if (p.title) foot.createSpan({ cls: "ip-th-title", text: p.title });
      const more = foot.createEl("button", { cls: "ip-th-more" });
      setIcon(more, "more-vertical");
      more.setAttr("aria-label", `Page ${i + 1} options`);
      more.onclick = (e) => this.pageMenu(e as MouseEvent, i);
      this.cells.push({ cell, img, page: p });
      if (io) io.observe(cell);
      else if (i < 12) this.enqueue(i);
    });
    this.shownCurrent = cur;
    // start with the current page in view
    window.requestAnimationFrame(() => {
      const c = this.cells[cur]?.cell;
      if (c) this.body.scrollTop = Math.max(0, c.offsetTop - this.body.clientHeight / 2 + c.offsetHeight / 2);
    });
  }
  private updateGoto() {
    const g = this.gotoEl;
    if (!g) return;
    g.empty();
    const n = this.host.pages().length;
    g.createSpan({ text: "Go to page " });
    const b = g.createEl("button", { cls: "ip-panel-gotobtn", text: `${this.host.current() + 1} / ${n}` });
    b.onclick = () => {
      g.empty();
      g.createSpan({ text: "Go to page " });
      const inp = g.createEl("input", { cls: "ip-panel-gotoinput", attr: { type: "number", min: "1", max: String(n) } });
      inp.value = String(this.host.current() + 1);
      let finished = false; // Enter removes the input, which also fires blur
      const done = () => {
        if (finished) return;
        finished = true;
        const v = Math.round(Number(inp.value));
        if (v >= 1 && v <= n) this.pick(v - 1);
        this.updateGoto();
      };
      inp.onkeydown = (e) => {
        if (e.key === "Enter") done();
        if (e.key === "Escape") {
          finished = true;
          this.updateGoto();
        }
      };
      inp.onblur = () => done();
      inp.focus();
      inp.select();
    };
  }
  private pick(i: number) {
    this.host.go(i);
    if (this.full) this.close();
  }
  private enqueue(i: number, front = false) {
    if (!this.cells[i]) return;
    const at = this.queue.indexOf(i);
    if (at >= 0) this.queue.splice(at, 1);
    if (front) this.queue.unshift(i);
    else this.queue.push(i);
    void this.pump();
  }
  // One thumbnail at a time (PDF rendering is heavy); skip any that were
  // scrolled away before their turn.
  private async pump() {
    if (this.working) return;
    this.working = true;
    const gen = this.gen;
    try {
      while (this.queue.length && gen === this.gen) {
        const i = this.queue.shift()!;
        const c = this.cells[i];
        if (!c || (this.observer && !this.visible.has(i))) continue;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const want = Math.max(240, Math.min(720, Math.ceil(((c.cell.clientWidth || 160) * dpr) / 120) * 120));
        let url: string | null = null;
        try {
          url = await this.host.thumbUrl(c.page, want);
        } catch (_) {
          url = null;
        }
        if (gen !== this.gen) break;
        if (url && c.img.src !== url) c.img.src = url;
        c.cell.toggleClass("ip-th-ready", !!url);
      }
    } finally {
      this.working = false;
      if (gen !== this.gen && this.queue.length) void this.pump();
    }
  }
  private pageMenu(e: MouseEvent, i: number) {
    const n = this.host.pages().length;
    const m = new Menu();
    m.addItem((it) => it.setTitle("Go to this page").setIcon("arrow-right").onClick(() => this.pick(i)));
    m.addItem((it) =>
      it
        .setTitle("Title…")
        .setIcon("pencil")
        .onClick(() => {
          const p = this.host.pages()[i];
          new TextPrompt(this.host.app, `Title of page ${i + 1}`, p.title || "", "Untitled page", (t) => {
            this.host.rename(i, t);
            this.refresh();
          }).open();
        })
    );
    const bm = !!this.host.pages()[i]?.bookmark;
    m.addItem((it) =>
      it
        .setTitle(bm ? "Remove bookmark" : "Bookmark")
        .setIcon("bookmark")
        .onClick(() => this.host.toggleBookmark(i))
    );
    m.addSeparator();
    m.addItem((it) => it.setTitle("Insert a page after").setIcon("file-plus").onClick(() => this.host.insertAfter(i)));
    m.addItem((it) => it.setTitle("Duplicate").setIcon("copy").onClick(() => this.host.duplicate(i)));
    if (i > 0) m.addItem((it) => it.setTitle("Move up").setIcon("arrow-up").onClick(() => this.host.move(i, i - 1)));
    if (i < n - 1) m.addItem((it) => it.setTitle("Move down").setIcon("arrow-down").onClick(() => this.host.move(i, i + 1)));
    m.addSeparator();
    m.addItem((it) => it.setTitle("Delete page…").setIcon("trash-2").onClick(() => this.host.remove(i)));
    m.showAtMouseEvent(e);
  }

  // ---- Outline tab --------------------------------------------------------
  private async renderOutline() {
    const gen = this.gen;
    const pages = this.host.pages();
    const list = this.body.createDiv({ cls: "ip-ol" });
    let entries: { title: string; index: number; level: number }[] = [];
    if (this.host.hasPdf()) {
      const wait = list.createDiv({ cls: "ip-ol-empty", text: "Reading the PDF's outline…" });
      let raw: OutlineEntry[] = [];
      try {
        raw = await this.host.pdfOutline();
      } catch (_) {
        raw = [];
      }
      if (gen !== this.gen) return;
      wait.remove();
      // PDF page -> notebook page (pages can be reordered, inserted, removed)
      const byPdf = new Map<number, number>();
      pages.forEach((p, i) => {
        if (p.kind === "pdf" && p.pdfPage && !byPdf.has(p.pdfPage)) byPdf.set(p.pdfPage, i);
      });
      entries = raw.map((r) => ({ title: r.title, index: byPdf.get(r.pdfPage) ?? -1, level: r.level }));
    }
    const titled = pages
      .map((p, i) => ({ title: p.title || "", index: i, level: 0 }))
      .filter((x) => x.title);

    const cur = this.host.current();
    // the section you're in: the last entry at or before the current page
    const curOf = (arr: { index: number }[]) => {
      let best = -1;
      arr.forEach((e, k) => {
        if (e.index >= 0 && e.index <= cur && (best < 0 || e.index >= arr[best].index)) best = k;
      });
      return best;
    };
    const rows = (arr: { title: string; index: number; level: number }[]) => {
      const at = curOf(arr);
      arr.forEach((e, k) => {
        const r = list.createEl("button", { cls: "ip-ol-row" });
        r.style.paddingLeft = 18 + Math.min(e.level, 6) * 22 + "px";
        if (k === at) r.addClass("ip-ol-current");
        r.createSpan({ cls: "ip-ol-title", text: e.title });
        r.createSpan({ cls: "ip-ol-num", text: e.index >= 0 ? String(e.index + 1) : "–" });
        if (e.index >= 0) r.onclick = () => this.pick(e.index);
        else r.disabled = true;
      });
    };
    if (entries.length) rows(entries);
    if (titled.length) {
      if (entries.length) list.createDiv({ cls: "ip-ol-section", text: "Your page titles" });
      rows(titled);
    }
    if (!entries.length && !titled.length) {
      list.createDiv({
        cls: "ip-ol-empty",
        text: this.host.hasPdf()
          ? "This PDF has no outline. Give pages a title (⋮ → Title… in Pages) to list them here."
          : "Give pages a title (⋮ → Title… in Pages) to list them here.",
      });
    }
    const total = entries.length + titled.length;
    if (total) this.body.createDiv({ cls: "ip-panel-total", text: `Total: ${total}` });
  }

  // ---- Bookmarks tab ------------------------------------------------------
  private renderBookmarks() {
    const pages = this.host.pages();
    const cur = this.host.current();
    const list = this.body.createDiv({ cls: "ip-ol" });
    let n = 0;
    pages.forEach((p, i) => {
      if (!p.bookmark) return;
      n++;
      const r = list.createDiv({ cls: "ip-bm-row" });
      if (i === cur) r.addClass("ip-ol-current");
      const go = r.createEl("button", { cls: "ip-ol-row ip-bm-go" });
      setIcon(go.createSpan({ cls: "ip-bm-ic" }), "bookmark");
      go.createSpan({ cls: "ip-ol-title", text: p.title || `Page ${i + 1}` });
      go.createSpan({ cls: "ip-ol-num", text: String(i + 1) });
      go.onclick = () => this.pick(i);
      const x = r.createEl("button", { cls: "ip-bm-del", text: "✕", attr: { "aria-label": `Remove the bookmark of page ${i + 1}` } });
      x.onclick = () => {
        this.host.toggleBookmark(i);
        this.show("bookmarks");
      };
    });
    if (!n)
      list.createDiv({
        cls: "ip-ol-empty",
        text: "No bookmarks yet. Tap the bookmark button at the bottom of a page (or ⋮ → Bookmark in Pages).",
      });
    else this.body.createDiv({ cls: "ip-panel-total", text: `Total: ${n}` });
  }

  // ---- Search tab ---------------------------------------------------------
  private renderSearch() {
    const box = this.body.createDiv({ cls: "ip-sr-box" });
    const inp = box.createEl("input", {
      cls: "ip-sr-input",
      attr: { type: "search", placeholder: "Search titles, typed text, tables, handwriting…" },
    });
    inp.value = this.query;
    const out = this.body.createDiv({ cls: "ip-ol" });
    const run = () => {
      this.query = inp.value;
      out.empty();
      const q = inp.value.trim();
      if (!q) {
        out.createDiv({
          cls: "ip-ol-empty",
          text: "Handwriting is found once it has been turned into text (⋯ → Handwriting to text).",
        });
        return;
      }
      const hits = this.host.search!(q);
      for (const h of hits.slice(0, 300)) {
        const r = out.createEl("button", { cls: "ip-ol-row ip-sr-row" });
        const top = r.createDiv({ cls: "ip-sr-top" });
        top.createSpan({ cls: "ip-sr-where", text: h.where });
        top.createSpan({ cls: "ip-ol-num", text: String(h.index + 1) });
        const sn = r.createDiv({ cls: "ip-sr-snip" });
        // the match in bold
        const k = h.snippet.toLowerCase().indexOf(q.toLowerCase());
        if (k >= 0) {
          sn.appendChild(document.createTextNode(h.snippet.slice(0, k)));
          sn.createEl("b", { text: h.snippet.slice(k, k + q.length) });
          sn.appendChild(document.createTextNode(h.snippet.slice(k + q.length)));
        } else sn.setText(h.snippet);
        r.onclick = () => this.pick(h.index);
      }
      if (!hits.length) out.createDiv({ cls: "ip-ol-empty", text: "Nothing found in this notebook." });
      else this.body.querySelector(".ip-panel-total")?.remove();
      if (hits.length) {
        const t = out.createDiv({ cls: "ip-panel-total", text: `${hits.length} found` });
        t.dataset.n = String(hits.length);
      }
    };
    let timer = 0;
    inp.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 250);
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        window.clearTimeout(timer);
        run();
      }
    });
    run();
    window.setTimeout(() => inp.focus(), 30);
  }

  // ---- Tags tab -----------------------------------------------------------
  private renderTags() {
    const pages = this.host.pages();
    const nbTags = this.host.notebookTags();
    if (nbTags.length) {
      this.body.createDiv({ cls: "ip-ol-section", text: "This notebook" });
      const row = this.body.createDiv({ cls: "ip-tg-chips" });
      for (const t of nbTags) {
        const b = row.createEl("button", { cls: "ip-chip ip-tagchip", text: "#" + t });
        b.onclick = () => this.host.openTag(t);
      }
    }
    // tag -> pages carrying it (on the page itself or on tagged handwriting)
    const map = new Map<string, Set<number>>();
    const add = (t: string, i: number) => {
      if (!map.has(t)) map.set(t, new Set());
      map.get(t)!.add(i);
    };
    pages.forEach((p, i) => {
      for (const t of p.tags || []) add(t, i);
      for (const c of p.clips || []) for (const t of c.tags || []) add(t, i);
    });
    if (map.size) {
      this.body.createDiv({ cls: "ip-ol-section", text: "On pages" });
      const list = this.body.createDiv({ cls: "ip-ol" });
      for (const t of [...map.keys()].sort((a, b) => a.localeCompare(b))) {
        const r = list.createDiv({ cls: "ip-tg-row" });
        const name = r.createEl("button", { cls: "ip-tg-name", text: "#" + t });
        name.onclick = () => this.host.openTag(t);
        const nums = r.createDiv({ cls: "ip-tg-pages" });
        for (const i of [...map.get(t)!].sort((a, b) => a - b)) {
          const b = nums.createEl("button", { cls: "ip-tg-page", text: String(i + 1) });
          b.setAttr("aria-label", `Go to page ${i + 1}`);
          b.onclick = () => this.pick(i);
        }
      }
    }
    if (!nbTags.length && !map.size)
      this.body.createDiv({ cls: "ip-ol-empty", text: "No tags yet. Tag a page or a lasso selection with #." });
  }
}

// Small one-line text prompt (page title, layer name).
export class TextPrompt extends Modal {
  constructor(
    app: App,
    private heading: string,
    private value: string,
    private placeholder: string,
    private onSave: (t: string) => void
  ) {
    super(app);
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-confirm");
    contentEl.createEl("h3", { text: this.heading });
    const inp = contentEl.createEl("input", { cls: "ip-title-input", attr: { type: "text", placeholder: this.placeholder } });
    inp.value = this.value;
    const row = contentEl.createDiv({ cls: "ip-confirm-row" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const save = row.createEl("button", { text: "Save", cls: "mod-cta" });
    const done = () => {
      this.onSave(inp.value.trim());
      this.close();
    };
    save.onclick = done;
    inp.onkeydown = (e) => {
      if (e.key === "Enter") done();
    };
    window.setTimeout(() => inp.focus(), 30);
  }
  onClose() {
    this.contentEl.empty();
  }
}
