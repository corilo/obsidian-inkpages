import { App, Modal, Notice, Platform, Setting } from "obsidian";
import { parseRefDetailed, parseReference, BibleRef } from "./data";
import { Provider, PROVIDER_LABELS, PROVIDERS, fetchPassage, BibleConfig, PassageResult, providerProblem } from "./providers";
import { formatPassage, formatPassagePlain, BibleFormatOpts } from "./format";
import { refLinks, refMarkdown, RefLink } from "./logos";
import { PassageBrowser } from "./browse";
import { Study, studyTemplate } from "./study";
import { STUDY_CHOICES } from "../templates";
import { captureHandwrittenText } from "../capture";
import type InkPagesPlugin from "../main";

export function bibleConfig(plugin: InkPagesPlugin): BibleConfig {
  const s = plugin.settings;
  return {
    esvApiKey: s.esvApiKey,
    nltApiKey: s.nltApiKey,
    apiBibleKey: s.apiBibleKey,
    apiBibleId: s.apiBibleId,
    webTranslation: s.webTranslation,
  };
}
export function bibleFormatOpts(plugin: InkPagesPlugin): BibleFormatOpts {
  const s = plugin.settings;
  return {
    format: (s.bibleFormat) || "blockquote",
    includeRef: s.bibleIncludeRef,
    includeTranslation: s.bibleIncludeTranslation,
    includeCopyright: s.bibleIncludeCopyright,
    verseNumbers: s.bibleVerseNumbers !== false,
    logosLinks: s.bibleLogosLinks !== false,
  };
}
// What a reference is quoted from with this provider, before it's fetched
// (which Bible a link opens in Logos).
export function providerTranslation(plugin: InkPagesPlugin, p: Provider): string {
  const s = plugin.settings;
  return p === "esv" ? "ESV" : p === "nlt" ? "NLT" : p === "apibible" ? s.apiBibleId || "" : s.webTranslation || "";
}

// The translation picked last in this session (the setting is the default).
let lastProvider: Provider | null = null;

// What the dialog gives back. For a note: Markdown (`linkOnly`: just the
// reference as a link, to go inside a sentence). For a notebook: plain text for
// a text box ("" for a link only) and the reference as links of their own, as
// a text box can't hold one.
export interface BibleInsert {
  text: string;
  links: RefLink[];
  linkOnly: boolean;
  plain?: string; // all of it as text, reference included (inside other text)
  study?: Study; // the passage itself (for a study: maybe without its text)
}

// A passage for a notebook page: the reference as links, the text without it
// (or the reference in the text, when it isn't to be a link).
export function passageInsert(ref: BibleRef, res: PassageResult, opts: BibleFormatOpts): BibleInsert {
  const plain = formatPassagePlain(ref, res, opts);
  if (!opts.logosLinks || !opts.includeRef) return { text: plain, plain, links: [], linkOnly: false };
  const links = refLinks(ref, res.short);
  // (the translation's name with it, unless the text ends in "(ESV)")
  if (opts.includeTranslation && !res.credit) links.forEach((l) => (l.text += ` (${res.short})`));
  return { text: formatPassagePlain(ref, res, { ...opts, includeRef: false, includeTranslation: false }), plain, links, linkOnly: false };
}

// Opens a modal to look up a passage; resolves with what to insert (or null if
// cancelled). `plain`: for a notebook page; otherwise Markdown for a note.
export function openBibleInsert(app: App, plugin: InkPagesPlugin, initialRef = "", plain = false): Promise<BibleInsert | null> {
  return new Promise((resolve) => {
    new BibleInsertModal(app, plugin, initialRef, plain, resolve).open();
  });
}

// The same dialog to start a verse study: pick the passage, or none for an
// empty sheet. Null if cancelled.
export function openBibleStudy(app: App, plugin: InkPagesPlugin, initialRef = ""): Promise<Study | null> {
  return new Promise((resolve) => {
    new BibleInsertModal(app, plugin, initialRef, true, (v) => resolve(v?.study || null), true).open();
  });
}

export class BibleInsertModal extends Modal {
  private refInput!: HTMLInputElement;
  private provider: Provider;
  private preview!: HTMLElement;
  private status!: HTMLElement;
  private chips!: HTMLElement;
  private insertBtn!: HTMLButtonElement;
  private browser: PassageBrowser | null = null;
  private browseEl!: HTMLElement;
  private browseBtn!: HTMLButtonElement;
  // the text shown in the preview, and what it was made from: Insert uses it
  // only if the reference and translation are still the same
  private shown: { key: string; text: string; insert: BibleInsert } | null = null;
  private seq = 0;
  private settled = false;

  constructor(
    app: App,
    private plugin: InkPagesPlugin,
    private initialRef: string,
    private plain: boolean,
    private resolve: (v: BibleInsert | null) => void,
    private forStudy = false
  ) {
    super(app);
    this.provider = lastProvider || (plugin.settings.bibleDefault as Provider) || "web";
  }

