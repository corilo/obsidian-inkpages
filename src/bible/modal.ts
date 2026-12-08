import { App, Modal, Notice, Setting } from "obsidian";
import { parseReference } from "./data";
import {
  Provider,
  PROVIDER_LABELS,
  fetchPassage,
  BibleConfig,
} from "./providers";
import { formatPassage, formatPassagePlain, BibleFormatOpts } from "./format";
import type InkPagesPlugin from "../main";

// Opens a modal to look up a passage; resolves with the formatted text (or null
// if cancelled). When `plain` is true, returns plain text (for canvas text
// boxes); otherwise markdown.
export function openBibleInsert(
  app: App,
  plugin: InkPagesPlugin,
  initialRef = "",
  plain = false
): Promise<string | null> {
  return new Promise((resolve) => {
    new BibleInsertModal(app, plugin, initialRef, plain, resolve).open();
  });
}

class BibleInsertModal extends Modal {
  private refInput!: HTMLInputElement;
  private provider: Provider;
  private preview!: HTMLElement;
  private lastMd: string | null = null;
  private settled = false;

  constructor(
    app: App,
    private plugin: InkPagesPlugin,
    private initialRef: string,
    private plain: boolean,
    private resolve: (v: string | null) => void
  ) {
    super(app);
    this.provider = plugin.settings.bibleDefault as Provider;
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
  private fmt(): BibleFormatOpts {
    const s = this.plugin.settings;
    return {
      format: s.bibleFormat as any,
      includeRef: s.bibleIncludeRef,
      includeTranslation: s.bibleIncludeTranslation,
      includeCopyright: s.bibleIncludeCopyright,
    };
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "Insert Bible passage" });

    new Setting(contentEl).setName("Reference").addText((t) => {
      this.refInput = t.inputEl;
      t.setPlaceholder("e.g. John 3:16-17").setValue(this.initialRef);
      t.inputEl.style.width = "100%";
      t.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.doFetch();
      });
    });

    new Setting(contentEl).setName("Translation").addDropdown((d) => {
      (["web", "esv", "nlt", "apibible"] as Provider[]).forEach((p) =>
        d.addOption(p, PROVIDER_LABELS[p])
      );
      d.setValue(this.provider).onChange((v) => (this.provider = v as Provider));
    });

    const row = contentEl.createDiv({ cls: "ip-capture-row" });
    row.createEl("button", { text: "Preview", cls: "mod-cta" }).onclick = () =>
      this.doFetch();

    this.preview = contentEl.createDiv({ cls: "ip-bible-preview" });

    const foot = contentEl.createDiv({ cls: "ip-capture-foot" });
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.finish(null);
    foot.createEl("button", { text: "Copy" }).onclick = async () => {
      const md = await this.ensureMd();
      if (md) {
        await navigator.clipboard.writeText(md);
        new Notice("Copied passage to clipboard.");
      }
    };
    foot.createEl("button", { text: "Insert", cls: "mod-cta" }).onclick =
      async () => {
        const md = await this.ensureMd();
        if (md) this.finish(md);
      };
  }

  private async ensureMd(): Promise<string | null> {
    if (this.lastMd) return this.lastMd;
    return this.doFetch();
  }

  private async doFetch(): Promise<string | null> {
    const ref = parseReference(this.refInput.value);
    if (!ref) {
      new Notice("Couldn't read that reference. Try e.g. “Romans 8:28”.");
      return null;
    }
    this.preview.setText("Loading…");
    try {
      const res = await fetchPassage(this.provider, ref, this.cfg());
      const md = this.plain
        ? formatPassagePlain(ref, res, this.fmt())
        : formatPassage(ref, res, this.fmt());
      this.lastMd = md;
      this.preview.empty();
      this.preview.createEl("div", { cls: "ip-bible-title", text: ref.human + ` (${res.short})` });
      this.preview.createEl("div", { text: res.text });
      return md;
    } catch (e: any) {
      this.preview.setText("");
      new Notice(`Bible: ${e?.message || "lookup failed"}`);
      return null;
    }
  }

  private finish(v: string | null) {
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
