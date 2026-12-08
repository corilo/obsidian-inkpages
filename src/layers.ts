// Per-page handwriting layers.
//
// A page without `layers` has one layer, BASE_LAYER ("Layer 1"). A stroke
// names its layer in `stroke.layer`; a missing value means BASE_LAYER.
// Invariant: page.strokes is kept sorted by layer (bottom layer first,
// stable inside a layer), so every renderer that draws strokes in array
// order already draws the layers in the right order. Hidden layers are
// skipped with strokeVisible().

import { Page, Stroke, Layer, BASE_LAYER, uid } from "./model";

export function pageLayers(p: Page): Layer[] {
  return p.layers && p.layers.length ? p.layers : [{ id: BASE_LAYER, name: "Layer 1" }];
}
export function layerIdOf(s: Stroke) {
  return s.layer || BASE_LAYER;
}
function rankMap(p: Page) {
  const m = new Map<string, number>();
  pageLayers(p).forEach((l, i) => m.set(l.id, i));
  return m;
}
// Strokes whose layer no longer exists count as the bottom layer.
function rankOf(m: Map<string, number>, s: Stroke) {
  return m.get(layerIdOf(s)) ?? 0;
}

// Re-sort the strokes by layer (after reordering layers, or an undo that put
// strokes back by index).
export function sortStrokes(p: Page) {
  if (!p.layers || p.layers.length < 2) return;
  const m = rankMap(p);
  let sorted = true;
  for (let i = 1; i < p.strokes.length && sorted; i++)
    if (rankOf(m, p.strokes[i - 1]) > rankOf(m, p.strokes[i])) sorted = false;
  if (sorted) return;
  const idx = p.strokes.map((s, i) => ({ s, i, r: rankOf(m, s) }));
  idx.sort((a, b) => a.r - b.r || a.i - b.i);
  p.strokes.splice(0, p.strokes.length, ...idx.map((x) => x.s));
}

// Insert a stroke at the top of its layer; returns its index.
export function insertStroke(p: Page, s: Stroke): number {
  if (!p.layers || p.layers.length < 2) {
    p.strokes.push(s);
    return p.strokes.length - 1;
  }
  const m = rankMap(p);
  const r = rankOf(m, s);
  let at = p.strokes.length;
  while (at > 0 && rankOf(m, p.strokes[at - 1]) > r) at--;
  p.strokes.splice(at, 0, s);
  return at;
}

// Layer ids that are hidden, or null when none are (the common, fast case).
export function hiddenLayers(p: Page): Set<string> | null {
  if (!p.layers) return null;
  const h = p.layers.filter((l) => l.hidden).map((l) => l.id);
  return h.length ? new Set(h) : null;
}
export function strokeVisible(hidden: Set<string> | null, s: Stroke) {
  return !hidden || !hidden.has(layerIdOf(s));
}

// Make the page's layer list explicit (before the first new layer).
export function ensureLayers(p: Page): Layer[] {
  if (!p.layers || !p.layers.length) p.layers = [{ id: BASE_LAYER, name: "Layer 1" }];
  return p.layers;
}
export function newLayer(p: Page): Layer {
  const ls = ensureLayers(p);
  let n = ls.length + 1;
  const names = new Set(ls.map((l) => l.name));
  while (names.has("Layer " + n)) n++;
  const l: Layer = { id: uid(), name: "Layer " + n };
  ls.push(l);
  return l;
}
// Back to "no layers" when only an untouched base layer is left.
export function tidyLayers(p: Page) {
  if (p.layers && p.layers.length === 1) {
    const l = p.layers[0];
    if (l.id === BASE_LAYER && !l.hidden && !l.locked && l.name === "Layer 1") delete p.layers;
  }
}
