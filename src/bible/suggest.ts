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
import type InkPagesPlugin from "../main";

type Item =
  | { kind: "book"; book: Book }
  | { kind: "insert"; provider: Provider; ref: BibleRef }
  | { kind: "link"; ref: BibleRef };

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

export class BibleSuggest extends EditorSuggest<Item> {
  constructor(private plugin: InkPagesPlugin) {
    super(plugin.app);
  }

  // The default first; then those that work now (keys set); WEB always.
  private providers(): Provider[] {
    const s = this.plugin.settings;
    const cfg = bibleConfig(this.plugin);
    const list: Provider[] = [];
    const add = (p: Provider) => {
      if (!list.includes(p) && !providerProblem(p, cfg)) list.push(p);
    };
    add(s.bibleDefault as Provider);
    PROVIDERS.forEach(add);
    return list;
  }

  onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.bibleEnabled) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const m = TRAIL.exec(before);
    if (!m) return null;
    const candidate = m[1];
    const startCh = m.index + m[0].indexOf(candidate);
    const sections = file ? this.app.metadataCache.getFileCache(file)?.sections : undefined;
    if (inNoGoZone(before.slice(0, startCh), cursor.line, sections)) return null;

    const prefix = (this.plugin.settings.bibleTriggerPrefix || "").trim();
    const pre = before.slice(0, startCh);
    if (prefix && !pre.endsWith(prefix)) return null;

    const a = analyze(candidate);
    if (!a) return null;
    // Book names alone ("Mark", "job", "Acts", "James") are everyday words:
    // without a trigger prefix, only a book *and a chapter* is a reference,
    // so Enter after a plain word is never taken over.
    if (a.mode === "book" && !prefix) return null;
    return {
      start: { line: cursor.line, ch: prefix ? startCh - prefix.length : startCh },
      end: cursor,
      query: candidate,
    };
  }

  getSuggestions(context: EditorSuggestContext): Item[] {
    const a = analyze(context.query);
    if (!a) return [];
    if (a.mode === "book") return a.matches.map((book) => ({ kind: "book", book }));
    const items: Item[] = this.providers().map((provider) => ({ kind: "insert", provider, ref: a.ref }));
    if (bibleFormatOpts(this.plugin).logosLinks) items.push({ kind: "link", ref: a.ref });
    return items;
  }

  renderSuggestion(item: Item, el: HTMLElement): void {
    el.addClass("ip-bible-sugg");
    if (item.kind === "book") {
      el.createDiv({ cls: "ip-bible-title", text: item.book.name });
      el.createDiv({
        cls: "ip-bible-note",
        text: `${item.book.chapters} chapter${item.book.chapters > 1 ? "s" : ""} · then type ${item.book.chapters > 1 ? "chapter:verse" : "the verse"}`,
      });
    } else if (item.kind === "link") {
      el.createDiv({ cls: "ip-bible-title", text: `Link ${item.ref.human}` });
      el.createDiv({ cls: "ip-bible-note", text: "Just the reference; a tap opens it in Logos" });
    } else {
      el.createDiv({ cls: "ip-bible-title", text: `Insert ${item.ref.human}` });
      el.createDiv({ cls: "ip-bible-note", text: PROVIDER_LABELS[item.provider] });
    }
  }

  selectSuggestion(item: Item): void {
    const ctx = this.context;
    if (!ctx) return;
    const editor = ctx.editor;
    if (item.kind === "book") {
      const prefix = (this.plugin.settings.bibleTriggerPrefix || "").trim();
      editor.replaceRange(prefix + item.book.name + " ", ctx.start, ctx.end);
      return;
    }
    if (item.kind === "link") {
      const text = refMarkdown(item.ref, providerTranslation(this.plugin, this.providers()[0]));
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
