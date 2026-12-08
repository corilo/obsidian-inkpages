// Pen presets (BOOX Notes style): a row of saved pens in the top bar, each
// with its own type, width, pressure sensitivity and colour.

import { PAGE_PX } from "./model";
import { PenType, PEN_TYPES } from "./ink";

export type PresetTool = "pen" | "highlighter";

export interface PenPreset {
  id: string;
  tool: PresetTool;
  size: number; // width in page pixels (at medium pressure)
  color: string; // #rrggbb
  ps: number; // pressure sensitivity 0..1 (pen only)
  pen?: PenType; // pen feel (pen only); missing = ballpoint
}

// What the type buttons in the pop-up offer: the five pen feels + the marker.
export type PresetKind = PenType | "highlighter";
export const PRESET_KINDS: PresetKind[] = [...PEN_TYPES, "highlighter"];
export const KIND_LABEL: Record<PresetKind, string> = {
  ballpoint: "Ballpoint",
  fountain: "Fountain",
  pencil: "Pencil",
  brush: "Brush",
  felt: "Felt-tip",
  highlighter: "Marker",
};
export const KIND_ICON: Record<PresetKind, string> = {
  ballpoint: "pen",
  fountain: "pen-tool",
  pencil: "pencil",
  brush: "paintbrush",
  felt: "pen-line",
  highlighter: "highlighter",
};
export const presetKind = (p: { tool: PresetTool; pen?: PenType }): PresetKind =>
  p.tool === "highlighter" ? "highlighter" : p.pen ?? "ballpoint";

// Page pixels are laid out so an A4 page is PAGE_PX.a4.w px across 210 mm.
export const PX_PER_MM = PAGE_PX.a4.w / 210;

export const mmToPx = (mm: number) => mm * PX_PER_MM;
export const pxToMm = (px: number) => px / PX_PER_MM;

// Width ranges (mm) and slider steps per type.
export const WIDTH_RANGE: Record<PresetTool, { min: number; max: number; step: number }> = {
  pen: { min: 0.1, max: 3, step: 0.05 },
  highlighter: { min: 1, max: 15, step: 0.5 },
};
const BRUSH_RANGE = { min: 0.3, max: 8, step: 0.1 };
export function widthRange(p: { tool: PresetTool; pen?: PenType }) {
  return p.tool === "pen" && p.pen === "brush" ? BRUSH_RANGE : WIDTH_RANGE[p.tool];
}

export const TOOL_LABEL: Record<PresetTool, string> = {
  pen: "Pen",
  highlighter: "Marker",
};
export const TOOL_ICON: Record<PresetTool, string> = {
  pen: "pen-tool",
  highlighter: "highlighter",
};

export const PEN_COLORS: { name: string; hex: string }[] = [
  { name: "Black", hex: "#111111" },
  { name: "Dark Gray", hex: "#444444" },
  { name: "Gray", hex: "#808080" },
  { name: "Light Gray", hex: "#b5b5b5" },
  { name: "White", hex: "#ffffff" },
  { name: "Red", hex: "#c62828" },
  { name: "Green", hex: "#2e7d32" },
  { name: "Navy Blue", hex: "#000084" },
  { name: "Blue", hex: "#1f61c4" },
  { name: "Sky Blue", hex: "#4fa3e0" },
  { name: "Purple", hex: "#7b1fa2" },
  { name: "Pink", hex: "#d81b60" },
  { name: "Orange", hex: "#ef6c00" },
  { name: "Yellow", hex: "#fbc02d" },
  { name: "Teal", hex: "#00897b" },
  { name: "Brown", hex: "#6d4c41" },
];

export function colorName(hex: string): string {
  const c = PEN_COLORS.find((x) => x.hex.toLowerCase() === hex.toLowerCase());
  return c ? c.name : "Custom";
}

export function presetId(): string {
  return "p" + Math.random().toString(36).slice(2, 9);
}

export function defaultPresets(): PenPreset[] {
  return [
    { id: presetId(), tool: "pen", size: mmToPx(0.4), color: "#111111", ps: 0.5 },
    { id: presetId(), tool: "pen", pen: "fountain", size: mmToPx(0.9), color: "#000084", ps: 0.4 },
    { id: presetId(), tool: "pen", pen: "pencil", size: mmToPx(0.5), color: "#444444", ps: 0.6 },
    { id: presetId(), tool: "pen", pen: "brush", size: mmToPx(1.5), color: "#111111", ps: 1 },
    { id: presetId(), tool: "highlighter", size: mmToPx(5), color: "#fbc02d", ps: 0 },
  ];
}

// Width label as shown on the preset button, e.g. "0.45".
export function mmLabel(px: number): string {
  const mm = pxToMm(px);
  return mm < 10 ? mm.toFixed(2).replace(/0$/, "") : mm.toFixed(1);
}

export function clampWidth(tool: PresetTool, px: number, pen?: PenType): number {
  const r = widthRange({ tool, pen });
  const mm = Math.min(r.max, Math.max(r.min, pxToMm(px)));
  return mmToPx(Math.round(mm / r.step) * r.step);
}

// Keep presets valid after loading from disk (old/partial settings).
export function sanitizePresets(list: unknown): PenPreset[] {
  if (!Array.isArray(list) || !list.length) return defaultPresets();
  const out: PenPreset[] = [];
  for (const raw of list as any[]) {
    if (!raw || typeof raw !== "object") continue;
    const tool: PresetTool = raw.tool === "highlighter" ? "highlighter" : "pen";
    const pen: PenType | undefined =
      tool === "pen" && PEN_TYPES.includes(raw.pen) && raw.pen !== "ballpoint" ? raw.pen : undefined;
    const p: PenPreset = {
      id: typeof raw.id === "string" ? raw.id : presetId(),
      tool,
      size: clampWidth(tool, Number(raw.size) || mmToPx(0.5), pen),
      color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "#111111",
      ps: Math.max(0, Math.min(1, Number(raw.ps ?? 0.5))),
    };
    if (pen) p.pen = pen;
    out.push(p);
  }
  return out.length ? out : defaultPresets();
}
