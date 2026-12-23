// Fetch scripture text from official / licensed sources. No copyrighted text
// is bundled: everything is fetched at runtime, with the user's own keys
// where a translation needs one. requestUrl() avoids CORS issues on mobile.
//
// Each provider returns the passage verse by verse, so every translation is
// formatted the same way (verse numbers, poetry lines, paragraphs).
//
// Checked against the live services (Dec 2026):
//  - bible-api.com: no ";" lists and no chapter ranges in one request, so a
//    reference is fetched one part (and one chapter) at a time.
//  - api.nlt.to: HTML with footnotes, headings and the page title in it;
//    parsed as HTML. Public access ends on 1 Jan 2027; NLT then comes from
//    API.Bible (Tyndale's own advice), with the user's API.Bible key.
//  - api.esv.org: poetry is indented with 4 spaces unless indent-poetry is
//    off (a code block inside a Markdown quote).
//  - API.Bible: base URL rest.api.bible/v1; a whole chapter is a chapter id
//    (JHN.3), a passage is JHN.3.16-JHN.4.2.

import { RequestUrlResponse, requestUrl } from "obsidian";
import { Obj, isObj, objs, plain } from "../util";
import { BibleRef, Book, Span, apiBibleIds } from "./data";

export type Provider = "web" | "esv" | "nlt" | "apibible";

export const PROVIDERS: Provider[] = ["web", "esv", "nlt", "apibible"];

export const PROVIDER_LABELS: Record<Provider, string> = {
  web: "Public domain (WEB, KJV…, free)",
  esv: "ESV (needs a Crossway key)",
  nlt: "NLT (Tyndale)",
  apibible: "API.Bible (NIV and others, needs a key)",
};

export interface BibleConfig {
  esvApiKey: string;
  nltApiKey: string;
  apiBibleKey: string;
  apiBibleId: string; // a Bible id, or an abbreviation such as "NIV"
  webTranslation: string; // bible-api.com code, e.g. "web", "kjv", "bbe"
}

export interface Verse {
  c: number; // chapter
  v: number; // verse
  text: string; // "\n" between poetry lines
  newLine?: boolean; // starts a paragraph or a poetry line
  title?: string; // a psalm's title ("A psalm of David.")
}

export interface PassageResult {
  verses: Verse[];
  short: string; // ESV / NLT / WEB / NIV…
  credit: string; // what must follow every quotation ("" if nothing is required)
  attribution: string; // the full notice
  link?: { text: string; url: string }; // ESV: each page must link to esv.org
}

// Why a translation can't be used right now ("" when it can).
export function providerProblem(p: Provider, cfg: BibleConfig, now = new Date()): string {
  if (p === "esv" && !cfg.esvApiKey) return "Add your ESV API key in InkPages settings.";
  if (p === "apibible" && (!cfg.apiBibleKey || !cfg.apiBibleId))
    return "Add your API.Bible key and Bible in InkPages settings.";
  if (p === "nlt" && nltClosed(now) && !cfg.apiBibleKey)
    return "The NLT API closed on 1 January 2027. NLT is now on API.Bible: add an API.Bible key in InkPages settings.";
  return "";
}
export const nltClosed = (now = new Date()) => now >= new Date(2027, 0, 1);

export class BibleError extends Error {}

// ---- cache: the same passage is not fetched twice in a session --------------
const cache = new Map<string, PassageResult>();
function cacheKey(p: Provider, ref: BibleRef, cfg: BibleConfig) {
  const t = p === "web" ? cfg.webTranslation : p === "apibible" ? cfg.apiBibleId : "";
  return `${p}|${t}|${ref.query}`;
}

export async function fetchPassage(provider: Provider, ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  const problem = providerProblem(provider, cfg);
  if (problem) throw new BibleError(problem);
  const key = cacheKey(provider, ref, cfg);
  const hit = cache.get(key);
  if (hit) return hit;
  let res: PassageResult;
  switch (provider) {
    case "esv":
      res = await fetchEsv(ref, cfg);
      break;
    case "nlt":
      res = await fetchNlt(ref, cfg);
      break;
    case "apibible":
      res = await fetchApiBible(ref, cfg, cfg.apiBibleId);
      break;
    default:
      res = await fetchWeb(ref, cfg);
  }
  if (!res.verses.length) throw new BibleError(`${ref.human} wasn't found in that translation.`);
  if (cache.size > 100) cache.delete([...cache.keys()][0]);
  cache.set(key, res);
  return res;
}

