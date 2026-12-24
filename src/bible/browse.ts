// Pick a passage by tapping (v0.52), for a tablet without a keyboard: book →
// chapter → the chapter's text, where a tap picks a verse and a second tap
// picks up to there.
import { BOOKS, Book, chapterText, parseReference } from "./data";
import { PassageResult } from "./providers";

export interface BrowseHost {
  fetch(ref: string): Promise<PassageResult>;
  pick(ref: string): void; // a passage was tapped
}

export class PassageBrowser {
  private seq = 0; // the newest screen: a chapter that arrives late is dropped
  private where: { book: Book; chapter: number } | null = null;

  constructor(private el: HTMLElement, private host: BrowseHost) {
    el.addClass("ip-bible-browse");
  }

  // Open at a passage's chapter, or at the list of books.
  open(ref = "") {
    const r = parseReference(ref);
    if (r) void this.verses(r.book, r.chapter);
    else this.books();
  }
  // another translation: show the chapter in it
  reload() {
    if (this.where) void this.verses(this.where.book, this.where.chapter);
  }

  private head(title: string, back?: () => void): HTMLElement {
    this.seq++;
    this.where = null;
    this.el.empty();
    this.el.scrollTop = 0;
    const h = this.el.createDiv({ cls: "ip-bible-bhead" });
    if (back) {
      const b = h.createEl("button", { text: "‹", cls: "ip-bible-back" });
      b.setAttr("aria-label", "Back");
      b.onclick = back;
    }
    h.createSpan({ cls: "ip-bible-title", text: title });
    return h;
  }

  private books() {
    this.head("Pick a book");
    const nt = BOOKS.findIndex((b) => b.osis === "MAT");
    for (const [name, list] of [
      ["Old Testament", BOOKS.slice(0, nt)],
      ["New Testament", BOOKS.slice(nt)],
    ] as const) {
      this.el.createDiv({ cls: "ip-bible-bgroup", text: name });
      const grid = this.el.createDiv({ cls: "ip-bible-books" });
      for (const b of list)
        grid.createEl("button", { text: b.name }).onclick = () => (b.chapters === 1 ? void this.verses(b, 1) : this.chapters(b));
    }
  }

  private chapters(book: Book) {
    this.head(book.name, () => this.books());
    const grid = this.el.createDiv({ cls: "ip-bible-nums" });
    for (let c = 1; c <= book.chapters; c++) grid.createEl("button", { text: String(c) }).onclick = () => void this.verses(book, c);
  }

  private async verses(book: Book, c: number) {
    const whole = chapterText(book, c);
    const h = this.head(book.chapters === 1 ? book.name : whole, () => (book.chapters === 1 ? this.books() : this.chapters(book)));
    this.where = { book, chapter: c };
    const mine = this.seq;
    const all = h.createEl("button", { text: "Whole chapter", cls: "ip-bible-whole" });
    const step = (to: number, text: string, label: string) => {
      if (to < 1 || to > book.chapters) return;
      const b = h.createEl("button", { text, cls: "ip-bible-back" });
      b.setAttr("aria-label", label);
      b.onclick = () => void this.verses(book, to);
    };
    step(c - 1, "←", "Previous chapter");
    step(c + 1, "→", "Next chapter");
    const hint = this.el.createDiv({ cls: "ip-bible-hint", text: "Loading…" });
    const list = this.el.createDiv({ cls: "ip-bible-verses" });
    const rows = new Map<number, HTMLElement>();
    let from = 0,
      to = 0;
    const show = () => rows.forEach((el, v) => el.toggleClass("is-picked", v >= from && v <= to));
    all.onclick = () => {
      from = 1;
      to = Infinity;
      show();
      this.host.pick(whole);
    };
    let res: PassageResult;
    try {
      res = await this.host.fetch(whole);
    } catch (e) {
      if (mine === this.seq) hint.setText(e instanceof Error && e.message ? e.message : "Lookup failed.");
      return;
    }
    if (mine !== this.seq) return;
    hint.setText("Tap a verse. Tap another one to take all the verses between them.");
    for (const v of res.verses) {
      const row = list.createEl("button", { cls: "ip-bible-verse" });
      row.createSpan({ cls: "ip-bible-vnum", text: String(v.v) });
      row.createSpan({ text: v.text.replace(/\n/g, " ") });
      rows.set(v.v, row);
      row.onclick = () => {
        // first tap: this verse; second: up to here; third: start again
        if (from && from === to && v.v !== from) [from, to] = [Math.min(from, v.v), Math.max(from, v.v)];
        else from = to = v.v;
        show();
        const name = book.osis === "PSA" ? "Psalm" : book.name;
        this.host.pick(`${name} ${c}:${from}${to > from ? `-${to}` : ""}`);
      };
    }
    if (res.credit || res.attribution) list.createDiv({ cls: "ip-bible-note", text: res.attribution || res.credit });
  }
}
