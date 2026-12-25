// A Bible verse study in a notebook (v0.52): the passage to read, then a page
// to study it on, of the kind chosen (STUDY_CHOICES in templates.ts), with the
// date and the reference filled in. A short passage is printed at the top of the
// study page itself instead.
import { BibleRef } from "./data";
import { PassageResult } from "./providers";
import { BibleFormatOpts, formatPassagePlain } from "./format";
import { refLinks } from "./logos";
import { DEFAULT_RULE, Page, TemplateId, TextBox, uid } from "../model";
import { STUDY_CHOICES, STUDY_SHEETS, isStudyPage, studyHead, studyLayout } from "../templates";

export interface Study {
  ref?: BibleRef; // none: an empty sheet
  res?: PassageResult; // none: the sheet without the text to read
  template: TemplateId; // the study page
}
export type MakePage = (template: TemplateId) => Page;

const INK = "#111111";
const today = () =>
  new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

export const studyTemplate = (id?: string): TemplateId => STUDY_CHOICES.find(([t]) => t === id)?.[0] || "versestudy";

// Type the date and the reference at the top of a study page.
// (`label`: the reference as it is to read there.)
export function fillStudySheet(p: Page, ref = "", date = today(), label = ref) {
  const head = studyHead(p.template, p.w, p.h);
  const field = (at: { x: number; w: number; right?: boolean }, text: string): TextBox => {
    // a long reference gets smaller letters rather than a second line
    const size = Math.max(10, Math.round(Math.min(head.size * 1.1, (at.w / Math.max(1, text.length)) * 1.75)));
    const box: TextBox = { id: uid(), x: at.x, y: Math.round(head.y - size * 1.3), w: at.w, size, color: INK, text, serif: false };
    if (at.right) box.align = "right";
    return box;
  };
  p.texts = [...(p.texts || []), field(head.date, date)];
  p.passage = ref;
  if (ref) {
    p.texts.push(field(head.passage, label));
    p.title = `Study: ${ref}`;
  }
}

// The study a new page at `at` goes on with: that of the page before it, if
// that belongs to one (pages added one after the other keep it). Its kind of
// page is that of the study's last page so far.
export function studyBefore(pages: Page[], at: number): { passage: string; template: TemplateId } | null {
  const p = pages[at - 1];
  if (!p) return null;
  const sheet = (q?: Page) => isStudyPage(q?.template);
  if (p.passage === undefined) return p.template && STUDY_SHEETS.includes(p.template) ? { passage: "", template: p.template } : null;
  const same = (q?: Page) => q?.passage === p.passage;
  for (let i = at - 1; same(pages[i]); i--) if (sheet(pages[i])) return { passage: p.passage, template: pages[i].template || "lined" };
  // on the text to read: the study page comes after it
  for (let i = at; same(pages[i]); i++) if (sheet(pages[i])) return { passage: p.passage, template: pages[i].template || "lined" };
  return { passage: p.passage, template: "versestudy" };
}

// The last page of the study page `i` is in (`textOnly`: of its text to read),
// so that a page added there doesn't split the passage. Page `i` otherwise.
export function studyEnd(pages: Page[], i: number, textOnly: boolean): number {
  const p = pages[i];
  if (!p?.passage || (textOnly && p.template !== "blank")) return i;
  while (pages[i + 1]?.passage === p.passage && (!textOnly || pages[i + 1].template === "blank")) i++;
  return i;
}

// The pages of a study, in order.
export function studyPages(s: Study, make: MakePage, opts: BibleFormatOpts): Page[] {
  const sheet = make(s.template);
  if (s.ref && s.res && verseOnSheet(sheet, s.ref, s.res, opts)) {
    // (its translation too: some publishers require it beside the text)
    fillStudySheet(sheet, s.ref.human, today(), opts.logosLinks ? s.ref.human : `${s.ref.human} (${s.res.short})`);
    return [sheet];
  }
  const out = s.ref && s.res ? passagePages(s.ref, s.res, make, opts) : [];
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

const passageText = (ref: BibleRef, res: PassageResult, opts: BibleFormatOpts) =>
  formatPassagePlain(ref, res, { ...opts, includeRef: false, includeTranslation: false, includeCopyright: false });
const noticeText = (res: PassageResult, opts: BibleFormatOpts) =>
  opts.includeCopyright && res.attribution ? res.attribution + (res.link ? ` ${res.link.url}` : "") : "";

// Print the passage at the top of a study page, if it takes less than a third of
// the page there.
function verseOnSheet(p: Page, ref: BibleRef, res: PassageResult, opts: BibleFormatOpts): boolean {
  const ctx = createEl("canvas").getContext("2d");
  if (!ctx) return false;
  const { u, m } = studyLayout(p.w, p.h);
  const head = studyHead(p.template, p.w, p.h);
  const w = p.w - 2 * m;
  const texts: TextBox[] = [];
  // under the date and the reference (on Cornell notes: under their header)
  const from = p.template === "cornell2" ? Math.round(p.h * 0.1) + 14 * u : head.y + 24 * u;
  let y = from;
  const add = (size: number, text: string, more: Partial<TextBox>) =>
    texts.push({ id: uid(), x: m, y: Math.round(y), w, size, color: INK, text, ...more });
  if (opts.logosLinks)
    for (const l of refLinks(ref, res.short)) {
      add(Math.round(26 * u), `${l.text} (${res.short})`, { serif: true, link: l.url });
      y += 56 * u;
    }
  const size = Math.round(30 * u);
  const text = passageText(ref, res, opts);
  // (other devices' letters are a little wider: leave some room)
  ctx.font = `${size}px Georgia, serif`;
  add(size, text, { serif: true, spacing: 1.55 });
  y += lineCount(ctx, text, w * 0.96) * size * 1.55 + 10 * u;
  const notice = noticeText(res, opts);
  if (notice) {
    const small = Math.round(18 * u);
    ctx.font = `${small}px sans-serif`;
    add(small, notice, { serif: false, color: "#555555" });
    y += lineCount(ctx, notice, w * 0.96) * small * 1.32 + 6 * u;
  }
  y += 10 * u;
  if (y - from >= p.h / 3) return false;
  p.texts = [...(p.texts || []), ...texts];
  p.sheetTop = Math.round(y);
  return true;
}

function passagePages(ref: BibleRef, res: PassageResult, make: MakePage, opts: BibleFormatOpts): Page[] {
  const ctx = createEl("canvas").getContext("2d");
  if (!ctx) return [];
  const out: Page[] = [];
  let rest = passageText(ref, res, opts);
  const notice = noticeText(res, opts);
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
