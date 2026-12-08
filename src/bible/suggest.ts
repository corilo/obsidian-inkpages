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
import {
  Provider,
  PROVIDER_LABELS,
  fetchPassage,
  BibleConfig,
} from "./providers";
import { formatPassage } from "./format";
import type InkPagesPlugin from "../main";

type Item =
  | { kind: "book"; book: Book; tail: string }
  | { kind: "insert"; provider: Provider; ref: BibleRef };

const TRAIL = /([1-3]?\s?[A-Za-z][A-Za-z.]*(?:\s+of\s+[A-Za-z]+)?(?:\s+\d+(?::[\d,\-\s]*)?)?)\s*$/;

export class BibleSuggest extends EditorSuggest<Item> {
  constructor(private plugin: InkPagesPlugin) {
    super(plugin.app);
  }

  private cfg(): BibleConfig {
    const s = this.plugin.settings;
    return {
      esvApiKey: s.esvApiKey,
      nltApiKey: s.nltApiKey,
      apiBibleKey: s.apiBibleKey,
      apiBibleId: s.apiBibleId,
      webTranslation: s.webTranslation,
    };
  }

  private providers(): Provider[] {
    const s = this.plugin.settings;
    const list: Provider[] = [s.bibleDefault as Provider];
    const add = (p: Provider) => {
      if (!list.includes(p)) list.push(p);
    };
    add("web");
    if (s.esvApiKey) add("esv");
    if (s.nltApiKey) add("nlt");
    if (s.apiBibleKey && s.apiBibleId) add("apibible");
    return list;
  }

  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    _file: TFile
  ): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.bibleEnabled) return null;
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const m = TRAIL.exec(before);
    if (!m) return null;
    let candidate = m[1];
    let startCh = cursor.ch - candidate.length;

    const prefix = (this.plugin.settings.bibleTriggerPrefix || "").trim();
    if (prefix) {
      // require the prefix immediately before the candidate
      const pre = before.slice(0, startCh);
      if (!pre.endsWith(prefix)) return null;
    }

    const a = analyze(candidate);
    if (!a) return null;
    if (a.mode === "book") {
      // avoid firing on short common words unless a trigger prefix is used
      if (!prefix && candidate.trim().replace(/\.$/, "").length < 3) return null;
    }
    return {
      start: { line: cursor.line, ch: startCh },
      end: cursor,
      query: candidate,
    };
  }

  getSuggestions(context: EditorSuggestContext): Item[] {
    const a = analyze(context.query);
    if (!a) return [];
    if (a.mode === "book") {
      return a.matches.map((book) => ({ kind: "book", book, tail: "" }));
    }
    return this.providers().map((provider) => ({
      kind: "insert",
      provider,
      ref: a.ref,
    }));
  }

  renderSuggestion(item: Item, el: HTMLElement): void {
    el.addClass("ip-bible-sugg");
    if (item.kind === "book") {
      el.createDiv({ cls: "ip-bible-title", text: item.book.name });
      el.createDiv({
        cls: "ip-bible-note",
        text: `${item.book.chapters} chapters · type a chapter:verse`,
      });
    } else {
      el.createDiv({
        cls: "ip-bible-title",
        text: `Insert  ${item.ref.human}`,
      });
      el.createDiv({ cls: "ip-bible-note", text: PROVIDER_LABELS[item.provider] });
    }
  }

  selectSuggestion(item: Item): void {
    const ctx = this.context;
    if (!ctx) return;
    const editor = ctx.editor;
    if (item.kind === "book") {
      // complete the book name, leave cursor ready for "chapter:verse"
      editor.replaceRange(item.book.name + " ", ctx.start, ctx.end);
      // keep the suggester alive for the reference step
      return;
    }
    this.insertPassage(editor, ctx.start, ctx.end, item.provider, item.ref);
  }

  private async insertPassage(
    editor: Editor,
    start: EditorPosition,
    end: EditorPosition,
    provider: Provider,
    ref: BibleRef
  ) {
    const s = this.plugin.settings;
    const placeholder = `⏳ ${ref.human}…`;
    editor.replaceRange(placeholder, start, end);
    const startOff = editor.posToOffset(start);
    const endOff = startOff + placeholder.length;
    try {
      const res = await fetchPassage(provider, ref, this.cfg());
      const md = formatPassage(ref, res, {
        format: s.bibleFormat as any,
        includeRef: s.bibleIncludeRef,
        includeTranslation: s.bibleIncludeTranslation,
        includeCopyright: s.bibleIncludeCopyright,
      });
      editor.replaceRange(
        md,
        editor.offsetToPos(startOff),
        editor.offsetToPos(endOff)
      );
    } catch (e: any) {
      console.error("InkPages Bible insert failed", e);
      new Notice(`Bible: ${e?.message || "lookup failed"}`);
      editor.replaceRange(
        ref.human,
        editor.offsetToPos(startOff),
        editor.offsetToPos(endOff)
      );
    }
  }
}

export { parseReference };
