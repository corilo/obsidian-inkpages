// Offline dictionaries (v0.43): look words up with no connection.
//
// Two ways to get one, both kept in the plugin's folder (dict/<id>/):
//  - English: WordNet 3.1, downloaded once on request from the InkPages
//    repository (dictionaries/en-wordnet-3.1.ipd.gz, 6.4 MB);
//  - any language: a StarDict dictionary (.ifo + .idx + .dict/.dict.dz, the
//    format BOOX and many reading apps use) copied into the vault, converted
//    once.
// A dictionary is stored as 256 small text files ("shards"), one line per
// word ("key\tentry JSON"), chosen by a hash of the word: a look-up reads one
// small file, nothing is held in memory.

import { Obj, isObj, objs, parseJson, plain } from "./util";
import type { DataAdapter } from "obsidian";
import type { DictResult, DictSense } from "./dict";
import { baseForms, cleanWord } from "./dict";
import { withTimeout } from "./util";

export const WORDNET_URL = "https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/dictionaries/en-wordnet-3.1.ipd.gz";
export const WORDNET_ID = "en-wordnet-3.1";

export interface OfflineDictInfo {
  id: string;
  name: string;
  lang?: string;
  source: string;
  count: number;
  kind: "wordnet" | "stardict";
  added: number; // ms
  dir?: string; // its folder (v0.43.1)
  parts?: number; // files per shard (v0.43.1)
}

// one word's entry, as stored
interface Entry {
  w: string; // the word as written in the dictionary
  s?: { p: string; d: string[][] }[]; // senses: part of speech, [definition, example?]
  r?: string[]; // base forms (ran -> run)
  x?: string; // free text (StarDict)
  ph?: string; // pronunciation
}

const SHARDS = 256;
export const dictKey = (w: string) => w.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
export function shardOf(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % SHARDS).toString(16).padStart(2, "0");
}

