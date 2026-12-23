// Notebook pages inside Markdown notes (v0.38).
//
//   ![[Biology.ink]]              first page, with ‹ › to flip through
//   ![[Biology.ink#p=<page id>]]  that page
//   ![[Biology.ink#page=3]]       page 3
//   ![[Biology.ink#c=<sel id>]]   just a tagged / linked selection
//   ![[Biology.ink#p=…|400]]      400 px wide
//
// The picture follows the notebook: write on the page and the embed redraws
// a moment after the notebook is saved. Tap it to open the notebook there.
import { App, Component, Keymap, MarkdownPostProcessorContext, MarkdownRenderChild, TFile } from "obsidian";
import type InkPagesPlugin from "./main";
import { Notebook, Page, parseNotebook } from "./model";
import { parseSubpath, clipStrokes, strokesBBox } from "./index-note";
import { drawPageImage, loadPageImages } from "./pagedraw";
import { withTimeout } from "./util";

// ---- source PDFs, shared by every embed of the same book ---------------------
interface DocEntry {
  p: Promise<any | null>;
  users: number;
  timer: number | null;
  mtime: number;
}
const docs = new Map<string, DocEntry>();

async function openDoc(plugin: InkPagesPlugin, path: string): Promise<any | null> {
  try {
    await plugin.ensurePdfReady();
    const bytes = await plugin.app.vault.adapter.readBinary(path);
    if (!bytes || !bytes.byteLength) return null;
    const { loadPdfFromVault } = await import("./pdfjs-vault");
    return (await withTimeout(loadPdfFromVault(plugin.app, path, bytes, true), 60000, "opening the PDF timed out")).doc;
  } catch (e) {
    console.warn("InkPages: embed could not open the PDF", path, e);
    return null;
  }
}
function acquireDoc(plugin: InkPagesPlugin, path: string): Promise<any | null> {
  const f = plugin.app.vault.getAbstractFileByPath(path);
  if (!(f instanceof TFile)) return Promise.resolve(null);
  let e = docs.get(path);
  if (e && e.mtime !== f.stat.mtime && e.users === 0) {
    dropDoc(path);
    e = undefined;
  }
  if (!e) {
    e = { p: openDoc(plugin, path), users: 0, timer: null, mtime: f.stat.mtime };
    docs.set(path, e);
  }
  if (e.timer != null) window.clearTimeout(e.timer);
  e.timer = null;
  e.users++;
  return e.p;
}
function releaseDoc(path: string) {
  const e = docs.get(path);
  if (!e) return;
  e.users = Math.max(0, e.users - 1);
  if (e.users === 0 && e.timer == null) e.timer = window.setTimeout(() => dropDoc(path), 30000);
}
function dropDoc(path: string) {
  const e = docs.get(path);
  if (!e) return;
  docs.delete(path);
  if (e.timer != null) window.clearTimeout(e.timer);
  void e.p.then((d) => d && Promise.resolve(d.destroy?.()).catch(() => {}));
}
export function dropAllEmbedDocs() {
  for (const k of [...docs.keys()]) dropDoc(k);
}

// ---- one embed ---------------------------------------------------------------
export interface EmbedContext {
  containerEl: HTMLElement;
  sourcePath: string;
  width?: number;
}

export class InkEmbed extends Component {
  private nb: Notebook | null = null;
  private idx = 0;
  private clipId: string | null = null;
  private fixed = false; // a page / selection was named: no flipping
  private figure!: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private caption!: HTMLElement;
  private seen = false;
  private gen = 0;
  private redrawTimer: number | null = null;

  constructor(
    private plugin: InkPagesPlugin,
    private ctx: EmbedContext,
    private file: TFile,
    private subpath: string
  ) {
    super();
  }
  get app(): App {
    return this.plugin.app;
  }

