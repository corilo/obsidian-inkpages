import { App, Component, FuzzySuggestModal, MarkdownRenderer, Menu, Notice, TFile, setIcon } from "obsidian";
import { Notebook, Page } from "./model";
import { withTimeout, errText } from "./util";

// Split view (roadmap step 20): a reference beside the page you write on —
// the book's PDF (following your page, or browsed on its own), another page
// of this notebook, another PDF, or a note. Beside the page when the
// notebook is wider than tall, below it otherwise; the divider drags. It
// lives inside the notebook (Obsidian can't split panes on a phone), and
// outside the page area, so the pen never writes on it.

export interface SplitHost {
  app: App;
  nb(): Notebook;
  current(): number;
  filePath(): string | null;
  sourceDoc(): Promise<any | null>;
  nearPdfPage(i: number): Page | null;
  pageThumb(p: Page, width: number): Promise<string | null>;
  goTo(i: number): void;
  // the divider was grabbed or let go (the InkPages Pen app must stop/start)
  changed?(): void;
}

export type SplitKind = "book" | "page" | "pdf" | "note";
export interface SplitState {
  kind: SplitKind;
  follow?: boolean; // book: the PDF page nearest to yours
  page?: number; // book/pdf: 1-based PDF page; page: 0-based notebook page
  path?: string; // pdf / note
  zoom?: number;
}

const SIZE_KEY = "inkpages-split-size";
const stateKey = (p: string) => "inkpages-split:" + p;

export class SplitPane {
  readonly el: HTMLElement;
  readonly grip: HTMLElement;
  dragging = false; // the divider is being dragged
  private bar: HTMLElement;
  private body: HTMLElement;
  private label: HTMLElement;
  private followBtn: HTMLElement;
  private prevBtn: HTMLElement;
  private nextBtn: HTMLElement;
  st: SplitState | null = null;
  private pdf: { path: string; doc: any } | null = null;
  private comp: Component | null = null;
  private obs?: ResizeObserver;
  private drawn = "";
  private seq = 0;
  private lastW = 0;

  constructor(private host: SplitHost, private work: HTMLElement) {
    this.grip = work.createDiv({ cls: "ip-split-grip" });
    this.el = work.createDiv({ cls: "ip-split" });
    this.bar = this.el.createDiv({ cls: "ip-split-bar" });
    const src = this.btn("book-open", "Show beside the page…", (e) => this.sourceMenu(e));
    src.addClass("ip-split-src");
    this.prevBtn = this.btn("chevron-left", "Previous page", () => this.step(-1));
    this.label = this.bar.createDiv({ cls: "ip-split-label" });
    this.label.onclick = () => this.labelTap();
    this.nextBtn = this.btn("chevron-right", "Next page", () => this.step(1));
    this.followBtn = this.btn("link", "Follow my page: show the book page nearest to the page I write on", () => this.toggleFollow());
    this.btn("zoom-out", "Smaller", () => this.zoomBy(-1));
    this.btn("zoom-in", "Larger", () => this.zoomBy(1));
    this.btn("x", "Close split view", () => this.close());
    this.body = this.el.createDiv({ cls: "ip-split-body" });
    this.el.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.installGrip();
    if (typeof ResizeObserver !== "undefined") {
      this.obs = new ResizeObserver(() => this.onResize());
      this.obs.observe(this.work);
    }
    this.hide();
  }

