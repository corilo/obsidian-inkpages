import { BibleRef } from "./data";
import { PassageResult, Verse } from "./providers";
import { refMarkdown } from "./logos";

export interface BibleFormatOpts {
  format: "blockquote" | "callout" | "inline";
  includeRef: boolean;
  includeTranslation: boolean;
  includeCopyright: boolean;
  verseNumbers?: boolean; // when the passage has more than one verse (default on)
  logosLinks?: boolean; // the reference is a link that opens Logos (Markdown only)
}

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
const supDigits = (n: number) => String(n).replace(/\d/g, (d) => SUP[d]);

// The verses as lines of text. `num` writes a verse number; a new chapter
// inside the passage is written as "chapter:verse".
function body(res: PassageResult, opts: BibleFormatOpts, num: (label: string) => string): string[] {
  const vs = res.verses;
  const numbers = opts.verseNumbers !== false && vs.length > 1;
  const lines: string[] = [];
  let cur = "";
  let prev: Verse | null = null;
  for (const v of vs) {
    const label = prev && prev.c !== v.c ? `${v.c}:${v.v}` : `${v.v}`;
    const head = numbers ? num(label) : "";
    if (v.title) {
      if (cur) lines.push(cur);
      lines.push(v.title);
      cur = "";
    }
    const [first, ...rest] = v.text.split("\n");
    if (cur && (v.newLine || (prev && prev.c !== v.c))) {
      lines.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${head}${first}` : `${head}${first}`;
    for (const l of rest) {
      lines.push(cur);
      cur = l;
    }
    prev = v;
  }
  if (cur) lines.push(cur);
  return lines;
}

// The label after the reference: always the initials the translation's
// terms require (ESV, NLT), otherwise only when asked for.
function headLabel(ref: BibleRef, res: PassageResult, opts: BibleFormatOpts, refAs = ref.human): string {
  const head: string[] = [];
  if (opts.includeRef) head.push(refAs);
  if (opts.includeTranslation || (res.credit && opts.includeRef)) head.push(`(${res.short})`);
  return head.join(" ");
}
// the required initials when they aren't in the heading already
function trailingCredit(ref: BibleRef, res: PassageResult, opts: BibleFormatOpts): string {
  return res.credit && !headLabel(ref, res, opts).includes(res.credit) ? res.credit : "";
}

// Markdown for a note.
export function formatPassage(ref: BibleRef, res: PassageResult, opts: BibleFormatOpts): string {
  const head = headLabel(ref, res, opts, opts.logosLinks ? refMarkdown(ref, res.short) : ref.human);
  const tail = trailingCredit(ref, res, opts);
  const lines = body(res, opts, (n) => `<sup>${n}</sup>`).map(escapeLine);
  const notice = [
    opts.includeCopyright && res.attribution ? res.attribution : "",
    opts.includeCopyright && res.link ? `[${res.link.text}](${res.link.url})` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (opts.format === "inline") {
    let out = head ? head + " " : "";
    out += "“" + lines.join(" ") + "”";
    if (tail) out += " " + tail;
    if (notice) out += ` — <small>${notice}</small>`;
    return out;
  }
  const out: string[] = [];
  if (opts.format === "callout") out.push(`> [!quote]${head ? " " + head : ""}`);
  else if (head) out.push(`> **${head}**`);
  for (const l of lines) out.push(`> ${l}`);
  if (tail) out[out.length - 1] += " " + tail;
  if (notice) out.push(">", `> <small>${notice}</small>`);
  return out.join("\n");
}

// A line of scripture must not turn into Markdown: a heading, a list, a
// quote, a table… Escape the character that would start one.
function escapeLine(l: string): string {
  return l.replace(/^(\s*)([#>*+\-|]|\d+[.)])/, (_m, sp, c) => `${sp}\\${c}`);
}

// Plain text (an on-page text box in a notebook): superscript verse numbers.
export function formatPassagePlain(ref: BibleRef, res: PassageResult, opts: BibleFormatOpts): string {
  const head = headLabel(ref, res, opts);
  const tail = trailingCredit(ref, res, opts);
  const lines = body(res, opts, (n) => n.split(":").map((x) => supDigits(Number(x))).join(":") + " ");
  let out = head ? head + "\n" : "";
  out += lines.join("\n");
  if (tail) out += " " + tail;
  if (opts.includeCopyright && res.attribution) out += `\n— ${res.attribution}${res.link ? " " + res.link.url : ""}`;
  return out;
}
