import {
  TextFileView,
  WorkspaceLeaf,
  Menu,
  Notice,
  TFile,
  normalizePath,
} from "obsidian";
import {
  Notebook,
  Page,
  Stroke,
  Tool,
  TemplateId,
  parseNotebook,
  serializeNotebook,
  newTemplatePage,
  uid,
  PAGE_PX,
} from "./model";
import {
  drawTemplateToCanvas,
  TEMPLATE_LABELS,
  TEMPLATE_ORDER,
} from "./templates";
import { drawStroke, strokeHit } from "./ink";
import { exportNotebookToPdf } from "./export";
import { buildShape, ShapeKind, SHAPE_LABELS, SHAPE_ORDER } from "./shapes";
import { captureHandwrittenText } from "./capture";
import type InkPagesPlugin from "./main";

export const VIEW_TYPE_INK = "inkpages-view";

type EditorTool = Tool | "shape" | "select";

interface UndoCmd {
  page: Page;
  do: () => void;
  undo: () => void;
}

export class InkPagesView extends TextFileView {
  plugin: InkPagesPlugin;
  nb: Notebook;
  current = 0;

  tool: EditorTool = "pen";
  shape: ShapeKind = "rect";
  color = "#111111";
  size = 4;
  zoom = 1;

  private toolbarEl!: HTMLElement;
  private metabarEl!: HTMLElement;
  private tagbarEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private pageLabelEl!: HTMLElement;
  private toolButtons: Record<string, HTMLElement> = {};

  private bg?: HTMLCanvasElement;
  private ink?: HTMLCanvasElement;
  private live?: HTMLCanvasElement;
  private wrapper?: HTMLElement;
  private selBarEl?: HTMLElement;

  private drawing = false;
  private activePointerId: number | null = null;
  private cur: number[][] = [];
  private shapeStart: [number, number] | null = null;

  // selection state
  private selection: Stroke[] = [];
  private lasso: number[][] | null = null;
  private moving = false;
  private moveLast: [number, number] = [0, 0];
  private moveTotal: [number, number] = [0, 0];

  private undoStack: UndoCmd[] = [];
  private redoStack: UndoCmd[] = [];

