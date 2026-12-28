// The Hand tool's sums (v0.55): where a new thing fits on the page, what
// belongs to a tapped piece of handwriting, and moving / scaling pictures
// and tables. No screen, no state: view.ts does the rest.
import { ImageObj, Stroke, TableObj } from "./model";
import { Rect, strokeBounds } from "./ink";

export type PageObj = ImageObj | TableObj;
export const isTable = (o: PageObj): o is TableObj => "cells" in o;

// What moving and scaling change.
export interface ObjLook {
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  cols: number[];
}
export function lookOf(o: PageObj): ObjLook {
  return isTable(o)
    ? { x: o.x, y: o.y, w: 0, h: 0, size: o.size, cols: o.cols.slice() }
    : { x: o.x, y: o.y, w: o.w, h: o.h, size: 0, cols: [] };
}
export function setLook(o: PageObj, v: ObjLook) {
  o.x = v.x;
  o.y = v.y;
  if (isTable(o)) {
    o.size = v.size;
    o.cols = v.cols.slice();
  } else {
    o.w = v.w;
    o.h = v.h;
  }
}
// `v` made f times as big around (cx, cy).
export function scaleLook(v: ObjLook, cx: number, cy: number, f: number): ObjLook {
  return {
    x: cx + (v.x - cx) * f,
    y: cy + (v.y - cy) * f,
    w: v.w * f,
    h: v.h * f,
    size: v.size * f,
    cols: v.cols.map((c) => c * f),
  };
}

// Where a w × h thing goes on a pw × ph page of which `vis` can be seen: the
// highest empty place in sight, else the nearest one below, else above, else
// at the top of what is in sight. Always inside the margin m, if it fits.
export function freeSpot(vis: Rect, pw: number, ph: number, m: number, w: number, h: number, taken: Rect[]): [number, number] {
  const x = Math.max(m, Math.min(Math.max(vis[0] + m / 2, m), pw - m - w));
  const lowest = Math.max(m, ph - m - h);
  const top = Math.min(Math.max(m, vis[1] + m / 2), lowest);
  const free = (y: number) => !taken.some((r) => r[0] < x + w && r[2] > x && r[1] < y + h && r[3] > y);
  const step = 16;
  for (let y = top; y <= lowest; y += step) if (free(y)) return [Math.round(x), Math.round(y)];
  for (let y = top - step; y >= m; y -= step) if (free(y)) return [Math.round(x), Math.round(y)];
  return [Math.round(x), Math.round(top)];
}

// The word (or figure) a pen stroke belongs to: strokes on the same line with
// no more than a letter-width gap between them. A clean shape and a
// highlighter stroke stand alone.
export function wordAround(strokes: Stroke[], seed: Stroke): Stroke[] {
  const alone = (s: Stroke) => s.kind === "poly" || s.tool === "highlighter";
  if (alone(seed)) return [seed];
  const got = new Set<Stroke>([seed]);
  const box: Rect = [...strokeBounds(seed)];
  const rest = strokes.filter((s) => s !== seed && !alone(s) && (s.layer || "") === (seed.layer || ""));
  for (let grew = true; grew; ) {
    grew = false;
    const hgt = Math.max(24, box[3] - box[1]);
    const gap = Math.max(10, Math.min(40, hgt * 0.3));
    for (const s of rest) {
      if (got.has(s)) continue;
      const r = strokeBounds(s);
      if (r[0] > box[2] + gap || r[2] < box[0] - gap) continue;
      // most of it on this line (a dot or accent just above counts too)
      const cy = (r[1] + r[3]) / 2;
      if (cy < box[1] - hgt * 0.5 || cy > box[3] + hgt * 0.15) continue;
      if (r[3] - r[1] > hgt * 2.5) continue;
      got.add(s);
      box[0] = Math.min(box[0], r[0]);
      box[2] = Math.max(box[2], r[2]);
      // the line's height settles with the first letters, not with every tail
      if (r[3] - r[1] > 12 && box[3] - box[1] < 90) {
        box[1] = Math.min(box[1], r[1]);
        box[3] = Math.max(box[3], r[3]);
      }
      grew = true;
    }
  }
  return strokes.filter((s) => got.has(s));
}
