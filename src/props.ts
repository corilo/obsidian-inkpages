// Notebook properties as Obsidian types (v0.39). A value typed or handwritten
// in the notebook goes into the index note's frontmatter as the type Obsidian
// knows for that property (Settings → Properties), so the Properties panel,
// Dataview and search read it as a number, a list, a date…
import { App } from "obsidian";
import { internals } from "./internals";
import { isObj, plain } from "./util";

export type PropType = "text" | "multitext" | "number" | "checkbox" | "date" | "datetime" | "tags" | "aliases";

// The type Obsidian has for this property name, if any (internal API, checked).
export function obsidianPropType(app: App, key: string): PropType | null {
  try {
    const m = internals(app).metadataTypeManager;
    if (!m) return null;
    // The API isn't public and has changed between versions: 1.4–1.8 had
    // getAssignedType / .type, 1.9+ (checked on 1.15) has getAssignedWidget /
    // .widget. Try each; the first string wins.
    const k = key.toLowerCase();
    const info = (x: unknown) => (isObj(x) ? x.widget ?? x.type : undefined);
    const tries: (() => unknown)[] = [
      () => m.getAssignedWidget?.(k),
      () => m.getAssignedType?.(k),
      () => info(m.getPropertyInfo?.(k)),
      () => info(m.properties?.[k]),
      () => {
        const i = m.getTypeInfo?.(k, false);
        return isObj(i) ? info(i.expected) : undefined;
      },
    ];
    for (const t of tries) {
      try {
        const v = t();
        if (typeof v === "string" && v) return v as PropType;
      } catch {
        /* next */
      }
    }
    return null;
  } catch {
    return null;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
function isoDate(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^today$/i.test(s)) return new Date();
  if (/^tomorrow$/i.test(s)) return new Date(Date.now() + 86400000);
  if (/^yesterday$/i.test(s)) return new Date(Date.now() - 86400000);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
  // 25/12/2026 or 12/25/2026: day first unless that can't be a date
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (m) {
    let d = +m[1],
      mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return new Date(+m[3], mo - 1, d);
    return null;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) && /\d{4}/.test(s) ? new Date(t) : null;
}
const list = (raw: string) =>
  raw
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

// What to store for `raw` under a property of type `type` (null: no type known).
export function typedValue(raw: string, type: PropType | null): unknown {
  const s = raw.trim();
  switch (type) {
    case "number": {
      const n = Number(s.replace(",", "."));
      return s && Number.isFinite(n) ? n : s;
    }
    case "checkbox":
      return /^(true|yes|y|on|1|x|✓|✔)$/i.test(s);
    case "multitext":
    case "aliases":
      return list(s);
    case "tags":
      return list(s).map((t) => t.replace(/^#/, "").replace(/\s+/g, "-"));
    case "date": {
      const d = parseDate(s);
      return d ? isoDate(d) : s;
    }
    case "datetime": {
      const d = parseDate(s);
      return d ? `${isoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` : s;
    }
    case "text":
      return s;
  }
  // no type yet: numbers, true/false and ISO dates read as themselves
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  return s;
}

// How a frontmatter value reads on a chip.
export function propText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x)).join(", ");
  if (v === true) return "✓";
  if (v === false) return "✗";
  if (v == null) return "";
  return typeof v === "object" ? JSON.stringify(v) : plain(v);
}
