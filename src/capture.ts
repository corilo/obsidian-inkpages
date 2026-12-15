import { App, Modal, Notice, Setting } from "obsidian";
import { recognizeHandwriting, recognizerName } from "./recognize";
import type InkPagesPlugin from "./main";

export interface CaptureOpts {
  title: string;
  initial?: string;
  lang?: string;
  applyLabel?: string;
}

// Opens a modal where the user writes with the pen, optionally recognizes it to
// text (online), can edit the text, and confirms. Resolves to the final string
// or null if cancelled.
export function captureHandwrittenText(
  app: App,
  plugin: InkPagesPlugin,
  opts: CaptureOpts
): Promise<string | null> {
  return new Promise((resolve) => {
    new HandwritingModal(app, plugin, opts, resolve).open();
  });
}

class HandwritingModal extends Modal {
  private strokes: number[][][] = [];
  private cur: number[][] | null = null;
  private canvas!: HTMLCanvasElement;
  private input!: HTMLInputElement;
  private chips!: HTMLElement;
  private recBtn?: HTMLButtonElement;
  private settled = false;

  constructor(
    app: App,
    private plugin: InkPagesPlugin,
    private opts: CaptureOpts,
    private resolve: (v: string | null) => void
  ) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-capture");
    contentEl.createEl("h3", { text: this.opts.title });
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "Write below with your pen, then Recognize — or just type.",
    });

    const canvas = contentEl.createEl("canvas", { cls: "ip-capture-canvas" });
    canvas.width = 680;
    canvas.height = 240;
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    const clearCanvas = () => {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // baseline guide
      ctx.strokeStyle = "#e0e0e0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, canvas.height * 0.72);
      ctx.lineTo(canvas.width, canvas.height * 0.72);
      ctx.stroke();
    };
    clearCanvas();

    const toXY = (e: PointerEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [
        (e.clientX - r.left) * (canvas.width / r.width),
        (e.clientY - r.top) * (canvas.height / r.height),
      ];
    };
    canvas.onpointerdown = (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      this.cur = [];
      this.strokes.push(this.cur);
      const [x, y] = toXY(e);
      this.cur.push([x, y]);
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
    };
    canvas.onpointermove = (e) => {
      if (!this.cur) return;
      e.preventDefault();
      const [x, y] = toXY(e);
      this.cur.push([x, y]);
      ctx.lineTo(x, y);
      ctx.stroke();
    };
    const endStroke = () => {
      this.cur = null;
    };
    canvas.onpointerup = endStroke;
    canvas.onpointercancel = endStroke;
    canvas.onpointerleave = endStroke;

    const row = contentEl.createDiv({ cls: "ip-capture-row" });
    const clearBtn = row.createEl("button", { text: "Clear" });
    clearBtn.onclick = () => {
      this.strokes = [];
      this.cur = null;
      clearCanvas();
      this.chips.empty();
    };

    const recBtn = row.createEl("button", {
      text: "Recognize ✨",
      cls: "mod-cta",
    });
    recBtn.onclick = () => this.recognize(recBtn);
    this.recBtn = recBtn;

    // Inline enable toggle — recognition is off by default (it sends your ink
    // to Google or MyScript), but you can turn it on right here, and it sticks.
    new Setting(contentEl)
      .setName("Online handwriting recognition")
      .setDesc(`Converts your ink to text with ${recognizerName()} (needs internet; change it in Settings → InkPages).`)
      .addToggle((t) =>
        t.setValue(this.plugin.settings.onlineOCR).onChange(async (v) => {
          this.plugin.settings.onlineOCR = v;
          await this.plugin.saveSettings();
          this.updateRecBtn();
        })
      );

    this.chips = contentEl.createDiv({ cls: "ip-capture-chips" });

    new Setting(contentEl)
      .setName("Text")
      .addText((t) => {
        this.input = t.inputEl;
        t.setValue(this.opts.initial ?? "");
        t.inputEl.addClass("ip-capture-input");
      })
      .settingEl.addClass("ip-capture-text");

    const foot = contentEl.createDiv({ cls: "ip-capture-foot" });
    const cancel = foot.createEl("button", { text: "Cancel" });
    cancel.onclick = () => this.finish(null);
    const apply = foot.createEl("button", {
      text: this.opts.applyLabel ?? "Apply",
      cls: "mod-cta",
    });
    apply.onclick = () => this.finish(this.input.value.trim() || null);

    this.updateRecBtn();
  }

  private updateRecBtn() {
    const on = this.plugin.settings.onlineOCR;
    if (!this.recBtn) return;
    this.recBtn.disabled = !on;
    this.recBtn.setText(on ? "Recognize ✨" : "Recognize (turn on above)");
  }

  private async recognize(btn: HTMLButtonElement) {
    if (!this.plugin.settings.onlineOCR) {
      new Notice(
        "Turn on online handwriting recognition in InkPages settings first."
      );
      return;
    }
    if (!this.strokes.length) {
      new Notice("Write something first.");
      return;
    }
    const old = btn.getText();
    btn.setText("…");
    btn.disabled = true;
    try {
      const cands = await recognizeHandwriting(
        this.strokes,
        this.canvas.width,
        this.canvas.height,
        this.opts.lang || this.plugin.settings.ocrLang || "en"
      );
      this.chips.empty();
      if (!cands.length) {
        new Notice("No match — try writing larger, or type it.");
      } else {
        this.input.value = cands[0];
        cands.slice(0, 8).forEach((c) => {
          const chip = this.chips.createEl("button", {
            cls: "ip-chip",
            text: c,
          });
          chip.onclick = () => (this.input.value = c);
        });
      }
    } catch (e) {
      console.error("InkPages recognize failed", e);
      new Notice("Recognition failed (network?). You can type instead.");
    } finally {
      btn.setText(old);
      btn.disabled = false;
    }
  }

  private finish(v: string | null) {
    if (this.settled) return;
    this.settled = true;
    this.resolve(v);
    this.close();
  }

  onClose() {
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.resolve(null);
    }
  }
}