// requestUrl, with errors people can act on
async function get(url: string, headers: Record<string, string>, service: string) {
  let res: RequestUrlResponse;
  try {
    res = await requestUrl({ url, headers, throw: false });
  } catch {
    throw new BibleError(`Couldn't reach ${service}. Check the connection.`);
  }
  if (res.status === 401 || res.status === 403) throw new BibleError(`${service} didn't accept the key (${res.status}). Check it in InkPages settings.`);
  if (res.status === 404) throw new BibleError(`${service}: not found (check the chapter and verses).`);
  if (res.status === 429) throw new BibleError(`${service}: too many requests just now. Try again in a minute.`);
  if (res.status >= 400) throw new BibleError(`${service} error ${res.status}.`);
  return res;
}
// the answer as an object
function body(res: RequestUrlResponse): Obj {
  let j: unknown;
  try {
    j = res.json;
  } catch {
    j = null; // not JSON: a web page (a Wi-Fi sign-in page?) or an error
  }
  if (!isObj(j)) throw new BibleError("The Bible service sent an answer that can't be read. Check the connection and try again.");
  return j;
}

// "One part of a reference" as text the APIs understand ("John 3:16-18")
function spanQuery(book: Book, s: Span): string {
  const name = book.osis === "PSA" ? "Psalm" : book.name;
  if (s.v1 == null) return `${name} ${s.c1}`;
  if (s.c2 !== s.c1) return `${name} ${s.c1}:${s.v1}-${s.c2}:${s.v2}`;
  return `${name} ${s.c1}:${s.v1}` + (s.v2 !== s.v1 ? `-${s.v2}` : "");
}
// one request per part, and per chapter for chapter ranges
function parts(ref: BibleRef): string[] {
  const out: string[] = [];
  for (const s of ref.spans) {
    if (s.v1 == null) for (let c = s.c1; c <= s.c2; c++) out.push(spanQuery(ref.book, { c1: c, c2: c }));
    else out.push(spanQuery(ref.book, s));
  }
  return out;
}

