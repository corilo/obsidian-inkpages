// Tag editor used for a lasso selection, a text box or a page.
// E-ink friendly: tap existing tags (this notebook's + the vault's most used)
// instead of typing; or type; or handwrite (recognized when online
// recognition is on).

import { App, Modal, Notice } from "obsidian";
import { parseTagList } from "./index-note";
import { captureHandwrittenText } from "./capture";
import type InkPagesPlugin from "./main";

export interface TagEditResult {
  tags: string[];
  note?: string;
}

export interface TagModalOpts {
  title: string;
  tags: string[];
  note?: string;
  withNote?: boolean; // show the optional note field (clips)
  suggestions: string[]; // tags already used in this notebook
  removable?: boolean; // offer "Remove tags"
}

export function editTags(app: App, plugin: InkPagesPlugin, opts: TagModalOpts): Promise<TagEditResult | null> {
  return new Promise((resolve) => new TagModal(app, plugin, opts, resolve).open());
}

// Most used tags in the vault (without "#"), best first.
export function vaultTags(app: App, max = 30): string[] {
  try {
    const rec: Record<string, number> = (app.metadataCache as any).getTags?.() || {};
    return Object.entries(rec)
      .sort((a, b) => b[1] - a[1])
      .slice(0, max)
      .map(([t]) => t.replace(/^#/, ""));
  } catch (_) {
    return [];
  }
}

class TagModal extends Modal {
  private tags: string[];
  private done = false;
  private chipsEl!: HTMLElement;
  private sugEl!: HTMLElement;

  constructor(
    app: App,
    private plugin: InkPagesPlugin,
    private opts: TagModalOpts,
    private resolve: (r: TagEditResult | null) => void
  ) {
    super(app);
    this.tags = opts.tags.slice();
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-tagmodal");
    contentEl.createEl("h3", { text: this.opts.title });

    this.chipsEl = contentEl.createDiv({ cls: "ip-tm-current" });

    const row = contentEl.createDiv({ cls: "ip-tm-inputrow" });
    const input = row.createEl("input", { type: "text" });
    input.placeholder = "Type tags (space or comma separated)…";
    const addBtn = row.createEl("button", { text: "Add" });
    const hw = row.createEl("button", { text: "✍ Handwrite" });
    const addFrom = (raw: string) => {
      for (const t of parseTagList(raw)) if (!this.tags.includes(t)) this.tags.push(t);
      this.renderChips();
    };
    addBtn.onclick = () => {
      addFrom(input.value);
      input.value = "";
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (input.value.trim()) addBtn.click();
        else this.finish(true);
      }
    };
    hw.onclick = async () => {
      const raw = await captureHandwrittenText(this.app, this.plugin, {
        title: "Handwrite a tag",
        applyLabel: "Add tag",
      });
      if (raw) addFrom(raw);
    };

    contentEl.createDiv({ cls: "ip-tm-label", text: "Tap to add" });
    this.sugEl = contentEl.createDiv({ cls: "ip-tm-suggest" });

    let noteEl: HTMLTextAreaElement | null = null;
    if (this.opts.withNote) {
      contentEl.createDiv({ cls: "ip-tm-label", text: "Note (optional; shown next to it in the index note)" });
      noteEl = contentEl.createEl("textarea", { cls: "ip-tm-note" });
      noteEl.value = this.opts.note || "";
      noteEl.rows = 2;
    }
    this.noteEl = noteEl;

    const foot = contentEl.createDiv({ cls: "ip-tm-foot" });
    foot.createEl("button", { text: "Save", cls: "mod-cta" }).onclick = () => {
      if (input.value.trim()) addFrom(input.value);
      this.finish(true);
    };
    if (this.opts.removable && this.opts.tags.length)
      foot.createEl("button", { text: "Remove tags" }).onclick = () => {
        this.tags = [];
        this.finish(true);
      };
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.finish(false);

    this.renderChips();
    window.setTimeout(() => input.focus(), 50);
  }

  private noteEl: HTMLTextAreaElement | null = null;

  private renderChips() {
    this.chipsEl.empty();
    if (!this.tags.length) this.chipsEl.createSpan({ cls: "ip-tm-empty", text: "No tags yet" });
    for (const t of this.tags) {
      const c = this.chipsEl.createEl("button", { cls: "ip-chip ip-tagchip ip-tm-chip", text: `#${t}  ✕` });
      c.onclick = () => {
        this.tags = this.tags.filter((x) => x !== t);
        this.renderChips();
      };
    }
    // suggestions: notebook tags first, then the vault's most used
    this.sugEl.empty();
    const seen = new Set(this.tags);
    const list: string[] = [];
    for (const t of [...this.opts.suggestions, ...vaultTags(this.app)])
      if (!seen.has(t) && !list.includes(t)) list.push(t);
    if (!list.length) this.sugEl.createSpan({ cls: "ip-tm-empty", text: "Tags you use will appear here." });
    for (const t of list.slice(0, 30)) {
      const c = this.sugEl.createEl("button", { cls: "ip-chip ip-tm-sug", text: "#" + t });
      c.onclick = () => {
        this.tags.push(t);
        this.renderChips();
      };
    }
  }

  private finish(ok: boolean) {
    if (this.done) return;
    this.done = true;
    if (ok && !this.tags.length && !this.opts.tags.length) {
      new Notice("No tags added.");
      this.resolve(null);
    } else this.resolve(ok ? { tags: this.tags, note: this.noteEl?.value.trim() || undefined } : null);
    this.close();
  }

  onClose() {
    if (!this.done) {
      this.done = true;
      this.resolve(null);
    }
    this.contentEl.empty();
  }
}
