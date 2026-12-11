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

import type { DataAdapter } from "obsidian";
import type { DictResult, DictSense } from "./dict";
import { baseForms, cleanWord } from "./dict";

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
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Collects entries into shards and writes them out in pieces.
class ShardWriter {
  private buf = new Map<string, string[]>();
  private size = new Map<string, number>();
  private total = 0;
  count = 0;
  constructor(private adapter: DataAdapter, private dir: string) {}
  async start() {
    if (await this.adapter.exists(this.dir)) await this.adapter.rmdir(this.dir, true);
    await this.adapter.mkdir(this.dir);
  }
  async add(key: string, entryJson: string) {
    const s = shardOf(key);
    const line = `${key}\t${entryJson}\n`;
    const b = this.buf.get(s);
    if (b) b.push(line);
    else this.buf.set(s, [line]);
    this.size.set(s, (this.size.get(s) || 0) + line.length);
    this.total += line.length;
    this.count++;
    if (this.total > 16_000_000) await this.flush(); // few, large writes: fast on tablets too
  }
  async flush() {
    for (const [s, lines] of this.buf) {
      if (!lines.length) continue;
      const p = `${this.dir}/${s}.txt`;
      const text = lines.join("");
      if (await this.adapter.exists(p)) await this.adapter.append(p, text);
      else await this.adapter.write(p, text);
    }
    this.buf.clear();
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
        const j = JSON.parse(await this.adapter.read(this.indexPath));
        if (Array.isArray(j)) return (this.listCache = j.filter((d) => d && typeof d.id === "string"));
      }
    } catch (_) {}
    return (this.listCache = []);
  }
  private async saveList(l: OfflineDictInfo[]) {
    if (!(await this.adapter.exists(this.root))) await this.adapter.mkdir(this.root);
    await this.adapter.write(this.indexPath, JSON.stringify(l, null, 1));
    this.listCache = l;
  }
  private dirOf(id: string) {
    return `${this.root}/${id.replace(/[^\w.-]+/g, "_")}`;
  }
  async remove(id: string) {
    const d = this.dirOf(id);
    if (await this.adapter.exists(d)) await this.adapter.rmdir(d, true);
    await this.saveList((await this.list()).filter((x) => x.id !== id));
    this.shardCache.clear();
  }
  private async register(info: OfflineDictInfo) {
    const l = (await this.list()).filter((x) => x.id !== info.id);
    // WordNet first; StarDict ones in the order they were added
    l.push(info);
    l.sort((a, b) => (a.kind === b.kind ? a.added - b.added : a.kind === "wordnet" ? -1 : 1));
    await this.saveList(l);
    this.shardCache.clear();
  }

  // An InkPages dictionary file (.ipd.gz): a header line, then key\tentry lines.
  async installIpd(data: ArrayBuffer, progress?: (n: number) => void): Promise<OfflineDictInfo> {
    return this.cleanOnError(() => this.ipd(data, progress));
  }
  async installStarDict(ifoPath: string, progress?: (msg: string) => void): Promise<OfflineDictInfo> {
    return this.cleanOnError(() => this.starDict(ifoPath, progress));
  }
  // a failed install leaves nothing behind (and the old copy as it was)
  private async cleanOnError<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      try {
        if (await this.adapter.exists(this.root))
          for (const d of (await this.adapter.list(this.root)).folders) if (d.endsWith(".new")) await this.adapter.rmdir(d, true);
      } catch (_) {}
      throw e;
    }
  }
  private async ipd(data: ArrayBuffer, progress?: (n: number) => void): Promise<OfflineDictInfo> {
    const bytes = new Uint8Array(data);
    if (!isGzip(bytes)) throw new Error("the download is not a dictionary file");
    const dec = new TextDecoder("utf-8");
    let header: any = null;
    let w: ShardWriter | null = null;
    let rest = "";
    const take = async (line: string) => {
      if (!line) return;
      if (!header) {
        header = JSON.parse(line);
        if (header?.format !== "inkpages-dict" || typeof header.id !== "string") throw new Error("not an InkPages dictionary");
        w = new ShardWriter(this.adapter, this.dirOf(header.id) + ".new");
        await w.start();
        return;
      }
      const t = line.indexOf("\t");
      if (t <= 0) return;
      await w!.add(line.slice(0, t), line.slice(t + 1));
      if (progress && w!.count % 5000 === 0) progress(w!.count);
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
      if (e instanceof TypeError) throw new Error("the download was cut off or is damaged");
      throw e;
    }
    rest += dec.decode();
    await take(rest);
    if (!header || !w) throw new Error("the dictionary file is empty");
    const writer = w as ShardWriter;
    if (header.count && writer.count !== header.count) throw new Error(`the download is incomplete (${writer.count} of ${header.count} words)`);
    await writer.flush();
    await this.swapIn(header.id);
    const info: OfflineDictInfo = {
      id: header.id,
      name: String(header.name || header.id),
      lang: header.lang,
      source: String(header.source || header.name || header.id),
      count: writer.count,
      kind: header.id === WORDNET_ID ? "wordnet" : "stardict",
      added: Date.now(),
    };
    await this.register(info);
    return info;
  }
  // the new copy replaces the old one only once it is complete
  private async swapIn(id: string) {
    const d = this.dirOf(id);
    if (await this.adapter.exists(d)) await this.adapter.rmdir(d, true);
    await this.adapter.rename(d + ".new", d);
  }

  // A StarDict dictionary from the vault: the .ifo file's path; the .idx
  // (or .idx.gz), .dict (or .dict.dz) and optional .syn sit next to it.
  private async starDict(ifoPath: string, progress?: (msg: string) => void): Promise<OfflineDictInfo> {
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
    const w = new ShardWriter(a, this.dirOf(id) + ".new");
    await w.start();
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
      for (const [key, e] of texts) await w.add(key, JSON.stringify(e));
      texts.clear();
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
      await w.add(key, JSON.stringify({ w: s.word, r: [dictKey(target.word)] }));
    }
    await w.flush();
    await this.swapIn(id);
    const info: OfflineDictInfo = {
      id,
      name: ifo.bookname,
      lang: ifo.lang,
      source: ifo.bookname + (ifo.author ? `, ${ifo.author}` : ""),
      count: words.length,
      kind: "stardict",
      added: Date.now(),
    };
    await this.register(info);
    return info;
  }

  private async shard(id: string, key: string): Promise<string> {
    const p = `${this.dirOf(id)}/${shardOf(key)}.txt`;
    const hit = this.shardCache.get(p);
    if (hit !== undefined) return hit;
    let text = "";
    try {
      if (await this.adapter.exists(p)) text = await this.adapter.read(p);
    } catch (_) {}
    this.shardCache.set(p, text);
    if (this.shardCache.size > 12) this.shardCache.delete(this.shardCache.keys().next().value as string);
    return text;
  }
  private async entries(id: string, key: string): Promise<Entry[]> {
    const text = await this.shard(id, key);
    const out: Entry[] = [];
    const needle = key + "\t";
    let i = text.startsWith(needle) ? 0 : text.indexOf("\n" + needle);
    while (i >= 0) {
      const start = i === 0 && text.startsWith(needle) ? needle.length : i + 1 + needle.length;
      const end = text.indexOf("\n", start);
      try {
        out.push(JSON.parse(text.slice(start, end < 0 ? undefined : end)));
      } catch (_) {}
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
        const found = await this.entries(d.id, t);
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
      for (const be of await this.entries(d.id, b)) {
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
