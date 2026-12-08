import { App, Modal, Setting } from "obsidian";
import { Page, TemplateId, RuleSpec, RuleStyle, DEFAULT_RULE } from "./model";
import { geometryForPage, drawGeometryToCanvas } from "./templates";

export type ApplyScope = "page" | "all" | "default";

export interface TemplateGalleryOpts {
  page: Page;
  onApply: (scope: ApplyScope, template: TemplateId, rule?: RuleSpec) => void;
}

interface Preset {
  label: string;
  template: TemplateId;
  rule?: RuleSpec;
}

const RULE_COLORS = ["#b9cbe0", "#c7c7c7", "#e2e2e2", "#9aa7b4", "#e6b0b0"];

const PRESETS: Preset[] = [
  { label: "Blank", template: "blank" },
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
  { label: "Cornell", template: "cornell" },
  { label: "Music", template: "music" },
];

export class TemplateGalleryModal extends Modal {
  private template: TemplateId;
  private rule: RuleSpec;
  private previewCanvas!: HTMLCanvasElement;
  private presetRow!: HTMLElement;

  constructor(app: App, private opts: TemplateGalleryOpts) {
    super(app);
    const p = opts.page;
    if (p.template === "custom" && p.rule) {
      this.template = "custom";
      this.rule = { ...p.rule };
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
    presets.createDiv({ cls: "ip-tpl-section", text: "Presets" });
    this.presetRow = presets.createDiv({ cls: "ip-tpl-presets" });
    for (const p of PRESETS) {
      const b = this.presetRow.createEl("button", { cls: "ip-tpl-preset", text: p.label });
      b.onclick = () => {
        this.template = p.template;
        if (p.rule) this.rule = { ...p.rule };
        this.refresh();
      };
    }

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

  private editRule(patch: Partial<RuleSpec>) {
    this.rule = { ...this.rule, ...patch };
    this.template = "custom"; // editing lines means a custom ruling
    this.refresh();
  }

  private refresh() {
    // highlight the active preset
    const labels = PRESETS.map((p) => p.label);
    Array.from(this.presetRow.children).forEach((c, i) => {
      const active =
        (this.template !== "custom" && PRESETS[i].template === this.template) ||
        (this.template === "custom" &&
          PRESETS[i].template === "custom" &&
          PRESETS[i].rule &&
          this.sameRule(PRESETS[i].rule!, this.rule));
      (c as HTMLElement).toggleClass("ip-active", !!active);
    });
    void labels;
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
    const h = p.h;
    const PREV = 240;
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
    this.opts.onApply(
      scope,
      this.template,
      this.template === "custom" ? this.rule : undefined
    );
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}
