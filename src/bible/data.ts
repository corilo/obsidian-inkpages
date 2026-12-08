// Offline Bible book data + reference parsing. No scripture text here — only
// book names, abbreviations, OSIS codes and chapter counts (all factual).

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
  ["Psalms", "PSA", 150, "ps,psa,psalm,pslm,psm"],
  ["Proverbs", "PRO", 31, "prov,pro,prv,pr"],
  ["Ecclesiastes", "ECC", 12, "eccl,ecc,ec,qoh"],
  ["Song of Solomon", "SNG", 8, "song,sos,canticles,cant"],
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
  ["Philippians", "PHP", 4, "phil,php,pp"],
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
  ["Revelation", "REV", 22, "rev,re,rv,apocalypse"],
];

export function normalizeKey(s: string): string {
  let t = s.toLowerCase().replace(/\./g, "").trim();
  t = t.replace(/^(iii|ii|i)\s+/, (_m, g) => ({ i: "1", ii: "2", iii: "3" } as any)[g] + " ");
  return t.replace(/\s+/g, "");
}

export const BOOKS: Book[] = RAW.map(([name, osis, chapters, abbr]) => {
  const abbrs = abbr.split(",").map((a) => a.trim()).filter(Boolean);
  const keys = Array.from(
    new Set([normalizeKey(name), ...abbrs.map(normalizeKey)])
  );
  return { name, osis, chapters, abbr: abbrs, keys };
});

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

export function resolveBook(token: string): Book | null {
  const q = normalizeKey(token);
  if (!q) return null;
  for (const b of BOOKS) if (b.keys.includes(q)) return b;
  const m = matchBooks(token, 1);
  return m[0] || null;
}

export interface BibleRef {
  book: Book;
  chapter: number;
  versesRaw?: string; // "16", "16-18", "16,18"
  verseStart?: number;
  verseEnd?: number;
  human: string; // "John 3:16-18"
  osisStart: string; // "JHN.3.16"
  osisEnd?: string; // "JHN.3.18"
}

const REF_RE = /^\s*((?:[1-3]|iii|ii|i)\s*)?([a-z][a-z]*(?:\s+of\s+[a-z]+)?[a-z\s]*?)\s*(\d+)?\s*(?::\s*(\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*))?\s*$/i;

export function parseReference(input: string): BibleRef | null {
  const m = REF_RE.exec(input);
  if (!m) return null;
  const lead = (m[1] || "").trim();
  const letters = (m[2] || "").trim();
  if (!letters) return null;
  const token = (lead ? lead + " " : "") + letters;
  const book = resolveBook(token);
  if (!book) return null;
  if (!m[3]) {
    // book only — not a full reference yet
    return null;
  }
  const chapter = parseInt(m[3], 10);
  const versesRaw = m[4] ? m[4].replace(/\s+/g, "") : undefined;
  let verseStart: number | undefined;
  let verseEnd: number | undefined;
  if (versesRaw) {
    const nums = versesRaw.match(/\d+/g)?.map(Number) || [];
    if (nums.length) {
      verseStart = nums[0];
      verseEnd = nums[nums.length - 1];
    }
  }
  const human =
    `${book.name} ${chapter}` + (versesRaw ? `:${versesRaw}` : "");
  const osisStart = `${book.osis}.${chapter}.${verseStart ?? 1}`;
  const osisEnd = verseEnd && verseEnd !== verseStart
    ? `${book.osis}.${chapter}.${verseEnd}`
    : undefined;
  return { book, chapter, versesRaw, verseStart, verseEnd, human, osisStart, osisEnd };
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
