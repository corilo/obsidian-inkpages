// Lazy pages for big notebooks (S3, v0.40).
//
// A big .ink file is mostly pen samples. Parsing all of them on open takes
// seconds on a tablet and hundreds of MB of memory, though you look at a few
// pages. So for a big file each page is parsed *except* its strokes, which
// stay as the file's own text until something reads `page.strokes` (drawing
// the page, a thumbnail, export, search…). The first read parses them, in
// place, and from then on the page is an ordinary page.
//
// Saving writes a page whose strokes were never read straight from that text:
// it cannot have changed, since the strokes are only reachable through the
// getter. If the scan meets anything unexpected, the file is parsed the
// normal way instead.

import { Obj, isObj, parseJson } from "./util";
import type { Notebook, Page, Stroke } from "./model";

const raw = new WeakMap<object, string>(); // page -> its "strokes" JSON text
let materialized = 0; // for tests and the stats line

export const LAZY_MIN_CHARS = 4_000_000;

export function lazyStats() {
  return { materialized };
}

// The strokes text of a page that hasn't been read yet, else undefined.
export function lazyRaw(p: object): string | undefined {
  return raw.get(p);
}

// Round once (0.1 px, pressure 0.01), as parseNotebook does for older files.
function roundStrokes(list: Stroke[]) {
  for (const s of list)
    for (const pt of s.points || []) {
      pt[0] = Math.round(pt[0] * 10) / 10;
      pt[1] = Math.round(pt[1] * 10) / 10;
      if (pt.length > 2) pt[2] = Math.round(pt[2] * 100) / 100;
    }
}

function makeLazy(p: Page, text: string) {
  raw.set(p, text);
  Object.defineProperty(p, "strokes", {
    configurable: true,
    enumerable: true,
    get(this: Page) {
      const t = raw.get(this);
      let list: Stroke[];
      try {
        const v = parseJson(t ?? "[]");
        list = Array.isArray(v) ? (v as Stroke[]) : [];
        roundStrokes(list);
        raw.delete(this);
      } catch (e) {
        // damaged: show none, but keep the text so saving writes it back
        console.error("InkPages: a page's strokes could not be read", e);
        return [];
      }
      materialized++;
      Object.defineProperty(this, "strokes", { value: list, writable: true, enumerable: true, configurable: true });
      return list;
    },
    set(this: Page, v: Stroke[]) {
      raw.delete(this);
      Object.defineProperty(this, "strokes", { value: v, writable: true, enumerable: true, configurable: true });
    },
  });
}

// ---- a small scanner: finds where values start and end without parsing ----
// a quote or bracket; an array of numbers, or of arrays of numbers (a
// stroke's points), is taken whole in one match: those are most of the file
const BRACKETS = /\[(?:\s*\[[-\d.,eE+\s]*\]\s*,?)*\s*\]|\[[-\d.,eE+\s]*\]|["[\]{}]/g;

function stringEnd(s: string, i: number): number {
  // s[i] is the opening quote
  let j = i;
  for (;;) {
    j = s.indexOf('"', j + 1);
    if (j < 0) throw new Error("unterminated string");
    let k = j - 1,
      bs = 0;
    while (s.charCodeAt(k) === 92) {
      bs++;
      k--;
    }
    if (bs % 2 === 0) return j;
  }
}

// End (inclusive) of the {…} or […] starting at i.
function containerEnd(s: string, i: number): number {
  let depth = 0;
  BRACKETS.lastIndex = i;
  let m: RegExpExecArray | null;
  while ((m = BRACKETS.exec(s))) {
    if (m[0].length > 1) {
      if (depth === 0) return m.index + m[0].length - 1; // the value itself
      continue; // a run of numbers: balanced, skip it
    }
    const c = s.charCodeAt(m.index);
    if (c === 34) {
      BRACKETS.lastIndex = stringEnd(s, m.index) + 1;
      continue;
    }
    if (c === 123 || c === 91) depth++;
    else if (--depth === 0) return m.index;
  }
  throw new Error("unbalanced");
}

function skipWs(s: string, i: number): number {
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === 32 || c === 10 || c === 13 || c === 9) i++;
    else break;
  }
  return i;
}

// End (inclusive) of any JSON value starting at i.
function valueEnd(s: string, i: number): number {
  const c = s.charCodeAt(i);
  if (c === 123 || c === 91) return containerEnd(s, i);
  if (c === 34) return stringEnd(s, i);
  let j = i;
  while (j < s.length) {
    const d = s.charCodeAt(j);
    if (d === 44 || d === 125 || d === 93 || d === 32 || d === 10 || d === 13 || d === 9) break;
    j++;
  }
  if (j === i) throw new Error("empty value at " + i);
  return j - 1;
}

