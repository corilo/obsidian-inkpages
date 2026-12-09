// The meaning of a word picked on a PDF page (v0.31). Black on white, big
// type: made for e-ink.
import { App, Modal } from "obsidian";
import { DictResult, lookupWord, cleanWord } from "./dict";

export class DictModal extends Modal {
  constructor(
    app: App,
    private text: string,
    private copy: (s: string) => void,
    private lookup: (w: string) => Promise<DictResult | null> = lookupWord
  ) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("ip-dict-modal");
    contentEl.empty();
    const words = this.text.trim().split(/\s+/);
    // a phrase is looked up as a whole first, then by its first word
    const query = words.length > 4 ? words[0] : this.text.trim();
    contentEl.createEl("h2", { cls: "ip-dict-word", text: cleanWord(query) || query });
    const body = contentEl.createDiv({ cls: "ip-dict-body", text: "Looking it up…" });
    const foot = contentEl.createDiv({ cls: "ip-dict-foot" });
    void this.run(query, words, body, foot);
  }

  private async run(query: string, words: string[], body: HTMLElement, foot: HTMLElement) {
    let r: DictResult | null = null;
    let offline = false;
    try {
      r = await this.lookup(query);
      if (!r && words.length > 1 && query !== words[0]) r = await this.lookup(words[0]);
    } catch (_) {
      offline = true;
    }
    body.empty();
    const btn = (label: string, fn: () => void) => {
      const b = foot.createEl("button", { text: label });
      b.onclick = fn;
    };
    const wiki = `https://en.wiktionary.org/w/index.php?search=${encodeURIComponent(cleanWord(query) || query)}`;
    if (!r) {
      body.createDiv({
        cls: "ip-dict-none",
        text: offline
          ? "No connection: the dictionary needs the internet."
          : `No dictionary entry for “${cleanWord(query) || query}”.`,
      });
      btn("Search Wiktionary", () => window.open(wiki));
      btn("Copy", () => this.copy(this.text));
      btn("Close", () => this.close());
      return;
    }
    const titleEl = this.contentEl.querySelector(".ip-dict-word");
    if (titleEl) titleEl.setText(r.word);
    if (r.phonetic) body.createDiv({ cls: "ip-dict-phon", text: r.phonetic });
    const MAX_SENSES = 4;
    const MAX_DEFS = 3;
    const all = r.senses;
    const render = (full: boolean) => {
      list.empty();
      for (const s of full ? all : all.slice(0, MAX_SENSES)) {
        const sec = list.createDiv({ cls: "ip-dict-sense" });
        sec.createDiv({ cls: "ip-dict-pos", text: [s.lang, s.pos].filter(Boolean).join(" · ") });
        const ol = sec.createEl("ol");
        for (const d of full ? s.defs : s.defs.slice(0, MAX_DEFS)) {
          const li = ol.createEl("li", { text: d.d });
          if (d.ex) li.createDiv({ cls: "ip-dict-ex", text: `“${d.ex}”` });
        }
      }
    };
    const list = body.createDiv();
    render(false);
    const more = all.length > MAX_SENSES || all.some((s) => s.defs.length > MAX_DEFS);
    if (more) {
      const m = body.createEl("button", { cls: "ip-dict-more", text: "Show all meanings" });
      m.onclick = () => {
        render(true);
        m.remove();
      };
    }
    body.createDiv({ cls: "ip-dict-src", text: `From ${r.source}.` });
    btn("Open in Wiktionary", () => window.open(r!.url));
    btn("Copy", () => this.copy(this.text));
    btn("Close", () => this.close());
  }

  onClose() {
    this.contentEl.empty();
  }
}
