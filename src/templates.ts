// Template page geometry. A single source of truth that both the on-screen
// canvas renderer and the PDF exporter consume, so what you see matches what
// you export.

import { TemplateId } from "./model";

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}
export interface Dot {
  x: number;
  y: number;
  r: number;
  color: string;
}
export interface Geometry {
  bg: string; // page background colour
  lines: Line[];
  dots: Dot[];
}

const GREY = "#c7c7c7";
const BLUE = "#b9cbe0";
const RED = "#e6b0b0";

export function templateGeometry(
  id: TemplateId,
  w: number,
  h: number
): Geometry {
  const g: Geometry = { bg: "#ffffff", lines: [], dots: [] };
  const margin = Math.round(w * 0.055);

  const hline = (y: number, color = BLUE, width = 1.5) =>
    g.lines.push({ x1: margin, y1: y, x2: w - margin, y2: y, color, width });
  const vline = (x: number, color = GREY, width = 1.5, y1 = 0, y2 = h) =>
    g.lines.push({ x1: x, y1, x2: x, y2, color, width });

  switch (id) {
    case "blank":
      break;

    case "lined": {
      const gap = Math.round(h / 26);
      for (let y = margin + gap; y <= h - margin; y += gap) hline(y);
      // left margin rule
      vline(Math.round(w * 0.11), RED, 1.5, margin, h - margin);
      break;
    }

    case "narrow": {
      const gap = Math.round(h / 40);
      for (let y = margin + gap; y <= h - margin; y += gap) hline(y);
      vline(Math.round(w * 0.11), RED, 1.5, margin, h - margin);
      break;
    }

    case "grid": {
      const step = Math.round(w / 22);
      for (let x = margin; x <= w - margin; x += step)
        vline(x, GREY, 1, margin, h - margin);
      for (let y = margin; y <= h - margin; y += step)
        g.lines.push({ x1: margin, y1: y, x2: w - margin, y2: y, color: GREY, width: 1 });
      break;
    }

    case "dotted": {
      const step = Math.round(w / 22);
      for (let x = margin; x <= w - margin; x += step)
        for (let y = margin; y <= h - margin; y += step)
          g.dots.push({ x, y, r: 2.2, color: "#b5b5b5" });
      break;
    }

    case "cornell": {
      const cueX = Math.round(w * 0.3);
      const summaryY = Math.round(h * 0.82);
      const top = margin;
      // header rule
      hline(Math.round(h * 0.07), GREY, 1.5);
      // cue column divider
      vline(cueX, GREY, 1.5, Math.round(h * 0.07), summaryY);
      // summary divider
      g.lines.push({
        x1: margin,
        y1: summaryY,
        x2: w - margin,
        y2: summaryY,
        color: GREY,
        width: 1.5,
      });
      // faint note lines in the notes area
      const gap = Math.round(h / 26);
      for (let y = Math.round(h * 0.07) + gap; y < summaryY; y += gap)
        g.lines.push({
          x1: cueX,
          y1: y,
          x2: w - margin,
          y2: y,
          color: "#e2e2e2",
          width: 1,
        });
      void top;
      break;
    }

    case "music": {
      const staffGap = Math.round(h / 60);
      const groupGap = staffGap * 3;
      let y = margin + groupGap;
      while (y + staffGap * 4 <= h - margin) {
        for (let i = 0; i < 5; i++)
          g.lines.push({
            x1: margin,
            y1: y + i * staffGap,
            x2: w - margin,
            y2: y + i * staffGap,
            color: GREY,
            width: 1,
          });
        y += staffGap * 4 + groupGap;
      }
      break;
    }
  }
  return g;
}

export const TEMPLATE_LABELS: Record<TemplateId, string> = {
  blank: "Blank",
  lined: "Lined",
  narrow: "Narrow ruled",
  grid: "Grid",
  dotted: "Dot grid",
  cornell: "Cornell",
  music: "Music staff",
};

export const TEMPLATE_ORDER: TemplateId[] = [
  "lined",
  "narrow",
  "grid",
  "dotted",
  "cornell",
  "music",
  "blank",
];

export function drawTemplateToCanvas(
  ctx: CanvasRenderingContext2D,
  id: TemplateId,
  w: number,
  h: number
) {
  const g = templateGeometry(id, w, h);
  ctx.save();
  ctx.fillStyle = g.bg;
  ctx.fillRect(0, 0, w, h);
  for (const l of g.lines) {
    ctx.strokeStyle = l.color;
    ctx.lineWidth = l.width;
    ctx.beginPath();
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
    ctx.stroke();
  }
  for (const d of g.dots) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
