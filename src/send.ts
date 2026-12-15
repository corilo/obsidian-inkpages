// Send handwriting to a Markdown note (v0.39): lasso → ⋯ → Send to a note…
// The note gets the picture (a live embed), the recognised text, or both,
// with a link back to the exact selection in the notebook.
import { App, Modal, Notice, TFile, normalizePath } from "obsidian";

export type SendWhat = "picture" | "text" | "both";
export type SendWhere = { daily: true } | { pick: true };

// Settings of Obsidian's Daily notes plugin (folder, date format, template).
function dailyOptions(app: App): { folder: string; format: string; template: string } {
  const o = (app as any).internalPlugins?.getPluginById?.("daily-notes")?.instance?.options || {};
  return { folder: (o.folder || "").trim(), format: (o.format || "").trim() || "YYYY-MM-DD", template: (o.template || "").trim() };
}

export function dailyNotePath(app: App, now = new Date()): string {
  const { folder, format } = dailyOptions(app);
  const moment = (window as any).moment;
  let name: string;
  if (typeof moment === "function") name = moment(now).format(format);
  else {
    const p = (n: number) => String(n).padStart(2, "0");
    name = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  }
  return normalizePath(`${folder ? folder + "/" : ""}${name}.md`);
}

async function ensureFolder(app: App, path: string) {
  const parts = path.split("/").slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const sub = parts.slice(0, i).join("/");
    if (sub && !(await app.vault.adapter.exists(sub))) {
      try {
        await app.vault.createFolder(sub);
      } catch (_) {
        /* ignore */
      }
    }
  }
}

// The note at `path`, created (from the daily-note template if asked) when missing.
export async function ensureNote(app: App, path: string, fromDailyTemplate = false): Promise<TFile> {
  const f = app.vault.getAbstractFileByPath(path);
  if (f instanceof TFile) return f;
  let body = "";
  if (fromDailyTemplate) {
    const t = dailyOptions(app).template;
    if (t) {
      const tf = app.metadataCache.getFirstLinkpathDest(t.replace(/\.md$/, ""), "");
      if (tf instanceof TFile) {
        const moment = (window as any).moment;
        body = (await app.vault.cachedRead(tf))
          .replace(/{{\s*date\s*}}/g, typeof moment === "function" ? moment().format(dailyOptions(app).format) : "")
          .replace(/{{\s*title\s*}}/g, path.split("/").pop().replace(/\.md$/, ""));
      }
    }
  }
  await ensureFolder(app, path);
  return await app.vault.create(path, body);
}

// Add `block` at the end of the note, with one blank line before it.
export async function appendToNote(app: App, f: TFile, block: string) {
  const add = (cur: string) => {
    const base = cur.replace(/\s+$/, "");
    return (base ? base + "\n\n" : "") + block.replace(/\s+$/, "") + "\n";
  };
  const vp = app.vault as any;
  if (typeof vp.process === "function") await vp.process(f, add);
  else await app.vault.modify(f, add(await app.vault.read(f)));
}

// What goes into the note.
export function sendBlock(opts: { what: SendWhat; text?: string; embed: string; backLink: string; label: string }): string {
  const lines: string[] = [];
  if (opts.what !== "picture" && opts.text) lines.push(opts.text.trim());
  if (opts.what !== "text") lines.push(opts.embed);
  lines.push(`— from [[${opts.backLink}|${opts.label}]]`);
  return lines.join("\n\n");
}

// The dialog: what to send, and where.
export class SendModal extends Modal {
  private what: SendWhat = "both";
  private done = false;
  constructor(
    app: App,
    private canRead: boolean,
    private resolve: (r: { what: SendWhat; where: SendWhere } | null) => void
  ) {
    super(app);
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-send");
    this.titleEl.setText("Send to a note");
    contentEl.createEl("p", { text: "What should the note get?", cls: "ip-send-q" });
    const opts: [SendWhat, string, string][] = [
      ["both", "Picture and text", "the handwriting as a picture, with the recognised text above it"],
      ["picture", "Picture", "the handwriting itself, kept up to date as you change it"],
      ["text", "Text", "the handwriting read as text (online recognition)"],
    ];
    const row = contentEl.createDiv({ cls: "ip-send-what" });
    const btns: HTMLButtonElement[] = [];
    for (const [w, label, desc] of opts) {
      const b = row.createEl("button", { cls: "ip-send-opt", attr: { "data-what": w } });
      b.createDiv({ cls: "ip-send-opt-t", text: label });
      b.createDiv({ cls: "ip-send-opt-d", text: desc });
      if (w !== "picture" && !this.canRead) {
        b.disabled = true;
        b.title = "Only pen strokes can be read as text";
      }
      b.onclick = () => {
        this.what = w;
        btns.forEach((x) => x.toggleClass("is-on", x === b));
      };
      btns.push(b);
    }
    if (!this.canRead) this.what = "picture";
    btns.forEach((x) => x.toggleClass("is-on", x.getAttribute("data-what") === this.what));
    contentEl.createEl("p", { text: "Where to?", cls: "ip-send-q" });
    const where = contentEl.createDiv({ cls: "ip-send-where" });
    const daily = where.createEl("button", { cls: "mod-cta", text: "Today's daily note" });
    daily.onclick = () => this.finish({ daily: true });
    const pick = where.createEl("button", { text: "Choose a note…" });
    pick.onclick = () => this.finish({ pick: true });
  }
  private finish(where: SendWhere) {
    this.done = true;
    this.close();
    this.resolve({ what: this.what, where });
  }
  onClose() {
    this.contentEl.empty();
    if (!this.done) this.resolve(null);
  }
}

export function askSend(app: App, canRead: boolean): Promise<{ what: SendWhat; where: SendWhere } | null> {
  return new Promise((res) => new SendModal(app, canRead, res).open());
}

export function sentNotice(f: TFile) {
  new Notice(`Sent to ${f.basename}.`);
}
