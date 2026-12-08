// Build point arrays for straight lines and shapes. Shapes are stored as
// ordinary "poly" strokes so rendering, erasing, selecting and export all work
// without special cases.

export type ShapeKind = "line" | "rect" | "ellipse" | "arrow";

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  line: "Line",
  rect: "Rectangle",
  ellipse: "Ellipse / circle",
  arrow: "Arrow",
};

export const SHAPE_ORDER: ShapeKind[] = ["line", "rect", "ellipse", "arrow"];

export function buildShape(
  kind: ShapeKind,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number[][] {
  const P = (x: number, y: number): number[] => [x, y, 0.5];
  switch (kind) {
    case "line":
      return [P(ax, ay), P(bx, by)];
    case "rect":
      return [P(ax, ay), P(bx, ay), P(bx, by), P(ax, by), P(ax, ay)];
    case "ellipse": {
      const cx = (ax + bx) / 2;
      const cy = (ay + by) / 2;
      const rx = Math.abs(bx - ax) / 2;
      const ry = Math.abs(by - ay) / 2;
      const pts: number[][] = [];
      const N = 64;
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * Math.PI * 2;
        pts.push(P(cx + rx * Math.cos(t), cy + ry * Math.sin(t)));
      }
      return pts;
    }
    case "arrow": {
      const ang = Math.atan2(by - ay, bx - ax);
      const len = Math.hypot(bx - ax, by - ay);
      const h = Math.max(14, Math.min(48, len * 0.22));
      const a1 = ang + Math.PI * 0.82;
      const a2 = ang - Math.PI * 0.82;
      return [
        P(ax, ay),
        P(bx, by),
        P(bx + h * Math.cos(a1), by + h * Math.sin(a1)),
        P(bx, by),
        P(bx + h * Math.cos(a2), by + h * Math.sin(a2)),
      ];
    }
  }
  return [];
}
