import { App, Modal, Setting, setIcon } from "obsidian";
import {
  Page,
  TemplateId,
  RuleSpec,
  RuleStyle,
  DEFAULT_RULE,
  UserTemplate,
  PageSize,
  Orientation,
  PAGE_PX,
  PAGE_SIZE_LABELS,
  pageDims,
  detectSize,
} from "./model";
import { geometryForPage, drawGeometryToCanvas, STUDY_SHEETS, isStudyPage, TEMPLATE_LABELS, ruleSpacing } from "./templates";

export type ApplyScope = "page" | "all" | "default";

// Page setup chosen in the dialog. size null = keep each page's size.
export interface PageSetup {
  size: PageSize | null;
  orientation: Orientation;
  bgColor: string;
}

export const PAPER_COLORS: { name: string; hex: string }[] = [
  { name: "White", hex: "#ffffff" },
  { name: "Cream", hex: "#f7f1e3" },
  { name: "Warm grey", hex: "#efece6" },
  { name: "Light grey", hex: "#ececec" },
  { name: "Pale yellow", hex: "#fff8d6" },
  { name: "Pale blue", hex: "#eaf2fb" },
  { name: "Pale green", hex: "#ecf6ea" },
  { name: "Pale pink", hex: "#fbecef" },
];

export interface TemplateGalleryOpts {
  page: Page;
  onApply: (
    scope: ApplyScope,
    template: TemplateId,
    rule: RuleSpec | undefined,
    user: UserTemplate | undefined,
    setup: PageSetup
  ) => void;
  // the user's own templates + how to add/remove them and load their images
  userTemplates: UserTemplate[];
  onImport: (from: "device" | "vault") => Promise<UserTemplate | null>;
  onRemoveUser: (t: UserTemplate) => void;
  loadImage: (path: string) => Promise<HTMLImageElement | null>;
}

interface Preset {
  label: string;
  template: TemplateId;
  rule?: RuleSpec;
}

const RULE_COLORS = ["#b9cbe0", "#c7c7c7", "#e2e2e2", "#9aa7b4", "#e6b0b0"];