// The members of the object at i: key -> [valueStart, valueEnd], and where
// the object ends. `own` may take over a value (returns its end).
function members(
  s: string,
  i: number,
  own?: (key: string, at: number) => number | null
): [Map<string, [number, number]>, number] {
  const out = new Map<string, [number, number]>();
  if (s.charCodeAt(i) !== 123) throw new Error("not an object");
  let j = skipWs(s, i + 1);
  if (s.charCodeAt(j) === 125) return [out, j];
  for (;;) {
    if (s.charCodeAt(j) !== 34) throw new Error("expected a key");
    const ke = stringEnd(s, j);
    const key = JSON.parse(s.slice(j, ke + 1)) as string;
    j = skipWs(s, ke + 1);
    if (s.charCodeAt(j) !== 58) throw new Error("expected :");
    const vs = skipWs(s, j + 1);
    const ve = (own && own(key, vs)) ?? valueEnd(s, vs);
    out.set(key, [vs, ve]);
    j = skipWs(s, ve + 1);
    const c = s.charCodeAt(j);
    if (c === 44) j = skipWs(s, j + 1);
    else if (c === 125) return [out, j];
    else throw new Error("expected , or }");
  }
}

// Parse a big notebook with lazy page strokes; null if it isn't the usual
// shape (the caller then parses it normally).
export function parseLazy(data: string): Notebook | null {
  try {
    const start = skipWs(data, 0);
    const pages: Page[] = [];
    // one pass: the pages are taken apart as the scan reaches them
    const pagesAt = (at: number): number => {
      if (data.charCodeAt(at) !== 91) throw new Error("pages is not a list");
      let j = skipWs(data, at + 1);
      if (data.charCodeAt(j) === 93) return j;
      for (;;) {
        const ps = j;
        const [m, pe] = members(data, ps);
        const st = m.get("strokes");
        if (!st || data.charCodeAt(st[0]) !== 91) pages.push(JSON.parse(data.slice(ps, pe + 1)) as Page);
        else {
          // the page without its strokes, which stay text for now
          const p = JSON.parse(data.slice(ps, st[0]) + "0" + data.slice(st[1] + 1, pe + 1)) as Page;
          makeLazy(p, data.slice(st[0], st[1] + 1));
          pages.push(p);
        }
        j = skipWs(data, pe + 1);
        const c = data.charCodeAt(j);
        if (c === 44) j = skipWs(data, j + 1);
        else if (c === 93) return j;
        else throw new Error("expected , or ]");
      }
    };
    const [top, end] = members(data, start, (key, at) => (key === "pages" ? pagesAt(at) : null));
    if (skipWs(data, end + 1) !== data.length) return null;
    const pg = top.get("pages");
    if (!pg) return null;
    const nb = JSON.parse(data.slice(start, pg[0]) + "0" + data.slice(pg[1] + 1, end + 1)) as Notebook;
    nb.pages = pages;
    return nb;
  } catch (e) {
    console.warn("InkPages: lazy load skipped, parsing the whole file", e);
    return null;
  }
}

const MARK = "\u0000ip\u0000";
const HOLE = JSON.stringify(MARK);

// JSON.stringify(page), but a page whose strokes were never read is written
// from its text without parsing it.
export function pageJson(p: Page): string {
  const t = raw.get(p);
  if (t === undefined) return JSON.stringify(p);
  const shell: Record<string, unknown> = {};
  for (const k of Object.keys(p)) shell[k] = k === "strokes" ? MARK : p[k as keyof Page];
  return JSON.stringify(shell).replace(HOLE, () => t);
}

// JSON.stringify(nb) with pageJson for the pages (identical output).
export function notebookJson(nb: { pages: Page[] }, pageText: (p: Page) => string = pageJson): string {
  const shell: Record<string, unknown> = {};
  for (const k of Object.keys(nb)) shell[k] = k === "pages" ? MARK : (nb as unknown as Obj)[k];
  return JSON.stringify(shell).replace(HOLE, () => "[" + nb.pages.map(pageText).join(",") + "]");
}

export function hasLazyPages(nb: { pages: Page[] }): boolean {
  for (const p of nb.pages) if (raw.has(p)) return true;
  return false;
}

// What can still be read from a damaged notebook (cut off while it was being
// written, or edited by hand): the settings before "pages" and every whole
// page. A damaged page is skipped up to the next one. Null if there is no
// "pages" list at all.
export function salvageNotebook(data: string): { nb: Obj; pages: number; skipped: number; cut: boolean } | null {
  const k = data.search(/"pages"\s*:\s*\[/);
  if (k < 0) return null;
  let nb: Obj = {};
  try {
    const head = parseJson(data.slice(0, k).replace(/,\s*$/, "") + "}");
    if (isObj(head)) nb = head;
  } catch {
    nb = {};
  }
  const pages: Obj[] = [];
  let skipped = 0;
  let cut = true;
  let j = skipWs(data, data.indexOf("[", k) + 1);
  if (data.charCodeAt(j) === 93) cut = false;
  while (j < data.length && data.charCodeAt(j) === 123) {
    let next: number;
    try {
      const e = containerEnd(data, j);
      const p = parseJson(data.slice(j, e + 1));
      if (isObj(p)) pages.push(p);
      else skipped++;
      next = skipWs(data, e + 1);
      const c = data.charCodeAt(next);
      if (c === 44) next = skipWs(data, next + 1);
      else {
        if (c === 93) cut = false;
        break;
      }
    } catch {
      // look for where the next page starts
      const r = /,\s*\{\s*"id"\s*:/g;
      r.lastIndex = j + 1;
      const m = r.exec(data);
      if (!m) break;
      skipped++;
      next = m.index + m[0].indexOf("{");
    }
    j = next;
  }
  nb.pages = pages;
  return { nb, pages: pages.length, skipped, cut };
}
