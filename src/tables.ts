// Typed tables on a page (roadmap step 14).
//
// A table keeps its column widths and its cells' text; row heights follow
// the text (wrapped to the column), the same way on screen, in thumbnails and
// in the PDF export. In Text mode the cells can be typed in, and a bar above
// the table adds / removes rows and columns, moves the table, turns the
// heading row on or off and deletes it; column borders can be dragged.

import { App, Modal } from "obsidian";
import { PDFFont, PDFPage, rgb } from "pdf-lib";
import { TableObj, uid } from "./model";

export const TABLE_FONT = "Helvetica, Arial, sans-serif";
export const MIN_COL = 48;
const LINE = 1.3; // line height, × font size
export const padOf = (t: TableObj) => Math.round(t.size * 0.45);
const INK = "#111111";
const HEAD_BG = "#e6e6e6";

export function newTable(x: number, y: number, rows: number, cols: number, pageW: number, size = 22): TableObj {
  const cw = Math.max(MIN_COL, Math.min(240, Math.floor((pageW * 0.8) / cols)));
  return {
    id: uid(),
    x: Math.round(x),
    y: Math.round(y),
    cols: Array.from({ length: cols }, () => cw),
    cells: Array.from({ length: rows }, () => Array.from({ length: cols }, () => "")),
    size,
    header: true,
  };
}

// ---- rows and columns ---------------------------------------------------------
export function addRow(t: TableObj, after: number) {
  t.cells.splice(after + 1, 0, t.cols.map(() => ""));
}
export function addCol(t: TableObj, after: number) {
  t.cols.splice(after + 1, 0, t.cols[after] ?? 160);
  for (const r of t.cells) r.splice(after + 1, 0, "");
}
export function delRow(t: TableObj, r: number): boolean {
  if (t.cells.length <= 1) return false;
  t.cells.splice(r, 1);
  return true;
}
export function delCol(t: TableObj, c: number): boolean {
  if (t.cols.length <= 1) return false;
  t.cols.splice(c, 1);
  for (const r of t.cells) r.splice(c, 1);
  return true;
}
export const tableHasText = (t: TableObj) => t.cells.some((r) => r.some((c) => c.trim()));

// ---- layout ---------------------------------------------------------------------
type Measure = (s: string, bold: boolean) => number;

// Lines of `text` fitting `maxW` (words wrap; a word too long for the column
// breaks between letters).
export function wrapText(text: string, maxW: number, bold: boolean, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const trial = line ? line + " " + word : word;
      if (measure(trial, bold) <= maxW || !line) {
        line = trial;
      } else {
        out.push(line);
        line = word;
      }
      // a single word wider than the column: cut it
      while (measure(line, bold) > maxW && line.length > 1) {
        let k = line.length - 1;
        while (k > 1 && measure(line.slice(0, k), bold) > maxW) k--;
        out.push(line.slice(0, k));
        line = line.slice(k);
      }
    }
    out.push(line);
  }
  return out;
}

export interface TableLayout {
  xs: number[]; // column left edges (relative to the table), then the right edge
  ys: number[]; // row top edges, then the bottom edge
  lines: string[][][]; // [row][col] → lines
  lineH: number;
  pad: number;
}
export function layoutTable(t: TableObj, measure: Measure): TableLayout {
  const pad = padOf(t);
  const lineH = t.size * LINE;
  const xs = [0];
  for (const w of t.cols) xs.push(xs[xs.length - 1] + w);
  const ys = [0];
  const lines: string[][][] = [];
  t.cells.forEach((row, r) => {
    const bold = !!t.header && r === 0;
    const rl = row.map((s, c) => (s ? wrapText(s, Math.max(4, t.cols[c] - pad * 2), bold, measure) : [""]));
    lines.push(rl);
    const n = Math.max(1, ...rl.map((l) => l.length));
    ys.push(ys[ys.length - 1] + n * lineH + pad * 2);
  });
  return { xs, ys, lines, lineH, pad };
}

const canvasFont = (t: TableObj, bold: boolean) => `${bold ? "bold " : ""}${t.size}px ${TABLE_FONT}`;

