// Offline Bible book data + reference parsing. No scripture text here — only
// book names, abbreviations, book codes and chapter counts (all factual).
// The codes are the USFM / Paratext ones API.Bible uses (GEN, JHN, 1JN…).

export interface Book {
  name: string;
  osis: string;
  chapters: number;
  abbr: string[];
  keys: string[]; // normalized match keys (filled in below)
}

// [name, osis, chapters, "comma,separated,abbreviations"]
const RAW: [string, string, number, string][] = [
  ["Genesis", "GEN", 50, "gen,ge,gn"],
  ["Exodus", "EXO", 40, "exo,ex,exod"],
  ["Leviticus", "LEV", 27, "lev,le,lv"],
  ["Numbers", "NUM", 36, "num,nu,nm,nb"],
  ["Deuteronomy", "DEU", 34, "deut,dt,de"],
  ["Joshua", "JOS", 24, "josh,jos,jsh"],
  ["Judges", "JDG", 21, "judg,jdg,jg"],
  ["Ruth", "RUT", 4, "rut,ru,rth"],
  ["1 Samuel", "1SA", 31, "1sam,1sa,1s"],
  ["2 Samuel", "2SA", 24, "2sam,2sa,2s"],
  ["1 Kings", "1KI", 22, "1kgs,1ki,1kg"],
  ["2 Kings", "2KI", 25, "2kgs,2ki,2kg"],
  ["1 Chronicles", "1CH", 29, "1chr,1ch"],
  ["2 Chronicles", "2CH", 36, "2chr,2ch"],
  ["Ezra", "EZR", 10, "ezr,ez"],
  ["Nehemiah", "NEH", 13, "neh,ne"],
  ["Esther", "EST", 10, "esth,est,es"],
  ["Job", "JOB", 42, "job,jb"],
  ["Psalms", "PSA", 150, "ps,psa,psalm,pslm,psm,pss"],
  ["Proverbs", "PRO", 31, "prov,pro,prv,pr"],
  ["Ecclesiastes", "ECC", 12, "eccl,ecc,ec,qoh,qoheleth,eccles"],
  ["Song of Solomon", "SNG", 8, "song,sos,canticles,cant,song of songs,sng,ss,canticle of canticles"],
  ["Isaiah", "ISA", 66, "isa,is"],
  ["Jeremiah", "JER", 52, "jer,je,jr"],
  ["Lamentations", "LAM", 5, "lam,la"],
  ["Ezekiel", "EZK", 48, "ezek,eze,ezk"],
  ["Daniel", "DAN", 12, "dan,da,dn"],
  ["Hosea", "HOS", 14, "hos,ho"],
  ["Joel", "JOL", 3, "joel,joe,jl"],
  ["Amos", "AMO", 9, "amos,am"],
  ["Obadiah", "OBA", 1, "obad,oba,ob"],
  ["Jonah", "JON", 4, "jonah,jon,jnh"],
  ["Micah", "MIC", 7, "mic,mc"],
  ["Nahum", "NAM", 3, "nah,na"],
  ["Habakkuk", "HAB", 3, "hab,hb"],
  ["Zephaniah", "ZEP", 3, "zeph,zep,zp"],
  ["Haggai", "HAG", 2, "hag,hg"],
  ["Zechariah", "ZEC", 14, "zech,zec,zc"],
  ["Malachi", "MAL", 4, "mal,ml"],
  ["Matthew", "MAT", 28, "matt,mat,mt"],
  ["Mark", "MRK", 16, "mark,mrk,mk,mr"],
  ["Luke", "LUK", 24, "luke,luk,lk"],
  ["John", "JHN", 21, "john,joh,jhn,jn"],
  ["Acts", "ACT", 28, "acts,act,ac"],
  ["Romans", "ROM", 16, "rom,ro,rm"],
  ["1 Corinthians", "1CO", 16, "1cor,1co"],
  ["2 Corinthians", "2CO", 13, "2cor,2co"],
  ["Galatians", "GAL", 6, "gal,ga"],
  ["Ephesians", "EPH", 6, "eph,ephes"],
  ["Philippians", "PHP", 4, "phil,php,pp,philip"],
  ["Colossians", "COL", 4, "col,co"],
  ["1 Thessalonians", "1TH", 5, "1thess,1th"],
  ["2 Thessalonians", "2TH", 3, "2thess,2th"],
  ["1 Timothy", "1TI", 6, "1tim,1ti"],
  ["2 Timothy", "2TI", 4, "2tim,2ti"],
  ["Titus", "TIT", 3, "titus,tit,ti"],
  ["Philemon", "PHM", 1, "philem,phlm,phm,pm"],
  ["Hebrews", "HEB", 13, "heb,he"],
  ["James", "JAS", 5, "jas,jm,jms"],
  ["1 Peter", "1PE", 5, "1pet,1pe"],
  ["2 Peter", "2PE", 3, "2pet,2pe"],
  ["1 John", "1JN", 5, "1john,1jn,1jo"],
  ["2 John", "2JN", 1, "2john,2jn,2jo"],
  ["3 John", "3JN", 1, "3john,3jn,3jo"],
  ["Jude", "JUD", 1, "jude,jud,jd"],
  ["Revelation", "REV", 22, "rev,re,rv,apocalypse,revelations,revelation of john"],
];

