// Data model for an InkPages notebook (stored as a .ink JSON file in the vault).

import type { PenType } from "./ink";
import {
  LAZY_MIN_CHARS,
  hasLazyPages,
  lazyRaw,
  notebookJson,
  parseLazy,
} from "./lazy";
export type Tool = "pen" | "highlighter" | "eraser";
export type PenTool = "pen" | "highlighter";
export type TemplateId =
  | "blank"
  | "lined"
  | "narrow"
  | "grid"
  | "dotted"
  | "cornell"
  | "music"
  | "todo"
  | "daily"
  | "weekly"
  | "monthly"
  | "practice"
  | "isometric"
  | "graph"
  | "semilog"
  | "storyboard"
  | "cornell2"
  | "versestudy"
  | "soap"
  | "hear"
  | "inductive"
  | "swedish"
  | "versemap"
  | "custom"
  | "image";

// A template made from the user's own image (or a PDF page rendered to an
// image), kept in the plugin settings so every notebook can use it.
export interface UserTemplate {
  id: string;
  name: string;
  path: string; // vault path of the background image (PNG/JPEG)
  w: number; // natural pixel size (for the page aspect ratio)
  h: number;
}

export type PageKind = "template" | "pdf";

export type RuleStyle = "solid" | "dashed" | "dotted";

// A user-defined ruling, chosen by how many lines the page has: the spacing
// follows from the page size and margin. (Rulings saved before v0.20 have
// only hSpacing/vSpacing, in page pixels; those are still drawn as saved.)
export interface RuleSpec {
  lines?: number; // horizontal lines on the page; 0 = none (wins over hSpacing)
  cols?: number; // vertical lines on the page; 0 = none (wins over vSpacing)
  square?: boolean; // vertical lines use the horizontal spacing (square grid)
  hSpacing: number; // legacy: between horizontal lines; 0 = none
  vSpacing: number; // legacy: between vertical lines; 0 = none
  margin: number; // inset from the page edge
  color: string;
  style: RuleStyle;
  marginLine?: boolean; // red vertical notebook-style margin rule
}

export const DEFAULT_RULE: RuleSpec = {
  lines: 26,
  cols: 0,
  hSpacing: 64,
  vSpacing: 0,
  margin: 70,
  color: "#b9cbe0",
  style: "solid",
  marginLine: true,
};

export interface Stroke {
  tool: PenTool;
  color: string; // hex, e.g. "#111111"
  size: number; // base pen width in page pixels
  // "free" = pressure-tapered handwriting, "poly" = constant-width polyline
  // (used for straight lines and shapes). Defaults to "free".
  kind?: "free" | "poly";
  // Pressure sensitivity for pen strokes, 0 (constant width) .. 1 (full taper,
  // the default for strokes saved before pen presets existed).
  ps?: number;
  // Pen type ("feel") of a pen stroke; missing = ballpoint.
  pen?: PenType;
  // ids of the tagged clips this stroke belongs to
  cid?: string[];
  // layer id (see Page.layers); missing = BASE_LAYER
  layer?: string;
  // Each point is [x, y, pressure]. Coordinates are in the page's own
  // pixel space (page.w x page.h), independent of on-screen zoom.
  points: number[][];
}

// A typed text box placed on a page (page-pixel coordinates). Used for notes
// and for inserted scripture text.
export interface TextBox {
  id: string;
  x: number;
  y: number;
  w: number;
  size: number; // font size in page pixels
  color: string;
  text: string;
  serif?: boolean;
  // When set, this box is a link: tapping it opens the target (a vault note
  // name/path for a wikilink, or an http(s) URL). Rendered as a link chip.
  link?: string;
  // tags attached to this text box (besides any #hashtags typed in it)
  tags?: string[];
  // boxes that are one thing, as a verse and its reference (v0.55): moved,
  // selected and deleted together
  group?: string;
  // style (v0.35), for the whole box
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  spacing?: number; // line height × font size; missing = 1.32
  hl?: string; // highlight (background) colour
}

export const TEXT_SPACING = 1.32;
// highlight colours for text boxes (drawn see-through, like a marker)
export const TEXT_HL: { name: string; color: string }[] = [
  { name: "Yellow", color: "#ffeb3b" },
  { name: "Green", color: "#a5d6a7" },
  { name: "Blue", color: "#90caf9" },
  { name: "Pink", color: "#f8bbd0" },
  { name: "Grey", color: "#c8c8c8" },
];
export const HL_ALPHA = 0.5;

// A tagged selection of handwriting. Its member strokes carry the clip id
// (Stroke.cid), so the clip follows them when they are moved.
export interface Clip {
  id: string;
  tags: string[];
  // link targets: note link text, "https://…", or "#p=<page id>"
  links?: string[];
  note?: string;
  // the PDF's own words, when the selection is text of the PDF (highlighted
  // by the clip's strokes): shown in the index note instead of a snapshot
  quote?: string;
  created: string; // ISO date
  // vault path of the PNG snapshot shown in the index note
  snapshot?: string;
  // signature of the member strokes when the snapshot was made
  sig?: string;
}

