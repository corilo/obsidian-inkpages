import {
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  Editor,
  EditorPosition,
  TFile,
  Notice,
} from "obsidian";
import { analyze, Book, BibleRef, parseReference } from "./data";
import { Provider, PROVIDER_LABELS, PROVIDERS, fetchPassage, providerProblem } from "./providers";
import { formatPassage } from "./format";
import { bibleConfig, bibleFormatOpts, providerTranslation } from "./modal";
import { refMarkdown } from "./logos";
import type { VerseHook } from "../suggest";
import type InkPagesPlugin from "../main";

type Item =
  | { kind: "book"; book: Book }
  | { kind: "insert"; provider: Provider; ref: BibleRef }
  | { kind: "link"; provider: Provider; ref: BibleRef };
// a choice made in a notebook's text box (a book just completes the name)
export type VerseChoice = Exclude<Item, { kind: "book" }>;

// The end of the line before the cursor: an optional "1 " / "I " / "First ",
// a book (with "of", dots: "Song of Songs", "Matt."), and chapter:verses.
const TRAIL =
  /(?:^|[^\p{L}\p{N}])((?:(?:[123]|1st|2nd|3rd)\s?|(?:first|second|third|iii|ii|i)\s)?\p{L}[\p{L}.]*(?:\s+of\s+\p{L}+)?(?:\s+\d+(?:\s*[:.]\s*\d*)?(?:[\d:,;\s\-–]*)?)?)\s*$/iu;