// "1 Jn", "I John", "First John", "1st John", "1John", "Matt." -> one key
export function normalizeKey(s: string): string {
  let t = s.toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/^(first|1st|i)\s+/, "1 ").replace(/^(second|2nd|ii)\s+/, "2 ").replace(/^(third|3rd|iii)\s+/, "3 ");
  return t.replace(/\s+/g, "");
}

export const BOOKS: Book[] = RAW.map(([name, osis, chapters, abbr]) => {
  const abbrs = abbr.split(",").map((a) => a.trim()).filter(Boolean);
  const keys = Array.from(new Set([normalizeKey(name), ...abbrs.map(normalizeKey)]));
  return { name, osis, chapters, abbr: abbrs, keys };
});

// Books whose name or abbreviation starts with what was typed; an exact
// name or abbreviation first.
export function matchBooks(prefixRaw: string, limit = 8): Book[] {
  const q = normalizeKey(prefixRaw);
  if (!q) return [];
  const scored: { b: Book; score: number }[] = [];
  for (const b of BOOKS) {
    let best = Infinity;
    for (const k of b.keys) {
      if (k === q) best = Math.min(best, 0);
      else if (k.startsWith(q)) best = Math.min(best, 1 + (k.length - q.length) / 100);
    }
    if (best < Infinity) scored.push({ b, score: best });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((s) => s.b);
}

// The book meant, or null when it's unknown or could be several ("Jo").
export function resolveBook(token: string): Book | null {
  const q = normalizeKey(token);
  if (!q) return null;
  for (const b of BOOKS) if (b.keys.includes(q)) return b;
  const m = matchBooks(token, 3);
  return m.length === 1 ? m[0] : null;
}

// One stretch of text: whole chapter(s) when v1 is missing.
export interface Span {
  c1: number;
  v1?: number;
  c2: number;
  v2?: number;
}

export interface BibleRef {
  book: Book;
  spans: Span[];
  chapter: number; // first chapter
  human: string; // "John 3:16-18", "Jude 3", "Psalm 23"
  query: string; // what the APIs are sent: "John 3:16-18", "Jude 1:3"
}

// ok: `ref` is set; otherwise `error` says what's wrong and `books` lists
// the books it could be
export interface ParseResult {
  ok: boolean;
  ref?: BibleRef;
  error?: string;
  books?: Book[];
}

// book part, then the numbers (if any)
const BOOK_RE =
  /^((?:(?:[123]|1st|2nd|3rd)\s*|(?:first|second|third|iii|ii|i)\s+)?[a-z][a-z.]*(?:\s+[a-z][a-z.]*)*?)\s*(\d[\d\s:.,;\-–—v]*)?$/i;
const NUMS_RE = /^\d+(?::\d+)?(?:-\d+(?::\d+)?)?(?:[,;]\d+(?::\d+)?(?:-\d+(?::\d+)?)?)*$/;

function cleanNumbers(raw: string): string {
  return raw
    .replace(/[–—]/g, "-")
    .replace(/(\d)\s*vv?\s*\.?\s*(\d)/gi, "$1:$2") // "3 v16", "3 vv. 16-18"
    .replace(/(\d)\s*\.\s*(\d)/g, "$1:$2") // "3.16" (British / OSIS style)
    .replace(/\s+/g, "")
    .replace(/[,;:.-]+$/, "");
}

function parseSpans(nums: string, book: Book): Span[] | string {
  const single = book.chapters === 1;
  // "Jude 3", "Philemon 4-6": in a one-chapter book a lone number is a verse
  const text = single && !nums.includes(":") ? nums.replace(/(^|[,;-])(\d+)/g, "$11:$2") : nums;
  const spans: Span[] = [];
  let curCh = 0;
  let verses = false; // the last part named verses: "16, 18" stay in its chapter
  for (const part of text.split(/(?=[,;])/)) {
    const sep = part[0] === "," || part[0] === ";" ? part[0] : "";
    if (sep === ";") verses = false;
    const [a, b] = part.replace(/^[,;]/, "").split("-");
    const pa = a.split(":").map(Number);
    let c1: number, v1: number | undefined;
    if (pa.length === 2) [c1, v1] = pa;
    else if (verses) [c1, v1] = [curCh, pa[0]];
    else c1 = pa[0];
    let c2 = c1,
      v2 = v1;
    if (b != null) {
      const pb = b.split(":").map(Number);
      if (pb.length === 2) [c2, v2] = pb;
      else if (v1 != null) v2 = pb[0];
      else c2 = pb[0];
      if (v1 == null && v2 != null) return "Write a range like 3:16-4:2.";
    }
    for (const c of [c1, c2])
      if (!(c >= 1 && c <= book.chapters))
        return `${book.name} has ${book.chapters} chapter${book.chapters > 1 ? "s" : ""}.`;
    if ((v1 != null && v1 < 1) || (v2 != null && v2 < 1)) return "Verses start at 1.";
    if (c2 < c1 || (c2 === c1 && v1 != null && v2 < v1)) return "The range goes backwards.";
    spans.push(v1 == null ? { c1, c2 } : { c1, v1, c2, v2 });
    curCh = c2;
    verses = v1 != null;
  }
  return spans;
}

function spanText(s: Span, prev: Span | null, omitChapter: boolean): string {
  const ch = (c: number) => (omitChapter ? "" : c + ":");
  if (s.v1 == null) return s.c2 !== s.c1 ? `${s.c1}-${s.c2}` : `${s.c1}`;
  let out = prev && prev.v1 != null && prev.c2 === s.c1 ? `${s.v1}` : `${ch(s.c1)}${s.v1}`;
  if (s.c2 !== s.c1) out += `-${s.c2}:${s.v2}`;
  else if (s.v2 !== s.v1) out += `-${s.v2}`;
  return out;
}
// A reference part by part: "John 3:16" + ", " "18" + "; " "4:1"; `full` names
// the book every time ("John 3:18").
export interface RefPiece {
  sep: string;
  text: string;
  full: string;
  span: Span;
}
function pieces(book: Book, spans: Span[], forApi: boolean): RefPiece[] {
  const omit = book.chapters === 1 && !forApi;
  // "Psalm 23", but "Psalms 23-24"
  const psalm = (one: boolean) => (book.osis === "PSA" && one ? "Psalm" : book.name);
  const name = psalm(spans.length === 1 && spans[0].c1 === spans[0].c2);
  return spans.map((s, i) => {
    const prev = i ? spans[i - 1] : null;
    const text = spanText(s, prev, omit);
    return {
      sep: !prev ? "" : prev.v1 != null && s.v1 != null && prev.c2 === s.c1 ? ", " : "; ",
      text: prev ? text : `${name} ${text}`,
      full: `${psalm(s.c1 === s.c2)} ${spanText(s, null, omit)}`,
      span: s,
    };
  });
}
export const refPieces = (ref: BibleRef) => pieces(ref.book, ref.spans, false);
function refText(book: Book, spans: Span[], forApi: boolean): string {
  return pieces(book, spans, forApi)
    .map((p) => p.sep + p.text)
    .join("");
}

// A whole chapter. ("Jude 1" reads as verse 1, so a one-chapter book goes by
// its verses.)
const ONE_CHAPTER: Record<string, number> = { OBA: 21, PHM: 25, "2JN": 13, "3JN": 14, JUD: 25 };
export function chapterText(book: Book, c: number): string {
  const last = ONE_CHAPTER[book.osis];
  return last ? `${book.name} 1:1-${last}` : `${book.osis === "PSA" ? "Psalm" : book.name} ${c}`;
}

export function parseRefDetailed(input: string): ParseResult {
  const raw = (input || "").trim().replace(/[.,;:]+$/, "");
  const m = BOOK_RE.exec(raw);
  if (!m) return { ok: false, error: "Write a book and a chapter, e.g. “Romans 8:28”." };
  const bookTxt = m[1].trim();
  const book = resolveBook(bookTxt);
  if (!book) {
    const books = matchBooks(bookTxt);
    return books.length
      ? { ok: false, error: `Which book? ${books.map((b) => b.name).join(", ")}`, books }
      : { ok: false, error: `No book called “${bookTxt}”.` };
  }
  if (!m[2]) return { ok: false, error: `Add a chapter${book.chapters === 1 ? " or verse" : ""}: ${book.name} …`, books: [book] };
  const nums = cleanNumbers(m[2]);
  if (!NUMS_RE.test(nums)) return { ok: false, error: "Write chapter:verse, e.g. 3:16, 3:16-18 or 3:16-4:2." };
  const spans = parseSpans(nums, book);
  if (typeof spans === "string") return { ok: false, error: spans, books: [book] };
  return {
    ok: true,
    ref: { book, spans, chapter: spans[0].c1, human: refText(book, spans, false), query: refText(book, spans, true) },
  };
}

export function parseReference(input: string): BibleRef | null {
  const r = parseRefDetailed(input);
  return r.ok ? r.ref : null;
}

// API.Bible ids for a span: a chapter ("JHN.3") or a passage ("JHN.3.16-JHN.4.2")
export function apiBibleIds(ref: BibleRef): { kind: "chapter" | "passage"; id: string }[] {
  const o = ref.book.osis;
  const out: { kind: "chapter" | "passage"; id: string }[] = [];
  for (const s of ref.spans) {
    if (s.v1 == null) for (let c = s.c1; c <= s.c2; c++) out.push({ kind: "chapter", id: `${o}.${c}` });
    else out.push({ kind: "passage", id: `${o}.${s.c1}.${s.v1}-${o}.${s.c2}.${s.v2}` });
  }
  return out;
}

export type Analysis =
  | { mode: "book"; matches: Book[] }
  | { mode: "ref"; ref: BibleRef }
  | null;

export function analyze(query: string): Analysis {
  const ref = parseReference(query);
  if (ref) return { mode: "ref", ref };
  const matches = matchBooks(query);
  if (matches.length) return { mode: "book", matches };
  return null;
}
