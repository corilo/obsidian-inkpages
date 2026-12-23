// Handwriting rendering.
//
// One renderer is shared by the live preview (while the pen is down), the
// committed ink, thumbnails and the PDF export, so a stroke never changes shape
// when you lift the pen (what you see while writing is what stays).
//
// A pen stroke is drawn as "pieces": quadratic curves through the midpoints of
// consecutive samples (smooth, cheap), each piece with a width taken from the
// pen pressure at that sample. Pieces only depend on already-received points,
// so the live preview can paint them incrementally: O(new points) per event.
//
// For n points P0..Pn-1 and midpoints Mk = mid(Pk-1, Pk):
//   piece 0      : line  P0 -> M1                 (width at P0)
//   piece k      : quad  Mk -(Pk)-> Mk+1, 1<=k<=n-2 (width at Pk)
//   tail         : line  Mn-1 -> Pn-1             (width at Pn-1)
//   single point : a dot

import { Stroke } from "./model";

// ---- pen types ("feels") ----------------------------------------------------
// Every type is computed per piece from samples that have already arrived
// (pressure, direction, speed, distance from the start), so the live preview
// and the committed stroke stay identical.
//   ballpoint : width follows pressure (sensitivity `ps`)
//   fountain  : broad nib held at 45°: thin up-right hairlines, full-width
//               down-right strokes, plus pressure
//   pencil    : graphite grain; harder pressure = darker (denser) and a
//               little wider
//   brush     : strong pressure response, thinner when fast, tapered entry
//               and a tapered tail
//   felt      : felt-tip, constant width
export type PenType = "ballpoint" | "fountain" | "pencil" | "brush" | "felt";
export const PEN_TYPES: PenType[] = ["ballpoint", "fountain", "pencil", "brush", "felt"];

export interface PenOpts {
  ps: number; // pressure sensitivity 0..1
  type: PenType;
}
export const penOpts = (ps = 1, type: PenType = "ballpoint"): PenOpts => ({ ps, type });

// Width for a given pressure. Pressure 0.5 (mouse / no pressure) == size.
// `ps` is the pressure sensitivity, 0 (constant width) .. 1 (full taper).
// Quantised to 0.25px so runs of equal width can be batched into one path.
export function penWidth(size: number, pressure: number, ps = 1): number {
  return q4(rawPenWidth(size, pressure, ps));
}
function rawPenWidth(size: number, pressure: number, ps: number): number {
  const p = pr(pressure);
  const k = Math.max(0, Math.min(1, ps));
  return size * (1 - k + k * (0.45 + 1.1 * p));
}
const pr = (p: number | undefined) => (p && p > 0 ? Math.min(1, p) : 0.5);
const q4 = (w: number) => Math.round(Math.max(0.5, w) * 4) / 4;

// Pencil grain density per pressure level.
export const PENCIL_DENSITY = [0.62, 0.72, 0.82, 0.9];
const NIB = -Math.PI / 4; // fountain nib edge: along "up-right"
const BRUSH_TAPER = 28; // px of tapered entry

interface Sty {
  w: number;
  lvl: number; // pencil grain level (0..3); 0 for other types
}