// Cells are filled with the paper's colour, so ruled lines don't run through
// the text (ink still goes on top).
export const paperOf = (bg?: string) => bg || "#ffffff";
function hexRgb(hex: string) {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  if (isNaN(n)) return rgb(1, 1, 1);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Draw on a 2D canvas in page pixels (page thumbnails).
export function drawTableCanvas(ctx: CanvasRenderingContext2D, t: TableObj, paper = "#ffffff") {
  const m: Measure = (s, bold) => {
    ctx.font = canvasFont(t, bold);
    return ctx.measureText(s).width;
  };
  const L = layoutTable(t, m);
  const W = L.xs[L.xs.length - 1],
    H = L.ys[L.ys.length - 1];
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  if (t.header && t.cells.length) {
    ctx.fillStyle = HEAD_BG;
    ctx.fillRect(0, 0, W, L.ys[1]);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const x of L.xs) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (const y of L.ys) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textBaseline = "top";
  L.lines.forEach((row, r) =>
    row.forEach((ls, c) => {
      ctx.font = canvasFont(t, !!t.header && r === 0);
      ls.forEach((s, i) => ctx.fillText(s, L.xs[c] + L.pad, L.ys[r] + L.pad + i * L.lineH + t.size * 0.12));
    })
  );
  ctx.restore();
}

// Text a standard PDF font can draw (it knows only Latin-1-ish letters).
function pdfSafe(font: PDFFont, s: string): string {
  try {
    font.widthOfTextAtSize(s, 10);
    return s;
  } catch {
    return s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
  }
}

// Draw into a pdf-lib page; `scale` page px → PDF points.
export function drawTablePdf(page: PDFPage, t: TableObj, scale: number, font: PDFFont, bold: PDFFont, paper = "#ffffff") {
  const Hpt = page.getHeight();
  const m: Measure = (s, b) => (b ? bold : font).widthOfTextAtSize(pdfSafe(font, s), t.size);
  const L = layoutTable(t, m);
  const W = L.xs[L.xs.length - 1],
    H = L.ys[L.ys.length - 1];
  const X = (x: number) => (t.x + x) * scale;
  const Y = (y: number) => Hpt - (t.y + y) * scale;
  const ink = rgb(0x11 / 255, 0x11 / 255, 0x11 / 255);
  page.drawRectangle({ x: X(0), y: Y(H), width: W * scale, height: H * scale, color: hexRgb(paper) });
  if (t.header && t.cells.length)
    page.drawRectangle({ x: X(0), y: Y(L.ys[1]), width: W * scale, height: L.ys[1] * scale, color: rgb(0.9, 0.9, 0.9) });
  const th = Math.max(0.4, 1.5 * scale);
  for (const x of L.xs) page.drawLine({ start: { x: X(x), y: Y(0) }, end: { x: X(x), y: Y(H) }, thickness: th, color: ink });
  for (const y of L.ys) page.drawLine({ start: { x: X(0), y: Y(y) }, end: { x: X(W), y: Y(y) }, thickness: th, color: ink });
  const size = t.size * scale;
  L.lines.forEach((row, r) =>
    row.forEach((ls, c) => {
      const f = t.header && r === 0 ? bold : font;
      ls.forEach((s, i) => {
        if (!s) return;
        page.drawText(pdfSafe(font, s), {
          x: X(L.xs[c] + L.pad),
          // baseline: the line's top plus the font's ascent (≈ 0.8 em)
          y: Y(L.ys[r] + L.pad + i * L.lineH + t.size * 0.12 + t.size * 0.8),
          size,
          font: f,
          color: ink,
        });
      });
    })
  );
}

// As a Markdown table (the index note). The first row is the heading.
export function tableMarkdown(t: TableObj): string[] {
  const cell = (s: string) => (s || "").trim().replace(/\|/g, "\\|").replace(/\n+/g, "<br>") || " ";
  const row = (r: string[]) => "| " + r.map(cell).join(" | ") + " |";
  const out = [row(t.cells[0])];
  out.push("| " + t.cols.map(() => "---").join(" | ") + " |");
  for (const r of t.cells.slice(1)) out.push(row(r));
  return out;
}

// ---- on the page -----------------------------------------------------------------
export interface TableHost {
  scale(): number;
  // a change was made: `before` is the table as JSON before it
  changed(t: TableObj, before: string): void;
  typed(): void; // text typed (save soon; the undo step comes on leaving the cell)
  remove(t: TableObj): void;
  // [[ and # suggestions for a cell (v0.39)
  suggest?(cell: HTMLElement): void;
}

const snap = (t: TableObj) => JSON.stringify(t);

// The table as HTML in `layer`; editable while the layer is in edit mode.
export function renderTableEl(
  layer: HTMLElement,
  t: TableObj,
  host: TableHost,
  focus?: [number, number],
  paper = "#ffffff"
): HTMLElement {
  const el = layer.createDiv({ cls: "ip-tableobj" });
  el.style.setProperty("--ip-tbl-paper", paper);
  el.dataset.id = t.id;
  el.style.left = t.x + "px";
  el.style.top = t.y + "px";
  el.style.fontSize = t.size + "px";
  el.style.setProperty("--ip-tbl-pad", padOf(t) + "px");
  const table = el.createEl("table", { cls: "ip-tbl" });
  const cg = table.createEl("colgroup");
  const colEls = t.cols.map((w) => {
    const c = cg.createEl("col");
    c.style.width = w + "px";
    return c;
  });
  table.style.width = t.cols.reduce((a, b) => a + b, 0) + "px";
  let at: [number, number] = focus || [0, 0];
  const cellEls: HTMLElement[][] = [];
  let before = "";
  // typed since the cell got focus (an undo / redraw that removes the cell
  // also blurs it: that must not count as typing)
  let typedHere = false;
  const rerender = (f: [number, number]) => {
    const n = renderTableEl(layer, t, host, f, paper);
    el.replaceWith(n);
    const c = n.querySelector<HTMLElement>(`[data-rc="${f[0]},${f[1]}"]`);
    if (c) {
      c.focus();
      placeCaretEnd(c);
    }
  };
  // a change to rows / columns: one undo step, drawn again
  const structural = (fn: () => [number, number] | null) => {
    commitTyping();
    const b = snap(t);
    const f = fn();
    if (!f) return;
    host.changed(t, b);
    rerender(f);
  };
  const commitTyping = () => {
    if (typedHere && before && before !== snap(t)) host.changed(t, before);
    before = "";
    typedHere = false;
  };
  t.cells.forEach((row, r) => {
    const tr = table.createEl("tr");
    if (t.header && r === 0) tr.addClass("ip-tbl-head");
    cellEls.push(
      row.map((s, c) => {
        const td = tr.createEl("td");
        const cell = td.createDiv({ cls: "ip-tbl-cell", attr: { "data-rc": `${r},${c}` } });
        cell.textContent = s;
        cell.setAttribute("contenteditable", "plaintext-only");
        cell.spellcheck = false;
        host.suggest?.(cell);
        cell.addEventListener("focus", () => {
          at = [r, c];
          before = snap(t);
          typedHere = false;
          el.addClass("ip-tbl-focus");
        });
        cell.addEventListener("blur", () => {
          commitTyping();
          el.removeClass("ip-tbl-focus");
        });
        cell.addEventListener("input", () => {
          let v = cell.innerText;
          if (v === "\n") v = "";
          t.cells[r][c] = v.replace(/\r/g, "");
          typedHere = true;
          host.typed();
          placeHandles();
        });
        cell.addEventListener("keydown", (e) => {
          if (e.key !== "Tab") return;
          e.preventDefault();
          e.stopPropagation();
          const nc = t.cols.length;
          let k = r * nc + c + (e.shiftKey ? -1 : 1);
          if (k < 0) k = 0;
          if (k >= t.cells.length * nc) {
            // Tab in the last cell: a new row
            structural(() => {
              addRow(t, t.cells.length - 1);
              return [t.cells.length - 1, 0];
            });
            return;
          }
          const n = cellEls[Math.floor(k / nc)][k % nc];
          n.focus();
          placeCaretEnd(n);
        });
        return cell;
      })
    );
  });
  el.addEventListener("pointerdown", (e) => e.stopPropagation());

  // the bar (Text mode)
  const bar = el.createDiv({ cls: "ip-tbl-bar" });
  const btn = (text: string, label: string, fn: () => void, cls = "") => {
    const b = bar.createSpan({ cls: "ip-th " + cls, text, attr: { "aria-label": label, title: label } });
    // keep the cell's focus (and caret) while pressing a button
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  };
  const move = bar.createSpan({ cls: "ip-th ip-move", text: "✥", attr: { "aria-label": "Move table" } });
  btn("+ Row", "Add a row below", () => structural(() => (addRow(t, at[0]), [at[0] + 1, at[1]])));
  btn("+ Col", "Add a column to the right", () => structural(() => (addCol(t, at[1]), [at[0], at[1] + 1])));
  btn("− Row", "Remove this row", () =>
    structural(() => (delRow(t, at[0]) ? [Math.min(at[0], t.cells.length - 1), at[1]] : null))
  );
  btn("− Col", "Remove this column", () =>
    structural(() => (delCol(t, at[1]) ? [at[0], Math.min(at[1], t.cols.length - 1)] : null))
  );
  const head = btn("H", "Heading row", () =>
    structural(() => {
      t.header = !t.header;
      return at;
    }),
    t.header ? "ip-active" : ""
  );
  head.toggleClass("ip-active", !!t.header);
  btn("✕", "Delete table", () => host.remove(t), "ip-del");

  // move by the ✥ handle
  move.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      move.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const b = snap(t);
    const sx = e.clientX,
      sy = e.clientY,
      ox = t.x,
      oy = t.y;
    const mv = (ev: PointerEvent) => {
      const k = host.scale();
      t.x = Math.round(ox + (ev.clientX - sx) / k);
      t.y = Math.round(oy + (ev.clientY - sy) / k);
      el.style.left = t.x + "px";
      el.style.top = t.y + "px";
    };
    const up = () => {
      move.removeEventListener("pointermove", mv);
      move.removeEventListener("pointerup", up);
      move.removeEventListener("pointercancel", up);
      if (t.x !== ox || t.y !== oy) host.changed(t, b);
    };
    move.addEventListener("pointermove", mv);
    move.addEventListener("pointerup", up);
    move.addEventListener("pointercancel", up);
  });

  // column borders: drag to change a column's width
  const handles = t.cols.map((_, i) => {
    const h = el.createDiv({ cls: "ip-tbl-colrz", attr: { "aria-label": "Column width" } });
    h.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        h.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      commitTyping();
      const b = snap(t);
      const sx = e.clientX,
        w0 = t.cols[i];
      const mv = (ev: PointerEvent) => {
        t.cols[i] = Math.max(MIN_COL, Math.round(w0 + (ev.clientX - sx) / host.scale()));
        colEls[i].style.width = t.cols[i] + "px";
        table.style.width = t.cols.reduce((a, b) => a + b, 0) + "px";
        placeHandles();
      };
      const up = () => {
        h.removeEventListener("pointermove", mv);
        h.removeEventListener("pointerup", up);
        h.removeEventListener("pointercancel", up);
        if (t.cols[i] !== w0) host.changed(t, b);
      };
      h.addEventListener("pointermove", mv);
      h.addEventListener("pointerup", up);
      h.addEventListener("pointercancel", up);
    });
    return h;
  });
  const placeHandles = () => {
    let x = 0;
    handles.forEach((h, i) => {
      x += t.cols[i];
      h.style.left = x + "px";
    });
  };
  placeHandles();
  return el;
}

