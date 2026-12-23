// Add / edit a notebook property (v0.44), like Obsidian's Properties panel:
// the name suggests the vault's property names (with their type), the value
// suggests values that property already has in other notes. Tap a
// suggestion, type, or handwrite (✍). Several values for a list property are
// separated with commas; "[[" in a value suggests notes.

import { internals } from "./internals";
import { plain } from "./util";
import { App, Modal, Platform, prepareFuzzySearch } from "obsidian";
import { captureHandwrittenText } from "./capture";
import { obsidianPropType, PropType } from "./props";
import { vaultTags } from "./tag-modal";
import type InkPagesPlugin from "./main";

export interface PropEditOpts {
  key?: string; // editing this property (its name is fixed)
  value?: string; // the value as text ("a, b" for a list)
  current: Record<string, string>; // this notebook's properties (as text)
  sourcePath: string; // for note links in values
}
export interface PropEditResult {
  key: string;
  value: string;
}

export function editProperty(app: App, plugin: InkPagesPlugin, opts: PropEditOpts): Promise<PropEditResult | null> {
  return new Promise((resolve) => new PropModal(app, plugin, opts, resolve).open());
}

const TYPE_NAMES: Record<string, string> = {
  text: "Text",
  multitext: "List",
  number: "Number",
  checkbox: "Checkbox",
  date: "Date",
  datetime: "Date & time",
  tags: "Tags",
  aliases: "Aliases",
};
const LIST_TYPES = new Set(["multitext", "tags", "aliases"]);
// Obsidian keeps these for itself; not offered as names
const HIDDEN_KEYS = new Set(["position"]);

export interface VaultProps {
  // lower-cased name -> { name as written, how many notes use it }
  names: Map<string, { name: string; count: number }>;
  // lower-cased name -> value -> how many notes
  values: Map<string, Map<string, number>>;
}

// Every property name and value in the vault's notes (one pass over
// Obsidian's metadata cache; no file is read).
export function scanVaultProps(app: App): VaultProps {
  const names = new Map<string, { name: string; count: number }>();
  const values = new Map<string, Map<string, number>>();
  const add = (k: string, v: unknown) => {
    const s = plain(v).trim(); // (nothing for lists and objects)
    if (!s) return;
    let m = values.get(k);
    if (!m) values.set(k, (m = new Map<string, number>()));
    m.set(s, (m.get(s) || 0) + 1);
  };
  for (const f of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (!fm) continue;
    for (const key of Object.keys(fm)) {
      if (HIDDEN_KEYS.has(key)) continue;
      const k = key.toLowerCase();
      const n = names.get(k);
      if (n) n.count++;
      else names.set(k, { name: key, count: 1 });
      const v: unknown = fm[key];
      if (Array.isArray(v)) v.forEach((x) => add(k, x));
      else add(k, v);
    }
  }
  // properties Obsidian knows a type for, even if no note uses them now
  try {
    const all = internals(app).metadataTypeManager?.getAllProperties?.() || {};
    for (const k of Object.keys(all)) {
      const name = all[k]?.name || k;
      if (!names.has(k.toLowerCase()) && !HIDDEN_KEYS.has(k)) names.set(k.toLowerCase(), { name, count: 0 });
    }
  } catch {
    /* older Obsidian */
  }
  // tags: also the ones written in note bodies
  const tm = values.get("tags") || new Map<string, number>();
  for (const t of vaultTags(app, 200)) if (!tm.has(t)) tm.set(t, 0);
  if (tm.size) values.set("tags", tm);
  return { names, values };
}

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Rank `items` for the query: starts-with first, then contains, then fuzzy;
// equal ranks by count (most used first).
function rank<T>(items: T[], text: (t: T) => string, count: (t: T) => number, q: string, max: number): T[] {
  const lq = q.trim().toLowerCase();
  if (!lq) return items.slice().sort((a, b) => count(b) - count(a) || text(a).localeCompare(text(b))).slice(0, max);
  const fuzzy = prepareFuzzySearch(lq);
  const scored: { t: T; r: number; s: number }[] = [];
  for (const t of items) {
    const s = text(t).toLowerCase();
    if (s.startsWith(lq)) scored.push({ t, r: 0, s: count(t) });
    else if (s.includes(lq)) scored.push({ t, r: 1, s: count(t) });
    else {
      const f = fuzzy(s);
      if (f) scored.push({ t, r: 2, s: f.score });
    }
  }
  scored.sort((a, b) => a.r - b.r || b.s - a.s || text(a.t).localeCompare(text(b.t)));
  return scored.slice(0, max).map((x) => x.t);
}

export class PropModal extends Modal {
  private settled = false;
  private vp!: VaultProps;
  private keyInput!: HTMLInputElement;
  private valInput!: HTMLInputElement;
  private keySug!: HTMLElement;
  private valSug!: HTMLElement;
  private typeEl!: HTMLElement;
  private hintEl!: HTMLElement;

  constructor(
    app: App,
    private plugin: InkPagesPlugin,
    private opts: PropEditOpts,
    private resolve: (r: PropEditResult | null) => void
  ) {
    super(app);
  }

