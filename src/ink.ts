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

// Width for a given pressure. Pressure 0.5 (mouse / no pressure) == size.
// `ps` is the pressure sensitivity, 0 (constant width) .. 1 (full taper).
// Quantised to 0.25px so runs of equal width can be batched into one path.
export function penWidth(size: number, pressure: number, ps = 1): number {
  const p = pressure > 0 ? Math.min(1, pressure) : 0.5;
  const k = Math.max(0, Math.min(1, ps));
  const w = Math.max(0.5, size * (1 - k + k * (0.45 + 1.1 * p)));
  return Math.round(w * 4) / 4;
}

function mid(a: number[], b: number[]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

// Number of pieces that are final (won't change) once n points have arrived.
export function completePieces(n: number): number {
  return n >= 2 ? n - 1 : 0;
}

// Geometry of one piece as an SVG-ish command list (page-pixel space).
// Returns [startX, startY, cmd...] where cmd is either ["L", x, y] or
// ["Q", cx, cy, x, y].
function pieceGeom(pts: number[][], k: number): { sx: number; sy: number; q?: number[]; l?: number[]; p: number } {
  if (k === 0) {
    const m1 = mid(pts[0], pts[1]);
    return { sx: pts[0][0], sy: pts[0][1], l: [m1[0], m1[1]], p: pts[0][2] ?? 0.5 };
  }
  const mk = mid(pts[k - 1], pts[k]);
  const mk1 = mid(pts[k], pts[k + 1]);
  return {
    sx: mk[0],
    sy: mk[1],
    q: [pts[k][0], pts[k][1], mk1[0], mk1[1]],
    p: pts[k][2] ?? 0.5,
  };
}

// Paint pieces [from, to) onto a canvas, batching consecutive pieces that share
// a width into one path. Used for both the live layer and committed ink.
export function drawPenPieces(
  ctx: CanvasRenderingContext2D,
  pts: number[][],
  size: number,
  color: string,
  from: number,
  to: number,
  ps = 1
) {
  if (to <= from) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let curW = -1;
  let open = false;
  for (let k = from; k < to; k++) {
    const g = pieceGeom(pts, k);
    const w = penWidth(size, g.p, ps);
    if (w !== curW) {
      if (open) ctx.stroke();
      ctx.lineWidth = w;
      curW = w;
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
  ps = 1
) {
  const n = pts.length;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  if (n === 1) {
    const w = penWidth(size, pts[0][2] ?? 0.5, ps);
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], w / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (n >= 2) {
    const m = mid(pts[n - 2], pts[n - 1]);
    ctx.lineWidth = penWidth(size, pts[n - 1][2] ?? 0.5, ps);
    ctx.beginPath();
    ctx.moveTo(m[0], m[1]);
    ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
    ctx.stroke();
  }
  ctx.restore();
}

// Whole pen stroke as runs of SVG path strings grouped by width, for the PDF
// export. Mirrors drawPenPieces + drawPenTail exactly.
export function penPathRuns(
  pts: number[][],
  size: number,
  ps = 1
): { d: string; w: number; dot?: boolean }[] {
  const n = pts.length;
  const runs: { d: string; w: number; dot?: boolean }[] = [];
  if (n === 0) return runs;
  if (n === 1) {
    const w = penWidth(size, pts[0][2] ?? 0.5, ps);
    const x = pts[0][0];
    const y = pts[0][1];
    // a zero-length line with round caps renders as a dot
    runs.push({ d: `M ${x} ${y} L ${x + 0.01} ${y}`, w, dot: true });
    return runs;
  }
  let curW = -1;
  let d: string[] = [];
  const flush = () => {
    if (d.length) runs.push({ d: d.join(" "), w: curW });
    d = [];
  };
  for (let k = 0; k < n - 1; k++) {
    const g = pieceGeom(pts, k);
    const w = penWidth(size, g.p, ps);
    if (w !== curW) {
      flush();
      curW = w;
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
  runs.push({
    d: `M ${m[0].toFixed(2)} ${m[1].toFixed(2)} L ${pts[n - 1][0].toFixed(2)} ${pts[n - 1][1].toFixed(2)}`,
    w: penWidth(size, pts[n - 1][2] ?? 0.5, ps),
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
    const ps = s.ps ?? 1;
    drawPenPieces(ctx, s.points, s.size, s.color, 0, completePieces(s.points.length), ps);
    drawPenTail(ctx, s.points, s.size, s.color, ps);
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
