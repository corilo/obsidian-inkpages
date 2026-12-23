// "Link to…" picker: a note/file in the vault, a new note, a web address, or
// another page of this notebook. Resolves to a link target string:
//   - vault file  -> Obsidian link text (e.g. "Photosynthesis", "Bio.ink")
//   - new note    -> just its name, like [[New note]] in Obsidian: the note
//                    is made when the link is first opened (v0.44); or
//                    created now ("Create note … now", and "Send to a note…")
//   - URL         -> "https://…"
//   - page        -> "#p=<page id>" (inside this notebook)

import { errText } from "./util";
import { App, SuggestModal, TFile, Notice, normalizePath, prepareFuzzySearch } from "obsidian";

type Choice =
  | { kind: "file"; file: TFile; score: number }
  | { kind: "new"; name: string } // create the note now
  | { kind: "unres"; name: string } // link only; the note comes when opened
  | { kind: "url"; url: string }
  | { kind: "page"; id: string; label: string };

export interface PickLinkOpts {
  sourcePath: string; // the notebook's path (link text is relative to it)
  pages: { id: string; label: string }[]; // this notebook's pages
  title?: string;
  // only Markdown notes (and a new note): for "Send to a note…", where a
  // page of this notebook or a web address makes no sense
  notesOnly?: boolean;
}

// A note name that works as a file name on every system (and in a link).
function cleanName(s: string): string {
  return s.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();
}

const URL_RE = /^(https?:\/\/|www\.)\S+$/i;

export function pickLinkTarget(app: App, opts: PickLinkOpts): Promise<string | null> {
  return new Promise((resolve) => new LinkPicker(app, opts, resolve).open());
}

export class LinkPicker extends SuggestModal<Choice> {
  private settled = false;
  constructor(
    app: App,
    private opts: PickLinkOpts,
    private resolve: (v: string | null) => void
  ) {
    super(app);
    this.setPlaceholder(
      opts.title || (opts.notesOnly ? "Pick a note, or type a new name…" : "Link to a note, a page (p3), a new note or a web address…")
    );
    this.setInstructions(
      opts.notesOnly
        ? [
            { command: "↵", purpose: "pick" },
            { command: "esc", purpose: "cancel" },
          ]
        : [
            { command: "↵", purpose: "link" },
            { command: "p3", purpose: "a page of this notebook" },
            { command: "esc", purpose: "cancel" },
          ]
    );
    this.limit = 40;
  }

  getSuggestions(query: string): Choice[] {
    const q = query.trim();
    const out: Choice[] = [];
    const only = !!this.opts.notesOnly;
    if (!only && URL_RE.test(q)) out.push({ kind: "url", url: q.startsWith("www.") ? "https://" + q : q });

    // pages of this notebook: "p3" / "page 3" first; pages whose title
    // matches come after the matching notes (below)
    const pm = only ? null : /^p(?:age)?\s*\.?\s*(\d+)$/i.exec(q);
    if (pm) {
      const i = Number(pm[1]) - 1;
      const pg = this.opts.pages[i];
      if (pg) out.push({ kind: "page", id: pg.id, label: pg.label });
    }
    const titled: Choice[] = [];
    if (!only && !pm && q.length >= 2) {
      const lq = q.toLowerCase();
      this.opts.pages
        .filter((p) => !/^p\.\d+$/.test(p.label) && p.label.toLowerCase().includes(lq))
        .slice(0, 5)
        .forEach((p) => titled.push({ kind: "page", id: p.id, label: p.label }));
    }

    const files = this.app.vault
      .getFiles()
      .filter((f) => f.path !== this.opts.sourcePath && (!only || f.extension === "md"));
    if (!q) {
      // most recently modified first
      files
        .filter((f) => f.extension === "md" || f.extension === "ink")
        .sort((a, b) => (b.stat?.mtime || 0) - (a.stat?.mtime || 0))
        .slice(0, 30)
        .forEach((f) => out.push({ kind: "file", file: f, score: 0 }));
      return out;
    }
    const fuzzy = prepareFuzzySearch(q);
    const scored: Extract<Choice, { kind: "file" }>[] = [];
    for (const f of files) {
      const r = fuzzy(f.extension === "md" ? f.path.slice(0, -3) : f.path);
      if (r) scored.push({ kind: "file", file: f, score: r.score });
    }
    scored.sort((a, b) => b.score - a.score);
    out.push(...scored.slice(0, 30));
    out.push(...titled);
    const exact = files.some((f) => f.basename.toLowerCase() === q.toLowerCase());
    if ((only || !URL_RE.test(q)) && !exact && !pm) {
      if (!only && cleanName(q)) out.push({ kind: "unres", name: q });
      out.push({ kind: "new", name: q });
    }
    return out;
  }

  renderSuggestion(c: Choice, el: HTMLElement) {
    if (c.kind === "file") {
      el.createDiv({ text: c.file.extension === "md" ? c.file.basename : c.file.name });
      if (c.file.parent && c.file.parent.path !== "/")
        el.createDiv({ cls: "ip-lp-path", text: c.file.parent.path });
    } else if (c.kind === "unres") {
      el.createDiv({ text: `🔗 Link to “${cleanName(c.name)}”` });
      el.createDiv({ cls: "ip-lp-path", text: "No note yet: Obsidian makes it when you open the link" });
    } else if (c.kind === "new")
      el.createDiv({ text: this.opts.notesOnly ? `＋ Create note “${c.name}”` : `＋ Create note “${c.name}” now` });
    else if (c.kind === "url") el.createDiv({ text: `🌐 ${c.url}` });
    else el.createDiv({ text: `📄 This notebook: ${c.label}` });
  }

  onChooseSuggestion(c: Choice) {
    void this.choose(c);
  }
  private async choose(c: Choice) {
    this.settled = true;
    try {
      if (c.kind === "url") return this.resolve(c.url);
      if (c.kind === "page") return this.resolve(`#p=${c.id}`);
      if (c.kind === "file")
        return this.resolve(this.app.metadataCache.fileToLinktext(c.file, this.opts.sourcePath, true));
      // a link to a note that doesn't exist yet (unresolved, as in Obsidian)
      if (c.kind === "unres") return this.resolve(cleanName(c.name));
      // new note, in Obsidian's default location for new notes
      const name = cleanName(c.name) || "Untitled";
      const parent = this.app.fileManager.getNewFileParent(this.opts.sourcePath);
      let path = normalizePath(`${parent.path === "/" ? "" : parent.path + "/"}${name}.md`);
      let n = 2;
      while (this.app.vault.getAbstractFileByPath(path))
        path = normalizePath(`${parent.path === "/" ? "" : parent.path + "/"}${name} ${n++}.md`);
      const f = await this.app.vault.create(path, "");
      new Notice(`Created “${f.basename}”.`);
      this.resolve(this.app.metadataCache.fileToLinktext(f, this.opts.sourcePath, true));
    } catch (e) {
      new Notice("Could not create that link: " + errText(e));
      this.resolve(null);
    }
  }

  onClose() {
    // Obsidian closes the modal before calling onChooseSuggestion: wait a tick
    window.setTimeout(() => {
      if (!this.settled) {
        this.settled = true;
        this.resolve(null);
      }
    }, 50);
  }
}
