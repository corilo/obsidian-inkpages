// Dictionary look-up for a selected word (online, only when you tap Define;
// offline dictionaries: offline-dict.ts).
// English: Free Dictionary API (dictionaryapi.dev); other languages and
// anything it doesn't know: Wiktionary's definitions (all languages, glossed
// in English). Only the word itself is sent.

import { requestUrl } from "obsidian";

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

type Get = (url: string) => Promise<{ status: number; json: any }>;
const httpGet: Get = async (url) => {
  const r = await requestUrl({ url, method: "GET", throw: false });
  let json: any = null;
  try {
    json = r.json;
  } catch (_) {
    /* ignore */
  }
  return { status: r.status, json };
};

async function freeDictionary(word: string, get: Get): Promise<DictResult | null> {
  const r = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  if (r.status !== 200 || !Array.isArray(r.json) || !r.json.length) return null;
  const senses: DictSense[] = [];
  let phonetic: string | undefined;
  for (const e of r.json) {
    phonetic ||= e.phonetic || (e.phonetics || []).find((p: any) => p.text)?.text;
    for (const m of e.meanings || []) {
      const defs = (m.definitions || [])
        .filter((d: any) => d.definition)
        .map((d: any) => ({ d: String(d.definition), ex: d.example ? String(d.example) : undefined }));
      if (!defs.length) continue;
      const same = senses.find((s) => s.pos === m.partOfSpeech);
      if (same) same.defs.push(...defs);
      else senses.push({ pos: String(m.partOfSpeech || ""), defs });
    }
  }
  if (!senses.length) return null;
  return {
    word: r.json[0].word || word,
    phonetic,
    senses,
    source: "Free Dictionary API (Wiktionary content)",
    url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
  };
}

async function wiktionary(word: string, get: Get): Promise<DictResult | null> {
  const r = await get(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
  if (r.status !== 200 || !r.json || typeof r.json !== "object") return null;
  const senses: DictSense[] = [];
  // English first, then the other languages in Wiktionary's order
  const langs = Object.keys(r.json).sort((a, b) => (a === "en" ? -1 : b === "en" ? 1 : 0));
  for (const code of langs) {
    for (const e of r.json[code] || []) {
      const defs = (e.definitions || [])
        .map((d: any) => ({
          d: stripHtml(String(d.definition || "")),
          ex: d.examples?.length ? stripHtml(String(d.examples[0])) : undefined,
        }))
        .filter((d: any) => d.d);
      if (!defs.length) continue;
      senses.push({ pos: String(e.partOfSpeech || ""), lang: code === "en" ? undefined : String(e.language || code), defs });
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
      } catch (_e) {
        failures++;
      }
    }
  }
  if (failures >= 2 * Math.min(5, tries.length)) throw new Error("no connection");
  return null;
}
