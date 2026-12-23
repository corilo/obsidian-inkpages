// Small shared helpers.

// Reject if `p` hasn't settled within `ms` (a stalled PDF load/render would
// otherwise leave a blank page or a hung import forever).
export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(what)), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        window.clearTimeout(t);
        reject(e instanceof Error ? e : new Error(errText(e)));
      }
    );
  });
}

// A short, human-readable error string (shown on screen, since there's no
// developer console on a Boox).
export function errText(e: unknown): string {
  if (!e) return "unknown error";
  if (!isObj(e)) return plain(e).slice(0, 300);
  const name = plain(e.name);
  return ((name && name !== "Error" ? name + ": " : "") + (plain(e.message) || "unknown error")).slice(0, 300);
}

// A class of styles.css gave el these styles; where an !important rule of
// Obsidian or a theme still wins, set them on the element itself. Returns what
// puts back how it was.
export function insist(el: HTMLElement, styles: Record<string, string>): () => void {
  const was: [string, string, string][] = [];
  for (const [k, v] of Object.entries(styles)) {
    if (getComputedStyle(el).getPropertyValue(k) === v) continue;
    was.push([k, el.style.getPropertyValue(k), el.style.getPropertyPriority(k)]);
    el.style.setProperty(k, v, "important");
  }
  return () => {
    for (const [k, v, p] of was) {
      if (v) el.style.setProperty(k, v, p);
      else el.style.removeProperty(k);
    }
  };
}

// ---- data from outside (JSON files, web services) -----------------------------
export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export const parseJson = (s: string): unknown => JSON.parse(s);
// a list's items that are objects; [] when it isn't a list
export const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
// text, a number or true/false as text; "" for anything else
export const plain = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" || typeof v === "bigint" ? String(v) : "";
// a separate copy of plain data
export const copyOf = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
