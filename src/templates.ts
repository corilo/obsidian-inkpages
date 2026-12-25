// Template page geometry. A single source of truth that both the on-screen
// canvas renderer and the PDF exporter consume, so what you see matches what
// you export.

import { TemplateId, RuleSpec, RuleStyle, Page } from "./model";

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  dash?: number[];
}
export interface Dot {
  x: number;
  y: number;
  r: number;
  color: string;
}
// A printed label (day names, hours, "Notes"…). y is the text baseline.
export interface GText {
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
}
export interface Geometry {
  bg: string; // page background colour
  lines: Line[];
  dots: Dot[];
  texts: GText[];
}

const GREY = "#c7c7c7";
const BLUE = "#b9cbe0";
const RED = "#e6b0b0";

// Where things are on the Bible verse study sheet. `u`: 1 on an A4 page, so
// the same sheet fits every size, upright or lying.
export function studyLayout(w: number, h: number) {
  const u = Math.min(w / 1240, h / 1754);
  const m = Math.round(w * 0.055);
  const size = Math.round(26 * u);
  const y = Math.round(m + 40 * u); // the line to write the date and passage on
  const x2 = m + Math.round((w - 2 * m) * 0.36);
  const dateX = m + Math.round(74 * u);
  const passX = x2 + Math.round(178 * u);
  return {
    u,
    m,
    side: Math.round(322 * u), // width of the questions column
    head: {
      y,
      size,
      x2,
      date: { x: dateX, w: x2 - dateX - Math.round(24 * u) },
      passage: { x: passX, w: w - m - passX },
    },
  };
}

// The Bible study sheets made of blocks, one under the other: a title and
// what to ask on the left, lines to write on beside them. `share`: how much of
// the page a block gets.
interface StudyBlock {
  title: string;
  ask: string[];
  share: number;
}
const STUDY_BLOCKS: Partial<Record<TemplateId, StudyBlock[]>> = {
  soap: [
    { title: "Scripture", ask: ["The verse, written out"], share: 5 },
    { title: "Observation", ask: ["What does it say?", "Who, what, when, where?", "What stands out?"], share: 9 },
    { title: "Application", ask: ["What does it mean for me?", "What will I do about it?"], share: 8 },
    { title: "Prayer", ask: ["Thank God, and ask for", "help to live it"], share: 6 },
  ],
  hear: [
    { title: "Highlight", ask: ["The verse that stands out"], share: 5 },
    { title: "Explain", ask: ["What does it mean?", "Who wrote it, to whom?", "How does it fit in here?"], share: 9 },
    { title: "Apply", ask: ["What does it say to me?", "What would it look like", "today?"], share: 8 },
    { title: "Respond", ask: ["My prayer, or the step", "I will take"], share: 6 },
  ],
  inductive: [
    {
      title: "Observe",
      ask: ["What does it say?", "", "Who speaks, and to whom?", "When and where?", "Words that come back", "Contrasts and lists"],
      share: 11,
    },
    {
      title: "Interpret",
      ask: ["What does it mean?", "", "For its first readers", "About God", "Other passages on this"],
      share: 9,
    },
    { title: "Apply", ask: ["What do I do with it?", "", "To believe, to change,", "to do this week"], share: 8 },
  ],
  swedish: [
    { title: "Light bulb", ask: ["What stands out to me?"], share: 7 },
    { title: "Question mark", ask: ["What is hard to", "understand?", "What would I ask?"], share: 7 },
    { title: "Arrow", ask: ["What does it change", "in my life?"], share: 7 },
    { title: "Speech bubble", ask: ["Who could I tell", "about this?"], share: 7 },
  ],
  versemap: [
    { title: "The verse", ask: ["Write it out and circle", "the key words"], share: 4 },
    { title: "Other translations", ask: ["What do they say", "differently?"], share: 5 },
    { title: "Key words", ask: ["Their meaning, and the", "Hebrew or Greek"], share: 6 },
    { title: "Context", ask: ["Who, to whom, when?", "What is before and after?"], share: 5 },
    { title: "Cross references", ask: ["Where else is it said?"], share: 4 },
    { title: "Main idea", ask: ["In a sentence, and what", "it means for me"], share: 5 },
  ],
};