  onload() {
    this.build();
  }
  // Obsidian's embed registry calls loadFile; whether it also loads the
  // component first isn't documented, so both get here (once).
  async loadFile() {
    this.build();
  }
  // the |400 in ![[x.ink|400]]: from the host's width attribute, read when
  // needed because Live Preview sets it after the embed is created
  private shownW: number | undefined;
  private width(): number | undefined {
    return widthOf(this.ctx.containerEl) ?? this.ctx.width;
  }
  private applyWidth(): boolean {
    const w = this.width();
    if (w === this.shownW) return false;
    this.shownW = w;
    this.figure.style.width = w ? `${w}px` : "";
    return true;
  }
  private built = false;
  private build() {
    if (this.built) return;
    this.built = true;
    const host = this.ctx.containerEl;
    host.addClass("ip-embed-host");
    this.figure = host.createDiv({ cls: "ip-embed" });
    this.applyWidth();
    // Live Preview sets the |400 width on the host after the embed is made
    // (and again when the link is edited): follow it
    const mo = new MutationObserver(() => {
      if (this.applyWidth()) this.redrawSoon(false);
    });
    mo.observe(host, { attributes: true, attributeFilter: ["width"] });
    this.register(() => mo.disconnect());
    this.canvas = this.figure.createEl("canvas", { cls: "ip-embed-page" });
    this.canvas.setAttr("aria-label", "Open in InkPages");
    this.caption = this.figure.createDiv({ cls: "ip-embed-caption" });
    this.figure.addEventListener("click", (e) => {
      // a click on the note's embed must not start editing the Markdown
      e.stopPropagation();
    });
    this.canvas.addEventListener("click", (e) => this.open(e));
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f.path === this.file.path) this.redrawSoon(true);
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (f) => {
        if (f === this.file) this.redrawSoon(false);
      })
    );
    // draw only once it is on screen: a long note may hold many pages
    if (typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver((ents) => {
        if (ents.some((x) => x.isIntersecting) && !this.seen) {
          this.seen = true;
          io.disconnect();
          void this.render(true);
        }
      });
      io.observe(this.figure);
      this.register(() => io.disconnect());
    } else {
      this.seen = true;
      void this.render(true);
    }
  }

  onunload() {
    this.gen++;
    if (this.redrawTimer != null) window.clearTimeout(this.redrawTimer);
  }

  private redrawSoon(reread: boolean) {
    if (!this.seen) return;
    if (this.redrawTimer != null) window.clearTimeout(this.redrawTimer);
    this.redrawTimer = window.setTimeout(() => {
      this.redrawTimer = null;
      void this.render(reread);
    }, 600);
  }

  private pickPage() {
    const nb = this.nb;
    const j = parseSubpath(this.subpath || "");
    this.clipId = null;
    if (j.clipId) {
      const i = nb.pages.findIndex((p) => (p.clips || []).some((c) => c.id === j.clipId));
      if (i >= 0) {
        this.idx = i;
        this.clipId = j.clipId;
        this.fixed = true;
        return;
      }
    }
    if (j.pageId) {
      const i = nb.pages.findIndex((p) => p.id === j.pageId);
      if (i >= 0) {
        this.idx = i;
        this.fixed = true;
        return;
      }
    }
    if (j.pageNum) {
      this.idx = Math.min(Math.max(0, j.pageNum - 1), nb.pages.length - 1);
      this.fixed = true;
      return;
    }
    this.fixed = false;
    this.idx = Math.min(this.idx, Math.max(0, nb.pages.length - 1));
  }

  private region(p: Page): [number, number, number, number] | undefined {
    if (!this.clipId) return undefined;
    const bb = strokesBBox(clipStrokes(p, this.clipId));
    if (!bb) return undefined;
    const pad = 24;
    return [Math.max(0, bb[0] - pad), Math.max(0, bb[1] - pad), Math.min(p.w, bb[2] + pad), Math.min(p.h, bb[3] + pad)];
  }

  private async render(reread: boolean) {
    const gen = ++this.gen;
    if (reread || !this.nb) {
      try {
        const nb = parseNotebook(await this.app.vault.cachedRead(this.file));
        if (gen !== this.gen) return;
        const keep = this.nb !== null;
        this.nb = nb;
        // a named page / selection is looked up again: it may have been
        // added since (sent from the notebook before it saved)
        if (!keep || this.fixed || this.subpath) this.pickPage();
        else this.idx = Math.min(this.idx, Math.max(0, nb.pages.length - 1));
      } catch (_e) {
        this.showProblem("This notebook could not be read.");
        return;
      }
    }
    const nb = this.nb;
    const p = nb.pages[this.idx];
    if (!p) {
      this.showProblem("This notebook has no pages.");
      return;
    }
    const region = this.region(p);
    this.applyWidth();
    const cssW = this.width() || this.figure.clientWidth || 640;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(200, Math.min(2000, Math.round(cssW * dpr)));
    const regionW = region ? region[2] - region[0] : p.w;
    const pageScale = pxW / Math.max(1, regionW);
    let pdfBg: HTMLCanvasElement | undefined;
    if (p.kind === "pdf" && p.pdfPage && nb.source?.path) {
      const path = nb.source.path;
      const doc = await acquireDoc(this.plugin, path);
      try {
        if (gen !== this.gen) return;
        if (doc) {
          const { renderPdfPage } = await import("./pdfjs");
          pdfBg = document.createElement("canvas");
          const bgW = Math.min(3000, Math.round(p.w * pageScale));
          await withTimeout(renderPdfPage(doc, p.pdfPage, pdfBg, bgW, !nb.source.annotsImported), 30000, "embed timed out");
        }
      } catch (_) {
        pdfBg = undefined;
      } finally {
        releaseDoc(path);
      }
    }
    await loadPageImages(this.app, p);
    if (gen !== this.gen) return;
    const off = document.createElement("canvas");
    drawPageImage(p, off, pxW, { pdfBg, region, images: true });
    // swap in one go, so the embed never shows a half-drawn page
    this.canvas.width = off.width;
    this.canvas.height = off.height;
    this.canvas.getContext("2d").drawImage(off, 0, 0);
    this.canvas.style.aspectRatio = `${off.width} / ${off.height}`;
    this.figure.removeClass("is-problem");
    this.fillCaption(nb, p);
  }

  private fillCaption(nb: Notebook, p: Page) {
    const cap = this.caption;
    cap.empty();
    const n = nb.pages.length;
    if (!this.fixed && n > 1) {
      const prev = cap.createEl("button", { cls: "ip-embed-btn", text: "‹", attr: { "aria-label": "Previous page" } });
      prev.disabled = this.idx <= 0;
      prev.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.idx > 0) {
          this.idx--;
          void this.render(false);
        }
      };
    }
    const label = cap.createSpan({ cls: "ip-embed-label" });
    const clip = this.clipId ? (p.clips || []).find((c) => c.id === this.clipId) : null;
    const bits = [this.file.basename, `p.${this.idx + 1}${this.fixed ? "" : ` of ${n}`}`];
    if (p.title) bits.push(p.title);
    if (clip && clip.tags.length) bits.push(clip.tags.map((t) => "#" + t).join(" "));
    label.setText(bits.join(" · "));
    if (!this.fixed && n > 1) {
      const next = cap.createEl("button", { cls: "ip-embed-btn", text: "›", attr: { "aria-label": "Next page" } });
      next.disabled = this.idx >= n - 1;
      next.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.idx < n - 1) {
          this.idx++;
          void this.render(false);
        }
      };
    }
    const open = cap.createEl("button", { cls: "ip-embed-btn ip-embed-open", text: "Open", attr: { "aria-label": "Open in InkPages" } });
    open.onclick = (e) => this.open(e);
  }

  private showProblem(msg: string) {
    this.figure.addClass("is-problem");
    this.caption.setText(`${this.file.basename}: ${msg}`);
  }

  private open(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const p = this.nb?.pages[this.idx];
    const sub = this.clipId ? `#c=${this.clipId}` : p ? `#p=${p.id}` : "";
    void this.app.workspace.openLinkText(this.file.path + sub, this.ctx.sourcePath, Keymap.isModEvent(e));
  }
}

