// Crop a picture on the page (roadmap step 12). Non-destructive: the file in
// the vault is untouched; the page keeps which part of it to show, as
// fractions of the picture (0–1), so the crop can be changed or undone later.
//
// The whole picture is shown with the kept part framed; drag inside the frame
// to move it, its corners / sides to change it. Pen and finger both work.

import { App, Modal } from "obsidian";
import { Crop } from "./model";

const MIN = 0.04; // the smallest crop, as a fraction of a side

export function cropOf(c?: Crop): Crop {
  return c ? { ...c } : { x: 0, y: 0, w: 1, h: 1 };
}

// Keep a crop inside the picture and not too small.
export function clampCrop(c: Crop): Crop {
  let { x, y, w, h } = c;
  w = Math.min(1, Math.max(MIN, w));
  h = Math.min(1, Math.max(MIN, h));
  x = Math.min(1 - w, Math.max(0, x));
  y = Math.min(1 - h, Math.max(0, y));
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}

// The page box for a new crop, so the picture keeps its size and place on
// the page (only the edges move).
export function recropBox(
  box: { x: number; y: number; w: number; h: number },
  from: Crop,
  to: Crop
): { x: number; y: number; w: number; h: number } {
  const fw = box.w / from.w,
    fh = box.h / from.h; // the whole picture's size on the page
  const fx = box.x - from.x * fw,
    fy = box.y - from.y * fh;
  return {
    x: Math.round(fx + to.x * fw),
    y: Math.round(fy + to.y * fh),
    w: Math.max(8, Math.round(to.w * fw)),
    h: Math.max(8, Math.round(to.h * fh)),
  };
}

type Grab = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export class CropModal extends Modal {
  private crop: Crop;
  private stage!: HTMLElement;
  private frame!: HTMLElement;
  private shades: HTMLElement[] = [];
  private done = false;

  constructor(app: App, private src: string, start: Crop | undefined, private onDone: (c: Crop | null) => void) {
    super(app);
    this.crop = cropOf(start);
  }

  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("ip-crop-modal");
    contentEl.createEl("h3", { text: "Crop picture" });
    contentEl.createDiv({
      cls: "ip-crop-hint",
      text: "Drag the frame, or its corners and sides. The picture in your vault isn't changed.",
    });
    this.stage = contentEl.createDiv({ cls: "ip-crop-stage" });
    const img = this.stage.createEl("img", { cls: "ip-crop-img" });
    img.draggable = false;
    img.src = this.src;
    for (let i = 0; i < 4; i++) this.shades.push(this.stage.createDiv({ cls: "ip-crop-shade" }));
    this.frame = this.stage.createDiv({ cls: "ip-crop-frame" });
    for (const g of ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as Grab[])
      this.frame.createDiv({ cls: `ip-crop-h ip-crop-${g}`, attr: { "data-g": g } });
    const fit = () => {
      // the picture as large as fits, keeping its shape
      const nw = img.naturalWidth || 4,
        nh = img.naturalHeight || 3;
      const maxW = Math.min(window.innerWidth * 0.86, 820),
        maxH = window.innerHeight * 0.58;
      const k = Math.min(maxW / nw, maxH / nh);
      this.stage.style.width = Math.round(nw * k) + "px";
      this.stage.style.height = Math.round(nh * k) + "px";
      this.paint();
    };
    if (img.complete && img.naturalWidth) fit();
    else img.onload = fit;
    this.stage.addEventListener("pointerdown", (e) => this.down(e));

    const row = contentEl.createDiv({ cls: "ip-crop-btns" });
    row.createEl("button", { text: "Whole picture" }).onclick = () => {
      this.crop = { x: 0, y: 0, w: 1, h: 1 };
      this.paint();
    };
    row.createDiv({ cls: "ip-spacer" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const ok = row.createEl("button", { text: "Crop", cls: "mod-cta" });
    ok.onclick = () => {
      this.done = true;
      this.onDone(clampCrop(this.crop));
      this.close();
    };
  }

  onClose() {
    if (!this.done) this.onDone(null);
    this.contentEl.empty();
  }

  // the frame and the shaded parts outside it, from the crop
  private paint() {
    const W = this.stage.clientWidth,
      H = this.stage.clientHeight;
    const c = this.crop;
    const L = c.x * W,
      T = c.y * H,
      R = (c.x + c.w) * W,
      B = (c.y + c.h) * H;
    Object.assign(this.frame.style, { left: L + "px", top: T + "px", width: R - L + "px", height: B - T + "px" });
    const boxes = [
      [0, 0, W, T],
      [0, B, W, H - B],
      [0, T, L, B - T],
      [R, T, W - R, B - T],
    ];
    this.shades.forEach((s, i) => {
      const [x, y, w, h] = boxes[i];
      Object.assign(s.style, { left: x + "px", top: y + "px", width: Math.max(0, w) + "px", height: Math.max(0, h) + "px" });
    });
  }

  private down(e: PointerEvent) {
    e.preventDefault();
    const r = this.stage.getBoundingClientRect();
    const at = (ev: PointerEvent): [number, number] => [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height];
    const t = e.target as HTMLElement;
    let g: Grab | null = (t.dataset?.g as Grab) || null;
    const [x0, y0] = at(e);
    const c0 = { ...this.crop };
    if (!g) {
      // inside the frame: move it; outside: start a new frame there
      const inside = x0 >= c0.x && x0 <= c0.x + c0.w && y0 >= c0.y && y0 <= c0.y + c0.h;
      if (inside) g = "move";
      else {
        c0.x = x0;
        c0.y = y0;
        c0.w = MIN;
        c0.h = MIN;
        g = "se";
      }
    }
    try {
      this.stage.setPointerCapture(e.pointerId);
    } catch (_) {
      /* ignore */
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const [x, y] = at(ev);
      const dx = x - x0,
        dy = y - y0;
      let { x: cx, y: cy, w: cw, h: ch } = c0;
      if (g === "move") {
        cx += dx;
        cy += dy;
      } else {
        if (g.includes("w")) {
          const nx = Math.min(c0.x + c0.w - MIN, Math.max(0, c0.x + dx));
          cw = c0.x + c0.w - nx;
          cx = nx;
        }
        if (g.includes("e")) cw = Math.min(1 - c0.x, Math.max(MIN, c0.w + dx));
        if (g.includes("n")) {
          const ny = Math.min(c0.y + c0.h - MIN, Math.max(0, c0.y + dy));
          ch = c0.y + c0.h - ny;
          cy = ny;
        }
        if (g.includes("s")) ch = Math.min(1 - c0.y, Math.max(MIN, c0.h + dy));
      }
      this.crop = clampCrop({ x: cx, y: cy, w: cw, h: ch });
      this.paint();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.stage.removeEventListener("pointermove", move);
      this.stage.removeEventListener("pointerup", up);
      this.stage.removeEventListener("pointercancel", up);
    };
    this.stage.addEventListener("pointermove", move);
    this.stage.addEventListener("pointerup", up);
    this.stage.addEventListener("pointercancel", up);
  }
}