// gzip (and dictzip, which is gzip) -> bytes, in chunks
export async function* gunzipChunks(data: ArrayBuffer | Uint8Array): AsyncGenerator<Uint8Array> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    if (value && value.length) yield value;
  }
}
export async function gunzip(data: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const c of gunzipChunks(data)) {
    parts.push(c);
    n += c.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

// HTML / XDXF / Pango markup -> plain text with line breaks
export function markupToText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|tr|h\d|blockquote|def|ex|k|dtrn)\s*>/gi, "\n")
    .replace(/<\s*(ol|ul)[^>]*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Collects entries into shards, then writes each shard file once. Only the
// file operations InkPages has always used on tablets (exists, mkdir,
// write, read, remove): appending, renaming folders and deleting whole
// folders behave differently in Obsidian's Android app (0.43.0 stalled
// there). Each write has a time limit, so a stall becomes a message.
const SHARD_NAMES = Array.from({ length: SHARDS }, (_, i) => i.toString(16).padStart(2, "0"));
const PART_CHARS = 32_000_000; // WordNet (24 M) fits in one part
const WRITE_MS = 30_000;
const yieldUI = () => new Promise<void>((r) => window.setTimeout(r, 0)); // let the screen update
const partFile = (dir: string, shard: string, part: number) => `${dir}/${shard}${part ? "-" + part : ""}.txt`;
export type Say = (msg: string) => void;

class ShardWriter {
  private buf = new Map<string, string[]>();
  private total = 0;
  parts = 0; // parts written
  count = 0;
  constructor(private adapter: DataAdapter, readonly dir: string, private say: Say) {}
  add(key: string, entryJson: string) {
    const s = shardOf(key);
    const line = `${key}\t${entryJson}\n`;
    const b = this.buf.get(s);
    if (b) b.push(line);
    else this.buf.set(s, [line]);
    this.total += line.length;
    this.count++;
  }
  get full() {
    return this.total > PART_CHARS;
  }
  async flush() {
    if (!this.buf.size) return;
    const part = this.parts++;
    const names = [...this.buf.keys()].sort();
    for (let i = 0; i < names.length; i++) {
      const text = this.buf.get(names[i]).join("");
      this.buf.delete(names[i]);
      await withTimeout(this.adapter.write(partFile(this.dir, names[i], part), text), WRITE_MS, `saving file ${i + 1} of ${names.length} took over 30 s`);
      if (i % 8 === 7 || i === names.length - 1) {
        this.say(`Saving… ${i + 1} / ${names.length} files`);
        await yieldUI();
      }
    }
    this.total = 0;
  }
}

export class OfflineDicts {
  private shardCache = new Map<string, string>(); // a few shards read lately
  private listCache: OfflineDictInfo[] | null = null;
  constructor(private adapter: DataAdapter, private root: string) {}

  private get indexPath() {
    return `${this.root}/index.json`;
  }

  async list(): Promise<OfflineDictInfo[]> {
    if (this.listCache) return this.listCache;
    try {
      if (await this.adapter.exists(this.indexPath)) {
        const j = objs(parseJson(await this.adapter.read(this.indexPath)));
        return (this.listCache = j.filter((d) => typeof d.id === "string") as unknown as OfflineDictInfo[]);
      }
    } catch {
      /* ignore */
    }
    return (this.listCache = []);
  }
  private async ensureRoot() {
    if (!(await this.adapter.exists(this.root))) await this.adapter.mkdir(this.root);
  }
  private async saveList(l: OfflineDictInfo[]) {
    await this.ensureRoot();
    await this.adapter.write(this.indexPath, JSON.stringify(l, null, 1));
    this.listCache = l;
  }
  private dirOf(id: string) {
    return `${this.root}/${id.replace(/[^\w.-]+/g, "_")}`;
  }
  private dirFor(d: OfflineDictInfo) {
    return d.dir || this.dirOf(d.id); // 0.43.0 kept no dir
  }
  // a dictionary's files, one by one; then its (empty) folder if possible
  private async removeFiles(dir: string, parts: number, say?: Say) {
    if (!(await this.adapter.exists(dir))) return;
    for (let part = 0; part < Math.max(1, parts); part++)
      for (let i = 0; i < SHARD_NAMES.length; i++) {
        const f = partFile(dir, SHARD_NAMES[i], part);
        try {
          if (await this.adapter.exists(f)) await withTimeout(this.adapter.remove(f), WRITE_MS, "removing a file took over 30 s");
        } catch {
          /* ignore */
        }
        if (i % 32 === 31) {
          say?.(`Removing old files… ${i + 1} / ${SHARD_NAMES.length}`);
          await yieldUI();
        }
      }
    try {
      await withTimeout(this.adapter.rmdir(dir, false), 10_000, "removing a folder took over 10 s"); // an empty folder left is harmless
    } catch {
      /* ignore */
    }
  }
  async remove(id: string) {
    const d = (await this.list()).find((x) => x.id === id);
    await this.saveList((await this.list()).filter((x) => x.id !== id)); // out of use at once
    this.shardCache.clear();
    if (d) await this.removeFiles(this.dirFor(d), d.parts || 1);
  }
  private async register(info: OfflineDictInfo, say?: Say) {
    const old = (await this.list()).find((x) => x.id === info.id);
    const l = (await this.list()).filter((x) => x.id !== info.id);
    // WordNet first; StarDict ones in the order they were added
    l.push(info);
    l.sort((a, b) => (a.kind === b.kind ? a.added - b.added : a.kind === "wordnet" ? -1 : 1));
    await this.saveList(l);
    this.shardCache.clear();
    // the copy it replaces, now unused
    if (old && this.dirFor(old) !== info.dir) await this.removeFiles(this.dirFor(old), old.parts || 1, say);
  }
  // a new copy goes into its own folder; the old one stays in use until
  // the new one is complete
  private async startInstall(id: string, say: Say): Promise<ShardWriter> {
    await this.ensureRoot();
    await this.removeFiles(this.dirOf(id) + ".new", 1, say); // left by 0.43.0
    const dir = `${this.dirOf(id)}-${Date.now().toString(36)}`;
    await this.adapter.mkdir(dir);
    return new ShardWriter(this.adapter, dir, say);
  }

  // An InkPages dictionary file (.ipd.gz): a header line, then key\tentry lines.
  async installIpd(data: ArrayBuffer, say: Say = () => {}): Promise<OfflineDictInfo> {
    const ref: { w?: ShardWriter } = {};
    return this.cleanOnError(ref, () => this.ipd(data, say, ref));
  }
  async installStarDict(ifoPath: string, say: Say = () => {}): Promise<OfflineDictInfo> {
    const ref: { w?: ShardWriter } = {};
    return this.cleanOnError(ref, () => this.starDict(ifoPath, say, ref));
  }
  // a failed install leaves nothing behind (and the old copy as it was)
  private async cleanOnError<T>(ref: { w?: ShardWriter }, f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (ref.w)
        try {
          await this.removeFiles(ref.w.dir, ref.w.parts + 1);
        } catch {
          /* ignore */
        }
      throw e;
    }
  }
  private async ipd(data: ArrayBuffer, say: Say, ref: { w?: ShardWriter }): Promise<OfflineDictInfo> {
    const bytes = new Uint8Array(data);
    if (!isGzip(bytes)) throw new Error("the download is not a dictionary file");
    const dec = new TextDecoder("utf-8");
    let header: Obj | null = null;
    let w: ShardWriter | null = null;
    let rest = "";
    const take = async (line: string) => {
      if (!line) return;
      if (!header) {
        const h = parseJson(line);
        if (!isObj(h) || h.format !== "inkpages-dict" || typeof h.id !== "string") throw new Error("not an InkPages dictionary");
        header = h;
        w = ref.w = await this.startInstall(h.id, say);
        return;
      }
      const t = line.indexOf("\t");
      if (t <= 0) return;
      w.add(line.slice(0, t), line.slice(t + 1));
      if (w.count % 5000 === 0) {
        say(`Unpacking… ${w.count.toLocaleString()} words`);
        await yieldUI();
      }
      if (w.full) await w.flush();
    };
    try {
      for await (const chunk of gunzipChunks(bytes)) {
        rest += dec.decode(chunk, { stream: true });
        const lines = rest.split("\n");
        rest = lines.pop() || "";
        for (const l of lines) await take(l);
      }
    } catch (e) {
      // the unpacking itself failed: a cut-off or damaged download
      if (e instanceof TypeError) throw new Error("the download was cut off or is damaged", { cause: e });
      throw e;
    }
    rest += dec.decode();
    await take(rest);
    if (!header || !w) throw new Error("the dictionary file is empty");
    const writer = w;
    const head: Obj = header;
    const id = plain(head.id),
      name = plain(head.name) || id,
      count = Number(head.count) || 0;
    if (count && writer.count !== count) throw new Error(`the download is incomplete (${writer.count} of ${count} words)`);
    await writer.flush();
    const info: OfflineDictInfo = {
      dir: writer.dir,
      parts: writer.parts,
      id,
      name,
      lang: plain(head.lang),
      source: plain(head.source) || name,
      count: writer.count,
      kind: id === WORDNET_ID ? "wordnet" : "stardict",
      added: Date.now(),
    };
    await this.register(info, say);
    return info;
  }

  // A StarDict dictionary from the vault: the .ifo file's path; the .idx
  // (or .idx.gz), .dict (or .dict.dz) and optional .syn sit next to it.
  private async starDict(ifoPath: string, say: Say, ref: { w?: ShardWriter }): Promise<OfflineDictInfo> {
    const progress = say;
    const a = this.adapter;
    const base = ifoPath.replace(/\.ifo$/i, "");
    const ifo = parseIfo(await a.read(ifoPath));
    if (!ifo.bookname) throw new Error("this .ifo file has no dictionary name (bookname)");
    const find = async (...exts: string[]) => {
      for (const e of exts) if (await a.exists(base + e)) return base + e;
      return null;
    };
    const idxPath = await find(".idx", ".idx.gz", ".IDX");
    const dictPath = await find(".dict", ".dict.dz", ".DICT", ".dict.DZ");
    if (!idxPath) throw new Error(`no ${base.split("/").pop()}.idx next to the .ifo file`);
    if (!dictPath) throw new Error(`no ${base.split("/").pop()}.dict or .dict.dz next to the .ifo file`);
    progress?.("Reading the word list…");
    let idx: Uint8Array = new Uint8Array(await a.readBinary(idxPath));
    if (isGzip(idx)) idx = await gunzip(idx);
    const off64 = ifo.idxoffsetbits === "64";
    const words = parseIdx(idx, off64);
    if (!words.length) throw new Error("the word list (.idx) is empty");
    const synPath = await find(".syn", ".SYN");
    const syn = synPath ? parseSyn(new Uint8Array(await a.readBinary(synPath))) : [];

    const id = "sd-" + slug(ifo.bookname);
    const w = (ref.w = await this.startInstall(id, say));
    // definitions, read in the order they are stored (one pass through the
    // file, without unpacking it whole)
    const order = words.map((_, i) => i).sort((x, y) => words[x].off - words[y].off);
    const texts: Map<string, Entry> = new Map();
    const dec = new TextDecoder("utf-8");
    let buf = new Uint8Array(0);
    let bufStart = 0; // file offset of buf[0]
    let k = 0;
    const dictBytes = new Uint8Array(await a.readBinary(dictPath));
    const chunks = isGzip(dictBytes)
      ? gunzipChunks(dictBytes)
      : (async function* () {
          yield dictBytes;
        })();
    const flushEntries = async () => {
      for (const [key, e] of texts) w.add(key, JSON.stringify(e));
      texts.clear();
      if (w.full) await w.flush();
      await yieldUI();
    };
    const consume = async (final: boolean) => {
      while (k < order.length) {
        const it = words[order[k]];
        const end = it.off + it.size;
        if (end > bufStart + buf.length) {
          if (final) throw new Error("the definitions file (.dict) is shorter than its word list says");
          return;
        }
        const raw = buf.subarray(it.off - bufStart, end - bufStart);
        const { text, ph } = parseDefinition(raw, ifo.sametypesequence, dec);
        const key = dictKey(it.word);
        if (key && text) {
          const prev = texts.get(key);
          if (prev) prev.x = (prev.x ? prev.x + "\n\n" : "") + text;
          else texts.set(key, { w: it.word, x: text, ...(ph ? { ph } : {}) });
        }
        k++;
        if (texts.size >= 2000) await flushEntries();
        if (k % 10000 === 0) progress?.(`Converting… ${k} / ${words.length} words`);
      }
    };
    for await (const c of chunks) {
      // keep only what the remaining entries still need
      const need = k < order.length ? words[order[k]].off : bufStart + buf.length;
      const drop = Math.max(0, Math.min(buf.length, need - bufStart));
      const merged = new Uint8Array(buf.length - drop + c.length);
      merged.set(buf.subarray(drop), 0);
      merged.set(c, buf.length - drop);
      bufStart += drop;
      buf = merged;
      await consume(false);
    }
    await consume(true);
    await flushEntries();
    // synonyms: other spellings pointing at a headword
    for (const s of syn) {
      const target = words[s.i];
      const key = dictKey(s.word);
      if (!target || !key || key === dictKey(target.word)) continue;
      w.add(key, JSON.stringify({ w: s.word, r: [dictKey(target.word)] }));
    }
    await w.flush();
    const info: OfflineDictInfo = {
      dir: w.dir,
      parts: w.parts,
      id,
      name: ifo.bookname,
      lang: ifo.lang,
      source: ifo.bookname + (ifo.author ? `, ${ifo.author}` : ""),
      count: words.length,
      kind: "stardict",
      added: Date.now(),
    };
    await this.register(info, say);
    return info;
  }

  private async shard(d: OfflineDictInfo, key: string): Promise<string> {
    const dir = this.dirFor(d);
    const p = partFile(dir, shardOf(key), 0);
    const hit = this.shardCache.get(p);
    if (hit !== undefined) return hit;
    let text = "";
    for (let part = 0; part < (d.parts || 1); part++) {
      const f = partFile(dir, shardOf(key), part);
      try {
        if (await this.adapter.exists(f)) text += await this.adapter.read(f);
      } catch {
        /* ignore */
      }
    }
    this.shardCache.set(p, text);
    if (this.shardCache.size > 12) this.shardCache.delete(this.shardCache.keys().next().value as string);
    return text;
  }
  private async entries(d: OfflineDictInfo, key: string): Promise<Entry[]> {
    const text = await this.shard(d, key);
    const out: Entry[] = [];
    const needle = key + "\t";
    let i = text.startsWith(needle) ? 0 : text.indexOf("\n" + needle);
    while (i >= 0) {
      const start = i === 0 && text.startsWith(needle) ? needle.length : i + 1 + needle.length;
      const end = text.indexOf("\n", start);
      try {
        out.push(JSON.parse(text.slice(start, end < 0 ? undefined : end)) as Entry);
      } catch {
        /* ignore */
      }
      i = text.indexOf("\n" + needle, start);
    }
    return out;
  }

  // The word as written, then its plain forms (graces -> grace, ran -> run),
  // in each dictionary in turn.
  async lookup(raw: string): Promise<DictResult | null> {
    const dicts = await this.list();
    if (!dicts.length) return null;
    const w = cleanWord(raw);
    if (!w) return null;
    const tries = [w, ...baseForms(w)].map(dictKey).filter((t, i, a) => t && a.indexOf(t) === i);
    // every dictionary that has it, in order (WordNet first)
    const hits: DictResult[] = [];
    for (const d of dicts) {
      for (const t of tries) {
        const found = await this.entries(d, t);
        if (!found.length) continue;
        const r = await this.toResult(d, found);
        if (r) {
          hits.push(r);
          break;
        }
      }
    }
    if (!hits.length) return null;
    if (hits.length === 1) return hits[0];
    const [first, ...more] = hits;
    const text = [first.text, ...more.map((h) => `— ${h.source.replace(/ \(offline\)$/, "")} —\n` + [h.senses.map((s) => `${s.pos}: ${s.defs.map((x) => x.d).join("; ")}`).join("\n"), h.text].filter(Boolean).join("\n"))]
      .filter(Boolean)
      .join("\n\n");
    return {
      ...first,
      phonetic: first.phonetic || more.find((h) => h.phonetic)?.phonetic,
      text,
      source: hits.map((h) => h.source.replace(/ \(offline\)$/, "")).join(", ") + " (offline)",
    };
  }

  private async toResult(d: OfflineDictInfo, found: Entry[]): Promise<DictResult | null> {
    const senses: DictSense[] = [];
    const texts: string[] = [];
    let phonetic: string | undefined;
    // only a form of other words (ran -> run): show those words themselves
    const ownMeaning = found.some((e) => e.s?.length || e.x);
    const bases = [...new Set(found.flatMap((e) => e.r || []))];
    let word = found[0].w;
    const addEntry = (e: Entry, label?: string) => {
      for (const s of e.s || [])
        senses.push({ pos: label ? `${s.p} · ${label}` : s.p, defs: s.d.map(([def, ex]) => ({ d: def, ex })) });
      if (e.x) texts.push(label ? `${label}:\n${e.x}` : e.x);
      phonetic ||= e.ph;
    };
    for (const e of found) addEntry(e);
    // an irregular or other form: the base word's meanings too
    for (const b of bases)
      for (const be of await this.entries(d, b)) {
        if (!ownMeaning && bases.length === 1) word = be.w;
        addEntry(be, ownMeaning || bases.length > 1 ? be.w : undefined);
      }
    if (!senses.length && !texts.length) return null;
    return {
      word,
      phonetic,
      senses,
      text: texts.join("\n\n") || undefined,
      source: `${d.source} (offline)`,
      url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
      offline: true,
    };
  }
}