// Where the date and the passage are written on a page of a Bible study.
export function studyHead(id: TemplateId | undefined, w: number, h: number) {
  const { u, m, head } = studyLayout(w, h);
  if (id === "cornell2") {
    // (that header isn't scaled with the page)
    const x = Math.round(w * 0.69) + 72;
    const y = Math.round(h * 0.1) - 42;
    return { y, size: 24, passage: { x: m + 86, w: Math.round(w * 0.66) - m - 86 }, date: { x, w: w - m - x } };
  }
  if (id === "lined") {
    // above the first line
    const y = m + Math.round(20 * u);
    const x = Math.round(w * 0.13);
    const half = Math.round((w - m - x) / 2);
    return { y, size: head.size, passage: { x, w: half }, date: { x: x + half, w: half, right: true } };
  }
  return head;
}

export function templateGeometry(
  id: TemplateId,
  w: number,
  h: number,
  look: Pick<Page, "sheetTop" | "emaw"> = { emaw: 2 }
): Geometry {
  const g: Geometry = { bg: "#ffffff", lines: [], dots: [], texts: [] };
  const margin = Math.round(w * 0.055);
  const LABEL = "#8a8a8a";
  const seg = (x1: number, y1: number, x2: number, y2: number, color = GREY, width = 1.5, dash?: number[]) =>
    g.lines.push({ x1, y1, x2, y2, color, width, dash });
  const rect = (x: number, y: number, rw: number, rh: number, color = GREY, width = 1.5) => {
    seg(x, y, x + rw, y, color, width);
    seg(x, y + rh, x + rw, y + rh, color, width);
    seg(x, y, x, y + rh, color, width);
    seg(x + rw, y, x + rw, y + rh, color, width);
  };
  const label = (x: number, y: number, text: string, size = 24, align: GText["align"] = "left", bold = false) =>
    g.texts.push({ x, y, text, size, color: LABEL, align, bold });
  const checkbox = (x: number, cy: number, sz: number) => rect(x, cy - sz / 2, sz, sz, "#9a9a9a", 1.5);

  const hline = (y: number, color = BLUE, width = 1.5) =>
    g.lines.push({ x1: margin, y1: y, x2: w - margin, y2: y, color, width });
  const vline = (x: number, color = GREY, width = 1.5, y1 = 0, y2 = h) =>
    g.lines.push({ x1: x, y1, x2: x, y2, color, width });

  switch (id) {
    case "blank":
      break;

    case "lined": {
      const gap = Math.round(h / 26);
      const top = look.sheetTop ?? margin;
      if (look.sheetTop) seg(margin, top, w - margin, top, "#8a8a8a", 2); // under the verse
      for (let y = top + gap; y <= h - margin; y += gap) hline(y);
      // left margin rule
      vline(Math.round(w * 0.11), RED, 1.5, top, h - margin);
      break;
    }

    case "narrow": {
      const gap = Math.round(h / 40);
      for (let y = margin + gap; y <= h - margin; y += gap) hline(y);
      vline(Math.round(w * 0.11), RED, 1.5, margin, h - margin);
      break;
    }

    case "grid": {
      const step = Math.round(w / 22);
      for (let x = margin; x <= w - margin; x += step)
        vline(x, GREY, 1, margin, h - margin);
      for (let y = margin; y <= h - margin; y += step)
        g.lines.push({ x1: margin, y1: y, x2: w - margin, y2: y, color: GREY, width: 1 });
      break;
    }

    case "dotted": {
      const step = Math.round(w / 22);
      for (let x = margin; x <= w - margin; x += step)
        for (let y = margin; y <= h - margin; y += step)
          g.dots.push({ x, y, r: 2.2, color: "#b5b5b5" });
      break;
    }

    case "cornell": {
      const cueX = Math.round(w * 0.3);
      const summaryY = Math.round(h * 0.82);
      const top = margin;
      // header rule
      hline(Math.round(h * 0.07), GREY, 1.5);
      // cue column divider
      vline(cueX, GREY, 1.5, Math.round(h * 0.07), summaryY);
      // summary divider
      g.lines.push({
        x1: margin,
        y1: summaryY,
        x2: w - margin,
        y2: summaryY,
        color: GREY,
        width: 1.5,
      });
      // faint note lines in the notes area
      const gap = Math.round(h / 26);
      for (let y = Math.round(h * 0.07) + gap; y < summaryY; y += gap)
        g.lines.push({
          x1: cueX,
          y1: y,
          x2: w - margin,
          y2: y,
          color: "#e2e2e2",
          width: 1,
        });
      void top;
      break;
    }

    case "music": {
      const staffGap = Math.round(h / 60);
      const groupGap = staffGap * 3;
      let y = margin + groupGap;
      while (y + staffGap * 4 <= h - margin) {
        for (let i = 0; i < 5; i++)
          g.lines.push({
            x1: margin,
            y1: y + i * staffGap,
            x2: w - margin,
            y2: y + i * staffGap,
            color: GREY,
            width: 1,
          });
        y += staffGap * 4 + groupGap;
      }
      break;
    }

    case "todo": {
      const top = Math.round(h * 0.085);
      label(margin, top - 18, "To-do", 34, "left", true);
      seg(margin, top, w - margin, top, "#9a9a9a", 2);
      const gap = Math.round(h / 24);
      const box = Math.round(gap * 0.42);
      for (let y = top + gap; y <= h - margin; y += gap) {
        checkbox(margin + 6, y - gap / 2 + 4, box);
        seg(margin + box + 24, y, w - margin, y, BLUE, 1.5);
      }
      break;
    }

    case "daily": {
      const top = Math.round(h * 0.085);
      label(margin, top - 18, "Date", 30, "left", true);
      seg(margin + 90, top - 14, Math.round(w * 0.5), top - 14, "#b0b0b0", 1.5);
      seg(margin, top, w - margin, top, "#9a9a9a", 2);
      const split = Math.round(w * 0.6);
      const timeCol = margin + 86;
      const hours = 16; // 6:00 .. 21:00
      const rowH = (h - margin - top) / hours;
      seg(timeCol, top, timeCol, h - margin, GREY, 1.5);
      seg(split, top, split, h - margin, GREY, 1.5);
      for (let i = 0; i <= hours; i++) {
        const y = Math.round(top + i * rowH);
        seg(margin, y, split, y, i === 0 || i === hours ? "#9a9a9a" : GREY, i === 0 ? 2 : 1.2);
        if (i < hours) {
          label(margin + 4, y + 30, `${6 + i}:00`, 22);
          // half-hour tick
          seg(timeCol, Math.round(y + rowH / 2), split, Math.round(y + rowH / 2), "#ececec", 1, [4, 8]);
        }
      }
      // right column: priorities + notes
      const rx = split + 24;
      label(rx, top + 42, "Priorities", 26, "left", true);
      const pg = Math.round(rowH);
      let y = top + 42 + pg;
      for (let i = 0; i < 5; i++, y += pg) {
        checkbox(rx, y - pg / 2 + 6, Math.round(pg * 0.4));
        seg(rx + Math.round(pg * 0.4) + 14, y, w - margin, y, BLUE, 1.2);
      }
      y += Math.round(pg * 0.6);
      label(rx, y, "Notes", 26, "left", true);
      for (y += pg; y <= h - margin; y += pg) seg(rx, y, w - margin, y, BLUE, 1.2);
      break;
    }

    case "weekly": {
      const top = Math.round(h * 0.085);
      label(margin, top - 18, "Week of", 30, "left", true);
      seg(margin + 120, top - 14, Math.round(w * 0.55), top - 14, "#b0b0b0", 1.5);
      const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Notes"];
      const gx = 18;
      const cw = (w - 2 * margin - gx) / 2;
      const ch = (h - margin - top - 12 - 3 * gx) / 4;
      days.forEach((d, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = margin + col * (cw + gx);
        const y = top + 12 + row * (ch + gx);
        rect(x, y, cw, ch, "#9a9a9a", 1.5);
        label(x + 14, y + 34, d, 24, "left", true);
        const lg = Math.round(h / 30);
        for (let ly = y + 48 + lg; ly < y + ch - 8; ly += lg)
          seg(x + 14, ly, x + cw - 14, ly, "#e2e2e2", 1);
      });
      break;
    }

    case "monthly": {
      const top = Math.round(h * 0.1);
      label(margin, top - 30, "Month", 34, "left", true);
      seg(margin + 120, top - 26, Math.round(w * 0.6), top - 26, "#b0b0b0", 1.5);
      const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const cw = (w - 2 * margin) / 7;
      const headH = 44;
      names.forEach((n, i) => label(margin + i * cw + cw / 2, top + 30, n, 22, "center", true));
      const gy = top + headH;
      const rows = 6;
      const ch = (h * 0.78 - gy) / rows;
      for (let r = 0; r <= rows; r++) seg(margin, gy + r * ch, w - margin, gy + r * ch, "#9a9a9a", r === 0 ? 2 : 1.3);
      for (let c = 0; c <= 7; c++) seg(margin + c * cw, gy, margin + c * cw, gy + rows * ch, "#9a9a9a", 1.3);
      // notes area under the calendar
      const ny = gy + rows * ch + 56;
      label(margin, ny, "Notes", 26, "left", true);
      const lg = Math.round(h / 28);
      for (let y = ny + lg; y <= h - margin; y += lg) hline(y);
      break;
    }

    case "practice": {
      // ascender / dashed midline / baseline / faint descender, repeated
      const G = Math.round(h / 13.5);
      for (let y = margin + 20; y + G <= h - margin; y += G + Math.round(G * 0.22)) {
        seg(margin, y, w - margin, y, "#9a9a9a", 1.3);
        seg(margin, y + G * 0.36, w - margin, y + G * 0.36, "#8fb0d6", 1.3, [12, 10]);
        seg(margin, y + G * 0.72, w - margin, y + G * 0.72, "#5f7fa6", 2);
        seg(margin, y + G, w - margin, y + G, "#e2c4c4", 1, [3, 7]);
      }
      break;
    }

    case "isometric": {
      const a = Math.round(w / 24); // triangle side
      const dx = a * Math.cos(Math.PI / 6); // spacing of vertical lines
      const box = { x0: margin, y0: margin, x1: w - margin, y1: h - margin };
      const col = "#d0d0d0";
      for (let x = margin; x <= w - margin + 0.1; x += dx) seg(x, margin, x, h - margin, col, 1);
      const t = Math.tan(Math.PI / 6);
      const span = (w - 2 * margin) * t;
      for (let c = margin - span - a; c <= h - margin + span + a; c += a) {
        // through (margin, c) with slopes +30° and -30°
        const up = clipLine(margin, c, w - margin, c + span, box);
        if (up) seg(up[0], up[1], up[2], up[3], col, 1);
        const dn = clipLine(margin, c, w - margin, c - span, box);
        if (dn) seg(dn[0], dn[1], dn[2], dn[3], col, 1);
      }
      break;
    }

    case "graph": {
      const minor = Math.round((w / 210) * 2 * 100) / 100; // 2 mm
      const n = Math.floor((w - 2 * margin) / minor);
      const m = Math.floor((h - 2 * margin) / minor);
      const x1 = margin + n * minor;
      const y1 = margin + m * minor;
      for (let i = 0; i <= n; i++) {
        const major = i % 5 === 0;
        seg(margin + i * minor, margin, margin + i * minor, y1, major ? "#b3b3b3" : "#dcdcdc", major ? 1.4 : 0.9);
      }
      for (let j = 0; j <= m; j++) {
        const major = j % 5 === 0;
        seg(margin, margin + j * minor, x1, margin + j * minor, major ? "#b3b3b3" : "#dcdcdc", major ? 1.4 : 0.9);
      }
      break;
    }

    case "semilog": {
      // linear x (10 major divisions), logarithmic y (3 decades)
      const left = margin + 40;
      const right = w - margin;
      const top = margin;
      const bottom = h - margin;
      const decades = 3;
      const dh = (bottom - top) / decades;
      for (let d = 0; d < decades; d++) {
        const base = bottom - d * dh;
        for (let k = 1; k <= 9; k++) {
          const y = base - Math.log10(k) * dh;
          seg(left, y, right, y, k === 1 ? "#9a9a9a" : "#cfcfcf", k === 1 ? 1.5 : 1);
        }
        label(left - 8, base + 8, String(10 ** d), 18, "right");
      }
      seg(left, top, right, top, "#a8a8a8", 1.4);
      label(left - 8, top + 8, String(10 ** decades), 18, "right");
      const cols = 20;
      for (let i = 0; i <= cols; i++) {
        const x = left + ((right - left) * i) / cols;
        seg(x, top, x, bottom, i % 2 === 0 ? "#9a9a9a" : "#cfcfcf", i % 2 === 0 ? 1.4 : 1);
      }
      break;
    }

    case "storyboard": {
      const cols = 2;
      const rows = 3;
      const gx = 36;
      const fw = (w - 2 * margin - gx) / cols;
      const cellH = (h - 2 * margin) / rows;
      const fh = Math.min(fw * 9 / 16, cellH - 120);
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const x = margin + c * (fw + gx);
          const y = margin + r * cellH;
          rect(x, y, fw, fh, "#8a8a8a", 2);
          label(x + 10, y + fh + 32, String(r * cols + c + 1), 22, "left", true);
          for (let k = 1; k <= 2; k++) {
            const ly = y + fh + 18 + k * 40;
            seg(x + 44, ly, x + fw, ly, BLUE, 1.2);
          }
        }
      break;
    }

    case "cornell2": {
      // Cornell with a labelled header (topic/date), lined notes and summary
      const head = Math.round(h * 0.1);
      label(margin, head - 46, "Topic", 24, "left", true);
      seg(margin + 80, head - 42, Math.round(w * 0.66), head - 42, "#b0b0b0", 1.3);
      label(Math.round(w * 0.69), head - 46, "Date", 24, "left", true);
      seg(Math.round(w * 0.69) + 66, head - 42, w - margin, head - 42, "#b0b0b0", 1.3);
      seg(margin, head, w - margin, head, "#9a9a9a", 2);
      const top = look.sheetTop ?? head; // (the verse between the two)
      if (top > head) seg(margin, top, w - margin, top, "#9a9a9a", 2);
      const cueX = Math.round(w * 0.3);
      const summaryY = Math.round(h * 0.8);
      seg(cueX, top, cueX, summaryY, "#9a9a9a", 1.5);
      seg(margin, summaryY, w - margin, summaryY, "#9a9a9a", 2);
      label(margin + 4, top + 34, "Cues", 22, "left", true);
      label(margin + 4, summaryY + 34, "Summary", 22, "left", true);
      const gap = Math.round(h / 28);
      for (let y = top + gap; y < summaryY - 6; y += gap) seg(cueX + 12, y, w - margin, y, "#dde6f0", 1.2);
      for (let y = summaryY + 34 + gap; y <= h - margin; y += gap) seg(margin, y, w - margin, y, "#dde6f0", 1.2);
      break;
    }

    case "versestudy":
    case "soap":
    case "hear":
    case "inductive":
    case "swedish":
    case "versemap": {
      // Bible verse study, after the Quiet Time method of Every Man a Warrior:
      // questions to ask on the left; themes, best verse and prayer to write
      const { u, m, side, head } = studyLayout(w, h);
      const INK = "#444444";
      const RULE = "#b4c2d2";
      const FRAME = "#8a8a8a";
      const say = (x: number, y: number, text: string, size: number, bold = false) =>
        g.texts.push({ x, y, text, size: Math.round(size * u), color: INK, align: "left", bold });
      say(m, head.y - 6 * u, "Date", 26, true);
      seg(head.date.x, head.y, head.date.x + head.date.w, head.y, FRAME, 1.5);
      say(head.x2, head.y - 6 * u, "Passage read", 26, true);
      seg(head.passage.x, head.y, head.passage.x + head.passage.w, head.y, FRAME, 1.5);

      const top = look.sheetTop ?? head.y + 34 * u;
      const bottom = h - m;
      if (look.sheetTop) seg(m, top, w - m, top, FRAME, 2); // under the verse
      const x = m + side + 26 * u; // the writing column
      // lines of 9 mm, as many as the page has room for
      const gap = Math.max(54 * u, (bottom - top) / 30);
      const n = Math.floor((bottom - top) / gap);
      const blocks = STUDY_BLOCKS[id];
      if (blocks) {
        const all = blocks.reduce((s, b) => s + b.share, 0);
        const unit = (bottom - top) / n;
        let done = 0;
        blocks.forEach((b, i) => {
          const from = Math.round((done / all) * n);
          const to = Math.round(((done += b.share) / all) * n);
          const y0 = top + from * unit;
          if (i) seg(m, y0, w - m, y0, FRAME, 2);
          say(m, y0 + 34 * u, b.title, 27, true);
          // (closer together in a low block, under a verse)
          const step = Math.min(40, ((to - from) * unit) / u / (b.ask.length + 1) - 4);
          b.ask.forEach((l, k) => l && say(m, y0 + (34 + step * (k + 1) + (b.ask[1] === "" && k > 1 ? -18 : 0)) * u, l, 22));
          for (let r = from + 1; r < to; r++) seg(x, Math.round(top + r * unit), w - m, Math.round(top + r * unit), RULE, 1.3);
        });
        seg(m + side, top, m + side, bottom, FRAME, 1.5);
        break;
      }
      const themes = Math.max(3, Math.round(n * 0.15));
      const block = (y0: number, y1: number, title: string, hint: string) => {
        say(x, y0 + 32 * u, title, 25, true);
        if (hint) g.texts.push({ x: w - m, y: y0 + 32 * u, text: hint, size: Math.round(20 * u), color: LABEL, align: "right" });
        for (let y = y0 + 32 * u + gap; y <= y1 - 14 * u; y += gap) seg(x, Math.round(y), w - m, Math.round(y), RULE, 1.3);
      };
      const y1 = top + (themes + 1.2) * gap;
      // two lines to pray on (before v0.54: a quarter of the page)
      const y2 = look.emaw ? bottom - 2 * gap - 10 * u : bottom - Math.max(5, Math.round(n * 0.24)) * gap;
      block(top, y1, "Major themes", "");
      seg(x, y1, w - m, y1, FRAME, 2);
      block(y1, y2, "Best verse and my thoughts", "write the verse, then what it says to you");
      seg(m, y2, w - m, y2, FRAME, 2);

      // the questions, spread over the height of the first two blocks
      const ask: [string, string[]][] = [
        ["Is there…", ["a command to obey?", "a promise to claim?", "a sin to avoid?", "something to apply?", "something new about God?"]],
        ["Ask the text", ["Who? What? When?", "Where? Why?"]],
        ["Emphasize", ["Read it again, stressing", "a different word"]],
        ["Rewrite", ["Say it in my own words"]],
      ];
      const rows = ask.reduce((s, [, l]) => s + l.length + 2.1, 0);
      const step = Math.min(46 * u, (y2 - top - 30 * u) / rows);
      const air = Math.max(0, (y2 - top - 30 * u - rows * step) / ask.length);
      let y = top + 32 * u;
      for (const [title, lines] of ask) {
        say(m, y, title, 25, true);
        for (const l of lines) say(m, (y += step), l, 22);
        y += step * 2.1 + air;
      }
      seg(m + side, top, m + side, y2, FRAME, 1.5);
      if (look.emaw) {
        say(m, y2 + 38 * u, "My prayer", 25, true);
        say(m, y2 + 78 * u, "Worship, admit my sin, ask", 22);
        for (const k of [1, 2]) seg(x, Math.round(y2 + k * gap), w - m, Math.round(y2 + k * gap), RULE, 1.3);
        break;
      }
      block(y2, bottom + 14 * u, "My prayer", "");
      say(m, y2 + 32 * u, "Talk with God", 25, true);
      ["Worship Him", "Admit my sin", "Requests"].forEach((l, i) => say(m, y2 + 32 * u + (i + 1) * gap, l, 22));
      break;
    }
  }
  return g;
}

