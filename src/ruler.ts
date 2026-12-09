// Ruler / straight-edge (roadmap step 10): geometry, in page pixels.
//
// The ruler is a band of RULER_W × RULER_LEN page pixels centred on (x, y),
// turned by `ang` degrees. A pen stroke that starts on it or close to one of
// its two long edges is drawn exactly along that edge.

export const RULER_LEN = 1100;
export const RULER_W = 104;
// pages are 150 dpi: page pixels per millimetre
export const PX_PER_MM = 150 / 25.4;

export interface Ruler {
  x: number;
  y: number;
  ang: number; // degrees, clockwise (screen y points down)
}
export interface Edge {
  ox: number; // a point on the edge line
  oy: number;
  dx: number; // its direction (unit)
  dy: number;
}

function axes(r: Ruler) {
  const a = (r.ang * Math.PI) / 180;
  const dx = Math.cos(a),
    dy = Math.sin(a);
  return { dx, dy, nx: -dy, ny: dx };
}

// Position of a page point along (u) and across (v) the ruler.
export function rulerLocal(r: Ruler, x: number, y: number): { u: number; v: number } {
  const { dx, dy, nx, ny } = axes(r);
  const px = x - r.x,
    py = y - r.y;
  return { u: px * dx + py * dy, v: px * nx + py * ny };
}

// What a finger / pen at this point would grab: the turn handle at the right
// end, the body, or nothing. `slack`: extra page pixels around it.
export function rulerHit(r: Ruler, x: number, y: number, slack = 0): "rotate" | "body" | null {
  const { u, v } = rulerLocal(r, x, y);
  if (Math.abs(v) > RULER_W / 2 + slack || Math.abs(u) > RULER_LEN / 2 + slack) return null;
  return u > RULER_LEN / 2 - RULER_W * 0.9 ? "rotate" : "body";
}

// The edge a stroke starting here follows: on the ruler, the nearer edge;
// outside, an edge within `reach` page pixels. Null: a free stroke.
export function rulerEdgeFor(r: Ruler, x: number, y: number, reach: number): Edge | null {
  const { u, v } = rulerLocal(r, x, y);
  if (Math.abs(u) > RULER_LEN / 2 + reach) return null;
  const half = RULER_W / 2;
  if (Math.abs(v) > half + reach) return null;
  const side = v >= 0 ? 1 : -1;
  const { dx, dy, nx, ny } = axes(r);
  return { ox: r.x + nx * half * side, oy: r.y + ny * half * side, dx, dy };
}

export function projectOnEdge(e: Edge, x: number, y: number): [number, number] {
  const t = (x - e.ox) * e.dx + (y - e.oy) * e.dy;
  return [e.ox + e.dx * t, e.oy + e.dy * t];
}

// Angles click into 15° steps when within 3°; kept in (-180, 180].
export function snapAngle(a: number): { ang: number; snapped: boolean } {
  let x = ((a % 360) + 540) % 360 - 180;
  const k = Math.round(x / 15) * 15;
  if (Math.abs(x - k) <= 3) return { ang: k === -180 ? 180 : k, snapped: true };
  return { ang: x, snapped: false };
}

// The angle as people read it: between the edge and the horizontal, 0–90°.
export function angleLabel(a: number): string {
  let x = ((a % 180) + 180) % 180;
  x = Math.round(Math.min(x, 180 - x));
  return x + "°";
}

// Axis-aligned boxes (page px) covering the ruler plus `pad` around it, in
// `n` pieces along its length: a tight cover of a turned ruler.
export function rulerBoxes(r: Ruler, pad: number, n = 8): [number, number, number, number][] {
  const { dx, dy, nx, ny } = axes(r);
  const out: [number, number, number, number][] = [];
  const half = RULER_W / 2 + pad;
  for (let i = 0; i < n; i++) {
    const u0 = -RULER_LEN / 2 - pad + ((RULER_LEN + 2 * pad) * i) / n;
    const u1 = -RULER_LEN / 2 - pad + ((RULER_LEN + 2 * pad) * (i + 1)) / n;
    const xs: number[] = [],
      ys: number[] = [];
    for (const u of [u0, u1])
      for (const v of [-half, half]) {
        xs.push(r.x + dx * u + nx * v);
        ys.push(r.y + dy * u + ny * v);
      }
    out.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return out;
}

// The ruler's face: millimetre ticks along both edges, centimetre numbers.
export function drawRulerFace(ctx: CanvasRenderingContext2D) {
  const L = RULER_LEN,
    W = RULER_W;
  ctx.clearRect(0, 0, L, W);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.fillRect(0, 0, L, W);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, L - 2, W - 2);
  ctx.lineWidth = 1.4;
  ctx.fillStyle = "#111";
  ctx.font = "15px sans-serif";
  ctx.textAlign = "center";
  const mm = Math.floor((L - 20) / PX_PER_MM);
  for (let i = 0; i <= mm; i++) {
    const x = 10 + i * PX_PER_MM;
    const h = i % 10 === 0 ? 24 : i % 5 === 0 ? 16 : 9;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.moveTo(x, W);
    ctx.lineTo(x, W - h);
    ctx.stroke();
    if (i % 10 === 0 && i > 0 && x < L - 110) ctx.fillText(String(i / 10), x, 42);
  }
  // the turn handle at the right end
  ctx.beginPath();
  ctx.arc(L - W * 0.45, W / 2, W * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(L - W * 0.45, W / 2, W * 0.14, -Math.PI * 0.9, Math.PI * 0.5);
  ctx.lineWidth = 3;
  ctx.stroke();
}