  private btn(icon: string, label: string, fn: (e: MouseEvent) => void): HTMLElement {
    const b = this.bar.createEl("button", { cls: "ip-split-btn", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.onclick = (e) => fn(e);
    return b;
  }

  isOpen() {
    return !!this.st;
  }

  // ---- open / close ---------------------------------------------------------
  async open(st: SplitState) {
    if (st.kind !== "pdf" && this.pdf) this.dropPdf();
    if (st.kind !== "note") this.dropNote();
    this.st = { zoom: 1, ...st };
    this.work.addClass("ip-split-on");
    this.el.style.display = "";
    this.grip.style.display = "";
    this.layout();
    this.save();
    this.drawn = "";
    await this.draw();
  }
  close() {
    this.st = null;
    this.dropPdf();
    this.dropNote();
    this.hide();
    this.save(true);
  }
  private hide() {
    this.work.removeClass("ip-split-on", "ip-split-below");
    this.el.style.display = "none";
    this.grip.style.display = "none";
    this.body.empty();
    this.drawn = "";
  }
  destroy() {
    this.obs?.disconnect();
    this.dropPdf();
    this.dropNote();
  }
  private dropPdf() {
    const d = this.pdf?.doc;
    this.pdf = null;
    if (d) void Promise.resolve(d.destroy?.()).catch(() => {});
  }
  private dropNote() {
    this.comp?.unload();
    this.comp = null;
  }
  // what was beside this notebook last time, if anything
  restore() {
    const fp = this.host.filePath();
    if (!fp) return;
    let st: SplitState | null = null;
    try {
      st = JSON.parse(localStorage.getItem(stateKey(fp)) || "null");
    } catch (_) {
      st = null;
    }
    if (st && st.kind) void this.open(st);
    else if (this.st) this.close();
  }
  private save(closed = false) {
    const fp = this.host.filePath();
    if (!fp) return;
    try {
      if (closed || !this.st) localStorage.removeItem(stateKey(fp));
      else localStorage.setItem(stateKey(fp), JSON.stringify(this.st));
    } catch (_) {
      /* storage full: not remembered */
    }
  }
  // the default: the book (following the page), else the page before this one
  toggle() {
    if (this.st) return this.close();
    const nb = this.host.nb();
    if (nb.source) void this.open({ kind: "book", follow: true });
    else void this.open({ kind: "page", page: Math.max(0, this.host.current() - 1) });
  }

  // ---- layout: beside or below, and the divider -------------------------------
  private size(): number {
    const v = parseFloat(localStorage.getItem(SIZE_KEY) || "");
    return v >= 0.2 && v <= 0.75 ? v : 0.42;
  }
  private below() {
    const r = this.work.getBoundingClientRect();
    return r.height > r.width * 1.05;
  }
  private layout() {
    if (!this.st) return;
    const below = this.below();
    this.work.toggleClass("ip-split-below", below);
    this.el.style.flex = `0 0 ${(this.size() * 100).toFixed(1)}%`;
  }
  private onResize() {
    if (!this.st) return;
    this.layout();
    const w = this.body.clientWidth;
    if (Math.abs(w - this.lastW) > 24) {
      this.drawn = "";
      void this.draw();
    }
  }
  private installGrip() {
    let drag = false;
    this.grip.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      drag = true;
      this.dragging = true;
      this.host.changed?.();
      try {
        this.grip.setPointerCapture?.(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      this.grip.addClass("is-dragging");
    });
    this.grip.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const r = this.work.getBoundingClientRect();
      const below = this.work.hasClass("ip-split-below");
      // the pane is after the divider: right of it, or below it
      const f = below ? (r.bottom - e.clientY) / r.height : (r.right - e.clientX) / r.width;
      const k = Math.max(0.2, Math.min(0.75, f));
      this.el.style.flex = `0 0 ${(k * 100).toFixed(1)}%`;
      this.grip.dataset.size = String(k);
    });
    const end = () => {
      if (!drag) return;
      drag = false;
      this.dragging = false;
      this.host.changed?.();
      this.grip.removeClass("is-dragging");
      const k = parseFloat(this.grip.dataset.size || "");
      if (k) localStorage.setItem(SIZE_KEY, String(k));
      this.drawn = "";
      void this.draw();
    };
    this.grip.addEventListener("pointerup", end);
    this.grip.addEventListener("pointercancel", end);
  }