// Recognized handwriting of a page. `sig` says which strokes it was read
// from, so a changed page can be read again.
export interface PageOcr {
  text: string;
  sig: string;
  lang?: string;
  at: string; // ISO date
}

// A typed table on a page (page-pixel coordinates). Row heights follow the
// text in them (see tables.ts), so only the column widths are kept.
export interface TableObj {
  id: string;
  x: number;
  y: number;
  cols: number[]; // column widths
  cells: string[][]; // rows × columns
  size: number; // font size
  // the first row is a heading row (bold, shaded)
  header?: boolean;
}

// An image/attachment placed on a page (page-pixel coordinates). `path` is the
// vault-relative path to the image file.
export interface ImageObj {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  path: string;
  // the part of the picture shown (v0.34), as fractions of it; absent: all
  crop?: Crop;
}
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Ruled lines drawn only inside a rectangle of a page (e.g. the blank
// margin of a PDF page). Page pixels; the rule's line count spreads the
// lines over the rectangle's height.
export interface LinedArea {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rule: RuleSpec;
}

// A layer of handwriting on a page. Strokes name their layer (Stroke.layer);
// strokes without one are on the page's first layer, BASE_LAYER.
export interface Layer {
  id: string;
  name: string;
  hidden?: boolean;
  locked?: boolean;
}
export const BASE_LAYER = "base";

export interface Page {
  id: string;
  kind: PageKind;
  // page pixel space (strokes are stored in this coordinate system)
  w: number;
  h: number;
  // optional title, used by the table of contents / overview
  title?: string;
  // for template pages
  template?: TemplateId;
  // for template === "custom"
  rule?: RuleSpec;
  // for template === "image": vault path of the background image
  bgImage?: string;
  // for pdf pages: 1-based page number inside the source PDF
  pdfPage?: number;
  strokes: Stroke[];
  texts?: TextBox[];
  images?: ImageObj[];
  // typed tables (v0.34)
  tables?: TableObj[];
  // bookmarked (v0.35): listed in Pages → Bookmarks, the index note and the
  // exported PDF's outline
  bookmark?: boolean;
  // part of a Bible verse study (v0.52): the reference, "John 3:16"
  // ("" for a study without one)
  passage?: string;
  // a study page with the verse printed at its top (v0.54): where the sheet
  // starts below it, in page pixels
  sheetTop?: number;
  // 2: an EMAW sheet with the short prayer (v0.54). Sheets without this are
  // older and keep the lines they were written on.
  emaw?: number;
  // the handwriting as text (v0.35), from online recognition
  ocr?: PageOcr;
  // page-level tags and tagged handwriting selections
  tags?: string[];
  clips?: Clip[];
  // notes this page links to (link targets, as for Clip.links)
  links?: string[];
  // page setup: background colour (template pages)
  bgColor?: string;
  // ruled areas drawn on top of the page background, under the ink
  areas?: LinedArea[];
  // handwriting layers, bottom to top (absent = one layer, BASE_LAYER).
  // p.strokes is always kept sorted by layer, so drawing in array order
  // draws the layers in order.
  layers?: Layer[];
}

// A saved zoom/pan view the user can jump back to. zoom is relative to
// "fit width" (1 = fit). cx/cy are the page-pixel point kept at screen centre,
// so the view is portable across screen sizes.
export interface Favorite {
  name: string;
  page: number;
  zoom: number;
  cx: number;
  cy: number;
}

export interface SourceRef {
  // vault-relative path to the imported PDF
  path: string;
  // Set once the PDF's own annotations (ink, highlights, shapes, typed text
  // from NeoReader, Acrobat…) were imported as editable strokes: the page
  // background is then drawn without them and exports leave them out, so
  // nothing shows twice.
  annotsImported?: boolean;
  // the PDF file's modification time at that import (to spot new ink)
  annotsMtime?: number;
}

export interface Notebook {
  version: number;
  pageSize: PageSize;
  orientation?: Orientation; // for new pages (default portrait)
  defaultBgColor?: string; // for new pages
  defaultTemplate: TemplateId;
  source?: SourceRef;
  pages: Page[];
  // Cached copy of the metadata mirrored into the companion markdown note,
  // so the toolbar can show it without a cache lookup.
  tags?: string[];
  props?: Record<string, string>;
  favorites?: Favorite[];
  defaultRule?: RuleSpec; // used for new "custom" pages
  defaultBgImage?: string; // used for new "image" pages
  defaultBgAspect?: number; // h / w of that image
}

// A4 and Letter in a ~150 DPI pixel space used for freshly-created template
// pages. PDF pages compute their own h from the source aspect ratio.
export type PageSize = "a4" | "a5" | "b5" | "letter" | "legal";
export type Orientation = "portrait" | "landscape";

// Portrait sizes in a ~150 DPI page-pixel space.
export const PAGE_PX: Record<PageSize, { w: number; h: number }> = {
  a4: { w: 1240, h: 1754 },
  a5: { w: 874, h: 1240 },
  b5: { w: 1039, h: 1476 },
  letter: { w: 1275, h: 1650 },
  legal: { w: 1275, h: 2100 },
};

export const PAGE_SIZE_LABELS: Record<PageSize, string> = {
  a4: "A4 (210 × 297 mm)",
  a5: "A5 (148 × 210 mm)",
  b5: "B5 (176 × 250 mm)",
  letter: "US Letter (8.5 × 11 in)",
  legal: "US Legal (8.5 × 14 in)",
};

// Page pixels -> PDF points (150 px per inch, 72 pt per inch).
export const PX_TO_PT = 72 / 150;

export function pageDims(
  size: PageSize,
  orientation: Orientation = "portrait",
) {
  const d = PAGE_PX[size] || PAGE_PX.a4;
  return orientation === "landscape" ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}

// Which preset (if any) a page's dimensions match.
export function detectSize(
  w: number,
  h: number,
): { size: PageSize; orientation: Orientation } | null {
  for (const k of Object.keys(PAGE_PX) as PageSize[]) {
    const d = PAGE_PX[k];
    if (d.w === w && d.h === h) return { size: k, orientation: "portrait" };
    if (d.w === h && d.h === w) return { size: k, orientation: "landscape" };
  }
  return null;
}

// Points (1/72 inch) for PDF export.
export const PAGE_PT = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
};

