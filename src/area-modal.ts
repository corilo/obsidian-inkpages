// "Lined area": after you drag a box on a page, choose the lines to put in
// it (how many, grid, style, colour) and which pages get it. The dialog sits
// at the bottom of the screen without dimming it, so the live preview on the
// page stays visible while you adjust.

import { App, Modal, Setting } from "obsidian";
import { RuleSpec, RuleStyle } from "./model";

export interface AreaChoice {
  rule: RuleSpec;
  scope: "page" | "all" | "range";
  from: number; // 1-based, for "range"
  to: number;
}

export interface AreaModalOpts {
  h: number; // box height in page px (for a sensible default line count)
  atTop?: boolean; // show at the top right (the box is in the lower half)
  pageNum: number;
  pageCount: number;
  onPreview: (rule: RuleSpec) => void;
  onDone: (c: AreaChoice | null) => void;
}

const COLORS = ["#b9cbe0", "#9aa7b4", "#c7c7c7", "#8a8a8a", "#555555", "#e6b0b0"];

export class AreaModal extends Modal {
  private rule: RuleSpec;
  private applyTo: AreaChoice["scope"] = "page";
  private from: number;
  private to: number;
  private done = false;
  private countEl?: HTMLElement;
  private colsEl?: HTMLElement;
  private colsCtl?: { setDisabled(d: boolean): unknown };
  private rangeRow?: HTMLElement;

  constructor(app: App, private opts: AreaModalOpts) {
    super(app);
    // about the spacing of medium ruled paper (62 px), at least one line
    const lines = Math.max(1, Math.min(60, Math.round(opts.h / 62)));
    this.rule = { lines, cols: 0, square: false, hSpacing: 0, vSpacing: 0, margin: 0, color: COLORS[0], style: "solid" };
    this.from = opts.pageNum;
    this.to = opts.pageCount;
  }

  onOpen() {
    (this as any).containerEl?.addClass?.("ip-area-modal-wrap");
    this.modalEl.addClass("ip-area-modal");
    if (this.opts.atTop) this.modalEl.addClass("ip-area-top");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Lines in this area" });

    const lines = new Setting(contentEl).setName("Lines").setDesc("How many lines in the box.");
    this.countEl = lines.controlEl.createSpan({ cls: "ip-tpl-count" });
    lines.addSlider((s) =>
      s
        .setLimits(1, 60, 1)
        .setValue(this.rule.lines ?? 1)
        .setDynamicTooltip()
        .onChange((v) => this.edit({ lines: v }))
    );
    new Setting(contentEl)
      .setName("Square grid")
      .addToggle((t) => t.setValue(false).onChange((v) => this.edit({ square: v })));
    const cols = new Setting(contentEl).setName("Vertical lines").setDesc("0 = none (when not a square grid).");
    this.colsEl = cols.controlEl.createSpan({ cls: "ip-tpl-count" });
    cols.addSlider((s) => {
      this.colsCtl = s;
      s.setLimits(0, 40, 1)
        .setValue(0)
        .setDynamicTooltip()
        .onChange((v) => this.edit({ cols: v }));
    });
    new Setting(contentEl).setName("Style").addDropdown((d) =>
      d
        .addOption("solid", "Solid")
        .addOption("dashed", "Dashed")
        .addOption("dotted", "Dotted")
        .setValue("solid")
        .onChange((v) => this.edit({ style: v as RuleStyle }))
    );
    const col = new Setting(contentEl).setName("Colour");
    const sw = col.controlEl.createDiv({ cls: "ip-tpl-swatches" });
    for (const c of COLORS) {
      const dot = sw.createDiv({ cls: "ip-swatch" });
      dot.style.background = c;
      dot.setAttr("aria-label", c);
      dot.onclick = () => this.edit({ color: c });
    }

    new Setting(contentEl).setName("Add to").addDropdown((d) =>
      d
        .addOption("page", `This page (${this.opts.pageNum})`)
        .addOption("all", `All ${this.opts.pageCount} pages`)
        .addOption("range", "Pages from … to …")
        .setValue("page")
        .onChange((v) => {
          this.applyTo = v as AreaChoice["scope"];
          this.sync();
        })
    );
    this.rangeRow = contentEl.createDiv({ cls: "ip-area-range" });
    this.rangeRow.createSpan({ text: "Pages " });
    const num = (v: number, set: (n: number) => void) => {
      const i = this.rangeRow!.createEl("input", { attr: { type: "number", min: "1", max: String(this.opts.pageCount) } });
      i.value = String(v);
      i.oninput = () => set(Math.round(Number(i.value)) || 1);
      return i;
    };
    num(this.from, (n) => (this.from = n));
    this.rangeRow.createSpan({ text: " to " });
    num(this.to, (n) => (this.to = n));

    const foot = contentEl.createDiv({ cls: "ip-confirm-row" });
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    foot.createEl("button", { text: "Add lines", cls: "mod-cta" }).onclick = () => {
      this.done = true;
      const n = this.opts.pageCount;
      const a = Math.max(1, Math.min(n, Math.min(this.from, this.to)));
      const b = Math.max(1, Math.min(n, Math.max(this.from, this.to)));
      this.opts.onDone({ rule: { ...this.rule }, scope: this.applyTo, from: a, to: b });
      this.close();
    };
    this.sync();
  }
  private edit(patch: Partial<RuleSpec>) {
    this.rule = { ...this.rule, ...patch };
    this.sync();
  }
  private sync() {
    this.countEl?.setText(String(this.rule.lines ?? 0));
    this.colsEl?.setText(this.rule.square ? "square" : String(this.rule.cols ?? 0));
    this.colsCtl?.setDisabled(!!this.rule.square);
    if (this.rangeRow) this.rangeRow.style.display = this.applyTo === "range" ? "" : "none";
    this.opts.onPreview({ ...this.rule });
  }
  onClose() {
    this.contentEl.empty();
    if (!this.done) this.opts.onDone(null);
  }
}