// Text with "[16]" verse markers (ESV, API.Bible) -> verses. Chapter numbers
// aren't in the text: a verse number that goes down starts the next chapter.
export function versesFromMarkers(text: string, c0: number): Verse[] {
  const out: Verse[] = [];
  const re = /\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  let last: { v: number; at: number; nl: boolean } | null = null;
  let c = c0;
  let pre = "";
  const push = (end: number) => {
    if (!last) return;
    const t = cleanLines(text.slice(last.at, end));
    if (t) out.push({ c, v: last.v, text: t, newLine: last.nl });
  };
  while ((m = re.exec(text))) {
    const before = last ? text.slice(last.at, m.index) : text.slice(0, m.index);
    if (!last) pre = cleanLines(before);
    push(m.index);
    const v = Number(m[1]);
    if (last && v <= last.v) c++;
    last = { v, at: m.index + m[0].length, nl: /\n\s*$/.test(before) || !last };
  }
  push(text.length);
  if (pre && out.length) out[0].title = pre; // e.g. a psalm's title before verse 1
  return out;
}
function cleanLines(t: string): string {
  return t
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

// ---- public domain: bible-api.com -------------------------------------------
async function fetchWeb(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  const t = (cfg.webTranslation || "web").toLowerCase();
  const verses: Verse[] = [];
  let name = "",
    id = t;
  for (const q of parts(ref)) {
    const res = await get(
      `https://bible-api.com/${encodeURIComponent(q)}?translation=${encodeURIComponent(t)}`,
      {},
      "bible-api.com"
    ).catch((e: unknown) => {
      // its 404 is also "no such translation"
      if (e instanceof Error && /not found/.test(e.message)) throw new BibleError(`bible-api.com: “${q}” not found in translation “${t}”.`);
      throw e;
    });
    const json = body(res);
    if (json.error) throw new BibleError(`bible-api.com: ${plain(json.error) || "error"}`);
    name = plain(json.translation_name) || name;
    id = plain(json.translation_id) || id;
    let prevPoetry = false;
    for (const x of objs(json.verses)) {
      const text = cleanLines(plain(x.text));
      if (!text) continue;
      // no paragraph data here: poetry (lines) keeps a line per verse
      const poetry = text.includes("\n");
      verses.push({ c: Number(x.chapter), v: Number(x.verse), text, newLine: poetry || prevPoetry });
      prevPoetry = poetry;
    }
  }
  return {
    verses,
    short: id.toUpperCase(),
    credit: "",
    attribution: name ? `${name} (public domain)` : "Public domain",
  };
}

// ---- ESV: api.esv.org ---------------------------------------------------------
const ESV_NOTICE =
  "Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.";
async function fetchEsv(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  const verses: Verse[] = [];
  for (const q of parts(ref)) {
    const url =
      `https://api.esv.org/v3/passage/text/?q=${encodeURIComponent(q)}` +
      "&include-headings=false&include-footnotes=false&include-passage-references=false" +
      "&include-verse-numbers=true&include-first-verse-numbers=true&include-short-copyright=false" +
      "&indent-paragraphs=0&indent-poetry=false&indent-declares=0&indent-psalm-doxology=0";
    const res = await get(url, { Authorization: `Token ${cfg.esvApiKey}` }, "The ESV API");
    const json = body(res);
    const passages = Array.isArray(json.passages) ? json.passages.map(plain) : [];
    const start = objs(json.passage_meta)[0]?.chapter_start;
    const c0: unknown = Array.isArray(start) ? start[0] : null;
    const chapter = typeof c0 === "number" ? Math.floor(c0 / 1000) % 1000 : firstChapter(q);
    verses.push(...versesFromMarkers(passages.join("\n"), chapter));
  }
  return {
    verses,
    short: "ESV",
    credit: "(ESV)",
    attribution: ESV_NOTICE,
    link: { text: "esv.org", url: "https://www.esv.org" },
  };
}
const firstChapter = (q: string) => Number(/(\d+)(?::|$)/.exec(q)?.[1] || 1);

// ---- NLT: api.nlt.to until 2027, then API.Bible -------------------------------
const NLT_NOTICE =
  "Scripture quotations are taken from the Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Foundation. Used by permission of Tyndale House Publishers, Carol Stream, Illinois 60188. All rights reserved.";
async function fetchNlt(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  if (!nltClosed()) {
    try {
      const verses: Verse[] = [];
      for (const q of parts(ref)) {
        const res = await get(
          `https://api.nlt.to/api/passages?ref=${encodeURIComponent(q)}&version=NLT&key=${encodeURIComponent(cfg.nltApiKey || "TEST")}`,
          {},
          "The NLT API"
        );
        verses.push(...parseNltHtml(res.text || ""));
      }
      if (verses.length) return { verses, short: "NLT", credit: "(NLT)", attribution: NLT_NOTICE };
    } catch (e) {
      if (!cfg.apiBibleKey) throw e;
    }
  }
  // NLT through API.Bible (the user's key), as Tyndale advises
  const r = await fetchApiBible(ref, cfg, "NLT");
  return { ...r, short: "NLT", credit: "(NLT)", attribution: r.attribution || NLT_NOTICE };
}

// The NLT API's HTML -> verses: no footnotes, headings or page title;
// small-caps LORD kept as LORD; each <p> (paragraph or poetry line) a line.
export function parseNltHtml(html: string): Verse[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: Verse[] = [];
  doc.querySelectorAll("verse_export").forEach((ve) => {
    const v = Number(ve.getAttribute("vn"));
    const c = Number(ve.getAttribute("ch"));
    if (!v) return;
    const el = ve.cloneNode(true) as HTMLElement;
    el.querySelectorAll(".tn, .a-tn, h1, h2, h3, h4, h5, .vn").forEach((x) => x.remove());
    el.querySelectorAll(".sc, .subhead-sc").forEach((x) => (x.textContent = (x.textContent || "").toUpperCase()));
    let title = "";
    el.querySelectorAll(".psa-title").forEach((x) => {
      title = (title ? title + " " : "") + (x.textContent || "").trim();
      x.remove();
    });
    // a line per block
    const firstBlock = el.querySelector("p");
    const startsBlock = !!firstBlock && !(firstBlock.previousSibling && (firstBlock.previousSibling.textContent || "").trim());
    el.querySelectorAll("p, div, br").forEach((x) => x.before("\n"));
    const text = cleanLines(el.textContent || "");
    if (!text) return;
    out.push({ c, v, text, newLine: startsBlock, title: title || undefined });
  });
  return out;
}

// ---- API.Bible -----------------------------------------------------------------
const API_BIBLE_HOSTS = ["https://rest.api.bible/v1", "https://api.scripture.api.bible/v1"];
const bibleIds = new Map<string, { id: string; abbr: string }>();

async function apiBibleGet(path: string, key: string) {
  let lastErr: unknown;
  for (const host of API_BIBLE_HOSTS) {
    try {
      return await get(host + path, { "api-key": key }, "API.Bible");
    } catch (e) {
      lastErr = e;
      // only a host that can't be reached is worth a second try
      if (!(e instanceof BibleError) || !/Couldn't reach/.test(e.message)) throw e;
    }
  }
  throw lastErr;
}

// "NIV" -> that Bible's id (one your key can use); an id is used as it is
async function resolveBible(key: string, idOrAbbr: string): Promise<{ id: string; abbr: string }> {
  const want = idOrAbbr.trim();
  const known = bibleIds.get(want.toLowerCase());
  if (known) return known;
  if (/^[0-9a-f]{8,}(-[0-9a-f]+)*$/i.test(want)) {
    let abbr = "";
    try {
      const r = await apiBibleGet(`/bibles/${encodeURIComponent(want)}`, key);
      const b = body(r).data;
      if (isObj(b)) abbr = plain(b.abbreviationLocal) || plain(b.abbreviation);
    } catch {
      /* the label is a nicety */
    }
    const hit = { id: want, abbr };
    bibleIds.set(want.toLowerCase(), hit);
    return hit;
  }
  const r = await apiBibleGet(`/bibles?abbreviation=${encodeURIComponent(want)}`, key);
  const list = objs(body(r).data);
  const lw = want.toLowerCase();
  const best =
    list.find((b) => plain(b.abbreviationLocal).toLowerCase() === lw && isObj(b.language) && b.language.id === "eng") ||
    list.find((b) => plain(b.abbreviationLocal).toLowerCase() === lw || plain(b.abbreviation).toLowerCase() === lw) ||
    list[0];
  if (!best) throw new BibleError(`API.Bible: your key has no Bible called “${want}”.`);
  const hit = { id: plain(best.id), abbr: plain(best.abbreviationLocal) || plain(best.abbreviation) || want };
  bibleIds.set(lw, hit);
  return hit;
}

async function fetchApiBible(ref: BibleRef, cfg: BibleConfig, bible: string): Promise<PassageResult> {
  const { id, abbr } = await resolveBible(cfg.apiBibleKey, bible);
  const q =
    "content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false" +
    "&include-verse-numbers=true&include-verse-spans=false";
  const verses: Verse[] = [];
  let copyright = "";
  for (const part of apiBibleIds(ref)) {
    const path = `/bibles/${encodeURIComponent(id)}/${part.kind === "chapter" ? "chapters" : "passages"}/${encodeURIComponent(part.id)}?${q}`;
    const got = body(await apiBibleGet(path, cfg.apiBibleKey)).data;
    const data = isObj(got) ? got : {};
    copyright = (plain(data.copyright) || copyright).trim();
    verses.push(...versesFromMarkers(plain(data.content), Number(part.id.split(".")[1]) || ref.chapter));
  }
  const short = (abbr || "API.Bible").toUpperCase();
  return { verses, short, credit: `(${short})`, attribution: copyright };
}