export function uid(): string {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

export function newTemplatePage(
  template: TemplateId,
  size: PageSize,
  rule?: RuleSpec,
  opts?: { orientation?: Orientation; bgColor?: string },
): Page {
  const dim = pageDims(size, opts?.orientation);
  return {
    bgColor: opts?.bgColor,
    id: uid(),
    kind: "template",
    w: dim.w,
    h: dim.h,
    template,
    rule: template === "custom" ? rule || { ...DEFAULT_RULE } : undefined,
    strokes: [],
    texts: [],
    images: [],
    ...(template === "versestudy" ? { emaw: 2 } : {}),
  };
}

export function emptyNotebook(size: PageSize, template: TemplateId): Notebook {
  return {
    version: 2,
    pageSize: size,
    defaultTemplate: template,
    pages: [newTemplatePage(template, size)],
  };
}

export function parseNotebook(data: string): Notebook {
  if (!data || !data.trim()) {
    return emptyNotebook("a4", "lined");
  }
  try {
    // a big file: pages' strokes are read when first used (see lazy.ts)
    const nb = ((data.length >= LAZY_MIN_CHARS && parseLazy(data)) ||
      JSON.parse(data)) as Notebook;
    if (!nb || typeof nb !== "object" || Array.isArray(nb)) throw new Error("not a notebook");
    if (!nb.pages) nb.pages = [];
    if (!Array.isArray(nb.pages)) throw new Error("its pages are not a list");
    if (!nb.pageSize) nb.pageSize = "a4";
    if (!nb.defaultTemplate) nb.defaultTemplate = "lined";
    if (!nb.version) nb.version = 2;
    if (!nb.tags) nb.tags = [];
    if (!nb.props) nb.props = {};
    if (!nb.favorites) nb.favorites = [];
    for (const p of nb.pages) {
      if (lazyRaw(p) === undefined) {
        if (!p.strokes) p.strokes = [];
        // older files stored full-precision floats: round them once (0.1 px,
        // pressure 0.01) — files get ~2–3x smaller and saves faster
        for (const s of p.strokes)
          for (const pt of s.points) {
            pt[0] = Math.round(pt[0] * 10) / 10;
            pt[1] = Math.round(pt[1] * 10) / 10;
            if (pt.length > 2) pt[2] = Math.round(pt[2] * 100) / 100;
          }
      }
      if (!p.texts) p.texts = [];
      if (!p.images) p.images = [];
      if (!p.id) p.id = uid();
    }
    return nb;
  } catch (e) {
    // never treat it as an empty notebook: saving that would replace the file
    console.error("InkPages: could not read the notebook", e);
    throw new UnreadableNotebook(e instanceof Error ? e.message : String(e));
  }
}

// The file has text but it isn't a notebook InkPages can read (damaged, cut
// off, not JSON). Callers must leave the file as it is.
export class UnreadableNotebook extends Error {
  constructor(public detail: string) {
    super("This notebook file could not be read (" + detail + ")");
    this.name = "UnreadableNotebook";
  }
}

export function serializeNotebook(nb: Notebook): string {
  // pages never opened are written back from the file's own text
  return hasLazyPages(nb) ? notebookJson(nb) : JSON.stringify(nb);
}