// ---- StarDict files ----
export function parseIfo(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const eq = l.indexOf("=");
    if (eq > 0) out[l.slice(0, eq).trim()] = l.slice(eq + 1).trim();
  }
  return out;
}
interface IdxWord {
  word: string;
  off: number;
  size: number;
}
export function parseIdx(b: Uint8Array, off64: boolean): IdxWord[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder("utf-8");
  const out: IdxWord[] = [];
  let i = 0;
  const step = off64 ? 12 : 8;
  while (i < b.length) {
    const z = b.indexOf(0, i);
    if (z < 0 || z + 1 + step > b.length) break;
    const word = dec.decode(b.subarray(i, z));
    let off: number;
    if (off64) off = dv.getUint32(z + 1) * 2 ** 32 + dv.getUint32(z + 5);
    else off = dv.getUint32(z + 1);
    const size = dv.getUint32(z + 1 + (off64 ? 8 : 4));
    out.push({ word, off, size });
    i = z + 1 + step;
  }
  return out;
}
function parseSyn(b: Uint8Array): { word: string; i: number }[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder("utf-8");
  const out: { word: string; i: number }[] = [];
  let i = 0;
  while (i < b.length) {
    const z = b.indexOf(0, i);
    if (z < 0 || z + 5 > b.length) break;
    out.push({ word: dec.decode(b.subarray(i, z)), i: dv.getUint32(z + 1) });
    i = z + 5;
  }
  return out;
}
const TEXT_TYPES = "mlgtxykwhnr";
// One definition: its text fields (markup to plain text) and pronunciation.
export function parseDefinition(raw: Uint8Array, seq: string | undefined, dec: TextDecoder): { text: string; ph?: string } {
  const parts: string[] = [];
  let ph: string | undefined;
  const field = (type: string, data: Uint8Array) => {
    if (!TEXT_TYPES.includes(type)) return; // pictures, sounds…
    const s = dec.decode(data);
    if (type === "t") ph = s.trim();
    else if (type === "r") return; // resource file names
    else parts.push(type === "m" || type === "l" || type === "y" ? s.trim() : markupToText(s));
  };
  let i = 0;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const types = seq ? seq.split("") : null;
  let n = 0;
  while (i < raw.length) {
    let type: string;
    if (types) {
      if (n >= types.length) break;
      type = types[n++];
    } else type = String.fromCharCode(raw[i++]);
    const last = types ? n === types.length : false;
    if (type === type.toUpperCase() && type !== type.toLowerCase()) {
      // binary field: size first (the last field of a sametypesequence has none)
      if (last) {
        field(type, raw.subarray(i));
        break;
      }
      const size = dv.getUint32(i);
      field(type, raw.subarray(i + 4, i + 4 + size));
      i += 4 + size;
    } else {
      if (last) {
        field(type, raw.subarray(i));
        break;
      }
      let z = raw.indexOf(0, i);
      if (z < 0) z = raw.length;
      field(type, raw.subarray(i, z));
      i = z + 1;
    }
  }
  return { text: parts.filter(Boolean).join("\n"), ph };
}
const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w]+/g, "-")
    .toLowerCase()
    .slice(0, 40)
    .replace(/^-+|-+$/g, "") || "dictionary";