  private key(ref: BibleRef) {
    const c = bibleConfig(this.plugin);
    return `${this.provider}|${c.webTranslation}|${c.apiBibleId}|${ref.query}|${JSON.stringify(bibleFormatOpts(this.plugin))}`;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-bible-modal");
    contentEl.createEl("h3", { text: this.forStudy ? "Bible verse study" : "Insert Bible passage" });
    if (this.forStudy)
      contentEl.createDiv({
        cls: "ip-bible-lead",
        text: "Pick the passage and the kind of study page. You get the text to read, then the page to study it on. A short passage goes at the top of the study page itself.",
      });

    const row = contentEl.createDiv({ cls: "ip-bible-refrow" });
    this.refInput = row.createEl("input", { type: "text", cls: "ip-bible-ref" });
    this.refInput.placeholder = "e.g. John 3:16-18, Ps 23, Rom 8:28";
    this.refInput.value = this.initialRef.trim();
    this.refInput.setAttr("spellcheck", "false");
    const hw = row.createEl("button", { text: "✍", cls: "ip-bible-hw" });
    hw.setAttr("aria-label", "Handwrite the reference");
    hw.onclick = async () => {
      const t = await captureHandwrittenText(this.app, this.plugin, {
        title: "Write the reference (e.g. John 3:16)",
        initial: this.refInput.value,
        applyLabel: "Use",
      });
      if (t != null) {
        this.refInput.value = t;
        this.onRefChange();
      }
    };
    this.browseBtn = row.createEl("button", { text: "Browse", cls: "ip-bible-whole" });
    this.browseBtn.setAttr("aria-label", "Pick the book, chapter and verses");
    this.browseBtn.onclick = () => this.toggleBrowse(!this.browser);
    this.status = contentEl.createDiv({ cls: "ip-bible-status" });
    this.chips = contentEl.createDiv({ cls: "ip-bible-chips" });

    if (this.forStudy)
      new Setting(contentEl).setName("Study page").addDropdown((d) => {
        for (const [t, name] of STUDY_CHOICES) d.addOption(t, name);
        d.setValue(studyTemplate(this.plugin.settings.studyTemplate)).onChange(async (v) => {
          this.plugin.settings.studyTemplate = v; // (kept for the next study)
          await this.plugin.saveSettings();
        });
      });
    new Setting(contentEl).setName("Translation").addDropdown((d) => {
      const cfg = bibleConfig(this.plugin);
      for (const p of PROVIDERS) d.addOption(p, PROVIDER_LABELS[p] + (providerProblem(p, cfg) ? " — set up in settings" : ""));
      d.setValue(this.provider).onChange((v) => {
        this.provider = v as Provider;
        lastProvider = this.provider;
        this.onRefChange();
        this.browser?.reload();
      });
    });

    this.browseEl = contentEl.createDiv();
    this.preview = contentEl.createDiv({ cls: "ip-bible-preview" });

    const foot = contentEl.createDiv({ cls: "ip-capture-foot" });
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.finish(null);
    foot.createEl("button", { text: "Preview" }).onclick = () => {
      this.toggleBrowse(false);
      void this.doFetch();
    };
    if (this.forStudy) {
      const b = foot.createEl("button", { text: "Page only" });
      b.setAttr("aria-label", "Just the study page, without the passage's text");
      b.onclick = () => this.sheetOnly();
    } else
      foot.createEl("button", { text: "Copy" }).onclick = async () => {
        const t = await this.ensureText();
        if (t) {
          await navigator.clipboard.writeText(t);
          new Notice("Copied the passage.");
        }
      };
    if (!this.forStudy && bibleFormatOpts(this.plugin).logosLinks) {
      const link = foot.createEl("button", { text: "Link only" });
      link.setAttr("aria-label", "Insert just the reference, as a link that opens Logos");
      link.onclick = () => this.insertLink();
    }
    this.insertBtn = foot.createEl("button", { text: this.forStudy ? "Create study" : "Insert", cls: "mod-cta" });
    this.insertBtn.onclick = async () => {
      if (!(await this.ensureText()) || !this.shown) return;
      const got = this.shown.insert;
      // (the kind of page may have been changed since the text was fetched)
      if (got.study) got.study.template = studyTemplate(this.plugin.settings.studyTemplate);
      this.finish(got);
    };

    this.refInput.addEventListener("input", () => this.onRefChange());
    this.refInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      // Enter: preview; Enter again on the same preview: insert
      const r = parseRefDetailed(this.refInput.value);
      if (r.ok && this.shown?.key === this.key(r.ref)) this.insertBtn.click();
      else {
        this.toggleBrowse(false);
        void this.doFetch();
      }
    });
    this.onRefChange();
    if (this.forStudy && !this.initialRef.trim()) this.toggleBrowse(true);
    if (!Platform.isMobile) window.setTimeout(() => this.refInput.focus(), 50);
    else if (this.initialRef.trim()) void this.doFetch();
  }

  // Books, chapters and verses to tap, in place of the preview.
  private toggleBrowse(on: boolean) {
    if (on === !!this.browser) return;
    this.browseBtn.toggleClass("mod-cta", on);
    this.preview.toggleClass("ip-hidden", on);
    this.browseEl.empty();
    if (!on) {
      this.browser = null;
      return;
    }
    this.browser = new PassageBrowser(this.browseEl.createDiv(), {
      fetch: (q) => {
        const r = parseReference(q);
        if (!r) return Promise.reject(new Error("Lookup failed."));
        return fetchPassage(this.provider, r, bibleConfig(this.plugin));
      },
      pick: (q) => {
        this.refInput.value = q;
        this.onRefChange();
      },
    });
    this.browser.open(this.refInput.value);
  }

  // A study without the passage's text (offline, or read in a paper Bible);
  // nothing typed: an empty sheet.
  private sheetOnly() {
    const raw = this.refInput.value.trim();
    const r = raw ? parseRefDetailed(raw) : null;
    if (r && !r.ok) {
      new Notice(r.error || "");
      return;
    }
    this.finish({ text: "", links: [], linkOnly: true, study: { ref: r?.ref, template: studyTemplate(this.plugin.settings.studyTemplate) } });
  }

  // Says at once what the reference reads as (or what's wrong with it).
  private onRefChange() {
    const raw = this.refInput.value.trim();
    this.chips.empty();
    this.status.removeClass("is-error");
    if (!raw) {
      this.status.setText("");
      return;
    }
    const r = parseRefDetailed(raw);
    const problem = providerProblem(this.provider, bibleConfig(this.plugin));
    if (r.ok) {
      this.status.setText(problem ? `→ ${r.ref.human} · ${problem}` : `→ ${r.ref.human}`);
      this.status.toggleClass("is-error", !!problem);
    } else {
      this.status.setText(r.error || "");
      this.status.addClass("is-error");
      // "Jo 3:16": tap the book meant
      if (r.books && r.books.length > 1) {
        const rest = /\s(\d[\d\s:.,;\-–—v]*)$/i.exec(raw)?.[1] || "";
        for (const b of r.books) {
          const chip = this.chips.createEl("button", { cls: "ip-chip", text: b.name });
          chip.onclick = () => {
            this.refInput.value = `${b.name} ${rest}`.trim();
            this.onRefChange();
            if (rest) void this.doFetch();
            else this.refInput.focus();
          };
        }
      }
    }
    // a preview of another reference or translation is out of date
    if (this.shown && !(r.ok && this.shown.key === this.key(r.ref))) {
      this.preview.addClass("is-stale");
    } else this.preview.removeClass("is-stale");
  }

  // The reference alone, as a link: nothing to look up.
  private insertLink() {
    const r = parseRefDetailed(this.refInput.value);
    if (!r.ok) {
      new Notice(r.error || "");
      return;
    }
    const t = providerTranslation(this.plugin, this.provider);
    this.finish(
      this.plain
        ? { text: "", links: refLinks(r.ref, t), linkOnly: true }
        : { text: refMarkdown(r.ref, t), links: [], linkOnly: true }
    );
  }

  private async ensureText(): Promise<string | null> {
    const r = parseRefDetailed(this.refInput.value);
    if (r.ok && this.shown?.key === this.key(r.ref)) return this.shown.text;
    return this.doFetch();
  }

  private async doFetch(): Promise<string | null> {
    const r = parseRefDetailed(this.refInput.value);
    if (!r.ok) {
      new Notice(r.error || "");
      return null;
    }
    const ref = r.ref;
    const mine = ++this.seq;
    this.preview.removeClass("is-stale");
    this.preview.setText("Loading…");
    let res: PassageResult;
    try {
      res = await fetchPassage(this.provider, ref, bibleConfig(this.plugin));
    } catch (e) {
      if (mine !== this.seq) return null;
      this.preview.setText("");
      this.status.setText(e instanceof Error && e.message ? e.message : "Lookup failed.");
      this.status.addClass("is-error");
      return null;
    }
    if (mine !== this.seq) return null; // a newer request is on its way
    const opts = bibleFormatOpts(this.plugin);
    const text = this.plain ? formatPassagePlain(ref, res, opts) : formatPassage(ref, res, opts);
    const insert: BibleInsert = {
      ...(this.plain ? passageInsert(ref, res, opts) : { text, links: [], linkOnly: false }),
      study: { ref, res, template: "versestudy" },
    };
    this.shown = { key: this.key(ref), text, insert };
    // the preview shows the passage as it will read
    this.preview.empty();
    this.preview.createDiv({ cls: "ip-bible-title", text: `${ref.human} (${res.short})` });
    this.preview.createDiv({ cls: "ip-bible-text", text: formatPassagePlain(ref, res, { ...opts, includeRef: false, includeTranslation: false, includeCopyright: false }) });
    if (res.attribution) this.preview.createDiv({ cls: "ip-bible-note", text: res.attribution });
    return text;
  }

  private finish(v: BibleInsert | null) {
    if (this.settled) return;
    this.settled = true;
    this.resolve(v);
    this.close();
  }
  onClose() {
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.resolve(null);
    }
  }
}
