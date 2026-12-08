import { App, Modal, Setting, setIcon } from "obsidian";
import { Page, TemplateId, RuleSpec, RuleStyle, DEFAULT_RULE, UserTemplate } from "./model";
import { geometryForPage, drawGeometryToCanvas, TEMPLATE_LABELS } from "./templates";

export type ApplyScope = "page" | "all" | "default";

export interface TemplateGalleryOpts {
  page: Page;
  onApply: (
    scope: ApplyScope,
    template: TemplateId,
    rule?: RuleSpec,
    user?: UserTemplate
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
    label: "Ruled · wide",
    template: "custom",
    rule: { hSpacing: 82, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Ruled · medium",
    template: "custom",
    rule: { hSpacing: 62, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Ruled · narrow",
    template: "custom",
    rule: { hSpacing: 44, vSpacing: 0, margin: 70, color: "#b9cbe0", style: "solid", marginLine: true },
  },
  {
    label: "Grid · small",
    template: "custom",
    rule: { hSpacing: 40, vSpacing: 40, margin: 48, color: "#c7c7c7", style: "solid", marginLine: false },
  },
  {
    label: "Grid · large",
    template: "custom",
    rule: { hSpacing: 64, vSpacing: 64, margin: 48, color: "#c7c7c7", style: "solid", marginLine: false },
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
];

export class TemplateGalleryModal extends Modal {
  private template: TemplateId;
  private rule: RuleSpec;
  private user: UserTemplate | null = null;
  private previewCanvas!: HTMLCanvasElement;
  private presetBtns: { el: HTMLElement; p: Preset }[] = [];
  private userRow!: HTMLElement;
  private userBtns: { el: HTMLElement; t: UserTemplate }[] = [];

  constructor(app: App, private opts: TemplateGalleryOpts) {
    super(app);
    const p = opts.page;
    if (p.template === "custom" && p.rule) {
      this.template = "custom";
      this.rule = { ...p.rule };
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
          if (p.rule) this.rule = { ...p.rule };
          this.refresh();
        };
        this.presetBtns.push({ el: b, p });
      }
    }
    presets.createDiv({ cls: "ip-tpl-section", text: "My templates" });
    this.userRow = presets.createDiv({ cls: "ip-tpl-presets" });
    this.renderUserRow();

    contentEl.createDiv({ cls: "ip-tpl-section", text: "Lines (custom)" });

    new Setting(contentEl)
      .setName("Horizontal spacing")
      .setDesc("Distance between horizontal lines (0 = none).")
      .addSlider((s) =>
        s
          .setLimits(0, 200, 2)
          .setValue(this.rule.hSpacing)
          .setDynamicTooltip()
          .onChange((v) => this.editRule({ hSpacing: v }))
      );

    new Setting(contentEl)
      .setName("Vertical spacing")
      .setDesc("Distance between vertical lines (0 = none).")
      .addSlider((s) =>
        s
          .setLimits(0, 200, 2)
          .setValue(this.rule.vSpacing)
          .setDynamicTooltip()
          .onChange((v) => this.editRule({ vSpacing: v }))
      );

    new Setting(contentEl)
      .setName("Margin")
      .addSlider((s) =>
        s
          .setLimits(0, 200, 2)
          .setValue(this.rule.margin)
          .setDynamicTooltip()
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
          setTimeout(() => x.removeClass("ip-armed"), 3000);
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
    this.drawPreview();
  }

  private sameRule(a: RuleSpec, b: RuleSpec) {
    return (
      a.hSpacing === b.hSpacing &&
      a.vSpacing === b.vSpacing &&
      a.margin === b.margin &&
      a.color === b.color &&
      a.style === b.style &&
      !!a.marginLine === !!b.marginLine
    );
  }

  private drawPreview() {
    const p = this.opts.page;
    const w = p.w;
    let h = p.h;
    const PREV = 240;
    if (this.template === "image" && this.user) {
      h = Math.round(w * (this.user.h / this.user.w));
      const cv = this.previewCanvas;
      cv.width = PREV;
      cv.height = Math.round(PREV * (h / w));
      const ctx = cv.getContext("2d")!;
      ctx.fillStyle = "#fff";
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
    const ctx = cv.getContext("2d")!;
    const s = PREV / w;
    ctx.save();
    ctx.scale(s, s);
    const fake = {
      ...p,
      template: this.template,
      rule: this.template === "custom" ? this.rule : undefined,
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
      this.template === "image" ? this.user! : undefined
    );
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}
