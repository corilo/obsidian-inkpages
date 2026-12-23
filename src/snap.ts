// Snapping helpers for shapes/lines: snap endpoints to a template's grid lines
// or dots, and snap line/arrow angles to 45° increments.

import { Page } from "./model";
import { geometryForPage } from "./templates";

export function snapToTemplate(
  page: Page,
  x: number,
  y: number,
  threshold: number
): [number, number] {
  if (page.kind !== "template" || !page.template || page.template === "blank")
    return [x, y];
  const g = geometryForPage(page);

  // dot grid: snap to nearest dot
  if (g.dots.length) {
    let best: number[] | null = null;
    let bd = threshold * threshold;
    for (const d of g.dots) {
      const dd = (d.x - x) ** 2 + (d.y - y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = [d.x, d.y];
      }
    }
    if (best) return [best[0], best[1]];
  }

  const xs: number[] = [];
  const ys: number[] = [];
  for (const l of g.lines) {
    if (Math.abs(l.x1 - l.x2) < 0.5) xs.push(l.x1);
    if (Math.abs(l.y1 - l.y2) < 0.5) ys.push(l.y1);
  }
  let nx = x;
  let ny = y;
  let dx = threshold;
  let dy = threshold;
  for (const vx of xs)
    if (Math.abs(vx - x) < dx) {
      dx = Math.abs(vx - x);
      nx = vx;
    }
  for (const vy of ys)
    if (Math.abs(vy - y) < dy) {
      dy = Math.abs(vy - y);
      ny = vy;
    }
  return [nx, ny];
}

// Snap the end point so the line start->end lies on a 45° increment, if it is
// already within `tolDeg` of one.
export function snapAngle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  tolDeg = 7
): [number, number] {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [bx, by];
  const ang = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(ang / step) * step;
  if (Math.abs(((ang - snapped + Math.PI) % (2 * Math.PI)) - Math.PI) <=
    (tolDeg * Math.PI) / 180) {
    return [ax + Math.cos(snapped) * len, ay + Math.sin(snapped) * len];
  }
  return [bx, by];
}
