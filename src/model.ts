// Data model for an InkPages notebook (stored as a .ink JSON file in the vault).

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

// A user-defined ruling. Horizontal and vertical spacings are independent;
// either can be 0 to turn that direction off. Coordinates are in page pixels.
export interface RuleSpec {
  hSpacing: number; // between horizontal lines; 0 = none
  vSpacing: number; // between vertical lines; 0 = none
  margin: number; // inset from the page edge
  color: string;
  style: RuleStyle;
  marginLine?: boolean; // red vertical notebook-style margin rule
}

export const DEFAULT_RULE: RuleSpec = {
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
}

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
}

export interface Notebook {
  version: number;
  pageSize: "a4" | "letter";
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
export const PAGE_PX = {
  a4: { w: 1240, h: 1754 },
  letter: { w: 1275, h: 1650 },
};

// Points (1/72 inch) for PDF export.
export const PAGE_PT = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
};

export function uid(): string {
  return (
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)
  );
}

export function newTemplatePage(
  template: TemplateId,
  size: "a4" | "letter",
  rule?: RuleSpec
): Page {
  const dim = PAGE_PX[size];
  return {
    id: uid(),
    kind: "template",
    w: dim.w,
    h: dim.h,
    template,
    rule: template === "custom" ? rule || { ...DEFAULT_RULE } : undefined,
    strokes: [],
    texts: [],
    images: [],
  };
}

export function emptyNotebook(
  size: "a4" | "letter",
  template: TemplateId
): Notebook {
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
    const nb = JSON.parse(data) as Notebook;
    if (!nb.pages) nb.pages = [];
    if (!nb.pageSize) nb.pageSize = "a4";
    if (!nb.defaultTemplate) nb.defaultTemplate = "lined";
    if (!nb.version) nb.version = 2;
    if (!nb.tags) nb.tags = [];
    if (!nb.props) nb.props = {};
    if (!nb.favorites) nb.favorites = [];
    for (const p of nb.pages) {
      if (!p.strokes) p.strokes = [];
      if (!p.texts) p.texts = [];
      if (!p.images) p.images = [];
      if (!p.id) p.id = uid();
    }
    return nb;
  } catch (e) {
    console.error("InkPages: failed to parse notebook, starting empty", e);
    return emptyNotebook("a4", "lined");
  }
}

export function serializeNotebook(nb: Notebook): string {
  return JSON.stringify(nb);
}