export const TEMPLATE_LABELS: Record<TemplateId, string> = {
  blank: "Blank",
  lined: "Lined",
  narrow: "Narrow ruled",
  grid: "Grid",
  dotted: "Dot grid",
  cornell: "Cornell",
  music: "Music staff",
  todo: "To-do checklist",
  daily: "Daily planner",
  weekly: "Weekly planner",
  monthly: "Monthly calendar",
  practice: "Handwriting practice",
  isometric: "Isometric",
  graph: "Graph paper (2 mm)",
  semilog: "Semi-log graph",
  storyboard: "Storyboard",
  cornell2: "Cornell + header",
  versestudy: "EMAW (Every Man a Warrior)",
  soap: "SOAP study",
  hear: "HEAR study",
  inductive: "Inductive study",
  swedish: "Swedish method",
  versemap: "Verse mapping",
  custom: "Custom ruling",
  image: "My template (image)",
};

// The one-page Bible study sheets.
export const STUDY_SHEETS: TemplateId[] = ["versestudy", "soap", "hear", "inductive", "swedish", "versemap"];
// What a Bible verse study can be written on, with what each one is.
export const STUDY_CHOICES: [TemplateId, string][] = [
  ["versestudy", "EMAW: Every Man a Warrior quiet time"],
  ["soap", "SOAP: scripture, observation, application, prayer"],
  ["hear", "HEAR: highlight, explain, apply, respond"],
  ["inductive", "Inductive: observe, interpret, apply"],
  ["swedish", "Swedish: what stands out, questions, change, share"],
  ["versemap", "Verse mapping: words, translations, context"],
  ["cornell2", "Cornell notes: cues, notes, summary"],
  ["lined", "Lined page"],
];

