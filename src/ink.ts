// Handwriting rendering helpers built on perfect-freehand.

import { getStroke } from "perfect-freehand";
import { Stroke } from "./model";

export interface StrokeStyleOpts {
  // perfect-freehand options
  size: number;
}

export function penOutline(points: number[][], size: number): number[][] {
  return getStroke(points, {
    size,
    thinning: 0.6,
    smoothing: 0.55,
    streamline: 0.45,
    simulatePressure: false,
    last: true,
  }) as number[][];
}

// Turns a perfect-freehand outline into an SVG path string ("M .. L .. Z").
export function outlineToPath(outline: number[][]): string {
  if (!outline.length) return "";
  const d = ["M", outline[0][0].toFixed(2), outline[0][1].toFixed(2), "L"];
  for (let i = 1; i < outline.length; i++) {
    d.push(outline[i][0].toFixed(2), outline[i][1].toFixed(2));
  }
  d.push("Z");
  return d.join(" ");
}

// Polyline path for highlighter strokes (stroked, not filled).
export function polylinePath(points: number[][]): string {
  if (!points.length) return "";
  const d = ["M", points[0][0].toFixed(2), points[0][1].toFixed(2)];
  for (let i = 1; i < points.length; i++) {
    d.push("L", points[i][0].toFixed(2), points[i][1].toFixed(2));
  }
  return d.join(" ");
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  alpha: number,
  multiply: boolean
) {
  ctx.globalAlpha = alpha;
  if (multiply) ctx.globalCompositeOperation = "multiply";
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(s.points[0][0], s.points[0][1]);
  for (let i = 1; i < s.points.length; i++) {
    ctx.lineTo(s.points[i][0], s.points[i][1]);
  }
  if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1] + 0.1);
  ctx.stroke();
}

// Draw one finished stroke onto a 2D canvas context (page pixel space).
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (s.points.length === 0) return;
  ctx.save();
  if (s.tool === "highlighter") {
    strokePolyline(ctx, s, 0.33, true);
  } else if (s.kind === "poly") {
    // straight lines / shapes: crisp constant width, full opacity
    strokePolyline(ctx, s, 1, false);
  } else {
    const outline = penOutline(s.points, s.size);
    ctx.fillStyle = s.color;
    const p = new Path2D(outlineToPath(outline));
    ctx.fill(p);
  }
  ctx.restore();
}

// Rough bounding-box + segment hit test for the eraser.
export function strokeHit(
  s: Stroke,
  x: number,
  y: number,
  radius: number
): boolean {
  const r2 = radius * radius;
  const pts = s.points;
  if (pts.length === 1) {
    const dx = pts[0][0] - x;
    const dy = pts[0][1] - y;
    return dx * dx + dy * dy <= r2;
  }
  for (let i = 1; i < pts.length; i++) {
    if (
      distToSegmentSq(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <=
      r2
    ) {
      return true;
    }
  }
  return false;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}