// Is the reference (`before` = the line up to where it starts) somewhere it
// must not be turned into a passage: a code block, the frontmatter, inline
// code, a [[link]], a link's (url) or a web address?
export function inNoGoZone(before: string, cursorLine: number, sections?: { type: string; position: { start: { line: number }; end: { line: number } } }[]): boolean {
  for (const s of sections || [])
    if ((s.type === "code" || s.type === "yaml" || s.type === "math") && cursorLine >= s.position.start.line && cursorLine <= s.position.end.line)
      return true;
  if ((before.match(/`/g) || []).length % 2 === 1) return true; // inside `code`
  const open = before.lastIndexOf("[[");
  if (open >= 0 && before.indexOf("]]", open) < 0) return true; // inside [[a link]]
  if (/\]\([^)]*$/.test(before)) return true; // inside a link's (url)
  if (/(https?:\/\/|www\.)\S*$/i.test(before)) return true;
  return false;
}

// The translations to offer: the default first; then those that work now
// (keys set); WEB always.
function providersFor(plugin: InkPagesPlugin): Provider[] {
  const cfg = bibleConfig(plugin);
  const list: Provider[] = [];
  const add = (p: Provider) => {
    if (!list.includes(p) && !providerProblem(p, cfg)) list.push(p);
  };
  add(plugin.settings.bibleDefault as Provider);
  PROVIDERS.forEach(add);
  return list;
}
// Is a reference being typed at the end of `before`? Where it starts (the
// trigger prefix included), and its text. `ok`: may it be one here?
function refAtEnd(plugin: InkPagesPlugin, before: string, ok: (upTo: string) => boolean): { start: number; query: string } | null {
  if (!plugin.settings.bibleEnabled) return null;
  const m = TRAIL.exec(before);
  if (!m) return null;
  const query = m[1];
  const at = m.index + m[0].indexOf(query);
  const pre = before.slice(0, at);
  if (!ok(pre)) return null;
  const prefix = triggerPrefix(plugin);
  if (prefix && !pre.endsWith(prefix)) return null;
  const a = analyze(query);
  if (!a) return null;
  // Book names alone ("Mark", "job", "Acts", "James") are everyday words:
  // without a trigger prefix, only a book *and a chapter* is a reference,
  // so Enter after a plain word is never taken over.
  if (a.mode === "book" && !prefix) return null;
  return { start: at - prefix.length, query };
}
const triggerPrefix = (plugin: InkPagesPlugin) => (plugin.settings.bibleTriggerPrefix || "").trim();
function choicesFor(plugin: InkPagesPlugin, query: string, links: boolean): Item[] {
  const a = analyze(query);
  if (!a) return [];
  if (a.mode === "book") return a.matches.map((book) => ({ kind: "book", book }));
  const ps = providersFor(plugin);
  const items: Item[] = ps.map((provider) => ({ kind: "insert", provider, ref: a.ref }));
  if (links && bibleFormatOpts(plugin).logosLinks) items.push({ kind: "link", provider: ps[0], ref: a.ref });
  return items;
}
function wordsFor(item: Item): { title: string; note: string } {
  if (item.kind === "book") {
    const many = item.book.chapters > 1;
    return { title: item.book.name, note: `${item.book.chapters} chapter${many ? "s" : ""} · then type ${many ? "chapter:verse" : "the verse"}` };
  }
  if (item.kind === "link") return { title: `Link ${item.ref.human}`, note: "Just the reference; a tap opens it in Logos" };
  return { title: `Insert ${item.ref.human}`, note: PROVIDER_LABELS[item.provider] };
}

// The same suggestions in a notebook's text boxes and table cells (v0.55).
// `links`: can a link be put there?
export function verseHook(plugin: InkPagesPlugin, put: (typed: string, nth: number, it: VerseChoice) => void, links: boolean): VerseHook {
  return (before) => {
    const line = before.lastIndexOf("\n") + 1;
    const q = refAtEnd(plugin, before.slice(line), (pre) => !inNoGoZone(pre, 0));
    if (!q) return null;
    const start = line + q.start;
    const typed = before.slice(start);
    const items = choicesFor(plugin, q.query, links).map((it) => {
      const { title, note } = wordsFor(it);
      if (it.kind === "book") return { label: title, detail: note, insert: triggerPrefix(plugin) + it.book.name + " " };
      const nth = before.slice(0, start).split(typed).length - 1;
      return { label: title, detail: note, insert: typed, run: () => put(typed, nth, it) };
    });
    // the name is there already: nothing to complete
    if (items.length === 1 && items[0].insert.trim().toLowerCase() === typed.trim().toLowerCase() && !("run" in items[0])) return null;
    return { start, items };
  };
}

export class BibleSuggest extends EditorSuggest<Item> {
  constructor(private plugin: InkPagesPlugin) {
    super(plugin.app);
  }

  onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    const sections = file ? this.app.metadataCache.getFileCache(file)?.sections : undefined;
    const q = refAtEnd(this.plugin, editor.getLine(cursor.line).slice(0, cursor.ch), (pre) => !inNoGoZone(pre, cursor.line, sections));
    return q && { start: { line: cursor.line, ch: q.start }, end: cursor, query: q.query };
  }

  getSuggestions(context: EditorSuggestContext): Item[] {
    return choicesFor(this.plugin, context.query, true);
  }

  renderSuggestion(item: Item, el: HTMLElement): void {
    const { title, note } = wordsFor(item);
    el.addClass("ip-bible-sugg");
    el.createDiv({ cls: "ip-bible-title", text: title });
    el.createDiv({ cls: "ip-bible-note", text: note });
  }

  selectSuggestion(item: Item): void {
    const ctx = this.context;
    if (!ctx) return;
    const editor = ctx.editor;
    if (item.kind === "book") {
      editor.replaceRange(triggerPrefix(this.plugin) + item.book.name + " ", ctx.start, ctx.end);
      return;
    }
    if (item.kind === "link") {
      const text = refMarkdown(item.ref, providerTranslation(this.plugin, item.provider));
      placePassage(editor, ctx.start, ctx.end, text, true);
      return;
    }
    void insertPassageAt(this.plugin, editor, ctx.start, ctx.end, item.provider, item.ref);
  }
}

// Put a passage where the reference was typed. While it loads, a marker holds
// the place; it is found again afterwards, so typing elsewhere meanwhile
// doesn't move the passage. A quote goes on lines of its own.
let markerN = 0;
export async function insertPassageAt(
  plugin: InkPagesPlugin,
  editor: Editor,
  start: EditorPosition,
  end: EditorPosition,
  provider: Provider,
  ref: BibleRef
): Promise<void> {
  const marker = `⏳ ${ref.human}…${"​".repeat((markerN++ % 7) + 1)}`;
  editor.replaceRange(marker, start, end);
  const find = (): [EditorPosition, EditorPosition] | null => {
    const at = editor.getValue().indexOf(marker);
    return at < 0 ? null : [editor.offsetToPos(at), editor.offsetToPos(at + marker.length)];
  };
  const opts = bibleFormatOpts(plugin);
  let text: string;
  try {
    const res = await fetchPassage(provider, ref, bibleConfig(plugin));
    text = formatPassage(ref, res, opts);
  } catch (e) {
    console.error("InkPages Bible insert failed", e);
    new Notice(`Bible: ${e instanceof Error && e.message ? e.message : "lookup failed"}`);
    const at = find();
    if (at) editor.replaceRange(ref.human, at[0], at[1]);
    return;
  }
  const at = find();
  if (!at) {
    // the marker was deleted, or the note closed: don't lose the passage
    try {
      await navigator.clipboard.writeText(text);
      new Notice(`${ref.human}: the place was gone, so the passage was copied.`);
    } catch {
      new Notice(`${ref.human}: the place was gone.`);
    }
    return;
  }
  placePassage(editor, at[0], at[1], text, opts.format === "inline");
}

// Replace a..b with a passage. A quote goes on lines of its own, with a blank
// line after it (or the next line would join the quote); the cursor ends up
// after it.
export function placePassage(editor: Editor, a: EditorPosition, b: EditorPosition, text: string, inline: boolean) {
  if (!inline) {
    const line = editor.getLine(a.line);
    const endLine = editor.getLine(b.line);
    if (line.slice(0, a.ch).trim()) text = "\n\n" + text;
    if (endLine.slice(b.ch).trim() || b.line >= editor.lastLine()) text = text + "\n\n";
    else if (editor.getLine(b.line + 1).trim()) text = text + "\n";
  }
  const at = editor.posToOffset(a);
  editor.replaceRange(text, a, b);
  editor.setCursor(editor.offsetToPos(at + text.length));
}

export { parseReference };