export const isStudyPage = (id?: TemplateId) => STUDY_CHOICES.some(([t]) => t === id);

// Groups for the page menu / gallery.
export const TEMPLATE_GROUPS: { name: string; ids: TemplateId[] }[] = [
  { name: "Lines & grids", ids: ["lined", "narrow", "grid", "dotted", "graph", "isometric", "semilog", "music", "blank"] },
  { name: "Planners", ids: ["todo", "daily", "weekly", "monthly"] },
  { name: "Study & creative", ids: ["cornell", "cornell2", "practice", "storyboard"] },
  { name: "Bible study", ids: STUDY_SHEETS },
];

export const TEMPLATE_ORDER: TemplateId[] = [
  "lined",
  "narrow",
  "grid",
  "dotted",
  "cornell",
  "cornell2",
  ...STUDY_SHEETS,
  "practice",
  "todo",
  "daily",
  "weekly",
  "monthly",
  "graph",
  "isometric",
  "semilog",
  "storyboard",
  "music",
  "blank",
];

// Clip the segment (x1,y1)-(x2,y2) to a box (Liang–Barsky). Null if outside.
export function clipLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  b: { x0: number; y0: number; x1: number; y1: number }
): [number, number, number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - b.x0, b.x1 - x1, y1 - b.y0, b.y1 - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t1 - t0 < 1e-6) return null;
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