function placeCaretEnd(el: HTMLElement) {
  try {
    const r = el.doc.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
  } catch {
    /* ignore */
  }
}

// ---- Insert → Table… : pick the size on a grid --------------------------------------
export class TableSizeModal extends Modal {
  constructor(app: App, private onPick: (rows: number, cols: number) => void) {
    super(app);
  }
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("ip-tblsize-modal");
    contentEl.createEl("h3", { text: "Insert table" });
    const label = contentEl.createDiv({ cls: "ip-tblsize-label", text: "Tap the size: 3 × 3" });
    const R = 8,
      C = 8;
    const grid = contentEl.createDiv({ cls: "ip-tblsize-grid" });
    const cells: HTMLElement[][] = [];
    const show = (r: number, c: number) => {
      label.setText(`Tap the size: ${r} × ${c}`);
      cells.forEach((row, i) => row.forEach((x, j) => x.toggleClass("ip-on", i < r && j < c)));
    };
    for (let r = 1; r <= R; r++) {
      const row: HTMLElement[] = [];
      for (let c = 1; c <= C; c++) {
        const x = grid.createDiv({ cls: "ip-tblsize-cell", attr: { "data-rc": `${r},${c}`, "aria-label": `${r} × ${c}` } });
        x.addEventListener("pointerenter", () => show(r, c));
        x.addEventListener("click", () => {
          this.close();
          this.onPick(r, c);
        });
        row.push(x);
      }
      cells.push(row);
    }
    show(3, 3);
  }
  onClose() {
    this.contentEl.empty();
  }
}
