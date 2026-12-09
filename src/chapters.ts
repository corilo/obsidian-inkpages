// Where you are in the PDF's chapters (v0.31): from its outline (table of
// contents). The chapter level is the shallowest outline level with at
// least two entries, so a book whose outline has one top entry (its title)
// with the chapters under it still counts chapters, not the whole book.

export interface ChapterInfo {
  title: string; // the chapter you're in
  next?: string; // the next chapter's title
  left: number; // page turns until the next chapter (or to the last page)
  toEnd: boolean; // no next chapter: `left` counts to the last page
  len: number; // pages in this chapter
  pos: number; // this page's place in the chapter: 1 on its first page, `len` on its last
}

export function chapterInfo(
  outline: { title: string; pdfPage: number; level: number }[],
  pdfPages: (number | undefined)[], // each notebook page's PDF page (undefined: an added page)
  current: number
): ChapterInfo | null {
  const known = outline.filter((e) => e.pdfPage > 0);
  if (!known.length) return null;
  const counts = new Map<number, number>();
  for (const e of known) counts.set(e.level, (counts.get(e.level) || 0) + 1);
  const levels = [...counts.keys()].sort((a, b) => a - b);
  const L = levels.find((l) => (counts.get(l) || 0) >= 2) ?? levels[0];
  // notebook index where each chapter starts (the first page showing its PDF page)
  const first = new Map<number, number>();
  pdfPages.forEach((pp, i) => {
    if (pp && !first.has(pp)) first.set(pp, i);
  });
  const starts: { i: number; title: string }[] = [];
  for (const e of known) {
    if (e.level > L) continue;
    const i = first.get(e.pdfPage);
    if (i === undefined) continue;
    // two entries on one page: the deeper / later one names the chapter
    const same = starts.find((s) => s.i === i);
    if (same) same.title = e.level === L ? e.title : same.title;
    else starts.push({ i, title: e.title });
  }
  starts.sort((a, b) => a.i - b.i);
  let cur = -1;
  for (let k = 0; k < starts.length; k++) if (starts[k].i <= current) cur = k;
  if (cur < 0) return null; // before the first chapter (cover, contents…)
  const nxt = starts[cur + 1];
  if (nxt)
    return {
      title: starts[cur].title,
      next: nxt.title,
      left: nxt.i - current,
      toEnd: false,
      len: nxt.i - starts[cur].i,
      pos: current - starts[cur].i + 1,
    };
  return {
    title: starts[cur].title,
    left: pdfPages.length - 1 - current,
    toEnd: true,
    len: pdfPages.length - starts[cur].i,
    pos: current - starts[cur].i + 1,
  };
}

// "3/11": page 3 of the 11 pages of this chapter (v0.35.1; it counted the
// pages left before). Sits left of the page slider, short.
export function chapterShort(c: ChapterInfo): string {
  return `${c.pos}/${c.len}`;
}

// "3 pages to next chapter" (spoken label and tooltip).
export function chapterLabel(c: ChapterInfo): string {
  if (c.toEnd) return c.left === 0 ? "last page" : `${c.left} ${c.left === 1 ? "page" : "pages"} to the end`;
  return c.left === 1 ? "next page: new chapter" : `${c.left} pages to next chapter`;
}