  // ---- what to show -----------------------------------------------------------
  private sourceMenu(e: MouseEvent) {
    const m = new Menu();
    const nb = this.host.nb();
    if (nb.source)
      m.addItem((i) =>
        i
          .setTitle("This notebook's PDF (follows your page)")
          .setIcon("book-open")
          .setChecked?.(this.st?.kind === "book")
          .onClick(() => void this.open({ kind: "book", follow: true }))
      );
    m.addItem((i) =>
      i
        .setTitle("Another page of this notebook")
        .setIcon("file")
        .setChecked?.(this.st?.kind === "page")
        .onClick(() => void this.open({ kind: "page", page: Math.max(0, this.host.current() - 1) }))
    );
    m.addItem((i) =>
      i
        .setTitle("A PDF in the vault…")
        .setIcon("file-text")
        .setChecked?.(this.st?.kind === "pdf")
        .onClick(() => this.pickFile("pdf"))
    );
    m.addItem((i) =>
      i
        .setTitle("A note in the vault…")
        .setIcon("sticky-note")
        .setChecked?.(this.st?.kind === "note")
        .onClick(() => this.pickFile("md"))
    );
    m.addSeparator();
    m.addItem((i) => i.setTitle("Close split view").setIcon("x").onClick(() => this.close()));
    m.showAtMouseEvent(e);
  }
  private pickFile(ext: "pdf" | "md") {
    const self = this.host.filePath();
    const files = this.host.app.vault
      .getFiles()
      .filter((f) => f.extension.toLowerCase() === ext && f.path !== self)
      .sort((a, b) => b.stat?.mtime - a.stat?.mtime || a.path.localeCompare(b.path));
    if (!files.length) return new Notice(ext === "pdf" ? "No PDFs in this vault." : "No notes in this vault.");
    new FilePick(this.host.app, files, ext === "pdf" ? "PDF to show beside the page…" : "Note to show beside the page…", (f) =>
      void this.open(ext === "pdf" ? { kind: "pdf", path: f.path, page: 1 } : { kind: "note", path: f.path })
    ).open();
  }

  // the page you write on changed
  pageChanged() {
    if (this.st && ((this.st.kind === "book" && this.st.follow) || this.st.kind === "page")) void this.draw();
  }
  private toggleFollow() {
    if (!this.st || this.st.kind !== "book") return;
    if (this.st.follow) this.st.page = this.bookPage() ?? 1; // stays on the page it shows
    this.st.follow = !this.st.follow;
    this.save();
    this.drawn = "";
    void this.draw();
  }
  private zoomBy(d: number) {
    if (!this.st) return;
    const steps = [1, 1.5, 2, 3];
    const i = steps.indexOf(this.st.zoom ?? 1);
    this.st.zoom = steps[Math.max(0, Math.min(steps.length - 1, (i < 0 ? 0 : i) + d))];
    this.save();
    this.drawn = "";
    void this.draw();
  }
  private async step(d: number) {
    const st = this.st;
    if (!st) return;
    if (st.kind === "page") {
      const n = this.host.nb().pages.length;
      st.page = Math.max(0, Math.min(n - 1, (st.page ?? 0) + d));
    } else if (st.kind === "book" || st.kind === "pdf") {
      const doc = await this.doc();
      if (!doc) return;
      if (st.kind === "book" && st.follow) {
        st.page = this.bookPage() ?? 1; // (while still following)
        st.follow = false;
      }
      st.page = Math.max(1, Math.min(doc.numPages, (st.page ?? 1) + d));
    }
    this.save();
    void this.draw();
  }
  // tap the label: go to that page of the notebook (page / book)
  private labelTap() {
    const st = this.st;
    if (!st) return;
    if (st.kind === "page" && st.page !== undefined) this.host.goTo(st.page);
    else if (st.kind === "book") {
      const want = this.bookPage();
      const i = this.host.nb().pages.findIndex((p) => p.kind === "pdf" && p.pdfPage === want);
      if (i >= 0) this.host.goTo(i);
    }
  }
  // the book's page to show (1-based)
  private bookPage(): number | null {
    const st = this.st;
    if (!st) return null;
    if (!st.follow) return st.page ?? 1;
    const near = this.host.nearPdfPage(this.host.current());
    return near?.pdfPage ?? 1;
  }
  private async doc(): Promise<any | null> {
    const st = this.st;
    if (!st) return null;
    if (st.kind === "book") return this.host.sourceDoc();
    if (st.kind !== "pdf" || !st.path) return null;
    if (this.pdf && this.pdf.path === st.path) return this.pdf.doc;
    this.dropPdf();
    const bytes = await this.host.app.vault.adapter.readBinary(st.path);
    const { loadPdf } = await import("./pdfjs");
    const { doc } = await withTimeout(loadPdf(bytes), 60000, "opening the PDF timed out");
    if (this.st !== st) {
      void Promise.resolve(doc.destroy?.()).catch(() => {});
      return null;
    }
    this.pdf = { path: st.path, doc };
    return doc;
  }