  // The name as it will be written: an existing property's spelling, else
  // spaces become "_" (as before v0.44).
  private finalKey(): string {
    const raw = (this.opts.key ?? this.keyInput.value).trim();
    if (!raw) return "";
    const known = this.vp.names.get(raw.toLowerCase());
    if (known) return known.name;
    const mine = Object.keys(this.opts.current).find((k) => k.toLowerCase() === raw.toLowerCase());
    if (mine) return mine;
    return raw.replace(/\s+/g, "_");
  }
  private type(): PropType | null {
    const k = this.finalKey();
    return k ? obsidianPropType(this.app, k) : null;
  }

  onOpen() {
    this.vp = scanVaultProps(this.app);
    const { contentEl } = this;
    contentEl.addClass("ip-propmodal");
    const editing = this.opts.key != null;
    contentEl.createEl("h3", { text: editing ? `Edit “${this.opts.key}”` : "Add property" });

    // name
    contentEl.createDiv({ cls: "ip-pm-label", text: "Name" });
    const krow = contentEl.createDiv({ cls: "ip-pm-row" });
    this.keyInput = krow.createEl("input", { type: "text", cls: "ip-pm-key" });
    this.keyInput.placeholder = "e.g. course, status, due";
    this.keyInput.setAttr("autocapitalize", "off");
    this.keyInput.setAttr("spellcheck", "false");
    const khw = krow.createEl("button", { text: "✍", cls: "ip-pm-hw" });
    khw.setAttr("aria-label", "Handwrite the name");
    this.typeEl = contentEl.createDiv({ cls: "ip-pm-type" });
    this.keySug = contentEl.createDiv({ cls: "ip-pm-sug ip-pm-keysug" });
    if (editing) {
      this.keyInput.value = this.opts.key!;
      this.keyInput.disabled = true;
      khw.remove();
      this.keySug.hide();
    }

    // value
    contentEl.createDiv({ cls: "ip-pm-label", text: "Value" });
    const vrow = contentEl.createDiv({ cls: "ip-pm-row" });
    this.valInput = vrow.createEl("input", { type: "text", cls: "ip-pm-val" });
    this.valInput.value = this.opts.value ?? "";
    this.valInput.setAttr("spellcheck", "false");
    const vhw = vrow.createEl("button", { text: "✍", cls: "ip-pm-hw" });
    vhw.setAttr("aria-label", "Handwrite the value");
    this.hintEl = contentEl.createDiv({ cls: "ip-pm-hint" });
    this.valSug = contentEl.createDiv({ cls: "ip-pm-sug ip-pm-valsug" });

    const foot = contentEl.createDiv({ cls: "ip-pm-foot" });
    foot.createEl("button", { text: "Cancel" }).onclick = () => this.finish(null);
    const setBtn = foot.createEl("button", { text: "Set", cls: "mod-cta ip-pm-set" });
    setBtn.onclick = () => this.submit();

    this.keyInput.oninput = () => {
      this.renderKeySug();
      this.renderType();
      this.renderValSug();
    };
    this.keyInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.pickKey(this.keyInput.value);
      }
    };
    this.valInput.oninput = () => this.renderValSug();
    this.valInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.submit();
      }
    };
    khw.onclick = async () => {
      const raw = await captureHandwrittenText(this.app, this.plugin, {
        title: "Property name",
        initial: this.keyInput.value,
        applyLabel: "Use",
      });
      if (raw != null) {
        this.keyInput.value = raw.trim();
        this.keyInput.dispatchEvent(new Event("input"));
      }
    };
    vhw.onclick = async () => {
      const raw = await captureHandwrittenText(this.app, this.plugin, {
        title: `Value for “${this.finalKey() || "property"}”`,
        initial: this.valInput.value,
        applyLabel: "Use",
      });
      if (raw != null) {
        this.valInput.value = raw.trim();
        this.renderValSug();
      }
    };

    this.renderKeySug();
    this.renderType();
    this.renderValSug();
    // e-ink: don't pop the keyboard up on open (tap a suggestion or a field)
    if (!Platform.isMobile) window.setTimeout(() => (editing ? this.valInput : this.keyInput).focus(), 50);
  }

  private pickKey(name: string) {
    if (!name.trim()) return;
    this.keyInput.value = name;
    const k = this.finalKey();
    // already on this notebook: start from its value
    const mine = Object.keys(this.opts.current).find((x) => x.toLowerCase() === k.toLowerCase());
    if (mine && !this.valInput.value) this.valInput.value = this.opts.current[mine];
    this.renderKeySug();
    this.renderType();
    this.renderValSug();
    if (!Platform.isMobile) this.valInput.focus();
  }

  private renderType() {
    const k = this.finalKey();
    const t = this.type();
    this.typeEl.empty();
    if (!k) return;
    const known = this.vp.names.has(k.toLowerCase());
    this.typeEl.setText(
      t ? `Type: ${TYPE_NAMES[t] || t}` : known ? "Type: not set (Obsidian guesses from the value)" : "New property"
    );
    const list = t != null && LIST_TYPES.has(t);
    this.hintEl.setText(list ? "Several? Separate them with commas." : t === "date" || t === "datetime" ? "e.g. 2026-12-24, today, tomorrow" : "");
  }

  private renderKeySug() {
    if (this.opts.key != null) return;
    this.keySug.empty();
    const q = this.keyInput.value;
    const exact = this.vp.names.get(q.trim().toLowerCase());
    let items = [...this.vp.names.values()];
    if (exact && q.trim()) items = items.filter((x) => x !== exact);
    const ranked = rank(items, (x) => x.name, (x) => x.count, q, 14);
    for (const it of ranked) {
      const b = this.keySug.createEl("button", { cls: "ip-chip ip-pm-chip" });
      b.createSpan({ text: it.name });
      const t = obsidianPropType(this.app, it.name);
      const on = Object.keys(this.opts.current).some((k) => k.toLowerCase() === it.name.toLowerCase());
      const note = [t ? TYPE_NAMES[t] || t : "", on ? "on this notebook" : ""].filter(Boolean).join(" · ");
      if (note) b.createSpan({ cls: "ip-pm-chipnote", text: note });
      b.onclick = () => this.pickKey(it.name);
    }
    if (!ranked.length && !exact)
      this.keySug.createDiv({ cls: "ip-pm-empty", text: q.trim() ? "A new property — Set adds it." : "No properties in the vault yet." });
  }

  // The part of the value being typed: for a list, after the last comma.
  private segment(): { before: string; cur: string } {
    const v = this.valInput.value;
    const t = this.type();
    if (t == null || !LIST_TYPES.has(t)) return { before: "", cur: v };
    const i = v.lastIndexOf(",");
    return i < 0 ? { before: "", cur: v } : { before: v.slice(0, i + 1) + " ", cur: v.slice(i + 1).trimStart() };
  }

  private renderValSug() {
    this.valSug.empty();
    const k = this.finalKey();
    if (!k) return;
    const t = this.type();
    const { before, cur } = this.segment();
    const q = cur.trim();
    const isList = t != null && LIST_TYPES.has(t);
    const chosen = new Set(
      isList
        ? before
            .split(",")
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean)
        : []
    );
    const put = (text: string, label = text, note = "") => {
      const b = this.valSug.createEl("button", { cls: "ip-chip ip-pm-chip" });
      b.createSpan({ text: label });
      if (note) b.createSpan({ cls: "ip-pm-chipnote", text: note });
      b.onclick = () => {
        this.valInput.value = before + text + (isList ? ", " : "");
        this.renderValSug();
        if (!Platform.isMobile) this.valInput.focus();
      };
    };

    // "[[" : notes
    const lm = /\[\[([^\]]*)$/.exec(cur);
    if (lm) {
      const files = this.app.vault.getMarkdownFiles();
      const ranked = rank(files, (f) => f.basename, (f) => f.stat?.mtime || 0, lm[1], 12);
      const head = cur.slice(0, lm.index);
      for (const f of ranked) {
        const lt = this.app.metadataCache.fileToLinktext(f, this.opts.sourcePath, true);
        put(head + `[[${lt}]]`, f.basename, f.parent && f.parent.path !== "/" ? f.parent.path : "");
      }
      if (lm[1].trim() && !files.some((f) => f.basename.toLowerCase() === lm[1].trim().toLowerCase()))
        put(head + `[[${lm[1].trim()}]]`, lm[1].trim(), "link (note not created yet)");
      return;
    }

    if (t === "checkbox") {
      put("true", "✓ true");
      put("false", "✗ false");
      return;
    }
    if (t === "date" || t === "datetime") {
      const now = new Date();
      const tm = t === "datetime" ? `T${pad(now.getHours())}:${pad(now.getMinutes())}` : "";
      put(isoDay(now) + tm, "Today", isoDay(now));
      put(isoDay(new Date(Date.now() + 86400000)) + tm, "Tomorrow", isoDay(new Date(Date.now() + 86400000)));
    }
    const vals = this.vp.values.get(k.toLowerCase());
    if (vals) {
      const items = [...vals.entries()].filter(([v]) => !chosen.has(v.toLowerCase()) && v.toLowerCase() !== q.toLowerCase());
      for (const [v, n] of rank(items, (x) => x[0], (x) => x[1], q, 16)) put(v, v, n > 1 ? `${n} notes` : "");
    }
    if (!this.valSug.childElementCount && !q && !vals?.size)
      this.valSug.createDiv({ cls: "ip-pm-empty", text: "No values for this property in other notes yet." });
  }

  private submit() {
    const key = this.finalKey();
    if (!key) {
      this.keyInput.focus();
      this.typeEl.setText("Give the property a name first.");
      return;
    }
    // a trailing ", " left by tapping list suggestions
    const value = this.valInput.value.replace(/[,\s]+$/, "").trim();
    this.finish({ key, value });
  }

  private finish(r: PropEditResult | null) {
    if (this.settled) return;
    this.settled = true;
    this.resolve(r);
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

