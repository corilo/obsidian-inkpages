// Pen presets (BOOX Notes style): a row of saved pens in the top bar, each
// with its own type, width, pressure sensitivity and colour.

import { PAGE_PX } from "./model";

export type PresetTool = "pen" | "highlighter";

export interface PenPreset {
  id: string;
  tool: PresetTool;
  size: number; // width in page pixels (at medium pressure)
  color: string; // #rrggbb
  ps: number; // pressure sensitivity 0..1 (pen only)
}

// Page pixels are laid out so an A4 page is PAGE_PX.a4.w px across 210 mm.
export const PX_PER_MM = PAGE_PX.a4.w / 210;

export const mmToPx = (mm: number) => mm * PX_PER_MM;
export const pxToMm = (px: number) => px / PX_PER_MM;

// Width ranges (mm) and slider steps per type.
export const WIDTH_RANGE: Record<PresetTool, { min: number; max: number; step: number }> = {
  pen: { min: 0.1, max: 3, step: 0.05 },
  highlighter: { min: 1, max: 15, step: 0.5 },
};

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
    { id: presetId(), tool: "pen", size: mmToPx(0.7), color: "#000084", ps: 0.5 },
    { id: presetId(), tool: "pen", size: mmToPx(0.5), color: "#c62828", ps: 0.3 },
    { id: presetId(), tool: "highlighter", size: mmToPx(5), color: "#fbc02d", ps: 0 },
  ];
}

// Width label as shown on the preset button, e.g. "0.45".
export function mmLabel(px: number): string {
  const mm = pxToMm(px);
  return mm < 10 ? mm.toFixed(2).replace(/0$/, "") : mm.toFixed(1);
}

export function clampWidth(tool: PresetTool, px: number): number {
  const r = WIDTH_RANGE[tool];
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
    out.push({
      id: typeof raw.id === "string" ? raw.id : presetId(),
      tool,
      size: clampWidth(tool, Number(raw.size) || mmToPx(0.5)),
      color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "#111111",
      ps: Math.max(0, Math.min(1, Number(raw.ps ?? 0.5))),
    });
  }
  return out.length ? out : defaultPresets();
}
