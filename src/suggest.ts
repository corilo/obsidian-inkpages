// [[ and # suggestions while typing on the page (v0.39), in text boxes and
// table cells, like Obsidian's editor: after "[[" your notes (and, after
// "[[Note#", that note's headings; aliases and other files too), after "#"
// the tags in your vault.
// A Bible reference (v0.55) offers its passage, as in a note.
// Arrow keys + Enter / Tab, or tap a suggestion; Esc closes.
import { caretFromPoint, tagCounts } from "./internals";
import { plain } from "./util";
import { App, TFile, prepareFuzzySearch } from "obsidian";

interface Item {
  label: string;
  detail?: string;
  insert: string; // replaces the typed "[[query" / "#query"
  run?: () => void; // done instead of that
}
// Suggestions for a Bible reference at the end of the text before the caret,
// and where it starts there.
export type VerseHook = (before: string) => { start: number; items: Item[] } | null;
interface Query {
  kind: "link" | "heading" | "tag" | "verse";
  text: string; // what was typed after the trigger
  start: number; // offset of the trigger in the text before the caret
  note?: TFile; // for headings
}

// A note's aliases from its properties (a list, or one text).
function aliasesOf(app: App, f: TFile): string[] {
  const fm = app.metadataCache.getFileCache(f)?.frontmatter;
  const raw: unknown = fm?.aliases ?? fm?.alias;
  const xs: unknown[] = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  return xs.map((x) => plain(x).trim()).filter(Boolean);
}

// Text from the start of `el` to the caret, or null when the caret isn't in it.
function textBeforeCaret(el: HTMLElement): { text: string; length: number; range: Range } | null {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer)) return null;
  const pre = el.doc.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return { text: linesOf(pre.cloneContents()), length: pre.toString().length, range: r };
}
// The text with its line breaks: the browser makes a new <div> or a <br> for
// each line typed, which a Range's own text runs together.
function linesOf(n: Node): string {
  let out = "";
  const walk = (x: Node) => {
    x.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) out += c.nodeValue ?? "";
      else if (c.nodeName === "BR") out += "\n";
      else {
        if (out && !out.endsWith("\n") && (c.nodeName === "DIV" || c.nodeName === "P")) out += "\n";
        walk(c);
      }
    });
  };
  walk(n);
  return out;
}

// The caret at the end of an editable element…
export function placeCaret(el: HTMLElement) {
  const r = el.doc.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}
// …or at a point on the screen (false: that isn't in it).
export function caretAt(el: HTMLElement, x: number, y: number): boolean {
  const r = caretFromPoint(el.doc, x, y);
  if (!r || !el.contains(r.startContainer)) return false;
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
  return true;
}

