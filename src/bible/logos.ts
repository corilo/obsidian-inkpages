// Links that open a Bible reference in Logos Bible Software.
//
// The address is ref.ly's resource form, the one the installed app answers to
// on phones, tablets and computers alike: /logosres/<book>?ref=<Bible>.<ref>
// (its page hands over to "logosres:<book>;ref=…"). A bare ref.ly/Jn3.16 opens
// the app on a phone but only the website on a computer. Without the app, the
// same address opens the passage on app.logos.com.
//
// Checked against app.logos.com (Dec 2026): all 66 books, verse and chapter
// ranges, one-chapter books. Not understood there: a list ("Jn3.16,18"), so
// each part of a reference is a link of its own, and "SongofSolomon", so the
// books go by Logos' own short names.

import { BibleRef, Book, Span, refPieces } from "./data";

// USFM code → Logos' short name, where it isn't just the code's own letters
const SHORT: Record<string, string> = {
  GEN: "Ge", EXO: "Ex", LEV: "Le", NUM: "Nu", DEU: "Dt", JOS: "Jos", JDG: "Jdg", RUT: "Ru",
  "1SA": "1Sa", "2SA": "2Sa", "1KI": "1Ki", "2KI": "2Ki", "1CH": "1Ch", "2CH": "2Ch", EZR: "Ezr", NEH: "Ne",
  EST: "Es", JOB: "Job", PSA: "Ps", PRO: "Pr", ECC: "Ec", SNG: "So", ISA: "Is", JER: "Je",
  LAM: "La", EZK: "Eze", DAN: "Da", HOS: "Ho", JOL: "Joe", AMO: "Am", OBA: "Ob", JON: "Jon",
  MIC: "Mic", NAM: "Na", HAB: "Hab", ZEP: "Zep", HAG: "Hag", ZEC: "Zec", MAL: "Mal",
  MAT: "Mt", MRK: "Mk", LUK: "Lk", JHN: "Jn", ACT: "Ac", ROM: "Ro", "1CO": "1Co", "2CO": "2Co",
  GAL: "Ga", EPH: "Eph", PHP: "Php", COL: "Col", "1TH": "1Th", "2TH": "2Th", "1TI": "1Ti", "2TI": "2Ti",
  TIT: "Tt", PHM: "Phm", HEB: "Heb", JAS: "Jas", "1PE": "1Pe", "2PE": "2Pe", "1JN": "1Jn", "2JN": "2Jn",
  "3JN": "3Jn", JUD: "Jud", REV: "Re",
};

// The translation's book in Logos; the ESV for one Logos doesn't have (WEB…).
// Plain "niv" is the 1984 NIV there, "niv2011" today's.
const LOGOS_BIBLES: [RegExp, string, string][] = [
  [/^NIV/, "niv2011", "BibleNIV"],
  [/^NLT/, "nlt", "BibleNLT"],
  [/^KJV/, "kjv1900", "BibleKJV"],
  [/^NKJV/, "nkjv", "BibleNKJV"],
  [/^NASB(19)?95/, "nasb95", "BibleNASB95"],
  [/^CSB/, "csb", "BibleCSB"],
  [/^NRSVUE/, "nrsvue", "BibleNRSVUE"],
  [/^LEB/, "leb", "BibleLEB"],
];
const ESV: [string, string] = ["LLS:1.0.710", "BibleESV"];

function spanCode(book: Book, s: Span): string {
  const at = (c: number, v?: number) => (v == null ? `${c}` : `${c}.${v}`);
  let out = SHORT[book.osis] + at(s.c1, s.v1);
  if (s.c2 !== s.c1) out += `-${at(s.c2, s.v2)}`;
  else if (s.v2 !== s.v1) out += `-${s.v2}`;
  return out;
}

// `translation`: ESV, NIV, "kjv"… (what the passage is quoted from)
export function logosUrl(book: Book, s: Span, translation = ""): string {
  const t = translation.trim().toUpperCase();
  const hit = LOGOS_BIBLES.find(([re]) => re.test(t));
  const [res, kind] = hit ? [hit[1], hit[2]] : ESV;
  return `https://ref.ly/logosres/${res}?ref=${kind}.${spanCode(book, s)}`;
}

// "John 3:16, 18" as Markdown, each part a link
export function refMarkdown(ref: BibleRef, translation: string): string {
  return refPieces(ref)
    .map((p) => `${p.sep}[${p.text}](${logosUrl(ref.book, p.span, translation)})`)
    .join("");
}

// …and as separate links (a notebook's link boxes): "John 3:16", "John 3:18"
export interface RefLink {
  text: string;
  url: string;
}
export function refLinks(ref: BibleRef, translation: string): RefLink[] {
  return refPieces(ref).map((p) => ({ text: p.full, url: logosUrl(ref.book, p.span, translation) }));
}