  // ---- drawing ----------------------------------------------------------------
  async draw() {
    const st = this.st;
    if (!st) return;
    const my = ++this.seq;
    const zoom = st.zoom ?? 1;
    const w = Math.max(120, this.body.clientWidth - 12);
    this.lastW = this.body.clientWidth;
    const paged = st.kind !== "note";
    this.prevBtn.toggleClass("ip-hidden", !paged);
    this.nextBtn.toggleClass("ip-hidden", !paged);
    this.followBtn.toggleClass("ip-hidden", st.kind !== "book");
    this.followBtn.toggleClass("is-active", st.kind === "book" && !!st.follow);
    try {
      if (st.kind === "book" || st.kind === "pdf") {
        const doc = await this.doc();
        if (my !== this.seq) return;
        if (!doc) return this.message(st.kind === "book" ? "This notebook's PDF isn't in the vault." : "That PDF couldn't be opened.");
        const n = st.kind === "book" ? this.bookPage() ?? 1 : Math.min(st.page ?? 1, doc.numPages);
        const name = st.kind === "book" ? "Book" : (st.path || "").split("/").pop()!.replace(/\.pdf$/i, "");
        this.label.setText(`${name} · p. ${n} / ${doc.numPages}`);
        const key = `${st.kind}|${st.path ?? ""}|${n}|${w}|${zoom}`;
        if (key === this.drawn) return;
        const { renderPdfPage } = await import("./pdfjs");
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cv = document.createElement("canvas");
        cv.addClass("ip-split-page");
        await withTimeout(renderPdfPage(doc, n, cv, Math.round(w * zoom * dpr), true), 30000, "the page took too long");
        if (my !== this.seq) return;
        cv.style.width = Math.round(w * zoom) + "px";
        this.body.empty();
        this.body.appendChild(cv);
        this.body.scrollTop = 0;
        this.drawn = key;
      } else if (st.kind === "page") {
        const pages = this.host.nb().pages;
        const i = Math.max(0, Math.min(pages.length - 1, st.page ?? 0));
        const p = pages[i];
        this.label.setText(`Page ${i + 1} / ${pages.length}${p?.title ? " · " + p.title : ""}`);
        if (!p) return this.message("No page.");
        const url = await this.host.pageThumb(p, Math.min(1240, Math.round(w * zoom * Math.min(2, window.devicePixelRatio || 1))));
        if (my !== this.seq) return;
        const key = `page|${url}|${w}|${zoom}`;
        if (key === this.drawn) return;
        this.body.empty();
        if (!url) return this.message("That page couldn't be drawn.");
        const img = this.body.createEl("img", { cls: "ip-split-page", attr: { src: url, alt: `Page ${i + 1}` } });
        img.style.width = Math.round(w * zoom) + "px";
        this.drawn = key;
      } else if (st.kind === "note") {
        const f = st.path ? this.host.app.vault.getAbstractFileByPath(st.path) : null;
        const name = (st.path || "").split("/").pop()!.replace(/\.md$/i, "");
        this.label.setText(name);
        if (!(f instanceof TFile)) return this.message("That note isn't in the vault any more.");
        const text = await this.host.app.vault.cachedRead(f);
        if (my !== this.seq) return;
        const key = `note|${f.path}|${f.stat?.mtime}|${zoom}`;
        if (key === this.drawn) return;
        this.dropNote();
        this.comp = new Component();
        this.comp.load();
        this.body.empty();
        const md = this.body.createDiv({ cls: "ip-split-note markdown-rendered" });
        md.style.fontSize = `${Math.round(100 * zoom)}%`;
        await MarkdownRenderer.render(this.host.app, text, md, f.path, this.comp);
        this.drawn = key;
      }
    } catch (e) {
      if (my === this.seq) this.message(`Couldn't show it: ${errText(e)}`);
    }
  }
  private message(t: string) {
    this.body.empty();
    this.body.createDiv({ cls: "ip-split-msg", text: t });
    this.drawn = "";
  }
}

class FilePick extends FuzzySuggestModal<TFile> {
  constructor(app: App, private files: TFile[], placeholder: string, private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder(placeholder);
  }
  getItems() {
    return this.files;
  }
  getItemText(f: TFile) {
    return f.path;
  }
  onChooseItem(f: TFile) {
    this.onPick(f);
  }
}
