// Dictionary look-up for a selected word (online, only when you tap Define;
// offline dictionaries: offline-dict.ts).
// English: Free Dictionary API (dictionaryapi.dev); other languages and
// anything it doesn't know: Wiktionary's definitions (all languages, glossed
// in English). Only the word itself is sent.

import { requestUrl } from "obsidian";
import { Obj, isObj, objs, plain } from "./util";

export interface DictSense {
  pos: string; // part of speech
  lang?: string; // when not English
  defs: { d: string; ex?: string }[];
}
export interface DictResult {
  word: string; // the form that was found
  phonetic?: string;
  senses: DictSense[];
  source: string;
  url: string; // to read more
  text?: string; // free text (offline StarDict dictionaries)
  offline?: boolean;
}

// "Grace," -> "grace"; keeps inner apostrophes and hyphens.
export function cleanWord(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .replace(/[’`]/g, "'");
}

// Plain forms to try after the word itself: graces -> grace, carried ->
// carry, running -> run …
export function baseForms(w: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    if (s.length > 1 && s !== w && !out.includes(s)) out.push(s);
  };
  const l = w.toLowerCase();
  if (l !== w) add(l);
  if (/ies$/.test(l)) add(l.slice(0, -3) + "y");
  if (/(ses|xes|zes|ches|shes)$/.test(l)) add(l.slice(0, -2));
  if (/s$/.test(l) && !/ss$/.test(l)) add(l.slice(0, -1));
  if (/ied$/.test(l)) add(l.slice(0, -3) + "y");
  if (/ed$/.test(l)) {
    add(l.slice(0, -2));
    add(l.slice(0, -1));
    if (/(.)\1ed$/.test(l)) add(l.slice(0, -3));
  }
  if (/ing$/.test(l)) {
    add(l.slice(0, -3));
    add(l.slice(0, -3) + "e");
    if (/(.)\1ing$/.test(l)) add(l.slice(0, -4));
  }
  if (/'s$/.test(l)) add(l.slice(0, -2));
  return out;
}

const stripHtml = (h: string) =>
  h
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

type Get = (url: string) => Promise<{ status: number; json: unknown }>;
const httpGet: Get = async (url) => {
  const r = await requestUrl({ url, method: "GET", throw: false });
  let json: unknown = null;
  try {
    json = r.json;
  } catch {
    /* ignore */
  }
  return { status: r.status, json };
};

async function freeDictionary(word: string, get: Get): Promise<DictResult | null> {
  const r = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  if (r.status !== 200 || !Array.isArray(r.json) || !r.json.length) return null;
  const senses: DictSense[] = [];
  let phonetic: string | undefined;
  const entries = objs(r.json);
  for (const e of entries) {
    phonetic ||= plain(e.phonetic) || plain(objs(e.phonetics).find((p) => p.text)?.text) || undefined;
    for (const m of objs(e.meanings)) {
      const defs = objs(m.definitions)
        .filter((d) => d.definition)
        .map((d) => ({ d: plain(d.definition), ex: plain(d.example) || undefined }));
      if (!defs.length) continue;
      const same = senses.find((s) => s.pos === m.partOfSpeech);
      if (same) same.defs.push(...defs);
      else senses.push({ pos: plain(m.partOfSpeech), defs });
    }
  }
  if (!senses.length) return null;
  return {
    word: plain(entries[0]?.word) || word,
    phonetic,
    senses,
    source: "Free Dictionary API (Wiktionary content)",
    url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
  };
}

async function wiktionary(word: string, get: Get): Promise<DictResult | null> {
  const r = await get(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
  if (r.status !== 200 || !isObj(r.json)) return null;
  const byLang: Obj = r.json;
  const senses: DictSense[] = [];
  // English first, then the other languages in Wiktionary's order
  const langs = Object.keys(byLang).sort((a, b) => (a === "en" ? -1 : b === "en" ? 1 : 0));
  for (const code of langs) {
    for (const e of objs(byLang[code])) {
      const defs = objs(e.definitions)
        .map((d) => ({
          d: stripHtml(plain(d.definition)),
          ex: Array.isArray(d.examples) && d.examples.length ? stripHtml(plain(d.examples[0])) : undefined,
        }))
        .filter((d) => d.d);
      if (!defs.length) continue;
      senses.push({ pos: plain(e.partOfSpeech), lang: code === "en" ? undefined : plain(e.language) || code, defs });
    }
  }
  if (!senses.length) return null;
  return { word, senses, source: "Wiktionary", url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}` };
}

// Look up a word: as written, then its plain forms. Throws when offline.
export async function lookupWord(raw: string, get: Get = httpGet): Promise<DictResult | null> {
  const w = cleanWord(raw);
  if (!w) return null;
  const tries = [w, ...baseForms(w)];
  let failures = 0;
  for (const t of tries.slice(0, 5)) {
    for (const f of [freeDictionary, wiktionary]) {
      try {
        const r = await f(t, get);
        if (r) return r;
      } catch {
        failures++;
      }
    }
  }
  if (failures >= 2 * Math.min(5, tries.length)) throw new Error("no connection");
  return null;
}
