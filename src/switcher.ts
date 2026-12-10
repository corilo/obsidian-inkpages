// "Go to a notebook page…" (v0.39): a quick switcher over every notebook and
// every titled, tagged or bookmarked page in the vault. It reads the page
// links Obsidian already keeps for index notes (and any note linking into a
// notebook), so it opens at once without reading the notebooks themselves.
import { App, FuzzySuggestModal, TFile } from "obsidian";

export interface PageEntry {
  label: string; // "Biology › p.3 · Photosynthesis"
  link: string; // "Notes/Biology.ink#p=…"
  sort: number;
}

export function notebookPageEntries(app: App): PageEntry[] {
  const out = new Map<string, PageEntry>();
  const inks = app.vault.getFiles().filter((f) => f.extension === "ink");
  for (const f of inks) out.set(f.path, { label: f.basename, link: f.path, sort: 0 });
  for (const md of app.vault.getMarkdownFiles()) {
    const links = app.metadataCache.getFileCache(md)?.links || [];
    for (const l of links) {
      const m = /^(.*?\.ink)#(p=[\w-]+|page=\d+)$/.exec(l.link);
      if (!m) continue;
      const ink = app.metadataCache.getFirstLinkpathDest(m[1], md.path);
      if (!(ink instanceof TFile)) continue;
      const key = `${ink.path}#${m[2]}`;
      const shown = (l.displayText && l.displayText !== l.link ? l.displayText : m[2]).replace(new RegExp("^" + escapeRe(ink.basename) + "\\s*"), "");
      const num = /p\.(\d+)/.exec(shown);
      const prev = out.get(key);
      const label = `${ink.basename} › ${shown}`;
      // the longest label wins (index notes write "p.3 · Title")
      if (!prev || label.length > prev.label.length) out.set(key, { label, link: key, sort: num ? +num[1] : 1 });
    }
  }
  return [...out.values()].sort((a, b) => {
    const na = a.link.replace(/#.*$/, ""),
      nb = b.link.replace(/#.*$/, "");
    return na === nb ? a.sort - b.sort : na.localeCompare(nb);
  });
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class NotebookPageSwitcher extends FuzzySuggestModal<PageEntry> {
  constructor(app: App) {
    super(app);
    this.setPlaceholder("Go to a notebook or page… (titled, tagged and bookmarked pages)");
  }
  getItems(): PageEntry[] {
    return notebookPageEntries(this.app);
  }
  getItemText(e: PageEntry): string {
    return e.label;
  }
  onChooseItem(e: PageEntry, evt: MouseEvent | KeyboardEvent): void {
    void this.app.workspace.openLinkText(e.link, "", !!(evt && (evt.ctrlKey || evt.metaKey)));
  }
}