function dist(a: number[], b: number[]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
// Distance travelled from the start up to sample i (stops counting at `cap`).
function distFromStart(pts: number[][], i: number, cap: number) {
  let d = 0;
  for (let j = 1; j <= i && d < cap; j++) d += dist(pts[j - 1], pts[j]);
  return d;
}

// Style of the piece whose pressure comes from sample `pi`, heading from
// sample `a` to sample `b`. `tail` marks the closing segment.
function styleAt(pts: number[][], size: number, o: PenOpts, pi: number, a: number, b: number, tail = false): Sty {
  const p = pr(pts[pi][2]);
  switch (o.type) {
    case "felt":
      return { w: q4(size), lvl: 0 };
    case "fountain": {
      const base = rawPenWidth(size, p, o.ps * 0.6);
      let f = 0.6;
      if (a !== b) {
        const dx = pts[b][0] - pts[a][0];
        const dy = pts[b][1] - pts[a][1];
        if (dx * dx + dy * dy > 1e-6) f = 0.18 + 0.82 * Math.abs(Math.sin(Math.atan2(dy, dx) - NIB));
      }
      return { w: q4(base * f), lvl: 0 };
    }
    case "pencil": {
      const lvl = p < 0.3 ? 0 : p < 0.55 ? 1 : p < 0.8 ? 2 : 3;
      return { w: q4(rawPenWidth(size, p, o.ps * 0.5)), lvl: o.ps > 0 ? lvl : 1 };
    }
    case "brush": {
      const k = Math.max(0, Math.min(1, o.ps));
      let w = size * (1 - k + k * (0.2 + 1.35 * Math.pow(p, 1.3)));
      // speed: sample spacing around pi (events arrive at a steady rate)
      let seg = 0;
      let m = 0;
      if (pi > 0) {
        seg += dist(pts[pi - 1], pts[pi]);
        m++;
      }
      if (pi + 1 < pts.length && !tail) {
        seg += dist(pts[pi], pts[pi + 1]);
        m++;
      }
      if (m) w *= 1 / (1 + seg / m / 30);
      w *= 0.35 + 0.65 * Math.min(1, distFromStart(pts, pi, BRUSH_TAPER) / BRUSH_TAPER);
      if (tail) w *= 0.4;
      return { w: q4(w), lvl: 0 };
    }
    default:
      return { w: penWidth(size, p, o.ps), lvl: 0 };
  }
}

function mid(a: number[], b: number[]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

// Number of pieces that are final (won't change) once n points have arrived.
export function completePieces(n: number): number {
  return n >= 2 ? n - 1 : 0;
}

// Geometry of piece k (page-pixel space): start point plus either a line or a
// quadratic curve; `pi`/`a`/`b` feed styleAt.
function pieceGeom(pts: number[][], k: number) {
  if (k === 0) {
    const m1 = mid(pts[0], pts[1]);
    return { sx: pts[0][0], sy: pts[0][1], l: [m1[0], m1[1]], q: undefined as number[] | undefined, pi: 0, a: 0, b: 1 };
  }
  const mk = mid(pts[k - 1], pts[k]);
  const mk1 = mid(pts[k], pts[k + 1]);
  return {
    sx: mk[0],
    sy: mk[1],
    l: undefined as number[] | undefined,
    q: [pts[k][0], pts[k][1], mk1[0], mk1[1]],
    pi: k,
    a: k - 1,
    b: k + 1,
  };
}

// ---- pencil grain -----------------------------------------------------------
// A tile where each pixel is either fully the pen colour or fully transparent.
// The pattern is anchored to the page's pixel grid, so painting the same spot
// twice (overlapping pieces, live layer vs. committed ink) gives the same
// pixels: no dark beads at joints.
const grainCache = new Map<string, HTMLCanvasElement>();
function grainTile(color: string, lvl: number): HTMLCanvasElement | null {
  const key = color + "|" + lvl;
  const hit = grainCache.get(key);
  if (hit) return hit;
  if (typeof document === "undefined") return null;
  const N = 64;
  const c = createEl("canvas");
  c.width = c.height = N;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(N, N);
  const [r, g, b] = hexRgb(color);
  const dens = PENCIL_DENSITY[lvl] ?? 0.6;
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < N * N; i++) {
    // slightly streaky grain: neighbours along a row are correlated
    const prev = i % N ? img.data[(i - 1) * 4 + 3] > 0 : false;
    const on = rnd() < (prev ? Math.min(0.97, dens + 0.15) : Math.max(0.05, dens - 0.12));
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = on ? 255 : 0;
  }
  ctx.putImageData(img, 0, 0);
  grainCache.set(key, c);
  return c;
}
function hexRgb(hex: string): [number, number, number] {
  const n = parseInt((hex || "#000000").slice(1), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
// Solid colour that approximates the grain at a level (used by the PDF export).
export function pencilFlatColor(color: string, lvl: number): string {
  const [r, g, b] = hexRgb(color);
  const t = (1 - (PENCIL_DENSITY[lvl] ?? 0.6)) * 0.85; // mix towards white
  const m = (v: number) => Math.round(v + (255 - v) * t);
  return "#" + [m(r), m(g), m(b)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
function paintFor(ctx: CanvasRenderingContext2D, color: string, o: PenOpts, lvl: number): string | CanvasPattern {
  if (o.type !== "pencil") return color;
  const tile = grainTile(color, lvl);
  const pat = tile && ctx.createPattern(tile, "repeat");
  return pat || pencilFlatColor(color, lvl);
}

// Paint pieces [from, to) onto a canvas, batching consecutive pieces that share
// a style into one path. Used for both the live layer and committed ink.
export function drawPenPieces(
  ctx: CanvasRenderingContext2D,
  pts: number[][],
  size: number,
  color: string,
  from: number,
  to: number,
  o: PenOpts = penOpts()
) {
  if (to <= from) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let curW = -1;
  let curL = -1;
  let open = false;
  for (let k = from; k < to; k++) {
    const g = pieceGeom(pts, k);
    const s = styleAt(pts, size, o, g.pi, g.a, g.b);
    if (s.w !== curW || s.lvl !== curL) {
      if (open) ctx.stroke();
      ctx.lineWidth = s.w;
      if (s.lvl !== curL || !open) ctx.strokeStyle = paintFor(ctx, color, o, s.lvl);
      curW = s.w;
      curL = s.lvl;
      ctx.beginPath();
      ctx.moveTo(g.sx, g.sy);
      open = true;
    }
    if (g.l) ctx.lineTo(g.l[0], g.l[1]);
    else if (g.q) ctx.quadraticCurveTo(g.q[0], g.q[1], g.q[2], g.q[3]);
  }
  if (open) ctx.stroke();
  ctx.restore();
}

// The short closing segment to the final sample (drawn on commit).
export function drawPenTail(
  ctx: CanvasRenderingContext2D,
  pts: number[][],
  size: number,
  color: string,
  o: PenOpts = penOpts()
) {
  const n = pts.length;
  ctx.save();
  ctx.lineCap = "round";
  if (n === 1) {
    const s = styleAt(pts, size, o, 0, 0, 0);
    ctx.fillStyle = paintFor(ctx, color, o, s.lvl);
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], s.w / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (n >= 2) {
    const m = mid(pts[n - 2], pts[n - 1]);
    const s = styleAt(pts, size, o, n - 1, n - 2, n - 1, true);
    ctx.strokeStyle = paintFor(ctx, color, o, s.lvl);
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(m[0], m[1]);
    ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
    ctx.stroke();
  }
  ctx.restore();
}

// Whole pen stroke as runs of SVG path strings grouped by style, for the PDF
// export. Mirrors drawPenPieces + drawPenTail exactly. `lvl` is the pencil
// grain level (render it with pencilFlatColor).
export function penPathRuns(
  pts: number[][],
  size: number,
  o: PenOpts = penOpts()
): { d: string; w: number; lvl: number; dot?: boolean }[] {
  const n = pts.length;
  const runs: { d: string; w: number; lvl: number; dot?: boolean }[] = [];
  if (n === 0) return runs;
  if (n === 1) {
    const s = styleAt(pts, size, o, 0, 0, 0);
    const x = pts[0][0];
    const y = pts[0][1];
    // a zero-length line with round caps renders as a dot
    runs.push({ d: `M ${x} ${y} L ${x + 0.01} ${y}`, w: s.w, lvl: s.lvl, dot: true });
    return runs;
  }
  let curW = -1;
  let curL = -1;
  let d: string[] = [];
  const flush = () => {
    if (d.length) runs.push({ d: d.join(" "), w: curW, lvl: curL });
    d = [];
  };
  for (let k = 0; k < n - 1; k++) {
    const g = pieceGeom(pts, k);
    const s = styleAt(pts, size, o, g.pi, g.a, g.b);
    if (s.w !== curW || s.lvl !== curL) {
      flush();
      curW = s.w;
      curL = s.lvl;
      d.push("M", g.sx.toFixed(2), g.sy.toFixed(2));
    }
    if (g.l) d.push("L", g.l[0].toFixed(2), g.l[1].toFixed(2));
    else if (g.q)
      d.push(
        "Q",
        g.q[0].toFixed(2),
        g.q[1].toFixed(2),
        g.q[2].toFixed(2),
        g.q[3].toFixed(2)
      );
  }
  flush();
  const m = mid(pts[n - 2], pts[n - 1]);
  const s = styleAt(pts, size, o, n - 1, n - 2, n - 1, true);
  runs.push({
    d: `M ${m[0].toFixed(2)} ${m[1].toFixed(2)} L ${pts[n - 1][0].toFixed(2)} ${pts[n - 1][1].toFixed(2)}`,
    w: s.w,
    lvl: s.lvl,
  });
  return runs;
}

// Polyline path for highlighter / shape strokes (stroked, not filled).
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
  if (s.tool === "highlighter") {
    ctx.save();
    strokePolyline(ctx, s, 0.33, true);
    ctx.restore();
  } else if (s.kind === "poly") {
    ctx.save();
    strokePolyline(ctx, s, 1, false);
    ctx.restore();
  } else {
    const o = penOpts(s.ps ?? 1, s.pen ?? "ballpoint");
    drawPenPieces(ctx, s.points, s.size, s.color, 0, completePieces(s.points.length), o);
    drawPenTail(ctx, s.points, s.size, s.color, o);
  }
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

// Partial eraser: cut the part of a stroke inside the circle (cx, cy, r).
// Returns null when the circle misses the stroke, otherwise the pieces left
// over (possibly none). Segments crossing the circle are cut exactly at its
// edge, with the extra values (pressure, ...) interpolated.
export function cutStroke(s: Stroke, cx: number, cy: number, r: number): number[][][] | null {
  const pts = s.points;
  if (!pts.length) return null;
  const r2 = r * r;
  const inside = (q: number[]) => (q[0] - cx) * (q[0] - cx) + (q[1] - cy) * (q[1] - cy) < r2;
  if (pts.length === 1) return inside(pts[0]) ? [] : null;
  const lerp = (a: number[], b: number[], t: number) => a.map((v, k) => v + ((b[k] ?? v) - v) * t);
  const out: number[][][] = [];
  let cur: number[][] | null = inside(pts[0]) ? null : [pts[0]];
  let hit = !cur;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const fx = a[0] - cx;
    const fy = a[1] - cy;
    const A = dx * dx + dy * dy;
    let t0 = 2;
    let t1 = 2;
    if (A > 1e-9) {
      const B = 2 * (fx * dx + fy * dy);
      const C = fx * fx + fy * fy - r2;
      const disc = B * B - 4 * A * C;
      if (disc > 0) {
        const sq = Math.sqrt(disc);
        t0 = (-B - sq) / (2 * A);
        t1 = (-B + sq) / (2 * A);
      }
    } else if (inside(b)) {
      t0 = -1;
      t1 = 2;
    }
    if (t0 >= 1 || t1 <= 0) {
      // segment entirely outside the circle
      if (cur) cur.push(b);
      else cur = [a, b]; // (only after a degenerate inside point)
      continue;
    }
    hit = true;
    if (t0 > 0 && cur) {
      cur.push(lerp(a, b, t0));
      out.push(cur);
    } else if (cur && cur.length > 1) out.push(cur);
    cur = null;
    if (t1 < 1) cur = [lerp(a, b, t1), b];
  }
  if (!hit) return null;
  if (cur) out.push(cur);
  // drop crumbs too small to see
  return out.filter((q) => {
    let d = 0;
    for (let i = 1; i < q.length && d < 1; i++) d += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    return q.length > 1 && d >= 1;
  });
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

// ---- bounding boxes (for partial redraws) -----------------------------------
// [x0, y0, x1, y1] in page pixels.
export type Rect = [number, number, number, number];

// Cached per stroke. A stroke whose points array is replaced, grows, or
// changes size is recomputed automatically; code that moves points in place
// must call forgetBounds().
const boundsCache = new WeakMap<Stroke, { pts: number[][]; n: number; size: number; b: Rect }>();

// Bounds including the drawn width: the widest any pen type gets is about
// 1.55 × size, so half of that plus a few pixels of antialiasing.
export function strokeBounds(s: Stroke): Rect {
  const c = boundsCache.get(s);
  if (c && c.pts === s.points && c.n === s.points.length && c.size === s.size) return c.b;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of s.points) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  const pad = s.size * 0.8 + 3;
  const b: Rect = s.points.length ? [x0 - pad, y0 - pad, x1 + pad, y1 + pad] : [0, 0, 0, 0];
  boundsCache.set(s, { pts: s.points, n: s.points.length, size: s.size, b });
  return b;
}
export function forgetBounds(s: Stroke) {
  boundsCache.delete(s);
}
export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a) return [b[0], b[1], b[2], b[3]];
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
export function rectsOverlap(a: Rect, b: Rect) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}
