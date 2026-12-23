// Shape recognition (v0.29): turn a rough hand-drawn line, box, circle,
// triangle or arrow into a clean one. Pure geometry, no DOM, so it can be
// tested on its own. Returns null when the stroke doesn't look like a shape
// clearly enough; the ink then stays as written.

import { buildShape } from "./shapes";

export type RecKind = "line" | "arrow" | "rect" | "ellipse" | "triangle" | "polygon";
export interface RecShape {
  kind: RecKind;
  points: number[][];
}

type Pt = [number, number];

function distToSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  if (!L2) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function pathLen(pts: Pt[], from = 0, to = pts.length - 1) {
  let L = 0;
  for (let i = from + 1; i <= to; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

// Ramer–Douglas–Peucker: the indices of the corners that matter
function rdp(pts: Pt[], eps: number, a = 0, b = pts.length - 1, out: number[] = []): number[] {
  if (a === 0 && b === pts.length - 1) out.push(0);
  let md = 0;
  let mi = -1;
  for (let i = a + 1; i < b; i++) {
    const d = distToSeg(pts[i], pts[a], pts[b]);
    if (d > md) {
      md = d;
      mi = i;
    }
  }
  if (md > eps && mi > 0) {
    rdp(pts, eps, a, mi, out);
    rdp(pts, eps, mi, b, out);
  } else out.push(b);
  return out;
}

function turnDeg(a: Pt, b: Pt, c: Pt) {
  const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = Math.abs(a2 - a1) * (180 / Math.PI);
  if (d > 180) d = 360 - d;
  return d;
}

// Keep only real corners of a closed polygon: drop near-straight vertices
// (including the arbitrary start point) and ones crowded together.
function cleanCorners(poly: Pt[], minGap: number): Pt[] {
  let v = poly.slice();
  let changed = true;
  while (changed && v.length > 3) {
    changed = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i - 1 + v.length) % v.length];
      const b = v[i];
      const c = v[(i + 1) % v.length];
      if (turnDeg(a, b, c) < 28 || Math.hypot(b[0] - c[0], b[1] - c[1]) < minGap) {
        v.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return v;
}

const P = (x: number, y: number) => [x, y, 0.5];

// Snap a straight line to 0/45/90° when close; nudge to exactly horizontal or
// vertical within 6°, diagonals within 4°.
function snapLine(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const s = Math.round(ang / step) * step;
  const off = Math.abs(ang - s) * (180 / Math.PI);
  const axis = Math.round(s / step) % 2 === 0;
  if (off <= (axis ? 6 : 4)) return [a[0] + Math.cos(s) * len, a[1] + Math.sin(s) * len];
  return b;
}

export function recognizeShape(raw: number[][]): RecShape | null {
  // drop repeated samples (a pen held still sends many)
  const pts: Pt[] = [];
  for (const q of raw) {
    const l = pts[pts.length - 1];
    if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.75) pts.push([q[0], q[1]]);
  }
  if (pts.length < 4) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const w = x1 - x0;
  const h = y1 - y0;
  const diag = Math.hypot(w, h);
  if (diag < 24) return null;
  const L = pathLen(pts);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gap = Math.hypot(last[0] - first[0], last[1] - first[1]);

  // ---- open strokes: line or arrow
  const chord = gap;
  let maxDev = 0;
  for (const p of pts) maxDev = Math.max(maxDev, distToSeg(p, first, last));
  if (chord > 0.85 * L && maxDev <= Math.max(5, 0.07 * chord)) {
    const end = snapLine(first, last);
    return { kind: "line", points: buildShape("line", first[0], first[1], end[0], end[1]) };
  }

  // arrow: a straight shaft to the tip (the point farthest from the start),
  // then a short head drawn without lifting the pen
  let tipI = 0;
  let tipD = 0;
  pts.forEach((p, i) => {
    const d = Math.hypot(p[0] - first[0], p[1] - first[1]);
    if (d > tipD) {
      tipD = d;
      tipI = i;
    }
  });
  if (tipI > 2 && tipI < pts.length - 3) {
    const tip = pts[tipI];
    const shaftL = pathLen(pts, 0, tipI);
    let shaftDev = 0;
    for (let i = 0; i <= tipI; i++) shaftDev = Math.max(shaftDev, distToSeg(pts[i], first, tip));
    const headL = pathLen(pts, tipI);
    let headR = 0;
    for (let i = tipI; i < pts.length; i++) headR = Math.max(headR, Math.hypot(pts[i][0] - tip[0], pts[i][1] - tip[1]));
    // the head turns back toward the start
    const back = Math.hypot(last[0] - first[0], last[1] - first[1]) < tipD;
    if (
      shaftL < 1.15 * tipD &&
      shaftDev <= Math.max(6, 0.07 * tipD) &&
      headL > 0.12 * tipD &&
      headL < 1.6 * tipD &&
      headR < 0.5 * tipD &&
      back
    ) {
      const end = snapLine(first, tip);
      return { kind: "arrow", points: buildShape("arrow", first[0], first[1], end[0], end[1]) };
    }
  }

  // ---- closed shapes
  if (gap > Math.max(0.22 * diag, 0.12 * L) || L < 1.6 * diag) return null;
  if (Math.min(w, h) < 10) return null;
  // the outline, closed, its area (shoelace) against the box
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const fill = Math.abs(area) / 2 / (w * h);
  // ellipse: points sit at about the same normalised radius
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = w / 2;
  const ry = h / 2;
  let rs = 0;
  let rs2 = 0;
  for (const [x, y] of pts) {
    const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
    rs += r;
    rs2 += r * r;
  }
  const mean = rs / pts.length;
  const sd = Math.sqrt(Math.max(0, rs2 / pts.length - mean * mean));

  const closed = pts.slice();
  closed.push(first);
  const idx = rdp(closed, Math.max(4, 0.07 * diag));
  let poly = idx.map((i) => closed[i]);
  if (poly.length > 1) poly.pop(); // the end repeats the start
  poly = cleanCorners(poly, 0.12 * diag);
  const k = poly.length;

  const ellipseLike = sd / mean < 0.085 && fill > 0.68 && fill < 0.88;
  if (k === 3 && !ellipseLike && fill > 0.3) {
    const t = poly.map((p) => P(p[0], p[1]));
    t.push(P(poly[0][0], poly[0][1]));
    return { kind: "triangle", points: t };
  }
  if (k === 4 && !ellipseLike) {
    // nearly level sides: a clean upright box; otherwise the four corners
    let level = true;
    for (let i = 0; i < 4; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % 4];
      let d = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      d = Math.abs(((d % 90) + 90) % 90);
      if (Math.min(d, 90 - d) > 12) level = false;
    }
    if (level && fill > 0.78) return { kind: "rect", points: buildShape("rect", x0, y0, x1, y1) };
    const q = poly.map((p) => P(p[0], p[1]));
    q.push(P(poly[0][0], poly[0][1]));
    return { kind: "polygon", points: q };
  }
  if (ellipseLike || (k >= 5 && fill > 0.66 && fill < 0.9 && sd / mean < 0.12)) {
    let ex0 = x0, ey0 = y0, ex1 = x1, ey1 = y1;
    // nearly round: make it a circle
    if (Math.abs(w - h) / Math.max(w, h) < 0.12) {
      const r = (w + h) / 4;
      ex0 = cx - r;
      ex1 = cx + r;
      ey0 = cy - r;
      ey1 = cy + r;
    }
    return { kind: "ellipse", points: buildShape("ellipse", ex0, ey0, ex1, ey1) };
  }
  return null;
}