// ---- hooking into Obsidian ---------------------------------------------------
function widthOf(el: HTMLElement): number | undefined {
  const w = Number(el.getAttribute("width"));
  return w > 0 && w < 5000 ? w : undefined;
}

// Obsidian's own embed registry (how it shows PDFs and pictures): works in
// Reading view and Live Preview. It isn't in the public API, so check first.
export function registerInkEmbeds(plugin: InkPagesPlugin): boolean {
  const reg = (plugin.app as any).embedRegistry;
  if (!reg || typeof reg.registerExtension !== "function") return false;
  try {
    reg.registerExtension("ink", (ctx: any, file: TFile, subpath: string) => {
      const host: HTMLElement = ctx.containerEl;
      return new InkEmbed(plugin, { containerEl: host, sourcePath: ctx.sourcePath || "", width: widthOf(host) }, file, subpath || "");
    });
  } catch (e) {
    console.warn("InkPages: could not register notebook embeds", e);
    return false;
  }
  plugin.register(() => {
    try {
      reg.unregisterExtension?.("ink");
    } catch (_) {
      /* ignore */
    }
    dropAllEmbedDocs();
  });
  return true;
}

// Without the registry: Reading view only, through a post-processor.
export function inkEmbedPostProcessor(plugin: InkPagesPlugin) {
  return (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    el.querySelectorAll<HTMLElement>(".internal-embed").forEach((span) => {
      const src = span.getAttribute("src") || "";
      const hash = src.indexOf("#");
      const linkpath = hash >= 0 ? src.slice(0, hash) : src;
      const sub = hash >= 0 ? src.slice(hash) : "";
      const f = plugin.app.metadataCache.getFirstLinkpathDest(linkpath, ctx.sourcePath);
      if (!(f instanceof TFile) || f.extension !== "ink") return;
      span.empty();
      const child = new MarkdownRenderChild(span);
      child.addChild(new InkEmbed(plugin, { containerEl: span, sourcePath: ctx.sourcePath, width: widthOf(span) }, f, sub));
      ctx.addChild(child);
    });
  };
}