export function dashFor(style: RuleStyle): number[] | undefined {
  if (style === "dashed") return [14, 10];
  if (style === "dotted") return [2, 9];
  return undefined;
}

// Spacing (page px) and number of horizontal / vertical lines of a ruling on
// a w × h page. With a line count, the lines are spread evenly so the last
// one sits on the bottom (or right) margin.
export function ruleSpacing(rule: RuleSpec, w: number, h: number) {
  const m = Math.max(0, Math.round(rule.margin || 0));
  const H = Math.max(0, h - 2 * m),
    W = Math.max(0, w - 2 * m);
  let hs = 0,
    nh = 0;
  if (rule.lines != null) {
    nh = Math.max(0, Math.round(rule.lines));
    hs = nh ? H / nh : 0;
  } else if (rule.hSpacing > 0) {
    hs = rule.hSpacing;
    nh = Math.floor(H / hs + 1e-6);
  }
  let vs = 0,
    nv = 0;
  if (rule.square && hs > 0) {
    vs = hs;
    nv = Math.floor(W / vs + 1e-6);
  } else if (rule.cols != null) {
    nv = Math.max(0, Math.round(rule.cols));
    vs = nv ? W / nv : 0;
  } else if (rule.vSpacing > 0) {
    vs = rule.vSpacing;
    nv = Math.floor(W / vs + 1e-6);
  }
  return { hs, vs, nh, nv };
}

