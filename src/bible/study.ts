// A Bible verse study in a notebook (v0.52): the passage to read, then a
// one-page study sheet ("versestudy", drawn in templates.ts) with the date and
// the reference filled in. The sheet follows the Quiet Time method of "Every
// Man a Warrior" (Lonnie Berger); the page itself is InkPages' own.
import { BibleRef } from "./data";
import { PassageResult } from "./providers";
import { BibleFormatOpts, formatPassagePlain } from "./format";
import { refLinks } from "./logos";
import { DEFAULT_RULE, Page, TemplateId, TextBox, uid } from "../model";
import { studyLayout } from "../templates";

export interface Study {
  ref?: BibleRef; // none: an empty sheet
  res?: PassageResult; // none: the sheet without the text to read
}
export type MakePage = (template: TemplateId) => Page;

const INK = "#111111";
const today = () =>
  new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

// Type the date and the reference on a study sheet's header lines.
export function fillStudySheet(p: Page, ref = "", date = today()) {
  const { head } = studyLayout(p.w, p.h);
  const field = (at: { x: number; w: number }, text: string): TextBox => {
    // a long reference gets smaller letters rather than a second line
    const size = Math.max(10, Math.round(Math.min(head.size * 1.1, (at.w / Math.max(1, text.length)) * 1.75)));
    return { id: uid(), x: at.x, y: Math.round(head.y - size * 1.3), w: at.w, size, color: INK, text, serif: false };
  };
  p.texts = [...(p.texts || []), field(head.date, date)];
  if (ref) {
    p.texts.push(field(head.passage, ref));
    p.passage = ref;
    p.title = `Study: ${ref}`;
  }
}

// The passage a new sheet at `at` goes with: that of the page before it, if
// that belongs to a study (sheets added one after the other keep it).
export const passageBefore = (pages: Page[], at: number): string => pages[at - 1]?.passage || "";

// The pages of a study, in order.
export function studyPages(s: Study, make: MakePage, opts: BibleFormatOpts): Page[] {
  const out = s.ref && s.res ? passagePages(s.ref, s.res, make, opts) : [];
  const sheet = make("versestudy");
  fillStudySheet(sheet, s.ref?.human);
  return [...out, sheet];
}

export function studyName(ref?: BibleRef): string {
  if (ref) return `${ref.human.replace(/:/g, ".").slice(0, 80)} study`;
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `Bible study ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// ---- the passage, on as many pages as it needs ------------------------------
type Fits = (text: string) => boolean;

// Lines `text` takes in a box `w` wide.
function lineCount(ctx: CanvasRenderingContext2D, text: string, w: number): number {
  let n = 0;
  for (const para of text.split("\n")) {
    n++;
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(t).width > w) {
        n++;
        line = word;
      } else line = t;
    }
  }
  return n;
}

// The longest start of `text` that fits, cut between two words or lines.
function cut(text: string, fits: Fits): [string, string] {
  if (fits(text)) return [text, ""];
  const stops: number[] = [];
  for (let i = 1; i < text.length; i++) if (text[i] === " " || text[i] === "\n") stops.push(i);
  let lo = 0,
    hi = stops.length; // stops[lo - 1] fits, stops[hi] doesn't
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fits(text.slice(0, stops[mid]))) lo = mid + 1;
    else hi = mid;
  }
  // (always at least one word, so this ends)
  let at = stops[Math.max(0, lo - 1)] ?? text.length;
  // a verse number stays with its first word
  const tail = /[ \n][⁰¹²³⁴⁵⁶⁷⁸⁹:]+$/.exec(text.slice(0, at));
  if (tail && tail.index > 0) at = tail.index;
  return [text.slice(0, at), text.slice(at).trimStart()];
}

function passagePages(ref: BibleRef, res: PassageResult, make: MakePage, opts: BibleFormatOpts): Page[] {
  const ctx = createEl("canvas").getContext("2d");
  if (!ctx) return [];
  const out: Page[] = [];
  let rest = formatPassagePlain(ref, res, { ...opts, includeRef: false, includeTranslation: false, includeCopyright: false });
  const notice =
    opts.includeCopyright && res.attribution ? res.attribution + (res.link ? ` ${res.link.url}` : "") : "";
  while (rest) {
    const p = make("blank");
    const u = studyLayout(p.w, p.h).u;
    const m = Math.round(p.w * 0.075);
    const w = p.w - 2 * m;
    const texts: TextBox[] = [];
    const add = (y: number, size: number, text: string, more: Partial<TextBox> = {}) =>
      texts.push({ id: uid(), x: m, y: Math.round(y), w, size: Math.round(size), color: INK, text, serif: true, ...more });
    let y = m;
    if (!out.length) {
      // the reference: links that open Logos, one under the other, or a heading
      if (opts.logosLinks)
        for (const l of refLinks(ref, res.short)) {
          add(y, 32 * u, `${l.text} (${res.short})`, { link: l.url });
          y += 66 * u;
        }
      else {
        add(y, 40 * u, `${ref.human} (${res.short})`, { bold: true });
        y += 66 * u;
      }
    } else {
      add(y, 26 * u, `${ref.human} (${res.short}), continued`, { color: "#555555", serif: false });
      y += 54 * u;
    }
    y += 16 * u;

    const size = Math.round(34 * u);
    const lh = size * 1.7; // room to underline and to write between the lines
    ctx.font = `${size}px Georgia, serif`;
    // the notice's lines, at the foot of the last page
    const foot = p.h - m;
    const small = Math.round(18 * u);
    // (other devices' letters are a little wider: leave some room)
    const height = (t: string) => lineCount(ctx, t, w * 0.96) * lh;
    ctx.font = `${small}px sans-serif`;
    const noticeH = notice ? lineCount(ctx, notice, w * 0.96) * small * 1.32 : 0;
    ctx.font = `${size}px Georgia, serif`;
    const room = foot - noticeH - 20 * u - y;
    const [here, next] = cut(rest, (t) => height(t) <= room);
    add(y, size, here, { spacing: 1.7 });
    rest = next;
    if (notice) add(foot - noticeH, small, notice, { serif: false, color: "#555555" });

    // a short passage: lines for notes under it
    const from = Math.round(y + height(here) + 40 * u);
    const free = Math.round(foot - noticeH - 30 * u - from);
    if (!rest && free > p.h * 0.2)
      p.areas = [
        {
          id: uid(),
          x: m,
          y: from,
          w,
          h: free,
          rule: { ...DEFAULT_RULE, lines: Math.max(3, Math.round(free / (58 * u))), margin: 0, marginLine: false },
        },
      ];
    p.texts = texts;
    p.passage = ref.human;
    p.title = out.length ? `${ref.human} (${out.length + 1})` : ref.human;
    out.push(p);
  }
  return out;
}
