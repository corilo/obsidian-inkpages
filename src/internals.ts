// The parts of Obsidian (and of the browser under it) that InkPages uses but
// that have no published types. Everything here is optional: every use checks
// that it is there, since it can change between Obsidian versions.
import type { App, SliderComponent, TFile, Component } from "obsidian";

export interface EmbedRegistry {
  registerExtension?(ext: string, make: (ctx: { containerEl: HTMLElement; sourcePath?: string }, file: TFile, subpath?: string) => Component): void;
  unregisterExtension?(ext: string): void;
}
export interface MetadataTypes {
  getAssignedWidget?(key: string): unknown;
  getAssignedType?(key: string): unknown;
  getPropertyInfo?(key: string): unknown;
  getTypeInfo?(key: string, x: boolean): unknown;
  getAllProperties?(): Record<string, { name?: string } | undefined>;
  properties?: Record<string, unknown>;
}
interface CorePlugin {
  instance?: {
    options?: Record<string, unknown>; // Daily notes
    openGlobalSearch?(query: string): void; // Search
  };
}
interface AppInternals {
  setting?: { open?(): void; openTabById?(id: string): unknown };
  commands?: { executeCommandById?(id: string): boolean };
  embedRegistry?: EmbedRegistry;
  internalPlugins?: { getPluginById?(id: string): CorePlugin | null };
  metadataTypeManager?: MetadataTypes;
}
export const internals = (app: App) => app as unknown as AppInternals;

export const corePlugin = (app: App, id: string) => internals(app).internalPlugins?.getPluginById?.(id)?.instance;

// Settings, at this plugin's page
export function openPluginSettings(app: App, id: string) {
  const s = internals(app).setting;
  s?.open?.();
  s?.openTabById?.(id);
}

// "#tag" → how many notes use it
export function tagCounts(app: App): Record<string, number> {
  const mc = app.metadataCache as unknown as { getTags?(): Record<string, number> };
  return mc.getTags?.() || {};
}

// To the trash the user chose in Obsidian's settings (fileManager.trashFile,
// Obsidian 1.6.6+); before that version, to the system's.
export async function trashFile(app: App, f: TFile): Promise<void> {
  const fm = app.fileManager as unknown as { trashFile?(f: TFile): Promise<unknown> };
  if (fm.trashFile) await fm.trashFile(f);
  else if (!(await app.vault.adapter.trashSystem(f.path))) await app.vault.adapter.trashLocal(f.path);
}

// moment.js, which Obsidian puts on the window
type Moment = (d?: Date) => { format(f?: string): string };
export const momentFn = () => (window as unknown as { moment?: Moment }).moment;

// Before Obsidian 1.13 a slider shows its value only when asked to; since
// then it always does.
export function showSliderValue(s: SliderComponent): SliderComponent {
  (s as unknown as { setDynamicTooltip?(): unknown }).setDynamicTooltip?.();
  return s;
}

// a canvas that may be shown without waiting for the page (not in every
// version of the DOM types)
export const FAST_2D = { desynchronized: true } as CanvasRenderingContext2DSettings;

// Small things remembered on this device only, not in the vault (Obsidian's
// own store for that; its types date it to 1.8.7).
interface DeviceStore {
  loadLocalStorage?(key: string): unknown;
  saveLocalStorage?(key: string, value: unknown): void;
}
export function deviceGet(app: App, key: string): unknown {
  try {
    return (app as unknown as DeviceStore).loadLocalStorage?.(key) ?? null;
  } catch {
    return null;
  }
}
// null forgets it
export function deviceSet(app: App, key: string, value: unknown) {
  try {
    (app as unknown as DeviceStore).saveLocalStorage?.(key, value);
  } catch {
    /* storage full: only a preference */
  }
}

// The caret position at a point on the screen (Chromium's and Safari's own
// name for it, and the standard one)
export function caretFromPoint(doc: Document, x: number, y: number): Range | null {
  const d = doc as unknown as {
    caretRangeFromPoint?(x: number, y: number): Range | null;
    caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
  };
  if (d.caretRangeFromPoint) return d.caretRangeFromPoint(x, y);
  const p = d.caretPositionFromPoint?.(x, y);
  if (!p) return null;
  const r = doc.createRange();
  r.setStart(p.offsetNode, p.offset);
  r.collapse(true);
  return r;
}