// Build geometry for a user-defined ruling.
export function customGeometry(rule: RuleSpec, w: number, h: number): Geometry {
  const g: Geometry = { bg: "#ffffff", lines: [], dots: [], texts: [] };
  const m = Math.max(0, Math.round(rule.margin || 0));
  const dash = dashFor(rule.style);
  const col = rule.color || "#b9cbe0";
  const { hs, vs, nh, nv } = ruleSpacing(rule, w, h);
  for (let i = 1; i <= nh; i++) {
    const y = Math.round(m + i * hs);
    g.lines.push({ x1: m, y1: y, x2: w - m, y2: y, color: col, width: 1.5, dash });
  }
  for (let i = 1; i <= nv; i++) {
    const x = Math.round(m + i * vs);
    g.lines.push({ x1: x, y1: m, x2: x, y2: h - m, color: col, width: 1.2, dash });
  }
  if (rule.marginLine) {
    const mx = Math.round(w * 0.11);
    g.lines.push({ x1: mx, y1: m, x2: mx, y2: h - m, color: RED, width: 1.5 });
  }
  return g;
}

// Geometry for any page, honouring custom rulings and lined areas.
export function geometryForPage(page: Page): Geometry {
  const g =
    page.template === "custom" && page.rule
      ? customGeometry(page.rule, page.w, page.h)
      : templateGeometry(page.template || "blank", page.w, page.h, page);
  if (page.bgColor) g.bg = page.bgColor;
  g.lines.push(...areaLines(page));
  return g;
}