export function findQuery(app: App, before: string, sourcePath: string): Query | null {
  const link = /\[\[([^\]\n]*)$/.exec(before);
  if (link) {
    const q = link[1];
    if (q.includes("|")) return null; // typing the shown text
    const hash = q.indexOf("#");
    if (hash >= 0) {
      const note = app.metadataCache.getFirstLinkpathDest(q.slice(0, hash), sourcePath);
      if (!note) return null;
      return { kind: "heading", text: q.slice(hash + 1), start: link.index, note };
    }
    return { kind: "link", text: q, start: link.index };
  }
  const tag = /(^|[\s(])#([^\s#,.;:!?()[\]{}"'`]*)$/.exec(before);
  if (tag && !/^\d+$/.test(tag[2] || "x")) return { kind: "tag", text: tag[2], start: tag.index + tag[1].length };
  return null;
}

export function vaultTags(app: App): [string, number][] {
  return Object.entries(tagCounts(app))
    .map(([t, n]) => [t.replace(/^#/, ""), n] as [string, number])
    .sort((a, b) => b[1] - a[1]);
}

export function itemsFor(app: App, q: Query, sourcePath: string, max = 8): Item[] {
  const fuzzy = q.text ? prepareFuzzySearch(q.text) : null;
  const ranked = <T>(xs: T[], key: (x: T) => string) => {
    if (!fuzzy) return xs.slice(0, max);
    const scored: [T, number][] = [];
    for (const x of xs) {
      const m = fuzzy(key(x));
      if (m) scored.push([x, m.score]);
    }
    return scored.sort((a, b) => b[1] - a[1]).slice(0, max).map((s) => s[0]);
  };
  if (q.kind === "link") {
    // like Obsidian's editor: notes by name, their aliases (inserted as
    // [[Note|alias]]), and other files (notebooks, PDFs, pictures) with
    // their extension
    interface Cand { f: TFile; key: string; alias?: string }
    const cands: Cand[] = [];
    for (const f of app.vault.getFiles()) {
      const md = f.extension === "md";
      // match the name; the folder too only when a "/" is typed, so letters
      // scattered along a path ("InkPages/clips/…png" for "atp") don't match
      const name = md ? f.basename : f.name;
      const full = md ? f.path.replace(/\.md$/, "") : f.path;
      cands.push({ f, key: q.text.includes("/") ? full : name });
      if (!md || !fuzzy) continue;
      for (const a of aliasesOf(app, f)) cands.push({ f, key: a, alias: a });
    }
    let list: Cand[];
    if (!fuzzy) {
      list = cands.filter((c) => c.f.extension === "md" || c.f.extension === "ink");
      list.sort((a, b) => b.f.stat.mtime - a.f.stat.mtime); // recent first
    } else list = cands;
    const out: Item[] = ranked(list, (c) => c.key).map((c) => {
      const lt = app.metadataCache.fileToLinktext(c.f, sourcePath, true);
      const folder = c.f.parent && c.f.parent.path !== "/" ? c.f.parent.path : undefined;
      if (c.alias) return { label: c.alias, detail: `alias of ${c.f.basename}`, insert: `[[${lt}|${c.alias}]]` };
      const label = c.f.extension === "md" ? c.f.basename : c.f.name;
      return { label, detail: folder, insert: `[[${lt}]]` };
    });
    const typed = q.text.trim().toLowerCase();
    if (typed && !out.some((i) => i.label.toLowerCase() === typed))
      out.push({ label: q.text.trim(), detail: "new note", insert: `[[${q.text.trim()}]]` });
    return out;
  }
  if (q.kind === "heading" && q.note) {
    const hs = app.metadataCache.getFileCache(q.note)?.headings || [];
    const lt = app.metadataCache.fileToLinktext(q.note, sourcePath, true);
    return ranked(hs, (h) => h.heading).map((h) => ({
      label: h.heading,
      detail: "H" + h.level,
      insert: `[[${lt}#${h.heading}]]`,
    }));
  }
  const tags = vaultTags(app);
  const out: Item[] = ranked(tags, (t) => t[0]).map(([t, n]) => ({ label: "#" + t, detail: String(n), insert: `#${t} ` }));
  return out;
}

// The text node and offset at character `pos` of el's text (Range.toString
// counts only text nodes, and so does this).
function pointAt(el: HTMLElement, pos: number): [Node, number] {
  const tw = el.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (tw.nextNode()) {
    const n = tw.currentNode as Text;
    if (pos <= n.length) return [n, pos];
    pos -= n.length;
    last = n;
  }
  return last ? [last, last.length] : [el, el.childNodes.length];
}
function caretOffset(el: HTMLElement): number | null {
  const b = textBeforeCaret(el);
  return b ? b.length : null;
}

// Replace `count` characters before the caret with `text`, caret after it.
export function replaceBeforeCaret(el: HTMLElement, count: number, text: string) {
  const end = caretOffset(el);
  if (end == null) return;
  const start = Math.max(0, end - count);
  const r = el.doc.createRange();
  r.setStart(...pointAt(el, start));
  r.setEnd(...pointAt(el, end));
  r.deleteContents();
  r.insertNode(el.doc.createTextNode(text));
  el.normalize();
  const sel = window.getSelection();
  const after = el.doc.createRange();
  after.setStart(...pointAt(el, start + text.length));
  after.collapse(true);
  sel.removeAllRanges();
  sel.addRange(after);
}

export interface SuggestHandle {
  close(): void;
  isOpen(): boolean;
}

// Watch one contenteditable element. `sourcePath` is the notebook's path
// (links are written relative to it, as Obsidian does).
export function attachSuggest(app: App, el: HTMLElement, sourcePath: () => string, verses?: VerseHook): SuggestHandle {
  let pop: HTMLElement | null = null;
  let items: Item[] = [];
  let active = 0;
  let query: Query | null = null;
  let typedLen = 0;

  const close = () => {
    pop?.remove();
    pop = null;
    items = [];
    query = null;
  };
  const choose = (i: number) => {
    const it = items[i];
    if (!it || !query) return close();
    if (it.run) {
      close();
      it.run();
      return;
    }
    replaceBeforeCaret(el, typedLen, it.insert);
    close();
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const draw = (caretRect: DOMRect | null) => {
    if (!pop) {
      pop = el.doc.body.createDiv({ cls: "ip-suggest" });
      pop.setAttribute("role", "listbox");
      // keep the caret in the box while picking
      pop.addEventListener("pointerdown", (e) => e.preventDefault());
      pop.addEventListener("mousedown", (e) => e.preventDefault());
    }
    pop.empty();
    pop.toggleClass("ip-suggest-verses", query?.kind === "verse");
    items.forEach((it, i) => {
      const row = pop.createDiv({ cls: "ip-suggest-item" + (i === active ? " is-active" : "") });
      row.setAttribute("role", "option");
      row.createSpan({ cls: "ip-suggest-label", text: it.label });
      if (it.detail) row.createSpan({ cls: "ip-suggest-detail", text: it.detail });
      row.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        choose(i);
      });
    });
    const r = caretRect && (caretRect.width || caretRect.height) ? caretRect : el.getBoundingClientRect();
    const w = Math.min(360, window.innerWidth - 16);
    pop.style.width = w + "px";
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    const below = r.bottom + 6;
    const h = pop.offsetHeight;
    pop.style.top = (below + h > window.innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : below) + "px";
  };
  const update = () => {
    const b = textBeforeCaret(el);
    if (!b) return close();
    let q = findQuery(app, b.text, sourcePath());
    const v = q ? null : verses?.(b.text);
    if (v) q = { kind: "verse", text: "", start: v.start };
    if (!q) return close();
    const list = v ? v.items : itemsFor(app, q, sourcePath());
    if (!list.length) return close();
    query = q;
    items = list;
    typedLen = b.text.length - q.start;
    active = Math.min(active, items.length - 1);
    if (!pop) active = 0;
    let rect: DOMRect | null = null;
    try {
      rect = b.range.getBoundingClientRect();
    } catch {
      /* ignore */
    }
    draw(rect);
  };

  el.addEventListener("input", () => update());
  el.addEventListener(
    "keydown",
    (e) => {
      if (!pop) return;
      const k = e.key;
      if (k === "ArrowDown" || k === "ArrowUp") {
        active = (active + (k === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        draw(null);
        update();
      } else if (k === "Enter" || k === "Tab") choose(active);
      else if (k === "Escape") close();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );
  el.addEventListener("blur", () => window.setTimeout(() => el.doc.activeElement !== el && close(), 150));
  return { close, isOpen: () => !!pop };
}