  private sourceDoc: any = null;
  private sourceDocPath: string | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: InkPagesPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.nb = parseNotebook("");
  }

  getViewType() {
    return VIEW_TYPE_INK;
  }
  getIcon() {
    return "pencil";
  }
  getDisplayText() {
    return this.file ? this.file.basename : "InkPages";
  }

  // ---- TextFileView plumbing ------------------------------------------------
  getViewData(): string {
    return serializeNotebook(this.nb);
  }

  setViewData(data: string, clear: boolean): void {
    this.nb = parseNotebook(data);
    this.tool = "pen";
    this.color = this.plugin.settings.penColor;
    this.size = this.plugin.settings.penSize;
    this.sourceDoc = null;
    this.sourceDocPath = null;
    this.undoStack = [];
    this.redoStack = [];
    this.selection = [];
    if (clear || this.current >= this.nb.pages.length || this.current < 0)
      this.current = 0;
    if (this.toolbarEl) {
      this.updateToolButtons();
      void this.loadCompanionMeta();
      void this.renderPage();
    }
  }

  clear(): void {
    this.nb = parseNotebook("");
    this.current = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.selection = [];
  }

  private markDirty() {
    this.data = serializeNotebook(this.nb);
    this.requestSave();
  }

  // ---- lifecycle ------------------------------------------------------------
  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("inkpages-root");
    this.buildToolbar(root);
    this.buildMetabar(root);
    this.stageEl = root.createDiv({ cls: "ip-stage" });
    this.buildFooter(root);
    this.updateToolButtons();
    await this.loadCompanionMeta();
    await this.renderPage();
  }

  async onClose() {
    this.stageEl?.empty();
  }

  // ---- toolbar --------------------------------------------------------------
  private buildToolbar(root: HTMLElement) {
    const bar = root.createDiv({ cls: "ip-toolbar" });
    this.toolbarEl = bar;

    const mkTool = (id: EditorTool, label: string, onClick?: () => void) => {
      const b = bar.createEl("button", { cls: "ip-tool", text: label });
      b.onclick = onClick ?? (() => this.setTool(id));
      this.toolButtons[id] = b;
      return b;
    };
    mkTool("pen", "✎ Pen");
    mkTool("highlighter", "▭ Highlight");
    mkTool("shape", "◇ Shapes", undefined).onclick = (e) =>
      this.shapeMenu(e as MouseEvent);
    mkTool("eraser", "⌫ Erase");
    mkTool("select", "⬚ Select");

    bar.createDiv({ cls: "ip-sep" });

    const colors = ["#111111", "#1f61c4", "#c62828", "#2e7d32"];
    for (const c of colors) {
      const sw = bar.createDiv({ cls: "ip-swatch" });
      sw.style.background = c;
      sw.onclick = () => this.setColor(c);
      this.toolButtons["c:" + c] = sw;
    }

    bar.createDiv({ cls: "ip-sep" });

    const sizes: [string, number][] = [
      ["S", 2.5],
      ["M", 4],
      ["L", 7],
    ];
    for (const [lbl, val] of sizes) {
      const b = bar.createEl("button", { cls: "ip-tool ip-size", text: lbl });
      b.onclick = () => this.setSize(val);
      this.toolButtons["s:" + lbl] = b;
    }

    bar.createDiv({ cls: "ip-sep" });

    const undoB = bar.createEl("button", { cls: "ip-tool", text: "↶" });
    undoB.onclick = () => this.undo();
    const redoB = bar.createEl("button", { cls: "ip-tool", text: "↷" });
    redoB.onclick = () => this.redo();

    bar.createDiv({ cls: "ip-spacer" });

    const exportB = bar.createEl("button", {
      cls: "ip-tool ip-primary",
      text: "⤓ Export PDF",
    });
    exportB.onclick = () => this.exportPdf();
  }

  private buildMetabar(root: HTMLElement) {
    const bar = root.createDiv({ cls: "ip-metabar" });
    this.metabarEl = bar;

    const tagB = bar.createEl("button", { cls: "ip-tool", text: "✍ Tag" });
    tagB.onclick = () => this.addTagFlow();
    const propB = bar.createEl("button", { cls: "ip-tool", text: "✍ Property" });
    propB.onclick = () => this.addPropertyFlow();

    bar.createDiv({ cls: "ip-sep" });
    this.tagbarEl = bar.createDiv({ cls: "ip-tagbar" });
  }

  private updateToolButtons() {
    for (const t of ["pen", "highlighter", "eraser", "shape", "select"]) {
      this.toolButtons[t]?.toggleClass("ip-active", this.tool === t);
    }
    for (const key of Object.keys(this.toolButtons)) {
      if (key.startsWith("c:")) {
        this.toolButtons[key].toggleClass("ip-active", key === "c:" + this.color);
      }
    }
  }

  private setTool(t: EditorTool) {
    this.tool = t;
    this.clearSelection();
    this.updateToolButtons();
  }
  private setColor(c: string) {
    this.color = c;
    this.plugin.settings.penColor = c;
    this.plugin.saveSettings();
    if (this.tool === "eraser" || this.tool === "select") this.tool = "pen";
    this.updateToolButtons();
  }
  private setSize(v: number) {
    this.size = v;
    this.plugin.settings.penSize = v;
    this.plugin.saveSettings();
  }

  private shapeMenu(evt: MouseEvent) {
    const menu = new Menu();
    for (const k of SHAPE_ORDER) {
      menu.addItem((item) =>
        item
          .setTitle(SHAPE_LABELS[k])
          .setChecked(this.tool === "shape" && this.shape === k)
          .onClick(() => {
            this.shape = k;
            this.tool = "shape";
            this.clearSelection();
            this.updateToolButtons();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  // ---- footer / page nav ----------------------------------------------------
  private buildFooter(root: HTMLElement) {
    const f = root.createDiv({ cls: "ip-footer" });

    f.createEl("button", { cls: "ip-nav", text: "◀" }).onclick = () =>
      this.go(this.current - 1);
    this.pageLabelEl = f.createDiv({ cls: "ip-pagelabel", text: "1 / 1" });
    f.createEl("button", { cls: "ip-nav", text: "▶" }).onclick = () =>
      this.go(this.current + 1);

    f.createDiv({ cls: "ip-sep" });

    f.createEl("button", { cls: "ip-nav", text: "＋ Page" }).onclick = (e) =>
      this.addPageMenu(e);
    f.createEl("button", { cls: "ip-nav", text: "⊞ Template" }).onclick = (e) =>
      this.changeTemplateMenu(e);
    f.createEl("button", { cls: "ip-nav", text: "⧉" }).onclick = () =>
      this.duplicatePage();
    f.createEl("button", { cls: "ip-nav", text: "↑" }).onclick = () =>
      this.movePage(-1);
    f.createEl("button", { cls: "ip-nav", text: "↓" }).onclick = () =>
      this.movePage(1);
    f.createEl("button", { cls: "ip-nav ip-danger", text: "🗑" }).onclick = () =>
      this.deletePage();

    f.createDiv({ cls: "ip-sep" });

    f.createEl("button", { cls: "ip-nav", text: "＋⊕" }).onclick = () =>
      this.setZoom(this.zoom * 1.25);
    f.createEl("button", { cls: "ip-nav", text: "－⊖" }).onclick = () =>
      this.setZoom(this.zoom / 1.25);
    f.createEl("button", { cls: "ip-nav", text: "Fit" }).onclick = () =>
      this.setZoom(1);
  }

  private updatePageLabel() {
    this.pageLabelEl.setText(`${this.current + 1} / ${this.nb.pages.length}`);
  }

  private go(index: number) {
    if (index < 0 || index >= this.nb.pages.length) return;
    this.clearSelection();
    this.current = index;
    void this.renderPage();
  }

  private setZoom(z: number) {
    this.zoom = Math.max(0.4, Math.min(5, z));
    this.applyZoom();
  }

  private applyZoom() {
    if (!this.wrapper || !this.bg) return;
    const containerW = this.stageEl.clientWidth || 800;
    const fit = Math.min(containerW - 24, this.bg.width);
    this.wrapper.style.width = `${Math.round(fit * this.zoom)}px`;
  }

  // ---- page operations ------------------------------------------------------
  private addPageMenu(evt: MouseEvent) {
    const menu = new Menu();
    for (const t of TEMPLATE_ORDER) {
      menu.addItem((item) =>
        item.setTitle(TEMPLATE_LABELS[t]).onClick(() => this.addPage(t))
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private addPage(template: TemplateId) {
    const page = newTemplatePage(template, this.nb.pageSize);
    this.nb.pages.splice(this.current + 1, 0, page);
    this.nb.defaultTemplate = template;
    this.current += 1;
    this.markDirty();
    void this.renderPage();
  }

  private changeTemplateMenu(evt: MouseEvent) {
    const p = this.nb.pages[this.current];
    if (!p || p.kind !== "template") {
      new Notice("Templates apply to template pages, not imported PDF pages.");
      return;
    }
    const menu = new Menu();
    for (const t of TEMPLATE_ORDER) {
      menu.addItem((item) =>
        item
          .setTitle(TEMPLATE_LABELS[t])
          .setChecked(p.template === t)
          .onClick(() => {
            p.template = t;
            this.markDirty();
            void this.renderPage();
          })
      );
    }
    menu.showAtMouseEvent(evt);
  }

  private duplicatePage() {
    const p = this.nb.pages[this.current];
    const copy: Page = JSON.parse(JSON.stringify(p));
    copy.id = uid();
    this.nb.pages.splice(this.current + 1, 0, copy);
    this.current += 1;
    this.markDirty();
    void this.renderPage();
  }

  private movePage(dir: number) {
    const to = this.current + dir;
    if (to < 0 || to >= this.nb.pages.length) return;
    const [p] = this.nb.pages.splice(this.current, 1);
    this.nb.pages.splice(to, 0, p);
    this.current = to;
    this.markDirty();
    void this.renderPage();
  }

  private deletePage() {
    if (this.nb.pages.length <= 1) {
      new Notice("A notebook needs at least one page.");
      return;
    }
    this.nb.pages.splice(this.current, 1);
    if (this.current >= this.nb.pages.length)
      this.current = this.nb.pages.length - 1;
    this.markDirty();
    void this.renderPage();
  }

  // ---- source pdf -----------------------------------------------------------
  private async ensureSourceDoc(): Promise<any | null> {
    if (!this.nb.source) return null;
    if (this.sourceDoc && this.sourceDocPath === this.nb.source.path)
      return this.sourceDoc;
    try {
      await this.plugin.ensurePdfReady();
      const path = normalizePath(this.nb.source.path);
      if (!(await this.app.vault.adapter.exists(path))) {
        new Notice(`Source PDF not found: ${path}`);
        return null;
      }
      const bytes = await this.app.vault.adapter.readBinary(path);
      const { loadPdf } = await import("./pdfjs");
      const loaded = await loadPdf(bytes);
      this.sourceDoc = loaded.doc;
      this.sourceDocPath = this.nb.source.path;
      return this.sourceDoc;
    } catch (e) {
      console.error("InkPages: failed to open source PDF", e);
      new Notice("Could not render the PDF (see console). Ink still works.");
      return null;
    }
  }

  // ---- rendering ------------------------------------------------------------
  private async renderPage() {
    if (!this.stageEl) return;
    this.stageEl.empty();
    this.resetDrawState();
    const p = this.nb.pages[this.current];
    if (!p) return;

    const wrapper = this.stageEl.createDiv({ cls: "ip-page" });
    this.wrapper = wrapper;

    const bg = wrapper.createEl("canvas", { cls: "ip-layer ip-bg" });
    const ink = wrapper.createEl("canvas", { cls: "ip-layer ip-ink" });
    const live = wrapper.createEl("canvas", { cls: "ip-layer ip-live" });
    this.bg = bg;
    this.ink = ink;
    this.live = live;

    if (p.kind === "pdf") {
      const doc = await this.ensureSourceDoc();
      if (doc && p.pdfPage) {
        try {
          const { renderPdfPage } = await import("./pdfjs");
          const info = await renderPdfPage(doc, p.pdfPage, bg, PAGE_PX.a4.w);
          p.w = info.width;
          p.h = info.height;
        } catch (e) {
          console.error("InkPages: render page failed", e);
          this.fallbackBlank(bg, p);
        }
      } else {
        this.fallbackBlank(bg, p);
      }
    } else {
      bg.width = p.w;
      bg.height = p.h;
      drawTemplateToCanvas(bg.getContext("2d")!, p.template || "blank", p.w, p.h);
    }

    ink.width = bg.width;
    ink.height = bg.height;
    live.width = bg.width;
    live.height = bg.height;

    // selection action bar (hidden until a selection exists)
    const selBar = wrapper.createDiv({ cls: "ip-selbar" });
    selBar.style.display = "none";
    selBar.createEl("button", { text: "Delete" }).onclick = () =>
      this.deleteSelection();
    selBar.createEl("button", { text: "Duplicate" }).onclick = () =>
      this.duplicateSelection();
    selBar.createEl("button", { text: "Done" }).onclick = () =>
      this.clearSelection();
    this.selBarEl = selBar;

    this.redrawInk(p);
    this.attachPointer(live, p);
    this.applyZoom();
    this.updatePageLabel();
  }

  private fallbackBlank(bg: HTMLCanvasElement, p: Page) {
    bg.width = p.w || PAGE_PX.a4.w;
    bg.height = p.h || PAGE_PX.a4.h;
    const ctx = bg.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, bg.width, bg.height);
    ctx.fillStyle = "#999";
    ctx.font = "28px sans-serif";
    ctx.fillText("PDF preview unavailable — ink still exports.", 40, 60);
  }

  private redrawInk(p: Page) {
    if (!this.ink) return;
    const ctx = this.ink.getContext("2d")!;
    ctx.clearRect(0, 0, this.ink.width, this.ink.height);
    for (const s of p.strokes) drawStroke(ctx, s);
  }

  private clearLive() {
    if (!this.live) return;
    const ctx = this.live.getContext("2d")!;
    ctx.clearRect(0, 0, this.live.width, this.live.height);
  }

  // ---- pointer dispatch -----------------------------------------------------
  private attachPointer(live: HTMLCanvasElement, p: Page) {
    const liveCtx = live.getContext("2d")!;

    const allowed = (e: PointerEvent) =>
      this.plugin.settings.penOnly
        ? e.pointerType === "pen" || e.pointerType === "mouse"
        : true;

    const toPage = (e: PointerEvent): [number, number] => {
      const r = live.getBoundingClientRect();
      return [
        (e.clientX - r.left) * (live.width / r.width),
        (e.clientY - r.top) * (live.height / r.height),
      ];
    };

    const pushPoint = (e: PointerEvent) => {
      const [x, y] = toPage(e);
      let pr = (e as any).pressure;
      if (!pr || pr <= 0) pr = 0.5;
      this.cur.push([x, y, pr]);
    };

    const redrawFreeLive = () => {
      liveCtx.clearRect(0, 0, live.width, live.height);
      if (this.cur.length) {
        drawStroke(liveCtx, {
          tool: this.tool === "highlighter" ? "highlighter" : "pen",
          color: this.color,
          size: this.size,
          points: this.cur,
        });
      }
    };

    const drawShapeLive = (bx: number, by: number) => {
      if (!this.shapeStart) return;
      liveCtx.clearRect(0, 0, live.width, live.height);
      const pts = buildShape(this.shape, this.shapeStart[0], this.shapeStart[1], bx, by);
      drawStroke(liveCtx, {
        tool: "pen",
        kind: "poly",
        color: this.color,
        size: this.size,
        points: pts,
      });
    };

    const eraseAt = (e: PointerEvent) => {
      const [x, y] = toPage(e);
      const radius = 22 * (live.width / PAGE_PX.a4.w);
      const removed: { index: number; stroke: Stroke }[] = [];
      for (let i = p.strokes.length - 1; i >= 0; i--) {
        if (strokeHit(p.strokes[i], x, y, radius)) {
          removed.push({ index: i, stroke: p.strokes[i] });
          p.strokes.splice(i, 1);
        }
      }
      if (removed.length) {
        this.redrawInk(p);
        this.pushUndo({
          page: p,
          undo: () =>
            removed
              .slice()
              .sort((a, b) => a.index - b.index)
              .forEach((r) => p.strokes.splice(r.index, 0, r.stroke)),
          do: () =>
            removed.forEach((r) => {
              const i = p.strokes.indexOf(r.stroke);
              if (i >= 0) p.strokes.splice(i, 1);
            }),
        });
        this.markDirty();
      }
    };

    live.onpointerdown = (e) => {
      if (!allowed(e)) return;
      e.preventDefault();
      this.activePointerId = e.pointerId;
      live.setPointerCapture(e.pointerId);
      const [x, y] = toPage(e);

      if (this.tool === "eraser") {
        this.drawing = true;
        eraseAt(e);
      } else if (this.tool === "shape") {
        this.drawing = true;
        this.shapeStart = [x, y];
        drawShapeLive(x, y);
      } else if (this.tool === "select") {
        if (this.selection.length && this.pointInSelBBox(x, y)) {
          this.moving = true;
          this.moveLast = [x, y];
          this.moveTotal = [0, 0];
        } else {
          this.clearSelection();
          this.lasso = [[x, y]];
          this.drawLasso(liveCtx);
        }
      } else {
        this.drawing = true;
        this.cur = [];
        pushPoint(e);
        redrawFreeLive();
      }
    };

    live.onpointermove = (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      const [x, y] = toPage(e);

      if (this.tool === "eraser") {
        if (this.drawing) eraseAt(e);
      } else if (this.tool === "shape") {
        if (this.drawing) drawShapeLive(x, y);
      } else if (this.tool === "select") {
        if (this.moving) {
          const dx = x - this.moveLast[0];
          const dy = y - this.moveLast[1];
          this.translateSelection(dx, dy);
          this.moveLast = [x, y];
          this.moveTotal = [this.moveTotal[0] + dx, this.moveTotal[1] + dy];
          this.redrawInk(p);
          this.drawSelChrome(liveCtx);
        } else if (this.lasso) {
          this.lasso.push([x, y]);
          this.drawLasso(liveCtx);
        }
      } else {
        if (!this.drawing) return;
        const coalesced =
          (e as any).getCoalescedEvents &&
          (e as any).getCoalescedEvents().length
            ? ((e as any).getCoalescedEvents() as PointerEvent[])
            : [e];
        for (const ev of coalesced) pushPoint(ev);
        redrawFreeLive();
      }
    };

    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      try {
        live.releasePointerCapture(e.pointerId);
      } catch (_) {}
      const [x, y] = toPage(e);

      if (this.tool === "eraser") {
        this.drawing = false;
      } else if (this.tool === "shape") {
        if (this.drawing && this.shapeStart) {
          const pts = buildShape(this.shape, this.shapeStart[0], this.shapeStart[1], x, y);
          if (this.distance(this.shapeStart, [x, y]) > 4) {
            this.commitStroke(p, {
              tool: "pen",
              kind: "poly",
              color: this.color,
              size: this.size,
              points: pts,
            });
          }
          this.clearLive();
        }
        this.drawing = false;
        this.shapeStart = null;
      } else if (this.tool === "select") {
        if (this.moving) {
          this.moving = false;
          const [dx, dy] = this.moveTotal;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            const sel = this.selection.slice();
            this.pushUndo({
              page: p,
              undo: () => this.translateStrokes(sel, -dx, -dy),
              do: () => this.translateStrokes(sel, dx, dy),
            });
            this.markDirty();
          }
        } else if (this.lasso) {
          this.finishLasso(p);
          this.drawSelChrome(liveCtx);
        }
      } else {
        this.finishFreeStroke(p);
      }
      this.activePointerId = null;
    };

    live.onpointerup = end;
    live.onpointercancel = end;
  }

  private resetDrawState() {
    this.drawing = false;
    this.activePointerId = null;
    this.cur = [];
    this.shapeStart = null;
    this.moving = false;
    this.lasso = null;
  }

  private finishFreeStroke(p: Page) {
    this.drawing = false;
    if (!this.cur.length) {
      this.cur = [];
      return;
    }
    const stroke: Stroke = {
      tool: this.tool === "highlighter" ? "highlighter" : "pen",
      color: this.color,
      size: this.size,
      points: this.cur,
    };
    this.cur = [];
    this.clearLive();
    this.commitStroke(p, stroke);
  }

  private commitStroke(p: Page, stroke: Stroke) {
    p.strokes.push(stroke);
    if (this.ink) drawStroke(this.ink.getContext("2d")!, stroke);
    this.pushUndo({
      page: p,
      undo: () => {
        const i = p.strokes.indexOf(stroke);
        if (i >= 0) p.strokes.splice(i, 1);
      },
      do: () => p.strokes.push(stroke),
    });
    this.markDirty();
  }

  private distance(a: [number, number], b: number[]) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  // ---- selection ------------------------------------------------------------
  private selBBox(): [number, number, number, number] | null {
    if (!this.selection.length) return null;
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const s of this.selection)
      for (const pt of s.points) {
        minX = Math.min(minX, pt[0]);
        minY = Math.min(minY, pt[1]);
        maxX = Math.max(maxX, pt[0]);
        maxY = Math.max(maxY, pt[1]);
      }
    return [minX, minY, maxX, maxY];
  }

  private pointInSelBBox(x: number, y: number): boolean {
    const b = this.selBBox();
    if (!b) return false;
    const pad = 20;
    return x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
  }

  private drawLasso(ctx: CanvasRenderingContext2D) {
    if (!this.live || !this.lasso) return;
    ctx.clearRect(0, 0, this.live.width, this.live.height);
    ctx.save();
    ctx.strokeStyle = "#1f61c4";
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(this.lasso[0][0], this.lasso[0][1]);
    for (let i = 1; i < this.lasso.length; i++)
      ctx.lineTo(this.lasso[i][0], this.lasso[i][1]);
    ctx.stroke();
    ctx.restore();
  }

  private drawSelChrome(ctx: CanvasRenderingContext2D) {
    if (!this.live) return;
    ctx.clearRect(0, 0, this.live.width, this.live.height);
    const b = this.selBBox();
    if (!b) {
      if (this.selBarEl) this.selBarEl.style.display = "none";
      return;
    }
    ctx.save();
    ctx.strokeStyle = "#1f61c4";
    ctx.setLineDash([10, 6]);
    ctx.lineWidth = 2;
    const pad = 12;
    ctx.strokeRect(b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad);
    ctx.restore();
    if (this.selBarEl) this.selBarEl.style.display = "flex";
  }

  private finishLasso(p: Page) {
    if (!this.lasso || this.lasso.length < 3) {
      this.lasso = null;
      return;
    }
    const poly = this.lasso;
    this.lasso = null;
    const sel: Stroke[] = [];
    for (const s of p.strokes) {
      let inside = 0;
      for (const pt of s.points)
        if (this.pointInPoly(poly, pt[0], pt[1])) inside++;
      if (s.points.length && inside / s.points.length >= 0.4) sel.push(s);
    }
    this.selection = sel;
    if (!sel.length) new Notice("Nothing selected — draw a loop around strokes.");
  }

  private pointInPoly(poly: number[][], x: number, y: number): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0],
        yi = poly[i][1],
        xj = poly[j][0],
        yj = poly[j][1];
      const intersect =
        yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  private translateStrokes(strokes: Stroke[], dx: number, dy: number) {
    for (const s of strokes)
      for (const pt of s.points) {
        pt[0] += dx;
        pt[1] += dy;
      }
    const p = this.nb.pages[this.current];
    if (p) this.redrawInk(p);
    if (this.live) this.drawSelChrome(this.live.getContext("2d")!);
  }

  private translateSelection(dx: number, dy: number) {
    for (const s of this.selection)
      for (const pt of s.points) {
        pt[0] += dx;
        pt[1] += dy;
      }
  }

  private deleteSelection() {
    const p = this.nb.pages[this.current];
    if (!p || !this.selection.length) return;
    const removed = this.selection
      .map((s) => ({ index: p.strokes.indexOf(s), stroke: s }))
      .filter((r) => r.index >= 0);
    for (const r of removed.slice().sort((a, b) => b.index - a.index))
      p.strokes.splice(r.index, 1);
    this.pushUndo({
      page: p,
      undo: () =>
        removed
          .slice()
          .sort((a, b) => a.index - b.index)
          .forEach((r) => p.strokes.splice(r.index, 0, r.stroke)),
      do: () =>
        removed.forEach((r) => {
          const i = p.strokes.indexOf(r.stroke);
          if (i >= 0) p.strokes.splice(i, 1);
        }),
    });
    this.clearSelection();
    this.redrawInk(p);
    this.markDirty();
  }

  private duplicateSelection() {
    const p = this.nb.pages[this.current];
    if (!p || !this.selection.length) return;
    const clones = this.selection.map((s) => {
      const c: Stroke = JSON.parse(JSON.stringify(s));
      c.points = c.points.map((pt) => [pt[0] + 36, pt[1] + 36, pt[2] ?? 0.5]);
      return c;
    });
    for (const c of clones) p.strokes.push(c);
    this.pushUndo({
      page: p,
      undo: () =>
        clones.forEach((c) => {
          const i = p.strokes.indexOf(c);
          if (i >= 0) p.strokes.splice(i, 1);
        }),
      do: () => clones.forEach((c) => p.strokes.push(c)),
    });
    this.selection = clones;
    this.redrawInk(p);
    if (this.live) this.drawSelChrome(this.live.getContext("2d")!);
    this.markDirty();
  }

  private clearSelection() {
    this.selection = [];
    this.lasso = null;
    this.moving = false;
    if (this.selBarEl) this.selBarEl.style.display = "none";
    this.clearLive();
  }

  // ---- undo / redo ----------------------------------------------------------
  private pushUndo(cmd: UndoCmd) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
  }
  private undo() {
    const c = this.undoStack.pop();
    if (!c) return;
    c.undo();
    this.redoStack.push(c);
    this.afterHistory(c);
  }
  private redo() {
    const c = this.redoStack.pop();
    if (!c) return;
    c.do();
    this.undoStack.push(c);
    this.afterHistory(c);
  }
  private afterHistory(c: UndoCmd) {
    const idx = this.nb.pages.indexOf(c.page);
    this.clearSelection();
    if (idx >= 0 && idx !== this.current) {
      this.current = idx;
      void this.renderPage();
    } else if (idx >= 0) {
      this.redrawInk(c.page);
    }
    this.markDirty();
  }

  // ---- tags & properties (companion markdown note) --------------------------
  private companionPath(): string | null {
    if (!this.file) return null;
    return this.file.path.replace(/\.ink$/i, ".md");
  }

  private async getCompanionFile(create: boolean): Promise<TFile | null> {
    const path = this.companionPath();
    if (!path) return null;
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    if (!create) return null;
    const name = this.file ? this.file.name : "notebook.ink";
    const base = this.file ? this.file.basename : "Notebook";
    const content = `---\ntags: []\n---\n\n# ${base}\n\nHandwritten notebook: [[${name}]]\n`;
    return await this.app.vault.create(path, content);
  }

  private async loadCompanionMeta() {
    try {
      const f = await this.getCompanionFile(false);
      if (!f) {
        this.refreshMeta();
        return;
      }
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (fm) {
        this.nb.tags = Array.isArray(fm.tags)
          ? fm.tags.map(String)
          : fm.tags
          ? [String(fm.tags)]
          : [];
        const props: Record<string, string> = {};
        for (const k of Object.keys(fm)) {
          if (k === "tags" || k === "position") continue;
          props[k] = String(fm[k]);
        }
        this.nb.props = props;
      }
    } catch (e) {
      console.error("InkPages: loadCompanionMeta", e);
    }
    this.refreshMeta();
  }

  private refreshMeta() {
    if (!this.tagbarEl) return;
    this.tagbarEl.empty();
    const tags = this.nb.tags ?? [];
    const props = this.nb.props ?? {};
    if (!tags.length && !Object.keys(props).length) {
      this.tagbarEl.createSpan({ cls: "ip-meta-empty", text: "no tags yet" });
    }
    for (const t of tags) {
      const chip = this.tagbarEl.createEl("button", {
        cls: "ip-chip ip-tagchip",
        text: "#" + t,
      });
      chip.onclick = (e) => {
        const m = new Menu();
        m.addItem((i) =>
          i.setTitle("Remove tag").onClick(() => this.removeTag(t))
        );
        m.showAtMouseEvent(e as MouseEvent);
      };
    }
    for (const k of Object.keys(props)) {
      const chip = this.tagbarEl.createEl("button", {
        cls: "ip-chip ip-propchip",
        text: `${k}: ${props[k]}`,
      });
      chip.onclick = (e) => {
        const m = new Menu();
        m.addItem((i) =>
          i.setTitle("Remove property").onClick(() => this.removeProp(k))
        );
        m.showAtMouseEvent(e as MouseEvent);
      };
    }
  }

  private sanitizeTag(raw: string): string {
    return raw
      .trim()
      .replace(/^#+/, "")
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}_/\-]/gu, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  }

  private async addTagFlow() {
    const raw = await captureHandwrittenText(this.app, this.plugin, {
      title: "Handwrite a tag",
      applyLabel: "Add tag",
    });
    if (!raw) return;
    const tag = this.sanitizeTag(raw);
    if (!tag) {
      new Notice("That didn't produce a valid tag.");
      return;
    }
    const f = await this.getCompanionFile(true);
    if (!f) {
      new Notice("Save the notebook first, then add tags.");
      return;
    }
    await this.app.fileManager.processFrontMatter(f, (fm) => {
      const arr = Array.isArray(fm.tags)
        ? fm.tags.slice()
        : fm.tags
        ? [fm.tags]
        : [];
      if (!arr.includes(tag)) arr.push(tag);
      fm.tags = arr;
    });
    const t = this.nb.tags ?? (this.nb.tags = []);
    if (!t.includes(tag)) t.push(tag);
    this.markDirty();
    this.refreshMeta();
    new Notice(`Added #${tag}`);
  }

  private async addPropertyFlow() {
    const key = await captureHandwrittenText(this.app, this.plugin, {
      title: "Property name (e.g. subject, status)",
      applyLabel: "Next",
    });
    if (!key) return;
    const cleanKey = key.trim().replace(/\s+/g, "_");
    const val = await captureHandwrittenText(this.app, this.plugin, {
      title: `Value for "${cleanKey}"`,
      applyLabel: "Set",
    });
    if (val === null) return;
    const f = await this.getCompanionFile(true);
    if (!f) {
      new Notice("Save the notebook first, then add properties.");
      return;
    }
    await this.app.fileManager.processFrontMatter(f, (fm) => {
      fm[cleanKey] = val;
    });
    (this.nb.props ?? (this.nb.props = {}))[cleanKey] = val;
    this.markDirty();
    this.refreshMeta();
    new Notice(`Set ${cleanKey}: ${val}`);
  }

  private async removeTag(tag: string) {
    const f = await this.getCompanionFile(false);
    if (f)
      await this.app.fileManager.processFrontMatter(f, (fm) => {
        if (Array.isArray(fm.tags))
          fm.tags = fm.tags.filter((t: any) => String(t) !== tag);
      });
    this.nb.tags = (this.nb.tags ?? []).filter((t) => t !== tag);
    this.markDirty();
    this.refreshMeta();
  }

  private async removeProp(key: string) {
    const f = await this.getCompanionFile(false);
    if (f)
      await this.app.fileManager.processFrontMatter(f, (fm) => {
        delete fm[key];
      });
    if (this.nb.props) delete this.nb.props[key];
    this.markDirty();
    this.refreshMeta();
  }

  // ---- export ---------------------------------------------------------------
  private async exportPdf() {
    try {
      new Notice("Exporting PDF…");
      let sourceBytes: ArrayBuffer | null = null;
      if (this.nb.source) {
        const path = normalizePath(this.nb.source.path);
        if (await this.app.vault.adapter.exists(path))
          sourceBytes = await this.app.vault.adapter.readBinary(path);
      }
      const pdfBytes = await exportNotebookToPdf(this.nb, sourceBytes);
      const base = this.file ? this.file.basename : "notebook";
      const dir = this.file?.parent?.path ?? "";
      const mk = (suffix: string) =>
        normalizePath((dir ? dir + "/" : "") + base + suffix + ".pdf");
      let outPath = mk(" (export)");
      let n = 2;
      while (await this.app.vault.adapter.exists(outPath)) outPath = mk(` (export ${n++})`);
      const ab = pdfBytes.buffer.slice(
        pdfBytes.byteOffset,
        pdfBytes.byteOffset + pdfBytes.byteLength
      ) as ArrayBuffer;
      await this.app.vault.createBinary(outPath, ab);
      new Notice(`Exported → ${outPath}`);
      const f = this.app.vault.getAbstractFileByPath(outPath);
      if (f instanceof TFile) this.app.workspace.getLeaf(true).openFile(f);
    } catch (e) {
      console.error("InkPages export failed", e);
      new Notice("Export failed — see console.");
    }
  }
}
