// Draw one notebook page (background, tables, pictures, ink, text boxes) onto
// a canvas, without the editor. Used by the Pages panel thumbnails and by
// pages embedded in Markdown notes (![[Notebook.ink#p=…]]).
import { App } from "obsidian";
import { Page, PAGE_PX, TEXT_SPACING, HL_ALPHA } from "./model";
import { drawStroke } from "./ink";
import { drawPageAreas } from "./templates";
import { drawTableCanvas, paperOf } from "./tables";
import { hiddenLayers, strokeVisible } from "./layers";
import { drawPageBackground, loadVaultImage, cachedVaultImage } from "./usertemplates";

export interface DrawOpts {
  // the rendered PDF page under the ink (PDF pages)
  pdfBg?: HTMLCanvasElement;
  // only this part of the page, in page units: [x0, y0, x1, y1]
  region?: [number, number, number, number];
  // draw inserted pictures (they must be loaded: see loadPageImages)
  images?: boolean;
}

// Load the pictures a page needs (template image, inserted pictures).
export async function loadPageImages(app: App, page: Page, withInserted = true): Promise<void> {
  const paths: string[] = [];
  if (page.kind === "template" && page.bgImage) paths.push(page.bgImage);
  if (withInserted) for (const im of page.images || []) paths.push(im.path);
  await Promise.all(paths.map((p) => loadVaultImage(app, p)));
}

// Returns false when the page's template picture wasn't loaded yet.
export function drawPageImage(page: Page, canvas: HTMLCanvasElement, width: number, opts: DrawOpts = {}): boolean {
  const w = page.w || PAGE_PX.a4.w;
  const h = page.h || PAGE_PX.a4.h;
  const r = opts.region || [0, 0, w, h];
  const rw = Math.max(1, r[2] - r[0]);
  const rh = Math.max(1, r[3] - r[1]);
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(width * (rh / rw)));
  const ctx = canvas.getContext("2d")!;
  const s = canvas.width / rw;
  let ready = true;
  ctx.save();
  ctx.scale(s, s);
  ctx.translate(-r[0], -r[1]);
  if (page.kind === "template") {
    ready = drawPageBackground(ctx, page);
  } else if (opts.pdfBg) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(opts.pdfBg, 0, 0, w, h);
    drawPageAreas(ctx, page);
  } else {
    ctx.fillStyle = "#f3f3f3";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#aaa";
    ctx.font = `${Math.round(w / 12)}px sans-serif`;
    ctx.fillText(`PDF p.${page.pdfPage ?? "?"}`, w * 0.1, h * 0.14);
  }
  if (opts.images)
    for (const im of page.images || []) {
      const img = cachedVaultImage(im.path);
      if (!img) continue;
      const c = im.crop || { x: 0, y: 0, w: 1, h: 1 };
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      ctx.drawImage(img, c.x * nw, c.y * nh, c.w * nw, c.h * nh, im.x, im.y, im.w, im.h);
    }
  for (const t of page.tables || []) drawTableCanvas(ctx, t, paperOf(page.bgColor));
  const hiddenL = hiddenLayers(page);
  for (const st of page.strokes) if (strokeVisible(hiddenL, st)) drawStroke(ctx, st);
  ctx.textBaseline = "top";
  for (const tb of page.texts || []) {
    ctx.font = `${tb.italic ? "italic " : ""}${tb.bold ? "bold " : ""}${tb.size}px ${tb.serif === false ? "sans-serif" : "Georgia, serif"}`;
    const lh = tb.size * (tb.spacing || TEXT_SPACING);
    const lines: string[] = [];
    for (const para of tb.text.split("\n")) {
      let line = "";
      for (const wd of para.split(/\s+/)) {
        const trial = line ? line + " " + wd : wd;
        if (ctx.measureText(trial).width > tb.w && line) {
          lines.push(line);
          line = wd;
        } else line = trial;
      }
      lines.push(line);
    }
    if (tb.hl) {
      ctx.globalAlpha = HL_ALPHA;
      ctx.fillStyle = tb.hl;
      ctx.fillRect(tb.x, tb.y, tb.w, lines.length * lh);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = tb.color;
    lines.forEach((ln, k) => {
      if (!ln) return;
      const lw = ctx.measureText(ln).width;
      const dx = tb.align === "right" ? tb.w - lw : tb.align === "center" ? (tb.w - lw) / 2 : 0;
      ctx.fillText(ln, tb.x + Math.max(0, dx), tb.y + k * lh + (lh - tb.size) / 2);
    });
  }
  ctx.restore();
  return ready;
}