// The lines of a page's lined areas (page pixels).
export function areaLines(page: Page): Line[] {
  const out: Line[] = [];
  for (const a of page.areas || []) out.push(...linesInRect(a.rule, a.x, a.y, a.w, a.h));
  return out;
}
export function linesInRect(rule: RuleSpec, x: number, y: number, w: number, h: number): Line[] {
  const g = customGeometry({ ...rule, margin: 0, marginLine: false }, Math.round(w), Math.round(h));
  return g.lines.map((l) => ({ ...l, x1: l.x1 + x, x2: l.x2 + x, y1: l.y1 + y, y2: l.y2 + y }));
}
export function drawLines(ctx: CanvasRenderingContext2D, lines: Line[]) {
  ctx.save();
  for (const l of lines) {
    ctx.strokeStyle = l.color;
    ctx.lineWidth = l.width;
    ctx.setLineDash(l.dash || []);
    ctx.beginPath();
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
    ctx.stroke();
  }
  ctx.restore();
}
// Draw a page's lined areas onto a canvas in page pixels (for backgrounds
// that don't come from geometryForPage: PDF pages and image templates).
export function drawPageAreas(ctx: CanvasRenderingContext2D, page: Page) {
  if (page.areas?.length) drawLines(ctx, areaLines(page));
}

export function drawGeometryToCanvas(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  w: number,
  h: number
) {
  ctx.save();
  ctx.fillStyle = g.bg;
  ctx.fillRect(0, 0, w, h);
  for (const l of g.lines) {
    ctx.strokeStyle = l.color;
    ctx.lineWidth = l.width;
    ctx.setLineDash(l.dash || []);
    ctx.beginPath();
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const d of g.dots) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textBaseline = "alphabetic";
  for (const t of g.texts) {
    ctx.fillStyle = t.color;
    ctx.font = `${t.bold ? "600 " : ""}${t.size}px sans-serif`;
    ctx.textAlign = t.align || "left";
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.restore();
}

export function drawTemplateToCanvas(
  ctx: CanvasRenderingContext2D,
  id: TemplateId,
  w: number,
  h: number
) {
  drawGeometryToCanvas(ctx, templateGeometry(id, w, h), w, h);
}

export function drawPageTemplateToCanvas(
  ctx: CanvasRenderingContext2D,
  page: Page
) {
  drawGeometryToCanvas(ctx, geometryForPage(page), page.w, page.h);
}