const PRESETS: Preset[] = [
  {
    label: "Ruled · wide (20)",
    template: "custom",
    rule: { lines: 20, cols: 0, hSpacing: 0, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Ruled · medium (26)",
    template: "custom",
    rule: { lines: 26, cols: 0, hSpacing: 0, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Ruled · narrow (36)",
    template: "custom",
    rule: { lines: 36, cols: 0, hSpacing: 0, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Grid · small",
    template: "custom",
    rule: { lines: 40, cols: 0, square: true, hSpacing: 0, vSpacing: 0, margin: 48, color: "#c7c7c7", style: "solid", marginLine: false },
  },
  {
    label: "Grid · large",
    template: "custom",
    rule: { lines: 26, cols: 0, square: true, hSpacing: 0, vSpacing: 0, margin: 48, color: "#c7c7c7", style: "solid", marginLine: false },
  },
  { label: "Dot grid", template: "dotted" },
  { label: "Graph paper", template: "graph" },
  { label: "Isometric", template: "isometric" },
  { label: "Semi-log", template: "semilog" },
  { label: "Music", template: "music" },
  { label: "Blank", template: "blank" },
];

const GROUPS: { name: string; items: Preset[] }[] = [
  { name: "Lines & grids", items: PRESETS },
  {
    name: "Planners",
    items: (["todo", "daily", "weekly", "monthly"] as TemplateId[]).map((t) => ({
      label: TEMPLATE_LABELS[t],
      template: t,
    })),
  },
  {
    name: "Study & creative",
    items: (["cornell", "cornell2", "practice", "storyboard"] as TemplateId[]).map((t) => ({
      label: TEMPLATE_LABELS[t],
      template: t,
    })),
  },
  { name: "Bible study", items: STUDY_SHEETS.map((t) => ({ label: TEMPLATE_LABELS[t], template: t })) },
];

export class TemplateGalleryModal extends Modal {
  private template: TemplateId;
  private rule: RuleSpec;
  private user: UserTemplate | null = null;
  private setup: PageSetup;
  private sizeSel!: HTMLSelectElement;
  private orientBtns: Partial<Record<Orientation, HTMLElement>> = {};
  private colorDots: { el: HTMLElement; hex: string }[] = [];
  private sizeNote!: HTMLElement;
  private previewCanvas!: HTMLCanvasElement;
  private presetBtns: { el: HTMLElement; p: Preset }[] = [];
  private userRow!: HTMLElement;
  private userBtns: { el: HTMLElement; t: UserTemplate }[] = [];
  private linesSlider?: { setValue(v: number): unknown };
  private colsSlider?: { setValue(v: number): unknown; setDisabled(d: boolean): unknown };
  private linesVal?: HTMLElement;
  private colsVal?: HTMLElement;
  private squareToggle?: { setValue(v: boolean): unknown };

  constructor(app: App, private opts: TemplateGalleryOpts) {
    super(app);
    const p = opts.page;
    const det = detectSize(p.w, p.h);
    this.setup = {
      size: det ? det.size : null,
      orientation: det ? det.orientation : p.w > p.h ? "landscape" : "portrait",
      bgColor: p.bgColor || "#ffffff",
    };
    if (p.template === "custom" && p.rule) {
      this.template = "custom";
      this.rule = this.asCounts({ ...p.rule }, p.w, p.h);
    } else if (p.template === "image") {
      this.template = "image";
      this.rule = { ...DEFAULT_RULE };
      this.user = opts.userTemplates.find((t) => t.path === p.bgImage) || null;
    } else {
      this.template = p.template || "blank";
      this.rule = { ...DEFAULT_RULE };
    }
  }

  onOpen() {
    this.modalEl.addClass("ip-tpl-modal");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Page template" });

    // ---- page setup: size, orientation, background colour
    const ps = contentEl.createDiv({ cls: "ip-ps" });
    const sizeWrap = ps.createDiv({ cls: "ip-ps-item" });
    sizeWrap.createDiv({ cls: "ip-tpl-section", text: "Page size" });
    this.sizeSel = sizeWrap.createEl("select", { cls: "dropdown" });
    if (!this.setup.size) this.sizeSel.createEl("option", { text: "Keep current size", value: "" });
    for (const k of Object.keys(PAGE_PX) as PageSize[])
      this.sizeSel.createEl("option", { text: PAGE_SIZE_LABELS[k], value: k });
    this.sizeSel.value = this.setup.size || "";
    this.sizeSel.onchange = () => {
      this.setup.size = (this.sizeSel.value || null) as PageSize | null;
      this.refresh();
    };
    const oWrap = ps.createDiv({ cls: "ip-ps-item" });
    oWrap.createDiv({ cls: "ip-tpl-section", text: "Orientation" });
    const oRow = oWrap.createDiv({ cls: "ip-ps-orient" });
    for (const o of ["portrait", "landscape"] as Orientation[]) {
      const b = oRow.createEl("button", { cls: "ip-ps-obtn" });
      setIcon(b.createSpan(), o === "portrait" ? "rectangle-vertical" : "rectangle-horizontal");
      b.createSpan({ text: o === "portrait" ? "Portrait" : "Landscape" });
      b.onclick = () => {
        this.setup.orientation = o;
        if (!this.setup.size) {
          // no preset chosen: rotate the current size
          this.setup.size = (detectSize(this.opts.page.w, this.opts.page.h)?.size ?? "a4");
          this.sizeSel.value = this.setup.size;
        }
        this.refresh();
      };
      this.orientBtns[o] = b;
    }
    const cWrap = ps.createDiv({ cls: "ip-ps-item" });
    cWrap.createDiv({ cls: "ip-tpl-section", text: "Paper colour" });
    const cRow = cWrap.createDiv({ cls: "ip-ps-colors" });
    for (const c of PAPER_COLORS) {
      const d = cRow.createEl("button", { cls: "ip-ps-color" });
      d.style.background = c.hex;
      d.setAttr("aria-label", c.name);
      d.onclick = () => {
        this.setup.bgColor = c.hex;
        this.refresh();
      };
      this.colorDots.push({ el: d, hex: c.hex });
    }
    this.sizeNote = contentEl.createDiv({ cls: "ip-ps-note" });

    const top = contentEl.createDiv({ cls: "ip-tpl-top" });
    const prevWrap = top.createDiv({ cls: "ip-tpl-prevwrap" });
    this.previewCanvas = prevWrap.createEl("canvas", { cls: "ip-tpl-preview" });

    const presets = top.createDiv({ cls: "ip-tpl-presets-wrap" });
    for (const g of GROUPS) {
      presets.createDiv({ cls: "ip-tpl-section", text: g.name });
      const row = presets.createDiv({ cls: "ip-tpl-presets" });
      for (const p of g.items) {
        const b = row.createEl("button", { cls: "ip-tpl-preset", text: p.label });
        b.onclick = () => {
          this.template = p.template;
          this.user = null;
          if (p.rule) {
            this.rule = { ...p.rule };
            this.syncRuleControls();
          }
          this.refresh();
        };
        this.presetBtns.push({ el: b, p });
      }
    }
    presets.createDiv({ cls: "ip-tpl-section", text: "My templates" });
    this.userRow = presets.createDiv({ cls: "ip-tpl-presets" });
    this.renderUserRow();

    contentEl.createDiv({ cls: "ip-tpl-section", text: "Lines (custom)" });

    const lines = new Setting(contentEl)
      .setName("Lines per page")
      .setDesc("How many lines to write on (0 = none). They're spread evenly between the margins.");
    this.linesVal = lines.controlEl.createSpan({ cls: "ip-tpl-count" });
    lines.addSlider((s) => {
      this.linesSlider = s;
      s.setLimits(0, 60, 1)
        .setValue(this.rule.lines ?? 0)
        .onChange((v) => this.editRule({ lines: v }));
    });

    new Setting(contentEl)
      .setName("Square grid")
      .setDesc("Add vertical lines with the same spacing as the lines, making squares.")
      .addToggle((t) => {
        this.squareToggle = t;
        t.setValue(!!this.rule.square).onChange((v) => this.editRule({ square: v }));
      });

    const cols = new Setting(contentEl)
      .setName("Vertical lines")
      .setDesc("How many vertical lines across the page (0 = none), when not a square grid.");
    this.colsVal = cols.controlEl.createSpan({ cls: "ip-tpl-count" });
    cols.addSlider((s) => {
      this.colsSlider = s;
      s.setLimits(0, 40, 1)
        .setValue(this.rule.cols ?? 0)
        .onChange((v) => this.editRule({ cols: v }));
    });

    new Setting(contentEl)
      .setName("Margin")
      .addSlider((s) =>
        s
          .setLimits(0, 200, 2)
          .setValue(this.rule.margin)
          .onChange((v) => this.editRule({ margin: v }))
      );

    new Setting(contentEl).setName("Line style").addDropdown((d) =>
      d
        .addOption("solid", "Solid")
        .addOption("dashed", "Dashed")
        .addOption("dotted", "Dotted")
        .setValue(this.rule.style)
        .onChange((v) => this.editRule({ style: v as RuleStyle }))
    );

    const colorSetting = new Setting(contentEl).setName("Line color");
    const sw = colorSetting.controlEl.createDiv({ cls: "ip-tpl-swatches" });
    for (const c of RULE_COLORS) {
      const dot = sw.createDiv({ cls: "ip-swatch" });
      dot.style.background = c;
      dot.onclick = () => this.editRule({ color: c });
    }

    new Setting(contentEl).setName("Red margin line").addToggle((t) =>
      t.setValue(!!this.rule.marginLine).onChange((v) =>
        this.editRule({ marginLine: v })
      )
    );

    const foot = contentEl.createDiv({ cls: "ip-tpl-foot" });
    foot.createEl("button", { text: "Apply to this page", cls: "mod-cta" }).onclick =
      () => this.apply("page");
    foot.createEl("button", { text: "All pages" }).onclick = () => this.apply("all");
    foot.createEl("button", { text: "Set as default" }).onclick = () =>
      this.apply("default");
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.close();

    this.refresh();
  }

  private renderUserRow() {
    const row = this.userRow;
    row.empty();
    this.userBtns = [];
    for (const t of this.opts.userTemplates) {
      const b = row.createEl("button", { cls: "ip-tpl-preset ip-tpl-user" });
      b.createSpan({ text: t.name });
      const x = b.createSpan({ cls: "ip-tpl-user-x" });
      setIcon(x, "x");
      x.setAttr("aria-label", "Remove from my templates");
      x.onclick = (e) => {
        e.stopPropagation();
        if (!x.hasClass("ip-armed")) {
          x.addClass("ip-armed");
          x.setAttr("title", "Tap again to remove");
          window.setTimeout(() => x.removeClass("ip-armed"), 3000);
          return;
        }
        this.opts.onRemoveUser(t);
        if (this.user === t) {
          this.user = null;
          this.template = "blank";
        }
        this.renderUserRow();
        this.refresh();
      };
      b.onclick = () => {
        this.template = "image";
        this.user = t;
        this.refresh();
        void this.opts.loadImage(t.path).then(() => this.drawPreview());
      };
      this.userBtns.push({ el: b, t });
    }
    const add = (label: string, from: "device" | "vault", icon: string) => {
      const b = row.createEl("button", { cls: "ip-tpl-preset ip-tpl-import" });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.onclick = async () => {
        const t = await this.opts.onImport(from);
        if (!t) return;
        this.template = "image";
        this.user = t;
        this.renderUserRow();
        this.refresh();
        void this.opts.loadImage(t.path).then(() => this.drawPreview());
      };
    };
    add("Import image / PDF page…", "device", "upload");
    add("From vault…", "vault", "folder-open");
  }

  private syncRuleControls() {
    this.linesSlider?.setValue(this.rule.lines ?? 0);
    this.colsSlider?.setValue(this.rule.cols ?? 0);
    this.squareToggle?.setValue(!!this.rule.square);
  }

  private editRule(patch: Partial<RuleSpec>) {
    this.rule = { ...this.rule, ...patch };
    this.template = "custom"; // editing lines means a custom ruling
    this.user = null;
    this.refresh();
  }

  private refresh() {
    // highlight the active preset
    for (const { el, p } of this.presetBtns) {
      const active =
        (this.template !== "custom" && this.template !== "image" && p.template === this.template) ||
        (this.template === "custom" && p.template === "custom" && p.rule && this.sameRule(p.rule, this.rule));
      el.toggleClass("ip-active", !!active);
    }
    for (const { el, t } of this.userBtns)
      el.toggleClass("ip-active", this.template === "image" && this.user === t);
    // page setup controls
    const img = this.template === "image";
    this.sizeSel.disabled = img;
    for (const o of Object.keys(this.orientBtns) as Orientation[]) {
      const b = this.orientBtns[o];
      b.toggleClass("ip-active", this.setup.orientation === o);
      (b as HTMLButtonElement).disabled = img;
    }
    for (const { el, hex } of this.colorDots)
      el.toggleClass("ip-active", hex.toLowerCase() === this.setup.bgColor.toLowerCase());
    this.sizeNote.setText(
      img
        ? "Image templates keep the image's shape, so size and orientation don't apply."
        : "Changing size or orientation doesn't scale existing writing."
    );
    const r = this.rule;
    this.linesVal?.setText(String(r.lines ?? 0));
    this.colsVal?.setText(r.square ? "square" : String(r.cols ?? 0));
    this.colsSlider?.setDisabled(!!r.square);
    this.drawPreview();
  }

  // Rulings saved before v0.20 store a spacing in pixels: turn it into the
  // number of lines it gives on this page, so the dialog can show counts.
  private asCounts(r: RuleSpec, w: number, h: number): RuleSpec {
    if (r.lines != null) return r;
    const { nh, nv } = ruleSpacing(r, w, h);
    const square = r.hSpacing > 0 && r.vSpacing === r.hSpacing;
    return { ...r, lines: nh, cols: square ? 0 : nv, square };
  }

  private sameRule(a: RuleSpec, b: RuleSpec) {
    return (
      (a.lines ?? 0) === (b.lines ?? 0) &&
      (a.cols ?? 0) === (b.cols ?? 0) &&
      !!a.square === !!b.square &&
      a.margin === b.margin &&
      a.color === b.color &&
      a.style === b.style &&
      !!a.marginLine === !!b.marginLine
    );
  }

  private drawPreview() {
    const p = this.opts.page;
    let w = p.w;
    let h = p.h;
    if (this.setup.size) {
      const d = pageDims(this.setup.size, this.setup.orientation);
      w = d.w;
      h = d.h;
    }
    const PREV = 240;
    if (this.template === "image" && this.user) {
      h = Math.round(w * (this.user.h / this.user.w));
      const cv = this.previewCanvas;
      cv.width = PREV;
      cv.height = Math.round(PREV * (h / w));
      const ctx = cv.getContext("2d");
      ctx.fillStyle = this.setup.bgColor;
      ctx.fillRect(0, 0, cv.width, cv.height);
      void this.opts.loadImage(this.user.path).then((img) => {
        if (!img || this.user == null || this.template !== "image") return;
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        ctx.strokeStyle = "#999";
        ctx.strokeRect(0.5, 0.5, cv.width - 1, cv.height - 1);
      });
      return;
    }
    const cv = this.previewCanvas;
    cv.width = PREV;
    cv.height = Math.round(PREV * (h / w));
    const ctx = cv.getContext("2d");
    const s = PREV / w;
    ctx.save();
    ctx.scale(s, s);
    const fake = {
      ...p,
      w,
      h,
      bgColor: this.setup.bgColor,
      template: this.template,
      rule: this.template === "custom" ? this.rule : undefined,
      emaw: p.template === this.template ? p.emaw : 2,
      sheetTop: isStudyPage(this.template) ? p.sheetTop : undefined,
    } as Page;
    drawGeometryToCanvas(ctx, geometryForPage(fake), w, h);
    ctx.restore();
    ctx.strokeStyle = "#999";
    ctx.strokeRect(0.5, 0.5, cv.width - 1, cv.height - 1);
  }

  private apply(scope: ApplyScope) {
    if (this.template === "image" && !this.user) return;
    this.opts.onApply(
      scope,
      this.template,
      this.template === "custom" ? this.rule : undefined,
      this.template === "image" ? this.user : undefined,
      { ...this.setup }
    );
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}
