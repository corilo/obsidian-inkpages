import { FAST_2D, corePlugin, trashFile } from "./internals";
import type { PdfDoc } from "./pdfjs";
import {
  App,
  TextFileView,
  WorkspaceLeaf,
  Menu,
  Notice,
  Platform,
  TFile,
  FuzzySuggestModal,
  Modal,
  setIcon,
  normalizePath,
} from "obsidian";
import { writeBinaryChecked, mb } from "./savefile";
import { asciiPdf } from "./asciipdf";
import {
  Notebook,
  Page,
  Stroke,
  TextBox,
  ImageObj,
  TableObj,
  Tool,
  TemplateId,
  RuleSpec,
  Favorite,
  parseNotebook,
  serializeNotebook,
  emptyNotebook,
  UnreadableNotebook,
  newTemplatePage,
  uid,
  PAGE_PX,
  UserTemplate,
  Clip,
  pageDims,
  LinedArea,
  Layer,
  BASE_LAYER,
  TEXT_SPACING,
  TEXT_HL,
  HL_ALPHA,
} from "./model";
import { STUDY_SHEETS, isStudyPage, TEMPLATE_LABELS, TEMPLATE_GROUPS, drawPageAreas, linesInRect, drawLines } from "./templates";
import { TemplateGalleryModal, ApplyScope, PageSetup } from "./templates-modal";
import {
  drawStroke,
  strokeHit,
  cutStroke,
  drawPenPieces,
  completePieces,
  penOpts,
  PenType,
  Rect,
  strokeBounds,
  forgetBounds,
  unionRect,
  rectsOverlap,
  penWidth,
} from "./ink";
import { Obj, copyOf, errText, insist, isObj, plain, withTimeout } from "./util";
import { drawPageImage } from "./pagedraw";
import { typedValue, obsidianPropType, propText } from "./props";
import { attachSuggest, placeCaret, caretAt, VerseHook } from "./suggest";
import { PageObj, ObjLook, isTable, lookOf, setLook, scaleLook, freeSpot, wordAround } from "./hand";
import { askSend, dailyNotePath, ensureNote, appendToNote, sendBlock } from "./send";
import {
  buildIndexBlock,
  upsertBlock,
  hasIndexableContent,
  clipStrokes,
  strokesBBox,
  strokesSig,
  hashtagsIn,
  parseSubpath,
  clipActive,
  linksInText,
  linkLabel,
  sanitizeTag,
} from "./index-note";
import { editTags } from "./tag-modal";
import { pickLinkTarget } from "./link-modal";
import { editProperty } from "./prop-modal";
import {
  loadVaultImage,
  drawPageBackground,
  importTemplateFromDevice,
  importTemplateFromVault,
} from "./usertemplates";
import {
  PenPreset,
  PresetTool,
  PEN_COLORS,
  PRESET_KINDS,
  PresetKind,
  KIND_LABEL,
  KIND_ICON,
  presetKind,
  widthRange,
  colorName,
  presetId,
  mmLabel,
  mmToPx,
  pxToMm,
  clampWidth,
} from "./presets";
import { exportNotebookToPdf } from "./export";
import { PageRangeModal, rangeLabel, notebookMarkdown, pdfPagesToPng, shareFile } from "./exportmore";
import { SplitPane, SplitHost } from "./splitpane";
import { QuickPanel } from "./quick";
import { buildShape, ShapeKind, SHAPE_LABELS, SHAPE_ORDER } from "./shapes";
import { recognizeShape, RecShape } from "./shaperec";
import { recognizerName } from "./recognize";
import { PdfWord, wordAt, wordsText, lineBoxes } from "./pdftext";
import { lazyRaw, pageJson, salvageNotebook } from "./lazy";
import { RECENT_EVERY_MS } from "./backup";
import { settle } from "./savefile";
import { getThumb, putThumb, pruneThumbs, fingerprint } from "./thumbstore";
import { CropModal, cropOf, recropBox } from "./crop-modal";
import { recognizeStrokes, writingStrokes, strokesSig as ocrSig, pageOcrStale, pageHasWriting, OcrResultModal } from "./ocr";
import { newTable, renderTableEl, TableSizeModal, TableHost, paperOf, padOf } from "./tables";
import {
  Ruler,
  Edge,
  RULER_LEN,
  RULER_W,
  rulerHit,
  rulerEdgeFor,
  projectOnEdge,
  snapAngle as snapRulerAngle,
  angleLabel,
  rulerBoxes,
  drawRulerFace,
} from "./ruler";
import { DictModal } from "./dict-modal";
import { chapterInfo, chapterLabel, chapterShort } from "./chapters";
import { snapToTemplate, snapAngle } from "./snap";
import { captureHandwrittenText } from "./capture";
import { PagesPanel, OutlineEntry, TextPrompt } from "./pages-panel";
import { AreaModal, AreaChoice } from "./area-modal";
import {
  pageLayers,
  layerIdOf,
  sortStrokes,
  insertStroke,
  hiddenLayers,
  strokeVisible,
  newLayer,
  tidyLayers,
} from "./layers";
import { HelperState, Box, boxOf, clip, roundBox, HELPER_SHADES, helperLookOf, wallOf, AppErase } from "./penhelper";
import { BibleInsert, bibleConfig, bibleFormatOpts, openBibleInsert, openBibleStudy, passageInsert, providerTranslation } from "./bible/modal";
import { VerseChoice, verseHook } from "./bible/suggest";
import { fetchPassage } from "./bible/providers";
import { refLinks } from "./bible/logos";
import { coveredBottom, coveredTop } from "./phone";
import { fillStudySheet, studyBefore, studyEnd, studyPages } from "./bible/study";
import type InkPagesPlugin from "./main";

export const VIEW_TYPE_INK = "inkpages-view";
// Where you were in a notebook: the zoom (relative to fitting the width),
// the left edge and the top of the screen on the page `id`, in page px.
export interface ViewSpot {
  z: number;
  px: number;
  dy: number;
  id: string;
}

type EditorTool = Tool | "shape" | "select" | "text" | "hand";

interface UndoCmd {
  page: Page;
  do: () => void;
  undo: () => void;
  // S3: only strokes inside this area (page px) change: undo / redo repaint
  // just that, not the whole page (seconds on a 10,000-stroke page)
  area?: Rect | null;
}

// The rectangle around a set of strokes, or null for none.
// A page with more pen samples than this draws in slices (about 1,500
// strokes of handwriting).
const HEAVY_POINTS = 60000;
type ViewType = InkPagesView;

function strokesBounds(list: Iterable<Stroke>): Rect | null {
  let r: Rect | null = null;
  for (const s of list) r = r ? unionRect(r, strokeBounds(s)) : strokeBounds(s);
  return r;
}

type HandleId = "rot" | "tl" | "tr" | "br" | "bl" | "t" | "r" | "b" | "l";
interface TransformState {
  // scale: corners, keeps proportions; stretch: side handles, one axis (v0.29)
  mode: "scale" | "rotate" | "stretch";
  axis?: "x" | "y";
  anchor?: number; // the opposite edge, which stays put while stretching
  start?: number; // pointer x/y when the stretch began
  ang?: number; // rotation shown in the chrome, degrees
  snapped?: boolean;
  cx: number;
  cy: number;
  snapshot: number[][][];
  // selected text boxes as they were (w/h = their measured size on the page)
  texts: { x: number; y: number; w: number; size: number; bw: number; bh: number }[];
  objs: ObjLook[]; // pictures and tables (Hand tool)
  startDist?: number;
  startAng?: number;
}

// selection chrome, in screen px; bigger on a pen/touch tablet (v0.28)
let SEL_PAD = 14;
let HANDLE = 9; // half-size
let ROT_OFF = 34;
function touchSizes() {
  SEL_PAD = 18;
  HANDLE = 16;
  ROT_OFF = 48;
}
// Narrower than this (CSS px), the bars take one row each.
const COMPACT_W = 560;
// Lower than this on a phone: no tags row, smaller bars.
const LOW_H = 420;
const TOO_LONG = "This passage is longer than a page. Insert → Bible verse study… spreads a long one over several pages.";
// The rail's buttons that go under "More" when there is no room, first to last.
const RAIL_LAST = ["Ruler", "Paper", "Layers", "Shapes", "Text", "Pages", "Insert", "Hand", "Select", "Mark"];
// selection / lasso chrome: black, not blue (blue is a light grey on e-ink)
const CHROME = "#111111";

type LayerSnap = { layers: Layer[] | undefined; strokes: Stroke[]; ids: (string | undefined)[] };

type PdfOutline = Pick<Awaited<ReturnType<PdfDoc["getOutline"]>>[number], "title" | "dest" | "items">[];

export class InkPagesView extends TextFileView {
  plugin: InkPagesPlugin;
  nb: Notebook;
  current = 0;

  tool: EditorTool = "pen";
  shape: ShapeKind = "rect";
  color = "#111111";
  size = 4;
  ps = 0.5; // pressure sensitivity of the active pen preset
  penType: PenType = "ballpoint"; // feel of the active pen preset
  textSize = 40;
  private presetRowEl?: HTMLElement;
  private clipLayer?: HTMLElement;
  private pendingJump: { pageId?: string; clipId?: string; pageNum?: number } | null = null;
  private indexTimer: number | null = null;
  private indexSyncing = false;
  private indexAgain = false;
  private presetPop?: HTMLElement;
  private presetPopOff?: () => void;

  // view transform (page-pixel -> screen-pixel)
  private scale = 1;
  private pan = { x: 0, y: 0 };

  private toolbarEl!: HTMLElement;
  private tagbarEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private pageLabelEl!: HTMLElement;
  private scrubEl?: HTMLInputElement;
  private toolButtons: Record<string, HTMLElement> = {};

  private bg?: HTMLCanvasElement;
  private ink?: HTMLCanvasElement;
  private liveCanvas?: HTMLCanvasElement;
  private wrapper?: HTMLElement;
  private selBarEl?: HTMLElement;
  private textLayer?: HTMLElement;
  private imageLayer?: HTMLElement;
  private pageRef?: Page;

  // drawing state (pen / mouse / finger-draw)
  private drawing = false;
  // Temporary eraser while the pen's side button / eraser end is in use;
  // remembers the tool to go back to.
  // (via: "app" = the InkPages Pen app saw the button; the WebView events
  // don't show it, so it lasts until the pen lifts)
  private btnErase: { prev: EditorTool; via?: "app" } | null = null;
  private lastPenEv: PointerEvent | null = null;
  // ---- words of a PDF page (v0.31): press and hold to pick, look up ----
  private pdfWordsCache = new Map<number, PdfWord[]>(); // by PDF page number
  private wordSel: { page: Page; words: PdfWord[]; anchor: number; a: number; b: number } | null = null;
  private wordDrag = false; // the pen / finger is extending the word selection
  private wordHold: { timer: number; x: number; y: number; cx: number; cy: number; touch: boolean } | null = null;
  private wordBarEl?: HTMLElement;
  private penSeq = 0; // counts pen-downs, to match the app's late answers
  private btnEraseOff?: () => void;
  private eraseProtect: Stroke | null = null; // see switchMidGesture
  // ---- pages on screen (one, or two side by side) ----
  private spreadEl?: HTMLElement;
  private slots: Slot[] = [];
  private spreadBtn?: HTMLElement;
  private lockBtn?: HTMLElement;
  private lastStageW = 0;
  private scrollToEnd = false;
  private keepView: { scale: number; x: number } | null = null; // page turn by scrolling
  // Changing page keeps the zoom and position; the page is fitted to the
  // width only when a notebook opens, on "Fit width", when the two-page view
  // is switched, and when the screen width changes (refitNext).
  private viewReady = false;
  // "Lined area": waiting for a box to be dragged, and the box being dragged
  private areaPickOn = false;
  // layers: the layer you're working on per page, the rail button, popover
  private activeLayerOf = new WeakMap<Page, string>();
  private layersBtn?: HTMLElement;
  private layersEl: HTMLElement | null = null;
  private layersOutside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (this.layersEl && !this.layersEl.contains(t) && !this.layersBtn?.contains(t) && !(t as HTMLElement).closest?.(".menu, .modal-container"))
      this.closeLayers();
  };
  private areaPick: { a: number[]; b: number[] } | null = null;
  // pages panel (thumbnails / outline / tags) and its caches
  private panel: PagesPanel | null = null;
  private pagesBtn?: HTMLElement;
  private panelOrder = "";
  private pageRev = new WeakMap<Page, number>(); // bumped on every edit of a page
  private thumbCache = new Map<string, { sig: string; w: number; url: string }>();
  private outlineCache: { path: string; items: OutlineEntry[] } | null = null;
  private outlineLoading = false;
  private chapterEl?: HTMLElement;
  private refitNext = true;
  private wheelT: number | null = null;
  // where the page was when this scroll began (finger or wheel), to tell a
  // scroll past the page's end from a pan; null after a pinch
  private scrollFromY: number | null = null;
  private resizeObs?: ResizeObserver;
  // ---- eraser ----
  private eraseColor: string | null = null; // only erase strokes of this colour
  private eraseRemoved: { index: number; stroke: Stroke }[] = []; // this swipe
  private eraseTexts: { index: number; tb: TextBox }[] = []; // text boxes, this swipe
  // partial eraser: the page's strokes before this swipe cut any, the last
  // eraser spot (to fill the gaps between samples) and whether a tagged
  // stroke was cut
  private eraseBefore: Stroke[] | null = null;
  private eraseLast: number[] | null = null;
  private eraseCutCid = false;
  private eraseArea: number[][] | null = null; // loop / box being drawn
  private inkRedrawQueued = false;
  private inkDirty: Rect | null = null; // area the queued redraw must repaint
  // While a selection is being moved/resized/rotated its strokes are taken
  // off the page ink and drawn on the live layer; liftRect is where they were.
  private lifted = false;
  private liftRect: Rect | null = null;
  private scratch?: HTMLCanvasElement;
  // ---- low-latency ink layer (screen space, see fastBegin) ----
  private fastInk?: HTMLCanvasElement;
  private fastCtx?: CanvasRenderingContext2D;
  private fastOn = false; // the stroke in progress is drawn on the fast layer
  // hold-to-shape (v0.29): the pen resting at the end of a stroke
  private holdTimer: number | null = null;
  private holdAt: number[] | null = null;
  private snapShape: RecShape | null = null;
  private helperInk = false; // …or by the InkPages Pen app (BOOX), not by us
  private fastDirty = false; // fast layer still shows committed strokes
  private fastClearPending = false;
  // "draw ahead of the pen": a guessed segment past the last sample, on its
  // own layer so it can be wiped each event without touching real ink
  private predInk?: HTMLCanvasElement;
  private predCtx?: CanvasRenderingContext2D;
  private predBox: Rect | null = null;
  private recent: { x: number; y: number; t: number }[] = [];
  // Dirty rect of the stroke on the fast layer, in canvas pixels (no transform),
  // so pen-up clears only the ink and not the whole screen. A full-screen clear
  // makes an e-ink panel refresh the entire page after every stroke.
  private fastBox: Rect | null = null;
  private fastK = 1;
  private fastTx = 0;
  private fastTy = 0;
  private fastDpr = 1;
  private lastWait = 0; // how late the newest sample was, ms
  private lastLead = 0; // how far ahead the tip was drawn, ms
  private liveTouched = false; // page live canvas has something on it
  // ---- saving off the writing path ----
  private savePending = false;
  private saveSince = 0;
  private saveTimer: number | null = null;
  private lastInputAt = 0;
  private onVisibility = () => {
    if (this.uiDoc.visibilityState === "hidden") {
      this.rememberView();
      void this.flushSave();
    }
  };
  // ---- where you were, per notebook ----
  private restoreSpot: ViewSpot | null = null;
  // `stageW`: the width the current zoom was made for (on a resize: the old one)
  viewSpot(stageW?: number): ViewSpot | null {
    if (!this.viewReady || !this.slots.length || !this.bg) return null;
    const sl = this.slots.find((x) => x.index === this.current) || this.slots[0];
    const top = this.continuousActive() ? sl.wrapper.offsetTop : 0;
    const fit = (stageW ? (stageW - 24) / this.contentWidth() : this.fitScale()) || 1;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return { z: r(this.scale / fit), px: r((12 - this.pan.x) / this.scale), dy: r((12 - this.pan.y) / this.scale - top), id: sl.page.id };
  }
  // Show the page at that zoom and spot (fitted stays fitted, on any width).
  private applySpot(sp: ViewSpot) {
    const sl = this.slots.find((x) => x.index === this.current) || this.slots[0];
    if (!sl) return;
    const { w } = this.stageSize();
    const fit = this.fitScale();
    if (Math.abs(sp.z - 1) < 0.02) {
      this.scale = fit;
      this.pan.x = Math.max(12, (w - this.contentWidth() * this.scale) / 2);
    } else {
      this.scale = fit * Math.max(0.2, Math.min(8, sp.z));
      this.pan.x = 12 - sp.px * this.scale;
    }
    const top = this.continuousActive() ? sl.wrapper.offsetTop : 0;
    const dy = sp.id === sl.page.id ? sp.dy : 0;
    this.pan.y = 12 - (dy + top) * this.scale;
    this.keepOnScreen();
    this.applyTransform();
  }
  private rememberView() {
    const sp = this.viewSpot();
    const cp = this.nb?.pages[this.current];
    if (sp && cp && this.file) this.plugin.rememberPage?.(this.file.path, cp.id, this.current, sp);
  }
  // ---- input stats ----
  private statsEl?: HTMLElement;
  private stats = InkPagesView.freshStats(0);
  private static freshStats(t0: number) {
    return {
      n: 0, samples: 0, waitSum: 0, waitMax: 0, drawSum: 0, t0, t1: 0,
      raw: 0, move: 0, listSum: 0, sameTs: 0, frames: 0, gapMax: 0, lastFrame: 0,
    };
  }
  redrawCount = { full: 0, part: 0 }; // read by tests
  private activePointerId: number | null = null;
  private cur: number[][] = [];
  private liveIdx = 0; // how many points of `cur` are already painted on the live layer
  private shapeStart: [number, number] | null = null;
  private shapeEnd: [number, number] | null = null;
  private vvHandler?: () => void;
  private renderGen = 0;
  private lastPdfError: string | null = null;
  private sourceFail: { path: string; at: number } | null = null;
  // live-canvas rect cached for the duration of one stroke (avoids a layout
  // query on every pen sample)
  private strokeRect: DOMRect | null = null;

  // selection
  private selection: Stroke[] = [];
  // text boxes picked up by the lasso (they move / resize / delete with it)
  private selTexts: TextBox[] = [];
  // pictures and tables picked up by the Hand tool (v0.55)
  private selObjs: PageObj[] = [];
  private textEls = new WeakMap<TextBox, HTMLElement>();
  private textMade = new WeakMap<TextBox, UndoCmd>(); // undo step that added the box
  private lasso: number[][] | null = null;
  private moving = false;
  private moveLast: [number, number] = [0, 0];
  private moveTotal: [number, number] = [0, 0];
  private transform: TransformState | null = null;

  // touch gesture state
  private touch = new Map<number, { x: number; y: number }>();
  private touchDrawId: number | null = null;
  private panPrev: { x: number; y: number } | null = null;
  // a one-finger gesture that may be a page-turn swipe
  private swipe: { x: number; y: number; t: number; px: number; py: number; ok: boolean } | null = null;
  private rootEl?: HTMLElement;
  private clipKeyHandler = (e: KeyboardEvent) => this.onClipKey(e);
  private gesturePrev: { dist: number; mx: number; my: number } | null = null;

  private undoStack: UndoCmd[] = [];
  private redoStack: UndoCmd[] = [];

  private sourceDoc: PdfDoc | null = null;
  private sourceDocPath: string | null = null;
  // The load in progress, so two callers (page + thumbnails) share one
  // pdf.js document instead of each starting a worker.
  private sourceLoad: { path: string; p: Promise<PdfDoc | null> } | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: InkPagesPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.nb = parseNotebook("");
    this.quick = new QuickPanel({
      app: this.app,
      plugin,
      root: () => this.contentEl,
      button: () => this.quickBtn,
      allowReading: (then) => this.ocrAllowed(then),
      changed: () => {
        plugin.refreshLayout();
        this.scheduleAutoOcr(); // (just turned on: this page too)
      },
    });
  }

  getViewType() {
    return VIEW_TYPE_INK;
  }
  getIcon() {
    return "pencil";
  }
  getDisplayText() {
    return this.file ? this.file.basename : "InkPages";
  }

  // ---- TextFileView plumbing ------------------------------------------------
  getViewData(): string {
    // a file that couldn't be read is written back exactly as it was
    if (this.unreadable) return this.unreadable.data;
    // an autosave prepares the text in slices first (see flushSave)
    return this.prepared ?? serializeNotebook(this.nb);
  }
  // ---- crash safety (S5) ----
  // The file has text InkPages can't read: shown as a recovery panel, never
  // saved over (see showUnreadable).
  private unreadable: { data: string; why: string; empty?: boolean } | null = null;
  private unreadableEl: HTMLElement | null = null;
  // the file as opened, kept as a backup just before the first save over it
  private diskText: string | null = null;
  private diskPages = 0;
  private lastRecentBackup = 0;
  private saveSeq = 0;
  // finish any pending save now (Obsidian quitting)
  async saveNow() {
    await this.flushSave(true);
  }
  private prepared: string | null = null;
  private dataRev = 0; // bumped by every change (markDirty)
  setViewData(data: string, clear: boolean): void {
    this.dropInkCache(); // keyed by the old page objects
    this.unreadable = null;
    try {
      this.nb = parseNotebook(data);
    } catch (e) {
      if (!(e instanceof UnreadableNotebook)) throw e;
      this.unreadable = { data, why: e.detail };
      this.nb = emptyNotebook("a4", "lined");
    }
    if (clear) {
      this.diskText = null;
      this.lastRecentBackup = Date.now(); // the "opened" copy covers the start
    }
    // not saved over yet this session: this is what a backup should keep
    if (!this.unreadable && (clear || this.diskText !== null) && data.trim()) {
      this.diskText = data;
      this.diskPages = this.nb.pages.length;
    }
    this.applyPreset(this.activePresetObj(), false);
    // Obsidian calls this again when the file changes on disk (sync, another
    // device): keep the open PDF if it's the same one, release it otherwise.
    if (!this.nb.source || this.nb.source.path !== this.sourceDocPath) this.releaseSourceDoc();
    this.undoStack = [];
    this.redoStack = [];
    this.selection = [];
    this.selTexts = [];
    this.selObjs = [];
    if (clear || this.current >= this.nb.pages.length || this.current < 0)
      this.current = 0;
    // another notebook: back to the page it was last on (a link's #page wins,
    // it is applied after the first render)
    if (clear && this.file) {
      const last = this.plugin.lastPageOf?.(this.file.path);
      if (last) {
        let i = this.nb.pages.findIndex((pg) => pg.id === last.id);
        if (i < 0) i = Math.min(last.i, this.nb.pages.length - 1);
        if (i > 0) this.current = i;
        this.restoreSpot = last.v ?? null;
      }
    }
    if (clear) {
      this.split?.restore(); // what was beside this notebook last time
      this.refitNext = true; // another notebook: start fitted
      this.dropThumbs();
      this.outlineCache = null;
    }
    if (this.toolbarEl) {
      this.updateToolButtons();
      void this.loadCompanionMeta();
      void this.renderPage().then(() => this.applyPendingJump());
    }
    this.showUnreadable();
    // an empty file where there was a notebook (a write cut off at the
    // start): offer the backup
    if (!data.trim() && clear && this.file) void this.offerBackupForEmpty(this.file, this.dataRev);
  }
  clear(): void {
    this.unreadable = null;
    this.diskText = null;
    this.showUnreadable();
    this.nb = parseNotebook("");
    this.current = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.selection = [];
    this.selTexts = [];
    this.selObjs = [];
  }
  // Something changed. Saving serializes the whole notebook, which is slow on
  // big notebooks, so it never happens while you're writing: it waits until
  // the pen has been idle for a moment (and happens right away when Obsidian
  // goes to the background or the notebook closes). `meta` = the change may
  // affect the index note (a plain new stroke doesn't).
  private markDirty(meta = true) {
    if (this.unreadable) return; // never saved over (see showUnreadable)
    this.dataRev++;
    if (!this.inkUnchanged) this.inkRev++;
    if (this.pageRef) this.touchPage(this.pageRef);
    this.scheduleAutoOcr();
    if (!this.savePending) this.saveSince = performance.now();
    this.savePending = true;
    this.scheduleSave(1500);
    if (meta) {
      this.scheduleIndexSync();
      // the Tags tab, if open, shows what is tagged now
      if (this.tagsTabT !== null) window.clearTimeout(this.tagsTabT);
      this.tagsTabT = window.setTimeout(() => {
        this.tagsTabT = null;
        this.panel?.refreshTags();
      }, 250);
    }
  }
  private tagsTabT: number | null = null;
  private scheduleSave(ms: number) {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      if (!this.savePending) return;
      const busy = this.activePointerId !== null || performance.now() - this.lastInputAt < 1200;
      // keep deferring while you write, but never for more than ~20 s
      if (busy && performance.now() - this.saveSince < 20000) return this.scheduleSave(800);
      if (this.activePointerId !== null) return this.scheduleSave(300); // not mid-stroke
      void this.flushSave(false);
    }, ms);
  }
  // `urgent` (leaving Obsidian, closing, a feature that needs the file now):
  // write it in one go. The autosave instead turns the notebook into text in
  // slices of ~12 ms, so a big notebook never freezes the page (S3: 45 MB took
  // 1.4 s in one block on a slow tablet). If anything changes meanwhile it
  // starts again later; the notebook only counts as saved once written.
  private async flushSave(urgent = true) {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.unreadable) {
      this.savePending = false;
      return;
    }
    if (!this.savePending) return;
    const file = this.file;
    // the first save over the file this session: keep the file as it was
    if (file && this.diskText !== null) {
      const text = this.diskText;
      this.diskText = null;
      if (this.plugin.settings.backups !== false)
        await this.plugin.backups?.write(file.path, "opened", text, this.diskPages);
      if (this.file !== file || this.unreadable || !this.savePending) return;
    }
    let data: string;
    if (!urgent) {
      const rev = this.dataRev;
      const d = await this.serializeSliced(rev);
      // changed meanwhile (a new save is scheduled), or an urgent save won
      if (d === null || !this.savePending || this.dataRev !== rev) return;
      data = d;
    } else data = serializeNotebook(this.nb);
    this.prepared = data;
    this.savePending = false;
    const seq = ++this.saveSeq;
    const pages = this.nb.pages.length;
    try {
      await this.save();
    } catch (e) {
      this.savePending = true;
      console.error("InkPages: save failed", e);
      return;
    } finally {
      this.prepared = null;
    }
    if (file) void this.checkWritten(file, data, seq, pages, urgent);
  }
  // Is the whole notebook on the disk? (Some tablets cut big writes short.)
  // Written again once if not; if it still isn't, a full copy goes to the
  // backups and you are told. Then, at most every 10 minutes, the saved text
  // is kept as the "recent" backup.
  private async checkWritten(file: TFile, data: string, seq: number, pages: number, urgent: boolean) {
    const ad = this.app.vault.adapter;
    const want = utf8Length(data);
    const stale = () => seq !== this.saveSeq || this.file !== file;
    // gone (moved, deleted): nothing to check
    if (!(await ad.stat(file.path).catch(() => null))) return;
    let got = await settle(ad, file.path, want, undefined, 1500, 15000);
    if (got >= 0 && got !== want && !stale()) {
      console.warn(`InkPages: ${file.path} is ${got} bytes on disk, ${want} were saved; writing it again`);
      try {
        await this.app.vault.modify(file, data);
      } catch (e) {
        console.error("InkPages: could not write the notebook again", e);
      }
      got = await settle(ad, file.path, want, undefined, 2500, 30000);
      if (got >= 0 && got !== want && !stale()) {
        const kept = this.plugin.settings.backups !== false && (await this.plugin.backups?.write(file.path, "recent", data, pages));
        new Notice(
          `InkPages: “${file.basename}” may not have been saved completely (only ${Math.floor((got / want) * 100)}% of it is on the disk). ` +
            (kept ? "A full copy was kept in the backups; it is offered if the notebook can't be read." : "Keep it open and try again."),
          12000
        );
        if (!stale()) {
          this.savePending = true;
          this.scheduleSave(5000);
        }
        return;
      }
    }
    if (urgent || stale() || this.plugin.settings.backups === false) return;
    if (Date.now() - this.lastRecentBackup < RECENT_EVERY_MS) return;
    this.lastRecentBackup = Date.now();
    await this.plugin.backups?.write(file.path, "recent", data, pages);
  }

  // The recovery panel over a notebook that couldn't be read: the file stays
  // as it is until you pick something here.
  private showUnreadable() {
    this.unreadableEl?.remove();
    this.unreadableEl = null;
    const u = this.unreadable;
    const root = this.contentEl;
    root.toggleClass("ip-is-unreadable", !!u);
    if (!u || !root) return;
    const file = this.file;
    const box = root.createDiv({ cls: "ip-unreadable" });
    this.unreadableEl = box;
    const card = box.createDiv({ cls: "ip-unreadable-card" });
    card.createEl("h3", { text: u.empty ? "This notebook is empty" : "This notebook can't be opened as it is" });
    if (u.empty)
      card.createEl("p", {
        text: "The file has nothing in it, but InkPages has a backup of it. A save that was cut off can leave a notebook like this.",
      });
    else {
      card.createEl("p", {
        text: "The file is damaged or cut short: a save that was interrupted, a sync conflict or an edit by hand can do this. InkPages has left it as it is and won't save over it.",
      });
    }
    const salv = u.empty ? null : salvageNotebook(u.data);
    if (salv && salv.pages > 0) {
      const bits = [`${salv.pages} whole page${salv.pages === 1 ? "" : "s"} can still be read`];
      if (salv.skipped) bits.push(`${salv.skipped} damaged page${salv.skipped === 1 ? " is" : "s are"} left out`);
      if (salv.cut) bits.push("the end of the file is missing");
      card.createEl("p", { text: bits.join("; ") + "." });
    } else if (!u.empty) card.createEl("p", { text: "No whole pages could be found in it." });
    const acts = card.createDiv({ cls: "ip-unreadable-acts" });
    if (salv && salv.pages > 0) {
      const b = acts.createEl("button", { cls: "mod-cta", text: `Recover the ${salv.pages} readable page${salv.pages === 1 ? "" : "s"}` });
      b.onclick = () => {
        let text: string;
        try {
          text = serializeNotebook(parseNotebook(JSON.stringify(salv.nb)));
        } catch (e) {
          new Notice("InkPages: the readable pages could not be put back together: " + errText(e));
          return;
        }
        void this.replaceUnreadable(text, `Recovered ${salv.pages} page${salv.pages === 1 ? "" : "s"}`);
      };
    }
    const backupRow = card.createDiv({ cls: "ip-unreadable-backup" });
    if (file)
      void this.plugin.backups?.best(file.path).then((best) => {
        if (!best || this.unreadableEl !== box) return;
        const when = new Date(best.at).toLocaleString();
        const b = acts.createEl("button", {
          cls: salv && salv.pages > 0 ? "" : "mod-cta",
          text: `Restore the backup from ${when} (${best.pages} page${best.pages === 1 ? "" : "s"})`,
        });
        b.onclick = async () => {
          const text = await this.plugin.backups.read(file.path, best.slot);
          try {
            if (!text) throw new Error("the backup is gone");
            parseNotebook(text);
          } catch (e) {
            new Notice("InkPages: that backup can't be read either: " + errText(e));
            return;
          }
          void this.replaceUnreadable(text, `Restored the backup from ${when}`);
        };
        backupRow.setText(
          best.slot === "opened"
            ? "The backup is the notebook as it was when you last opened it."
            : "The backup is the notebook as it was saved then."
        );
      });
    if (u.empty) {
      const b = acts.createEl("button", { text: "Keep it empty" });
      b.onclick = () => {
        this.unreadable = null;
        this.showUnreadable();
      };
    }
    if (!u.empty) {
      card.createEl("p", {
        cls: "ip-unreadable-note",
        text: `Either way, the file as it is now is kept first, in the plugin's backups folder (${this.plugin.manifest.dir || `${this.app.vault.configDir}/plugins/inkpages`}/backups).`,
      });
      card.createEl("p", { cls: "ip-unreadable-note", text: "Details: " + u.why });
    }
  }
  private async offerBackupForEmpty(file: TFile, rev: number) {
    const best = await this.plugin.backups?.best(file.path);
    // you started writing meanwhile, or another file is open now
    if (!best || this.file !== file || this.dataRev !== rev || this.unreadable) return;
    if (this.nb.pages.some((p) => lazyRaw(p) !== undefined || p.strokes.length || p.texts.length || p.images.length)) return;
    this.unreadable = { data: "", why: "The file is empty", empty: true };
    this.showUnreadable();
  }
  // Put recovered/restored text in place of the unreadable file, keeping
  // the file as it was in the backups first.
  private async replaceUnreadable(text: string, what: string) {
    const file = this.file;
    const u = this.unreadable;
    if (!file || !u) return;
    if (u.data.trim()) {
      const ok = await this.plugin.backups.write(file.path, "damaged", u.data, 0);
      if (!ok) {
        new Notice("InkPages: could not keep a copy of the damaged file, so it was left as it is.");
        return;
      }
    }
    try {
      await this.app.vault.modify(file, text);
    } catch (e) {
      new Notice("InkPages: could not write the notebook: " + errText(e));
      return;
    }
    if (this.file !== file) return;
    this.data = text;
    this.setViewData(text, true);
    new Notice(`InkPages: ${what} in “${file.basename}”.` + (u.data.trim() ? " The damaged file is kept in the plugin's backups folder." : ""), 8000);
  }
  // JSON.stringify(this.nb), character for character, built a page (and on a
  // heavy page, a few hundred strokes) at a time with breaks in between.
  // Null if the notebook changed in a break.
  private async serializeSliced(rev: number): Promise<string | null> {
    const nb = this.nb;
    let t0 = performance.now();
    const gone = () => this.dataRev !== rev || this.nb !== nb || !this.savePending;
    const pause = async () => {
      if (performance.now() - t0 < 12) return false;
      await new Promise((r) => window.setTimeout(r, 0));
      t0 = performance.now();
      return gone();
    };
    const MARK = "\u0000ip\u0000";
    const hole = JSON.stringify(MARK);
    const parts: string[] = [];
    for (const p of nb.pages) {
      if (lazyRaw(p) !== undefined) parts.push(pageJson(p)); // never opened: its own text
      else if (p.strokes.length > 600) {
        const bits: string[] = [];
        for (let i = 0; i < p.strokes.length; i += 300) {
          const j = JSON.stringify(p.strokes.slice(i, i + 300));
          bits.push(j.slice(1, -1));
          if (await pause()) return null;
        }
        const shell = JSON.stringify({ ...p, strokes: MARK });
        parts.push(shell.replace(hole, () => "[" + bits.filter((b) => b).join(",") + "]"));
      } else parts.push(JSON.stringify(p));
      if (await pause()) return null;
    }
    return JSON.stringify({ ...nb, pages: MARK }).replace(hole, () => "[" + parts.join(",") + "]");
  }

  // The shade around the page (settings: Background around the page).
  applyDesk() {
    const root = this.contentEl;
    for (const c of ["auto", "light", "medium", "dark"]) root.removeClass("ip-desk-" + c);
    root.addClass("ip-desk-" + (this.plugin.settings.deskColor || "auto"));
  }

  // ---- lifecycle ------------------------------------------------------------
  // The document this notebook is shown in: a popout window has its own.
  private get uiDoc(): Document {
    return this.contentEl.doc;
  }
  private docOff: (() => void) | null = null;
  private listenToDoc() {
    this.docOff?.();
    const d = this.uiDoc;
    d.addEventListener("keydown", this.clipKeyHandler, true);
    d.addEventListener("visibilitychange", this.onVisibility);
    this.docOff = () => {
      d.removeEventListener("keydown", this.clipKeyHandler, true);
      d.removeEventListener("visibilitychange", this.onVisibility);
      this.docOff = null;
    };
  }
  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("inkpages-root");
    this.rootEl = root;
    this.applyLayoutSettings();
    this.listenToDoc();
    this.register(root.onWindowMigrated(() => this.listenToDoc())); // moved to or from a popout
    if (Platform.isMobile) {
      root.addClass("ip-touch");
      touchSizes();
    }
    this.applyDesk();
    this.buildTopbar(root);
    this.buildTagStrip(root);
    const body = root.createDiv({ cls: "ip-body" });
    this.buildSidebar(body);
    // the page area, and the split view's reference pane beside / below it
    const work = body.createDiv({ cls: "ip-work" });
    this.stageEl = work.createDiv({ cls: "ip-stage" });
    // Pen/finger input on the page is ours: don't let it bubble up to
    // Obsidian's own gesture/hover handlers (they run on every move).
    for (const t of ["touchstart", "touchmove", "touchend", "mousemove", "mouseover", "pointermove"])
      this.stageEl.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    this.stageEl.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    // the pen left with its button up: the next press is a new press
    this.stageEl.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "pen" && !this.penButtonHeld(e)) this.btnWasHeld = false;
    });
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObs = new ResizeObserver(() => this.onStageResize());
      this.resizeObs.observe(this.stageEl);
    }
    this.buildFooter(root);
    this.panel = new PagesPanel(root, this.panelHost());
    this.split = new SplitPane(this.splitHost(), work);
    this.updateToolButtons();
    this.watchScreen();
    this.fitScreen();
    this.watchCompanion();
    this.watchLinkTargets();
    await this.loadCompanionMeta();
    await this.renderPage();
    this.split.restore();
    this.installKeyboardViewportFix();
    void this.applyPendingJump();
  }
  async onUnloadFile(file: TFile) {
    this.rememberView();
    await this.flushSave();
    await this.flushIndexSync();
    return super.onUnloadFile(file);
  }
  async onClose() {
    this.rememberView();
    this.docOff?.();
    this.panel?.close();
    this.split?.destroy();
    this.dropThumbs();
    this.resizeObs?.disconnect();
    this.phoneObs?.disconnect();
    await this.flushSave();
    await this.flushIndexSync();
    this.closePresetPop();
    this.quick.close();
    this.endButtonErase();
    this.removeKeyboardViewportFix();
    this.releaseCanvases();
    this.stageEl?.empty();
    this.destroyFastLayer();
    this.releaseSourceDoc();
  }

  // Soft keyboard (typing into a text box on a tablet). Devices disagree on
  // what happens when it opens: on some the page doesn't shrink at all (the
  // footer ends up hidden behind the keyboard), on others Android shrinks the
  // window *and* Obsidian reserves the keyboard's height again, leaving a
  // keyboard-sized blank band above it. Either way: while we are typing and
  // the visible area has shrunk, pin the editor to exactly the visible area
  // above the keyboard; put it back when the keyboard goes away.
  private kbBase = 0; // visible height with the keyboard closed (this width)
  private kbPinned = false;
  private installKeyboardViewportFix() {
    if (!Platform.isMobile) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const root = this.contentEl;
    const focusedEditable = () => {
      const a = this.uiDoc.activeElement as HTMLElement | null;
      return !!a && root.contains(a) && (a.isContentEditable || a.tagName === "TEXTAREA" || a.tagName === "INPUT");
    };
    // Some BOOX keyboards take the focus off the page while they are up:
    // an open text box (or table cell) editor still means you are typing.
    const openEditor = () => {
      const stage = this.stageEl;
      if (!stage) return false;
      if (stage.querySelector(".ip-tbl-focus")) return true; // a table cell being edited
      return this.tool === "text" && !!stage.querySelector('[contenteditable="true"]');
    };
    const editing = () => focusedEditable();
    const unpin = () => {
      this.unclip(false);
      this.kbGrip?.remove();
      this.kbGrip = null;
      if (!this.kbPinned) return;
      this.kbPinned = false;
      root.removeClass("ip-kb-pinned");
      this.kbUnpinStyles?.();
      this.kbUnpinStyles = null;
      for (const k of ["top", "left", "width", "height"]) root.style.removeProperty(k);
    };
    // the keyboard's height as Obsidian's app knows it (on some devices,
    // BOOX among them, the window doesn't shrink, so the visible area alone
    // can't tell the keyboard is open while Obsidian still makes room for it)
    const kbReported = (): number => {
      let k = this.kbEventH;
      const app = this.uiDoc.querySelector(".app-container");
      for (const el of [this.uiDoc.body, this.uiDoc.documentElement, ...(app ? [app] : [])]) {
        const v = parseFloat(getComputedStyle(el).getPropertyValue("--keyboard-height"));
        if (v > 0) k = Math.max(k, v);
      }
      return k > 60 ? k : 0;
    };
    // The keyboard-closed height for each window width (portrait, landscape,
    // split screen). It only ever grows: learning it again from scratch on a
    // width change once caught the keyboard still half open (tap out of a
    // text box, the keyboard nudges the width as it closes) and from then on
    // the keyboard was taken off twice: a keyboard-sized blank band.
    const baseFor = (w: number) => this.kbBases.find((b) => Math.abs(b.w - w) <= 40);
    // the view's own box in Obsidian's layout (stays in the flow when the
    // editor is pinned): how far up Obsidian moved its bottom = the room it
    // made for the keyboard
    const leafBottom = () => this.containerEl.getBoundingClientRect().bottom;
    const apply = () => {
      let rec = baseFor(vv.width);
      if (!rec) this.kbBases.push((rec = { w: vv.width, h: vv.height, leaf: leafBottom() }));
      if (!editing()) {
        if (vv.height > rec.h) rec.h = vv.height;
        rec.leaf = Math.max(rec.leaf, leafBottom());
      }
      const base = rec.h;
      this.kbBase = base;
      const vvBottom = vv.offsetTop + vv.height;
      const dpr = window.devicePixelRatio || 1;
      // Room Obsidian made at the bottom of the screen for the keyboard
      // (works without any keyboard event reaching the page)
      const room = Math.max(0, rec.leaf - leafBottom());
      const kh = kbReported() || (room > 60 ? room : 0);
      // Window shrank for the keyboard: it starts right at the visible bottom
      // (whatever the app also reserves) — exact.
      const shrunk = vv.height < base - 100;
      // Window unchanged: only the height Android reports is known. On BOOX
      // it comes in screen pixels, not page units (1.875× too big on a Tab
      // Ultra C: a keyboard-high blank band). A keyboard taking ~half the
      // screen or more by that number means screen pixels. A height fitted
      // by hand (the grip under the page) overrides the guess.
      const st = this.plugin.settings;
      const auto = kh > 0.45 * base && dpr > 1.2 ? 1 / dpr : 1;
      const scale = st.kbScale && st.kbScale > 0.2 && st.kbScale <= 1.5 ? st.kbScale : auto;
      const kbH = kh * scale;
      const kbTop = shrunk ? vvBottom : kbH ? Math.min(vvBottom, base - kbH) : vvBottom;
      const kbOpen = (shrunk || kh > 0) && (editing() || openEditor());
      // fitted by hand (the ⇕ grip): an offset from the automatic keyboard
      // top, per orientation; it works whatever the device does
      const orient = vv.width > base ? "l" : "p";
      const nudge = kbOpen ? st.kbNudge?.[orient] ?? 0 : 0;
      this.kbAuto = kbTop;
      this.kbDebug = { vv: Math.round(vv.height), w: Math.round(vv.width), base: Math.round(base), ev: Math.round(this.kbEventH), room: Math.round(room), kh: Math.round(kh), scale: +scale.toFixed(3), fit: st.kbScale ? "hand" : "auto", top: Math.round(kbTop), nudge: Math.round(st.kbNudge?.[vv.width > base ? "l" : "p"] ?? 0), shrunk, open: kbOpen, focus: editing(), editor: openEditor(), ih: window.innerHeight, dpr };
      this.kbApplied = { kh, top: kbTop, vvBottom, base };
      this.showKbDebug();
      if (!kbOpen) {
        unpin();
        return;
      }
      // where the editor starts, measured while it is still in the normal layout
      let top: number, left: number, width: number;
      if (!this.kbPinned) {
        const r = root.getBoundingClientRect();
        top = r.top;
        left = r.left;
        width = r.width;
        root.dataset.kbTop = String(top);
        root.dataset.kbLeft = String(left);
        root.dataset.kbWidth = String(width);
      } else {
        top = Number(root.dataset.kbTop);
        left = Number(root.dataset.kbLeft);
        width = Number(root.dataset.kbWidth);
      }
      top = Math.max(top, vv.offsetTop);
      const bottom = Math.max(top + 200, Math.min(Math.max(base, vvBottom), kbTop + nudge));
      this.kbPinned = true;
      root.addClass("ip-kb-pinned");
      this.kbUnpinStyles ??= insist(root, { position: "fixed", "z-index": "20", "padding-bottom": "0px" });
      root.style.top = `${Math.round(top)}px`;
      root.style.left = `${Math.round(left)}px`;
      root.style.width = `${Math.round(width)}px`;
      root.style.height = `${Math.max(200, Math.round(bottom - top))}px`;
      // Obsidian pads the bottom of every view by its "safe area", and on
      // BOOX (Android) that safe area includes the keyboard: our footer then
      // stood a whole keyboard height above it, a blank band in between.
      // The pinned box already ends at the keyboard: no padding under it
      // (.ip-kb-pinned in styles.css: fixed, above the page, no padding).
      // a transformed parent moves "fixed" with it: correct by what it moved
      const got = root.getBoundingClientRect();
      if (Math.abs(got.top - top) > 2) root.style.top = `${Math.round(2 * top - got.top)}px`;
      // reaching below the box Obsidian left us: don't let a parent clip it
      this.unclip(bottom > leafBottom() + 2);
      // The keyboard's top is a measurement or an estimate, and some BOOX
      // WebViews get even the "exact" one wrong: the grip under the page is
      // always there to drag it down (or up) to the keyboard.
      this.kbOrient = orient;
      // the tab is optional (Settings → Show the fit to keyboard tab); a fit
      // made with it still applies when it is hidden
      if (st.kbGrip) this.showKbGrip();
      else {
        this.kbGrip?.remove();
        this.kbGrip = null;
      }
      this.showKbDebug();
    };
    this.kbApply = apply;
    // Capacitor's keyboard events (Obsidian's mobile app): its height in px
    this.kbShow = (e: Event) => {
      const h = Number((e as unknown as { keyboardHeight?: number }).keyboardHeight || 0);
      this.kbEventH = h > 0 ? h : 0;
      apply();
      window.setTimeout(apply, 350);
    };
    this.kbHide = () => {
      this.kbEventH = 0;
      apply();
    };
    for (const n of ["keyboardWillShow", "keyboardDidShow"]) window.addEventListener(n, this.kbShow);
    for (const n of ["keyboardWillHide", "keyboardDidHide"]) window.addEventListener(n, this.kbHide);
    // the keyboard opens/closes a moment after focus changes
    const later = () => {
      window.setTimeout(apply, 350);
      window.setTimeout(apply, 900); // slow keyboards (e-ink)
    };
    this.vvHandler = apply;
    this.kbFocusHandler = later;
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    root.addEventListener("focusin", later);
    root.addEventListener("focusout", later);
    if (!baseFor(vv.width)) this.kbBases.push({ w: vv.width, h: vv.height, leaf: leafBottom() });
    // Obsidian making room for the keyboard resizes our box, whenever it
    // happens and even when no keyboard event reaches the page
    this.kbLeafObs = new ResizeObserver(() => apply());
    this.kbLeafObs.observe(this.containerEl);
    apply();
  }
  private kbLeafObs?: ResizeObserver;
  private kbAuto = 0; // the automatic keyboard top, before a hand fit
  private kbOrient: "p" | "l" = "p";
  private kbBases: { w: number; h: number; leaf: number }[] = [];
  private kbApply?: () => void;
  /** Re-fit to the keyboard now (after a keyboard setting changed). */
  refreshKeyboardFit() {
    this.kbApply?.();
  }
  private kbApplied = { kh: 0, top: 0, vvBottom: 0, base: 0 };
  // Parents that would clip the pinned editor: overflow / containment off
  // while the keyboard is up, put back after.
  private kbUnclipped: { el: HTMLElement; undo: () => void }[] = [];
  private kbUnpinStyles: (() => void) | null = null;
  private unclip(on: boolean) {
    if (!on) {
      for (const { el, undo } of this.kbUnclipped) {
        el.removeClass("ip-kb-unclip");
        undo();
      }
      this.kbUnclipped = [];
      return;
    }
    if (this.kbUnclipped.length) return;
    for (let el = this.contentEl.parentElement; el && el !== this.uiDoc.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible" || /paint|strict|content/.test(cs.contain || "");
      if (!clips) continue;
      el.addClass("ip-kb-unclip"); // overflow visible, no containment (styles.css)
      this.kbUnclipped.push({ el, undo: insist(el, { "overflow-x": "visible", "overflow-y": "visible", contain: "none" }) });
    }
  }
  // Fit to the keyboard by hand: drag the grip down (or up) to the
  // keyboard's top edge; remembered (Settings: the keyboard fit). Double-tap
  // it to go back to the automatic fit.
  private kbGrip: HTMLElement | null = null;
  private placeKbGrip() {
    const g = this.kbGrip;
    if (!g) return;
    // on the top edge of the footer, reaching up into the page: always on
    // screen (just under the page it would sit under the keyboard's own bar)
    const r = this.contentEl.getBoundingClientRect();
    const f = this.contentEl.querySelector(":scope > .ip-footer")?.getBoundingClientRect();
    const edge = f && f.height > 0 ? f.top : r.bottom;
    g.style.top = `${Math.round(edge - 22)}px`;
    g.style.left = `${Math.round(r.left + r.width / 2)}px`;
  }
  private showKbGrip() {
    if (this.kbGrip?.isConnected) return this.placeKbGrip();
    const root = this.contentEl;
    // on the page body, just under the editor: in the gap if there is one
    const g = this.uiDoc.body.createDiv({ cls: "ip-kb-grip", attr: { "aria-label": "Drag to the top of the keyboard to fit the page to it (double-tap: automatic)" } });
    g.createSpan({ text: "⇕ fit to keyboard" });
    this.kbGrip = g;
    this.placeKbGrip();
    let lastTap = 0;
    g.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        g.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const y0 = e.clientY;
      const h0 = root.getBoundingClientRect().height;
      const top = root.getBoundingClientRect().top;
      let moved = false;
      const move = (ev: PointerEvent) => {
        const dy = ev.clientY - y0;
        if (Math.abs(dy) > 4) moved = true;
        root.style.height = `${Math.max(200, Math.round(h0 + dy))}px`;
        this.placeKbGrip();
      };
      const up = (ev: PointerEvent) => {
        g.removeEventListener("pointermove", move);
        g.removeEventListener("pointerup", up);
        g.removeEventListener("pointercancel", up);
        const st = this.plugin.settings;
        const a = this.kbApplied;
        if (!moved) {
          if (ev.timeStamp - lastTap < 400 && (st.kbScale || st.kbNudge)) {
            delete st.kbScale;
            delete st.kbNudge;
            void this.plugin.saveSettings();
            new Notice("Keyboard fit: automatic again.");
            this.kbApply?.();
          }
          lastTap = ev.timeStamp;
          return;
        }
        const bottom = top + root.getBoundingClientRect().height;
        st.kbNudge = { ...(st.kbNudge ?? {}), [this.kbOrient]: Math.round(bottom - this.kbAuto) };
        void this.plugin.saveSettings();
        void a;
        this.kbApply?.();
      };
      g.addEventListener("pointermove", move);
      g.addEventListener("pointerup", up);
      g.addEventListener("pointercancel", up);
    });
  }
  // Settings → "Show keyboard measurements": a line at the top of the screen
  // with what the keyboard fix sees (to send in when it misbehaves).
  private kbDebugEl: HTMLElement | null = null;
  private showKbDebug() {
    if (!this.plugin.settings.kbDebug) {
      this.kbDebugEl?.remove();
      this.kbDebugEl = null;
      return;
    }
    if (!this.kbDebugEl || !this.kbDebugEl.isConnected)
      this.kbDebugEl = this.uiDoc.body.createDiv({ cls: "ip-kb-debug" });
    const r = this.contentEl.getBoundingClientRect();
    const f = this.contentEl.querySelector(":scope > .ip-footer")?.getBoundingClientRect();
    const sab = getComputedStyle(this.uiDoc.body).getPropertyValue("--safe-area-inset-bottom").trim() || "-";
    const d = { ...this.kbDebug, rootTop: Math.round(r.top), rootBot: Math.round(r.bottom), footBot: f ? Math.round(f.bottom) : "-", padB: getComputedStyle(this.contentEl).paddingBottom, sab, leafBot: Math.round(this.containerEl.getBoundingClientRect().bottom), pinned: this.kbPinned, unclipped: this.kbUnclipped.length };
    this.kbDebugEl.setText(Object.entries(d).map(([k, v]) => `${k} ${v}`).join(" · "));
  }
  private kbFocusHandler?: () => void;
  private kbEventH = 0;
  kbDebug: Record<string, unknown> = {};
  private kbShow?: (e: Event) => void;
  private kbHide?: () => void;
  private removeKeyboardViewportFix() {
    this.kbLeafObs?.disconnect();
    this.kbLeafObs = undefined;
    this.unclip(false);
    this.kbGrip?.remove();
    this.kbGrip = null;
    this.kbApply = undefined;
    this.kbDebugEl?.remove();
    this.kbDebugEl = null;
    if (this.kbShow) for (const n of ["keyboardWillShow", "keyboardDidShow"]) window.removeEventListener(n, this.kbShow);
    if (this.kbHide) for (const n of ["keyboardWillHide", "keyboardDidHide"]) window.removeEventListener(n, this.kbHide);
    this.kbShow = this.kbHide = undefined;
    const vv = window.visualViewport;
    if (vv && this.vvHandler) {
      vv.removeEventListener("resize", this.vvHandler);
      vv.removeEventListener("scroll", this.vvHandler);
    }
    if (this.kbFocusHandler && this.contentEl) {
      this.contentEl.removeEventListener("focusin", this.kbFocusHandler);
      this.contentEl.removeEventListener("focusout", this.kbFocusHandler);
    }
    this.vvHandler = undefined;
    this.kbFocusHandler = undefined;
    this.kbPinned = false;
    if (this.contentEl) {
      this.contentEl.removeClass("ip-kb-pinned");
      this.kbUnpinStyles?.();
      this.kbUnpinStyles = null;
      for (const k of ["position", "top", "left", "width", "height", "z-index"]) this.contentEl.style.removeProperty(k);
    }
  }

  // ---- toolbar --------------------------------------------------------------
  // A compact icon button (used in the top strip and footer).
  private iconBtn(
    parent: HTMLElement,
    icon: string,
    title: string,
    onClick: (e: MouseEvent) => void,
    label?: string
  ): HTMLButtonElement {
    const b = parent.createEl("button", { cls: "ip-iconbtn" });
    b.setAttribute("aria-label", title);
    b.setAttribute("title", title);
    const ic = b.createSpan({ cls: "ip-ic" });
    setIcon(ic, icon);
    if (label) b.createSpan({ cls: "ip-iconbtn-lbl", text: label });
    b.onclick = (e) => onClick(e);
    return b;
  }

  // A vertical tool-rail button: icon over a tiny caption (BOOX style).
  private sideBtn(
    parent: HTMLElement,
    icon: string,
    label: string,
    onClick: (e: MouseEvent) => void,
    key?: string
  ): HTMLButtonElement {
    const b = parent.createEl("button", { cls: "ip-sidebtn" });
    b.setAttribute("aria-label", label);
    const ic = b.createDiv({ cls: "ip-sidebtn-ic" });
    setIcon(ic, icon);
    b.createDiv({ cls: "ip-sidebtn-lbl", text: label });
    b.onclick = (e) => onClick(e);
    this.railItems.push({ b, icon, label, run: onClick });
    if (key) this.toolButtons[key] = b;
    return b;
  }

  // Slim top strip: the pen presets (BOOX style) on the left, undo/redo +
  // export on the right.
  private buildTopbar(root: HTMLElement) {
    const bar = root.createDiv({ cls: "ip-topbar" });
    this.toolbarEl = bar;
    this.presetRowEl = bar.createDiv({ cls: "ip-presets" });
    this.renderPresets();
    bar.createDiv({ cls: "ip-spacer" });
    this.iconBtn(bar, "undo-2", "Undo", () => this.undo());
    this.iconBtn(bar, "redo-2", "Redo", () => this.redo());
    bar.createDiv({ cls: "ip-sep" });
    // (ip-wide: not on a narrow screen, where they are under ⋯)
    this.iconBtn(bar, "columns-2", "Split view: the book, another page or a note beside this page", () => this.toggleSplit(), "Split").addClass("ip-wide");
    this.iconBtn(bar, "download", "Export a PDF, or bring in ink written on it elsewhere", (e) => this.pdfMenu(e), "Export").addClass("ip-wide");
    this.quickBtn = this.iconBtn(bar, "sliders-horizontal", "Quick settings: battery saver and other switches", () => this.quick.toggle(), "Quick");
    this.quickBtn.setAttr("aria-expanded", "false");
    this.updateQuick();
  }

  // ---- quick settings (the switches at hand) -------------------------------------
  private quickBtn?: HTMLButtonElement;
  private quick: QuickPanel; // (made in the constructor)
  // The battery saver was switched: start or stop what it pauses.
  saverChanged() {
    this.applyLayoutSettings();
    this.scheduleAutoOcr();
  }
  toggleQuick() {
    this.quick.toggle();
  }
  // Keep the top bar on one row when it can: if its buttons don't fit beside
  // the pens, they go without the words next to their icons.
  private fitTopbar() {
    const bar = this.toolbarEl;
    const pens = this.presetRowEl;
    if (!bar || !this.quickBtn) return;
    bar.removeClass("ip-narrow");
    if (this.compact) return; // (one row that scrolls, without words)
    if (this.quickBtn.offsetTop >= pens.offsetTop + pens.offsetHeight - 4) bar.addClass("ip-narrow");
  }

  // ---- small screens ---------------------------------------------------------------
  private compact = false; // a narrow notebook (a phone, a narrow pane)
  private phoneObs?: MutationObserver;
  covered = ""; // (for the device report)
  // Fit the bars to the space there is: clear of Obsidian's floating buttons,
  // one row at the top and at the bottom on a narrow screen, and every tool
  // of the rail within reach.
  fitScreen() {
    const root = this.rootEl;
    if (!root || !this.toolbarEl) return;
    if (!this.kbPinned) {
      const c = coveredBottom(root, this.plugin.settings.phoneBottom);
      const t = coveredTop(root);
      this.covered = `bottom ${c.px} px (${c.from}), top ${t == null ? "as Obsidian has it" : `${t} px`}`;
      root.style.setProperty("--ip-bottom", `${c.px}px`);
      root.toggleClass("ip-fit-top", t != null);
      if (t != null) root.style.setProperty("--ip-top", `${t}px`);
    }
    const w = root.clientWidth;
    if (w > 0) {
      // a phone on its side, or with its keyboard open: little height
      const cs = getComputedStyle(root);
      const h = root.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      const low = this.uiDoc.body.hasClass("is-phone") && h < LOW_H;
      root.toggleClass("ip-low", low);
      const compact = w < COMPACT_W || low;
      if (compact !== this.compact) {
        this.compact = compact;
        root.toggleClass("ip-compact", compact);
        this.footerEl?.removeClass("ip-scrub-open");
      }
    }
    this.fitTopbar();
    this.fitRail();
  }
  private watchScreen() {
    // the status bar comes, goes and changes size (a computer)
    const bar = this.uiDoc.querySelector(".status-bar");
    if (bar) this.resizeObs?.observe(bar);
    if (!Platform.isMobile || typeof MutationObserver === "undefined") return;
    // Obsidian marks on <body> whether its buttons are shown
    const mark = () => ["is-phone", "is-hidden-nav", "is-floating-nav", "has-native-chrome", "auto-full-screen"].map((c) => this.uiDoc.body.classList.contains(c)).join();
    let was = mark();
    this.phoneObs = new MutationObserver(() => {
      const now = mark();
      if (now === was) return;
      was = now;
      this.fitScreen();
    });
    this.phoneObs.observe(this.uiDoc.body, { attributes: true, attributeFilter: ["class"] });
    // its buttons come in a moment after the view
    window.setTimeout(() => this.rootEl?.isConnected && this.fitScreen(), 600);
  }

  // The rail: smaller buttons when they don't all fit, and what still doesn't
  // goes under "More".
  private railItems: { b: HTMLButtonElement; icon: string; label: string; run: (e: MouseEvent) => void }[] = [];
  private railEl?: HTMLElement;
  private railMore?: HTMLButtonElement;
  private fitRail() {
    const side = this.railEl;
    const more = this.railMore;
    if (!side || !more || !side.clientHeight) return;
    const fits = () => side.scrollHeight <= side.clientHeight + 1;
    side.removeClass("ip-rail-mid");
    side.removeClass("ip-rail-small");
    more.addClass("ip-rail-off");
    for (const x of this.railItems) x.b.removeClass("ip-rail-off");
    if (fits()) return;
    side.addClass("ip-rail-mid");
    if (fits()) return;
    side.removeClass("ip-rail-mid");
    side.addClass("ip-rail-small");
    if (fits()) return;
    more.removeClass("ip-rail-off");
    for (const label of RAIL_LAST) {
      this.railItems.find((x) => x.label === label)?.b.addClass("ip-rail-off");
      if (fits()) break;
    }
    this.markRailMore();
  }
  // The tool in use is under "More": show that there.
  private markRailMore() {
    this.railMore?.toggleClass("ip-active", this.railItems.some((x) => x.b.hasClass("ip-rail-off") && x.b.hasClass("ip-active")));
  }
  private railMoreMenu(evt: MouseEvent) {
    const m = new Menu();
    for (const x of this.railItems)
      if (x.b.hasClass("ip-rail-off"))
        m.addItem((i) => i.setTitle(x.label).setIcon(x.icon).setChecked(x.b.hasClass("ip-active")).onClick(() => x.run(evt)));
    m.showAtMouseEvent(evt);
  }

  // The button shows when the battery saver is on.
  private updateQuick() {
    const b = this.quickBtn;
    if (!b) return;
    const on = this.plugin.batterySaver;
    b.toggleClass("ip-saver", on);
    const ic = b.querySelector<HTMLElement>(".ip-ic");
    if (ic) setIcon(ic, on ? "battery-low" : "sliders-horizontal");
    const name = on ? "Quick settings (battery saver is on)" : "Quick settings: battery saver and other switches";
    b.setAttr("aria-label", name);
    b.setAttr("title", name);
    this.quick.draw();
  }

  // ---- split view -------------------------------------------------------------
  split?: SplitPane;
  toggleSplit() {
    this.split?.toggle();
  }
  private splitHost(): SplitHost {
    return {
      app: this.app,
      nb: () => this.nb,
      current: () => this.current,
      filePath: () => this.file?.path ?? null,
      sourceDoc: () => this.ensureSourceDoc(),
      nearPdfPage: (i) => this.nearPdfPage(i),
      pageThumb: (p, w) => this.thumbUrl(p, w),
      goTo: (i) => this.go(i),
      changed: () => this.plugin.penHelper?.poke(),
    };
  }

  // ---- pen presets ----------------------------------------------------------
  private get presets(): PenPreset[] {
    return this.plugin.settings.presets;
  }
  private activePresetObj(): PenPreset {
    const list = this.presets;
    return list.find((p) => p.id === this.plugin.settings.activePreset) || list[0];
  }
  private renderPresets() {
    const row = this.presetRowEl;
    if (!row) return;
    row.empty();
    const activeId = this.plugin.settings.activePreset;
    const inkTool = this.tool === "pen" || this.tool === "highlighter";
    const scrolled = row.scrollLeft;
    this.presets.forEach((p, idx) => {
      const b = row.createEl("button", { cls: "ip-preset" });
      b.setAttr("aria-label", `${KIND_LABEL[presetKind(p)]} ${mmLabel(p.size)} mm, ${colorName(p.color)}`);
      b.createDiv({ cls: "ip-preset-w", text: mmLabel(p.size) });
      const ic = b.createDiv({ cls: "ip-preset-ic" });
      setIcon(ic, KIND_ICON[presetKind(p)]);
      const dot = b.createDiv({ cls: "ip-preset-col" });
      dot.style.background = p.color;
      if (p.id === activeId && inkTool) b.addClass("ip-active");
      b.onclick = () => {
        const wasActive = this.plugin.settings.activePreset === p.id && this.tool === p.tool;
        this.applyPreset(p, true); // re-renders the row
        const fresh = (this.presetRowEl?.children[idx] as HTMLElement) || b;
        if (wasActive) this.openPresetPop(p, fresh);
        else this.closePresetPop();
      };
    });
    if (this.presets.length < 10) {
      const add = row.createEl("button", { cls: "ip-preset ip-preset-add" });
      add.setAttr("aria-label", "Add a pen preset");
      setIcon(add.createDiv({ cls: "ip-preset-ic" }), "plus");
      add.onclick = () => {
        const base = this.activePresetObj();
        const np: PenPreset = { ...base, id: presetId() };
        this.presets.push(np);
        this.applyPreset(np, true);
        const btns = this.presetRowEl.querySelectorAll(".ip-preset:not(.ip-preset-add)");
        this.openPresetPop(np, btns[btns.length - 1] as HTMLElement);
      };
    }
    this.fitTopbar();
    // (narrow screen: the row scrolls; keep its place and the pen in use in it)
    row.scrollLeft = scrolled;
    const act = row.querySelector<HTMLElement>(".ip-active");
    if (act && row.scrollWidth > row.clientWidth) {
      const a = act.getBoundingClientRect(),
        r = row.getBoundingClientRect();
      if (a.left < r.left) row.scrollLeft -= r.left - a.left;
      else if (a.right > r.right) row.scrollLeft += a.right - r.right;
    }
  }
  // Make `p` the pen in use (tool, width, colour, pressure).
  private applyPreset(p: PenPreset, save: boolean) {
    const st = this.plugin.settings;
    st.activePreset = p.id;
    if (p.tool === "pen") st.lastPenPreset = p.id;
    else st.lastMarkPreset = p.id;
    this.color = p.color;
    this.size = p.size;
    this.ps = p.tool === "pen" ? p.ps : 0;
    this.penType = p.tool === "pen" ? p.pen ?? "ballpoint" : "ballpoint";
    if (this.tool !== "shape" || p.tool !== "pen") this.tool = p.tool;
    if (save) void this.plugin.saveSettings();
    if (this.toolbarEl) {
      this.clearSelection();
      this.updateToolButtons();
      this.updateTextLayerMode();
    }
  }
  // Rail "Pen" / "Mark": switch to the last preset of that type.
  private selectToolPreset(t: PresetTool) {
    const st = this.plugin.settings;
    const last = t === "pen" ? st.lastPenPreset : st.lastMarkPreset;
    let p = this.presets.find((x) => x.id === last && x.tool === t);
    if (!p) p = this.presets.find((x) => x.tool === t);
    if (!p) {
      p = {
        id: presetId(),
        tool: t,
        size: t === "pen" ? mmToPx(0.5) : mmToPx(5),
        color: t === "pen" ? "#111111" : "#fbc02d",
        ps: t === "pen" ? 0.5 : 0,
      };
      this.presets.push(p);
    }
    this.closePresetPop();
    this.applyPreset(p, true);
  }

  private closePresetPop() {
    this.presetPopOff?.();
    this.presetPopOff = undefined;
    this.presetPop?.remove();
    this.presetPop = undefined;
  }

  // The BOOX-like pen settings pop-up: type, preview, width slider with
  // steppers, pressure sensitivity, colours, delete.
  private openPresetPop(p: PenPreset, anchor: HTMLElement) {
    this.closePresetPop();
    const root = this.contentEl;
    const pop = root.createDiv({ cls: "ip-preset-pop" });
    this.presetPop = pop;
    let saveT: number | null = null;
    const persist = () => {
      if (saveT) window.clearTimeout(saveT);
      saveT = window.setTimeout(() => void this.plugin.saveSettings(), 400);
    };
    const changed = () => {
      this.applyPreset(p, false);
      persist();
      refresh();
      this.renderPresets();
    };

    // header
    const head = pop.createDiv({ cls: "ip-pp-head" });
    const title = head.createDiv({ cls: "ip-pp-title" });
    const del = head.createEl("button", { cls: "ip-iconbtn ip-pp-del" });
    setIcon(del, "trash-2");
    del.setAttr("aria-label", "Delete this preset");
    del.onclick = () => {
      if (this.presets.length <= 1) {
        new Notice("Keep at least one pen preset.");
        return;
      }
      const i = this.presets.indexOf(p);
      if (i >= 0) this.presets.splice(i, 1);
      const next = this.presets[Math.max(0, i - 1)];
      this.closePresetPop();
      this.applyPreset(next, true);
      this.renderPresets();
    };

    // type row (the five pen feels + marker), then a preview
    const typeRow = pop.createDiv({ cls: "ip-pp-types" });
    const typeBtns: Partial<Record<PresetKind, HTMLElement>> = {};
    for (const k of PRESET_KINDS) {
      const tb = typeRow.createEl("button", { cls: "ip-pp-type" });
      tb.setAttr("aria-label", KIND_LABEL[k]);
      setIcon(tb.createDiv({ cls: "ip-pp-type-ic" }), KIND_ICON[k]);
      tb.createDiv({ cls: "ip-pp-type-lbl", text: KIND_LABEL[k] });
      tb.onclick = () => {
        if (presetKind(p) === k) return;
        const wasMark = p.tool === "highlighter";
        const wasBrush = p.tool === "pen" && p.pen === "brush";
        if (k === "highlighter") {
          p.tool = "highlighter";
          delete p.pen;
          p.size = Math.max(p.size, mmToPx(4));
          if (p.color === "#111111" || p.color === "#444444") p.color = "#fbc02d";
        } else {
          p.tool = "pen";
          if (k === "ballpoint") delete p.pen;
          else p.pen = k;
          if (wasMark) {
            p.size = mmToPx(k === "brush" ? 1.5 : 0.5);
            if (p.color === "#fbc02d") p.color = "#111111";
          }
          if (k === "brush" && pxToMm(p.size) < 0.8) p.size = mmToPx(1.5);
          if (wasBrush && pxToMm(p.size) > 1) p.size = mmToPx(0.5);
          if (k === "pencil" && p.ps < 0.3) p.ps = 0.6;
        }
        p.size = clampWidth(p.tool, p.size, p.pen);
        changed();
      };
      typeBtns[k] = tb;
    }
    const preview = pop.createEl("canvas", { cls: "ip-pp-preview" });
    preview.width = 840;
    preview.height = 120;

    // line width
    const wSec = pop.createDiv({ cls: "ip-pp-sec" });
    const wHead = wSec.createDiv({ cls: "ip-pp-row" });
    wHead.createDiv({ cls: "ip-pp-lbl", text: "Line width" });
    const stepper = wHead.createDiv({ cls: "ip-pp-stepper" });
    const minus = stepper.createEl("button", { cls: "ip-pp-step" });
    setIcon(minus, "chevron-left");
    const wVal = stepper.createDiv({ cls: "ip-pp-val" });
    const plus = stepper.createEl("button", { cls: "ip-pp-step" });
    setIcon(plus, "chevron-right");
    const wSlider = wSec.createEl("input", { cls: "ip-pp-slider ip-pp-wedge" });
    wSlider.type = "range";
    const stepBy = (dir: number) => {
      const r = widthRange(p);
      p.size = clampWidth(p.tool, mmToPx(pxToMm(p.size) + dir * r.step), p.pen);
      changed();
    };
    minus.onclick = () => stepBy(-1);
    plus.onclick = () => stepBy(1);
    wSlider.oninput = () => {
      p.size = clampWidth(p.tool, mmToPx(Number(wSlider.value)), p.pen);
      changed();
    };

    // pressure sensitivity (pen only)
    const pSec = pop.createDiv({ cls: "ip-pp-sec" });
    const pHead = pSec.createDiv({ cls: "ip-pp-row" });
    pHead.createDiv({ cls: "ip-pp-lbl", text: "Pressure sensitivity" });
    const pVal = pHead.createDiv({ cls: "ip-pp-val" });
    const pSlider = pSec.createEl("input", { cls: "ip-pp-slider" });
    pSlider.type = "range";
    pSlider.min = "0";
    pSlider.max = "100";
    pSlider.step = "10";
    pSlider.oninput = () => {
      p.ps = Number(pSlider.value) / 100;
      changed();
    };

    // colours
    const cSec = pop.createDiv({ cls: "ip-pp-sec" });
    const cHead = cSec.createDiv({ cls: "ip-pp-row" });
    cHead.createDiv({ cls: "ip-pp-lbl", text: "Colors" });
    const cName = cHead.createDiv({ cls: "ip-pp-val" });
    const grid = cSec.createDiv({ cls: "ip-pp-colors" });
    const swatches: HTMLElement[] = [];
    for (const c of PEN_COLORS) {
      const sw = grid.createEl("button", { cls: "ip-pp-color" });
      sw.style.background = c.hex;
      sw.setAttr("aria-label", c.name);
      sw.dataset.hex = c.hex;
      sw.onclick = () => {
        p.color = c.hex;
        changed();
      };
      swatches.push(sw);
    }
    // your own colours: "＋" opens the system colour picker; the last 8 are kept
    const custRow = cSec.createDiv({ cls: "ip-pp-colors ip-pp-custom" });
    const picker = cSec.createEl("input", { cls: "ip-pp-picker" });
    picker.type = "color";
    const st = this.plugin.settings;
    const renderCustom = () => {
      custRow.empty();
      for (const hex of st.customColors) {
        const sw = custRow.createEl("button", { cls: "ip-pp-color" });
        sw.style.background = hex;
        sw.setAttr("aria-label", `Custom ${hex}`);
        sw.dataset.hex = hex;
        sw.onclick = () => {
          p.color = hex;
          changed();
        };
        swatches.push(sw);
      }
      const add = custRow.createEl("button", { cls: "ip-pp-color ip-pp-addcolor" });
      setIcon(add, "plus");
      add.setAttr("aria-label", "Custom colour…");
      add.onclick = () => {
        picker.value = p.color;
        picker.click();
      };
    };
    picker.addEventListener("input", () => {
      p.color = picker.value.toLowerCase();
      changed();
    });
    picker.addEventListener("change", () => {
      const hex = picker.value.toLowerCase();
      if (!PEN_COLORS.some((c) => c.hex === hex)) {
        st.customColors = [hex, ...st.customColors.filter((c) => c !== hex)].slice(0, 8);
        swatches.splice(PEN_COLORS.length);
        renderCustom();
      }
      p.color = hex;
      changed();
    });
    renderCustom();

    const refresh = () => {
      const r = widthRange(p);
      const kind = presetKind(p);
      title.setText(`${KIND_LABEL[kind]} ${mmLabel(p.size)}mm`);
      for (const k of Object.keys(typeBtns) as PresetKind[])
        typeBtns[k].toggleClass("ip-active", k === kind);
      wSlider.min = String(r.min);
      wSlider.max = String(r.max);
      wSlider.step = String(r.step);
      wSlider.value = String(pxToMm(p.size));
      wVal.setText(`${mmLabel(p.size)}mm`);
      pSec.toggle(p.tool === "pen" && p.pen !== "felt");
      pSlider.value = String(Math.round(p.ps * 100));
      pVal.setText(`${Math.round(p.ps * 100)}%`);
      cName.setText(`${colorName(p.color)} (${p.color.toUpperCase()})`);
      for (const sw of swatches)
        sw.toggleClass("ip-active", sw.dataset.hex.toLowerCase() === p.color.toLowerCase());
      this.drawPresetPreview(preview, p);
    };
    refresh();

    // A pop-up under the tapped preset; on a touch screen, if chosen in
    // settings, a full-width panel along the bottom (v0.28's default).
    const touch = !!root.closest(".ip-touch") || root.hasClass("ip-touch");
    const sheet = touch && this.plugin.settings.penPanel === "sheet";
    if (sheet) pop.addClass("ip-sheet");
    // position under the tapped preset, kept on screen
    const rr = root.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const pw = Math.min(440, rr.width - 16);
    pop.style.width = pw + "px";
    const left = Math.max(8, Math.min(rr.width - pw - 8, ar.left - rr.left + ar.width / 2 - pw / 2));
    pop.style.left = left + "px";
    pop.style.top = ar.bottom - rr.top + 6 + "px";
    // never past the bottom of the notebook: it scrolls inside instead
    // (its padding and border come on top of max-height)
    pop.style.maxHeight = Math.max(160, Math.round(rr.height - (ar.bottom - rr.top + 6) - 8 - 32)) + "px";
    if (sheet) for (const k of ["left", "top", "width", "max-height"]) pop.style.removeProperty(k);

    // close on a tap outside / Escape
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (pop.contains(t) || anchor.contains(t)) return;
      if (this.presetRowEl?.contains(t)) return; // preset buttons handle it
      this.closePresetPop();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") this.closePresetPop();
    };
    const d = this.uiDoc;
    d.addEventListener("pointerdown", onDown, true);
    d.addEventListener("keydown", onKey, true);
    this.presetPopOff = () => {
      d.removeEventListener("pointerdown", onDown, true);
      d.removeEventListener("keydown", onKey, true);
      if (saveT) {
        window.clearTimeout(saveT);
        void this.plugin.saveSettings();
      }
    };
  }

  // A sample squiggle drawn with the preset, like BOOX's pen preview.
  private drawPresetPreview(c: HTMLCanvasElement, p: PenPreset) {
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    // show the width at roughly the size it appears on the page
    const k = Math.max(0.35, Math.min(1, this.scale || 0.6));
    const pts: number[][] = [];
    // ~ handwriting sample spacing, so speed-dependent feels look right
    const N = Math.round(c.width / k / 5);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = 18 + t * (c.width - 36);
      const y = c.height / 2 + Math.sin(t * Math.PI * 3) * (c.height / 4) * (1 - t * 0.6);
      pts.push([x / k, y / k, 0.2 + 0.7 * Math.sin(Math.PI * t)]);
    }
    ctx.save();
    ctx.scale(k, k);
    drawStroke(ctx, {
      tool: p.tool,
      color: p.color,
      size: p.size,
      ps: p.tool === "pen" ? p.ps : 0,
      pen: p.tool === "pen" ? p.pen : undefined,
      points: pts,
    });
    ctx.restore();
  }

  // Left vertical tool rail (the primary tools), BOOX-style.
  private buildSidebar(body: HTMLElement) {
    const side = body.createDiv({ cls: "ip-side" });
    this.railEl = side;
    this.railItems = [];
    this.sideBtn(side, "pencil", "Pen", () => this.selectToolPreset("pen"), "pen");
    this.sideBtn(
      side,
      "highlighter",
      "Mark",
      () => this.selectToolPreset("highlighter"),
      "highlighter"
    );
    this.sideBtn(side, "shapes", "Shapes", (e) => this.shapeMenu(e), "shape");
    const er = this.sideBtn(side, "eraser", "Erase", (e) => {
      // like the pen presets: first tap picks the eraser, tapping it again
      // opens its options
      if (this.tool === "eraser" && !this.btnErase) this.eraserMenu(e);
      else this.setTool("eraser");
    }, "eraser");
    er.createDiv({ cls: "ip-sidebtn-dot" });
    this.sideBtn(side, "lasso", "Select", () => this.setTool("select"), "select");
    this.sideBtn(side, "hand", "Hand", () => this.setTool("hand"), "hand");
    this.sideBtn(side, "type", "Text", () => this.setTool("text"), "text");
    this.layersBtn = this.sideBtn(side, "layers", "Layers", () => this.toggleLayers());
    this.rulerBtn = this.sideBtn(side, "ruler", "Ruler", () => this.toggleRuler());
    this.rulerBtn.toggleClass("ip-active", !!this.ruler);
    this.layersBtn.createDiv({ cls: "ip-sidebtn-badge" });
    side.createDiv({ cls: "ip-side-sep" });
    this.sideBtn(side, "plus-circle", "Insert", (e) => this.insertMenu(e));
    this.sideBtn(side, "layout-grid", "Paper", (e) => this.openTemplateGallery(e));
    this.pagesBtn = this.sideBtn(side, "layout-dashboard", "Pages", () => this.openOverview());
    this.railMore = this.sideBtn(side, "more-horizontal", "More", (e) => this.railMoreMenu(e));
    this.railMore.addClass("ip-rail-off");
    this.railItems.pop(); // (not one of the tools it lists)
  }

  // Slim strip under the top bar that shows the notebook's tags/properties,
  // hidden entirely when there are none (keeps the chrome clean).
  private buildTagStrip(root: HTMLElement) {
    const bar = root.createDiv({ cls: "ip-tagstrip" });
    this.tagbarEl = bar.createDiv({ cls: "ip-tagbar" });
  }

  // The bottom-bar insert/editing menu: tag, property, link, image, verse, date.
  private insertMenu(evt: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i.setTitle("Link to a note…").setIcon("link").onClick(() => this.insertLinkFlow())
    );
    menu.addItem((i) =>
      i
        .setTitle("Image / attachment…")
        .setIcon("image")
        .onClick(() => this.insertImageFlow())
    );
    menu.addItem((i) =>
      i
        .setTitle("Take a photo…")
        .setIcon("camera")
        .onClick(() => this.insertImageFlow(true))
    );
    menu.addItem((i) => i.setTitle("Table…").setIcon("table").onClick(() => this.insertTableFlow()));
    menu.addItem((i) =>
      i
        .setTitle("Text box")
        .setIcon("type")
        .onClick(() => {
          this.setTool("text");
          new Notice("Text tool on: tap the page to write there, tap a text to change it, drag it to move it.");
        })
    );
    menu.addItem((i) =>
      i.setTitle("Bible verse…").setIcon("book-open").onClick(() => this.insertVerseFlow())
    );
    menu.addItem((i) =>
      i.setTitle("Bible verse study…").setIcon("book-open-check").onClick(() => void this.addStudyFlow())
    );
    menu.addItem((i) =>
      i.setTitle("Lined area… (drag a box)").setIcon("align-justify").onClick(() => this.startAreaPick())
    );
    const pa = this.pageRef?.areas?.length || 0;
    const allA = this.nb.pages.reduce((n, p) => n + (p.areas?.length || 0), 0);
    if (pa)
      menu.addItem((i) =>
        i.setTitle(`Remove lined areas on this page (${pa})`).setIcon("eraser").onClick(() => this.removeAreas(false))
      );
    if (allA > pa)
      menu.addItem((i) =>
        i.setTitle(`Remove lined areas on all pages (${allA})`).setIcon("eraser").onClick(() => this.removeAreas(true))
      );
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("Tag this page…").setIcon("hash").onClick(() => void this.tagPageFlow())
    );
    menu.addItem((i) =>
      i.setTitle("Tag this notebook…").setIcon("tags").onClick(() => this.addTagFlow())
    );
    menu.addItem((i) =>
      i
        .setTitle("Property…")
        .setIcon("list")
        .onClick(() => this.addPropertyFlow())
    );
    menu.addItem((i) =>
      i.setTitle("Date stamp").setIcon("calendar").onClick(() => this.insertDateStamp())
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("Link this page to a note…").setIcon("link").onClick(() => void this.linkPageFlow())
    );
    menu.addItem((i) =>
      i.setTitle("Copy link to this page").setIcon("copy").onClick(() => this.copyPageLink())
    );
    menu.addItem((i) =>
      i.setTitle("Copy embed of this page (shows it in a note)").setIcon("image").onClick(() => this.copyPageEmbed())
    );
    menu.addItem((i) =>
      i
        .setTitle("Open index note")
        .setIcon("file-text")
        .onClick(() => void this.openIndexNote())
    );
    menu.showAtMouseEvent(evt);
  }

  private updateToolButtons() {
    for (const t of ["pen", "highlighter", "eraser", "shape", "select", "hand", "text"])
      this.toolButtons[t]?.toggleClass("ip-active", this.tool === t);
    this.markRailMore();
    const eb = this.toolButtons["eraser"];
    if (eb) {
      const mode = this.plugin.settings.eraserMode || "stroke";
      if (eb.dataset.mode !== mode) {
        eb.dataset.mode = mode;
        const ic = eb.querySelector<HTMLElement>(".ip-sidebtn-ic");
        if (ic) {
          ic.empty();
          setIcon(ic, mode === "lasso" ? "circle-dashed" : mode === "box" ? "square-dashed" : mode === "partial" ? "scissors" : "eraser");
        }
      }
      const dot = eb.querySelector<HTMLElement>(".ip-sidebtn-dot");
      if (dot) {
        dot.toggle(!!this.eraseColor);
        if (this.eraseColor) dot.style.background = this.eraseColor;
      }
      eb.setAttr(
        "aria-label",
        `Erase (${mode === "lasso" ? "area" : mode === "box" ? "box" : "strokes"}${
          this.eraseColor ? ", only " + colorName(this.eraseColor).toLowerCase() : ""
        })`
      );
    }
    this.renderPresets();
  }
  // The tool to go back to once the thing just added is in its place, or the
  // text opened for editing is done (null: stay with this one).
  private toolBack: EditorTool | null = null;
  // the pen came down outside it: back to writing, but a mere tap is no dot
  private tapEnds = false;
  private setTool(t: EditorTool, back: EditorTool | null = null) {
    if (t !== "text" && this.tool === "text") this.endTyping();
    if (t !== "text" && this.tool === "text") this.sweepEmptyTexts();
    this.toolBack = back === t ? null : back;
    this.tool = t;
    if (t !== "pen" && t !== "highlighter") this.closePresetPop();
    this.clearSelection();
    this.updateToolButtons();
    this.updateTextLayerMode();
  }
  private shapeMenu(evt: MouseEvent) {
    const menu = new Menu();
    for (const k of SHAPE_ORDER)
      menu.addItem((item) =>
        item
          .setTitle(SHAPE_LABELS[k])
          .setChecked(this.tool === "shape" && this.shape === k)
          .onClick(() => {
            this.shape = k;
            this.setTool("shape");
          })
      );
    menu.showAtMouseEvent(evt);
  }

  // ---- footer ---------------------------------------------------------------
  // A calm footer (v0.28): page arrows around a scrubber you can drag to
  // any page, add page, zoom, and everything used less often under ⋯.
  private buildFooter(root: HTMLElement) {
    const f = root.createDiv({ cls: "ip-footer" });
    this.footerEl = f;
    this.iconBtn(f, "chevron-left", "Previous page", () => this.step(-1));
    const scrub = f.createDiv({ cls: "ip-scrub" });
    // the slider, with a small mark under it for every bookmarked page
    const track = scrub.createDiv({ cls: "ip-scrub-track" });
    const range = track.createEl("input", { cls: "ip-scrub-range", type: "range" });
    this.scrubMarksEl = track.createDiv({ cls: "ip-scrub-marks" });
    range.setAttribute("aria-label", "Go to page");
    range.min = "1";
    range.step = "1";
    this.scrubEl = range;
    this.pageLabelEl = scrub.createDiv({ cls: "ip-pagelabel", text: "1 / 1" });
    // while dragging only the number changes (cheap on e-ink); the page
    // turns when the pen lifts
    range.addEventListener("input", () =>
      this.pageLabelEl.setText(`${range.value} / ${this.nb.pages.length}`)
    );
    range.addEventListener("change", () => {
      f.removeClass("ip-scrub-open");
      this.go(Number(range.value) - 1);
    });
    // narrow screen: a tap on the page number shows the slider
    this.pageLabelEl.addEventListener("click", () => {
      if (this.compact) f.toggleClass("ip-scrub-open", !f.hasClass("ip-scrub-open"));
    });
    range.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.iconBtn(f, "chevron-right", "Next page", () => this.step(1));

    f.createDiv({ cls: "ip-sep" });
    this.iconBtn(f, "file-plus", "Add page", (e) => this.addPageMenu(e));
    this.bookmarkBtn = this.iconBtn(f, "bookmark", "Bookmark this page", () => this.toggleBookmark());

    f.createDiv({ cls: "ip-spacer" });
    this.iconBtn(f, "zoom-out", "Zoom out", () => this.zoomBtn(0.8)).addClass("ip-wide");
    this.iconBtn(f, "zoom-in", "Zoom in", () => this.zoomBtn(1.25)).addClass("ip-wide");
    this.iconBtn(f, "scan", "Fit width", () => this.initTransform(true));
    this.iconBtn(f, "more-horizontal", "More: page, tags, links, view", (e) => this.footerMore(e));
    this.updateViewButtons();
  }
  // ---- bookmarks (step 15) -----------------------------------------------------
  private footerEl?: HTMLElement;
  private bookmarkBtn?: HTMLButtonElement;
  private scrubMarksEl?: HTMLElement;
  private scrubMarksKey = "";
  // Bookmark the page (default: the one you are on) or take the bookmark off.
  toggleBookmark(i = this.current) {
    const p = this.nb.pages[i];
    if (!p) return;
    const set = (on: boolean) => {
      if (on) p.bookmark = true;
      else delete p.bookmark;
      this.updateBookmarkUi();
      this.panel?.refresh();
    };
    const was = !!p.bookmark;
    set(!was);
    this.pushUndo({ page: p, undo: () => set(was), do: () => set(!was) });
    this.markDirty();
    new Notice(was ? `Bookmark removed (page ${i + 1})` : `Page ${i + 1} bookmarked`);
  }
  // Go to the next (dir 1) / previous (-1) bookmarked page, wrapping around.
  stepBookmark(dir: 1 | -1) {
    const n = this.nb.pages.length;
    for (let k = 1; k <= n; k++) {
      const i = (((this.current + dir * k) % n) + n) % n;
      if (this.nb.pages[i].bookmark) {
        if (i !== this.current) this.go(i);
        return;
      }
    }
    new Notice("No bookmarked pages yet — tap the bookmark button at the bottom.");
  }
  // Search this notebook (Pages → Search): page titles, typed text, tables
  // and recognized handwriting.
  searchPages(q: string): { index: number; where: string; snippet: string }[] {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const out: { index: number; where: string; snippet: string }[] = [];
    const snip = (text: string, k: number) => {
      const a = Math.max(0, k - 40),
        b = Math.min(text.length, k + needle.length + 60);
      return (a > 0 ? "…" : "") + text.slice(a, b).replace(/\s+/g, " ") + (b < text.length ? "…" : "");
    };
    const look = (i: number, where: string, text: string | undefined) => {
      if (!text) return;
      const k = text.toLowerCase().indexOf(needle);
      if (k >= 0) out.push({ index: i, where, snippet: snip(text, k) });
    };
    this.nb.pages.forEach((p, i) => {
      look(i, "Title", p.title);
      for (const tb of p.texts || []) look(i, tb.link ? "Link" : "Text", tb.text || tb.link);
      for (const t of p.tables || []) look(i, "Table", t.cells.map((r) => r.join(" | ")).join("\n"));
      look(i, "Handwriting", p.ocr?.text);
      for (const c of p.clips || []) look(i, "Quote", c.quote);
    });
    return out;
  }
  hasBookmarks() {
    return this.nb.pages.some((p) => p.bookmark);
  }
  private updateBookmarkUi() {
    const on = !!this.nb.pages[this.current]?.bookmark;
    if (this.bookmarkBtn) {
      this.bookmarkBtn.toggleClass("ip-active", on);
      const t = on ? "Remove this page's bookmark" : "Bookmark this page";
      this.bookmarkBtn.setAttribute("aria-label", t);
      this.bookmarkBtn.setAttribute("title", t);
    }
    // a ribbon on bookmarked pages on screen
    for (const sl of this.slots) {
      let r = sl.wrapper.querySelector<HTMLElement>(":scope > .ip-ribbon");
      if (sl.page.bookmark && !r) sl.wrapper.createDiv({ cls: "ip-ribbon", attr: { "aria-label": "Bookmarked" } });
      else if (!sl.page.bookmark && r) r.remove();
    }
    // marks under the slider
    const n = this.nb.pages.length;
    const marks = this.nb.pages.map((p, i) => (p.bookmark ? i : -1)).filter((i) => i >= 0);
    const key = n + ":" + marks.join(",");
    if (this.scrubMarksEl && key !== this.scrubMarksKey) {
      this.scrubMarksKey = key;
      this.scrubMarksEl.empty();
      if (n > 1)
        for (const i of marks) {
          const m = this.scrubMarksEl.createDiv({ cls: "ip-scrub-mark" });
          m.style.left = `calc(8px + ${(i / (n - 1)).toFixed(4)} * (100% - 16px))`;
        }
    }
  }
  private footerMore(evt: MouseEvent) {
    const st = this.plugin.settings;
    const m = new Menu();
    if (this.compact) {
      // what the bars have on a wider screen
      m.addItem((i) => i.setTitle("Export or share…").setIcon("download").onClick(() => this.pdfMenu(evt)));
      m.addItem((i) => i.setTitle("Split view").setIcon("columns-2").onClick(() => this.toggleSplit()));
      m.addItem((i) => i.setTitle("Zoom in").setIcon("zoom-in").onClick(() => this.zoomBtn(1.25)));
      m.addItem((i) => i.setTitle("Zoom out").setIcon("zoom-out").onClick(() => this.zoomBtn(0.8)));
      m.addSeparator();
    }
    m.addItem((i) => i.setTitle("Duplicate page").setIcon("copy").onClick(() => this.duplicatePage()));
    m.addItem((i) => i.setTitle("Delete page").setIcon("trash-2").onClick(() => this.deletePage()));
    m.addSeparator();
    m.addItem((i) => i.setTitle("Tag this page").setIcon("hash").onClick(() => void this.tagPageFlow()));
    m.addItem((i) => i.setTitle("Search this notebook…").setIcon("search").onClick(() => this.openSearch()));
    m.addItem((i) => i.setTitle("Handwriting to text (this page)…").setIcon("type").onClick(() => this.pageToText()));
    if (this.hasBookmarks()) {
      m.addItem((i) => i.setTitle("Bookmarks…").setIcon("bookmark").onClick(() => this.openBookmarks()));
      m.addItem((i) => i.setTitle("Next bookmark").setIcon("chevrons-right").onClick(() => this.stepBookmark(1)));
    }
    m.addItem((i) => i.setTitle("Links of this page…").setIcon("link").onClick(() => this.pageLinkMenu(evt)));
    m.addSeparator();
    m.addItem((i) =>
      i
        .setTitle("Scroll lock (roll pages up and down)")
        .setIcon("move-vertical")
        .setChecked(!!st.scrollLock)
        .onClick(() => this.toggleScrollLock())
    );
    if (this.nb.pages.length > 1)
      m.addItem((i) =>
        i
          .setTitle("Continuous scrolling (one long column)")
          .setIcon("scroll-text")
          .setChecked(!!st.continuous)
          .onClick(() => this.toggleContinuous())
      );
    if (this.isLandscape() && !st.continuous)
      m.addItem((i) =>
        i
          .setTitle("Two pages side by side")
          .setIcon("book-open")
          .setChecked(!!st.spreadView)
          .onClick(() => this.toggleSpread())
      );
    m.addItem((i) => i.setTitle("Saved views…").setIcon("star").onClick(() => this.viewsMenu(evt)));
    if (this.plugin.penHelper)
      m.addItem((i) =>
        i.setTitle("Show where instant ink works").setIcon("scan").onClick(() => this.showHelperArea())
      );
    const clip = this.plugin.inkClipboard;
    if (clip) {
      m.addSeparator();
      m.addItem((i) =>
        i
          .setTitle(`Paste (${this.clipSummary(clip)})`)
          .setIcon("clipboard-paste")
          .onClick(() => this.pasteClip())
      );
    }
    m.showAtMouseEvent(evt);
  }

  private updatePageLabel() {
    this.split?.pageChanged();
    const cp = this.nb.pages[this.current];
    if (cp && this.file) this.plugin.rememberPage?.(this.file.path, cp.id, this.current);
    if (!this.pageLabelEl) return;
    const n = this.nb.pages.length;
    // (continuous scrolling: the page you are on, not the pages built)
    if (this.slots.length > 1 && !this.continuousActive()) {
      const a = this.slots[0].index + 1;
      const b = this.slots[this.slots.length - 1].index + 1;
      // the active page is the one in bold
      this.pageLabelEl.empty();
      const sa = this.pageLabelEl.createSpan({ text: String(a) });
      this.pageLabelEl.createSpan({ text: "–" });
      const sb = this.pageLabelEl.createSpan({ text: String(b) });
      this.pageLabelEl.createSpan({ text: ` / ${n}` });
      (this.current + 1 === a ? sa : sb).addClass("ip-curpage");
    } else this.pageLabelEl.setText(`${this.current + 1} / ${n}`);
    this.updateChapterLabel();
    this.updateBookmarkUi();
    if (this.scrubEl) {
      this.scrubEl.max = String(Math.max(1, n));
      this.scrubEl.value = String(this.current + 1);
      this.scrubEl.disabled = n < 2;
    }
  }
  // Left of the page slider: where this page is in its chapter of the PDF.
  private updateChapterLabel() {
    const src = this.nb.source?.path;
    const show = !!src && this.plugin.settings.chapterLeft !== false && !!this.pageLabelEl;
    if (!show) {
      this.chapterEl?.remove();
      this.chapterEl = undefined;
      return;
    }
    if (this.outlineCache?.path !== src) {
      if (!this.outlineLoading) {
        this.outlineLoading = true;
        void this.pdfOutline()
          .catch(() => [])
          .then(() => {
            this.outlineLoading = false;
            if (this.outlineCache?.path === src) this.updateChapterLabel();
          });
      }
      return;
    }
    const info = chapterInfo(
      this.outlineCache.items,
      this.nb.pages.map((p) => (p.kind === "pdf" ? p.pdfPage : undefined)),
      this.current
    );
    if (!info) {
      this.chapterEl?.remove();
      this.chapterEl = undefined;
      return;
    }
    if (!this.chapterEl || !this.chapterEl.isConnected) {
      // left of the page slider
      const scrub = this.pageLabelEl.parentElement ?? this.pageLabelEl;
      this.chapterEl = scrub.createDiv({ cls: "ip-chapterleft" });
      scrub.prepend(this.chapterEl);
      // tap: the table of contents
      this.chapterEl.onclick = () => {
        if (!this.panel) return;
        this.panel.open("outline");
        this.panelOrder = this.nb.pages.map((p) => p.id).join(",");
        this.pagesBtn?.toggleClass("ip-active", this.panel.isOpen());
      };
    }
    const label = chapterLabel(info);
    this.chapterEl.setText(chapterShort(info));
    const tip = `Page ${info.pos} of ${info.len} in this chapter; ${label}. ${info.title}${
      info.next ? ` — next: ${info.next}` : ""
    }`;
    this.chapterEl.setAttribute("aria-label", tip);
    this.chapterEl.setAttribute("title", tip);
  }
  private contentWidth() {
    return this.spreadEl?.offsetWidth || this.bg?.width || 1;
  }
  private go(index: number) {
    if (index < 0 || index >= this.nb.pages.length) return;
    this.clearSelection();
    const shown = this.slots.find((x) => x.index === index);
    if (this.continuousActive()) {
      // in the column already: scroll to its top; else build the column there
      if (shown && this.spreadEl?.isConnected) {
        if (this.hasSel()) this.clearSelection();
        this.activateSlot(shown);
        this.pan.y = 12 - shown.wrapper.offsetTop * this.scale;
        this.applyTransform();
        this.syncPanel();
        return;
      }
      this.current = index;
      this.columnAnchor = 12;
      void this.renderPage();
      return;
    }
    // already on screen (the other page of the spread): just make it active
    if (shown && this.slots.length > 1 && this.spreadEl?.isConnected) {
      this.activateSlot(shown);
      this.syncPanel();
      return;
    }
    this.current = index;
    void this.renderPage();
  }

  // ---- view transform -------------------------------------------------------
  private stageSize() {
    return {
      w: this.stageEl.clientWidth || 800,
      h: this.stageEl.clientHeight || 1000,
    };
  }
  private fitScale(): number {
    if (!this.bg) return 1;
    const { w } = this.stageSize();
    return (w - 24) / this.contentWidth();
  }
  private applyTransform() {
    const el = this.spreadEl || this.wrapper;
    if (!el) return;
    el.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.scale})`;
    // lets CSS keep the page edge a constant width on screen at any zoom
    el.style.setProperty("--ip-k", String(this.scale || 1));
    this.scheduleSharp();
    if (this.continuousActive()) this.scheduleColumnCheck();
    // a finger pan/zoom while the pen is down moves the page: re-measure
    if (this.strokeRect && this.liveCanvas)
      this.strokeRect = this.liveCanvas.getBoundingClientRect();
    if (this.hasSel()) this.placeSelBar();
    if (this.tool === "text") this.placeTextBar();
    if (this.wordBarEl) this.placeWordBar();
    // the fast layer is in screen space: anything on it is now misplaced
    this.fastClearNow();
    if (this.fastOn && this.drawing && this.fastBegin()) {
      this.liveIdx = 0;
      this.drawFreeLive();
    }
  }
  // Fit the page to the width, or with keep=true (a page change) keep the
  // current zoom and position, only nudged so the new page stays on screen.
  private initTransform(refresh = false, keep = false) {
    if (!this.bg) return;
    const prev = keep && this.viewReady ? { s: this.scale, x: this.pan.x, y: this.pan.y } : null;
    const { w } = this.stageSize();
    this.scale = this.fitScale();
    this.pan.x = Math.max(12, (w - this.contentWidth() * this.scale) / 2);
    this.pan.y = 12;
    if (this.keepView) {
      this.scale = this.keepView.scale;
      this.pan.x = this.keepView.x;
      this.keepView = null;
    } else if (prev) {
      this.scale = prev.s;
      this.pan.x = prev.x;
      this.pan.y = prev.y;
      this.keepOnScreen();
    }
    this.viewReady = true;
    // continuous scrolling: the column starts a page or two earlier; show
    // the current page, not the column's top
    if (!prev && this.continuousActive()) {
      const sl = this.slots.find((x) => x.index === this.current);
      if (sl) this.pan.y = 12 - sl.wrapper.offsetTop * this.scale;
    }
    // back in a notebook: where you were in it
    if (this.restoreSpot && !prev) {
      const sp = this.restoreSpot;
      this.restoreSpot = null;
      this.applySpot(sp);
      const sl = this.slots.find((x) => x.index === this.current);
      if (sl && this.continuousActive()) this.columnAnchor = this.pan.y + sl.wrapper.offsetTop * this.scale;
      return;
    }
    if (this.scrollToEnd) {
      // arrived from the next page by scrolling up: show this page's bottom
      this.scrollToEnd = false;
      const H = this.contentHeight();
      const { h } = this.stageSize();
      if (H > h) this.pan.y = h - 12 - H;
    }
    this.applyTransform();
    if (refresh) void 0;
  }
  // Pages can differ in size: keep the page covering the screen (when it is
  // bigger than the screen) or fully visible (when smaller).
  private keepOnScreen() {
    const { w, h } = this.stageSize();
    const W = this.contentWidth() * this.scale;
    const H = this.contentHeight();
    const fit = (v: number, size: number, screen: number) => {
      const a = 12,
        b = screen - 12 - size;
      return Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
    };
    this.pan.x = fit(this.pan.x, W, w);
    this.pan.y = fit(this.pan.y, H, h);
  }
  private clampScale(s: number) {
    return Math.max(0.05, Math.min(16, s));
  }
  private zoomAround(px: number, py: number, factor: number) {
    const ns = this.clampScale(this.scale * factor);
    const cx = (px - this.pan.x) / this.scale;
    const cy = (py - this.pan.y) / this.scale;
    this.pan.x = px - cx * ns;
    this.pan.y = py - cy * ns;
    this.scale = ns;
    this.applyTransform();
  }
  private zoomBtn(factor: number) {
    const { w, h } = this.stageSize();
    this.zoomAround(w / 2, h / 2, factor);
  }

  // ---- saved views (favorites) ----------------------------------------------
  private viewsMenu(evt: MouseEvent) {
    const menu = new Menu();
    const favs = this.nb.favorites ?? [];
    if (!favs.length)
      menu.addItem((i) => i.setTitle("No saved views yet").setDisabled(true));
    favs.forEach((fav, idx) => {
      menu.addItem((i) =>
        i
          .setTitle(`★ ${fav.name}  (p.${fav.page + 1})`)
          .onClick(() => this.applyFavorite(fav))
      );
      menu.addItem((i) =>
        i.setTitle(`   ✕ delete "${fav.name}"`).onClick(() => {
          this.nb.favorites.splice(idx, 1);
          this.markDirty();
        })
      );
    });
    menu.addSeparator();
    menu.addItem((i) =>
      i.setTitle("＋ Save current view…").onClick(() => this.saveCurrentView())
    );
    menu.showAtMouseEvent(evt);
  }
  private async saveCurrentView() {
    const { w, h } = this.stageSize();
    const fit = this.fitScale();
    const zoom = this.scale / fit;
    const cx = (w / 2 - this.pan.x) / this.scale;
    const cy = (h / 2 - this.pan.y) / this.scale;
    const name = await captureHandwrittenText(this.app, this.plugin, {
      title: "Name this view",
      applyLabel: "Save",
    });
    if (!name) return;
    (this.nb.favorites ?? (this.nb.favorites = [])).push({
      name,
      page: this.current,
      zoom,
      cx,
      cy,
    });
    this.markDirty();
    new Notice(`Saved view "${name}"`);
  }
  private async applyFavorite(fav: Favorite) {
    if (fav.page !== this.current && fav.page < this.nb.pages.length) {
      this.current = fav.page;
      await this.renderPage();
    }
    const { w, h } = this.stageSize();
    this.scale = this.clampScale(this.fitScale() * fav.zoom);
    this.pan.x = w / 2 - fav.cx * this.scale;
    this.pan.y = h / 2 - fav.cy * this.scale;
    this.applyTransform();
  }

  // ---- page operations ------------------------------------------------------
  private addPageMenu(evt: MouseEvent) {
    const menu = new Menu();
    // in a verse study: more room for the same passage, or the next one
    const study = studyBefore(this.nb.pages, this.current + 1);
    if (study) {
      menu.addItem((i) =>
        i
          .setTitle(study.passage ? `Another study page: ${study.passage}` : "Another study page")
          .setIcon("copy-plus")
          .onClick(() => {
            this.current = studyEnd(this.nb.pages, this.current, true);
            this.addPage(study.template, undefined, study.passage);
          })
      );
      menu.addItem((i) =>
        i.setTitle("Study another passage…").setIcon("book-open-check").onClick(() => void this.addStudyFlow())
      );
      menu.addSeparator();
    }
    TEMPLATE_GROUPS.forEach((g, gi) => {
      if (gi) menu.addSeparator();
      for (const t of g.ids)
        menu.addItem((item) =>
          item.setTitle(TEMPLATE_LABELS[t]).onClick(() => this.addPage(t))
        );
    });
    const mine = this.plugin.settings.userTemplates;
    if (mine.length) {
      menu.addSeparator();
      for (const u of mine)
        menu.addItem((item) =>
          item
            .setTitle(u.name)
            .setIcon("image")
            .onClick(() => this.addPage("image", u))
        );
    }
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Custom ruling…")
        .setIcon("ruler")
        .onClick(() => this.addPage("custom"))
    );
    menu.addItem((item) =>
      item
        .setTitle("Import my own template…")
        .setIcon("upload")
        .onClick(async () => {
          const u = await importTemplateFromDevice(this.plugin);
          if (u) this.addPage("image", u);
        })
    );
    menu.showAtMouseEvent(evt);
  }
  // A fresh page using `template` (or the notebook defaults for its ruling /
  // background image).
  // `passage`: a page of a verse study; a study sheet goes on with the passage
  // of the page before it.
  private makePage(template: TemplateId, user?: UserTemplate, at = this.current + 1, passage?: string): Page {
    const page = this.emptyPage(template, user);
    if (passage !== undefined) fillStudySheet(page, passage);
    else if (STUDY_SHEETS.includes(template)) fillStudySheet(page, studyBefore(this.nb.pages, at)?.passage);
    return page;
  }
  private emptyPage(template: TemplateId, user?: UserTemplate): Page {
    const rule =
      template === "custom" && this.nb.defaultRule ? { ...this.nb.defaultRule } : undefined;
    const page = newTemplatePage(template, this.nb.pageSize, rule, {
      orientation: this.nb.orientation,
      bgColor: this.nb.defaultBgColor,
    });
    // in a PDF notebook a new page is the size of the PDF page beside it
    // (the book's pages), not A4, on screen and in the export
    const near = this.nearPdfPage(this.current);
    if (near) {
      page.w = near.w;
      page.h = near.h;
    }
    if (template === "image") {
      const path = user ? user.path : this.nb.defaultBgImage;
      const aspect = user ? user.h / user.w : this.nb.defaultBgAspect;
      if (path) {
        page.bgImage = path;
        if (aspect && isFinite(aspect)) page.h = Math.round(page.w * aspect);
      } else page.template = "lined";
    }
    return page;
  }
  // The PDF page nearest to page i (itself, then the closest before, then after).
  private nearPdfPage(i: number): Page | null {
    const ps = this.nb.pages;
    if (!this.nb.source || !ps.length) return null;
    for (let d = 0; d < ps.length; d++) {
      const a = ps[i - d], b = ps[i + d];
      if (a && a.kind === "pdf" && a.w && a.h) return a;
      if (b && b.kind === "pdf" && b.w && b.h) return b;
    }
    return null;
  }
  private addPage(template: TemplateId, user?: UserTemplate, passage?: string) {
    const page = this.makePage(template, user, undefined, passage);
    this.nb.pages.splice(this.current + 1, 0, page);
    this.nb.defaultTemplate = page.template || "lined";
    if (page.template === "image") {
      this.nb.defaultBgImage = page.bgImage;
      this.nb.defaultBgAspect = page.h / page.w;
    }
    this.current += 1;
    this.markDirty();
    void this.renderPage();
    if (template === "custom") this.openTemplateGallery();
  }

  // ---- template gallery -----------------------------------------------------
  private openTemplateGallery(evt?: MouseEvent) {
    const p = this.nb.pages[this.current];
    if (!p) return;
    if (p.kind !== "template") {
      // a PDF page keeps its own background: Paper offers lines on top of it
      this.pdfPaperMenu(evt);
      return;
    }
    new TemplateGalleryModal(this.app, {
      page: p,
      onApply: (scope, template, rule, user, setup) =>
        this.applyTemplate(scope, template, rule, user, setup),
      userTemplates: this.plugin.settings.userTemplates,
      onImport: (from) =>
        from === "device"
          ? importTemplateFromDevice(this.plugin)
          : importTemplateFromVault(this.plugin),
      onRemoveUser: (t) => {
        const list = this.plugin.settings.userTemplates;
        const i = list.indexOf(t);
        if (i >= 0) list.splice(i, 1);
        void this.plugin.saveSettings();
        new Notice(
          `Removed "${t.name}" from your templates (pages using it and the image file are kept).`
        );
      },
      loadImage: (path) => loadVaultImage(this.app, path),
    }).open();
  }
  private applyTemplate(
    scope: ApplyScope,
    template: TemplateId,
    rule?: RuleSpec,
    user?: UserTemplate,
    setup?: PageSetup
  ) {
    const assign = (pg: Page) => {
      const wasImage = !!pg.bgImage;
      if (template !== "versestudy") pg.emaw = undefined;
      else if (pg.template !== template) pg.emaw = 2;
      // (the verse at the top stays above another kind of study page)
      if (!isStudyPage(template)) pg.sheetTop = undefined;
      pg.template = template;
      pg.rule = template === "custom" && rule ? { ...rule } : undefined;
      if (setup) pg.bgColor = setup.bgColor.toLowerCase() === "#ffffff" ? undefined : setup.bgColor;
      if (template === "image" && user) {
        pg.bgImage = user.path;
        pg.h = Math.round(pg.w * (user.h / user.w));
        return;
      }
      pg.bgImage = undefined;
      if (setup && setup.size) {
        const d = pageDims(setup.size, setup.orientation);
        pg.w = d.w;
        pg.h = d.h;
      } else if (wasImage) {
        // back from an image template: restore the notebook's page shape
        const d = pageDims(this.nb.pageSize, this.nb.orientation);
        pg.w = d.w;
        pg.h = d.h;
      }
    };
    if (scope === "all") {
      for (const pg of this.nb.pages) if (pg.kind === "template") assign(pg);
    } else {
      const p = this.nb.pages[this.current];
      if (p && p.kind === "template") assign(p);
    }
    if (scope === "default") {
      this.nb.defaultTemplate = template;
      this.nb.defaultRule =
        template === "custom" && rule ? { ...rule } : undefined;
      this.nb.defaultBgImage = template === "image" && user ? user.path : undefined;
      if (setup) {
        if (setup.size) this.nb.pageSize = setup.size;
        this.nb.orientation = setup.orientation;
        this.nb.defaultBgColor =
          setup.bgColor.toLowerCase() === "#ffffff" ? undefined : setup.bgColor;
      }
      this.nb.defaultBgAspect = template === "image" && user ? user.h / user.w : undefined;
    }
    this.markDirty();
    void this.renderPage();
  }
  private duplicatePage() {
    const p = this.nb.pages[this.current];
    const copy = copyOf(p);
    copy.id = uid();
    // the copy's clips get their own ids (links point at the original)
    for (const c of copy.clips || []) {
      const nid = uid();
      for (const st of copy.strokes)
        if (st.cid) st.cid = st.cid.map((x) => (x === c.id ? nid : x));
      c.id = nid;
      c.snapshot = undefined;
      c.sig = undefined;
    }
    for (const t of copy.tables || []) t.id = uid();
    this.nb.pages.splice(this.current + 1, 0, copy);
    this.current += 1;
    this.markDirty();
    void this.renderPage();
  }
  private reorderPage(from: number, to: number) {
    if (to < 0 || to >= this.nb.pages.length) return;
    const [p] = this.nb.pages.splice(from, 1);
    this.nb.pages.splice(to, 0, p);
    if (this.current === from) this.current = to;
    this.markDirty();
  }
  private deletePage() {
    if (this.nb.pages.length <= 1) {
      new Notice("A notebook needs at least one page.");
      return;
    }
    this.nb.pages.splice(this.current, 1);
    if (this.current >= this.nb.pages.length)
      this.current = this.nb.pages.length - 1;
    this.markDirty();
    void this.renderPage();
  }

  // ---- InkPages Pen (BOOX helper app) ---------------------------------------
  // Should the helper's instant preview replace our own live ink?
  private helperArea: number[][] | null = null;
  private helperChecked = 0;
  private helperMap: [number, number, number] = [0, 0, 1];
  // Are the stroke's new points inside the area the app really draws in?
  private helperCovers(): boolean {
    const a = this.helperArea;
    if (!a) return true; // older app: trust it
    const [L, T, k] = this.helperMap;
    const pts = this.cur;
    for (let i = this.helperChecked; i < pts.length; i++) {
      const x = L + pts[i][0] * k,
        y = T + pts[i][1] * k;
      if (!a.some((b) => x >= b[0] + 2 && x <= b[2] - 2 && y >= b[1] + 2 && y <= b[3] - 2)) return false;
    }
    this.helperChecked = pts.length;
    return true;
  }
  private helperDraws(): boolean {
    const h = this.plugin.penHelper;
    return (
      !!h &&
      h.drawing &&
      !this.plugin.settings.penHelperOwnInk &&
      (this.tool === "pen" || this.tool === "highlighter")
    );
  }
  isDrawingNow() {
    return this.drawing;
  }
  // Where the helper may draw, and with which pen. Inactive (with a reason)
  // whenever a pen stroke on the page wouldn't make ink right now.
  helperState(): HelperState {
    const base = {
      dpr: window.devicePixelRatio || 1,
      vw: window.innerWidth,
      vh: window.innerHeight,
      rects: [] as Box[],
      ex: [] as Box[],
      w: 0,
      color: "#000000",
      style: "pencil" as HelperState["style"],
      refresh: 600,
      quiet: 2500,
      inkAt: this.inkAt,
      inkRev: this.inkRev,
    };
    const look = helperLookOf(this.plugin.settings);
    base.refresh = look.refresh;
    base.quiet = look.quiet;
    const off = (why: string): HelperState => ({ active: false, why, ...base });
    if (this.uiDoc.hidden) return off("Obsidian is in the background");
    if (!this.stageEl || !this.stageEl.isConnected || !this.slots.length) return off("no page on screen");
    // the eraser, with the pen button switching back: the app listens only
    const listen = this.tool === "eraser" && this.btnMode() === "toggle";
    if (!listen && this.tool !== "pen" && this.tool !== "highlighter") return off(`the ${this.tool} tool is selected`);
    if (this.areaPickOn) return off("drawing a lined area");
    if (this.split?.dragging) return off("resizing the split view");
    if (this.hasSel()) return off("something is selected");
    if (this.uiDoc.querySelector(".modal-container, .menu, .suggestion-container")) return off("a menu or dialog is open");
    if (this.presetPopOpen() || (this.layersEl && this.layersEl.isConnected)) return off("a pen or layers panel is open");
    if (this.quick.open) return off("the quick settings are open");
    if (this.footerEl?.hasClass("ip-scrub-open")) return off("the page slider is open");
    const ae = this.uiDoc.activeElement as HTMLElement | null;
    if (ae && (ae.isContentEditable || ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) return off("typing");
    const p = this.pageRef;
    if (p && p.layers && p.layers.length > 1) {
      const l = this.activeLayer(p);
      if (l.locked || l.hidden) return off("the active layer is locked or hidden");
    }
    const stage: Box = boxOf(this.stageEl.getBoundingClientRect());
    const viewport: Box = [0, 0, window.innerWidth, window.innerHeight];
    const area = clip(stage, viewport);
    if (!area) return off("the notebook is not visible");
    let scale = 0;
    for (const sl of this.slots) {
      const r = sl.wrapper.getBoundingClientRect();
      const c = clip(boxOf(r), area);
      if (c) base.rects.push(roundBox(c));
      if (sl.page === p && sl.page.w) scale = r.width / sl.page.w;
    }
    if (!base.rects.length) return off("no page on screen");
    // things drawn on top of the pages: keep the pen working as a pen there
    const over = this.stageEl.querySelectorAll(
      ".ip-selbar, .ip-text-bar, .ip-img-bar, .ip-linkchip, .ip-panel, .ip-tagstrip, .ip-stats"
    );
    const cover = (el: Element) => {
      const he = el as HTMLElement;
      const cs = getComputedStyle(he);
      if (he.offsetParent === null && cs.position !== "fixed") return;
      // hidden ones don't block the pen
      if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) return;
      const c = clip(boxOf(he.getBoundingClientRect()), area);
      if (c) base.ex.push(roundBox([c[0] - 6, c[1] - 6, c[2] + 6, c[3] + 6]));
    };
    over.forEach(cover);
    // the split view's divider sits right at the page's edge: a pen that
    // lands a little short of it must not start the quick line
    const grip = this.split?.grip;
    if (grip && grip.isConnected && grip.offsetParent !== null) {
      const g = grip.getBoundingClientRect();
      const m = 28;
      const c = clip([g.left - m, g.top - m, g.right + m, g.bottom + m], area);
      if (c) base.ex.push(roundBox(c));
    }
    // the ruler and the strip along its edges: strokes there come out
    // straight, which BOOX's quick line can't do, so InkPages draws them
    if (this.ruler && this.liveCanvas) {
      const lr = this.liveCanvas.getBoundingClientRect();
      const k = lr.width / this.liveCanvas.width;
      for (const b of rulerBoxes(this.ruler, 40 / (this.scale || 1))) {
        const c = clip([lr.left + b[0] * k, lr.top + b[1] * k, lr.left + b[2] * k, lr.top + b[3] * k], area);
        if (c) base.ex.push(roundBox(c));
      }
    }
    this.uiDoc.querySelectorAll(".notice, .ip-panel, .ip-preset-pop, .ip-layers").forEach(cover);
    // Never an empty list: BOOX's pen library ignores an empty one and keeps
    // the previous keep-out areas (a ruler, panel or notice that has gone),
    // so the quick line stayed off on that part of the page for good. A tiny
    // box in the window's corner, off the pages, replaces them instead.
    if (!base.ex.length) base.ex.push([0, 0, 6, 6]);
    if (listen) return { active: false, listen: true, why: "the eraser is on (the pen button switches back)", ...base };
    const hl = this.tool === "highlighter";
    base.w = Math.max(1, Math.round(this.size * (scale || 1) * look.width * 10) / 10);
    base.color = hl ? "#9a9a9a" : look.shade === "pen" ? this.color : HELPER_SHADES[look.shade] ?? this.color;
    base.style = hl
      ? "marker"
      : look.style !== "auto"
      ? look.style
      : this.penType === "pencil" || this.ps < 0.35
      ? "pencil"
      : "fountain";
    return { active: true, ...base };
  }
  // Outline, for a few seconds, the areas the InkPages Pen app is told to
  // draw in (dashed) and to keep clear of (grey), with its status: shows
  // straight away when part of the page doesn't get the quick line.
  showHelperArea() {
    this.uiDoc.querySelectorAll(".ip-helper-area").forEach((e) => e.remove());
    // after the menu / command palette has closed
    window.setTimeout(() => {
      const st = this.helperState();
      const h = this.plugin.penHelper;
      const box = this.uiDoc.body.createDiv({ cls: "ip-helper-area" });
      const put = (b: number[], cls: string) => {
        const d = box.createDiv({ cls });
        d.style.left = `${b[0]}px`;
        d.style.top = `${b[1]}px`;
        d.style.width = `${b[2] - b[0]}px`;
        d.style.height = `${b[3] - b[1]}px`;
      };
      st.rects.forEach((b) => put(b, "ip-helper-rect"));
      st.ex.forEach((b) => put(b, "ip-helper-ex"));
      const real = h?.area;
      (real || []).forEach((b) => put(b, "ip-helper-real"));
      const r = h?.reply;
      // does what the app uses match what it was given?
      const covers = (b: number[]) => (real || []).some((q) => q[0] <= b[0] + 6 && q[1] <= b[1] + 6 && q[2] >= b[2] - 6 && q[3] >= b[3] - 6);
      const mismatch = !!real && st.active && st.rects.some((b) => !covers(b));
      const lines = [
        st.active
          ? `Instant ink should work inside the dashed box${st.rects.length > 1 ? "es" : ""}` +
            (st.ex.length ? " (not on the grey parts)." : ".")
          : `Instant ink is off here: ${st.why}.`,
        !h
          ? "The InkPages Pen link is off in settings."
          : h.connected
          ? `InkPages Pen ${r?.version ?? ""} answers; ${h.feeding ? "drawing the strokes InkPages sends it" : h.drawing ? "drawing" : "not drawing"}` +
            (r?.why ? ` — ${r.why}` : "") +
            "."
          : `InkPages Pen doesn't answer${h.lastError ? ` (${h.lastError})` : ""}. Is the app running?`,
        h?.feeding
          ? "This tablet's pen writes through the touch screen, which BOOX's pen reader can't hear. If no quick line shows, send what the InkPages Pen app says after “Pen:”."
          : real
          ? mismatch
            ? "The app draws only inside the solid outline (it doesn't cover the dashed box): outside it, InkPages draws the ink itself (a bit slower). Open the InkPages Pen app and tap “Re-learn screen position and scale”."
            : "The solid outline is where the app really draws: it covers the dashed box."
          : "If the quick line is missing inside the box, open the InkPages Pen app: “Pen area” shows what it uses.",
      ];
      const label = box.createDiv({ cls: "ip-helper-label" });
      for (const l of lines) label.createDiv({ text: l });
      const close = () => box.remove();
      label.onclick = close;
      window.setTimeout(close, 9000);
    }, 350);
  }
  private presetPopOpen() {
    const el = this.contentEl.querySelector<HTMLElement>(".ip-preset-pop");
    return !!el && el.offsetParent !== null;
  }

  // ---- source pdf -----------------------------------------------------------
  // Free a loaded PDF (pdf.js keeps the file and its fonts/images in the
  // worker until destroy()): on a Boox, reopening notebooks without this
  // used up the WebView's memory until PDF pages stopped rendering.
  // The notebook's PDF was renamed or moved (the plugin tells every open view).
  sourceMoved(oldPath: string, newPath: string) {
    if (!this.nb.source || this.nb.source.path !== oldPath) return;
    this.nb.source.path = newPath;
    this.markDirty();
  }
  private releaseSourceDoc() {
    const d = this.sourceDoc;
    this.sourceDoc = null;
    this.sourceDocPath = null;
    this.sourceLoad = null; // a load still running sees this and frees its result
    this.dropPdfBg();
    void d?.destroy().catch(() => {});
  }
  // Give the page canvases' memory back now instead of whenever the
  // garbage collector gets to it.
  private releaseCanvases() {
    for (const sl of this.slots) {
      for (const c of [sl.bg, sl.ink, sl.live]) c.width = c.height = 0;
      if (sl.sharp) for (const c of [sl.sharp.c, sl.sharp.bg]) if (c) c.width = c.height = 0;
    }
    if (this.scratch) this.scratch.width = this.scratch.height = 0;
    this.dropInkCache();
  }
  private dropInkCache() {
    for (const v of this.inkCache.values()) v.c.width = v.c.height = 0;
    this.inkCache.clear();
    this.inkJob = null;
  }
  private async ensureSourceDoc(): Promise<PdfDoc | null> {
    if (!this.nb.source) return null;
    const want = this.nb.source.path;
    if (this.sourceDoc && this.sourceDocPath === want) return this.sourceDoc;
    if (this.sourceLoad && this.sourceLoad.path === want) return this.sourceLoad.p;
    // it just failed: don't try again for every page shown (that showed the
    // same error ten times); after a while it does, in case sync finished
    if (this.sourceFail && this.sourceFail.path === want && Date.now() - this.sourceFail.at < 20000) return null;
    if (this.sourceDoc) this.releaseSourceDoc(); // a different PDF was open
    const load = { path: want, p: null as unknown as Promise<PdfDoc | null> };
    load.p = this.loadSourceDoc(want).then((doc) => {
      if (this.sourceLoad !== load) {
        // closed or switched while loading: don't keep a worker nobody uses
        void doc?.destroy().catch(() => {});
        return null;
      }
      this.sourceLoad = null;
      this.sourceFail = doc ? null : { path: want, at: Date.now() };
      if (doc) {
        this.sourceDoc = doc;
        this.sourceDocPath = want;
        void this.checkNewPdfInk();
      }
      return doc;
    });
    this.sourceLoad = load;
    return load.p;
  }
  private async loadSourceDoc(sourcePath: string): Promise<PdfDoc | null> {
    this.lastPdfError = null;
    try {
      await this.plugin.ensurePdfReady();
      const path = normalizePath(sourcePath);
      if (!(await this.app.vault.adapter.exists(path))) {
        this.lastPdfError = `source PDF not found at "${path}" (moved or renamed?)`;
        new Notice(`InkPages: ${this.lastPdfError}`);
        return null;
      }
      const bytes = await this.app.vault.adapter.readBinary(path);
      if (!bytes || bytes.byteLength === 0) {
        this.lastPdfError = `the PDF file "${path}" is empty (0 bytes)`;
        new Notice(`InkPages: ${this.lastPdfError}`);
        return null;
      }
      const { loadPdfFromVault } = await import("./pdfjs-vault");
      const loaded = await withTimeout(loadPdfFromVault(this.app, path, bytes, true), 60000, "opening the PDF timed out");
      if (loaded.repaired)
        new Notice("The source PDF is slightly damaged; InkPages repaired it in memory to show it (the file is unchanged).", 8000);
      return loaded.doc;
    } catch (e) {
      console.error("InkPages: failed to open source PDF", e);
      this.lastPdfError = errText(e);
      new Notice(`InkPages could not open the PDF: ${this.lastPdfError}`, 10000);
      return null;
    }
  }

  // ---- rendering ------------------------------------------------------------
  // One page, or two side by side ("spread") when the screen is in landscape
  // and two-page view is on. Every page shown gets its own full set of layers;
  // the editor works on the *active* one (its canvases/layers are what
  // this.pageRef, this.ink, this.liveCanvas… point at). Touching the other
  // page makes it active instantly — nothing is re-rendered.
  private async renderPage() {
    if (!this.stageEl) return;
    // Each render gets a generation number; if another render starts while we
    // await the PDF, this one quietly stops (prevents half-built pages when the
    // file load and the view open race each other).
    const gen = ++this.renderGen;
    if (this.tool === "text") this.sweepEmptyTexts(true);
    this.fastClearNow();
    for (const sl of this.slots) {
      this.sharpDrop(sl); // up to ~24 MB: give it back now
      this.inkCacheKeep(sl);
    }
    this.stageEl.empty();
    this.resetDrawState();
    if (!this.nb.pages[this.current]) return;
    const cont = this.continuousActive();
    const idxs = cont ? this.columnIndices() : this.spreadActive() ? this.spreadIndices() : [this.current];
    const spread = this.stageEl.createDiv({ cls: "ip-spread" + (cont ? " ip-column" : "") });
    this.spreadEl = spread;
    this.slots = [];
    for (const i of idxs) {
      const slot = await this.buildSlot(spread, i, gen);
      if (!slot || gen !== this.renderGen) return; // superseded
      this.slots.push(slot);
    }
    spread.toggleClass("ip-two", this.slots.length > 1 && !cont);
    this.activateSlot(this.slots.find((x) => x.index === this.current) || this.slots[0]);
    this.initTransform(false, !this.refitNext);
    this.refitNext = false;
    if (cont) this.anchorColumn();
    this.syncPanel();
    this.updateLayerBadge();
    if (this.layersEl) this.renderLayers();
    this.schedulePrerender();
    this.scheduleSharp(60);
  }
  // ---- page-turn cache (P3) ---------------------------------------------------
  // Rendering a PDF page is the slow part of turning a page. Rendered PDF
  // pages (without lined areas, which are drawn on top each time) are kept
  // for the pages around the current one, and the next/previous pages are
  // rendered ahead while the pen is idle, so a page turn is a copy.
  private pdfBg = new Map<string, HTMLCanvasElement>(); // most recent last
  // shown pages + the next and previous ones (3 single, 6 in a spread):
  // each A4 page is ~9 MB of pixels, and e-ink WebViews are short on memory
  private pdfBgMax() {
    if (this.continuousActive()) return this.slots.length + 2;
    return Math.max(3, this.slots.length * 3);
  }
  private prerenderTimer: number | null = null;
  private pdfBgKey(n: number) {
    return (this.nb.source?.path ?? "") + "#" + n;
  }
  private pdfBgGet(n: number): HTMLCanvasElement | null {
    const k = this.pdfBgKey(n);
    const c = this.pdfBg.get(k);
    if (!c) return null;
    this.pdfBg.delete(k); // refresh: most recent last
    this.pdfBg.set(k, c);
    return c;
  }
  private pdfBgPut(n: number, src: HTMLCanvasElement) {
    const c = createEl("canvas");
    c.width = src.width;
    c.height = src.height;
    c.getContext("2d").drawImage(src, 0, 0);
    this.pdfBgStore(n, c);
  }
  private pdfBgStore(n: number, c: HTMLCanvasElement) {
    const k = this.pdfBgKey(n);
    this.pdfBg.delete(k);
    this.pdfBg.set(k, c);
    while (this.pdfBg.size > this.pdfBgMax()) {
      const oldest = this.pdfBg.keys().next().value as string;
      const o = this.pdfBg.get(oldest);
      if (o) o.width = o.height = 0; // give the memory back now
      this.pdfBg.delete(oldest);
    }
  }
  private dropPdfBg() {
    for (const c of this.pdfBg.values()) c.width = c.height = 0;
    this.pdfBg.clear();
    if (this.prerenderTimer !== null) window.clearTimeout(this.prerenderTimer);
    this.prerenderTimer = null;
  }
  // Pages a page turn would show next: the next page (or spread), then the
  // previous one.
  private neighbourPages(): number[] {
    const n = this.nb.pages.length;
    const shown = this.slots.map((x) => x.index);
    if (!shown.length) return [];
    const lo = Math.min(...shown),
      hi = Math.max(...shown);
    const step = this.continuousActive() ? 1 : shown.length;
    const out: number[] = [];
    for (let i = hi + 1; i <= hi + step && i < n; i++) out.push(i);
    for (let i = lo - step; i < lo; i++) if (i >= 0) out.push(i);
    return out;
  }
  private schedulePrerender(delay = 700) {
    if (this.prerenderTimer !== null) window.clearTimeout(this.prerenderTimer);
    this.prerenderTimer = window.setTimeout(() => {
      this.prerenderTimer = null;
      void this.prerenderNext();
    }, delay);
  }
  private async prerenderNext() {
    if (!this.nb.source) return;
    // wait for a quiet pen: never compete with writing
    const idle = this.activePointerId === null && performance.now() - this.lastInputAt > 600;
    if (!idle) return this.schedulePrerender(800);
    const gen = this.renderGen;
    const todo = this.neighbourPages()
      .map((i) => this.nb.pages[i])
      .filter((p) => p && p.kind === "pdf" && p.pdfPage && !this.pdfBg.has(this.pdfBgKey(p.pdfPage)));
    const p = todo[0];
    if (!p) return;
    const doc = await this.ensureSourceDoc();
    if (!doc || gen !== this.renderGen) return;
    try {
      const { renderPdfPage } = await import("./pdfjs");
      const c = createEl("canvas");
      await withTimeout(renderPdfPage(doc, p.pdfPage, c, PAGE_PX.a4.w, this.pdfAnnotsShown()), 25000, "prerender timed out");
      if (!isCanvasBlank(c)) {
        // keep what's on screen: store, then bring the visible pages back to
        // "most recent" so the trim never drops them
        this.pdfBgStore(p.pdfPage, c);
        for (const sl of this.slots) if (sl.page.pdfPage) this.pdfBgGet(sl.page.pdfPage);
        this.prerendered++;
      }
    } catch {
      return; // the real page turn will render (and report) it
    }
    if (gen === this.renderGen && todo.length > 1) this.schedulePrerender(50);
  }
  private prerendered = 0;
  private async buildSlot(spread: HTMLElement, index: number, gen: number): Promise<Slot | null> {
    const p = this.nb.pages[index];
    this.pageRef = p;

    const wrapper = spread.createDiv({ cls: "ip-page" });
    this.wrapper = wrapper;
    const bg = wrapper.createEl("canvas", { cls: "ip-layer ip-bg" });
    const ink = wrapper.createEl("canvas", { cls: "ip-layer ip-ink" });
    const live = wrapper.createEl("canvas", { cls: "ip-layer ip-live" });
    this.bg = bg;
    this.ink = ink;
    this.liveCanvas = live;
    // Low-latency canvas: lets Chromium/Android WebView show pen ink without
    // waiting for the normal compositor frame. Must be requested on the first
    // getContext() call for this canvas.
    try {
      live.getContext("2d", FAST_2D);
    } catch {
      /* ignore */
    }

    if (p.kind === "pdf") {
      const doc = await this.ensureSourceDoc();
      if (gen !== this.renderGen) return null;
      const hit = doc && p.pdfPage ? this.pdfBgGet(p.pdfPage) : null;
      if (hit) {
        // rendered before (this session) or pre-rendered while the pen was idle
        bg.width = hit.width;
        bg.height = hit.height;
        bg.getContext("2d").drawImage(hit, 0, 0);
        p.w = hit.width;
        p.h = hit.height;
        drawPageAreas(bg.getContext("2d"), p);
      } else if (doc && p.pdfPage) {
        try {
          const { renderPdfPage } = await import("./pdfjs");
          const info = await withTimeout(
            renderPdfPage(doc, p.pdfPage, bg, PAGE_PX.a4.w, this.pdfAnnotsShown()),
            25000,
            "the PDF page took too long to render"
          );
          if (gen !== this.renderGen) return null;
          p.w = info.width;
          p.h = info.height;
          if (!isCanvasBlank(bg)) this.pdfBgPut(p.pdfPage, bg);
          // Some e-ink WebViews finish the render but leave the canvas white
          // (memory pressure). Retry once at half resolution, scaled up.
          if (isCanvasBlank(bg)) {
            this.dropPdfBg(); // out of memory is the usual cause: free the page cache first
            const small = createEl("canvas");
            await withTimeout(
              renderPdfPage(doc, p.pdfPage, small, Math.round(PAGE_PX.a4.w / 2), this.pdfAnnotsShown()),
              25000,
              "the PDF page took too long to render"
            );
            if (gen !== this.renderGen) return null;
            const bctx = bg.getContext("2d");
            bctx.fillStyle = "#ffffff";
            bctx.fillRect(0, 0, bg.width, bg.height);
            bctx.drawImage(small, 0, 0, bg.width, bg.height);
            if (isCanvasBlank(bg)) {
              bctx.fillStyle = "#666";
              bctx.font = "22px sans-serif";
              bctx.textAlign = "center";
              bctx.fillText(
                `PDF page ${p.pdfPage} rendered blank on this device (it may really be empty).`,
                bg.width / 2,
                40
              );
            }
          }
          drawPageAreas(bg.getContext("2d"), p);
        } catch (e) {
          if (gen !== this.renderGen) return null;
          console.error("InkPages: render page failed", e);
          this.fallbackBlank(bg, p, errText(e));
        }
      } else
        this.fallbackBlank(
          bg,
          p,
          !p.pdfPage
            ? "this page has no PDF page number"
            : this.lastPdfError || "the source PDF could not be opened"
        );
    } else {
      bg.width = p.w;
      bg.height = p.h;
      const bctx = bg.getContext("2d");
      if (p.template === "image" && p.bgImage) {
        const img = await loadVaultImage(this.app, p.bgImage);
        if (gen !== this.renderGen) return null;
        drawPageBackground(bctx, p);
        if (!img) {
          bctx.fillStyle = "#555";
          bctx.font = "28px sans-serif";
          bctx.textAlign = "center";
          bctx.fillText("Template image not found:", p.w / 2, p.h * 0.4);
          bctx.font = "22px sans-serif";
          bctx.fillText(p.bgImage, p.w / 2, p.h * 0.4 + 40);
        }
      } else drawPageBackground(bctx, p);
    }

    ink.width = bg.width;
    ink.height = bg.height;
    live.width = bg.width;
    live.height = bg.height;
    wrapper.style.width = `${bg.width}px`;
    wrapper.style.height = `${bg.height}px`;

    // one selection bar for the view, in screen space (see placeSelBar)
    const selBar = this.ensureSelBar();
    this.selBarEl = selBar;

    const imageLayer = wrapper.createDiv({ cls: "ip-imglayer" });
    this.imageLayer = imageLayer;
    this.renderImageLayer(p, imageLayer);

    const textLayer = wrapper.createDiv({ cls: "ip-textlayer" });
    this.textLayer = textLayer;
    this.listenToTextLayer(textLayer);
    this.renderTextLayer(p, textLayer);
    this.updateTextLayerMode();

    this.clipLayer = wrapper.createDiv({ cls: "ip-cliplayer" });

    this.redrawInk(p);
    live.onpointerdown = (e) => this.onPointerDown(e);
    live.onpointermove = (e) => this.onPointerMove(e);
    // pointerrawupdate fires as soon as input arrives (pointermove is batched
    // to display frames). Samples are de-duplicated by timestamp, so it's safe
    // whether or not the WebView delivers these.
    if ("onpointerrawupdate" in window)
      live.addEventListener("pointerrawupdate", (e) =>
        this.onRawUpdate(e as PointerEvent)
      );
    live.onpointerup = (e) => this.onPointerUp(e);
    live.onpointercancel = (e) => this.onPointerUp(e);
    if (Platform.isIosApp) this.claimPencil(live);
    // pressing the pen's side button on the screen is a "right click":
    // don't open a context menu over the page
    live.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };


    const slot: Slot = {
      index,
      page: p,
      wrapper,
      bg,
      ink,
      live,
      selBar,
      imageLayer,
      textLayer,
      clipLayer: this.clipLayer,
    };
    // touching the other page of a spread makes it the active one first
    wrapper.addEventListener(
      "pointerdown",
      () => {
        if (this.pageRef !== slot.page && this.activePointerId === null && this.touch.size === 0)
          this.activateSlot(slot);
      },
      true
    );
    return slot;
  }
  // iPad: unless a page says it handles the Pencil's touches itself, iPadOS
  // holds the next stroke back after each one (Scribble looks whether it is
  // handwriting for a text field, WebKit whether a double tap or a text
  // selection follows): quick strokes came late or not at all. The strokes
  // themselves come as pointer events, which this leaves alone. While a text
  // is being typed, the tap must still be able to end that.
  private claimPencil(live: HTMLCanvasElement) {
    const claim = (e: TouchEvent) => {
      const pencil = [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === "stylus");
      if (!pencil || !e.cancelable) return;
      const a = this.uiDoc.activeElement as HTMLElement | null;
      if (a && (a.isContentEditable || a.tagName === "INPUT" || a.tagName === "TEXTAREA")) return;
      e.preventDefault();
    };
    for (const t of ["touchstart", "touchmove", "touchend"] as const) live.addEventListener(t, claim, { passive: false });
  }
  private activateSlot(slot: Slot) {
    if (this.pageRef && this.pageRef !== slot.page && this.hasSel()) this.clearSelection();
    if (this.wordSel && this.wordSel.page !== slot.page) this.clearWordSel();
    this.pageRef = slot.page;
    this.wrapper = slot.wrapper;
    this.bg = slot.bg;
    this.ink = slot.ink;
    this.liveCanvas = slot.live;
    this.selBarEl = slot.selBar;
    this.imageLayer = slot.imageLayer;
    this.textLayer = slot.textLayer;
    this.clipLayer = slot.clipLayer;
    this.current = slot.index;
    for (const x of this.slots) x.wrapper.toggleClass("ip-page-active", x === slot && this.slots.length > 1);
    if (this.ruler) this.renderRuler();
    this.updateTextLayerMode();
    this.refreshMeta();
    this.updatePageLabel();
  }

  // ---- ruler / straight-edge (step 10) ----------------------------------------
  // A see-through ruler over the page you are on. Fingers move it, twist it
  // (two fingers) or turn it by the round handle; the pen can turn it by the
  // handle too. Pen / highlighter strokes that start on it or along its long
  // edges are drawn exactly along the edge. Not saved: it's a tool.
  private ruler: Ruler | null = null;
  private rulerEl: HTMLElement | null = null;
  private rulerBtn?: HTMLButtonElement;
  private rulerEdge: Edge | null = null;
  private rulerDrag: {
    ids: number[];
    mode: "move" | "rotate" | "twist";
    pts: Map<number, [number, number]>; // page points of the fingers now
    start: Ruler;
    from: Map<number, [number, number]>; // ... and where they started
  } | null = null;
  toggleRuler() {
    if (this.ruler) {
      this.ruler = null;
      this.rulerEl?.remove();
      this.rulerEl = null;
    } else {
      // in the middle of the part of the page you can see, level
      const p = this.pageRef;
      const sr = this.stageEl.getBoundingClientRect();
      let [x, y] = this.wrapper ? this.pageFromClient(sr.left + sr.width / 2, sr.top + sr.height / 2) : [600, 800];
      if (p) {
        x = Math.min(Math.max(x, Math.min(RULER_LEN / 2, p.w / 2)), Math.max(p.w - RULER_LEN / 2, p.w / 2));
        y = Math.min(Math.max(y, RULER_W), p.h - RULER_W);
      }
      this.ruler = { x: Math.round(x), y: Math.round(y), ang: 0 };
      this.renderRuler();
    }
    this.rulerBtn?.toggleClass("ip-active", !!this.ruler);
    this.plugin.penHelper?.poke();
  }
  private renderRuler() {
    const r = this.ruler;
    const host = this.wrapper;
    if (!r || !host) return;
    let el = this.rulerEl;
    if (!el || el.parentElement !== host) {
      el?.remove();
      el = host.createDiv({ cls: "ip-ruler" });
      const cv = el.createEl("canvas", { cls: "ip-ruler-face" });
      cv.width = RULER_LEN;
      cv.height = RULER_W;
      drawRulerFace(cv.getContext("2d"));
      el.createDiv({ cls: "ip-ruler-ang" });
      this.rulerEl = el;
    }
    el.style.width = RULER_LEN + "px";
    el.style.height = RULER_W + "px";
    el.style.left = r.x - RULER_LEN / 2 + "px";
    el.style.top = r.y - RULER_W / 2 + "px";
    el.style.transform = `rotate(${r.ang}deg)`;
    const lab = el.querySelector<HTMLElement>(".ip-ruler-ang");
    if (lab) lab.setText(angleLabel(r.ang));
  }
  // A pointer that lands on the ruler: fingers anywhere on it, the pen only
  // on the turn handle (elsewhere the pen draws along it).
  private rulerGrab(e: PointerEvent, pen: boolean): boolean {
    const r = this.ruler;
    if (!r || !this.wrapper || !this.rulerEl) return false;
    const d = this.rulerDrag;
    const [x, y] = this.pageFromClient(e.clientX, e.clientY);
    if (d && !pen && d.mode !== "twist" && !d.ids.includes(e.pointerId)) {
      // a second finger: twist (turn + move) with both
      d.ids.push(e.pointerId);
      d.pts.set(e.pointerId, [x, y]);
      this.rulerRestart("twist");
      return true;
    }
    if (d) return false;
    if (this.drawing || this.activePointerId !== null) return false;
    const hit = rulerHit(r, x, y, pen ? 0 : 12 / (this.scale || 1));
    if (!hit || (pen && hit !== "rotate")) return false;
    // a finger already panning keeps panning
    if (!pen && this.touch.size > 0) return false;
    this.rulerDrag = {
      ids: [e.pointerId],
      mode: hit === "rotate" ? "rotate" : "move",
      pts: new Map([[e.pointerId, [x, y]]]),
      start: { ...r },
      from: new Map([[e.pointerId, [x, y]]]),
    };
    try {
      (e.target as HTMLElement)?.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
    return true;
  }
  private rulerRestart(mode: "move" | "rotate" | "twist") {
    const d = this.rulerDrag;
    if (!d || !this.ruler) return;
    d.mode = mode;
    d.start = { ...this.ruler };
    d.from = new Map(d.pts);
  }
  private rulerMove(e: PointerEvent) {
    const d = this.rulerDrag;
    const r = this.ruler;
    if (!d || !r) return;
    d.pts.set(e.pointerId, this.pageFromClient(e.clientX, e.clientY));
    const s = d.start;
    if (d.mode === "move") {
      const id = d.ids[0];
      const a = d.from.get(id),
        b = d.pts.get(id);
      r.x = s.x + b[0] - a[0];
      r.y = s.y + b[1] - a[1];
    } else if (d.mode === "rotate") {
      const b = d.pts.get(d.ids[0]);
      r.ang = snapRulerAngle((Math.atan2(b[1] - s.y, b[0] - s.x) * 180) / Math.PI).ang;
    } else {
      const [i, j] = d.ids;
      const a0 = d.from.get(i),
        b0 = d.from.get(j),
        a1 = d.pts.get(i),
        b1 = d.pts.get(j);
      const t0 = Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
      const t1 = Math.atan2(b1[1] - a1[1], b1[0] - a1[0]);
      r.ang = snapRulerAngle(s.ang + ((t1 - t0) * 180) / Math.PI).ang;
      r.x = s.x + (a1[0] + b1[0]) / 2 - (a0[0] + b0[0]) / 2;
      r.y = s.y + (a1[1] + b1[1]) / 2 - (a0[1] + b0[1]) / 2;
    }
    this.renderRuler();
  }
  private rulerRelease(e: PointerEvent) {
    const d = this.rulerDrag;
    if (!d) return;
    d.ids = d.ids.filter((x) => x !== e.pointerId);
    d.pts.delete(e.pointerId);
    if (d.ids.length) this.rulerRestart("move");
    else {
      this.rulerDrag = null;
      this.plugin.penHelper?.poke();
    }
  }

  // ---- two pages side by side (landscape) ------------------------------------
  private isLandscape() {
    const { w, h } = this.stageSize();
    return w > h * 1.05;
  }
  private spreadActive() {
    return (
      !!this.plugin.settings.spreadView && !this.continuousActive() && this.isLandscape() && this.nb.pages.length > 1
    );
  }

  // ---- continuous scrolling: the pages in one long column ---------------------
  // Only the page you are on and its neighbours are built (each page is a set
  // of full-size canvases; e-ink WebViews are short on memory). Scrolling
  // makes the page in the middle of the screen the active one; reaching the
  // first / last built page moves the column along, keeping what's on screen
  // exactly where it was.
  continuousActive() {
    return !!this.plugin.settings.continuous && this.nb.pages.length > 1;
  }
  private columnAnchor: number | null = null; // screen y for the active page's top
  private columnCheckT: number | null = null;
  // pages around the current one: 1 each side, 2 when the pages are small on
  // screen (zoomed out)
  private columnIndices(): number[] {
    const n = this.nb.pages.length;
    const p = this.nb.pages[this.current];
    const { h } = this.stageSize();
    const onScreen = (p?.h || PAGE_PX.a4.h) * (this.viewReady ? this.scale : 1);
    const r = onScreen < h * 0.6 ? 2 : 1;
    const out: number[] = [];
    for (let i = Math.max(0, this.current - r); i <= Math.min(n - 1, this.current + r); i++) out.push(i);
    return out;
  }
  // after (re)building the column: the active page where it should be on screen
  private anchorColumn() {
    const s = this.slots.find((x) => x.index === this.current);
    if (!s) return;
    const y = this.columnAnchor ?? (this.scrollToEnd ? null : 12);
    this.columnAnchor = null;
    this.scrollToEnd = false;
    if (y === null) return;
    this.pan.y = y - s.wrapper.offsetTop * this.scale;
    this.applyTransform();
  }
  private scheduleColumnCheck(delay = 120) {
    if (this.columnCheckT !== null) window.clearTimeout(this.columnCheckT);
    this.columnCheckT = window.setTimeout(() => {
      this.columnCheckT = null;
      this.columnCheck();
    }, delay);
  }
  private columnCheck() {
    if (!this.continuousActive() || !this.spreadEl?.isConnected || !this.slots.length) return;
    // never while writing, or a finger is still on the screen
    if (this.activePointerId !== null || this.drawing || this.touch.size > 0) return this.scheduleColumnCheck(300);
    const { h } = this.stageSize();
    const mid = h / 2;
    let best: Slot | null = null;
    let bd = Infinity;
    for (const s of this.slots) {
      const top = this.pan.y + s.wrapper.offsetTop * this.scale;
      const bot = top + s.wrapper.offsetHeight * this.scale;
      const d = mid < top ? top - mid : mid > bot ? mid - bot : 0;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (!best) return;
    // a selection stays on its page until it is done
    if (this.hasSel() || this.wordSel) return;
    if (best.page !== this.pageRef) {
      this.activateSlot(best);
      this.syncPanel();
    }
    const i = this.slots.indexOf(best);
    const n = this.nb.pages.length;
    const want = this.columnIndices();
    const atEdge =
      (i === 0 && best.index > 0) ||
      (i === this.slots.length - 1 && best.index < n - 1) ||
      want.length !== this.slots.length;
    if (!atEdge) return;
    // typing in a text box: moving the column would rebuild it under you
    const ae = this.uiDoc.activeElement as HTMLElement | null;
    if (ae && this.stageEl.contains(ae) && (ae.isContentEditable || ae.tagName === "INPUT" || ae.tagName === "TEXTAREA"))
      return this.scheduleColumnCheck(1000);
    this.columnAnchor = this.pan.y + best.wrapper.offsetTop * this.scale;
    void this.renderPage();
  }
  toggleContinuous() {
    const st = this.plugin.settings;
    st.continuous = !st.continuous;
    void this.plugin.saveSettings();
    this.updateViewButtons();
    // the page you are on stays where it is on screen
    const s = this.slots.find((x) => x.index === this.current);
    this.columnAnchor = s ? this.pan.y + s.wrapper.offsetTop * this.scale : 12;
    if (!st.continuous) this.columnAnchor = null;
    void this.renderPage();
    new Notice(st.continuous ? "Continuous scrolling: pages in one long column." : "Continuous scrolling off: one page at a time.");
  }
  // Book-style pairs: pages 1–2, 3–4, …
  private spreadIndices(): number[] {
    const start = this.current - (this.current % 2);
    return start + 1 < this.nb.pages.length ? [start, start + 1] : [start];
  }
  private toggleSpread() {
    const st = this.plugin.settings;
    st.spreadView = !st.spreadView;
    void this.plugin.saveSettings();
    this.updateViewButtons();
    this.refitNext = true; // one page <-> two pages: fit the new width
    void this.renderPage();
  }
  // Previous / next: by page, or by spread.
  private step(dir: number) {
    if (this.continuousActive()) this.go(this.current + dir);
    else if (this.slots.length > 1 || this.spreadActive()) {
      const start = this.current - (this.current % 2);
      this.go(start + 2 * dir);
    } else this.go(this.current + dir);
  }
  private updateViewButtons() {
    const st = this.plugin.settings;
    if (this.spreadBtn) {
      this.spreadBtn.toggle(this.isLandscape());
      this.spreadBtn.toggleClass("ip-on", !!st.spreadView);
    }
    this.lockBtn?.toggleClass("ip-on", !!st.scrollLock);
  }
  // Rotating the device (or resizing the window) changes the width: switch
  // between one and two pages if needed, and re-fit.
  private onStageResize() {
    this.fitScreen();
    const { w } = this.stageSize();
    if (Math.abs(w - this.lastStageW) < 2) return;
    const oldW = this.lastStageW;
    this.lastStageW = w;
    this.updateViewButtons();
    const want = this.continuousActive()
      ? this.columnIndices().length
      : this.spreadActive()
      ? this.spreadIndices().length
      : 1;
    // keep the same page, spot and zoom (relative to the new width)
    const spot = oldW > 50 ? this.viewSpot(oldW) : null;
    if (this.slots.length && want !== this.slots.length) {
      this.refitNext = true;
      if (spot) this.restoreSpot = spot;
      void this.renderPage();
    } else {
      this.initTransform();
      if (spot) this.applySpot(spot);
    }
  }

  // ---- scroll lock: roll the page up/down, horizontal position fixed --------
  private toggleScrollLock() {
    const st = this.plugin.settings;
    st.scrollLock = !st.scrollLock;
    void this.plugin.saveSettings();
    this.updateViewButtons();
    if (st.scrollLock) this.initTransform(); // fit width, centred
    new Notice(st.scrollLock ? "Scroll lock on: pages roll up and down only." : "Scroll lock off: pan freely.");
  }
  private contentHeight() {
    return (this.spreadEl?.offsetHeight || this.bg?.height || 0) * this.scale;
  }
  // After a one-finger scroll / wheel in scroll-lock mode: pulled well past
  // the top or bottom turns to the previous / next page; otherwise snap back
  // so the page edge sits at the screen edge.
  private settleScroll() {
    const lock = !!this.plugin.settings.scrollLock;
    const moved = this.scrollFromY === null ? 0 : this.pan.y - this.scrollFromY;
    this.scrollFromY = null;
    const { h } = this.stageSize();
    const H = this.contentHeight();
    const top = this.pan.y;
    const bottom = top + H;
    if (this.continuousActive()) {
      // one long roll: no page turns; scroll lock stops at its two ends
      if (!lock || !this.slots.length) return;
      const firstShown = this.slots[0].index === 0;
      const lastShown = this.slots[this.slots.length - 1].index === this.nb.pages.length - 1;
      if (firstShown && top > 12) this.pan.y = 12;
      else if (lastShown && bottom < h - 12) this.pan.y = Math.min(12, h - 12 - H);
      else return;
      this.applyTransform();
      return;
    }
    if (!lock && this.plugin.settings.scrollPages === false) return;
    const multi = this.slots.length > 1;
    const last = multi
      ? this.current - (this.current % 2) + 2 >= this.nb.pages.length
      : this.current >= this.nb.pages.length - 1;
    const first = multi ? this.current < 2 : this.current === 0;
    // panning freely, only a scroll in that direction turns the page
    const upOk = lock || moved > 40;
    const downOk = lock || moved < -40;
    // the next page keeps the zoom and horizontal position (a continuous roll)
    if (top > h * 0.28 && !first && upOk) {
      this.scrollToEnd = true; // show the bottom of the previous page
      this.keepView = { scale: this.scale, x: this.pan.x };
      this.step(-1);
      return;
    }
    if (bottom < h * 0.72 && !last && downOk) {
      this.keepView = { scale: this.scale, x: this.pan.x };
      this.step(1);
      return;
    }
    if (!lock) return;
    if (H <= h - 24) this.pan.y = 12;
    else if (top > 12) this.pan.y = 12;
    else if (bottom < h - 12) this.pan.y = h - 12 - H;
    this.applyTransform();
  }
  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const r = this.stageEl.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      this.zoomAround(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY / 300));
      return;
    }
    const k = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? r.height : 1;
    if (this.scrollFromY === null) this.scrollFromY = this.pan.y;
    if (!this.plugin.settings.scrollLock) this.pan.x -= (e.shiftKey ? e.deltaY : e.deltaX) * k;
    if (!e.shiftKey) this.pan.y -= e.deltaY * k;
    this.applyTransform();
    if (this.wheelT) window.clearTimeout(this.wheelT);
    this.wheelT = window.setTimeout(() => {
      this.wheelT = null;
      this.settleScroll();
    }, 220);
  }

  // Shown when a PDF page can't be drawn. Big and centred (small grey corner
  // text reads as "blank" on e-ink), and it says *why*, so it can be fixed.
  private fallbackBlank(bg: HTMLCanvasElement, p: Page, reason?: string) {
    bg.width = p.w || PAGE_PX.a4.w;
    bg.height = p.h || PAGE_PX.a4.h;
    const ctx = bg.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, bg.width, bg.height);
    ctx.fillStyle = "#222";
    ctx.textAlign = "center";
    const cx = bg.width / 2;
    let y = bg.height * 0.38;
    ctx.font = "bold 46px sans-serif";
    ctx.fillText(`PDF page ${p.pdfPage ?? "?"} could not be displayed`, cx, y);
    ctx.font = "32px sans-serif";
    y += 70;
    ctx.fillText("Your handwriting on this page is safe and still exports.", cx, y);
    if (reason) {
      ctx.fillStyle = "#555";
      ctx.font = "28px monospace";
      y += 80;
      // wrap the reason
      const words = ("Reason: " + reason).split(/\s+/);
      let line = "";
      for (const w of words) {
        const t = line ? line + " " + w : w;
        if (ctx.measureText(t).width > bg.width * 0.82 && line) {
          ctx.fillText(line, cx, y);
          y += 40;
          line = w;
        } else line = t;
      }
      if (line) ctx.fillText(line, cx, y);
    }
    ctx.textAlign = "start";
  }
  private redrawInk(p: Page) {
    if (!this.ink) return;
    if (!this.drawing) this.fastClearNow();
    this.inkJob = null; // a full redraw replaces one in progress
    const ink = this.ink;
    const ctx = ink.getContext("2d");
    const hidden = hiddenLayers(p);
    this.redrawCount.full++;
    // a heavy page seen a moment ago: its pixels, if nothing changed since
    if (this.inkFromCache(p, ink)) {
      this.sharpRedraw(p, null);
      this.renderClipLayer(p);
      return;
    }
    ctx.clearRect(0, 0, ink.width, ink.height);
    const list = p.strokes.filter((s) => strokeVisible(hidden, s));
    let pts = 0;
    for (const s of list) pts += s.points.length;
    if (pts < HEAVY_POINTS) {
      for (const s of list) drawStroke(ctx, s);
      this.sharpRedraw(p, null);
      this.renderClipLayer(p);
      return;
    }
    // S3: a heavy page draws in slices of ~12 ms a frame, oldest first, so the
    // page (and its PDF) shows at once and nothing freezes. Anything that
    // draws on the page first finishes the rest (finishInkJob), so strokes
    // are always in order.
    const sl = this.activeSlot();
    if (sl?.sharp) {
      const c = sl.sharp.c;
      c.getContext("2d").clearRect(0, 0, c.width, c.height);
    }
    const job = { page: p, ink, list, i: 0, slot: sl };
    this.inkJob = job;
    this.renderClipLayer(p);
    // How much to draw a frame: queuing the commands is quick, the canvas
    // does the real work when the frame paints, so the slice is sized from
    // how long frames actually take (aim: ~40 ms, still responsive).
    let budget = 1200; // pen samples a frame
    let last = performance.now();
    const step = () => {
      if (this.inkJob !== job) return;
      if (!ink.isConnected) return void (this.inkJob = null);
      const now = performance.now();
      const gap = now - last;
      last = now;
      budget = Math.max(400, Math.min(40000, budget * Math.min(2, Math.max(0.3, 40 / Math.max(1, gap)))));
      this.runInkJob(job, Infinity, budget);
      if (job.i < list.length) window.requestAnimationFrame(step);
    };
    this.runInkJob(job, Infinity, budget);
    if (job.i < list.length) window.requestAnimationFrame(step);
  }
  private inkJob: { page: Page; ink: HTMLCanvasElement; list: Stroke[]; i: number; slot?: Slot } | null = null;
  // Draw the job's next strokes for up to `ms` (Infinity: all of them).
  private runInkJob(job: NonNullable<ViewType["inkJob"]>, ms: number, maxPts = Infinity) {
    const t0 = performance.now();
    let pts = 0;
    const ctx = job.ink.getContext("2d");
    const sh = job.slot?.sharp;
    const sctx = sh ? sh.c.getContext("2d") : null;
    if (sctx && sh) {
      const r = sh.r;
      sctx.save();
      sctx.setTransform(sh.c.width / (r[2] - r[0]), 0, 0, sh.c.height / (r[3] - r[1]), (-r[0] * sh.c.width) / (r[2] - r[0]), (-r[1] * sh.c.height) / (r[3] - r[1]));
    }
    while (job.i < job.list.length) {
      const s = job.list[job.i++];
      drawStroke(ctx, s);
      if (sctx && sh && rectsOverlap(strokeBounds(s), sh.r)) drawStroke(sctx, s);
      pts += s.points.length;
      if (pts >= maxPts) break;
      if ((job.i & 15) === 0 && performance.now() - t0 > ms) break;
    }
    if (sctx) sctx.restore();
    if (job.i >= job.list.length && this.inkJob === job) this.inkJob = null;
  }
  // Before anything else draws on the page: draw what is left, now.
  private finishInkJob() {
    const job = this.inkJob;
    if (!job) return;
    if (job.ink.isConnected) this.runInkJob(job, Infinity);
    this.inkJob = null;
  }
  // ---- recently left heavy pages (S3) ----
  // Turning back to a heavy page reuses its pixels instead of drawing every
  // stroke again. Kept only while the page is unchanged since.
  private inkCache = new Map<Page, { c: HTMLCanvasElement; rev: number; n: number; last: Stroke | undefined; hidden: string }>();
  private inkCacheKey(p: Page) {
    const h = hiddenLayers(p);
    return { rev: this.pageRev.get(p) || 0, n: p.strokes.length, last: p.strokes[p.strokes.length - 1], hidden: h ? [...h].sort().join(",") : "" };
  }
  private inkCacheKeep(sl: Slot) {
    const p = sl.page;
    if (this.inkJob?.ink === sl.ink || !sl.ink.width) return;
    let pts = 0;
    for (const s of p.strokes) pts += s.points.length;
    if (pts < HEAVY_POINTS) return;
    this.inkCache.delete(p);
    this.inkCache.set(p, { c: sl.ink, ...this.inkCacheKey(p) });
    const max = Platform.isMobile ? 2 : 4; // ~9 MB each
    for (const [k, v] of this.inkCache) {
      if (this.inkCache.size <= max) break;
      v.c.width = v.c.height = 0;
      this.inkCache.delete(k);
    }
  }
  private inkFromCache(p: Page, ink: HTMLCanvasElement): boolean {
    const hit = this.inkCache.get(p);
    if (!hit) return false;
    this.inkCache.delete(p);
    const k = this.inkCacheKey(p);
    const ok = hit.rev === k.rev && hit.n === k.n && hit.last === k.last && hit.hidden === k.hidden && hit.c.width === ink.width && hit.c.height === ink.height;
    if (ok) {
      const ctx = ink.getContext("2d");
      ctx.clearRect(0, 0, ink.width, ink.height);
      ctx.drawImage(hit.c, 0, 0);
      this.inkCacheHits++;
    }
    hit.c.width = hit.c.height = 0;
    return ok;
  }
  private inkCacheHits = 0;
  // Repaint only `r` (page px): clear it and redraw, in order, the strokes
  // that overlap it, clipped to it. Same pixels as a full redraw, because
  // every stroke that can touch the area is redrawn in the same order (the
  // pencil grain is anchored to the page, so it lines up too). Strokes in
  // `skip` are left out (a lifted selection).
  private redrawInkRect(p: Page, r: Rect | null, skip?: Set<Stroke>, clips = false) {
    if (!this.ink || !r) return;
    this.finishInkJob();
    if (!this.drawing) this.fastClearNow();
    const W = this.ink.width,
      H = this.ink.height;
    const x0 = Math.max(0, Math.floor(r[0])),
      y0 = Math.max(0, Math.floor(r[1])),
      x1 = Math.min(W, Math.ceil(r[2])),
      y1 = Math.min(H, Math.ceil(r[3]));
    if (x1 <= x0 || y1 <= y0) return;
    if (!skip && (x1 - x0) * (y1 - y0) > W * H * 0.6) {
      this.redrawInk(p); // most of the page anyway
      return;
    }
    const area: Rect = [x0, y0, x1, y1];
    // Drawn on a page-sized scratch canvas at the same coordinates, then the
    // area is copied in. (Clipping, or drawing shifted onto a smaller canvas,
    // makes the browser antialias stroke edges slightly differently; this way
    // the pixels are exactly those of a full redraw.)
    const w = x1 - x0,
      h = y1 - y0;
    const sc = (this.scratch ??= createEl("canvas"));
    if (sc.width !== W || sc.height !== H) {
      sc.width = W;
      sc.height = H;
    }
    const sx = sc.getContext("2d");
    sx.clearRect(x0, y0, w, h);
    const hidden = hiddenLayers(p);
    for (const s of p.strokes) {
      if (skip && skip.has(s)) continue;
      if (strokeVisible(hidden, s) && rectsOverlap(strokeBounds(s), area)) drawStroke(sx, s);
    }
    const ctx = this.ink.getContext("2d");
    ctx.clearRect(x0, y0, w, h);
    ctx.drawImage(sc, x0, y0, w, h, x0, y0, w, h);
    this.sharpRedraw(p, area, skip);
    if (clips) this.renderClipLayer(p);
    this.redrawCount.part++;
  }
  private clearLive(fast = true) {
    if (fast) this.fastClearNow();
    if (!this.liveCanvas || !this.liveTouched) return;
    this.liveTouched = false;
    const ctx = this.liveCanvas.getContext("2d");
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
  }
  private liveCtx() {
    this.liveTouched = true;
    return this.liveCanvas.getContext("2d");
  }

  // ---- sharp ink when zoomed (S2) ----------------------------------------------
  // The page canvases are page-sized (1240 px wide for A4) and CSS-scaled, so
  // zoomed in, or on a high-density screen, the ink is enlarged and soft. Once
  // the view is still, the part of each page that is on screen (plus a margin
  // for small pans) is drawn again on a canvas of its own at screen
  // resolution, and the page canvas is hidden under it with a clip-path (it
  // still shows anywhere outside, so a pan never uncovers missing ink). Every
  // change to the ink goes through redrawInk / redrawInkRect / commitStroke,
  // which update this layer too, so the two never disagree.
  private sharpT: number | null = null;
  private sharpCount = 0; // renders, for tests
  private scheduleSharp(delay = 180) {
    if (this.sharpT !== null) window.clearTimeout(this.sharpT);
    this.sharpT = window.setTimeout(() => {
      this.sharpT = null;
      this.updateSharp();
    }, delay);
  }
  // most device pixels all sharp layers together may hold (~24 MB at 6 Mpx)
  private sharpBudget() {
    return Platform.isMobile ? 6e6 : 12e6;
  }
  private updateSharp() {
    if (!this.stageEl?.isConnected) return;
    // never while writing or during a gesture: the pen comes first
    if (this.drawing || this.activePointerId !== null || this.touch.size > 0) return this.scheduleSharp(300);
    const dpr = window.devicePixelRatio || 1;
    const on = this.plugin.settings.sharpZoom !== false && !this.plugin.batterySaver;
    const st = this.stageEl.getBoundingClientRect();
    const mx = st.width * 0.15,
      my = st.height * 0.15;
    const zoomed = this.scale > this.fitScale() * 1.1;
    const want: [Slot, Rect, number][] = [];
    let area = 0;
    for (const sl of this.slots) {
      const W = sl.ink.width,
        H = sl.ink.height;
      const wr = sl.wrapper.getBoundingClientRect();
      if (!W || !H || !wr.width) continue;
      const k0 = (wr.width / W) * dpr; // device pixels per page pixel
      const x0 = Math.max(st.left - mx, wr.left),
        y0 = Math.max(st.top - my, wr.top),
        x1 = Math.min(st.right + mx, wr.right),
        y1 = Math.min(st.bottom + my, wr.bottom);
      // only zoomed in past fit: at fit the page is close to its own size,
      // and a second full-page layer would double the drawing and memory
      if (!on || !zoomed || k0 <= 1.15 || x1 <= x0 || y1 <= y0) continue;
      const f = W / wr.width;
      const r: Rect = [
        Math.max(0, Math.floor((x0 - wr.left) * f)),
        Math.max(0, Math.floor((y0 - wr.top) * f)),
        Math.min(W, Math.ceil((x1 - wr.left) * f)),
        Math.min(H, Math.ceil((y1 - wr.top) * f)),
      ];
      want.push([sl, r, k0]);
      // ink, and the background (PDF or template) under it
      area += (r[2] - r[0]) * (r[3] - r[1]) * k0 * k0 * (this.sharpBgKind(sl) ? 2 : 1);
    }
    // over budget: lower the resolution of all of them alike
    const cut = area > this.sharpBudget() ? Math.sqrt(this.sharpBudget() / area) : 1;
    const keep = new Set<Slot>();
    for (const [sl, r, k0] of want) {
      const k = Math.min(4, k0 * cut);
      if (k <= 1.15) continue;
      keep.add(sl);
      const cur = sl.sharp;
      // already covers what is on screen, at about this resolution
      if (cur && Math.abs(cur.k - k) / k < 0.04 && rectInside(this.sharpCore(sl, r), cur.r)) continue;
      this.sharpBuild(sl, r, k);
    }
    for (const sl of this.slots) if (sl.sharp && !keep.has(sl)) this.sharpDrop(sl);
  }
  // the part of `r` without its pan margin: what must be covered right now
  private sharpCore(sl: Slot, r: Rect): Rect {
    const st = this.stageEl.getBoundingClientRect();
    const wr = sl.wrapper.getBoundingClientRect();
    const f = sl.ink.width / wr.width;
    return [
      Math.max(r[0], Math.floor((st.left - wr.left) * f)),
      Math.max(r[1], Math.floor((st.top - wr.top) * f)),
      Math.min(r[2], Math.ceil((st.right - wr.left) * f)),
      Math.min(r[3], Math.ceil((st.bottom - wr.top) * f)),
    ];
  }
  private sharpBuild(sl: Slot, r: Rect, k: number) {
    if (this.inkJob?.slot === sl) this.finishInkJob();
    const c = sl.sharp?.c ?? sl.wrapper.createEl("canvas", { cls: "ip-sharp" });
    // after the page canvas, before the live one: same place in the stack
    if (c.nextSibling !== sl.live) sl.wrapper.insertBefore(c, sl.live);
    const w = r[2] - r[0],
      h = r[3] - r[1];
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.style.left = r[0] + "px";
    c.style.top = r[1] + "px";
    c.style.width = w + "px";
    c.style.height = h + "px";
    const gen = (sl.sharp?.gen ?? 0) + 1;
    sl.sharp = { c, r, k, bg: sl.sharp?.bg, gen };
    this.sharpPaint(sl, sl.page, null);
    void this.sharpBackground(sl, r, k, gen);
    // hide the soft page canvas only where the sharp one is
    sl.ink.style.clipPath = this.holeClip(sl, r);
    this.sharpCount++;
  }
  private holeClip(sl: Slot, r: Rect) {
    const W = sl.ink.width,
      H = sl.ink.height;
    return (
      `polygon(evenodd, 0 0, ${W}px 0, ${W}px ${H}px, 0 ${H}px, 0 0, ` +
      `${r[0]}px ${r[1]}px, ${r[2]}px ${r[1]}px, ${r[2]}px ${r[3]}px, ${r[0]}px ${r[3]}px, ${r[0]}px ${r[1]}px)`
    );
  }
  // What the page's background is drawn from, if it can be drawn sharper:
  // the PDF page, or a ruled / dotted / grid template (pictures stay as is).
  private sharpBgKind(sl: Slot): "pdf" | "tpl" | null {
    const p = sl.page;
    if (p.kind === "pdf") return p.pdfPage && this.sourceDoc ? "pdf" : null;
    return p.template === "image" ? null : "tpl";
  }
  // The background under the sharp ink, at the same resolution. A PDF region
  // renders in the background (pdf.js is async): until it is done the page's
  // own background shows, then it is swapped in, in one go.
  private async sharpBackground(sl: Slot, r: Rect, k: number, gen: number) {
    const kind = this.sharpBgKind(sl);
    const live = () => sl.sharp?.gen === gen && sl.wrapper.isConnected;
    if (!kind) {
      if (sl.sharp?.bg) {
        sl.sharp.bg.remove();
        sl.sharp.bg = undefined;
      }
      sl.bg.style.removeProperty("clip-path");
      return;
    }
    const next = createEl("canvas");
    next.className = "ip-sharp ip-sharp-bg";
    const w = r[2] - r[0],
      h = r[3] - r[1];
    try {
      if (kind === "pdf") {
        const { renderPdfRegion } = await import("./pdfjs");
        await withTimeout(
          renderPdfRegion(this.sourceDoc, sl.page.pdfPage, next, sl.bg.width, r, k, this.pdfAnnotsShown()),
          20000,
          "sharp PDF region timed out"
        );
        if (!live()) return void (next.width = next.height = 0);
        const ctx = next.getContext("2d");
        ctx.setTransform(next.width / w, 0, 0, next.height / h, -r[0] * (next.width / w), -r[1] * (next.height / h));
        drawPageAreas(ctx, sl.page);
      } else {
        next.width = Math.max(1, Math.round(w * k));
        next.height = Math.max(1, Math.round(h * k));
        const ctx = next.getContext("2d");
        ctx.setTransform(next.width / w, 0, 0, next.height / h, -r[0] * (next.width / w), -r[1] * (next.height / h));
        drawPageBackground(ctx, sl.page);
      }
    } catch (e) {
      console.warn("InkPages: sharp background skipped", e);
      return; // the page's own background stays
    }
    if (!live()) return void (next.width = next.height = 0);
    next.style.left = r[0] + "px";
    next.style.top = r[1] + "px";
    next.style.width = w + "px";
    next.style.height = h + "px";
    // right above the page background, under pictures and ink
    sl.bg.after(next);
    const old = sl.sharp.bg;
    sl.sharp.bg = next;
    sl.bg.style.clipPath = this.holeClip(sl, r);
    if (old) {
      old.width = old.height = 0;
      old.remove();
    }
    this.sharpBgCount++;
  }
  private sharpBgCount = 0;
  private sharpDrop(sl: Slot) {
    if (!sl.sharp) return;
    for (const c of [sl.sharp.c, sl.sharp.bg]) {
      if (!c) continue;
      c.width = c.height = 0;
      c.remove();
    }
    sl.sharp = undefined;
    sl.ink.style.removeProperty("clip-path");
    sl.bg.style.removeProperty("clip-path");
  }
  // Draw the strokes over `area` (page px; null = all of it) on a slot's
  // sharp layer, clipped to the area, leaving out `skip`.
  private sharpPaint(sl: Slot, p: Page, area: Rect | null, skip?: Set<Stroke>) {
    const sh = sl.sharp;
    if (!sh) return;
    const r = sh.r;
    const a: Rect = area
      ? [Math.max(r[0], area[0]), Math.max(r[1], area[1]), Math.min(r[2], area[2]), Math.min(r[3], area[3])]
      : r;
    if (a[2] <= a[0] || a[3] <= a[1]) return;
    const ctx = sh.c.getContext("2d");
    const sx = sh.c.width / (r[2] - r[0]),
      sy = sh.c.height / (r[3] - r[1]);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // whole device pixels, so the edge of a repaint can't show
    const dx0 = Math.floor((a[0] - r[0]) * sx),
      dy0 = Math.floor((a[1] - r[1]) * sy),
      dx1 = Math.ceil((a[2] - r[0]) * sx),
      dy1 = Math.ceil((a[3] - r[1]) * sy);
    ctx.clearRect(dx0, dy0, dx1 - dx0, dy1 - dy0);
    if (area) {
      ctx.beginPath();
      ctx.rect(dx0, dy0, dx1 - dx0, dy1 - dy0);
      ctx.clip();
    }
    ctx.setTransform(sx, 0, 0, sy, -r[0] * sx, -r[1] * sy);
    const pad = 1 / Math.min(sx, sy);
    const box: Rect = [a[0] - pad, a[1] - pad, a[2] + pad, a[3] + pad];
    const hidden = hiddenLayers(p);
    for (const s of p.strokes) {
      if (skip && skip.has(s)) continue;
      if (strokeVisible(hidden, s) && rectsOverlap(strokeBounds(s), box)) drawStroke(ctx, s);
    }
    ctx.restore();
  }
  private activeSlot(): Slot | undefined {
    return this.slots.find((x) => x.ink === this.ink);
  }
  private sharpRedraw(p: Page, area: Rect | null, skip?: Set<Stroke>) {
    const sl = this.activeSlot();
    if (sl?.sharp) this.sharpPaint(sl, p, area, skip);
  }
  private sharpStroke(s: Stroke) {
    const sh = this.activeSlot()?.sharp;
    if (!sh || !rectsOverlap(strokeBounds(s), sh.r)) return;
    const ctx = sh.c.getContext("2d");
    const r = sh.r;
    const sx = sh.c.width / (r[2] - r[0]),
      sy = sh.c.height / (r[3] - r[1]);
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, -r[0] * sx, -r[1] * sy);
    drawStroke(ctx, s);
    ctx.restore();
  }

  // ---- low-latency ink layer --------------------------------------------------
  // The page canvases are CSS-scaled, so the system recomposites them on every
  // frame. The stroke in progress is drawn on its own desynchronized canvas
  // instead. That canvas is position:fixed on this.uiDoc.body, covering only the
  // page area: .ip-stage is overflow:hidden, and a clipped or CSS-transformed
  // canvas cannot take the browser's low-latency present path.
  // On pen-up the stroke is committed to the page and only its rectangle is
  // cleared here. Clearing the whole screen forces an e-ink full refresh.
  private fastWanted() {
    return this.plugin.settings.fastInk !== false && this.tool === "pen";
  }
  // High devicePixelRatio makes this overlay enormous (every sample presents
  // that many pixels). 1.5× CSS pixels stays sharp on e-ink and is less to push.
  private inkDpr() {
    return Math.min(window.devicePixelRatio || 1, 1.5);
  }
  private mountFastCanvas(cls: string): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
    const c = createEl("canvas");
    c.className = cls; // .ip-fastink: fixed, no pointer events (styles.css)
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = c.getContext("2d", FAST_2D);
    } catch {
      /* ignore */
    }
    if (!ctx) ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.save(); // a clean state to return to (see applyPageTransform)
    this.uiDoc.body.appendChild(c);
    return { canvas: c, ctx };
  }
  // Viewport rect of the page area, or null when this note isn't on screen.
  private stageViewport(): DOMRect | null {
    const st = this.stageEl;
    if (!st?.isConnected) return null;
    const sr = st.getBoundingClientRect();
    if (sr.width < 2 || sr.height < 2) return null;
    return sr;
  }
  // Returns true when the backing store was reallocated (context got reset).
  private placeFastCanvas(c: HTMLCanvasElement): boolean {
    const sr = this.stageViewport();
    if (!sr) {
      c.hide();
      return false;
    }
    c.show();
    c.style.left = sr.left + "px";
    c.style.top = sr.top + "px";
    c.style.width = sr.width + "px";
    c.style.height = sr.height + "px";
    const dpr = this.inkDpr();
    this.fastDpr = dpr;
    const w = Math.max(1, Math.round(sr.width * dpr));
    const h = Math.max(1, Math.round(sr.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w; // resets the context (and clears it)
      c.height = h;
      return true;
    }
    return false;
  }
  private ensureFastInk(): CanvasRenderingContext2D | null {
    if (!this.stageViewport()) return null;
    if (!this.fastInk || !this.fastInk.isConnected) {
      const made = this.mountFastCanvas("ip-fastink");
      if (!made) return null;
      this.fastInk = made.canvas;
      this.fastCtx = made.ctx;
      this.fastDirty = false;
      this.fastBox = null;
      this.predInk?.remove();
      this.predInk = this.predCtx = undefined;
      this.predBox = null;
    }
    if (this.placeFastCanvas(this.fastInk)) {
      this.fastCtx.save();
      this.fastDirty = false;
      this.fastBox = null;
    }
    const pc = this.predInk;
    if (pc) {
      if (!pc.isConnected) this.uiDoc.body.appendChild(pc);
      if (this.placeFastCanvas(pc)) {
        this.predCtx.save();
        this.predBox = null;
      }
    }
    return this.fastCtx;
  }
  // The guess layer is created only once a stroke actually needs a lead
  // (a late sample, or the setting). A desktop pen at 0.1 ms never allocates it.
  private ensurePred(): CanvasRenderingContext2D | null {
    if (!this.fastInk) return null;
    if (!this.predInk || !this.predInk.isConnected) {
      const made = this.mountFastCanvas("ip-fastink ip-predink");
      if (!made) return null;
      this.predInk = made.canvas;
      this.predCtx = made.ctx;
      this.predBox = null;
      if (this.placeFastCanvas(this.predInk)) this.predCtx.save();
    }
    this.applyPageTransform(this.predCtx);
    return this.predCtx;
  }
  // Page pixels -> fast-layer pixels, clipped to the page.
  private applyPageTransform(ctx: CanvasRenderingContext2D) {
    const live = this.liveCanvas;
    const sr = this.stageViewport();
    if (!live || !sr) return;
    const r = this.strokeRect ?? live.getBoundingClientRect();
    const dpr = this.fastDpr || this.inkDpr();
    const k = (r.width / Math.max(1, live.width)) * dpr;
    this.fastK = k;
    this.fastTx = (r.left - sr.left) * dpr;
    this.fastTy = (r.top - sr.top) * dpr;
    ctx.restore();
    ctx.save();
    ctx.setTransform(k, 0, 0, k, this.fastTx, this.fastTy);
    ctx.beginPath();
    ctx.rect(0, 0, live.width, live.height);
    ctx.clip();
  }
  private fastBegin(): boolean {
    const ctx = this.ensureFastInk();
    const live = this.liveCanvas;
    if (!ctx || !live) return false;
    this.applyPageTransform(ctx);
    if (this.predCtx) {
      this.predClear();
      this.applyPageTransform(this.predCtx);
    }
    this.recent = [];
    this.fastBox = null;
    return true;
  }
  // Guessed lead from Settings. Off is 0: no predicted line.
  private extraPredictMs() {
    if (this.plugin.settings.fastInk === false || this.plugin.batterySaver) return 0;
    const m = this.plugin.settings.penPredict;
    return m === "short" ? 25 : m === "long" ? 50 : 0;
  }
  // Lead from Settings only. v0.22.4 also added the sample's measured age
  // (about 33 ms on a Boox) with the setting off; that guess overshot, so
  // it is not added anymore. Off means no predicted line.
  private leadMs() {
    if (!this.fastOn || this.plugin.settings.fastInk === false) return 0;
    return this.extraPredictMs();
  }
  // Grow the rectangle pen-up will clear. Page px in, canvas px stored.
  private noteFastPoints(pts: number[][], from: number) {
    if (!this.fastK) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = from; i < pts.length; i++) {
      const x = pts[i][0], y = pts[i][1];
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    if (x0 === Infinity) return;
    const pad = (this.size || 4) + 8;
    const k = this.fastK;
    const box: Rect = [
      (x0 - pad) * k + this.fastTx,
      (y0 - pad) * k + this.fastTy,
      (x1 + pad) * k + this.fastTx,
      (y1 + pad) * k + this.fastTy,
    ];
    this.fastBox = unionRect(this.fastBox, box);
  }
  private predClear() {
    const b = this.predBox;
    if (!b || !this.predCtx) return;
    this.predCtx.clearRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    this.predBox = null;
  }
  // From the end of the painted ink (the midpoint before the last sample)
  // through the last sample to where the pen should be `ms` from now, by
  // the velocity of the last ~30 ms of samples. Capped, and dropped when the
  // pen is (nearly) still. Never saved.
  private drawPrediction() {
    const ms = this.leadMs();
    this.lastLead = ms;
    const pts = this.cur;
    const rc = this.recent;
    if (ms < 8 || !this.fastOn || this.tool !== "pen" || pts.length < 2 || rc.length < 2) {
      this.predClear();
      return;
    }
    const last = rc[rc.length - 1];
    let k = rc.length - 2;
    while (k > 0 && last.t - rc[k].t < 30) k--;
    const dt = last.t - rc[k].t;
    if (dt <= 0 || dt > 120) {
      this.predClear();
      return;
    }
    const vx = (last.x - rc[k].x) / dt;
    const vy = (last.y - rc[k].y) / dt;
    const live = this.liveCanvas;
    const scale = live.width / PAGE_PX.a4.w;
    const sp = Math.hypot(vx, vy);
    if (sp < 0.05 * scale) {
      this.predClear();
      return; // px per ms: the pen is basically still
    }
    let dx = vx * ms;
    let dy = vy * ms;
    const cap = 100 * scale; // ~17 mm on A4; stops a bad velocity drawing a spike
    const d = Math.hypot(dx, dy);
    if (d > cap) {
      dx *= cap / d;
      dy *= cap / d;
    }
    const ctx = this.ensurePred();
    if (!ctx) return;
    this.predClear();
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const sx = (a[0] + b[0]) / 2;
    const sy = (a[1] + b[1]) / 2;
    const ex = b[0] + dx;
    const ey = b[1] + dy;
    const w = Math.max(1, penWidth(this.size, b[2] || 0.5, this.ps));
    ctx.save();
    ctx.strokeStyle = this.color;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.restore();
    const pad = w + 2;
    this.predBox = [
      Math.min(sx, b[0], ex) - pad,
      Math.min(sy, b[1], ey) - pad,
      Math.max(sx, b[0], ex) + pad,
      Math.max(sy, b[1], ey) + pad,
    ];
  }
  private fastClearNow() {
    this.predClear();
    this.fastClearPending = false;
    if (!this.fastCtx || !this.fastInk || !this.fastDirty) return;
    const ctx = this.fastCtx;
    ctx.restore(); // drop transform + clip, so the rect below is canvas pixels
    const b = this.fastBox;
    if (b) {
      const x = Math.floor(Math.min(b[0], b[2])) - 3;
      const y = Math.floor(Math.min(b[1], b[3])) - 3;
      const w = Math.ceil(Math.abs(b[2] - b[0])) + 6;
      const h = Math.ceil(Math.abs(b[3] - b[1])) + 6;
      ctx.clearRect(x, y, w, h);
    } else ctx.clearRect(0, 0, this.fastInk.width, this.fastInk.height);
    ctx.save();
    this.fastDirty = false;
    this.fastBox = null;
  }
  private destroyFastLayer() {
    this.fastClearPending = false;
    this.fastOn = false;
    this.fastDirty = false;
    this.fastBox = null;
    this.predBox = null;
    this.fastInk?.remove();
    this.predInk?.remove();
    this.fastInk = undefined;
    this.predInk = undefined;
    this.fastCtx = undefined;
    this.predCtx = undefined;
  }
  // Clear once the committed ink has had time to reach the screen (two
  // frames), and never under a stroke that is being written.
  private fastClearSoon() {
    if (this.fastClearPending) return;
    this.fastClearPending = true;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (!this.fastClearPending) return;
        if (this.fastOn && this.drawing) {
          this.fastClearPending = false; // the next pen-up schedules it again
          return;
        }
        this.fastClearNow();
      })
    );
  }

  // ---- pointer dispatch -----------------------------------------------------
  private toPage(e: PointerEvent): [number, number] {
    const c = this.liveCanvas;
    const r = this.strokeRect ?? c.getBoundingClientRect();
    return [
      (e.clientX - r.left) * (c.width / r.width),
      (e.clientY - r.top) * (c.height / r.height),
    ];
  }
  private toStage(e: PointerEvent): { x: number; y: number } {
    const r = this.stageEl.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerDown(e: PointerEvent) {
    if (e.pointerType === "touch") return this.touchDown(e);
    if (this.rulerGrab(e, true)) return;
    const held = this.penButtonHeld(e, true);
    if (this.btnMode() === "toggle") {
      const press = held && !this.btnWasHeld;
      if (e.pointerType === "pen") this.btnWasHeld = held;
      // a press switches to the eraser, or back to the pen (that touch
      // then only switches: it neither erases nor writes)
      if (press && this.toggleEraser() === "pen") return;
    } else if (held) this.startButtonErase();
    else if (this.btnErase) this.endButtonErase();
    this.penDown(e);
    if (e.pointerType === "pen") {
      this.lastPenEv = e;
      this.penSeq++;
      const p = this.pageRef;
      this.btnDowns.push({ wall: wallOf(e.timeStamp), erase: held, page: p, before: p ? p.strokes.length : 0 });
      if (this.btnDowns.length > 12) this.btnDowns.shift();
      if (!held) this.askAppAboutButton(e);
    }
  }
  // Recent pen-downs the WebView saw, and whether each was taken as a button
  // erase: an erase stroke the app reports for one of these was done here.
  private btnDowns: { wall: number; erase: boolean; page: Page | null; before: number }[] = [];
  private btnDownAt(wall: number) {
    let best: (typeof this.btnDowns)[number] | null = null;
    for (const d of this.btnDowns)
      if (Math.abs(d.wall - wall) <= 400 && (!best || Math.abs(d.wall - wall) < Math.abs(best.wall - wall))) best = d;
    return best;
  }
  // The InkPages Pen app (0.6.6+) reports each pen-button erase stroke as a
  // path. BOOX may keep such a stroke to itself (the WebView never sees the
  // pen), so erase along the path here, unless it was already done above.
  appErases(list: AppErase[]): AppErase[] {
    const taken: AppErase[] = [];
    const now = Date.now();
    for (const rec of list) {
      if (this.activePointerId !== null) break; // the pen is on the page: after it lifts
      taken.push(rec);
      if (now - rec.t1 > 8000 || this.btnMode() === "off") continue; // too old / not wanted
      const d = this.btnDownAt(rec.t0);
      if (d?.erase) continue; // the WebView saw it and it was erased already
      this.applyAppErase(rec, d);
    }
    return taken;
  }
  private applyAppErase(rec: AppErase, d: (typeof this.btnDowns)[number] | null) {
    const toggle = this.btnMode() === "toggle";
    const tool = this.tool;
    if (tool !== "pen" && tool !== "highlighter" && !(toggle && tool === "eraser")) return;
    if (d) d.erase = true;
    const p = d?.page ?? null;
    if (toggle && tool === "eraser") {
      // a press with the eraser on: back to the pen; undo what that touch erased
      if (p && p.strokes.length < d.before && this.undoStack.length) {
        this.undo();
        this.redoStack.pop();
      }
      this.toggleEraser();
      return;
    }
    if (p && p === this.pageRef && p.strokes.length === d.before + 1) {
      // the WebView drew it as ink: take that back and erase along it
      this.eraseLateStroke(p, p.strokes[p.strokes.length - 1], d.before);
    } else this.eraseAlongClient(rec.pts);
    if (toggle) this.toggleEraser();
  }
  private eraseAlongClient(flat: number[]) {
    const xy: number[][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) xy.push([flat[i], flat[i + 1]]);
    let sl: Slot | null = null;
    for (const q of xy) if ((sl = this.slotAtClient(q[0], q[1]))) break;
    if (!sl) return;
    if (sl.page !== this.pageRef) this.activateSlot(sl);
    const slot = sl;
    this.eraseAlongPage(slot.page, xy.map(([x, y]) => [...this.toSlotPage(slot, x, y), 0.5]));
  }
  // On BOOX the WebView doesn't report the pen's side button / eraser end,
  // but the InkPages Pen app's pen reader does: ask it about this pen-down
  // and switch to the eraser if it was erasing. The answer takes a few ms;
  // the start of the stroke drawn meanwhile is dropped (switchMidGesture),
  // or, if the pen has already lifted, the ink is taken back and erased along.
  private askAppAboutButton(e: PointerEvent) {
    const h = this.plugin.penHelper;
    if (!h || !h.hearing) return;
    const toggle = this.btnMode() === "toggle";
    if (this.tool !== "pen" && this.tool !== "highlighter" && !(toggle && this.tool === "eraser")) return;
    const seq = this.penSeq;
    const id = e.pointerId;
    const p = this.pageRef;
    const before = p ? p.strokes.length : 0;
    const wall = wallOf(e.timeStamp);
    void h.penQuery(wall).then((r) => {
      if (!r || seq !== this.penSeq || this.pageRef !== p || !p) return;
      // the app's pen reader didn't see this pen-down, so it isn't drawing
      // it (the pen is outside the area it really has): draw it ourselves
      if (r.known === false && this.helperInk && this.activePointerId === id && this.drawing) {
        this.helperInk = false;
        this.liveIdx = 0;
        this.drawFreeLive();
      }
      if (!r.erasing || this.btnMode() === "off") return;
      const d = this.btnDownAt(wall);
      if (d) d.erase = true;
      if (toggle) return this.appPressed(p, id, before, e);
      if (this.activePointerId === id && this.drawing && !this.btnErase) {
        this.switchMidGesture(this.lastPenEv || e, true);
        if (this.btnErase) this.btnErase.via = "app";
      } else if (this.activePointerId === null && p.strokes.length === before + 1) {
        this.eraseLateStroke(p, p.strokes[p.strokes.length - 1], before);
      }
    });
  }
  // The answer came after the pen lifted: the "stroke" was an eraser swipe.
  private eraseLateStroke(p: Page, s: Stroke, before: number) {
    // take the ink back (and its hold-to-shape step, if any)
    for (let k = 0; k < 2 && p.strokes.length > before && this.undoStack.length; k++) this.undo();
    if (p.strokes.length > before) return; // something else happened meanwhile
    this.redoStack = [];
    this.eraseAlongPage(p, s.points);
  }
  // Erase along a path on page p (the active page), as one eraser swipe.
  private eraseAlongPage(p: Page, pts: number[][]) {
    if (p !== this.pageRef || !pts.length) return;
    const prev = this.tool;
    this.tool = "eraser";
    this.drawing = true;
    this.eraseRemoved = [];
    this.eraseTexts = [];
    this.eraseLast = null;
    if (this.eraserRubs()) for (const q of pts) this.eraseAt(q[0], q[1]);
    else this.eraseArea = this.eraserMode() === "box" ? [pts[0], pts[pts.length - 1]] : pts.map((q) => [q[0], q[1]]);
    this.finishErase(p);
    this.drawing = false;
    this.tool = prev;
    this.updateToolButtons();
  }

  // ---- scribble to erase ------------------------------------------------------
  // Fill in between pen samples so a fast scribble has no gaps: points along
  // the path at most `step` apart.
  private scribbleSpots(pts: number[][], step: number): number[][] {
    const out: number[][] = [];
    if (!pts.length) return out;
    step = Math.max(1, step);
    out.push(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.floor(d / step);
      for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / (n + 1), a[1] + ((b[1] - a[1]) * k) / (n + 1)]);
      out.push(b);
    }
    return out;
  }
  // Does this finished pen path look like a scratch-out rather than writing?
  // A scratch-out goes side to side across its whole width again and again;
  // handwriting, however fast, moves on along the line, so it never crosses
  // its own width more than once. (0.46.0 counted sharp turns instead, and
  // fast cursive — m, n, u, w — is full of them: it erased words as written.)
  // The caller also checks that the scribble lies on top of existing ink.
  private looksLikeScribble(pts: number[][]): boolean {
    if (!pts || pts.length < 6) return false;
    const sc = this.liveCanvas.width / PAGE_PX.a4.w; // 1 on A4; scales other sizes
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, len = 0;
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0];
      const y = pts[i][1];
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
      if (i) len += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    }
    const w = maxx - minx;
    if (len < 140 * sc || w < 40 * sc) return false; // too small to be deliberate
    const diag = Math.hypot(w, maxy - miny);
    // a scratch-out doubles back on itself: its path is far longer than its span
    if (len / diag < 2.4) return false;
    // count runs of sideways motion that each cross at least half the width
    // (x jitter under 4 px ignored); three = across, back and across again
    const jit = 4 * sc;
    const s: number[][] = [pts[0]];
    for (const q of pts) if (Math.abs(q[0] - s[s.length - 1][0]) >= jit) s.push(q);
    let sweeps = 0;
    let start = s[0][0];
    let dir = 0;
    for (let i = 1; i < s.length; i++) {
      const d = Math.sign(s[i][0] - s[i - 1][0]);
      if (dir && d !== dir) {
        if (Math.abs(s[i - 1][0] - start) >= 0.5 * w) sweeps++;
        start = s[i - 1][0];
      }
      dir = d;
    }
    if (Math.abs(s[s.length - 1][0] - start) >= 0.5 * w) sweeps++;
    return sweeps >= 3;
  }
  private scribbleRadius() {
    const sc = this.liveCanvas.width / PAGE_PX.a4.w;
    return this.plugin.settings.scribbleEraseMode === "partial" ? (this.plugin.settings.eraserSize || 14) * sc : 22 * sc;
  }
  // Is the scribble drawn on top of editable ink? At least a quarter of its
  // path must lie within 10 px of ink: scratching out a word does, writing
  // next to (or touching) other text doesn't.
  private scribbleOnInk(p: Page, pts: number[][]): boolean {
    const sc = this.liveCanvas.width / PAGE_PX.a4.w;
    const r = 10 * sc;
    const spots = this.scribbleSpots(pts, 3 * sc);
    if (!spots.length) return false;
    const box: Rect = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of spots) {
      box[0] = Math.min(box[0], q[0] - r);
      box[1] = Math.min(box[1], q[1] - r);
      box[2] = Math.max(box[2], q[0] + r);
      box[3] = Math.max(box[3], q[1] + r);
    }
    const near = p.strokes.filter((s) => this.canEdit(s) && rectsOverlap(strokeBounds(s), box));
    if (!near.length) return false;
    const need = Math.ceil(spots.length * 0.25);
    let on = 0;
    for (let i = 0; i < spots.length; i++) {
      const q = spots[i];
      if (near.some((s) => strokeHit(s, q[0], q[1], r)) && ++on >= need) return true;
      if (on + (spots.length - 1 - i) < need) return false; // can't reach it any more
    }
    return false;
  }
  // Treat the finished pen path as an erase gesture. Returns true if it erased
  // anything (one undo step); false if nothing matched, so the caller can
  // commit the stroke as ordinary ink instead.
  private scribbleEraseAlong(p: Page, pts: number[][]): boolean {
    if (p !== this.pageRef) return false;
    const r = this.scribbleRadius();
    const spots = this.scribbleSpots(pts, r * 0.5);
    const box: Rect = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of spots) {
      box[0] = Math.min(box[0], q[0] - r);
      box[1] = Math.min(box[1], q[1] - r);
      box[2] = Math.max(box[2], q[0] + r);
      box[3] = Math.max(box[3], q[1] + r);
    }
    if (this.plugin.settings.scribbleEraseMode === "partial") {
      // rub out just the ink under the scribble, splitting strokes
      this.eraseBefore = null;
      this.eraseCutCid = false;
      let dirty: Rect | null = null;
      for (let i = p.strokes.length - 1; i >= 0; i--) {
        const s = p.strokes[i];
        if (!this.canEdit(s) || !rectsOverlap(strokeBounds(s), box)) continue;
        let pieces: number[][][] = [s.points];
        let cut = false;
        for (const q of spots) {
          const next: number[][][] = [];
          for (const pp of pieces) {
            const c = cutStroke({ ...s, points: pp }, q[0], q[1], r);
            if (c) {
              cut = true;
              next.push(...c);
            }
            else next.push(pp);
          }
          pieces = next;
          if (!pieces.length) break;
        }
        if (!cut) continue;
        if (!this.eraseBefore) this.eraseBefore = p.strokes.slice();
        if (s.cid?.length) this.eraseCutCid = true;
        dirty = unionRect(dirty, strokeBounds(s));
        const { points: _drop, ...style } = s;
        p.strokes.splice(i, 1, ...pieces.map((pp) => ({ ...style, points: pp })));
      }
      if (!this.eraseBefore) return false;
      if (dirty) this.redrawInkRect(p, dirty, undefined, this.eraseCutCid);
      this.pushCutUndo(p);
      this.eraseCutCid = false;
      return true;
    }
    // whole-stroke mode: remove every stroke the scribble crosses
    const removed = this.removeStrokes(p, (s) => {
      if (!this.canEdit(s) || !rectsOverlap(strokeBounds(s), box)) return false;
      for (const q of spots) if (strokeHit(s, q[0], q[1], r)) return true;
      return false;
    });
    if (!removed.length) return false;
    let rect: Rect | null = null;
    for (const x of removed) rect = unionRect(rect, strokeBounds(x.stroke));
    this.redrawInkRect(p, rect, undefined, removed.some((x) => x.stroke.cid));
    this.pushEraseUndo(p, removed);
    return true;
  }
  private onPointerMove(e: PointerEvent) {
    if (e.pointerType === "touch") return this.touchMove(e);
    if (this.rulerDrag?.ids.includes(e.pointerId)) return this.rulerMove(e);
    if (e.pointerType === "pen") this.lastPenEv = e;
    if (this.tool === "hand" && e.pointerType === "mouse" && this.activePointerId === null) this.handCursor(e);
    if (e.pointerType === "pen" && this.btnMode() === "toggle") {
      const held = this.penButtonHeld(e);
      if (held && !this.btnWasHeld) {
        if (e.pointerId === this.activePointerId) this.toggleMidGesture(e);
        else if (this.activePointerId === null) this.toggleEraser();
      }
      this.btnWasHeld = held;
    } else if (e.pointerType === "pen" && this.btnMode() === "hold" && this.btnErase?.via !== "app") {
      const held = this.penButtonHeld(e);
      const mine = e.pointerId === this.activePointerId; // pen is on the page
      const hovering = this.activePointerId === null;
      if (held && !this.btnErase) {
        // pressed while hovering, or in the middle of a stroke
        if (mine) this.switchMidGesture(e, true);
        else if (hovering) this.startButtonErase();
      } else if (!held && this.btnErase) {
        // released: back to the previous tool (continuing to write if the
        // pen is still on the screen)
        if (mine) this.switchMidGesture(e, false);
        else if (hovering) this.endButtonErase();
      }
    }
    this.penMove(e);
  }
  private onPointerUp(e: PointerEvent) {
    if (e.pointerType === "touch") return this.touchUp(e);
    if (this.rulerDrag?.ids.includes(e.pointerId)) return this.rulerRelease(e);
    this.penUp(e);
    if (this.btnErase && !this.penButtonHeld(e)) this.endButtonErase();
    if (e.pointerType === "pen") this.btnWasHeld = this.penButtonHeld(e);
  }

  // What the pen's side button (or eraser end) does: erase while held,
  // switch to the eraser and back, or nothing (left to the system).
  btnMode(): "hold" | "toggle" | "off" {
    const s = this.plugin.settings;
    if (s.penButton === "hold" || s.penButton === "toggle" || s.penButton === "off") return s.penButton;
    return s.penButtonErases === false ? "off" : "hold";
  }
  private btnWasHeld = false;
  private toggledFrom: EditorTool | null = null;
  // Switch to the eraser (it stays on), or back to the tool before it.
  private toggleEraser(): "eraser" | "pen" {
    this.endButtonErase();
    if (this.tool === "eraser") {
      const back = this.toggledFrom && this.toggledFrom !== "eraser" ? this.toggledFrom : "pen";
      this.toggledFrom = null;
      this.tool = back;
      this.updateToolButtons();
      return "pen";
    }
    this.toggledFrom = this.tool;
    if (this.tool === "select" || this.tool === "hand") this.clearSelection();
    this.tool = "eraser";
    this.closePresetPop();
    this.updateToolButtons();
    return "eraser";
  }
  // The button was pressed with the pen on the screen.
  private toggleMidGesture(e: PointerEvent) {
    if (this.tool !== "eraser") {
      // writing → erasing from here on (a short start of a stroke is dropped)
      this.switchMidGesture(e, true);
      const prev = this.btnErase?.prev ?? "pen";
      this.btnEraseOff?.();
      this.btnEraseOff = undefined;
      this.btnErase = null;
      this.toggledFrom = prev;
      return;
    }
    // erasing → back to the pen: what this touch erased is put back, and the
    // rest of it does nothing
    this.cancelTouch(e);
    this.toggleEraser();
  }
  // End the gesture under way and undo what it did; the rest of the touch is ignored.
  private cancelTouch(e: PointerEvent) {
    if (this.activePointerId === null) return;
    const u = this.undoStack.length;
    this.cur = [];
    this.clearLive();
    this.endGesture(e);
    if (this.undoStack.length > u) {
      this.undo();
      this.redoStack.pop();
    }
    this.activePointerId = null;
    this.drawing = false;
  }
  // BOOX: the InkPages Pen app says this pen-down was made with the button held.
  private appPressed(p: Page, id: number, before: number, e: PointerEvent) {
    const live = this.activePointerId === id && this.drawing;
    if (this.tool === "eraser") {
      // back to the pen; undo what this touch erased
      if (live) this.cancelTouch(this.lastPenEv || e);
      else if (this.activePointerId === null && p.strokes.length < before && this.undoStack.length) {
        this.undo();
        this.redoStack.pop();
      }
      this.toggleEraser();
      return;
    }
    if (live) this.toggleMidGesture(this.lastPenEv || e);
    else if (this.activePointerId === null && p.strokes.length === before + 1) {
      // already lifted: that stroke was an eraser swipe; the eraser stays on
      this.eraseLateStroke(p, p.strokes[p.strokes.length - 1], before);
      this.toggleEraser();
    } else this.toggleEraser();
  }

  // ---- pen side button / eraser end -> temporary eraser ----------------------
  // Chromium reports the barrel button as buttons & 2 and a pen's eraser end
  // as buttons & 32 (button 5).
  private penButtonHeld(e: PointerEvent, down = false): boolean {
    if (e.pointerType !== "pen" || this.btnMode() === "off") return false;
    if ((e.buttons & 2) !== 0 || (e.buttons & 32) !== 0) return true;
    return down && (e.button === 2 || e.button === 5);
  }
  private startButtonErase() {
    if (this.btnErase || this.tool === "eraser") return;
    this.btnErase = { prev: this.tool };
    if (this.tool === "select" || this.tool === "hand") this.clearSelection();
    this.tool = "eraser";
    this.closePresetPop();
    this.updateToolButtons();
    // the button can be released anywhere (over the toolbar, off the page):
    // watch every pen event until it is
    const watch = (ev: PointerEvent) => {
      if (ev.pointerType !== "pen" || !this.btnErase) return;
      if (ev.pointerId === this.activePointerId) return; // pen down: handled above
      if (!this.penButtonHeld(ev)) this.endButtonErase();
    };
    const leave = (ev: PointerEvent) => {
      if (ev.pointerType === "pen" && this.activePointerId === null) this.endButtonErase();
    };
    const d = this.uiDoc;
    d.addEventListener("pointermove", watch, true);
    d.addEventListener("pointerup", watch, true);
    d.addEventListener("pointerleave", leave, true);
    this.btnEraseOff = () => {
      d.removeEventListener("pointermove", watch, true);
      d.removeEventListener("pointerup", watch, true);
      d.removeEventListener("pointerleave", leave, true);
    };
  }
  private endButtonErase() {
    this.btnEraseOff?.();
    this.btnEraseOff = undefined;
    if (!this.btnErase) return;
    const prev = this.btnErase.prev;
    this.btnErase = null;
    if (this.tool === "eraser") this.tool = prev;
    this.updateToolButtons();
  }
  // The button changed while the pen is on the screen: finish what the old
  // tool was doing, switch, and carry on from this point with the new tool.
  private switchMidGesture(e: PointerEvent, toEraser: boolean) {
    const id = this.activePointerId;
    let protect = false;
    if (toEraser && this.drawing && (this.tool === "pen" || this.tool === "highlighter")) {
      // A short stroke here almost always means the button was pressed a
      // moment after the pen touched down: drop it. A longer one is kept, and
      // the eraser leaves it alone until the pen lifts (it starts right on
      // its tip).
      let len = 0;
      for (let i = 1; i < this.cur.length; i++)
        len += Math.hypot(this.cur[i][0] - this.cur[i - 1][0], this.cur[i][1] - this.cur[i - 1][1]);
      if (len < 60) {
        this.cur = [];
        this.clearLive();
      } else protect = true;
    }
    const before = this.pageRef?.strokes.length ?? 0;
    this.endGesture(e);
    if (protect && this.pageRef && this.pageRef.strokes.length > before)
      this.eraseProtect = this.pageRef.strokes[this.pageRef.strokes.length - 1];
    if (toEraser) this.startButtonErase();
    else this.endButtonErase();
    this.activePointerId = id;
    this.beginGesture(e);
    this.lastSampleTs = e.timeStamp;
  }
  private onRawUpdate(e: PointerEvent) {
    if (e.pointerId !== this.activePointerId || !this.drawing) return;
    if (this.tool !== "pen" && this.tool !== "highlighter") return;
    this.ingestSamples(e);
  }
  // Add the (coalesced) samples of an event that we haven't seen yet, then
  // paint just the new part of the stroke.
  private lastSampleTs = -1;
  // Samples already taken this stroke. Some WebViews give every coalesced
  // sample of a batch the same timestamp as the event, so "newer timestamp"
  // alone would keep only the oldest sample of each batch and drop the rest
  // (fewer points, and ink a frame behind). A sample is "seen" by its
  // timestamp *and* position; pointerrawupdate and pointermove deliver the
  // same samples, which this also de-duplicates.
  private seenSamples: string[] = [];
  private seenSet = new Set<string>();
  private resetSeen() {
    this.seenSamples = [];
    this.seenSet.clear();
  }
  private markSeen(ev: PointerEvent): boolean {
    const key = ev.timeStamp + ":" + ev.clientX + ":" + ev.clientY;
    if (this.seenSet.has(key)) return false;
    this.seenSet.add(key);
    this.seenSamples.push(key);
    if (this.seenSamples.length > 256) this.seenSet.delete(this.seenSamples.shift());
    return true;
  }
  // stats only: display frames while the pen is down
  private frameLoop = 0;
  private countFrames() {
    const id = ++this.frameLoop; // one loop per stroke
    const tick = (t: number) => {
      if (!this.drawing || id !== this.frameLoop) return;
      const st = this.stats;
      if (st.lastFrame) st.gapMax = Math.max(st.gapMax, t - st.lastFrame);
      st.lastFrame = t;
      st.frames++;
      window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }
  private ingestSamples(e: PointerEvent) {
    const list: PointerEvent[] =
      e.getCoalescedEvents?.() ?? [];
    if (!list.length) list.push(e);
    let added = false;
    const now = performance.now();
    this.lastInputAt = now;
    const wait = Math.max(0, now - e.timeStamp); // how long the event queued
    this.stats.n++;
    this.stats.waitSum += wait;
    if (wait > this.stats.waitMax) this.stats.waitMax = wait;
    this.stats.t1 = now;
    if (e.type === "pointerrawupdate") this.stats.raw++;
    else this.stats.move++;
    this.stats.listSum += list.length;
    if (list.length > 1 && list[0].timeStamp === list[list.length - 1].timeStamp) this.stats.sameTs++;
    for (const ev of list) {
      if (ev.timeStamp < this.lastSampleTs) continue; // older than what we have
      if (!this.markSeen(ev)) continue;
      this.lastSampleTs = ev.timeStamp;
      this.pushPoint(ev);
      this.plugin.penHelper?.feedPoint(ev.clientX, ev.clientY);
      const q = this.cur[this.cur.length - 1];
      if (q) {
        this.recent.push({ x: q[0], y: q[1], t: ev.timeStamp });
        if (this.recent.length > 16) this.recent.shift();
      }
      this.stats.samples++;
      added = true;
    }
    if (added) {
      this.lastWait = Math.max(0, performance.now() - this.lastSampleTs);
      this.drawFreeLive();
      if (this.fastOn && !this.helperInk) this.drawPrediction();
    }
  }

  // ---- touch gestures -------------------------------------------------------
  private fingerDraws(): boolean {
    if (this.tool === "hand" || this.tool === "text") return false; // it pans (and taps)
    return !this.plugin.settings.penOnly;
  }
  private computePinch() {
    const vals = [...this.touch.values()];
    const a = vals[0];
    const b = vals[1];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  }
  private touchDown(e: PointerEvent) {
    // a finger on the ruler moves / turns it (a 2nd finger twists it)
    if (this.rulerGrab(e, false)) return;
    const sp = this.toStage(e);
    this.touch.set(e.pointerId, sp);
    if (this.touch.size >= 2) {
      if (this.swipe) this.swipe.ok = false;
      this.scrollFromY = null; // a pinch, not a scroll
      this.disarmWordHold();
      if (this.wordDrag) {
        this.wordDrag = false;
        this.clearWordSel(true);
      }
      if (this.touchDrawId != null) {
        // abort an in-progress finger stroke in favour of the pinch
        this.plugin.penHelper?.feedEnd(true);
        this.cur = [];
        this.drawing = false;
        this.handPress = null;
        this.lasso = null;
        if (this.moving || this.transform) this.handleSelectUp(0, 0); // (keeps it where it is)
        else if (!this.hasSel()) this.clearLive();
        this.touchDrawId = null;
        this.activePointerId = null;
        this.strokeRect = null;
      }
      this.panPrev = null;
      this.gesturePrev = this.computePinch();
      return;
    }
    if (this.fingerDraws() || (this.tool === "hand" && this.handTakes(e))) {
      this.touchDrawId = e.pointerId;
      this.penDown(e);
    } else {
      this.panPrev = sp;
      this.gesturePrev = null;
      this.scrollFromY = this.pan.y;
      if (this.wordSel) this.clearWordSel(true);
      const pg = this.slotAtClient(e.clientX, e.clientY);
      if (pg && pg.page.kind === "pdf" && this.tool !== "text") {
        const [px, py] = this.toSlotPage(pg, e.clientX, e.clientY);
        this.armWordHold(px, py, e.clientX, e.clientY, true);
      }
      this.swipe = { x: e.clientX, y: e.clientY, t: performance.now(), px: this.pan.x, py: this.pan.y, ok: true };
    }
  }
  private touchMove(e: PointerEvent) {
    if (this.rulerDrag?.ids.includes(e.pointerId)) return this.rulerMove(e);
    if (!this.touch.has(e.pointerId)) return;
    if (this.wordDrag && this.touch.size === 1) {
      // the finger picked a word: dragging now extends it (no panning)
      const [px, py] = this.toPage(e);
      this.extendWordSel(px, py);
      return;
    }
    if (this.wordHold?.touch && Math.hypot(e.clientX - this.wordHold.cx, e.clientY - this.wordHold.cy) > 10) this.disarmWordHold();
    const sp = this.toStage(e);
    this.touch.set(e.pointerId, sp);
    if (this.touchDrawId === e.pointerId) {
      this.penMove(e);
      return;
    }
    if (this.touch.size >= 2) {
      const now = this.computePinch();
      if (this.gesturePrev) {
        this.zoomAround(now.mx, now.my, now.dist / this.gesturePrev.dist);
        this.pan.x += now.mx - this.gesturePrev.mx;
        this.pan.y += now.my - this.gesturePrev.my;
        this.applyTransform();
      }
      this.gesturePrev = now;
    } else if (this.touch.size === 1 && this.panPrev) {
      if (!this.plugin.settings.scrollLock) this.pan.x += sp.x - this.panPrev.x;
      this.pan.y += sp.y - this.panPrev.y;
      this.panPrev = sp;
      this.applyTransform();
    }
  }
  private touchUp(e: PointerEvent) {
    if (this.rulerDrag?.ids.includes(e.pointerId)) return this.rulerRelease(e);
    this.touch.delete(e.pointerId);
    if (this.wordHold?.touch) this.disarmWordHold();
    if (this.wordDrag && this.touch.size === 0) {
      this.wordDrag = false;
      this.panPrev = null;
      this.gesturePrev = null;
      this.swipe = null;
      this.scrollFromY = null;
      this.showWordBar();
      return;
    }
    if (this.touchDrawId === e.pointerId) {
      this.penUp(e);
      this.touchDrawId = null;
    }
    if (this.touch.size === 1) {
      this.panPrev = [...this.touch.values()][0];
      this.gesturePrev = null;
    } else if (this.touch.size === 0) {
      const wasPan = !!this.panPrev;
      this.panPrev = null;
      this.gesturePrev = null;
      if (wasPan && this.fingerTap(e)) return;
      if (wasPan && this.swipeTurn(e)) return;
      if (wasPan) this.settleScroll();
    } else {
      this.gesturePrev = this.computePinch();
    }
  }

  // A finger tap with the Hand or the Text tool (a drag pans the page).
  private fingerTap(e: PointerEvent): boolean {
    const sw = this.swipe;
    if ((this.tool !== "hand" && this.tool !== "text") || !sw || !sw.ok || e.type === "pointercancel") return false;
    if (Math.hypot(e.clientX - sw.x, e.clientY - sw.y) > 10 || performance.now() - sw.t > 700) return false;
    this.swipe = null;
    this.scrollFromY = null;
    if (this.tool === "hand") this.handTap(...this.toPage(e));
    else this.textTap(...this.toPage(e));
    return true;
  }

  // A quick sideways one-finger flick turns the page, when the page fits the
  // width: there is nothing to pan sideways then. Zoomed in, it pans.
  private swipeTurn(e: PointerEvent): boolean {
    const sw = this.swipe;
    this.swipe = null;
    if (!sw || !sw.ok || this.plugin.settings.swipePages === false) return false;
    const dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    const dt = performance.now() - sw.t;
    if (dt > 450 || Math.abs(dx) < 80 || Math.abs(dx) < 2 * Math.abs(dy)) return false;
    if (this.scale > this.fitScale() * 1.08) return false;
    const to = this.current + (dx < 0 ? 1 : -1);
    if (to < 0 || to >= this.nb.pages.length) return false;
    // undo the bit of panning the flick did, then turn
    this.pan.x = sw.px;
    this.pan.y = sw.py;
    this.applyTransform();
    this.step(dx < 0 ? 1 : -1);
    return true;
  }

  applyLayoutSettings() {
    this.rootEl?.toggleClass("ip-rail-right", this.plugin.settings.railSide === "right");
    this.updateChapterLabel();
    this.scheduleSharp(0);
    this.updateQuick();
    this.fitScreen();
  }

  // ---- pen / mouse / finger-draw tool logic ---------------------------------
  private pushPoint(e: PointerEvent) {
    let [px, py] = this.toPage(e);
    if (this.rulerEdge) [px, py] = projectOnEdge(this.rulerEdge, px, py);
    // 0.1 px is far below what you can see; keeps files small and saves fast
    const x = Math.round(px * 10) / 10;
    const y = Math.round(py * 10) / 10;
    let pr = e.pressure;
    if (!pr || pr <= 0) pr = 0.5;
    pr = Math.round(pr * 100) / 100;
    // drop samples that didn't move (fast pens report several per pixel)
    const last = this.cur[this.cur.length - 1];
    if (last && Math.abs(last[0] - x) < 0.6 && Math.abs(last[1] - y) < 0.6) return;
    this.cur.push([x, y, pr]);
  }
  // Start a fresh live stroke (clears the live layer, resets the paint cursor).
  private startFreeLive() {
    this.clearLive(false);
    this.liveIdx = 0;
    this.helperInk = this.helperDraws() && !this.rulerEdge;
    // where the app really draws (app 0.6.2+): outside it we draw ourselves
    this.helperArea = this.helperInk ? this.plugin.penHelper?.area ?? null : null;
    this.helperChecked = 0;
    if (this.helperArea && this.liveCanvas) {
      const r = this.liveCanvas.getBoundingClientRect();
      this.helperMap = [r.left, r.top, r.width / (this.liveCanvas.width || 1)];
    }
    this.fastOn = !this.helperInk && this.fastWanted() && this.fastBegin();
    if (this.fastOn) this.fastClearPending = false; // keep earlier strokes until this one ends
    this.stats = InkPagesView.freshStats(performance.now());
    if (this.plugin.settings.showInputStats) this.countFrames();
    this.drawFreeLive();
  }
  // Paint only what's new since the last call: O(new points) per event.
  private drawFreeLive() {
    const pts = this.cur;
    if (!this.liveCanvas || !pts.length) return;
    // the InkPages Pen app is already drawing this stroke on the e-ink
    // screen; the finished stroke is drawn on pen-up as always. If the
    // stroke goes where the app doesn't draw, draw all of it here.
    if (this.helperInk) {
      if (this.helperCovers()) return;
      this.helperInk = false;
      this.liveIdx = 0;
    }
    const t0 = performance.now();
    if (this.fastOn && this.fastCtx) {
      const done = completePieces(pts.length);
      const from = this.liveIdx;
      if (done > from) {
        drawPenPieces(this.fastCtx, pts, this.size, this.color, from, done, penOpts(this.ps, this.penType));
        this.liveIdx = done;
        this.fastDirty = true;
      }
      this.noteFastPoints(pts, Math.max(0, from - 1));
      this.stats.drawSum += performance.now() - t0;
      return;
    }
    const ctx = this.liveCtx();

    if (this.tool === "highlighter") {
      // translucent: redraw the whole (cheap) polyline so overlaps don't
      // darken; only clear the area the stroke covers so far
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of pts) {
        if (q[0] < x0) x0 = q[0];
        if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1];
        if (q[1] > y1) y1 = q[1];
      }
      const pad = this.size + 12; // + the previous event's extent
      ctx.clearRect(x0 - pad - 40, y0 - pad - 40, x1 - x0 + 2 * pad + 80, y1 - y0 + 2 * pad + 80);
      ctx.save();
      ctx.globalAlpha = 0.33;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = this.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.1, pts[0][1] + 0.1);
      ctx.stroke();
      ctx.restore();
      this.liveIdx = pts.length;
      return;
    }

    // pen: paint only the pieces that became final since last time, using the
    // exact same renderer as the committed ink, so nothing changes on pen-up.
    // (liveIdx counts pieces here, not points.)
    const done = completePieces(pts.length);
    if (done > this.liveIdx) {
      drawPenPieces(ctx, pts, this.size, this.color, this.liveIdx, done, penOpts(this.ps, this.penType));
      this.liveIdx = done;
    }
    this.stats.drawSum += performance.now() - t0;
  }
  private snapPt(x: number, y: number): [number, number] {
    if (!this.plugin.settings.snapToGrid || !this.pageRef) return [x, y];
    const t = 18;
    return snapToTemplate(this.pageRef, x, y, t);
  }
  private drawShapeLive(bx: number, by: number) {
    if (!this.shapeStart) return;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    const pts = buildShape(this.shape, this.shapeStart[0], this.shapeStart[1], bx, by);
    drawStroke(ctx, {
      tool: "pen",
      kind: "poly",
      color: this.color,
      size: this.size,
      points: pts,
    });
  }
  private eraseAt(x: number, y: number) {
    this.eraseTextsAt([[x, y]]);
    if (this.eraserMode() === "partial") return this.cutAt(x, y);
    const p = this.pageRef;
    const radius = 22 * (this.liveCanvas.width / PAGE_PX.a4.w);
    const removed: { index: number; stroke: Stroke }[] = [];
    for (let i = p.strokes.length - 1; i >= 0; i--) {
      const s = p.strokes[i];
      if (s !== this.eraseProtect && this.colorOk(s) && strokeHit(s, x, y, radius)) {
        removed.push({ index: i, stroke: s });
        p.strokes.splice(i, 1);
      }
    }
    if (removed.length) {
      // one undo step per swipe (pushed on pen-up); repaint only where the
      // removed strokes were, at most once a frame
      this.eraseRemoved.push(...removed);
      for (const r of removed) this.inkDirty = unionRect(this.inkDirty, strokeBounds(r.stroke));
      this.queueInkRedraw();
    }
  }

  // Partial eraser: rub out only the ink under the eraser, splitting strokes.
  // Fills in between pen samples so a quick swipe leaves no islands.
  private partialRadius() {
    return (this.plugin.settings.eraserSize || 14) * (this.liveCanvas.width / PAGE_PX.a4.w);
  }
  private cutAt(x: number, y: number) {
    const p = this.pageRef;
    const r = this.partialRadius();
    const last = this.eraseLast;
    this.eraseLast = [x, y];
    const spots: number[][] = [];
    if (last) {
      const d = Math.hypot(x - last[0], y - last[1]);
      const n = Math.min(200, Math.floor(d / (r * 0.5)));
      for (let k = 1; k <= n; k++) spots.push([last[0] + ((x - last[0]) * k) / (n + 1), last[1] + ((y - last[1]) * k) / (n + 1)]);
    }
    spots.push([x, y]);
    if (spots.length > 1) this.eraseTextsAt(spots.slice(0, -1));
    const box: Rect = [Infinity, Infinity, -Infinity, -Infinity];
    for (const q of spots) {
      box[0] = Math.min(box[0], q[0] - r);
      box[1] = Math.min(box[1], q[1] - r);
      box[2] = Math.max(box[2], q[0] + r);
      box[3] = Math.max(box[3], q[1] + r);
    }
    let dirty: Rect | null = null;
    for (let i = p.strokes.length - 1; i >= 0; i--) {
      const s = p.strokes[i];
      if (s === this.eraseProtect || !rectsOverlap(strokeBounds(s), box) || !this.colorOk(s)) continue;
      let pieces: number[][][] = [s.points];
      let cut = false;
      for (const q of spots) {
        const next: number[][][] = [];
        for (const pts of pieces) {
          const c = cutStroke({ ...s, points: pts }, q[0], q[1], r);
          if (c) {
              cut = true;
              next.push(...c);
            }
          else next.push(pts);
        }
        pieces = next;
        if (!pieces.length) break;
      }
      if (!cut) continue;
      if (!this.eraseBefore) this.eraseBefore = p.strokes.slice();
      if (s.cid?.length) this.eraseCutCid = true;
      dirty = unionRect(dirty, strokeBounds(s));
      const { points: _drop, ...style } = s;
      p.strokes.splice(i, 1, ...pieces.map((pts) => ({ ...style, points: pts })));
    }
    if (this.drawing && this.liveCanvas) {
      // show where the eraser is
      const ctx = this.liveCtx();
      ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
      ctx.save();
      ctx.strokeStyle = "#888";
      ctx.lineWidth = 1.5 / this.scale;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (dirty) {
      this.inkDirty = unionRect(this.inkDirty, dirty);
      this.queueInkRedraw();
    }
  }
  // The eraser takes a whole text box (or link) when it touches the box.
  private textEraseOk(tb: TextBox) {
    return !this.eraseColor || (tb.color || "").toLowerCase() === this.eraseColor;
  }
  private takeTexts(p: Page, pred: (tb: TextBox, r: [number, number, number, number]) => boolean) {
    const texts = p.texts;
    if (!texts?.length) return;
    let hit = false;
    for (let i = texts.length - 1; i >= 0; i--) {
      const tb = texts[i];
      if (!this.textEraseOk(tb) || !pred(tb, this.textRect(tb))) continue;
      this.eraseTexts.push({ index: i, tb });
      texts.splice(i, 1);
      hit = true;
    }
    if (hit) {
      if (this.selTexts?.length) this.selTexts = this.selTexts.filter((t) => texts.includes(t));
      this.refreshTexts(p);
    }
  }
  private eraseTextsAt(spots: number[][]) {
    const p = this.pageRef;
    if (!p?.texts?.length) return;
    this.takeTexts(p, (_tb, r) => spots.some(([x, y]) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]));
  }
  // Fold the text boxes this swipe took into its undo step (or make one).
  private pushTextEraseUndo(p: Page, stackBefore: number) {
    if (!this.eraseTexts.length) return;
    const list = this.eraseTexts.slice();
    this.eraseTexts = [];
    const T = () => p.texts || (p.texts = []);
    const prev = this.undoStack.length > stackBefore ? this.undoStack.pop() : null;
    this.pushUndo({
      page: p,
      undo: () => {
        list.slice().reverse().forEach((r) => T().splice(r.index, 0, r.tb));
        this.refreshTexts(p);
        prev?.undo();
      },
      do: () => {
        prev?.do();
        list.forEach((r) => {
          const i = T().indexOf(r.tb);
          if (i >= 0) T().splice(i, 1);
        });
        this.refreshTexts(p);
      },
    });
    this.markDirty();
  }
  // One undo step for a partial-erase swipe: the strokes before and after.
  private pushCutUndo(p: Page) {
    const before = this.eraseBefore;
    this.eraseBefore = null;
    if (!before) return;
    const after = p.strokes.slice();
    const set = (list: Stroke[]) => p.strokes.splice(0, p.strokes.length, ...list);
    // the pieces cut and the strokes they came from
    const a = new Set(after);
    const changed = before.filter((x) => !a.has(x));
    const b = new Set(before);
    for (const x of after) if (!b.has(x)) changed.push(x);
    this.pushUndo({ page: p, undo: () => set(before), do: () => set(after), area: strokesBounds(changed) });
    this.markDirty();
  }

  // ---- eraser modes, colour filter, clear page --------------------------------
  private eraserMode() {
    return this.plugin.settings.eraserMode || "stroke";
  }
  // Modes that erase as the pen moves (rather than by an enclosed area).
  private eraserRubs() {
    const m = this.eraserMode();
    return m === "stroke" || m === "partial";
  }
  // Can the eraser take this stroke? Same colour filter, and with layers
  // only strokes on the layer you're working on.
  private colorOk(s: Stroke) {
    return this.canEdit(s) && (!this.eraseColor || s.color.toLowerCase() === this.eraseColor);
  }
  private queueInkRedraw() {
    if (this.inkRedrawQueued) return;
    this.inkRedrawQueued = true;
    window.requestAnimationFrame(() => {
      this.inkRedrawQueued = false;
      const r = this.inkDirty;
      this.inkDirty = null;
      if (this.pageRef) {
        if (r) this.redrawInkRect(this.pageRef, r, undefined, this.eraseCutCid || this.eraseRemoved.some((x) => x.stroke.cid));
        else this.redrawInk(this.pageRef);
      }
    });
  }
  // Remove the strokes matching `pred`; returns them with their indices
  // (in removal order, which undo replays backwards).
  private removeStrokes(p: Page, pred: (s: Stroke) => boolean) {
    const removed: { index: number; stroke: Stroke }[] = [];
    for (let i = p.strokes.length - 1; i >= 0; i--)
      if (pred(p.strokes[i])) {
        removed.push({ index: i, stroke: p.strokes[i] });
        p.strokes.splice(i, 1);
      }
    return removed;
  }
  private pushEraseUndo(p: Page, removed: { index: number; stroke: Stroke }[]) {
    if (!removed.length) return;
    const list = removed.slice();
    this.pushUndo({
      page: p,
      undo: () => list.slice().reverse().forEach((r) => p.strokes.splice(r.index, 0, r.stroke)),
      do: () =>
        list.forEach((r) => {
          const i = p.strokes.indexOf(r.stroke);
          if (i >= 0) p.strokes.splice(i, 1);
        }),
      area: strokesBounds(list.map((r) => r.stroke)),
    });
    this.markDirty();
  }
  // Pen-up (or a side-button change) ends an eraser gesture.
  private finishErase(p: Page) {
    const stackBefore = this.undoStack.length;
    if (this.eraseArea) {
      const area = this.eraseArea;
      this.eraseArea = null;
      this.clearLive(false);
      let poly: number[][] | null = null;
      if (this.eraserMode() === "box" && area.length >= 2) {
        const [a, b] = area;
        poly = [a, [b[0], a[1]], b, [a[0], b[1]]];
      } else if (area.length >= 3) poly = area;
      if (poly) {
        // a stroke goes if at least half of it is inside the area
        const removed = this.removeStrokes(p, (s) => {
          if (s === this.eraseProtect || !this.colorOk(s) || !s.points.length) return false;
          let inside = 0;
          for (const pt of s.points) if (this.pointInPoly(poly, pt[0], pt[1])) inside++;
          return inside / s.points.length >= 0.5;
        });
        this.eraseRemoved.push(...removed);
        // a text box goes if its middle is inside
        this.takeTexts(p, (_tb, b) => this.pointInPoly(poly, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2));
        let r: Rect | null = null;
        for (const x of removed) r = unionRect(r, strokeBounds(x.stroke));
        this.redrawInkRect(p, r, undefined, removed.some((x) => x.stroke.cid));
      }
    }
    if (this.eraseBefore) {
      this.clearLive(false);
      if (this.inkDirty) {
        this.redrawInkRect(p, this.inkDirty, undefined, this.eraseCutCid);
        this.inkDirty = null;
      }
      this.pushCutUndo(p);
    } else if (this.eraserMode() === "partial") this.clearLive(false);
    this.eraseLast = null;
    this.eraseCutCid = false;
    if (this.eraseRemoved.length) {
      // a stroke-mode swipe's last frame may still be queued: paint it now
      if (this.inkDirty) {
        this.redrawInkRect(p, this.inkDirty, undefined, this.eraseRemoved.some((x) => x.stroke.cid));
        this.inkDirty = null;
      }
      this.pushEraseUndo(p, this.eraseRemoved);
    }
    this.eraseRemoved = [];
    this.pushTextEraseUndo(p, stackBefore);
  }
  private drawEraseArea() {
    const a = this.eraseArea;
    if (!this.liveCanvas || !a) return;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    ctx.save();
    ctx.strokeStyle = "#c62828";
    ctx.fillStyle = "rgba(198, 40, 40, 0.08)";
    ctx.setLineDash([10 / this.scale, 6 / this.scale]);
    ctx.lineWidth = 2.5 / this.scale;
    ctx.beginPath();
    if (this.eraserMode() === "box") {
      const b = a[1] || a[0];
      ctx.rect(Math.min(a[0][0], b[0]), Math.min(a[0][1], b[1]), Math.abs(b[0] - a[0][0]), Math.abs(b[1] - a[0][1]));
    } else {
      ctx.moveTo(a[0][0], a[0][1]);
      for (let i = 1; i < a.length; i++) ctx.lineTo(a[i][0], a[i][1]);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // Colours used on this page, most-used first.
  private pageColors(p: Page): string[] {
    const n = new Map<string, number>();
    for (const s of p.strokes) {
      const c = s.color.toLowerCase();
      n.set(c, (n.get(c) || 0) + 1);
    }
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  }
  private colorTitle(hex: string) {
    const name = colorName(hex);
    return name === "Custom" ? hex.toUpperCase() : name;
  }
  private eraserMenu(e: MouseEvent) {
    const st = this.plugin.settings;
    const p = this.pageRef;
    const m = new Menu();
    const mode = (k: "stroke" | "partial" | "lasso" | "box", title: string, icon: string) =>
      m.addItem((i) =>
        i.setTitle(title).setIcon(icon).setChecked(this.eraserMode() === k).onClick(() => {
          st.eraserMode = k;
          void this.plugin.saveSettings();
          this.setTool("eraser");
        })
      );
    mode("stroke", "Stroke eraser — touch a stroke to erase it", "eraser");
    mode("partial", "Partial eraser — rub out just the part you touch", "scissors");
    if (this.eraserMode() === "partial")
      for (const [n, label] of [[7, "small"], [14, "medium"], [28, "large"]] as [number, string][])
        m.addItem((i) =>
          i
            .setTitle(`Eraser size: ${label}`)
            .setChecked((st.eraserSize || 14) === n)
            .onClick(() => {
              st.eraserSize = n;
              void this.plugin.saveSettings();
              this.setTool("eraser");
            })
        );
    mode("lasso", "Area eraser — draw a loop around what to erase", "circle-dashed");
    mode("box", "Box eraser — drag a rectangle", "square-dashed");
    m.addSeparator();
    // scribble to erase works with the pen, but is switched here with the
    // other ways of erasing (and in Settings)
    m.addItem((i) =>
      i
        .setTitle("Scribble to erase with the pen (scratch out side to side)")
        .setIcon("pen-off")
        .setChecked(st.scribbleErase === true)
        .onClick(() => {
          st.scribbleErase = st.scribbleErase !== true;
          void this.plugin.saveSettings();
          new Notice(st.scribbleErase ? "Scribble to erase is on: scratch out ink side to side with the pen." : "Scribble to erase is off.");
        })
    );
    m.addSeparator();
    m.addItem((i) =>
      i.setTitle("Erase every colour").setIcon("palette").setChecked(!this.eraseColor).onClick(() => {
        this.eraseColor = null;
        this.updateToolButtons();
      })
    );
    const colors = p ? this.pageColors(p) : [];
    if (this.eraseColor && !colors.includes(this.eraseColor)) colors.unshift(this.eraseColor);
    for (const c of colors.slice(0, 8))
      m.addItem((i) =>
        i
          .setTitle(`Only erase ${this.colorTitle(c).toLowerCase()} ink`)
          .setIcon("droplet")
          .setChecked(this.eraseColor === c)
          .onClick(() => {
            this.eraseColor = c;
            this.setTool("eraser");
          })
      );
    m.addSeparator();
    const what = this.eraseColor ? `all ${this.colorTitle(this.eraseColor).toLowerCase()} ink` : "all ink";
    m.addItem((i) =>
      i
        .setTitle(`Clear ${what} on this page…`)
        .setIcon("trash-2")
        .onClick(() => this.clearPageFlow())
    );
    m.showAtMouseEvent(e);
  }
  private clearPageFlow() {
    const p = this.pageRef;
    if (!p) return;
    const color = this.eraseColor;
    const count = p.strokes.filter((s) => this.colorOk(s)).length;
    if (!count) {
      new Notice(color ? `No ${this.colorTitle(color).toLowerCase()} ink on this page.` : "This page has no ink.");
      return;
    }
    const what = color ? `${this.colorTitle(color).toLowerCase()} ink` : "ink";
    new ConfirmModal(
      this.app,
      `Clear ${what} on page ${this.current + 1}?`,
      `This removes ${count} stroke${count === 1 ? "" : "s"}. Text boxes and images stay. Undo brings the ink back.`,
      "Clear",
      () => {
        const removed = this.removeStrokes(p, (s) => this.colorOk(s));
        this.clearSelection();
        this.redrawInk(p);
        this.pushEraseUndo(p, removed);
        new Notice(`Cleared ${removed.length} stroke${removed.length === 1 ? "" : "s"}. Undo restores them.`);
      }
    ).open();
  }

  private penDown(e: PointerEvent) {
    if (this.tool === "text") return;
    this.tapEnds = false;
    // something was just added while writing: the pen anywhere else writes on
    if (this.tool === "hand" && this.toolBack && e.pointerType !== "touch" && !this.onSelection(...this.toPage(e))) {
      const back = this.toolBack;
      if (back === "pen" || back === "highlighter") {
        this.setTool(back);
        this.tapEnds = true;
      }
    }
    const live = this.liveCanvas;
    const p = this.pageRef;
    e.preventDefault();
    // (the lasso still works: it picks text boxes, which are on no layer,
    // and skips strokes on other layers by itself)
    if (!this.areaPickOn && this.tool !== "select" && this.tool !== "hand" && p.layers && p.layers.length > 1) {
      const l = this.activeLayer(p);
      if (l.locked || l.hidden) {
        new Notice(`"${l.name}" is ${l.locked ? "locked" : "hidden"}. Pick another layer, or ${l.locked ? "unlock" : "show"} it, in Layers.`);
        return;
      }
    }
    this.activePointerId = e.pointerId;
    if (e.pointerType === "pen") this.plugin.penHelper?.penDown(e.clientX, e.clientY, e.timeStamp);
    try {
      live.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    // The page can't move while the pen is down, so measure once per stroke.
    this.strokeRect = live.getBoundingClientRect();
    this.lastSampleTs = e.timeStamp;
    this.resetSeen();
    this.markSeen(e);
    this.lastInputAt = performance.now();
    this.beginGesture(e);
  }
  private beginGesture(e: PointerEvent) {
    let [x, y] = this.toPage(e);
    if (this.areaPickOn) {
      this.areaPick = { a: [x, y], b: [x, y] };
      this.drawAreaPick();
      return;
    }

    if (this.tool === "eraser") {
      this.drawing = true;
      this.eraseRemoved = [];
      this.eraseTexts = [];
      this.eraseLast = null;
      if (this.eraserRubs()) this.eraseAt(x, y);
      else {
        this.eraseArea = [[x, y]];
        this.drawEraseArea();
      }
    } else if (this.tool === "shape") {
      this.drawing = true;
      [x, y] = this.snapPt(x, y);
      this.shapeStart = [x, y];
      this.drawShapeLive(x, y);
    } else if (this.tool === "select") {
      this.handleSelectDown(x, y);
    } else if (this.tool === "hand") {
      this.handDown(x, y, e);
    } else {
      this.drawing = true;
      this.cur = [];
      this.snapShape = null;
      // started on / next to the ruler: the stroke runs along its edge
      this.rulerEdge = this.ruler ? rulerEdgeFor(this.ruler, x, y, 34 / (this.scale || 1)) : null;
      this.pushPoint(e);
      this.startFreeLive();
      if (!this.rulerEdge) this.plugin.penHelper?.feedBegin(e);
      this.holdAt = [x, y];
      this.armHold();
    }
  }
  // Restart the "pen is resting" clock; called whenever the pen moves on.
  private armHold() {
    if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.plugin.settings.shapeHold === false || (this.tool !== "pen" && this.tool !== "highlighter")) return;
    if (this.rulerEdge) return; // already straight, along the ruler
    this.holdTimer = window.setTimeout(() => {
      this.holdTimer = null;
      this.trySnapShape();
    }, 600);
  }
  private disarmHold() {
    if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holdAt = null;
  }
  // The pen has rested: if the stroke looks like a shape, show the clean one.
  // Pen-up then commits that instead of the hand-drawn ink.
  trySnapShape(): boolean {
    if (!this.drawing || this.snapShape || this.cur.length < 4) return false;
    if (this.tool !== "pen" && this.tool !== "highlighter") return false;
    const r = recognizeShape(this.cur);
    if (!r) return false;
    this.snapShape = r;
    this.plugin.penHelper?.feedEnd(true); // the clean shape, not the hand-drawn line
    this.fastClearNow();
    this.fastOn = false;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    drawStroke(ctx, {
      tool: this.tool === "highlighter" ? "highlighter" : "pen",
      kind: "poly",
      color: this.color,
      size: this.size,
      points: r.points,
    });
    return true;
  }

  private penMove(e: PointerEvent) {
    if (e.pointerId !== this.activePointerId) return;
    e.preventDefault();
    const [x, y] = this.toPage(e);
    if (this.areaPick) {
      this.areaPick.b = [x, y];
      this.drawAreaPick();
      return;
    }

    if (this.tool === "eraser") {
      if (!this.drawing) return;
      if (this.eraseArea) {
        if (this.eraserMode() === "box") this.eraseArea = [this.eraseArea[0], [x, y]];
        else this.eraseArea.push([x, y]);
        this.drawEraseArea();
      } else this.eraseAt(x, y);
    } else if (this.tool === "shape") {
      if (this.drawing) {
        let [ex, ey] = this.snapPt(x, y);
        if ((this.shape === "line" || this.shape === "arrow") && this.shapeStart) {
          [ex, ey] = snapAngle(this.shapeStart[0], this.shapeStart[1], ex, ey);
        }
        this.drawShapeLive(ex, ey);
        this.shapeEnd = [ex, ey];
      }
    } else if (this.tool === "select") {
      this.handleSelectMove(x, y);
    } else if (this.tool === "hand") {
      this.handMove(x, y, e);
    } else {
      if (!this.drawing || this.snapShape) return; // a snapped shape stays put
      this.ingestSamples(e);
      const q = this.cur[this.cur.length - 1];
      if (q && this.holdAt && Math.hypot(q[0] - this.holdAt[0], q[1] - this.holdAt[1]) > 6) {
        this.holdAt = [q[0], q[1]];
        this.armHold();
      }
    }
  }

  private penUp(e: PointerEvent) {
    if (e.pointerId !== this.activePointerId) return;
    this.predClear(); // the guess must never outlive the stroke
    try {
      this.liveCanvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    this.endGesture(e);
    this.activePointerId = null;
    this.strokeRect = null;
    this.eraseProtect = null;
  }
  private endGesture(e: PointerEvent) {
    const p = this.pageRef;
    const [x, y] = this.toPage(e);
    if (this.areaPick) {
      this.finishAreaPick();
      return;
    }

    if (this.tool === "eraser") {
      if (this.drawing) this.finishErase(p);
      this.drawing = false;
    } else if (this.tool === "shape") {
      if (this.drawing && this.shapeStart) {
        const end = this.shapeEnd || [x, y];
        if (Math.hypot(end[0] - this.shapeStart[0], end[1] - this.shapeStart[1]) > 4) {
          this.commitStroke(p, {
            tool: "pen",
            kind: "poly",
            color: this.color,
            size: this.size,
            points: buildShape(this.shape, this.shapeStart[0], this.shapeStart[1], end[0], end[1]),
          });
        }
        this.clearLive();
      }
      this.drawing = false;
      this.shapeStart = null;
      this.shapeEnd = null;
    } else if (this.tool === "select") {
      this.handleSelectUp(x, y);
    } else if (this.tool === "hand") {
      this.handUp(x, y);
    } else {
      this.finishFreeStroke(p);
    }
  }

  private resetDrawState() {
    this.plugin.penHelper?.feedEnd(true);
    this.drawing = false;
    this.activePointerId = null;
    this.strokeRect = null;
    this.cur = [];
    this.liveIdx = 0;
    this.shapeStart = null;
    this.disarmHold();
    this.snapShape = null;
    this.moving = false;
    this.lasso = null;
    this.transform = null;
    this.handPress = null;
    this.touch.clear();
    this.touchDrawId = null;
    this.panPrev = null;
    this.gesturePrev = null;
  }
  private finishFreeStroke(p: Page) {
    this.drawing = false;
    this.disarmHold();
    const shape = this.snapShape;
    this.snapShape = null;
    const tap = this.tapEnds && this.cur.every((q) => Math.hypot(q[0] - this.cur[0][0], q[1] - this.cur[0][1]) < 8 / (this.scale || 1));
    this.tapEnds = false;
    this.plugin.penHelper?.feedEnd(!this.cur.length || tap);
    if (!this.cur.length || tap) {
      this.cur = [];
      if (tap) this.clearLive();
      return;
    }
    // Scribble to erase: a tight back-and-forth over existing ink deletes it
    // instead of writing. Not for a snapped shape, a stroke along the ruler,
    // or when the setting is off.
    if (
      !shape &&
      !this.rulerEdge &&
      this.plugin.settings.scribbleErase === true &&
      (this.tool === "pen" || this.tool === "highlighter") &&
      this.looksLikeScribble(this.cur) &&
      this.scribbleOnInk(p, this.cur)
    ) {
      const pts = this.cur;
      this.cur = [];
      const fastE = this.fastOn;
      this.fastOn = false;
      this.clearLive(false);
      if (this.scribbleEraseAlong(p, pts)) {
        if (fastE) this.fastClearSoon();
        this.showStats();
        return;
      }
      // hit-test said yes but nothing was erased (rare): write it as ink
      this.cur = pts;
    }
    const stroke: Stroke = {
      tool: this.tool === "highlighter" ? "highlighter" : "pen",
      color: this.color,
      size: this.size,
      points: this.cur,
    };
    if (stroke.tool === "pen") {
      stroke.ps = this.ps;
      if (this.penType !== "ballpoint") stroke.pen = this.penType;
    }
    this.cur = [];
    const fast = this.fastOn;
    this.fastOn = false;
    this.clearLive(false);
    this.commitStroke(p, stroke);
    // a snapped shape replaces the hand-drawn stroke as a second step, so
    // the first undo brings the hand-drawn one back
    if (shape) this.swapInShape(p, stroke, shape.points);
    if (fast) this.fastClearSoon();
    this.showStats();
  }
  private swapInShape(p: Page, rough: Stroke, points: number[][]) {
    const clean: Stroke = { tool: rough.tool, kind: "poly", color: rough.color, size: rough.size, points };
    if (rough.layer) clean.layer = rough.layer;
    const swap = (a: Stroke, b: Stroke) => {
      const i = p.strokes.indexOf(a);
      if (i >= 0) p.strokes[i] = b;
    };
    swap(rough, clean);
    if (this.pageRef === p && this.ink) this.redrawInkRect(p, unionRect(strokeBounds(rough), strokeBounds(clean)));
    this.pushUndo({
      page: p,
      undo: () => swap(clean, rough),
      do: () => swap(rough, clean),
      area: unionRect(strokeBounds(rough), strokeBounds(clean)),
    });
    this.markDirty(false);
  }
  private showStats() {
    if (!this.plugin.settings.showInputStats) {
      this.statsEl?.remove();
      this.statsEl = undefined;
      return;
    }
    const s = this.stats;
    if (!s.n) return;
    if (!this.statsEl || !this.statsEl.isConnected) {
      const f = this.contentEl.querySelector(".ip-footer");
      if (!f) return;
      this.statsEl = (f as HTMLElement).createDiv({ cls: "ip-stats" });
    }
    const secs = Math.max(0.001, ((s.t1 || performance.now()) - s.t0) / 1000);
    const attrs = this.fastCtx?.getContextAttributes?.();
    const mode = this.plugin.settings.fastInk === false ? "page layer" : attrs?.desynchronized ? "low-latency ✓" : "fast layer (no desync)";
    const ev = s.raw + s.move;
    this.statsEl.setText(
      `wait ${(s.waitSum / s.n).toFixed(1)}/${s.waitMax.toFixed(0)}ms · ` +
        (this.lastLead >= 8 ? `lead ${Math.round(this.lastLead)}ms · ` : "") +
        `draw ${(s.drawSum / s.n).toFixed(2)}ms · ` +
        `${Math.round(s.samples / secs)} samples/s (${(s.listSum / Math.max(1, ev)).toFixed(1)}/event` +
        `${s.sameTs ? `, ${s.sameTs} same-time` : ""}) · ` +
        `events raw ${s.raw}/move ${s.move} · ` +
        (s.frames ? `${Math.round(s.frames / secs)} fps, max gap ${Math.round(s.gapMax)}ms · ` : "") +
        `${mode}`
    );
  }
  // when the last finished stroke was painted (wall-clock ms), for the app
  private inkAt = 0;
  // changes to the ink other than a new stroke (see HelperState.inkRev)
  private inkRev = 0;
  private inkUnchanged = false; // a new stroke, or words read: the app's copy is still right
  private noteInkPainted() {
    // two frames: the canvas has been handed to the screen by then
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        this.inkAt = Date.now();
        this.plugin.penHelper?.poke();
      })
    );
  }

  private commitStroke(p: Page, stroke: Stroke) {
    if (p.layers && p.layers.length > 1) {
      const l = this.activeLayer(p);
      if (l.id !== BASE_LAYER) stroke.layer = l.id;
    }
    const at = insertStroke(p, stroke);
    if (this.ink) {
      // on top of everything: just draw it; under a higher layer: repaint there
      this.finishInkJob();
      if (at === p.strokes.length - 1) {
        drawStroke(this.ink.getContext("2d"), stroke);
        this.sharpStroke(stroke);
      } else this.redrawInkRect(p, strokeBounds(stroke));
    }
    this.pushUndo({
      page: p,
      undo: () => {
        const i = p.strokes.indexOf(stroke);
        if (i >= 0) p.strokes.splice(i, 1);
      },
      do: () => insertStroke(p, stroke),
      area: strokeBounds(stroke),
    });
    this.inkUnchanged = true;
    try {
      this.markDirty(false);
    } finally {
      this.inkUnchanged = false;
    }
    if (this.plugin.penHelper) this.noteInkPainted();
  }

  // ---- selection: lasso, move, resize, rotate -------------------------------
  private hasSel() {
    return this.selection.length > 0 || this.selTexts.length > 0 || this.selObjs.length > 0;
  }
  private selBBox(): [number, number, number, number] | null {
    if (!this.hasSel()) return null;
    let a = Infinity,
      b = Infinity,
      c = -Infinity,
      d = -Infinity;
    for (const s of this.selection)
      for (const pt of s.points) {
        a = Math.min(a, pt[0]);
        b = Math.min(b, pt[1]);
        c = Math.max(c, pt[0]);
        d = Math.max(d, pt[1]);
      }
    for (const o of [...this.selTexts, ...this.selObjs]) {
      const r = "text" in o ? this.textRect(o) : this.objRect(o);
      a = Math.min(a, r[0]);
      b = Math.min(b, r[1]);
      c = Math.max(c, r[2]);
      d = Math.max(d, r[3]);
    }
    return [a, b, c, d];
  }
  // A text box's rectangle on the page. Its height depends on the text, so
  // it is measured from the box on screen (the text layer is in page units);
  // a box that isn't on screen gets an estimate from its lines.
  private textRect(tb: TextBox): [number, number, number, number] {
    const el = this.textEls.get(tb);
    const on = !!el && el.isConnected && el.offsetHeight > 0;
    const lines = Math.max(1, (tb.text || "").split("\n").length);
    const w = on ? el.offsetWidth : tb.link ? tb.size * 0.6 * ((tb.text || tb.link).length + 3) : tb.w;
    const h = on ? el.offsetHeight : tb.size * 1.32 * lines;
    return [tb.x, tb.y, tb.x + w, tb.y + h];
  }
  // The same for a picture or a table.
  private objEl(o: PageObj): HTMLElement | null {
    const p = this.pageRef;
    const layer = (p && this.slotOf(p)?.imageLayer) || this.imageLayer;
    return layer?.querySelector<HTMLElement>(`${isTable(o) ? ".ip-tableobj" : ".ip-imgobj"}[data-id="${o.id}"]`) ?? null;
  }
  private objRect(o: PageObj): Rect {
    if (!isTable(o)) return [o.x, o.y, o.x + o.w, o.y + o.h];
    const el = this.objEl(o);
    const w = o.cols.reduce((a, b) => a + b, 0);
    return [o.x, o.y, o.x + w, o.y + (el?.offsetHeight || o.cells.length * (o.size * 1.3 + 2 * padOf(o)))];
  }
  private placeObjEl(o: PageObj) {
    const el = this.objEl(o);
    if (!el) return;
    el.style.left = o.x + "px";
    el.style.top = o.y + "px";
    if (!isTable(o)) {
      el.style.width = o.w + "px";
      el.style.height = o.h + "px";
      return;
    }
    el.style.fontSize = o.size + "px";
    el.style.setProperty("--ip-tbl-pad", padOf(o) + "px");
    el.querySelectorAll<HTMLElement>("col").forEach((c, i) => (c.style.width = o.cols[i] + "px"));
    const tbl = el.querySelector<HTMLElement>(".ip-tbl");
    if (tbl) tbl.style.width = o.cols.reduce((a, b) => a + b, 0) + "px";
  }
  // Move the box on screen to match tb (during a drag, without re-rendering).
  private placeTextEl(tb: TextBox) {
    const el = this.textEls.get(tb);
    if (!el || !el.isConnected) return;
    el.style.left = tb.x + "px";
    el.style.top = tb.y + "px";
    if (!tb.link) el.style.width = tb.w + "px";
    const body = el.querySelector<HTMLElement>(".ip-text-body, .ip-linkchip");
    if (body) body.style.fontSize = tb.size + "px";
  }
  // Re-render the text boxes (and their tag markers) if p is on screen.
  private refreshTexts(p: Page) {
    this.renderTextLayer(p);
    if (this.pageRef !== p) return;
    this.renderClipLayer(p);
  }
  private handles() {
    const bb = this.selBBox();
    if (!bb) return null;
    const pad = SEL_PAD / this.scale;
    // typed text, pictures and tables only: nothing to turn or squash
    const ink = this.selection.length > 0;
    const x0 = bb[0] - pad,
      y0 = bb[1] - pad,
      x1 = bb[2] + pad,
      y1 = bb[3] + pad;
    return {
      bb: [x0, y0, x1, y1] as number[],
      tl: [x0, y0],
      tr: [x1, y0],
      br: [x1, y1],
      bl: [x0, y1],
      ink,
      rot: [(x0 + x1) / 2, ink ? y0 - ROT_OFF / this.scale : y0],
      // side midpoints stretch one way; left out when the box is too small
      // on screen to tell them from the corners
      t: [(x0 + x1) / 2, y0],
      r: [x1, (y0 + y1) / 2],
      b: [(x0 + x1) / 2, y1],
      l: [x0, (y0 + y1) / 2],
      sidesX: ink && (x1 - x0) * this.scale >= HANDLE * 7,
      // (left and right set the width of text)
      sidesY: (ink || this.selTexts.some((t) => !t.link)) && !this.selObjs.length && (y1 - y0) * this.scale >= HANDLE * 7,
      inner: bb,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
    };
  }
  private pointInSelBBox(x: number, y: number) {
    const h = this.handles();
    if (!h) return false;
    return x >= h.bb[0] && x <= h.bb[2] && y >= h.bb[1] && y <= h.bb[3];
  }
  private hitHandle(x: number, y: number): HandleId | null {
    const h = this.handles();
    if (!h) return null;
    const r = (HANDLE * 1.8) / this.scale;
    const cand: [HandleId, number[]][] = [
      ["tl", h.tl],
      ["tr", h.tr],
      ["br", h.br],
      ["bl", h.bl],
    ];
    if (h.ink) cand.push(["rot", h.rot]);
    if (h.sidesX) cand.push(["t", h.t], ["b", h.b]);
    if (h.sidesY) cand.push(["l", h.l], ["r", h.r]);
    // the nearest one wins, so close-together handles stay reachable
    let best: HandleId | null = null;
    let bd = r;
    for (const [id, p] of cand) {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d <= bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  private handleSelectDown(x: number, y: number) {
    if (this.hasSel()) {
      const hh = this.hitHandle(x, y);
      if (hh) {
        this.startTransform(hh, x, y);
        return;
      }
      if (this.pointInSelBBox(x, y)) {
        this.moving = true;
        this.moveLast = [x, y];
        this.moveTotal = [0, 0];
        return;
      }
    }
    this.clearSelection();
    this.lasso = [[x, y]];
    this.drawLasso();
    // on a PDF page, holding the pen still picks the word under it
    if (this.pageRef?.kind === "pdf") this.armWordHold(x, y, 0, 0, false);
  }
  private handleSelectMove(x: number, y: number) {
    if (this.wordDrag) {
      this.extendWordSel(x, y);
      return;
    }
    if (this.wordHold && !this.wordHold.touch && Math.hypot(x - this.wordHold.x, y - this.wordHold.y) > 10) this.disarmWordHold();
    if (this.transform || this.moving) this.liftSelection();
    if (this.transform) {
      this.applyTransformMove(x, y);
    } else if (this.moving) {
      const dx = x - this.moveLast[0];
      const dy = y - this.moveLast[1];
      for (const s of this.selection) {
        for (const pt of s.points) {
          pt[0] += dx;
          pt[1] += dy;
        }
        forgetBounds(s);
      }
      for (const tb of this.selTexts) {
        tb.x += dx;
        tb.y += dy;
        this.placeTextEl(tb);
      }
      for (const o of this.selObjs) {
        o.x += dx;
        o.y += dy;
        this.placeObjEl(o);
      }
      this.moveLast = [x, y];
      this.moveTotal = [this.moveTotal[0] + dx, this.moveTotal[1] + dy];
      this.drawSelChrome();
    } else if (this.lasso) {
      this.lasso.push([x, y]);
      this.drawLasso();
    }
  }
  private handleSelectUp(x: number, y: number) {
    const p = this.pageRef;
    this.disarmWordHold();
    if (this.wordDrag) {
      this.wordDrag = false;
      this.showWordBar();
      return;
    }
    if (this.transform) {
      this.commitTransform(p);
      this.transform = null;
      this.dropSelection();
      this.drawSelChrome();
    } else if (this.moving) {
      this.moving = false;
      this.dropSelection();
      let [dx, dy] = this.moveTotal;
      const sel = this.selection.slice();
      const texts = this.selTexts.slice();
      const objs = this.selObjs.slice();
      if (Math.hypot(dx, dy) * this.scale < 5) {
        // a tap on the selection, not a move
        if (dx || dy) this.shiftStrokes(p, sel, -dx, -dy, texts, objs);
        else this.drawSelChrome();
        this.tapSelection();
        return;
      }
      const b = this.selBBox();
      const [fx, fy] = b && p ? this.backOnPage(p, b) : [0, 0];
      if (fx || fy) {
        this.shiftStrokes(p, sel, fx, fy, texts, objs);
        dx += fx;
        dy += fy;
      }
      this.drawSelChrome();
      this.pushUndo({
        page: p,
        undo: () => this.shiftStrokes(p, sel, -dx, -dy, texts, objs),
        do: () => this.shiftStrokes(p, sel, dx, dy, texts, objs),
      });
      this.markDirty();
    } else if (this.lasso) {
      const [x0, y0] = this.lasso[0];
      if (this.lasso.every((q) => Math.hypot(q[0] - x0, q[1] - y0) * this.scale < 6)) {
        // a tap: whatever is under it
        this.lasso = null;
        this.clearLive();
        this.handTap(x0, y0);
        return;
      }
      this.finishLasso(p);
      this.drawSelChrome();
    }
  }

  // ---- the Hand tool (v0.55) --------------------------------------------------
  // Drag an empty part of the page: it moves under your hand. Tap a text box,
  // link, picture, table or a word of ink: it is selected, with the same frame
  // and bar as a lasso selection. Text boxes, links, pictures and tables can
  // also be dragged straight away; ink only once selected, so scrolling over
  // your handwriting never moves it. A tap on a selected text edits it.
  private handPress: { x: number; y: number; cx: number; cy: number; px: number; py: number; hit: { texts: TextBox[]; objs: PageObj[] } | null; pan: boolean } | null = null;
  private slotOf(p: Page): Slot | undefined {
    return this.slots.find((s) => s.page === p && s.wrapper.isConnected);
  }
  private onSelection(x: number, y: number) {
    return this.hasSel() && (!!this.hitHandle(x, y) || this.pointInSelBBox(x, y));
  }
  // A verse and its reference, say: boxes that are one thing.
  private groupOf(p: Page, tb: TextBox): TextBox[] {
    return tb.group ? (p.texts || []).filter((t) => t.group === tb.group) : [tb];
  }
  // The text box, table or picture at a point; the topmost.
  private thingAt(x: number, y: number): { texts: TextBox[]; objs: PageObj[]; rect: Rect } | null {
    const p = this.pageRef;
    if (!p) return null;
    const pad = 6 / this.scale;
    const on = (r: Rect) => x >= r[0] - pad && x <= r[2] + pad && y >= r[1] - pad && y <= r[3] + pad;
    for (const tb of (p.texts || []).slice().reverse()) {
      const rect = this.textRect(tb);
      if (on(rect)) return { texts: this.groupOf(p, tb), objs: [], rect };
    }
    for (const o of [...(p.images || []), ...(p.tables || [])].reverse()) {
      const rect = this.objRect(o);
      if (on(rect)) return { texts: [], objs: [o], rect };
    }
    return null;
  }
  // The same, if a drag from there should move it: not when it fills most of
  // what you see (a scanned page), as nothing would be left to scroll by.
  private dragThingAt(x: number, y: number) {
    const t = this.thingAt(x, y);
    if (!t) return null;
    const v = this.viewOnPage();
    const w = Math.min(t.rect[2], v[2]) - Math.max(t.rect[0], v[0]);
    const h = Math.min(t.rect[3], v[3]) - Math.max(t.rect[1], v[1]);
    return w * h > 0.6 * (v[2] - v[0]) * (v[3] - v[1]) ? null : t;
  }
  // Does a finger there take hold of something (else it pans)?
  private handTakes(e: PointerEvent) {
    const [x, y] = this.toPage(e);
    return this.onSelection(x, y) || !!this.dragThingAt(x, y);
  }
  private handCursor(e: PointerEvent) {
    const [x, y] = this.toPage(e);
    this.liveCanvas.toggleClass("ip-over", this.onSelection(x, y) || !!this.dragThingAt(x, y));
  }
  private handDown(x: number, y: number, e: PointerEvent) {
    if (this.onSelection(x, y)) {
      this.handleSelectDown(x, y);
      return;
    }
    this.handPress = { x, y, cx: e.clientX, cy: e.clientY, px: this.pan.x, py: this.pan.y, hit: this.dragThingAt(x, y), pan: false };
    this.scrollFromY = this.pan.y;
  }
  private handMove(x: number, y: number, e: PointerEvent) {
    const h = this.handPress;
    if (!h) return this.handleSelectMove(x, y);
    const dx = e.clientX - h.cx;
    const dy = e.clientY - h.cy;
    if (!h.pan) {
      if (Math.hypot(dx, dy) < 6) return;
      if (h.hit) {
        this.handPress = null;
        this.scrollFromY = null;
        this.pick(h.hit);
        this.moving = true;
        this.moveLast = [h.x, h.y];
        this.moveTotal = [0, 0];
        return this.handleSelectMove(x, y);
      }
      h.pan = true;
      this.liveCanvas.addClass("ip-panning");
    }
    if (!this.plugin.settings.scrollLock) this.pan.x = h.px + dx;
    this.pan.y = h.py + dy;
    this.applyTransform();
  }
  private handUp(x: number, y: number) {
    const h = this.handPress;
    if (!h) return this.handleSelectUp(x, y);
    this.handPress = null;
    this.liveCanvas.removeClass("ip-panning");
    if (h.pan) return this.settleScroll();
    this.scrollFromY = null;
    this.handTap(h.x, h.y);
  }
  // Something dragged off the page: how far to move it back so that enough of
  // it is on the page to take hold of.
  private backOnPage(p: Page, b: number[]): [number, number] {
    const back = (lo: number, hi: number, size: number) => {
      const keep = Math.min(80, hi - lo);
      return hi < keep ? keep - hi : lo > size - keep ? size - keep - lo : 0;
    };
    return [back(b[0], b[2], p.w || PAGE_PX.a4.w), back(b[1], b[3], p.h || PAGE_PX.a4.h)];
  }
  private pick(v: { strokes?: Stroke[]; texts?: TextBox[]; objs?: PageObj[] }) {
    this.clearSelection();
    this.selection = v.strokes || [];
    this.selTexts = v.texts || [];
    this.selObjs = v.objs || [];
    this.drawSelChrome();
  }
  // A tap with the Hand (or Select) tool: select what is there, or let go.
  private handTap(x: number, y: number) {
    const p = this.pageRef;
    if (!p) return;
    if (this.onSelection(x, y)) return this.tapSelection();
    const t = this.thingAt(x, y);
    // ink over a picture or a table is on top of it
    const near = 12 / this.scale;
    let hit: Stroke | null = null;
    if (!t || t.objs.length)
      for (let i = p.strokes.length - 1; i >= 0 && !hit; i--) {
        const s = p.strokes[i];
        if (this.canEdit(s) && strokeHit(s, x, y, near)) hit = s;
      }
    if (hit) this.pick({ strokes: wordAround(p.strokes.filter((s) => this.canEdit(s)), hit) });
    else if (t) this.pick(t);
    else this.letGo();
  }
  // Nothing selected any more; back to the pen if it was only put down to
  // place something.
  private letGo() {
    this.clearSelection();
    if (this.toolBack) this.setTool(this.toolBack);
  }
  // The one text box (with its reference) that is selected, if that is all.
  private soleText(): TextBox | null {
    if (this.selection.length || this.selObjs.length) return null;
    const own = this.selTexts.filter((t) => !t.link);
    const g = own[0]?.group;
    return own.length === 1 && (this.selTexts.length === 1 || (!!g && this.selTexts.every((t) => t.group === g))) ? own[0] : null;
  }
  private soleLink(): TextBox | null {
    return !this.selection.length && !this.selObjs.length && this.selTexts.length === 1 && this.selTexts[0].link ? this.selTexts[0] : null;
  }
  private soleImage(): ImageObj | null {
    const o = this.selObjs[0];
    return this.selObjs.length === 1 && !this.selection.length && !this.selTexts.length && !isTable(o) ? o : null;
  }
  // A tap on what is selected: a text (or table) opens for typing.
  private tapSelection() {
    if (this.soleText()) this.editSelection();
    else if (this.selObjs.length === 1 && isTable(this.selObjs[0]) && !this.selection.length && !this.selTexts.length) this.editSelection();
  }
  private editSelection() {
    const p = this.pageRef;
    const tb = this.soleText();
    const o = this.selObjs[0];
    if (!p) return;
    const back = this.toolBack ?? (this.tool === "text" ? null : this.tool);
    if (tb) {
      this.setTool("text", back);
      this.editText(tb);
    } else if (o && isTable(o)) {
      this.setTool("text", back);
      const c = this.objEl(o)?.querySelector<HTMLElement>(".ip-tbl-cell");
      if (c) {
        c.focus();
        placeCaret(c);
      }
    }
  }
  // Put the caret in a text box: at a point on the screen, else at its end.
  private editText(tb: TextBox, cx?: number, cy?: number) {
    const body = this.textEls.get(tb)?.querySelector<HTMLElement>(".ip-text-body");
    if (!body) return;
    body.focus();
    if (cx === undefined || cy === undefined || !caretAt(body, cx, cy)) placeCaret(body);
  }
  // The bar shows what can be done with what is selected.
  private fitSelBar() {
    const bar = this.selBarEl;
    if (!bar) return;
    const link = this.soleLink();
    const table = this.selObjs.length === 1 && isTable(this.selObjs[0]) && !this.selection.length && !this.selTexts.length;
    const words = this.selection.length > 0 || this.selTexts.length > 0;
    const show: Record<string, boolean> = {
      edit: !!this.soleText() || table,
      open: !!link || (!!this.soleText() && this.selTexts.some((t) => t.link)),
      crop: !!this.soleImage(),
      tag: words && !link,
      link: words && !link,
      text: this.selection.length > 0,
    };
    bar.querySelectorAll<HTMLElement>("[data-for]").forEach((b) => b.toggle(show[b.dataset.for || ""] !== false));
  }

  // ---- adding things where you are ----------------------------------------------
  // The part of the active page that is on screen, in page units.
  private viewOnPage(): Rect {
    const p = this.pageRef;
    const pw = p?.w || PAGE_PX.a4.w;
    const ph = p?.h || PAGE_PX.a4.h;
    const s = this.stageEl.getBoundingClientRect();
    const [x0, y0] = this.pageFromClient(s.left, s.top);
    const { w, h } = this.stageSize();
    const [x1, y1] = this.pageFromClient(s.left + w, s.top + h);
    const in_ = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
    return [in_(x0, pw), in_(y0, ph), in_(x1, pw), in_(y1, ph)];
  }
  // The page something new goes on: the active one, unless (scrolled on, or
  // zoomed in on the other page of a spread) you are looking at another.
  private pageInView(): Page | null {
    if (this.slots.length > 1) {
      const s = this.stageEl.getBoundingClientRect();
      const seen = (sl: Slot) => {
        const r = sl.wrapper.getBoundingClientRect();
        return Math.max(0, Math.min(r.right, s.right) - Math.max(r.left, s.left)) * Math.max(0, Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top));
      };
      const best = this.slots.slice().sort((a, b) => seen(b) - seen(a))[0];
      const now = this.slots.find((sl) => sl.page === this.pageRef);
      if (best && best !== now && (!now || seen(now) < seen(best) * 0.6)) {
        this.activateSlot(best);
        this.syncPanel();
      }
    }
    return this.pageRef;
  }
  // Everything on the page but `except`, as rectangles.
  private takenOn(p: Page, except: TextBox[] = []): Rect[] {
    const pad = 10;
    const out: Rect[] = [];
    const add = (r: Rect) => out.push([r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]);
    for (const s of p.strokes) add(strokeBounds(s));
    for (const t of p.texts || []) if (!except.includes(t)) add(this.textRect(t));
    for (const o of [...(p.images || []), ...(p.tables || [])]) add(this.objRect(o));
    return out;
  }
  private spotFor(p: Page, w: number, h: number, except: TextBox[] = []): [number, number] {
    const pw = p.w || PAGE_PX.a4.w;
    return freeSpot(this.viewOnPage(), pw, p.h || PAGE_PX.a4.h, Math.round(pw * 0.05), w, h, this.takenOn(p, except));
  }
  // Scroll so that r (page units, active page) can be seen: its top at least.
  private bringIntoView(r: Rect) {
    const v = this.viewOnPage();
    const { h } = this.stageSize();
    const m = 24 / this.scale;
    const fitsY = r[1] >= v[1] && r[3] + m <= v[3];
    const fitsX = r[0] >= v[0] && r[2] <= v[2];
    if (fitsX && fitsY) return;
    if (!fitsY) this.pan.y -= (r[1] - v[1]) * this.scale - Math.min(h * 0.2, Math.max(24, (h - (r[3] - r[1]) * this.scale) / 2));
    if (!fitsX && !this.plugin.settings.scrollLock) this.pan.x -= (r[0] - v[0]) * this.scale - 24;
    this.applyTransform();
  }
  private addTexts(p: Page, boxes: TextBox[]) {
    if (!p.texts) p.texts = [];
    p.texts.push(...boxes);
    this.pushUndo({
      page: p,
      undo: () => {
        p.texts = (p.texts || []).filter((t) => !boxes.includes(t));
        this.renderTextLayer(p);
      },
      do: () => {
        (p.texts || (p.texts = [])).push(...boxes);
        this.renderTextLayer(p);
      },
    });
    this.renderTextLayer(p);
    this.markDirty();
  }
  // What was just added is selected with the Hand tool, ready to be moved;
  // then it's back to what you were doing.
  private holdNew(v: { texts?: TextBox[]; objs?: PageObj[] }) {
    const was = this.tool === "hand" ? this.toolBack : this.tool === "text" || this.tool === "select" ? null : this.tool;
    this.setTool("hand", was);
    this.pick(v);
    const b = this.selBBox();
    if (b) this.bringIntoView(b);
    this.drawSelChrome();
  }
  // A passage: its reference (links, side by side) over the text, from (x, y).
  private stackVerse(boxes: TextBox[], x: number, y: number): number {
    let cx = x;
    let row = 0;
    const w = Math.max(...boxes.map((b) => b.w));
    for (const b of boxes) {
      if (!b.link) continue;
      const r = this.textRect(b);
      if (cx > x && cx + r[2] - r[0] > x + w) {
        cx = x;
        y += row + 8;
        row = 0;
      }
      b.x = Math.round(cx);
      b.y = Math.round(y);
      cx += r[2] - r[0] + 10;
      row = Math.max(row, r[3] - r[1]);
    }
    if (row) y += row + 8;
    for (const b of boxes) {
      if (b.link) continue;
      const r = this.textRect(b);
      b.x = Math.round(x);
      b.y = Math.round(y);
      y += r[3] - r[1];
    }
    for (const b of boxes) this.placeTextEl(b);
    return y;
  }
  private verseBoxes(got: BibleInsert, w: number, size: number, color: string): TextBox[] {
    const group = got.links.length + (got.text ? 1 : 0) > 1 ? uid() : undefined;
    const at = { x: 0, y: 0, w: Math.round(w), color, ...(group ? { group } : {}) };
    const out: TextBox[] = got.links.map((l) => ({ ...at, id: uid(), size: Math.max(16, Math.round(size * 0.8)), text: l.text, link: l.url }));
    if (got.text) out.push({ ...at, id: uid(), size, text: got.text, serif: true });
    return out;
  }
  // Smaller, then wider, until the passage fits the page (short ones keep the
  // usual size). False if it is still too long.
  private fitVerse(p: Page, boxes: TextBox[], grow = true): boolean {
    const pw = p.w || PAGE_PX.a4.w;
    const ph = p.h || PAGE_PX.a4.h;
    const m = Math.round(pw * 0.05);
    const room = ph - 2 * m;
    const high = () => this.stackVerse(boxes, 0, 0);
    const resize = (size: number) => {
      for (const b of boxes) b.size = b.link ? Math.max(16, Math.round(size * 0.8)) : Math.round(size);
    };
    let size = Math.max(...boxes.map((b) => (b.link ? 0 : b.size)), 0);
    let h = high();
    while (size > 28 && h > room * 0.4) {
      size = Math.max(28, size * 0.92);
      resize(size);
      h = high();
    }
    if (h > room && grow) {
      for (const b of boxes) b.w = pw - 2 * m;
      h = high();
    }
    while (size > 18 && h > room) {
      size = Math.max(18, size * 0.94);
      resize(size);
      h = high();
    }
    return h <= room;
  }

  private shiftStrokes(p: Page, strokes: Stroke[], dx: number, dy: number, texts: TextBox[] = [], objs: PageObj[] = []) {
    for (const s of strokes) {
      for (const pt of s.points) {
        pt[0] += dx;
        pt[1] += dy;
      }
      forgetBounds(s);
    }
    for (const tb of texts) {
      tb.x += dx;
      tb.y += dy;
    }
    for (const o of objs) {
      o.x += dx;
      o.y += dy;
    }
    if (objs.length) this.renderImageLayer(p);
    if (texts.length) this.refreshTexts(p);
    if (strokes.length && this.pageRef === p) this.redrawInk(p);
    this.drawSelChrome();
  }

  private startTransform(hh: HandleId, x: number, y: number) {
    const h = this.handles();
    const mode = hh === "rot" ? "rotate" : hh.length === 1 ? "stretch" : "scale";
    const snapshot = this.selection.map((s) => s.points.map((pt) => [...pt]));
    const texts = this.selTexts.map((tb) => {
      const r = this.textRect(tb);
      return { x: tb.x, y: tb.y, w: tb.w, size: tb.size, bw: r[2] - r[0], bh: r[3] - r[1] };
    });
    // ink grows around its middle; text, pictures and tables from the corner
    // across, as everywhere else
    const ib0 = h.inner;
    const ax = h.ink || mode !== "scale" ? h.cx : hh === "tl" || hh === "bl" ? ib0[2] : ib0[0];
    const ay = h.ink || mode !== "scale" ? h.cy : hh === "tl" || hh === "tr" ? ib0[3] : ib0[1];
    this.transform = {
      mode,
      cx: ax,
      cy: ay,
      snapshot,
      texts,
      objs: this.selObjs.map(lookOf),
      startDist: Math.hypot(x - ax, y - ay) || 1,
      startAng: Math.atan2(y - h.cy, x - h.cx),
    };
    if (mode === "stretch") {
      const t = this.transform;
      const ib = h.inner;
      t.axis = hh === "l" || hh === "r" ? "x" : "y";
      t.anchor = hh === "l" ? ib[2] : hh === "r" ? ib[0] : hh === "t" ? ib[3] : ib[1];
      t.start = t.axis === "x" ? x : y;
    }
  }
  private applyTransformMove(x: number, y: number) {
    const t = this.transform;
    if (t.mode === "scale") {
      let f = Math.hypot(x - t.cx, y - t.cy) / (t.startDist || 1);
      f = Math.max(0.05, Math.min(20, f));
      this.selection.forEach((s, i) => {
        s.points = t.snapshot[i].map((pt) => [
          t.cx + (pt[0] - t.cx) * f,
          t.cy + (pt[1] - t.cy) * f,
          pt[2] ?? 0.5,
        ]);
      });
      // text boxes: position, width and font size scale with the selection
      this.selTexts.forEach((tb, i) => {
        const o = t.texts[i];
        tb.x = t.cx + (o.x - t.cx) * f;
        tb.y = t.cy + (o.y - t.cy) * f;
        tb.w = Math.max(20, o.w * f);
        tb.size = Math.max(4, Math.min(400, o.size * f));
        this.placeTextEl(tb);
      });
      this.selObjs.forEach((o, i) => {
        setLook(o, scaleLook(t.objs[i], t.cx, t.cy, f));
        this.placeObjEl(o);
      });
    } else if (t.mode === "stretch") {
      const a = t.anchor;
      const along = t.axis === "x" ? x : y;
      let f = (along - a) / (t.start - a || 1);
      f = Math.max(0.05, Math.min(20, f));
      const ix = t.axis === "x" ? 0 : 1;
      this.selection.forEach((s, i) => {
        s.points = t.snapshot[i].map((pt) => {
          const q = [pt[0], pt[1], pt[2] ?? 0.5];
          q[ix] = a + (pt[ix] - a) * f;
          return q;
        });
      });
      // text boxes: wider/narrower sideways; up/down only moves them
      this.selTexts.forEach((tb, i) => {
        const o = t.texts[i];
        if (t.axis === "x") {
          tb.x = a + (o.x - a) * f;
          tb.w = Math.max(20, o.w * f);
        } else {
          tb.y = a + (o.y + o.bh / 2 - a) * f - o.bh / 2;
        }
        this.placeTextEl(tb);
      });
    } else {
      let ang = Math.atan2(y - t.cy, x - t.cx) - (t.startAng || 0);
      // snap to 15° steps when within 4° of one (0°, 45°, 90° … are easy)
      let deg = (ang * 180) / Math.PI;
      deg = ((deg % 360) + 540) % 360 - 180;
      const near = Math.round(deg / 15) * 15;
      t.snapped = Math.abs(deg - near) <= 4;
      if (t.snapped) deg = near;
      t.ang = Math.round(deg);
      ang = (deg * Math.PI) / 180;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      this.selection.forEach((s, i) => {
        s.points = t.snapshot[i].map((pt) => {
          const dx = pt[0] - t.cx;
          const dy = pt[1] - t.cy;
          return [t.cx + dx * cos - dy * sin, t.cy + dx * sin + dy * cos, pt[2] ?? 0.5];
        });
      });
      // text stays upright: each box's centre turns with the selection
      this.selTexts.forEach((tb, i) => {
        const o = t.texts[i];
        const dx = o.x + o.bw / 2 - t.cx;
        const dy = o.y + o.bh / 2 - t.cy;
        tb.x = t.cx + dx * cos - dy * sin - o.bw / 2;
        tb.y = t.cy + dx * sin + dy * cos - o.bh / 2;
        this.placeTextEl(tb);
      });
    }
    this.drawSelChrome();
  }
  // Take the selected strokes off the page ink (repainting only where they
  // were) so a move/resize/rotate redraws just them, on the live layer.
  private liftSelection() {
    if (this.lifted || !this.selection.length || !this.pageRef) return;
    let r: Rect | null = null;
    for (const s of this.selection) r = unionRect(r, strokeBounds(s));
    this.lifted = true;
    this.liftRect = r;
    this.redrawInkRect(this.pageRef, r, new Set(this.selection));
  }
  // Put them back: repaint where they were and where they are now.
  private dropSelection() {
    if (!this.lifted) return;
    this.lifted = false;
    let r = this.liftRect;
    this.liftRect = null;
    const p = this.pageRef;
    if (!p) return;
    for (const s of this.selection) r = unionRect(r, strokeBounds(s));
    this.redrawInkRect(p, r, undefined, this.selection.some((s) => s.cid));
  }
  private commitTransform(p: Page) {
    const t = this.transform;
    const sel = this.selection.slice();
    const before = t.snapshot;
    const after = sel.map((s) => s.points.map((pt) => [...pt]));
    const texts = this.selTexts.slice();
    const tBefore = t.texts;
    const tAfter = texts.map((tb) => ({ x: tb.x, y: tb.y, w: tb.w, size: tb.size }));
    const setTexts = (v: { x: number; y: number; w: number; size: number }[]) => {
      texts.forEach((tb, i) => {
        tb.x = v[i].x;
        tb.y = v[i].y;
        tb.w = v[i].w;
        tb.size = v[i].size;
      });
      if (texts.length) this.refreshTexts(p);
    };
    const objs = this.selObjs.slice();
    const oBefore = t.objs;
    const oAfter = objs.map(lookOf);
    const setObjs = (v: ObjLook[]) => {
      objs.forEach((o, i) => setLook(o, v[i]));
      if (objs.length) this.renderImageLayer(p);
    };
    if (texts.length) this.refreshTexts(p);
    this.pushUndo({
      page: p,
      undo: () => {
        sel.forEach((s, i) => (s.points = before[i].map((pt) => [...pt])));
        setTexts(tBefore);
        setObjs(oBefore);
        if (this.pageRef === p) this.redrawInk(p);
        this.drawSelChrome();
      },
      do: () => {
        sel.forEach((s, i) => (s.points = after[i].map((pt) => [...pt])));
        setTexts(tAfter);
        setObjs(oAfter);
        if (this.pageRef === p) this.redrawInk(p);
        this.drawSelChrome();
      },
    });
    this.markDirty();
  }

  private drawLasso() {
    if (!this.liveCanvas || !this.lasso) return;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    ctx.save();
    ctx.strokeStyle = CHROME;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2 / this.scale;
    ctx.beginPath();
    ctx.moveTo(this.lasso[0][0], this.lasso[0][1]);
    for (let i = 1; i < this.lasso.length; i++)
      ctx.lineTo(this.lasso[i][0], this.lasso[i][1]);
    ctx.stroke();
    ctx.restore();
  }
  // The bar with Delete / Duplicate / # Tag / Link / Done lives on the stage,
  // not on the page: it keeps its size at any zoom and is placed next to the
  // selection, inside the visible area (on the page it sat at the page's
  // top-right corner, off screen when zoomed in).
  private sharedSelBar?: HTMLElement;
  private ensureSelBar(): HTMLElement {
    if (this.sharedSelBar && this.sharedSelBar.isConnected) return this.sharedSelBar;
    const bar = this.stageEl.createDiv({ cls: "ip-selbar" });
    bar.hide();
    bar.addEventListener("pointerdown", (e) => e.stopPropagation());
    // (data-for: shown only for what it works on, see fitSelBar)
    const some = (text: string, what: string) => bar.createEl("button", { text, attr: { "data-for": what } });
    some("Edit", "edit").onclick = () => this.editSelection();
    some("Open", "open").onclick = () => {
      const l = this.selTexts.find((t) => t.link)?.link;
      if (l) this.openLink(l);
    };
    some("Crop", "crop").onclick = () => {
      const im = this.soleImage();
      if (im && this.pageRef) this.cropImageFlow(this.pageRef, im);
    };
    bar.createEl("button", { text: "Delete" }).onclick = () => this.deleteSelection();
    bar.createEl("button", { text: "Duplicate" }).onclick = () => this.duplicateSelection();
    some("# Tag", "tag").onclick = () => void this.tagSelectionFlow();
    some("🔗 Link", "link").onclick = () => void this.linkSelectionFlow();
    const tt = some("Aa Text", "text");
    tt.setAttribute("aria-label", "Handwriting to text");
    tt.onclick = () => this.selectionToTextFlow();
    const more = bar.createEl("button", { text: "⋯" });
    more.setAttribute("aria-label", "Selection: copy, cut, colour, order");
    more.onclick = (e) => this.selectionMenu(e);
    bar.createEl("button", { text: "Done" }).onclick = () => this.letGo();
    this.sharedSelBar = bar;
    return bar;
  }
  private placeSelBar() {
    const bar = this.selBarEl;
    const live = this.liveCanvas;
    if (!bar || !live || bar.style.display === "none") return;
    const h = this.handles();
    if (!h) return;
    const lr = live.getBoundingClientRect();
    const sr = this.stageEl.getBoundingClientRect();
    const k = lr.width / live.width;
    const x0 = lr.left - sr.left + h.bb[0] * k;
    const x1 = lr.left - sr.left + h.bb[2] * k;
    const y0 = lr.top - sr.top + Math.min(h.bb[1], h.rot[1]) * k;
    const y1 = lr.top - sr.top + h.bb[3] * k;
    const W = sr.width, H = sr.height;
    const bw = bar.offsetWidth || 300, bh = bar.offsetHeight || 44;
    const gap = 14 + HANDLE;
    // below the selection, else above it, else at the bottom of the screen
    let top = y1 + gap;
    if (top + bh > H - 8) top = y0 - gap - bh;
    if (top < 8) top = H - bh - 8;
    const left = Math.max(8, Math.min(W - bw - 8, (x0 + x1) / 2 - bw / 2));
    bar.style.left = Math.round(left) + "px";
    bar.style.top = Math.round(top) + "px";
  }
  private drawSelChrome() {
    if (!this.liveCanvas) return;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    if (this.lifted) for (const s of this.selection) drawStroke(ctx, s);
    this.paintWordSel(ctx);
    const h = this.handles();
    if (!h) {
      if (this.selBarEl) this.selBarEl.hide();
      return;
    }
    const s = 1 / this.scale;
    ctx.save();
    ctx.strokeStyle = CHROME;
    ctx.fillStyle = CHROME;
    ctx.lineWidth = 2 * s;
    ctx.setLineDash([10 * s, 6 * s]);
    ctx.strokeRect(h.bb[0], h.bb[1], h.bb[2] - h.bb[0], h.bb[3] - h.bb[1]);
    ctx.setLineDash([]);
    if (this.selTexts.length) {
      ctx.save();
      ctx.lineWidth = 1.5 * s;
      ctx.globalAlpha = 0.6;
      for (const tb of this.selTexts) {
        const r = this.textRect(tb);
        ctx.strokeRect(r[0] - 3 * s, r[1] - 3 * s, r[2] - r[0] + 6 * s, r[3] - r[1] + 6 * s);
      }
      ctx.restore();
    }
    const hs = HANDLE * s;
    for (const c of [h.tl, h.tr, h.br, h.bl])
      ctx.fillRect(c[0] - hs, c[1] - hs, hs * 2, hs * 2);
    // side handles: white bars with a dark edge, to tell them from corners
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.lineWidth = 2 * s;
    const bar = (c: number[], w: number, hh: number) => {
      ctx.fillRect(c[0] - w, c[1] - hh, w * 2, hh * 2);
      ctx.strokeRect(c[0] - w, c[1] - hh, w * 2, hh * 2);
    };
    if (h.sidesX) {
      bar(h.t, hs * 1.4, hs * 0.6);
      bar(h.b, hs * 1.4, hs * 0.6);
    }
    if (h.sidesY) {
      bar(h.l, hs * 0.6, hs * 1.4);
      bar(h.r, hs * 0.6, hs * 1.4);
    }
    ctx.restore();
    // rotate handle
    if (h.ink) {
      ctx.beginPath();
      ctx.moveTo(h.cx, h.bb[1]);
      ctx.lineTo(h.rot[0], h.rot[1]);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(h.rot[0], h.rot[1], hs * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    // while turning: the angle, boxed when it sits on a 15° step
    const t = this.transform;
    if (t && t.mode === "rotate" && t.ang !== undefined) {
      const label = `${t.ang}°`;
      ctx.font = `${16 * s}px sans-serif`;
      const tw = ctx.measureText(label).width;
      const lx = h.rot[0] + hs * 2;
      const ly = h.rot[1] - hs;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(lx - 4 * s, ly - 16 * s, tw + 8 * s, 22 * s);
      if (t.snapped) ctx.strokeRect(lx - 4 * s, ly - 16 * s, tw + 8 * s, 22 * s);
      ctx.fillStyle = CHROME;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
    if (this.selBarEl) {
      this.fitSelBar();
      this.selBarEl.show(); // .ip-selbar is display: flex
      this.placeSelBar();
    }
  }
  private finishLasso(p: Page) {
    if (!this.lasso || this.lasso.length < 3) {
      this.lasso = null;
      return;
    }
    const poly = this.lasso;
    this.lasso = null;
    const sel: Stroke[] = [];
    for (const s of p.strokes) {
      if (!this.canEdit(s)) continue;
      let inside = 0;
      for (const pt of s.points)
        if (this.pointInPoly(poly, pt[0], pt[1])) inside++;
      if (s.points.length && inside / s.points.length >= 0.4) sel.push(s);
    }
    this.selection = sel;
    // text boxes: picked when at least 4 of 9 points spread over the box are
    // inside the loop (about the 40% used for strokes)
    const fr = [0.15, 0.5, 0.85];
    this.selTexts = (p.texts || []).filter((tb) => {
      const [x0, y0, x1, y1] = this.textRect(tb);
      let inside = 0;
      for (const a of fr)
        for (const b of fr)
          if (this.pointInPoly(poly, x0 + (x1 - x0) * a, y0 + (y1 - y0) * b)) inside++;
      return inside >= 4;
    });
    if (!this.hasSel()) {
      // on a PDF page, a loop around printed words picks those
      if (p.kind === "pdf") void this.wordsInLoop(p, poly);
      else new Notice("Nothing selected — loop around some strokes or text, or tap them.");
    }
  }
  private pointInPoly(poly: number[][], x: number, y: number) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0],
        yi = poly[i][1],
        xj = poly[j][0],
        yj = poly[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside;
  }
  private deleteSelection() {
    const p = this.pageRef;
    if (!p || !this.hasSel()) return;
    const removed = this.selection
      .map((s) => ({ index: p.strokes.indexOf(s), stroke: s }))
      .filter((r) => r.index >= 0);
    for (const r of removed.slice().sort((a, b) => b.index - a.index))
      p.strokes.splice(r.index, 1);
    const texts = p.texts || (p.texts = []);
    const tRemoved = this.selTexts
      .map((tb) => ({ index: texts.indexOf(tb), tb }))
      .filter((r) => r.index >= 0);
    for (const r of tRemoved.slice().sort((a, b) => b.index - a.index)) texts.splice(r.index, 1);
    const objs = this.selObjs.slice();
    const oSet = this.objSwap(p, objs, []);
    oSet.do();
    this.pushUndo({
      page: p,
      undo: () => {
        removed
          .slice()
          .sort((a, b) => a.index - b.index)
          .forEach((r) => p.strokes.splice(r.index, 0, r.stroke));
        tRemoved
          .slice()
          .sort((a, b) => a.index - b.index)
          .forEach((r) => texts.splice(r.index, 0, r.tb));
        if (tRemoved.length) this.refreshTexts(p);
        oSet.undo();
      },
      do: () => {
        oSet.do();
        removed.forEach((r) => {
          const i = p.strokes.indexOf(r.stroke);
          if (i >= 0) p.strokes.splice(i, 1);
        });
        tRemoved.forEach((r) => {
          const i = texts.indexOf(r.tb);
          if (i >= 0) texts.splice(i, 1);
        });
        if (tRemoved.length) this.refreshTexts(p);
      },
    });
    this.clearSelection();
    this.redrawInk(p);
    if (tRemoved.length) this.refreshTexts(p);
    this.markDirty();
  }
  // Take pictures / tables off the page, put others on; and back.
  private objSwap(p: Page, out: PageObj[], add: PageObj[]) {
    const imgs = (p.images || []).slice();
    const tbls = (p.tables || []).slice();
    const set = (i: ImageObj[], t: TableObj[]) => {
      if (i.length || p.images) p.images = i.slice();
      if (t.length || p.tables) p.tables = t.slice();
      this.renderImageLayer(p);
    };
    const keep = (o: PageObj) => !out.includes(o);
    const any = out.length + add.length > 0;
    return {
      do: () => any && set([...imgs.filter(keep), ...add.filter((o): o is ImageObj => !isTable(o))], [...tbls.filter(keep), ...add.filter(isTable)]),
      undo: () => any && set(imgs, tbls),
    };
  }
  // Copies are things of their own: a new id each, and a group of their own.
  private freshIds(texts: TextBox[], objs: PageObj[] = []) {
    const g = new Map<string, string>();
    for (const t of texts) {
      t.id = uid();
      if (!t.group) continue;
      if (!g.has(t.group)) g.set(t.group, uid());
      t.group = g.get(t.group);
    }
    for (const o of objs) o.id = uid();
  }
  private duplicateSelection() {
    const p = this.pageRef;
    if (!p || !this.hasSel()) return;
    const clones = this.selection.map((s) => {
      const c = copyOf(s);
      delete c.cid; // the copy isn't part of the tagged clip
      c.points = c.points.map((pt) => [pt[0] + 36, pt[1] + 36, pt[2] ?? 0.5]);
      return c;
    });
    for (const c of clones) insertStroke(p, c);
    const texts = p.texts || (p.texts = []);
    const tClones = this.selTexts.map((tb) => {
      const c = copyOf(tb);
      delete c.tags; // like strokes: the copy isn't tagged
      c.x += 36;
      c.y += 36;
      return c;
    });
    const oClones = this.selObjs.map((o) => {
      const c = copyOf(o);
      c.x += 36;
      c.y += 36;
      return c;
    });
    this.freshIds(tClones, oClones);
    texts.push(...tClones);
    const oSet = this.objSwap(p, [], oClones);
    oSet.do();
    this.pushUndo({
      page: p,
      undo: () => {
        clones.forEach((c) => {
          const i = p.strokes.indexOf(c);
          if (i >= 0) p.strokes.splice(i, 1);
        });
        tClones.forEach((c) => {
          const i = texts.indexOf(c);
          if (i >= 0) texts.splice(i, 1);
        });
        if (tClones.length) this.refreshTexts(p);
        oSet.undo();
      },
      do: () => {
        oSet.do();
        clones.forEach((c) => insertStroke(p, c));
        texts.push(...tClones);
        if (tClones.length) this.refreshTexts(p);
      },
    });
    this.selection = clones;
    this.selTexts = tClones;
    this.selObjs = oClones;
    if (tClones.length) this.refreshTexts(p);
    this.redrawInk(p);
    this.drawSelChrome();
    this.markDirty();
  }
  // ---- lasso upgrades (v0.28): copy / cut / paste, colour, order ----------
  hasSelection() {
    return this.hasSel();
  }
  private clipSummary(c: { strokes: unknown[]; texts: unknown[]; objs: PageObj[] }) {
    const parts: string[] = [];
    if (c.strokes.length) parts.push(`${c.strokes.length} stroke${c.strokes.length > 1 ? "s" : ""}`);
    if (c.texts.length) parts.push(`${c.texts.length} text box${c.texts.length > 1 ? "es" : ""}`);
    const tb = c.objs.filter(isTable).length;
    const im = c.objs.length - tb;
    if (im) parts.push(`${im} picture${im > 1 ? "s" : ""}`);
    if (tb) parts.push(`${tb} table${tb > 1 ? "s" : ""}`);
    return parts.join(", ");
  }
  private selectionMenu(evt: MouseEvent) {
    const m = new Menu();
    m.addItem((i) => i.setTitle("Copy").setIcon("copy").onClick(() => this.copySelection()));
    m.addItem((i) => i.setTitle("Cut").setIcon("scissors").onClick(() => this.cutSelection()));
    if (this.selObjs.length && !this.selection.length && !this.selTexts.length) {
      m.showAtMouseEvent(evt); // (the rest is for ink and text)
      return;
    }
    m.addItem((i) => i.setTitle("Save as PNG").setIcon("image").onClick(() => void this.exportSelectionPng()));
    if (this.selection.length)
      m.addItem((i) => i.setTitle("Send to a note…").setIcon("send").onClick(() => void this.sendSelectionFlow()));
    m.addSeparator();
    const colours = ["#111111", "#444444", "#808080", "#c62828", "#1f61c4", "#2e7d32", "#ef6c00", "#7b1fa2"];
    for (const hex of colours)
      m.addItem((i) => i.setTitle(`Colour: ${colorName(hex)}`).setIcon("palette").onClick(() => this.recolorSelection(hex)));
    m.addItem((i) =>
      i.setTitle(`Colour: the pen's (${colorName(this.color)})`).setIcon("palette").onClick(() => this.recolorSelection(this.color))
    );
    m.addSeparator();
    m.addItem((i) => i.setTitle("Bring to front").setIcon("arrow-up-to-line").onClick(() => this.reorderSelection(true)));
    m.addItem((i) => i.setTitle("Send to back").setIcon("arrow-down-to-line").onClick(() => this.reorderSelection(false)));
    m.showAtMouseEvent(evt);
  }
  copySelection() {
    if (!this.hasSel()) return;
    const strokes = this.selection.map((s) => {
      const c = copyOf(s);
      delete c.cid;
      delete c.layer;
      return c;
    });
    const texts = this.selTexts.map((tb) => {
      const c = copyOf(tb);
      delete c.tags;
      return c;
    });
    const objs = this.selObjs.map(copyOf);
    this.plugin.inkClipboard = { strokes, texts, objs };
    new Notice(`Copied ${this.clipSummary({ strokes, texts, objs })} — paste on any page with ⋯ → Paste.`);
  }
  cutSelection() {
    if (!this.hasSel()) return;
    this.copySelection();
    this.deleteSelection();
  }
  // Paste at the same place on the page (so a heading copied from one page
  // lands in the same spot on another), shifted a little on the same page
  // where the original still is, and moved into view if it would be off
  // screen. The pasted items stay selected, ready to move.
  pasteClip() {
    const clip = this.plugin.inkClipboard;
    const p = this.pageInView();
    if (!clip || !p) return;
    const strokes = copyOf(clip.strokes);
    const texts = copyOf(clip.texts);
    const objs = copyOf(clip.objs);
    this.freshIds(texts, objs);
    const layer = this.activeLayer(p);
    if (p.layers && p.layers.length > 1) {
      if (layer.locked || layer.hidden) {
        new Notice(`"${layer.name}" is ${layer.locked ? "locked" : "hidden"}: pick another layer to paste on.`);
        return;
      }
      for (const s of strokes) if (layer.id !== BASE_LAYER) s.layer = layer.id;
    }
    // where it would land
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const s of strokes)
      for (const pt of s.points) {
        a = Math.min(a, pt[0]); b = Math.min(b, pt[1]); c = Math.max(c, pt[0]); d = Math.max(d, pt[1]);
      }
    for (const t of texts) {
      a = Math.min(a, t.x); b = Math.min(b, t.y); c = Math.max(c, t.x + t.w); d = Math.max(d, t.y + t.size * 1.4);
    }
    for (const o of objs) {
      const r = this.objRect(o);
      a = Math.min(a, r[0]); b = Math.min(b, r[1]); c = Math.max(c, r[2]); d = Math.max(d, r[3]);
    }
    if (!isFinite(a)) return;
    let dx = 0, dy = 0;
    const same = strokes.some((s) => p.strokes.some((o) => o.points.length === s.points.length && o.points[0][0] === s.points[0][0] && o.points[0][1] === s.points[0][1]))
      || texts.some((t) => (p.texts || []).some((o) => o.x === t.x && o.y === t.y && o.text === t.text))
      || objs.some((o) => [...(p.images || []), ...(p.tables || [])].some((q) => q.x === o.x && q.y === o.y));
    if (same) dx = dy = 36;
    // keep it on screen: the visible part of the page
    const [vx0, vy0, vx1, vy1] = this.viewOnPage();
    const bw = c - a, bh = d - b;
    if (a + dx < vx0 || c + dx > vx1 || b + dy < vy0 || d + dy > vy1) {
      dx = Math.max(vx0 + 20, Math.min(vx1 - bw - 20, a + dx)) - a;
      dy = Math.max(vy0 + 20, Math.min(vy1 - bh - 20, b + dy)) - b;
    }
    for (const s of strokes) s.points = s.points.map((pt) => [pt[0] + dx, pt[1] + dy, pt[2] ?? 0.5]);
    for (const t of [...texts, ...objs]) { t.x += dx; t.y += dy; }
    const tl = p.texts || (p.texts = []);
    for (const s of strokes) insertStroke(p, s);
    tl.push(...texts);
    const oSet = this.objSwap(p, [], objs);
    oSet.do();
    this.pushUndo({
      page: p,
      undo: () => {
        oSet.undo();
        for (const s of strokes) { const i = p.strokes.indexOf(s); if (i >= 0) p.strokes.splice(i, 1); }
        for (const t of texts) { const i = tl.indexOf(t); if (i >= 0) tl.splice(i, 1); }
        if (texts.length) this.refreshTexts(p);
      },
      do: () => {
        oSet.do();
        for (const s of strokes) insertStroke(p, s);
        tl.push(...texts);
        if (texts.length) this.refreshTexts(p);
      },
    });
    this.clearSelection();
    this.redrawInk(p);
    if (texts.length) this.refreshTexts(p);
    if (this.tool !== "select" && this.tool !== "hand") this.setTool(objs.length ? "hand" : "select");
    this.selection = strokes;
    this.selTexts = texts;
    this.selObjs = objs;
    this.drawSelChrome();
    this.markDirty();
  }
  private recolorSelection(hex: string) {
    const p = this.pageRef;
    if (!p || !this.hasSel()) return;
    const sel = this.selection.slice();
    const texts = this.selTexts.slice();
    const before = sel.map((s) => s.color);
    const tBefore = texts.map((t) => t.color);
    const apply = (cs: string[], ts: string[]) => {
      sel.forEach((s, i) => (s.color = cs[i]));
      texts.forEach((t, i) => (t.color = ts[i]));
      if (this.pageRef === p) this.redrawInk(p);
      if (texts.length) this.refreshTexts(p);
      this.drawSelChrome();
    };
    const after = sel.map(() => hex);
    const tAfter = texts.map(() => hex);
    apply(after, tAfter);
    this.pushUndo({ page: p, undo: () => apply(before, tBefore), do: () => apply(after, tAfter) });
    this.markDirty();
  }
  // Front / back within each stroke's own layer (layers keep their order);
  // text boxes among the text boxes.
  private reorderSelection(front: boolean) {
    const p = this.pageRef;
    if (!p || !this.hasSel()) return;
    const sBefore = p.strokes.slice();
    const tl = p.texts || (p.texts = []);
    const tBefore = tl.slice();
    const sel = new Set(this.selection);
    const rest = p.strokes.filter((s) => !sel.has(s));
    const moving = p.strokes.filter((s) => sel.has(s)); // keep their own order
    p.strokes.splice(0, p.strokes.length, ...(front ? [...rest, ...moving] : [...moving, ...rest]));
    sortStrokes(p); // stable: back into layer order, the new order kept inside each layer
    const ts = new Set(this.selTexts);
    const tRest = tl.filter((t) => !ts.has(t));
    const tMov = tl.filter((t) => ts.has(t));
    tl.splice(0, tl.length, ...(front ? [...tRest, ...tMov] : [...tMov, ...tRest]));
    const sAfter = p.strokes.slice();
    const tAfter = tl.slice();
    const set = (s: Stroke[], t: TextBox[]) => {
      p.strokes.splice(0, p.strokes.length, ...s);
      tl.splice(0, tl.length, ...t);
      if (this.pageRef === p) this.redrawInk(p);
      this.refreshTexts(p);
      this.drawSelChrome();
    };
    set(sAfter, tAfter);
    this.pushUndo({ page: p, undo: () => set(sBefore, tBefore), do: () => set(sAfter, tAfter) });
    this.markDirty();
  }
  // Ctrl/Cmd + C / X / V in the notebook (not while typing in a text box)
  private onClipKey(e: KeyboardEvent) {
    if (this.selKey(e)) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    if (k !== "c" && k !== "x" && k !== "v") return;
    if (this.app.workspace.getActiveViewOfType(InkPagesView) !== this) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (k === "v") {
      if (!this.plugin.inkClipboard) return;
      this.pasteClip();
    } else {
      if (!this.hasSel()) return;
      if (k === "c") this.copySelection();
      else this.cutSelection();
    }
    e.preventDefault();
    e.stopPropagation();
  }

  // Delete, Escape and the arrows, for what is selected.
  private selKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey || !this.hasSel() || this.moving || this.transform) return false;
    const step = e.shiftKey ? 20 : 4;
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = by[e.key];
    if (!d && e.key !== "Delete" && e.key !== "Backspace" && e.key !== "Escape") return false;
    if (this.app.workspace.getActiveViewOfType(InkPagesView) !== this) return false;
    // not while typing, or in a dialog or menu over the page
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return false;
    if (this.uiDoc.querySelector(".modal-container, .menu")) return false;
    const p = this.pageRef;
    if (d && p) {
      const sel = this.selection.slice();
      const texts = this.selTexts.slice();
      const objs = this.selObjs.slice();
      const go = (k: number) => this.shiftStrokes(p, sel, k * d[0], k * d[1], texts, objs);
      go(1);
      this.pushUndo({ page: p, undo: () => go(-1), do: () => go(1) });
      this.markDirty();
    } else if (e.key === "Escape") this.letGo();
    else this.deleteSelection();
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  private clearSelection() {
    this.clearWordSel();
    this.dropSelection();
    this.selection = [];
    this.selTexts = [];
    this.selObjs = [];
    this.lasso = null;
    this.moving = false;
    this.transform = null;
    this.handPress = null;
    if (this.selBarEl) this.selBarEl.hide();
    this.clearLive();
  }

  // ---- undo / redo ----------------------------------------------------------
  private pushUndo(cmd: UndoCmd) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
  }
  private undo() {
    const c = this.undoStack.pop();
    if (!c) return;
    c.undo();
    this.redoStack.push(c);
    this.afterHistory(c);
  }
  private redo() {
    const c = this.redoStack.pop();
    if (!c) return;
    c.do();
    this.undoStack.push(c);
    this.afterHistory(c);
  }
  private afterHistory(c: UndoCmd) {
    this.touchPage(c.page);
    sortStrokes(c.page);
    const idx = this.nb.pages.indexOf(c.page);
    this.clearSelection();
    if (idx >= 0 && idx !== this.current) {
      this.current = idx;
      void this.renderPage();
    } else if (idx >= 0) {
      if (c.area) this.redrawInkRect(c.page, c.area, undefined, true);
      else this.redrawInk(c.page);
    }
    this.updateLayerBadge();
    if (this.layersEl) this.renderLayers();
    this.markDirty();
  }

  // ---- tags & properties (companion markdown note) --------------------------
  private companionPath(): string | null {
    if (!this.file) return null;
    return this.file.path.replace(/\.ink$/i, ".md");
  }
  private async getCompanionFile(create: boolean): Promise<TFile | null> {
    const path = this.companionPath();
    if (!path) return null;
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    if (!create) return null;
    const name = this.file ? this.file.name : "notebook.ink";
    const base = this.file ? this.file.basename : "Notebook";
    const content = `---\ntags: []\n---\n\n# ${base}\n\nHandwritten notebook: [[${name}]]\n`;
    return await this.app.vault.create(path, content);
  }
  private async loadCompanionMeta() {
    try {
      const f = await this.getCompanionFile(false);
      if (f) {
        const fm: Obj | undefined = this.app.metadataCache.getFileCache(f)?.frontmatter;
        if (fm) {
          const raw: unknown[] = Array.isArray(fm.tags)
            ? fm.tags
            : typeof fm.tags === "string"
            ? fm.tags.split(/[,\s]+/)
            : fm.tags
            ? [fm.tags]
            : [];
          const now = Date.now();
          for (const [k, at] of this.removedTags) if (now - at > 20000) this.removedTags.delete(k);
          this.nb.tags = [...new Set(raw.map((t) => plain(t).replace(/^#/, "").trim()).filter(Boolean))].filter(
            (t) => !this.removedTags.has(t.toLowerCase())
          );
          const props: Record<string, string> = {};
          for (const k of Object.keys(fm)) {
            if (k === "tags" || k === "position") continue;
            props[k] = propText(fm[k]);
          }
          this.nb.props = props;
        }
      }
    } catch (e) {
      console.error("InkPages: loadCompanionMeta", e);
    }
    this.refreshMeta();
  }
  private refreshMeta() {
    if (!this.tagbarEl) return;
    this.tagbarEl.empty();
    const tags = this.nb.tags ?? [];
    const props = this.nb.props ?? {};
    const page = this.nb.pages[this.current];
    const ptags = page?.tags ?? [];
    const plinks = page?.links ?? [];
    const strip = this.tagbarEl.parentElement;
    const has =
      tags.length > 0 || Object.keys(props).length > 0 || ptags.length > 0 || plinks.length > 0;
    if (strip) strip.style.display = has ? "flex" : "none";
    if (!has) return;
    if (ptags.length || plinks.length) {
      this.tagbarEl.createSpan({ cls: "ip-taglbl", text: `Page ${this.current + 1}` });
      for (const t of plinks) {
        const chip = this.tagbarEl.createEl("button", { cls: "ip-chip ip-pagelink", text: "🔗 " + this.linkText(t) });
        chip.onclick = (e) => {
          const m = new Menu();
          m.addItem((i) => i.setTitle(`Open ${this.linkText(t)}`).setIcon("external-link").onClick(() => this.openLink(t)));
          m.addItem((i) =>
            i
              .setTitle("Remove this link")
              .setIcon("unlink")
              .onClick(() => {
                page.links = (page.links || []).filter((x) => x !== t);
                if (!page.links.length) page.links = undefined;
                this.refreshMeta();
                this.markDirty();
              })
          );
          m.showAtMouseEvent(e);
        };
      }
      for (const t of ptags) {
        const chip = this.tagbarEl.createEl("button", { cls: "ip-chip ip-tagchip ip-pagetag", text: "#" + t });
        chip.onclick = (e) => {
          const m = new Menu();
          m.addItem((i) => i.setTitle("Search this tag").onClick(() => this.openTagSearch(t)));
          m.addItem((i) => i.setTitle("Edit page tags…").onClick(() => void this.tagPageFlow()));
          m.addItem((i) =>
            i.setTitle("Remove from this page").onClick(() => {
              page.tags = (page.tags || []).filter((x) => x !== t);
              if (!page.tags.length) page.tags = undefined;
              this.refreshMeta();
              this.markDirty();
              void this.syncIndexNow(); // Obsidian's tag list: at once
            })
          );
          m.showAtMouseEvent(e);
        };
      }
    }
    if ((ptags.length || plinks.length) && (tags.length || Object.keys(props).length))
      this.tagbarEl.createSpan({ cls: "ip-taglbl", text: "Notebook" });
    for (const t of tags) {
      const chip = this.tagbarEl.createEl("button", {
        cls: "ip-chip ip-tagchip",
        text: "#" + t,
      });
      chip.onclick = (e) => {
        const m = new Menu();
        m.addItem((i) =>
          i.setTitle("Search this tag").onClick(() => this.openTagSearch(t))
        );
        m.addItem((i) =>
          i.setTitle("Remove tag").onClick(() => this.removeTag(t))
        );
        m.showAtMouseEvent(e);
      };
    }
    for (const k of Object.keys(props)) {
      const chip = this.tagbarEl.createEl("button", {
        cls: "ip-chip ip-propchip",
        text: `${k}: ${props[k]}`,
      });
      chip.onclick = (e) => {
        const m = new Menu();
        m.addItem((i) => i.setTitle("Edit value…").setIcon("pencil").onClick(() => void this.editPropFlow(k)));
        m.addItem((i) =>
          i.setTitle("Remove property").onClick(() => this.removeProp(k))
        );
        m.showAtMouseEvent(e);
      };
    }
  }
  private openTagSearch(tag: string) {
    try {
      corePlugin(this.app, "global-search")?.openGlobalSearch?.(`tag:#${tag}`);
    } catch {
      new Notice(`Search for #${tag}`);
    }
  }
  private async addTagFlow() {
    const raw = await captureHandwrittenText(this.app, this.plugin, {
      title: "Handwrite a tag",
      applyLabel: "Add tag",
    });
    if (!raw) return;
    const tag = sanitizeTag(raw);
    if (!tag) {
      new Notice("That didn't produce a valid tag.");
      return;
    }
    const f = await this.getCompanionFile(true);
    if (!f) {
      new Notice("Save the notebook first, then add tags.");
      return;
    }
    await this.app.fileManager.processFrontMatter(f, (fm: Obj) => {
      const arr: unknown[] = Array.isArray(fm.tags) ? fm.tags.slice() : fm.tags ? [fm.tags] : [];
      if (!arr.includes(tag)) arr.push(tag);
      fm.tags = arr;
    });
    const t = this.nb.tags ?? (this.nb.tags = []);
    if (!t.includes(tag)) t.push(tag);
    this.markDirty();
    this.refreshMeta();
    new Notice(`Added #${tag}`);
  }
  // Name and value with suggestions from the vault (v0.44); typing or ✍.
  private async addPropertyFlow() {
    const r = await editProperty(this.app, this.plugin, {
      current: { ...(this.nb.props || {}) },
      sourcePath: this.companionPath() || this.file?.path || "",
    });
    if (!r) return;
    const f = await this.getCompanionFile(true);
    if (!f) {
      new Notice("Save the notebook first, then add properties.");
      return;
    }
    const shown = await this.writeProp(f, r.key, r.value);
    new Notice(`Set ${r.key}: ${shown}`);
  }
  // Stored as the type Obsidian knows for the property (v0.39): a number, a
  // list, a date, a checkbox… Returns the value as the chip shows it.
  private async writeProp(f: TFile, key: string, raw: string): Promise<string> {
    const v = typedValue(raw, obsidianPropType(this.app, key));
    await this.app.fileManager.processFrontMatter(f, (fm: Obj) => {
      fm[key] = v;
    });
    const shown = propText(v);
    (this.nb.props ?? (this.nb.props = {}))[key] = shown;
    this.markDirty();
    this.refreshMeta();
    return shown;
  }
  private async editPropFlow(key: string) {
    const f = await this.getCompanionFile(false);
    if (!f) return;
    const cur: unknown = this.app.metadataCache.getFileCache(f)?.frontmatter?.[key];
    const r = await editProperty(this.app, this.plugin, {
      key,
      value: propText(cur === true ? "true" : cur === false ? "false" : cur),
      current: { ...(this.nb.props || {}) },
      sourcePath: f.path,
    });
    if (!r) return;
    await this.writeProp(f, key, r.value);
  }
  // The index note changed (its Properties panel, another device, by hand):
  // show its tags and properties in the open notebook at once (v0.39).
  private metaReloadTimer: number | null = null;
  private watchCompanion() {
    this.registerEvent(
      this.app.metadataCache.on("changed", (f) => {
        if (!this.file || f.path !== this.companionPath()) return;
        if (this.metaReloadTimer != null) window.clearTimeout(this.metaReloadTimer);
        this.metaReloadTimer = window.setTimeout(() => {
          this.metaReloadTimer = null;
          void this.loadCompanionMeta();
        }, 150);
      })
    );
  }
  private async removeTag(tag: string) {
    const same = (t: unknown) => plain(t).replace(/^#/, "").trim().toLowerCase() === tag.toLowerCase();
    // gone from here at once, and kept out until Obsidian has re-read the note
    this.nb.tags = (this.nb.tags ?? []).filter((t) => !same(t));
    this.removedTags.set(tag.toLowerCase(), Date.now());
    this.refreshMeta();
    const f = await this.getCompanionFile(false);
    if (f)
      await this.app.fileManager.processFrontMatter(f, (fm: Obj) => {
        // a list, or one line ("tags: a, b" / "tags: a b")
        if (Array.isArray(fm.tags)) fm.tags = fm.tags.filter((t: unknown) => !same(t));
        else if (typeof fm.tags === "string") fm.tags = fm.tags.split(/[,\s]+/).filter((t) => t && !same(t));
        for (const k of ["tag", "Tags"]) {
          if (Array.isArray(fm[k])) fm[k] = fm[k].filter((t: unknown) => !same(t));
          else if (typeof fm[k] === "string" && same(fm[k])) delete fm[k];
        }
      });
    this.markDirty();
    await this.syncIndexNow();
  }
  // notebook tags just removed: Obsidian's cache of the note can still hold them
  private removedTags = new Map<string, number>();
  private async removeProp(key: string) {
    const f = await this.getCompanionFile(false);
    if (f)
      await this.app.fileManager.processFrontMatter(f, (fm: Obj) => {
        delete fm[key];
      });
    if (this.nb.props) delete this.nb.props[key];
    this.markDirty();
    this.refreshMeta();
  }

  // ---- tagging: selections, text boxes, pages --------------------------------
  // Every tag used anywhere in this notebook (for quick re-use in the editor).
  private notebookTags(): string[] {
    const out = new Set<string>(this.nb.tags ?? []);
    for (const p of this.nb.pages) {
      (p.tags || []).forEach((t) => out.add(t));
      for (const c of p.clips || []) c.tags.forEach((t) => out.add(t));
      for (const tb of p.texts || []) {
        (tb.tags || []).forEach((t) => out.add(t));
        hashtagsIn(tb.text || "").forEach((t) => out.add(t));
      }
    }
    return [...out];
  }
  private async tagSelectionFlow() {
    const p = this.pageRef;
    const sel = this.selection.slice();
    const texts = this.selTexts.slice();
    if (!p || (!sel.length && !texts.length)) return;
    // just one text box: the same as its own # button
    if (!sel.length && texts.length === 1) {
      this.clearSelection();
      await this.tagTextBoxFlow(p, texts[0]);
      return;
    }
    // a selection that is exactly one existing clip edits that clip
    const shared = texts.length || !sel.length
      ? undefined
      : (sel[0].cid || []).find(
          (id) => sel.every((s) => s.cid?.includes(id)) && clipStrokes(p, id).length === sel.length
        );
    const existing = shared ? (p.clips || []).find((c) => c.id === shared) : undefined;
    const r = await editTags(this.app, this.plugin, {
      title: existing ? "Edit tags of this selection" : "Tag this selection",
      tags: existing?.tags ?? [],
      note: existing?.note,
      withNote: sel.length > 0,
      suggestions: this.notebookTags(),
      removable: !!existing,
    });
    if (!r) return;
    // text boxes keep their own tags; these are added to them
    for (const tb of texts) {
      const t = [...new Set([...(tb.tags || []), ...r.tags])];
      tb.tags = t.length ? t : undefined;
    }
    if (!sel.length) {
      if (r.tags.length)
        new Notice(`Tagged ${texts.length} text boxes ${r.tags.map((t) => "#" + t).join(" ")}.`);
      this.clearSelection();
      this.renderClipLayer(p);
      this.markDirty();
      await this.syncIndexNow();
      return;
    }
    if (existing) {
      existing.tags = r.tags;
      existing.note = r.note;
      if (!clipActive(existing)) await this.removeClip(p, existing);
    } else if (r.tags.length) {
      const c: Clip = { id: uid(), tags: r.tags, note: r.note, created: new Date().toISOString() };
      (p.clips ?? (p.clips = [])).push(c);
      for (const s of sel) (s.cid ?? (s.cid = [])).push(c.id);
      new Notice(`Tagged ${r.tags.map((t) => "#" + t).join(" ")} — listed in the index note.`);
    }
    this.clearSelection();
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  private async editClipFlow(p: Page, c: Clip) {
    const r = await editTags(this.app, this.plugin, {
      title: "Edit tags of this selection",
      tags: c.tags,
      note: c.note,
      withNote: true,
      suggestions: this.notebookTags(),
      removable: true,
    });
    if (!r) return;
    c.tags = r.tags;
    c.note = r.note;
    if (!clipActive(c)) await this.removeClip(p, c);
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  private async removeClip(p: Page, c: Clip) {
    p.clips = (p.clips || []).filter((x) => x !== c);
    for (const s of p.strokes)
      if (s.cid) {
        s.cid = s.cid.filter((x) => x !== c.id);
        if (!s.cid.length) delete s.cid;
      }
    if (c.snapshot) await this.trashPath(c.snapshot);
  }
  private async trashPath(path: string) {
    try {
      const f = this.app.vault.getAbstractFileByPath(path);
      if (f instanceof TFile) {
        await trashFile(this.app, f);
      }
    } catch (e) {
      console.error("InkPages: could not remove", path, e);
    }
  }
  private async tagTextBoxFlow(p: Page, tb: TextBox) {
    const r = await editTags(this.app, this.plugin, {
      title: "Tag this text",
      tags: tb.tags ?? [],
      suggestions: this.notebookTags(),
      removable: true,
    });
    if (!r) return;
    tb.tags = r.tags.length ? r.tags : undefined;
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  private async tagPageFlow() {
    const p = this.nb.pages[this.current];
    if (!p) return;
    const r = await editTags(this.app, this.plugin, {
      title: `Tag page ${this.current + 1}`,
      tags: p.tags ?? [],
      suggestions: this.notebookTags(),
      removable: true,
    });
    if (!r) return;
    p.tags = r.tags.length ? r.tags : undefined;
    this.refreshMeta();
    this.markDirty();
    await this.syncIndexNow();
  }

  // On-page markers (screen only, never exported): a dotted outline around
  // each tagged/linked selection with a row of pills above it: the tags (tap:
  // menu) and one pill per link (tap: open it). Typed text boxes get pills for
  // their tags and the [[links]] / URLs written in them.
  private renderClipLayer(p: Page) {
    const layer = this.clipLayer;
    if (!layer) return;
    layer.empty();
    if (this.plugin.settings.showTagMarkers === false) return;
    const row = (x: number, y: number) => {
      const r = layer.createDiv({ cls: "ip-cliprow" });
      r.style.left = Math.round(x) + "px";
      r.style.top = Math.round(Math.max(0, y)) + "px";
      r.addEventListener("pointerdown", (e) => e.stopPropagation());
      return r;
    };
    const pill = (r: HTMLElement, text: string, cls: string, onClick: (e: MouseEvent) => void) => {
      const b = r.createEl("button", { cls: "ip-clipchip " + cls, text });
      b.onclick = (e) => onClick(e);
      return b;
    };
    const linkPills = (r: HTMLElement, links: string[]) => {
      for (const t of links)
      {
        const el = pill(r, "🔗 " + this.linkText(t), "ip-linkpill", () => this.openLink(t));
        const un = this.linkUnresolved(t);
        el.toggleClass("is-unresolved", un);
        el.setAttr("aria-label", un ? `Create and open “${this.linkText(t)}”` : "Open " + t);
      }
    };
    for (const c of p.clips || []) {
      if (!clipActive(c)) continue;
      const bb = strokesBBox(clipStrokes(p, c.id));
      if (!bb) continue;
      const pad = 10;
      const box = layer.createDiv({ cls: "ip-clipbox" });
      box.style.left = bb[0] - pad + "px";
      box.style.top = bb[1] - pad + "px";
      box.style.width = bb[2] - bb[0] + pad * 2 + "px";
      box.style.height = bb[3] - bb[1] + pad * 2 + "px";
      const r = row(bb[0] - pad, bb[1] - pad - 38);
      if (c.tags.length) pill(r, c.tags.map((t) => "#" + t).join(" "), "", (e) => this.clipMenu(e, p, c));
      linkPills(r, c.links || []);
      if (!c.tags.length) pill(r, "⋯", "ip-morepill", (e) => this.clipMenu(e, p, c)).setAttr("aria-label", "More");
    }
    for (const tb of p.texts || []) {
      if (tb.link) continue;
      const tl = linksInText(tb.text || "");
      if (!(tb.tags && tb.tags.length) && !tl.length) continue;
      const r = row(tb.x, tb.y - 38);
      if (tb.tags && tb.tags.length)
        pill(r, tb.tags.map((t) => "#" + t).join(" "), "", (e) => {
          const m = new Menu();
          m.addItem((i) => i.setTitle("Edit tags…").setIcon("hash").onClick(() => void this.tagTextBoxFlow(p, tb)));
          for (const t of tb.tags || [])
            m.addItem((i) => i.setTitle(`Search #${t}`).setIcon("search").onClick(() => this.openTagSearch(t)));
          m.showAtMouseEvent(e);
        });
      linkPills(r, tl);
    }
  }
  private clipMenu(e: MouseEvent, p: Page, c: Clip) {
    const m = new Menu();
    for (const t of c.links || [])
      m.addItem((i) => i.setTitle(`Open ${this.linkText(t)}`).setIcon("external-link").onClick(() => this.openLink(t)));
    m.addItem((i) => i.setTitle("Add a link…").setIcon("link").onClick(() => void this.addClipLink(p, c)));
    m.addItem((i) => i.setTitle(c.tags.length ? "Edit tags…" : "Add tags…").setIcon("hash").onClick(() => void this.editClipFlow(p, c)));
    m.addItem((i) => i.setTitle("Copy link to this selection").setIcon("copy").onClick(() => this.copyClipLink(c)));
    m.addItem((i) => i.setTitle("Copy embed of this selection (shows it in a note)").setIcon("image").onClick(() => this.copyClipEmbed(c)));
    for (const t of c.tags)
      m.addItem((i) => i.setTitle(`Search #${t}`).setIcon("search").onClick(() => this.openTagSearch(t)));
    m.addItem((i) => i.setTitle("Open index note").setIcon("file-text").onClick(() => void this.openIndexNote()));
    m.addSeparator();
    for (const t of c.links || [])
      m.addItem((i) =>
        i
          .setTitle(`Remove link to ${this.linkText(t)}`)
          .setIcon("unlink")
          .onClick(async () => {
            c.links = (c.links || []).filter((x) => x !== t);
            if (!clipActive(c)) await this.removeClip(p, c);
            this.renderClipLayer(p);
            this.markDirty();
            await this.syncIndexNow();
          })
      );
    if (c.tags.length)
      m.addItem((i) =>
        i
          .setTitle("Remove tags")
          .setIcon("trash-2")
          .onClick(async () => {
            c.tags = [];
            if (!clipActive(c)) await this.removeClip(p, c);
            this.renderClipLayer(p);
            this.markDirty();
            await this.syncIndexNow();
          })
      );
    m.showAtMouseEvent(e);
  }

  // ---- links: selections, typed text, pages -----------------------------------
  private pickLink(title?: string, notesOnly = false): Promise<string | null> {
    return pickLinkTarget(this.app, {
      sourcePath: this.file?.path ?? "",
      title,
      notesOnly,
      pages: this.nb.pages.map((pg, i) => ({
        id: pg.id,
        label: `p.${i + 1}${pg.title ? " · " + pg.title : ""}`,
      })),
    });
  }
  // Human label for a link target (note name, host, or "p.3").
  private linkText(target: string): string {
    return linkLabel(target, (id) => {
      const i = this.nb.pages.findIndex((pg) => pg.id === id);
      return i >= 0 ? `p.${i + 1}` : null;
    });
  }
  private async linkSelectionFlow() {
    const p = this.pageRef;
    const sel = this.selection.slice();
    const texts = this.selTexts.filter((tb) => !tb.link); // a link chip is a link already
    if (!p || (!sel.length && !texts.length)) {
      if (this.selTexts.length) new Notice("These are links already.");
      return;
    }
    // just one text box: the same as its own 🔗 button (link added at the end)
    if (!sel.length && texts.length === 1) {
      const tb = texts[0];
      const body = this.textEls.get(tb)?.querySelector<HTMLElement>(".ip-text-body");
      this.clearSelection();
      await this.linkTextFlow(p, tb, "", body ?? createDiv());
      this.refreshTexts(p);
      return;
    }
    const target = await this.pickLink(sel.length ? "Link this handwriting to…" : "Link this text to…");
    if (!target) return;
    // typed text gets the link written into it, at the end
    for (const tb of texts) {
      const md = this.textLinkMd(target, "");
      tb.text = (tb.text ? tb.text + " " : "") + md;
    }
    if (!sel.length) {
      new Notice(`Added a link to ${this.linkText(target)} to ${texts.length} text boxes.`);
      this.clearSelection();
      this.refreshTexts(p);
      this.markDirty();
      await this.syncIndexNow();
      return;
    }
    if (texts.length) this.refreshTexts(p);
    // a selection that is exactly one existing clip gets the link added
    const shared = (sel[0].cid || []).find(
      (id) => sel.every((s) => s.cid?.includes(id)) && clipStrokes(p, id).length === sel.length
    );
    let c = shared ? (p.clips || []).find((x) => x.id === shared) : undefined;
    if (!c) {
      c = { id: uid(), tags: [], links: [], created: new Date().toISOString() };
      (p.clips ?? (p.clips = [])).push(c);
      for (const s of sel) (s.cid ?? (s.cid = [])).push(c.id);
    }
    const ls = c.links ?? (c.links = []);
    if (!ls.includes(target)) ls.push(target);
    new Notice(`Linked to ${this.linkText(target)} — tap 🔗 above it to open.`);
    this.clearSelection();
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  // ---- send handwriting to a note (v0.39) -------------------------------------
  // The selected strokes as one clip: the clip they all share already, or a new one.
  private selectionClip(p: Page, sel: Stroke[]): Clip {
    const shared = (sel[0].cid || []).find(
      (id) => sel.every((s) => s.cid?.includes(id)) && clipStrokes(p, id).length === sel.length
    );
    let c = shared ? (p.clips || []).find((x) => x.id === shared) : undefined;
    if (!c) {
      c = { id: uid(), tags: [], links: [], created: new Date().toISOString() };
      (p.clips ?? (p.clips = [])).push(c);
      for (const s of sel) (s.cid ?? (s.cid = [])).push(c.id);
    }
    return c;
  }
  private async sendSelectionFlow() {
    const p = this.pageRef;
    const sel = this.selection.slice();
    if (!p || !sel.length || !this.file) {
      new Notice("Select some handwriting first.");
      return;
    }
    const strokes = writingStrokes(sel);
    const ask = await askSend(this.app, strokes.length > 0);
    if (!ask) return;
    // where
    let note: TFile | null = null;
    try {
      if ("daily" in ask.where) note = await ensureNote(this.app, dailyNotePath(this.app), true);
      else {
        const target = await this.pickLink("Send this handwriting to…", true);
        if (!target) return;
        if (/^(https?:|#)/.test(target)) {
          new Notice("Pick a note to send it to.");
          return;
        }
        const name = target.replace(/#.*$/, "");
        const hit = this.app.metadataCache.getFirstLinkpathDest(name, this.file.path);
        if (hit instanceof TFile) note = hit;
        else {
          const parent = this.app.fileManager.getNewFileParent(this.file.path)?.path ?? "";
          note = await ensureNote(this.app, normalizePath(`${parent && parent !== "/" ? parent + "/" : ""}${name}.md`));
        }
      }
    } catch (e) {
      new Notice("Could not open the note: " + errText(e));
      return;
    }
    if (!note) return;
    const send = async (text?: string) => {
      const c = this.selectionClip(p, sel);
      // the clip links to the note it went to: a 🔗 on the page, and the
      // notebook in that note's backlinks
      const lt = this.app.metadataCache.fileToLinktext(note, this.file.path, true);
      const ls = c.links ?? (c.links = []);
      if (!ls.includes(lt)) ls.push(lt);
      const ink = this.app.metadataCache.fileToLinktext(this.file, note.path, false);
      const idx = this.nb.pages.indexOf(p);
      const block = sendBlock({
        what: ask.what,
        text,
        embed: `![[${ink}#c=${c.id}]]`,
        backLink: `${ink}#c=${c.id}`,
        label: `${this.file.basename} p.${idx + 1}`,
      });
      this.clearSelection();
      this.renderClipLayer(p);
      this.markDirty();
      await this.flushSave(); // the note's embed reads the saved notebook
      await appendToNote(this.app, note, block);
      await this.syncIndexNow();
      new Notice(`Sent to ${note.basename}.`);
    };
    if (ask.what === "picture") return void (await send());
    this.ocrAllowed(() => void (async () => {
      new Notice("Reading the handwriting…");
      let text: string;
      try {
        text = await recognizeStrokes(strokes, this.ocrLang());
      } catch (e) {
        // "Picture and text": the picture still goes (offline, recognizer
        // down); "Text" alone has nothing to send
        if (ask.what === "both") {
          await send();
          new Notice(`Sent the picture only: the text could not be read (${errText(e)}).`, 8000);
        } else new Notice("Could not read it: " + errText(e));
        return;
      }
      if (!text && ask.what === "text") {
        new Notice("No text found in the selection.");
        return;
      }
      await send(text);
    })());
  }
  private async addClipLink(p: Page, c: Clip) {
    const target = await this.pickLink("Add a link to this selection…");
    if (!target) return;
    const ls = c.links ?? (c.links = []);
    if (!ls.includes(target)) ls.push(target);
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  // Typed text: the selected words become [[target|words]] (or [words](url));
  // with nothing selected the link is added at the end.
  private async linkTextFlow(p: Page, tb: TextBox, words: string, body: HTMLElement) {
    const target = await this.pickLink(words ? `Link “${words}” to…` : "Add a link to this text…");
    if (!target) return;
    const md = this.textLinkMd(target, words);
    const i = words ? (tb.text || "").indexOf(words) : -1;
    tb.text = i >= 0 ? tb.text.slice(0, i) + md + tb.text.slice(i + words.length) : (tb.text ? tb.text + " " : "") + md;
    body.setText(tb.text);
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }
  // The markdown for a link in typed text: [[target|words]] or [words](url).
  private textLinkMd(target: string, words: string): string {
    // a page of this notebook: typed text is markdown, so spell out the file
    if (target.startsWith("#p=")) target = this.inkLinkText(this.file?.path) + target;
    const isUrl = /^https?:\/\//i.test(target);
    return words
      ? isUrl
        ? `[${words}](${target})`
        : target.toLowerCase() === words.toLowerCase()
        ? `[[${target}]]`
        : `[[${target}|${words}]]`
      : isUrl
      ? target
      : `[[${target}]]`;
  }
  private async linkPageFlow() {
    const p = this.nb.pages[this.current];
    if (!p) return;
    const target = await this.pickLink(`Link page ${this.current + 1} to…`);
    if (!target) return;
    const ls = p.links ?? (p.links = []);
    if (!ls.includes(target)) ls.push(target);
    this.refreshMeta();
    this.markDirty();
    await this.syncIndexNow();
  }
  private pageLinkMenu(e: MouseEvent) {
    const m = new Menu();
    m.addItem((i) => i.setTitle("Copy link to this page").setIcon("copy").onClick(() => this.copyPageLink()));
    m.addItem((i) => i.setTitle("Copy embed of this page (shows it in a note)").setIcon("image").onClick(() => this.copyPageEmbed()));
    m.addItem((i) => i.setTitle("Link this page to a note…").setIcon("link").onClick(() => void this.linkPageFlow()));
    m.addItem((i) => i.setTitle("Open index note").setIcon("file-text").onClick(() => void this.openIndexNote()));
    m.showAtMouseEvent(e);
  }

  // ---- links into the notebook ----------------------------------------------
  private inkLinkText(sourcePath = ""): string {
    if (!this.file) return "";
    return this.app.metadataCache.fileToLinktext(this.file, sourcePath, false);
  }
  private async copyText(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      new Notice(`${what} copied — paste it into any note.`);
    } catch {
      new Notice(text, 15000);
    }
  }
  private copyPageLink() {
    const p = this.nb.pages[this.current];
    if (!p || !this.file) return;
    const label = `${this.file.basename} p.${this.current + 1}${p.title ? " · " + p.title : ""}`;
    void this.copyText(`[[${this.inkLinkText()}#p=${p.id}|${label}]]`, "Link to this page");
  }
  // ![[Notebook.ink#p=…]] shows the page itself in a Markdown note (v0.38)
  private copyPageEmbed() {
    const p = this.nb.pages[this.current];
    if (!p || !this.file) return;
    void this.copyText(`![[${this.inkLinkText()}#p=${p.id}]]`, "Embed of this page");
  }
  private copyClipEmbed(c: Clip) {
    if (!this.file) return;
    void this.copyText(`![[${this.inkLinkText()}#c=${c.id}]]`, "Embed of this selection");
  }
  private copyClipLink(c: Clip) {
    if (!this.file) return;
    const idx = this.nb.pages.findIndex((p) => (p.clips || []).includes(c));
    const label = `${this.file.basename} p.${idx + 1} ${c.tags.map((t) => "#" + t).join(" ")}`;
    void this.copyText(`[[${this.inkLinkText()}#c=${c.id}|${label}]]`, "Link to this selection");
  }
  // Obsidian passes a link's "#…" part here: [[Notebook.ink#p=<id>]],
  // [[Notebook.ink#c=<clip id>]] or [[Notebook.ink#page=3]].
  setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    const sub = isObj(state) ? plain(state.subpath) : "";
    if (!sub) return;
    const j = parseSubpath(sub);
    if (j.pageId || j.clipId || j.pageNum) {
      this.pendingJump = j;
      void this.applyPendingJump();
    }
  }
  private async applyPendingJump() {
    const j = this.pendingJump;
    if (!j || !this.toolbarEl || !this.nb || !this.nb.pages.length) return;
    this.pendingJump = null;
    const pages = this.nb.pages;
    let idx = -1;
    if (j.clipId) idx = pages.findIndex((p) => (p.clips || []).some((c) => c.id === j.clipId));
    if (idx < 0 && j.pageId) idx = pages.findIndex((p) => p.id === j.pageId);
    if (idx < 0 && j.pageNum) idx = j.pageNum - 1;
    if (idx < 0 || idx >= pages.length) {
      new Notice("InkPages: that page or selection no longer exists in this notebook.");
      return;
    }
    if (idx !== this.current || this.pageRef !== pages[idx]) {
      this.clearSelection();
      this.current = idx;
      await this.renderPage();
    }
    if (j.clipId) this.flashClip(j.clipId);
  }
  // Centre a clip on screen and outline it for a moment.
  private flashClip(clipId: string) {
    const p = this.pageRef;
    if (!p || !this.liveCanvas) return;
    const bb = strokesBBox(clipStrokes(p, clipId));
    if (!bb) return;
    const { w, h } = this.stageSize();
    const cx = (bb[0] + bb[2]) / 2;
    const cy = (bb[1] + bb[3]) / 2;
    this.pan.x = w / 2 - cx * this.scale;
    this.pan.y = h / 2 - cy * this.scale;
    this.applyTransform();
    const ctx = this.liveCtx();
    const s = 1 / this.scale;
    ctx.save();
    ctx.strokeStyle = "#1c1c1c";
    ctx.lineWidth = 4 * s;
    ctx.strokeRect(bb[0] - 14, bb[1] - 14, bb[2] - bb[0] + 28, bb[3] - bb[1] + 28);
    ctx.restore();
    window.setTimeout(() => {
      if (!this.drawing && !this.hasSel()) this.clearLive();
    }, 2500);
  }

  // ---- index note sync -------------------------------------------------------
  private scheduleIndexSync() {
    if (this.indexTimer) window.clearTimeout(this.indexTimer);
    this.indexTimer = window.setTimeout(() => {
      this.indexTimer = null;
      // not while writing
      if (this.activePointerId !== null || performance.now() - this.lastInputAt < 1500)
        return this.scheduleIndexSync();
      void this.syncIndexNow();
    }, 4000);
  }
  private async flushIndexSync() {
    if (this.indexTimer) {
      window.clearTimeout(this.indexTimer);
      this.indexTimer = null;
      await this.syncIndexNow();
    }
  }
  async openIndexNote() {
    await this.syncIndexNow(true);
    const f = await this.getCompanionFile(true);
    if (f) await this.app.workspace.getLeaf(true).openFile(f);
  }
  private clipFolder(): string {
    return normalizePath(`${this.plugin.settings.assetFolder || "InkPages"}/clips`);
  }
  private async ensureFolder(path: string) {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const sub = parts.slice(0, i).join("/");
      if (!(await this.app.vault.adapter.exists(sub))) {
        try {
          await this.app.vault.createFolder(sub);
        } catch {
          /* ignore */
        }
      }
    }
  }
  // (Re)render a clip's PNG snapshot when its strokes changed.
  private async ensureClipSnapshot(p: Page, c: Clip): Promise<boolean> {
    // PDF text: the index note quotes the words (a picture of the highlight
    // alone, without the PDF under it, would show nothing useful)
    if (c.quote) return false;
    const strokes = clipStrokes(p, c.id);
    if (!strokes.length) return false;
    const sig = strokesSig(strokes);
    if (c.snapshot && c.sig === sig && (await this.app.vault.adapter.exists(c.snapshot))) return false;
    const bb = strokesBBox(strokes);
    const pad = 16;
    const bw = bb[2] - bb[0] + pad * 2;
    const bh = bb[3] - bb[1] + pad * 2;
    const k = Math.min(1, 700 / Math.max(bw, bh));
    const cv = createEl("canvas");
    cv.width = Math.max(8, Math.round(bw * k));
    cv.height = Math.max(8, Math.round(bh * k));
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.scale(k, k);
    ctx.translate(pad - bb[0], pad - bb[1]);
    for (const s of strokes) drawStroke(ctx, s);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
    const png = blob ? await blob.arrayBuffer().catch((): null => null) : null;
    if (!png) return false;
    const folder = this.clipFolder();
    await this.ensureFolder(folder);
    const path = normalizePath(`${folder}/${c.id}.png`);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) await this.app.vault.modifyBinary(existing, png);
    else await this.app.vault.createBinary(path, png);
    c.snapshot = path;
    c.sig = sig;
    return true;
  }
  // Rebuild the generated block of the index note (only writes on change).
  async syncIndexNow(force = false) {
    if (!this.file || !this.nb || this.unreadable) return;
    if (this.indexSyncing) {
      this.indexAgain = true;
      return;
    }
    this.indexSyncing = true;
    try {
      let snapChanged = false;
      const live = !!this.plugin.settings.indexEmbeds;
      // live embeds draw from the notebook: no PNG snapshots to make
      if (!live)
        for (const p of this.nb.pages)
          for (const c of p.clips || [])
            if (clipActive(c)) snapChanged = (await this.ensureClipSnapshot(p, c)) || snapChanged;
      if (snapChanged) this.markDirty(false);
      let f = await this.getCompanionFile(false);
      if (!f) {
        if (!force && !hasIndexableContent(this.nb)) return;
        f = await this.getCompanionFile(true);
        if (!f) return;
      }
      const block = buildIndexBlock(this.nb, this.inkLinkText(f.path), { liveEmbeds: live });
      const cur = await this.app.vault.cachedRead(f);
      if (upsertBlock(cur, block) !== cur)
        await this.app.vault.process(f, (data) => upsertBlock(data, block));
    } catch (e) {
      console.error("InkPages: index note sync failed", e);
    } finally {
      this.indexSyncing = false;
      if (this.indexAgain) {
        this.indexAgain = false;
        void this.syncIndexNow();
      }
    }
  }

  // ---- overview (thumbnails + TOC + tags) -----------------------------------
  private drawThumb(page: Page, canvas: HTMLCanvasElement, maxW = 150, pdfBg?: HTMLCanvasElement) {
    if (!drawPageImage(page, canvas, maxW, { pdfBg }) && page.bgImage) {
      // image not loaded yet: draw the thumb again once it is
      void loadVaultImage(this.app, page.bgImage).then((img) => {
        if (img && canvas.isConnected) this.drawThumb(page, canvas, maxW, pdfBg);
      });
    }
  }
  // A Bible verse study after this page: the passage to read, then the sheet.
  private async addStudyFlow() {
    const s = await openBibleStudy(this.app, this.plugin);
    if (!s || !this.pageRef) return;
    const pages = studyPages(s, (t) => this.emptyPage(t), bibleFormatOpts(this.plugin));
    this.current = studyEnd(this.nb.pages, this.current, false);
    this.nb.pages.splice(this.current + 1, 0, ...pages);
    this.current += 1;
    this.markDirty();
    void this.renderPage();
  }
  async insertVerseFlow() {
    const got = await openBibleInsert(this.app, this.plugin, "", true);
    if (!got) return;
    const p = this.pageInView();
    if (!p) return;
    const pw = p.w || PAGE_PX.a4.w;
    const v = this.viewOnPage();
    const m = Math.round(pw * 0.05);
    // as wide as reads well, within what you see of the page
    const w = Math.min(820, pw - 2 * m, Math.max(pw * 0.45, v[2] - v[0] - 2 * m));
    const boxes = this.verseBoxes(got, w, this.textSize, this.color);
    if (!boxes.length) return;
    this.addTexts(p, boxes);
    if (!this.fitVerse(p, boxes)) {
      // not half a passage running off the page
      this.undo();
      this.redoStack.pop();
      new Notice(TOO_LONG, 10000);
      return;
    }
    const h = this.stackVerse(boxes, 0, 0);
    const wide = Math.max(...boxes.map((b) => this.textRect(b)[2])) || w;
    const [x, y] = this.spotFor(p, wide, h, boxes);
    this.stackVerse(boxes, x, y);
    this.holdNew({ texts: boxes });
    new Notice(`${got.linkOnly ? "Link" : "Verse"} added: drag it to its place, tap beside it when done.`);
  }

  // ---- Bible references while typing on the page (v0.55) -------------------------
  // `put` gets what was typed ("John 3:16"), which one of these in the text
  // it is (0 = the first), and the choice.
  private verses(put: (typed: string, nth: number, it: VerseChoice) => void, links: boolean): VerseHook {
    return verseHook(this.plugin, put, links);
  }
  // The passage for a choice, or null (a notice says why).
  private async verseFor(it: VerseChoice): Promise<BibleInsert | null> {
    if (it.kind === "link") return { text: "", links: refLinks(it.ref, providerTranslation(this.plugin, it.provider)), linkOnly: true };
    const slow = window.setTimeout(() => new Notice(`Getting ${it.ref.human}…`), 500);
    try {
      return passageInsert(it.ref, await fetchPassage(it.provider, it.ref, bibleConfig(this.plugin)), bibleFormatOpts(this.plugin));
    } catch (e) {
      console.error("InkPages Bible insert failed", e);
      new Notice(`Bible: ${e instanceof Error && e.message ? e.message : "lookup failed"}`);
      return null;
    } finally {
      window.clearTimeout(slow);
    }
  }
  private async verseIntoText(p: Page, tb: TextBox, typed: string, nth: number, it: VerseChoice) {
    const got = await this.verseFor(it);
    if (!got) return;
    // (where it was typed: the text may have changed meanwhile)
    const text = tb.text || "";
    let at = -1;
    for (let k = 0, i = text.indexOf(typed); i >= 0 && k <= nth; k++, i = text.indexOf(typed, i + 1)) at = i;
    if (at < 0 || !(p.texts || []).includes(tb)) return this.copyVerse(got);
    const alone = text.trim() === typed.trim();
    const wasTyping = !!this.textEls.get(tb)?.contains(this.typingIn());
    const before = (p.texts || []).slice();
    const old = copyOf(tb);
    // the box is the verse: its reference over it, one thing to move
    const boxes = alone || got.linkOnly ? this.verseBoxes(got, tb.w, tb.size, tb.color) : [];
    const own = boxes.find((b) => !b.link);
    if (alone) {
      if (own) {
        tb.text = own.text;
        if (own.group) tb.group = own.group;
        boxes.splice(boxes.indexOf(own), 1, tb);
      }
      p.texts = [...before.filter((t) => t !== tb), ...boxes];
    } else {
      const words = got.linkOnly ? it.ref.human : got.plain;
      tb.text = text.slice(0, at) + words + text.slice(at + typed.length);
      // a link under the text: typed text can't hold one that opens Logos
      if (boxes.length) p.texts = [...before, ...boxes];
    }
    this.renderTextLayer(p);
    if (alone) {
      const narrow = this.fitVerse(p, boxes, false);
      if (!narrow && !this.fitVerse(p, boxes)) {
        p.texts = before;
        Object.assign(tb, old);
        if (!old.group) delete tb.group;
        this.renderTextLayer(p);
        new Notice(TOO_LONG, 10000);
        return;
      }
      const h = this.stackVerse(boxes, 0, 0);
      const ph = p.h || PAGE_PX.a4.h;
      this.stackVerse(boxes, narrow ? old.x : Math.round((p.w || PAGE_PX.a4.w) * 0.05), Math.max(0, Math.min(old.y, ph - 20 - h)));
    } else if (boxes.length) this.stackVerse(boxes, tb.x, this.textRect(tb)[3] + 10);
    const now = copyOf(tb);
    const after = (p.texts || []).slice();
    const set = (list: TextBox[], look: TextBox) => {
      p.texts = list.slice();
      if (!look.group) delete tb.group;
      Object.assign(tb, look);
      this.refreshTexts(p);
    };
    this.pushUndo({ page: p, undo: () => set(before, old), do: () => set(after, now) });
    this.markDirty();
    if (wasTyping && after.includes(tb)) this.editText(tb);
    else if (this.tool === "text") this.endTyping();
  }
  // In a table cell: plain text (`cell` may have been drawn anew).
  private async verseIntoCell(cell: HTMLElement, typed: string, nth: number, it: VerseChoice) {
    const got = await this.verseFor(it);
    if (!got) return;
    const text = cell.textContent || "";
    let at = -1;
    for (let k = 0, i = text.indexOf(typed); i >= 0 && k <= nth; k++, i = text.indexOf(typed, i + 1)) at = i;
    if (at < 0 || !cell.isConnected) return this.copyVerse(got);
    cell.textContent = text.slice(0, at) + got.plain + text.slice(at + typed.length);
    cell.dispatchEvent(new Event("input", { bubbles: true }));
    if (cell.doc.activeElement === cell) placeCaret(cell);
  }
  // The place was gone when the passage arrived: don't lose it.
  private copyVerse(got: BibleInsert) {
    void navigator.clipboard.writeText(got.plain || got.links.map((l) => l.text).join(", ")).then(
      () => new Notice("The place for the passage was gone, so it was copied."),
      () => new Notice("The place for the passage was gone.")
    );
  }

  // ---- text boxes -----------------------------------------------------------
  private pageFromClient(cx: number, cy: number): [number, number] {
    const r = this.wrapper.getBoundingClientRect();
    return [(cx - r.left) / this.scale, (cy - r.top) / this.scale];
  }
  private updateTextLayerMode() {
    const on = this.tool === "text";
    // Hand and Select: a press on a link takes hold of it, not opens it
    const hold = this.tool === "hand" || this.tool === "select";
    const layers: (HTMLElement | undefined)[] = [...this.slots.map((x) => x.textLayer), this.textLayer];
    for (const l of layers) {
      l?.toggleClass("ip-text-mode", on);
      l?.toggleClass("ip-hold-mode", hold);
    }
    // In text mode, bring images to the front so they can be moved/resized;
    // otherwise they sit behind the ink so you write on top of them.
    for (const x of this.slots) x.imageLayer.toggleClass("ip-img-edit", on);
    if (this.imageLayer) this.imageLayer.toggleClass("ip-img-edit", on);
    for (const x of this.slots) x.wrapper.toggleClass("ip-hand", this.tool === "hand");
    this.wrapper?.toggleClass("ip-hand", this.tool === "hand");
  }
  // The Text tool on an empty part of the page: a tap ends the typing, or
  // (when not typing) starts a new text; a finger's drag moves the page.
  private textPress: { id: number; cx: number; cy: number; typing: boolean } | null = null;
  private typingWas = false;
  private listenToTextLayer(layer: HTMLElement) {
    layer.onpointerdown = (e) => {
      if (this.tool !== "text" || e.target !== layer) return; // (on a box: see boxPress)
      this.typingWas = !!this.typingIn();
      if (e.pointerType === "touch") return this.touchDown(e);
      if (e.button > 0) return;
      this.textPress = { id: e.pointerId, cx: e.clientX, cy: e.clientY, typing: this.typingWas };
    };
    // (the focus is moved by the tap, not by the press)
    layer.addEventListener("mousedown", (e) => {
      if (e.target === layer) e.preventDefault();
    });
    layer.onpointermove = (e) => {
      if (e.pointerType === "touch") this.touchMove(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType === "touch") return this.touchUp(e);
      const t = this.textPress;
      this.textPress = null;
      if (!t || t.id !== e.pointerId || e.type === "pointercancel" || Math.hypot(e.clientX - t.cx, e.clientY - t.cy) > 8) return;
      this.textTap(...this.pageFromClient(e.clientX, e.clientY));
    };
    layer.onpointerup = up;
    layer.onpointercancel = up;
  }
  // The text box or table cell being typed in.
  private typingIn(): HTMLElement | null {
    const a = this.uiDoc.activeElement as HTMLElement | null;
    return a && a.isContentEditable && this.stageEl.contains(a) ? a : null;
  }
  private endTyping() {
    this.typingIn()?.blur();
    this.heldBox?.removeClass("ip-text-active");
    this.heldBox = null;
  }
  private textTap(x: number, y: number) {
    const at = this.typingIn();
    const done = this.typingWas && !!at && !!(at.innerText || "").trim();
    const held = !!this.heldBox;
    this.endTyping();
    if (done || held || this.toolBack) {
      this.sweepEmptyTexts();
      if (this.toolBack) this.setTool(this.toolBack);
      return;
    }
    this.createTextBoxAt(x, y);
  }
  // A link shows its bar when tapped with the Text tool (it takes no typing).
  private heldBox: HTMLElement | null = null;
  // The Text tool on a box: a tap types in it where you tapped, a drag moves
  // it. While it's being typed in, its text can be selected as usual, and it
  // is moved by its edge.
  private boxPress(el: HTMLElement, p: Page, tb: TextBox) {
    let pressed: { id: number; cx: number; cy: number; drag: boolean } | null = null;
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (this.tool !== "text" || e.button > 0 || pressed) return;
      const t = e.target as HTMLElement;
      if (t.closest(".ip-text-bar, .ip-text-resize")) return;
      if (!tb.link && el.hasClass("ip-text-active") && t !== el) return;
      pressed = { id: e.pointerId, cx: e.clientX, cy: e.clientY, drag: false };
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    });
    // the caret comes with the tap, not with the press (which may be a drag)
    el.addEventListener("mousedown", (e) => {
      if (pressed) e.preventDefault();
    });
    let boxes: TextBox[] = [];
    let last = [0, 0];
    el.addEventListener("pointermove", (e) => {
      if (!pressed || e.pointerId !== pressed.id) return;
      if (!pressed.drag) {
        if (Math.hypot(e.clientX - pressed.cx, e.clientY - pressed.cy) < 6) return;
        pressed.drag = true;
        boxes = this.groupOf(p, tb);
        last = [pressed.cx, pressed.cy];
      }
      const dx = (e.clientX - last[0]) / this.scale;
      const dy = (e.clientY - last[1]) / this.scale;
      last = [e.clientX, e.clientY];
      for (const b of boxes) {
        b.x += dx;
        b.y += dy;
        this.placeTextEl(b);
      }
    });
    const up = (e: PointerEvent) => {
      const s = pressed;
      if (!s || e.pointerId !== s.id) return;
      pressed = null;
      if (s.drag) {
        const dx = (last[0] - s.cx) / this.scale;
        const dy = (last[1] - s.cy) / this.scale;
        this.undoTextMove(p, boxes, dx, dy);
        this.placeTextBar();
        return;
      }
      if (e.type === "pointercancel") return;
      if (tb.link) {
        this.endTyping();
        el.addClass("ip-text-active");
        this.heldBox = el;
        this.placeTextBar();
      } else if (!el.hasClass("ip-text-active")) this.editText(tb, e.clientX, e.clientY);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }
  // One undo step for boxes that have just been dragged by (dx, dy).
  private undoTextMove(p: Page, boxes: TextBox[], dx: number, dy: number) {
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    const [fx, fy] = this.backOnPage(p, this.textRect(boxes.find((b) => !b.link) || boxes[0]));
    for (const b of boxes) {
      b.x += fx;
      b.y += fy;
      this.placeTextEl(b);
    }
    dx += fx;
    dy += fy;
    this.pushUndo({
      page: p,
      undo: () => this.shiftStrokes(p, [], -dx, -dy, boxes),
      do: () => this.shiftStrokes(p, [], dx, dy, boxes),
    });
    this.renderClipLayer(p);
    this.markDirty();
  }
  // Keep the bar of the box in use on screen, whatever the zoom: over the
  // box, or under it when there's no room over it.
  private placeTextBar() {
    const el = this.stageEl?.querySelector<HTMLElement>(".ip-text-mode .ip-text.ip-text-active");
    const bar = el?.querySelector<HTMLElement>(".ip-text-bar");
    if (!el || !bar) return;
    const s = this.stageEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    bar.style.maxWidth = Math.round(s.width - 16) + "px";
    const w = bar.offsetWidth;
    const h = bar.offsetHeight;
    const left = Math.max(s.left + 8, Math.min(r.left, s.right - 8 - w));
    bar.style.left = (left - r.left) / this.scale + "px";
    el.toggleClass("ip-bar-below", r.top - h - 10 < s.top || el.hasClass("ip-under-ref"));
  }
  // `into`: the page's text layer while the page is being built.
  private renderTextLayer(p: Page, into?: HTMLElement) {
    const layer = into ?? this.slotOf(p)?.textLayer;
    if (!layer) return; // (not on screen)
    layer.empty();
    for (const tb of p.texts || []) this.renderTextBox(p, tb, layer);
  }
  private renderTextBox(p: Page, tb: TextBox, layer: HTMLElement) {
    if (tb.link) {
      this.renderLinkBox(p, tb, layer);
      return;
    }
    const el = layer.createDiv({ cls: "ip-text" });
    // (a verse: its bar goes under it, not over the reference)
    el.toggleClass("ip-under-ref", !!tb.group && (p.texts || []).some((t) => t.group === tb.group && t.link));
    this.textEls.set(tb, el);
    el.style.left = tb.x + "px";
    el.style.top = tb.y + "px";
    el.style.width = tb.w + "px";

    const bar = el.createDiv({ cls: "ip-text-bar" });
    const move = bar.createSpan({ cls: "ip-th ip-move", text: "✥" });
    const dec = bar.createSpan({ cls: "ip-th", text: "A−" });
    const inc = bar.createSpan({ cls: "ip-th", text: "A+" });
    // style (v0.35): bold, italic, and the rest under Aa
    // A tap on a bar button must not take focus from the text: losing focus
    // hides the bar before the tap lands (✕ used to do nothing).
    const keep = (b: HTMLElement) => {
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("mousedown", (e) => e.preventDefault());
    };
    const boldB = bar.createSpan({ cls: "ip-th ip-tb-b", text: "B", attr: { "aria-label": "Bold" } });
    const italB = bar.createSpan({ cls: "ip-th ip-tb-i", text: "I", attr: { "aria-label": "Italic" } });
    const styleB = bar.createSpan({ cls: "ip-th", text: "Aa", attr: { "aria-label": "Text style: alignment, spacing, highlight, font" } });
    [boldB, italB, styleB].forEach(keep);
    const syncStyleBtns = () => {
      boldB.toggleClass("ip-active", !!tb.bold);
      italB.toggleClass("ip-active", !!tb.italic);
    };
    boldB.onclick = () => this.styleTextBox(p, tb, { bold: !tb.bold || undefined });
    italB.onclick = () => this.styleTextBox(p, tb, { italic: !tb.italic || undefined });
    styleB.onclick = (e) => this.textStyleMenu(e, p, tb);
    syncStyleBtns();
    const tagB = bar.createSpan({ cls: "ip-th", text: "#" });
    tagB.setAttr("aria-label", "Tag this text");
    tagB.onclick = () => void this.tagTextBoxFlow(p, tb);
    const linkB = bar.createSpan({ cls: "ip-th", text: "🔗" });
    linkB.setAttr("aria-label", "Link the selected words (or add a link)");
    let selWords = "";
    linkB.addEventListener("pointerdown", (e) => {
      // keep the text selection: read it before focus moves
      e.preventDefault();
      const sel = window.getSelection();
      selWords = sel && body.contains(sel.anchorNode) ? sel.toString().trim() : "";
    });
    linkB.onclick = () => void this.linkTextFlow(p, tb, selWords, body);
    const del = bar.createSpan({ cls: "ip-th ip-del", text: "✕", attr: { "aria-label": "Delete this text box" } });
    [dec, inc, tagB, del].forEach(keep);

    const body = el.createDiv({ cls: "ip-text-body" });
    body.setAttribute("contenteditable", "true");
    body.setAttribute("spellcheck", "false");
    body.style.fontSize = tb.size + "px";
    body.style.color = tb.color;
    applyTextStyle(body, tb);
    body.setText(tb.text);

    // [[ and # (v0.39), Bible references (v0.55)
    attachSuggest(this.app, body, () => this.file?.path ?? "", this.verses((typed, nth, it) => void this.verseIntoText(p, tb, typed, nth, it), true));
    body.addEventListener("focusin", () => {
      this.heldBox?.removeClass("ip-text-active");
      this.heldBox = null;
      el.addClass("ip-text-active");
      this.placeTextBar();
    });
    body.addEventListener("focusout", () => el.removeClass("ip-text-active"));
    body.addEventListener("input", () => {
      tb.text = body.innerText;
      this.markDirty();
    });
    body.addEventListener("focusout", () => this.renderClipLayer(p));
    this.boxPress(el, p, tb);

    dec.onclick = () => {
      tb.size = Math.max(10, Math.round(tb.size * 0.85));
      body.style.fontSize = tb.size + "px";
      this.markDirty();
    };
    inc.onclick = () => {
      tb.size = Math.min(240, Math.round(tb.size * 1.18));
      body.style.fontSize = tb.size + "px";
      this.markDirty();
    };
    del.onclick = () => this.deleteTextBox(p, tb);

    this.attachBoxDrag(move, el, p, tb, "move");
    const rz = el.createDiv({ cls: "ip-text-resize" });
    this.attachBoxDrag(rz, el, p, tb, "resize");
  }
  // Change a text box's style (one undo step), keeping the caret if typing.
  private styleTextBox(p: Page, tb: TextBox, patch: Partial<TextBox>) {
    const keys = Object.keys(patch) as (keyof TextBox)[];
    const box = tb as unknown as Obj; // (its fields by name)
    const before: Obj = {};
    for (const k of keys) before[k] = tb[k];
    const set = (v: Obj) => {
      for (const k of keys) {
        if (v[k] === undefined) delete box[k];
        else box[k] = v[k];
      }
      const el = this.textEls.get(tb);
      const body = el?.querySelector<HTMLElement>(".ip-text-body");
      if (body) applyTextStyle(body, tb);
      el?.querySelector(".ip-tb-b")?.toggleClass("ip-active", !!tb.bold);
      el?.querySelector(".ip-tb-i")?.toggleClass("ip-active", !!tb.italic);
    };
    set(patch);
    this.pushUndo({ page: p, undo: () => set(before), do: () => set(patch) });
    this.markDirty();
  }
  private textStyleMenu(e: MouseEvent, p: Page, tb: TextBox) {
    const m = new Menu();
    const al = tb.align || "left";
    for (const [a, label, icon] of [
      ["left", "Align left", "align-left"],
      ["center", "Centre", "align-center"],
      ["right", "Align right", "align-right"],
    ] as const)
      m.addItem((i) =>
        i
          .setTitle(label)
          .setIcon(icon)
          .setChecked(al === a)
          .onClick(() => this.styleTextBox(p, tb, { align: a === "left" ? undefined : a }))
      );
    m.addSeparator();
    const sp = tb.spacing || TEXT_SPACING;
    for (const [v, label] of [
      [1.0, "Line spacing: tight"],
      [TEXT_SPACING, "Line spacing: normal"],
      [1.7, "Line spacing: 1½"],
      [2.1, "Line spacing: double"],
    ] as const)
      m.addItem((i) =>
        i
          .setTitle(label)
          .setChecked(Math.abs(sp - v) < 0.01)
          .onClick(() => this.styleTextBox(p, tb, { spacing: v === TEXT_SPACING ? undefined : v }))
      );
    m.addSeparator();
    m.addItem((i) =>
      i
        .setTitle("No highlight")
        .setIcon("highlighter")
        .setChecked(!tb.hl)
        .onClick(() => this.styleTextBox(p, tb, { hl: undefined }))
    );
    for (const h of TEXT_HL)
      m.addItem((i) =>
        i
          .setTitle(`Highlight: ${h.name}`)
          .setChecked(tb.hl === h.color)
          .onClick(() => this.styleTextBox(p, tb, { hl: h.color }))
      );
    m.addSeparator();
    m.addItem((i) =>
      i
        .setTitle("Serif font")
        .setChecked(tb.serif !== false)
        .onClick(() => this.styleTextBox(p, tb, { serif: true }))
    );
    m.addItem((i) =>
      i
        .setTitle("Sans-serif font")
        .setChecked(tb.serif === false)
        .onClick(() => this.styleTextBox(p, tb, { serif: false }))
    );
    m.addSeparator();
    m.addItem((i) => i.setTitle("Delete text box").setIcon("trash-2").onClick(() => this.deleteTextBox(p, tb)));
    m.showAtMouseEvent(e);
  }
  private attachBoxDrag(
    handle: HTMLElement,
    el: HTMLElement,
    p: Page,
    tb: TextBox,
    mode: "move" | "resize"
  ) {
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const sx = e.clientX;
      const sy = e.clientY;
      const ow = tb.w;
      const boxes = this.groupOf(p, tb);
      const from = boxes.map((b) => [b.x, b.y]);
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - sx) / this.scale;
        const dy = (ev.clientY - sy) / this.scale;
        if (mode === "move") {
          boxes.forEach((b, i) => {
            b.x = Math.round(from[i][0] + dx);
            b.y = Math.round(from[i][1] + dy);
            this.placeTextEl(b);
          });
        } else {
          tb.w = Math.max(60, Math.round(ow + dx));
          el.style.width = tb.w + "px";
        }
      };
      const up = (ev: PointerEvent) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        try {
          handle.releasePointerCapture(ev.pointerId);
        } catch {
          /* ignore */
        }
        if (mode === "move") this.undoTextMove(p, boxes, tb.x - from[boxes.indexOf(tb)][0], tb.y - from[boxes.indexOf(tb)][1]);
        else if (tb.w !== ow) {
          const nw = tb.w;
          const set = (w: number) => {
            tb.w = w;
            this.refreshTexts(p);
          };
          this.pushUndo({ page: p, undo: () => set(ow), do: () => set(nw) });
          this.markDirty();
        }
        this.placeTextBar();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
  private createTextBoxAt(x: number, y: number) {
    const p = this.pageRef;
    if (!p) return;
    this.sweepEmptyTexts();
    if (!p.texts) p.texts = [];
    const pw = p.w || PAGE_PX.a4.w;
    const w = Math.min(Math.round(pw * 0.6), 760);
    const box: TextBox = {
      id: uid(),
      x: Math.round(Math.max(0, Math.min(x, pw - 80))),
      y: Math.round(Math.max(0, y)),
      w,
      size: this.textSize,
      color: this.color,
      text: "",
      serif: true,
    };
    p.texts.push(box);
    this.pushUndo({
      page: p,
      undo: () => {
        const i = p.texts.indexOf(box);
        if (i >= 0) p.texts.splice(i, 1);
        this.renderTextLayer(p);
      },
      do: () => {
        p.texts.push(box);
        this.renderTextLayer(p);
      },
    });
    this.textMade.set(box, this.undoStack[this.undoStack.length - 1]);
    this.renderTextLayer(p);
    this.markDirty();
    // at once (iOS only opens its keyboard then), and again if that was lost
    this.editText(box);
    window.setTimeout(() => {
      if (this.tool === "text" && !this.typingIn()) this.editText(box);
    }, 0);
  }
  // Empty text boxes (a stray tap with the Text tool) are tidied away when
  // you make another box, pick another tool or change page, never on a mere
  // focus change (BOOX drops focus for a moment as its keyboard opens).
  // keepFocused: a re-render (which a keyboard opening can cause) keeps the
  // box being typed in
  private sweepEmptyTexts(keepFocused = false) {
    const focused = keepFocused ? this.uiDoc.activeElement : null;
    const gone = new Set<UndoCmd>();
    for (const p of this.nb.pages) {
      const texts = p.texts;
      if (!texts?.length) continue;
      let hit = false;
      for (let i = texts.length - 1; i >= 0; i--) {
        const tb = texts[i];
        if (tb.link || (tb.text || "").trim()) continue;
        const el = this.textEls.get(tb);
        if (el && focused && el.contains(focused)) continue;
        texts.splice(i, 1);
        const made = this.textMade.get(tb);
        if (made) gone.add(made);
        hit = true;
      }
      if (hit) {
        this.refreshTexts(p);
        this.markDirty();
      }
    }
    if (gone.size) {
      // the steps that made them have nothing left to undo
      this.undoStack = this.undoStack.filter((c) => !gone.has(c));
      this.redoStack = this.redoStack.filter((c) => !gone.has(c));
    }
  }
  // (a verse goes with its reference; the reference can go alone)
  private deleteTextBox(p: Page, tb: TextBox) {
    const list = p.texts || [];
    if (!list.includes(tb)) return;
    const gone = tb.link ? [tb] : this.groupOf(p, tb);
    const before = list.slice();
    const after = list.filter((t) => !gone.includes(t));
    const set = (v: TextBox[]) => {
      p.texts = v.slice();
      this.renderTextLayer(p);
    };
    this.pushUndo({ page: p, undo: () => set(before), do: () => set(after) });
    set(after);
    this.renderClipLayer(p);
    this.markDirty();
  }

  // ---- links ----------------------------------------------------------------
  // A note was made, renamed or deleted (here, in another view of this
  // notebook, anywhere): links to it stop or start looking unresolved.
  private linkStateTimer: number | null = null;
  private watchLinkTargets() {
    const kick = () => {
      if (this.linkStateTimer != null) window.clearTimeout(this.linkStateTimer);
      this.linkStateTimer = window.setTimeout(() => {
        this.linkStateTimer = null;
        this.updateLinkStates();
      }, 300);
    };
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", kick));
      this.registerEvent(this.app.vault.on("delete", kick));
      this.registerEvent(this.app.vault.on("rename", kick));
    });
  }
  private updateLinkStates() {
    const p = this.pageRef;
    if (!p) return;
    // link chips: just their look (a text box being edited is left alone)
    for (const tb of p.texts || []) {
      if (!tb.link) continue;
      this.textEls.get(tb)?.querySelector(".ip-linkchip")?.toggleClass("is-unresolved", this.linkUnresolved(tb.link));
    }
    // tag / link pills of selections
    if (this.clipLayer?.querySelector(".ip-linkpill")) this.renderClipLayer(p);
  }
  // A link to a note that doesn't exist (yet): opening it creates the note.
  private linkUnresolved(target: string): boolean {
    if (!target || target.startsWith("#p=") || /^https?:\/\//i.test(target)) return false;
    const path = target.split("#")[0].split("|")[0];
    return !!path && !this.app.metadataCache.getFirstLinkpathDest(path, this.file?.path ?? "");
  }
  private openLink(target: string) {
    if (target.startsWith("#p=")) {
      this.pendingJump = { pageId: target.slice(3) };
      void this.applyPendingJump();
      return;
    }
    if (/^https?:\/\//i.test(target)) {
      window.open(target, "_blank");
      return;
    }
    // a note that doesn't exist yet is made, as in Obsidian (in the folder
    // set for new notes); the vault watcher above then updates the chips
    void this.app.workspace.openLinkText(target, this.file?.path ?? "", true);
  }
  private renderLinkBox(p: Page, tb: TextBox, layer: HTMLElement) {
    const el = layer.createDiv({ cls: "ip-text ip-linkbox" });
    this.textEls.set(tb, el);
    el.style.left = tb.x + "px";
    el.style.top = tb.y + "px";
    const chip = el.createDiv({ cls: "ip-linkchip" });
    chip.style.fontSize = tb.size + "px";
    chip.setText("🔗 " + (tb.text || tb.link));
    // a note that doesn't exist yet: faded, as Obsidian shows such links
    chip.toggleClass("is-unresolved", this.linkUnresolved(tb.link));
    chip.onclick = (e) => {
      e.stopPropagation();
      if (this.tool === "text") return; // in edit mode, its bar opens it
      this.openLink(tb.link);
    };
    const bar = el.createDiv({ cls: "ip-text-bar" });
    const move = bar.createSpan({ cls: "ip-th ip-move", text: "✥" });
    const open = bar.createSpan({ cls: "ip-th", text: "Open" });
    const del = bar.createSpan({ cls: "ip-th ip-del", text: "✕", attr: { "aria-label": "Delete this link" } });
    open.onclick = () => this.openLink(tb.link);
    del.onclick = () => this.deleteTextBox(p, tb);
    this.boxPress(el, p, tb);
    this.attachBoxDrag(move, el, p, tb, "move");
  }
  private async insertLinkFlow() {
    const target = await this.pickLink("Insert a link to…");
    if (target) this.addLinkBox(target, this.linkText(target));
  }
  private addLinkBox(target: string, label?: string) {
    const p = this.pageInView();
    if (!p) return;
    this.addNewText(p, {
      id: uid(),
      x: 0,
      y: 0,
      w: 320,
      size: Math.max(22, Math.round(this.textSize * 0.7)),
      color: "#1f61c4",
      text: label || target,
      link: target,
      serif: false,
    });
    new Notice("Link added: drag it to its place, tap beside it when done. With a pen tool, a tap opens it.");
  }
  // One new box, in a free place in sight, held by the Hand tool.
  private addNewText(p: Page, box: TextBox) {
    this.addTexts(p, [box]);
    const r = this.textRect(box);
    [box.x, box.y] = this.spotFor(p, r[2] - r[0], r[3] - r[1], [box]);
    this.placeTextEl(box);
    this.holdNew({ texts: [box] });
  }
  private insertDateStamp() {
    const p = this.pageInView();
    if (!p) return;
    const text = new Date().toLocaleDateString(undefined, {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    this.addNewText(p, { id: uid(), x: 0, y: 0, w: 360, size: this.textSize, color: this.color, text, serif: true });
  }

  // ---- handwriting to text (step 16) -------------------------------------------
  // Recognition is online (Google or MyScript): ask before the first use.
  private ocrAllowed(then: () => void) {
    if (this.plugin.settings.onlineOCR) return then();
    new ConfirmModal(
      this.app,
      "Turn on handwriting recognition?",
      `To read handwriting, InkPages sends the pen strokes (their points, not a picture of the page) to ${recognizerName()}'s ` +
        "handwriting recognizer over the internet. You can turn it off again, or change recognizer, in Settings → InkPages.",
      "Turn on",
      () =>
        void (async () => {
          this.plugin.settings.onlineOCR = true;
          await this.plugin.saveSettings();
          then();
        })()
    ).open();
  }
  private ocrLang() {
    return this.plugin.settings.ocrLang || "en";
  }
  private addTextBoxAt(p: Page, x: number, y: number, w: number, text: string) {
    if (!p.texts) p.texts = [];
    const box: TextBox = { id: uid(), x: Math.round(x), y: Math.round(y), w: Math.round(w), size: this.textSize, color: this.color, text, serif: true };
    p.texts.push(box);
    this.pushUndo({
      page: p,
      undo: () => {
        const i = p.texts.indexOf(box);
        if (i >= 0) p.texts.splice(i, 1);
        this.renderTextLayer(p);
      },
      do: () => {
        p.texts.push(box);
        this.renderTextLayer(p);
      },
    });
    this.renderTextLayer(p);
    this.markDirty();
    return box;
  }
  // Lasso selection → text: copy it, or put it on the page as a text box
  // (beside the handwriting, or in its place).
  selectionToTextFlow() {
    const p = this.pageRef;
    const strokes = writingStrokes(this.selection);
    if (!p || !strokes.length) {
      new Notice("Select some handwriting first (pen strokes).");
      return;
    }
    this.ocrAllowed(() => void (async () => {
      new Notice("Reading the handwriting…");
      let text: string;
      try {
        text = await recognizeStrokes(strokes, this.ocrLang());
      } catch (e) {
        new Notice("Could not read it: " + errText(e));
        return;
      }
      if (!text) {
        new Notice("No text found in the selection.");
        return;
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const st of strokes)
        for (const q of st.points) {
          x0 = Math.min(x0, q[0]);
          y0 = Math.min(y0, q[1]);
          x1 = Math.max(x1, q[0]);
          y1 = Math.max(y1, q[1]);
        }
      const w = Math.max(240, x1 - x0);
      // the notebook's own note (Notebook.md next to Notebook.ink)
      const mdName = (this.companionPath() || "").split("/").pop() || "";
      const st = this.plugin.settings;
      const toNote = async (t: string, opt: boolean) => {
        if (opt && mdName) await this.addTextToIndexNote(p, t);
      };
      new OcrResultModal(
        this.app,
        "Handwriting to text",
        text,
        "Check the text; you can correct it here.",
        [
          {
            label: "Copy",
            run: (t, opt) => {
              void this.copyText(t, "Text");
              void toNote(t, opt);
            },
          },
          {
            label: "Add as text box",
            run: (t, opt) => {
              this.clearSelection();
              this.addTextBoxAt(p, x0, y1 + 16, w, t);
              void toNote(t, opt);
            },
          },
          {
            label: "Replace handwriting",
            cta: true,
            run: (t, opt) => {
              this.deleteSelection();
              this.clearSelection();
              this.addTextBoxAt(p, x0, y0, w, t);
              void toNote(t, opt);
            },
          },
        ],
        mdName
          ? {
              label: `Also add the text to ${mdName}`,
              checked: st.ocrToNote === true,
              save: (v) => {
                st.ocrToNote = v;
                void this.plugin.saveSettings();
              },
            }
          : undefined
      ).open();
    })());
  }
  // Add recognised text to the end of the notebook's note (Notebook.md),
  // with a link back to the page it was read from. The note's generated
  // index block is left alone (and leaves this text alone).
  private async addTextToIndexNote(p: Page, text: string) {
    const body = text.trim();
    if (!body || !this.file) return;
    try {
      const f = await this.getCompanionFile(true);
      if (!f) return;
      const idx = this.nb.pages.indexOf(p);
      const back = `${this.inkLinkText(f.path)}#p=${p.id}`;
      await appendToNote(this.app, f, `${body}\n\n— from [[${back}|${this.file.basename} p.${idx + 1}]]`);
      await this.syncIndexNow();
      new Notice(`Added to ${f.basename}.md.`);
    } catch (e) {
      new Notice(`Could not add it to the note: ${errText(e)}`);
    }
  }
  // Read a page's handwriting and keep it with the page (searchable).
  private async readPage(p: Page): Promise<string> {
    const text = await recognizeStrokes(p.strokes, this.ocrLang());
    p.ocr = { text, sig: ocrSig(p.strokes), lang: this.ocrLang(), at: new Date().toISOString() };
    return text;
  }
  pageToText(i = this.current) {
    const p = this.nb.pages[i];
    if (!p) return;
    if (!pageHasWriting(p)) {
      new Notice("There is no handwriting on this page.");
      return;
    }
    this.ocrAllowed(() => void (async () => {
      let text = p.ocr && !pageOcrStale(p) ? p.ocr.text : null;
      if (text === null) {
        new Notice(`Reading page ${i + 1}…`);
        try {
          text = await this.readPage(p);
        } catch (e) {
          new Notice("Could not read the page: " + errText(e));
          return;
        }
        this.markDirty();
      }
      new OcrResultModal(
        this.app,
        `Page ${i + 1} as text`,
        text,
        "Kept with the page: Search (in Pages) and the index note find it. Correct it here if needed.",
        [
          { label: "Copy", run: (t) => void this.copyText(t, "Text") },
          {
            label: "Save",
            cta: true,
            run: (t) => {
              if (p.ocr) p.ocr.text = t.trim();
              this.markDirty();
            },
          },
        ]
      ).open();
    })());
  }
  // Every page whose handwriting changed since it was last read.
  notebookToText() {
    const todo = this.nb.pages.filter((p) => pageHasWriting(p) && pageOcrStale(p));
    if (!todo.length) {
      new Notice("All handwriting in this notebook is already read.");
      return;
    }
    this.ocrAllowed(() => void (async () => {
      const note = new Notice(`Reading handwriting: 0 / ${todo.length} pages…`, 0);
      let ok = 0, failed = 0;
      for (const p of todo) {
        try {
          await this.readPage(p);
          ok++;
        } catch {
          failed++;
          if (failed >= 2 && !ok) break; // offline: stop early
        }
        note.setMessage?.(`Reading handwriting: ${ok + failed} / ${todo.length} pages…`);
      }
      note.hide?.();
      this.markDirty();
      new Notice(failed ? `Read ${ok} page(s); ${failed} failed (offline?).` : `Read ${ok} page(s). Search finds them now.`);
    })());
  }
  // Settings → "Read handwriting automatically": a page is read again a little
  // while after you stop writing on it.
  private autoReads() {
    const st = this.plugin.settings;
    return st.onlineOCR && st.autoOcr && !this.plugin.batterySaver;
  }
  private autoOcrTimer = 0;
  private autoOcrBusy = false;
  private scheduleAutoOcr() {
    window.clearTimeout(this.autoOcrTimer);
    if (!this.autoReads()) return;
    const p = this.pageRef;
    if (!p) return;
    this.autoOcrTimer = window.setTimeout(() => void (async () => {
      if (!this.autoReads()) return; // switched off meanwhile
      if (this.autoOcrBusy || this.activePointerId !== null) return this.scheduleAutoOcr();
      if (!pageHasWriting(p) || !pageOcrStale(p)) return;
      this.autoOcrBusy = true;
      try {
        await this.readPage(p);
        this.inkUnchanged = true;
        try {
          this.markDirty();
        } finally {
          this.inkUnchanged = false;
        }
      } catch {
        /* offline: try again after the next change */
      } finally {
        this.autoOcrBusy = false;
      }
    })(), this.autoOcrDelay);
  }
  autoOcrDelay = 8000;

  // ---- images / attachments -------------------------------------------------
  private renderImageLayer(p: Page, into?: HTMLElement) {
    const layer = into ?? this.slotOf(p)?.imageLayer;
    if (!layer) return; // (not on screen)
    layer.empty();
    for (const im of p.images || []) this.renderImageObject(p, im, layer);
    for (const t of p.tables || []) renderTableEl(layer, t, this.tableHost(p), undefined, paperOf(p.bgColor));
  }

  // ---- tables (step 14) -------------------------------------------------------
  private tableHost(p: Page): TableHost {
    const redraw = () => {
      this.renderImageLayer(p);
    };
    return {
      scale: () => this.scale,
      typed: () => this.markDirty(false),
      suggest: (cell: HTMLElement) => void attachSuggest(this.app, cell, () => this.file?.path ?? "", this.verses((typed, nth, it) => void this.verseIntoCell(cell, typed, nth, it), false)),
      changed: (t, before) => {
        const after = JSON.stringify(t);
        const set = (json: string) => {
          const v = JSON.parse(json) as TableObj;
          for (const k of Object.keys(t)) delete (t as unknown as Obj)[k];
          Object.assign(t, v);
          redraw();
        };
        this.pushUndo({ page: p, undo: () => set(before), do: () => set(after) });
        this.markDirty();
      },
      remove: (t) => {
        const list = p.tables || [];
        const i = list.indexOf(t);
        if (i < 0) return;
        list.splice(i, 1);
        redraw();
        this.pushUndo({
          page: p,
          undo: () => {
            (p.tables || (p.tables = [])).splice(i, 0, t);
            redraw();
          },
          do: () => {
            const j = (p.tables || []).indexOf(t);
            if (j >= 0) p.tables.splice(j, 1);
            redraw();
          },
        });
        this.markDirty();
      },
    };
  }
  private insertTableFlow() {
    new TableSizeModal(this.app, (rows, cols) => {
      const p = this.pageInView();
      if (!p) return;
      const t = newTable(0, 0, rows, cols, p.w || PAGE_PX.a4.w);
      const r = this.objRect(t);
      [t.x, t.y] = this.spotFor(p, r[2], r[3]);
      const list = p.tables || (p.tables = []);
      list.push(t);
      this.pushUndo({
        page: p,
        undo: () => {
          const i = (p.tables || []).indexOf(t);
          if (i >= 0) p.tables.splice(i, 1);
          this.renderImageLayer(p);
        },
        do: () => {
          (p.tables || (p.tables = [])).push(t);
          this.renderImageLayer(p);
        },
      });
      this.setTool("text", this.tool === "text" ? null : this.tool);
      this.renderImageLayer(p);
      this.bringIntoView(this.objRect(t));
      this.markDirty();
      // straight to typing in the first cell
      const c = this.imageLayer?.querySelector<HTMLElement>(`.ip-tableobj[data-id="${t.id}"] .ip-tbl-cell`);
      c?.focus();
    }).open();
  }
  private renderImageObject(p: Page, im: ImageObj, layer: HTMLElement) {
    const el = layer.createDiv({ cls: "ip-imgobj" });
    el.dataset.id = im.id;
    el.style.left = im.x + "px";
    el.style.top = im.y + "px";
    el.style.width = im.w + "px";
    el.style.height = im.h + "px";
    // the picture sits in its own clipping box, so a crop hides the cut
    // parts without hiding the bar and handle (which hang outside the box)
    const img = el.createDiv({ cls: "ip-img-clip" }).createEl("img");
    img.draggable = false;
    try {
      img.src = this.app.vault.adapter.getResourcePath(normalizePath(im.path));
    } catch {
      /* ignore */
    }
    this.placeCroppedImg(el, img, im);
    const bar = el.createDiv({ cls: "ip-img-bar" });
    const move = bar.createSpan({ cls: "ip-th ip-move", text: "✥" });
    const crop = bar.createSpan({ cls: "ip-th ip-crop", text: "✂", attr: { "aria-label": "Crop" } });
    crop.onclick = (e) => {
      e.stopPropagation();
      this.cropImageFlow(p, im);
    };
    const del = bar.createSpan({ cls: "ip-th ip-del", text: "✕" });
    const rz = el.createDiv({ cls: "ip-img-resize" });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    del.onclick = () => this.deleteImage(p, im);
    this.attachImageDrag(move, el, p, im, "move");
    this.attachImageDrag(rz, el, p, im, "resize");
  }
  private attachImageDrag(
    handle: HTMLElement,
    el: HTMLElement,
    p: Page,
    im: ImageObj,
    mode: "move" | "resize"
  ) {
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const sx = e.clientX;
      const sy = e.clientY;
      const ox = im.x;
      const oy = im.y;
      const ow = im.w;
      const oh = im.h;
      const was = lookOf(im);
      const aspect = oh / ow || 1;
      const move = (ev: PointerEvent) => {
        const dx = (ev.clientX - sx) / this.scale;
        const dy = (ev.clientY - sy) / this.scale;
        if (mode === "move") {
          im.x = Math.round(ox + dx);
          im.y = Math.round(oy + dy);
          el.style.left = im.x + "px";
          el.style.top = im.y + "px";
        } else {
          const nw = Math.max(40, Math.round(ow + dx));
          im.w = nw;
          im.h = Math.round(nw * aspect);
          el.style.width = im.w + "px";
          el.style.height = im.h + "px";
        }
      };
      const up = (ev: PointerEvent) => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        try {
          handle.releasePointerCapture(ev.pointerId);
        } catch {
          /* ignore */
        }
        if (im.x === ox && im.y === oy && im.w === ow) return;
        const now = lookOf(im);
        const set = (v: ObjLook) => {
          setLook(im, v);
          this.renderImageLayer(p);
        };
        this.pushUndo({ page: p, undo: () => set(was), do: () => set(now) });
        this.markDirty();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
  // A cropped picture: the whole picture scaled so the kept part fills the
  // box, shifted so that part is in it (the box clips the rest).
  private placeCroppedImg(el: HTMLElement, img: HTMLImageElement, im: ImageObj) {
    const c = im.crop;
    el.toggleClass("ip-cropped", !!c);
    if (!c) {
      for (const k of ["width", "height", "left", "top"]) img.style.removeProperty(k);
      return;
    }
    img.style.width = (100 / c.w).toFixed(4) + "%";
    img.style.height = (100 / c.h).toFixed(4) + "%";
    img.style.left = ((-c.x / c.w) * 100).toFixed(4) + "%";
    img.style.top = ((-c.y / c.h) * 100).toFixed(4) + "%";
    // position absolute, no max width, fill: .ip-cropped img (styles.css)
  }
  private cropImageFlow(p: Page, im: ImageObj) {
    let src = "";
    try {
      src = this.app.vault.adapter.getResourcePath(normalizePath(im.path));
    } catch {
      /* ignore */
    }
    new CropModal(this.app, src, im.crop, (c) => {
      if (!c) return;
      const before = { x: im.x, y: im.y, w: im.w, h: im.h, crop: im.crop };
      const whole = c.x === 0 && c.y === 0 && c.w === 1 && c.h === 1;
      const box = recropBox(im, cropOf(im.crop), c);
      const after = { ...box, crop: whole ? undefined : c };
      const set = (v: typeof before) => {
        im.x = v.x;
        im.y = v.y;
        im.w = v.w;
        im.h = v.h;
        if (v.crop) im.crop = v.crop;
        else delete im.crop;
        this.renderImageLayer(p);
      };
      set(after);
      this.pushUndo({ page: p, undo: () => set(before), do: () => set(after) });
      this.markDirty();
    }).open();
  }
  private deleteImage(p: Page, im: ImageObj) {
    const i = (p.images || []).indexOf(im);
    if (i < 0) return;
    p.images.splice(i, 1);
    this.pushUndo({
      page: p,
      undo: () => {
        p.images.splice(i, 0, im);
        this.renderImageLayer(p);
      },
      do: () => {
        const j = p.images.indexOf(im);
        if (j >= 0) p.images.splice(j, 1);
        this.renderImageLayer(p);
      },
    });
    this.renderImageLayer(p);
    this.markDirty();
  }
  // camera: a photo taken now (the camera opens where the device has one;
  // elsewhere it's the usual file picker), made smaller for the vault
  private insertImageFlow(camera = false) {
    const input = createEl("input");
    input.type = "file";
    input.accept = "image/*";
    if (camera) input.setAttribute("capture", "environment");
    input.hide();
    input.addEventListener("change", () => void (async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        new Notice("Adding image…");
        const saved = await this.saveImageToVault(file, camera ? 2000 : 0);
        if (!saved) {
          new Notice("Could not save that image.");
          return;
        }
        const p = this.pageInView();
        if (!p) return;
        if (!p.images) p.images = [];
        const pw = p.w || PAGE_PX.a4.w;
        const natW = saved.w || Math.round(pw * 0.5);
        const natH = saved.h || Math.round(natW * 0.75);
        const boxW = Math.min(Math.round(pw * 0.5), natW);
        const boxH = Math.round(boxW * (natH / natW));
        const [vx, vy] = this.spotFor(p, boxW, boxH);
        const im: ImageObj = {
          id: uid(),
          x: vx,
          y: vy,
          w: boxW,
          h: boxH,
          path: saved.path,
        };
        p.images.push(im);
        this.pushUndo({
          page: p,
          undo: () => {
            const i = p.images.indexOf(im);
            if (i >= 0) p.images.splice(i, 1);
            this.renderImageLayer(p);
          },
          do: () => {
            p.images.push(im);
            this.renderImageLayer(p);
          },
        });
        this.renderImageLayer(p);
        this.markDirty();
        this.holdNew({ objs: [im] });
        new Notice("Image added: drag it to its place, a corner to size it; tap beside it when done.");
      } catch (e) {
        console.error("InkPages: image insert failed", e);
        new Notice("Could not add image — see console.");
      }
    })());
    this.uiDoc.body.appendChild(input);
    input.click();
  }
  // maxSide > 0: a bigger picture is scaled down to that and saved as JPEG
  private async saveImageToVault(
    file: File,
    maxSide = 0
  ): Promise<{ path: string; w: number; h: number } | null> {
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(file);
    const imgEl = await new Promise<HTMLImageElement | null>((res) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = url;
    });
    const natW = imgEl?.naturalWidth || 0;
    const natH = imgEl?.naturalHeight || 0;
    let bytes: ArrayBuffer = buf;
    let ext = (file.name.split(".").pop() || "").toLowerCase();
    let outW = natW,
      outH = natH;
    if (maxSide > 0 && imgEl && Math.max(natW, natH) > maxSide) {
      const k = maxSide / Math.max(natW, natH);
      outW = Math.round(natW * k);
      outH = Math.round(natH * k);
      const c = createEl("canvas");
      c.width = outW;
      c.height = outH;
      c.getContext("2d").drawImage(imgEl, 0, 0, outW, outH);
      const blob: Blob | null = await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.85));
      if (blob) {
        bytes = await blob.arrayBuffer();
        ext = "jpg";
      }
    }
    // pdf-lib can only embed PNG/JPEG, so re-encode anything else to PNG.
    if (ext !== "png" && ext !== "jpg" && ext !== "jpeg") {
      if (imgEl) {
        const c = createEl("canvas");
        c.width = natW || 800;
        c.height = natH || 600;
        c.getContext("2d").drawImage(imgEl, 0, 0);
        const blob: Blob | null = await new Promise((res) =>
          c.toBlob((b) => res(b), "image/png")
        );
        if (blob) bytes = await blob.arrayBuffer();
      }
      ext = "png";
    }
    URL.revokeObjectURL(url);
    const folder = this.file?.parent?.path ?? "";
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, "0");
    const photo = `Photo ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}`;
    const rawBase = ((maxSide > 0 ? photo : "") || file.name.replace(/\.[^.]+$/, "") || "image").replace(
      /[\\/:*?"<>|]/g,
      "_"
    );
    const path = await this.uniqueVaultPath(
      (folder ? folder + "/" : "") + rawBase,
      ext
    );
    await this.app.vault.createBinary(path, bytes);
    return { path, w: outW, h: outH };
  }
  private async uniqueVaultPath(base: string, ext: string): Promise<string> {
    let p = normalizePath(`${base}.${ext}`);
    let n = 2;
    while (await this.app.vault.adapter.exists(p)) {
      p = normalizePath(`${base} ${n}.${ext}`);
      n++;
    }
    return p;
  }
  private async readVaultBinary(path: string): Promise<ArrayBuffer | null> {
    try {
      const np = normalizePath(path);
      if (await this.app.vault.adapter.exists(np))
        return await this.app.vault.adapter.readBinary(np);
    } catch {
      /* ignore */
    }
    return null;
  }

  // ---- layers -----------------------------------------------------------------
  private activeLayer(p: Page): Layer {
    const ls = pageLayers(p);
    const id = this.activeLayerOf.get(p);
    // default: the top layer you can write on
    return (
      ls.find((l) => l.id === id) ||
      [...ls].reverse().find((l) => !l.hidden && !l.locked) ||
      ls[ls.length - 1]
    );
  }
  // With more than one layer, the eraser and lasso only touch strokes on the
  // layer you're working on (and not when it's locked or hidden).
  private canEdit(s: Stroke) {
    const p = this.pageRef;
    if (!p || !p.layers || p.layers.length < 2) return true;
    const l = this.activeLayer(p);
    return !l.locked && !l.hidden && layerIdOf(s) === l.id;
  }
  private updateLayerBadge() {
    const b = this.layersBtn;
    const p = this.pageRef;
    if (!b || !p) return;
    const ls = pageLayers(p);
    const badge = b.querySelector<HTMLElement>(".ip-sidebtn-badge");
    const multi = ls.length > 1;
    const l = this.activeLayer(p);
    if (badge) {
      badge.style.display = multi ? "" : "none";
      badge.setText(String(ls.indexOf(l) + 1));
    }
    b.setAttr("aria-label", multi ? `Layers (working on ${l.name})` : "Layers");
  }
  private toggleLayers() {
    if (this.layersEl) this.closeLayers();
    else this.openLayers();
  }
  private layersDoc: Document | null = null;
  private closeLayers() {
    this.layersEl?.remove();
    this.layersEl = null;
    this.layersBtn?.removeClass("ip-active");
    this.layersDoc?.removeEventListener("pointerdown", this.layersOutside, true);
    this.layersDoc = null;
  }
  private openLayers() {
    this.closeLayers();
    const el = this.contentEl.createDiv({ cls: "ip-layers" });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.layersEl = el;
    this.layersBtn?.addClass("ip-active");
    const b = this.layersBtn?.getBoundingClientRect();
    const r = this.contentEl.getBoundingClientRect();
    if (b) {
      el.style.left = Math.round(b.right - r.left + 8) + "px";
      el.style.top = Math.max(8, Math.round(b.top - r.top - 40)) + "px";
    }
    this.layersDoc = this.uiDoc;
    this.layersDoc.addEventListener("pointerdown", this.layersOutside, true);
    this.renderLayers();
  }
  private layersChanged(p: Page, redraw = true) {
    tidyLayers(p);
    sortStrokes(p);
    this.touchPage(p);
    if (redraw) {
      this.clearSelection();
      this.redrawInk(p);
    }
    this.markDirty();
    this.updateLayerBadge();
    if (this.layersEl) this.renderLayers();
  }
  private renderLayers() {
    const el = this.layersEl;
    const p = this.pageRef;
    if (!el || !p) return;
    el.empty();
    const head = el.createDiv({ cls: "ip-layers-head" });
    head.createSpan({ cls: "ip-layers-title", text: `Layers · page ${this.current + 1}` });
    const x = head.createEl("button", { cls: "ip-layers-x" });
    setIcon(x, "x");
    x.setAttr("aria-label", "Close");
    x.onclick = () => this.closeLayers();
    const ls = pageLayers(p);
    const active = this.activeLayer(p);
    const counts = new Map<string, number>();
    for (const s of p.strokes) counts.set(layerIdOf(s), (counts.get(layerIdOf(s)) || 0) + 1);
    const list = el.createDiv({ cls: "ip-layers-list" });
    // top layer first, like a stack of sheets
    for (let k = ls.length - 1; k >= 0; k--) {
      const l = ls[k];
      const row = list.createDiv({ cls: "ip-layer-row" });
      if (l === active) row.addClass("ip-active");
      const eye = row.createEl("button", { cls: "ip-layer-ic" });
      setIcon(eye, l.hidden ? "eye-off" : "eye");
      eye.setAttr("aria-label", l.hidden ? `Show ${l.name}` : `Hide ${l.name}`);
      eye.onclick = () => {
        const real = this.ensurePageLayers(p).find((y) => y.id === l.id);
        real.hidden = !real.hidden || undefined;
        this.layersChanged(p);
      };
      const lock = row.createEl("button", { cls: "ip-layer-ic" });
      setIcon(lock, l.locked ? "lock" : "unlock");
      lock.setAttr("aria-label", l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`);
      lock.onclick = () => {
        const real = this.ensurePageLayers(p).find((y) => y.id === l.id);
        real.locked = !real.locked || undefined;
        this.layersChanged(p, false);
      };
      const name = row.createEl("button", { cls: "ip-layer-name" });
      name.createSpan({ text: l.name });
      name.createSpan({ cls: "ip-layer-count", text: String(counts.get(l.id) || 0) });
      name.onclick = () => {
        this.activeLayerOf.set(p, l.id);
        this.clearSelection();
        this.updateLayerBadge();
        this.renderLayers();
      };
      const more = row.createEl("button", { cls: "ip-layer-ic" });
      setIcon(more, "more-vertical");
      more.setAttr("aria-label", `${l.name} options`);
      more.onclick = (e) => this.layerMenu(e, p, l.id);
    }
    const add = el.createEl("button", { cls: "ip-layers-add" });
    setIcon(add.createSpan({ cls: "ip-layers-add-ic" }), "plus");
    add.createSpan({ text: "New layer" });
    add.onclick = () => {
      const l = newLayer(p);
      this.activeLayerOf.set(p, l.id);
      this.layersChanged(p, false);
    };
    el.createDiv({
      cls: "ip-layers-note",
      text: "You write, erase and select on the highlighted layer. Text boxes and images aren't on layers.",
    });
  }
  private ensurePageLayers(p: Page): Layer[] {
    if (!p.layers || !p.layers.length) p.layers = [{ id: BASE_LAYER, name: "Layer 1" }];
    return p.layers;
  }
  private layerMenu(e: MouseEvent, p: Page, id: string) {
    const ls = pageLayers(p);
    const k = ls.findIndex((l) => l.id === id);
    const l = ls[k];
    const m = new Menu();
    m.addItem((i) =>
      i
        .setTitle("Rename…")
        .setIcon("pencil")
        .onClick(() =>
          new TextPrompt(this.app, "Layer name", l.name, "Layer name", (t) => {
            if (!t) return;
            this.ensurePageLayers(p)[k].name = t;
            this.layersChanged(p, false);
          }).open()
        )
    );
    if (k < ls.length - 1)
      m.addItem((i) => i.setTitle("Move up").setIcon("arrow-up").onClick(() => this.moveLayer(p, k, k + 1)));
    if (k > 0) m.addItem((i) => i.setTitle("Move down").setIcon("arrow-down").onClick(() => this.moveLayer(p, k, k - 1)));
    if (k > 0)
      m.addItem((i) =>
        i.setTitle(`Merge into "${ls[k - 1].name}"`).setIcon("merge").onClick(() => this.mergeLayerDown(p, k))
      );
    if (ls.length > 1) {
      m.addSeparator();
      m.addItem((i) =>
        i.setTitle("Delete layer…").setIcon("trash-2").onClick(() => {
          const n = p.strokes.filter((s) => layerIdOf(s) === id).length;
          new ConfirmModal(
            this.app,
            `Delete "${l.name}"?`,
            n ? `Its ${n} stroke${n === 1 ? "" : "s"} are deleted too. Undo brings them back.` : "The layer is empty.",
            "Delete",
            () => this.deleteLayer(p, k)
          ).open();
        })
      );
    }
    m.showAtMouseEvent(e);
  }
  private moveLayer(p: Page, from: number, to: number) {
    this.layerEdit(p, () => {
      const ls = this.ensurePageLayers(p);
      const [l] = ls.splice(from, 1);
      ls.splice(to, 0, l);
    });
  }
  // Undoable layer edits: snapshot the layer list and the strokes' layers.
  private layerSnapshot(p: Page): LayerSnap {
    return {
      layers: p.layers ? p.layers.map((l) => ({ ...l })) : undefined,
      strokes: p.strokes.slice(),
      ids: p.strokes.map((s) => s.layer),
    };
  }
  private restoreLayers(p: Page, snap: LayerSnap) {
    p.layers = snap.layers ? snap.layers.map((l) => ({ ...l })) : undefined;
    if (!p.layers) delete p.layers;
    p.strokes.splice(0, p.strokes.length, ...snap.strokes);
    snap.strokes.forEach((s, i) => {
      if (snap.ids[i]) s.layer = snap.ids[i];
      else delete s.layer;
    });
  }
  private layerEdit(p: Page, change: () => void) {
    const before = this.layerSnapshot(p);
    change();
    tidyLayers(p);
    sortStrokes(p);
    const after = this.layerSnapshot(p);
    this.pushUndo({ page: p, undo: () => this.restoreLayers(p, before), do: () => this.restoreLayers(p, after) });
    this.layersChanged(p);
  }
  private mergeLayerDown(p: Page, k: number) {
    this.layerEdit(p, () => {
      const ls = this.ensurePageLayers(p);
      const top = ls[k],
        below = ls[k - 1];
      for (const s of p.strokes)
        if (layerIdOf(s) === top.id) {
          if (below.id === BASE_LAYER) delete s.layer;
          else s.layer = below.id;
        }
      ls.splice(k, 1);
      this.activeLayerOf.set(p, below.id);
    });
  }
  private deleteLayer(p: Page, k: number) {
    this.layerEdit(p, () => {
      const ls = this.ensurePageLayers(p);
      const gone = ls[k];
      for (let i = p.strokes.length - 1; i >= 0; i--) if (layerIdOf(p.strokes[i]) === gone.id) p.strokes.splice(i, 1);
      ls.splice(k, 1);
      if (this.activeLayerOf.get(p) === gone.id) this.activeLayerOf.delete(p);
    });
  }

  // ---- words on PDF pages: pick, look up, copy, highlight -----------------------
  private slotAtClient(cx: number, cy: number): Slot | null {
    for (const sl of this.slots) {
      const r = sl.live.getBoundingClientRect();
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return sl;
    }
    return null;
  }
  private toSlotPage(sl: Slot, cx: number, cy: number): [number, number] {
    const r = sl.live.getBoundingClientRect();
    return [(cx - r.left) * (sl.live.width / r.width), (cy - r.top) * (sl.live.height / r.height)];
  }
  private async pageWords(p: Page): Promise<PdfWord[]> {
    const n = p.pdfPage;
    if (!n) return [];
    const hit = this.pdfWordsCache.get(n);
    if (hit) return hit;
    const doc = await this.ensureSourceDoc();
    if (!doc) return [];
    try {
      const { pdfPageWords } = await import("./pdftext");
      const w = await withTimeout(pdfPageWords(doc, n, p.w || PAGE_PX.a4.w), 15000, "reading the page's text timed out");
      if (this.pdfWordsCache.size > 40) this.pdfWordsCache.delete(this.pdfWordsCache.keys().next().value as number);
      this.pdfWordsCache.set(n, w);
      return w;
    } catch (e) {
      console.warn("InkPages: could not read the PDF page's text", e);
      return [];
    }
  }
  // Start the press-and-hold clock (pen in the select tool, or a finger).
  private armWordHold(x: number, y: number, cx: number, cy: number, touch: boolean) {
    this.disarmWordHold();
    const p = this.pageRef;
    if (!p) return;
    // read the text now, so it's ready when the hold completes
    void this.pageWords(touch ? this.slotAtClient(cx, cy)?.page ?? p : p);
    const timer = window.setTimeout(() => void this.wordHoldFired(), 500);
    this.wordHold = { timer, x, y, cx, cy, touch };
  }
  private disarmWordHold() {
    if (this.wordHold) window.clearTimeout(this.wordHold.timer);
    this.wordHold = null;
  }
  private async wordHoldFired() {
    const h = this.wordHold;
    this.wordHold = null;
    if (!h) return;
    let p = this.pageRef;
    if (h.touch) {
      // only while one finger is still down where it started
      if (this.touch.size !== 1) return;
      const sl = this.slotAtClient(h.cx, h.cy);
      if (!sl) return;
      if (sl !== this.slots.find((x) => x.page === this.pageRef)) this.activateSlot(sl);
      p = sl.page;
    } else if (!this.lasso) return;
    if (!p) return;
    const words = await this.pageWords(p);
    const i = wordAt(words, h.x, h.y);
    if (h.touch ? this.touch.size !== 1 : !this.lasso) return; // let go meanwhile
    if (i < 0) {
      if (!words.length) new Notice("This PDF page has no selectable text (it may be a scan).");
      return;
    }
    // it's a word pick, not a loop / a pan
    this.lasso = null;
    if (h.touch) {
      if (this.swipe) this.swipe.ok = false;
      this.panPrev = null;
    }
    this.wordSel = { page: p, words, anchor: i, a: i, b: i };
    this.wordDrag = true;
    this.drawSelChrome();
  }
  private extendWordSel(x: number, y: number) {
    const ws = this.wordSel;
    if (!ws) return;
    const i = wordAt(ws.words, x, y, 60);
    if (i < 0) return;
    ws.a = Math.min(ws.anchor, i);
    ws.b = Math.max(ws.anchor, i);
    this.drawSelChrome();
  }
  private async wordsInLoop(p: Page, poly: number[][]) {
    const words = await this.pageWords(p);
    let a = -1;
    let b = -1;
    words.forEach((w, i) => {
      if (this.pointInPoly(poly, (w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2)) {
        if (a < 0) a = i;
        b = i;
      }
    });
    if (a < 0 || this.pageRef !== p || this.hasSel()) {
      if (a < 0) new Notice("Nothing selected — loop around some strokes, text or printed words.");
      return;
    }
    this.wordSel = { page: p, words, anchor: a, a, b };
    this.drawSelChrome();
    this.showWordBar();
  }
  private paintWordSel(ctx: CanvasRenderingContext2D) {
    const ws = this.wordSel;
    if (!ws || ws.page !== this.pageRef) return;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
    ctx.strokeStyle = CHROME;
    ctx.lineWidth = 2 / this.scale;
    for (const b of lineBoxes(ws.words, ws.a, ws.b)) {
      ctx.fillRect(b[0] - 2, b[1] - 2, b[2] - b[0] + 4, b[3] - b[1] + 4);
      // underline: shows on e-ink even where grey is faint
      ctx.beginPath();
      ctx.moveTo(b[0] - 2, b[3] + 3);
      ctx.lineTo(b[2] + 2, b[3] + 3);
      ctx.stroke();
    }
    ctx.restore();
  }
  selectedPdfText(): string {
    const ws = this.wordSel;
    return ws ? wordsText(ws.words, ws.a, ws.b) : "";
  }
  private clearWordSel(redraw = false) {
    this.wordDrag = false;
    this.disarmWordHold();
    this.wordBarEl?.remove();
    this.wordBarEl = undefined;
    if (!this.wordSel) return;
    this.wordSel = null;
    if (redraw) this.drawSelChrome();
  }
  private showWordBar() {
    const ws = this.wordSel;
    if (!ws) return;
    this.wordBarEl?.remove();
    const bar = this.stageEl.createDiv({ cls: "ip-selbar ip-wordbar" });
    this.wordBarEl = bar;
    const btn = (label: string, aria: string, fn: () => void) => {
      const b = bar.createEl("button", { text: label, attr: { "aria-label": aria } });
      b.onclick = (e) => {
        e.stopPropagation();
        fn();
      };
    };
    btn("Define", "Look up the meaning", () => this.defineSelection());
    btn("Copy", "Copy the text", () => {
      void this.copyText(this.selectedPdfText(), "Text");
      this.clearWordSel(true);
    });
    btn("Highlight", "Highlight it", () => this.highlightWordSel());
    btn("# Tag", "Tag these words", () => void this.clipWordSel("tag"));
    btn("🔗 Link", "Link these words to a note", () => void this.clipWordSel("link"));
    btn("✕", "Close", () => this.clearWordSel(true));
    this.placeWordBar();
  }
  private placeWordBar() {
    const bar = this.wordBarEl;
    const ws = this.wordSel;
    const live = this.liveCanvas;
    if (!bar || !ws || !live) return;
    const boxes = lineBoxes(ws.words, ws.a, ws.b);
    if (!boxes.length) return;
    const lr = live.getBoundingClientRect();
    const sr = this.stageEl.getBoundingClientRect();
    const k = lr.width / live.width;
    const x0 = lr.left - sr.left + Math.min(...boxes.map((b) => b[0])) * k;
    const x1 = lr.left - sr.left + Math.max(...boxes.map((b) => b[2])) * k;
    const y0 = lr.top - sr.top + Math.min(...boxes.map((b) => b[1])) * k;
    const y1 = lr.top - sr.top + Math.max(...boxes.map((b) => b[3])) * k;
    const W = sr.width, H = sr.height;
    const bw = bar.offsetWidth || 300, bh = bar.offsetHeight || 44;
    // above the words (the finger / hand is usually below), else below
    let top = y0 - 14 - bh;
    if (top < 8) top = y1 + 14;
    if (top + bh > H - 8) top = H - bh - 8;
    bar.style.left = Math.round(Math.max(8, Math.min(W - bw - 8, (x0 + x1) / 2 - bw / 2))) + "px";
    bar.style.top = Math.round(top) + "px";
  }
  private defineSelection() {
    const text = this.selectedPdfText();
    if (!text) return;
    new DictModal(this.app, text, (s) => void this.copyText(s, "Text"), (w) => this.plugin.lookupWord(w)).open();
  }
  // A marker stroke over each line of the selected words (one undo step).
  private highlightWordSel() {
    const ws = this.wordSel;
    const p = this.pageRef;
    if (!ws || !p || ws.page !== p || !this.wordSelWritable(p)) return;
    this.markWords(p, ws);
    this.clearWordSel();
    this.redrawInk(p);
    this.drawSelChrome();
    this.markDirty();
  }
  private wordSelWritable(p: Page): boolean {
    if (p.layers && p.layers.length > 1) {
      const l = this.activeLayer(p);
      if (l.locked || l.hidden) {
        new Notice(`"${l.name}" is ${l.locked ? "locked" : "hidden"}. Pick another layer, or ${l.locked ? "unlock" : "show"} it, in Layers.`);
        return false;
      }
    }
    return true;
  }
  // The highlight strokes over these words: lines already highlighted (with
  // Highlight, a moment ago) are reused; the rest are added, as one undo step.
  private markWords(p: Page, ws: { words: PdfWord[]; a: number; b: number }): Stroke[] {
    const st = this.plugin.settings;
    const mark = this.presets.find((x) => x.id === st.lastMarkPreset && x.tool === "highlighter") ?? this.presets.find((x) => x.tool === "highlighter");
    const color = mark?.color ?? "#fbc02d";
    const all: Stroke[] = [];
    const added: Stroke[] = [];
    for (const b of lineBoxes(ws.words, ws.a, ws.b)) {
      const h = b[3] - b[1] + 4;
      const ym = (b[1] + b[3]) / 2;
      const xa = b[0] + h / 2 - 2;
      const xb = Math.max(xa, b[2] - h / 2 + 2);
      const had = p.strokes.find(
        (s) =>
          s.tool === "highlighter" &&
          s.kind === "poly" &&
          s.points.length === 2 &&
          Math.abs(s.points[0][1] - ym) < 2 &&
          Math.abs(s.points[0][0] - xa) < 2 &&
          Math.abs(s.points[1][0] - xb) < 2
      );
      if (had) {
        all.push(had);
        continue;
      }
      const s: Stroke = { tool: "highlighter", kind: "poly", color, size: h, points: [[xa, ym, 0.5], [xb, ym, 0.5]] };
      if (p.layers && p.layers.length > 1) {
        const l = this.activeLayer(p);
        if (l.id !== BASE_LAYER) s.layer = l.id;
      }
      added.push(s);
      all.push(s);
    }
    for (const s of added) insertStroke(p, s);
    if (added.length)
      this.pushUndo({
        page: p,
        undo: () => {
          p.strokes = p.strokes.filter((s) => !added.includes(s));
        },
        do: () => added.forEach((s) => insertStroke(p, s)),
      });
    return all;
  }
  // Tag or link the selected words of the PDF: they are highlighted and
  // become a tagged / linked selection, like handwriting (chip on the page,
  // listed in the index note with the words quoted).
  private async clipWordSel(what: "tag" | "link") {
    const ws = this.wordSel;
    const p = this.pageRef;
    if (!ws || !p || ws.page !== p || !this.wordSelWritable(p)) return;
    const quote = this.selectedPdfText();
    if (!quote) return;
    const short = quote.length > 40 ? quote.slice(0, 39) + "…" : quote;
    let tags: string[] = [];
    let note: string | undefined;
    let target: string | null = null;
    if (what === "tag") {
      const r = await editTags(this.app, this.plugin, {
        title: `Tag “${short}”`,
        tags: [],
        withNote: true,
        suggestions: this.notebookTags(),
        removable: false,
      });
      if (!r || !r.tags.length) return;
      tags = r.tags;
      note = r.note;
    } else {
      target = await this.pickLink(`Link “${short}” to…`);
      if (!target) return;
    }
    if (this.pageRef !== p || !this.nb.pages.includes(p)) return;
    const strokes = this.markWords(p, ws);
    // the same words tagged / linked before: add to that selection
    const shared = (strokes[0]?.cid || []).find(
      (id) => strokes.every((s) => s.cid?.includes(id)) && clipStrokes(p, id).length === strokes.length
    );
    let c = shared ? (p.clips || []).find((x) => x.id === shared) : undefined;
    if (!c) {
      c = { id: uid(), tags: [], quote, created: new Date().toISOString() };
      (p.clips ?? (p.clips = [])).push(c);
      for (const s of strokes) (s.cid ?? (s.cid = [])).push(c.id);
    }
    if (tags.length) c.tags = [...new Set([...c.tags, ...tags])];
    if (note) c.note = c.note ? c.note + "\n" + note : note;
    if (target) {
      const ls = c.links ?? (c.links = []);
      if (!ls.includes(target)) ls.push(target);
    }
    new Notice(
      target
        ? `Linked “${short}” to ${this.linkText(target)} — tap 🔗 above it to open.`
        : `Tagged “${short}” ${tags.map((t) => "#" + t).join(" ")} — listed in the index note.`
    );
    if (this.wordSel === ws) this.clearWordSel();
    this.redrawInk(p);
    this.drawSelChrome();
    this.renderClipLayer(p);
    this.markDirty();
    await this.syncIndexNow();
  }

  // ---- lined areas -------------------------------------------------------------
  // Paper on a PDF page: lines over part of the page, or all of it.
  private pdfPaperMenu(evt?: MouseEvent) {
    const m = new Menu();
    m.addItem((i) =>
      i.setTitle("Lines on part of the page… (drag a box)").setIcon("align-justify").onClick(() => this.startAreaPick())
    );
    m.addItem((i) => i.setTitle("Lines on the whole page…").setIcon("rows-3").onClick(() => this.linesWholePage()));
    const pa = this.pageRef?.areas?.length || 0;
    const allA = this.nb.pages.reduce((n, p) => n + (p.areas?.length || 0), 0);
    if (pa)
      m.addItem((i) =>
        i.setTitle(`Remove lines on this page (${pa})`).setIcon("eraser").onClick(() => this.removeAreas(false))
      );
    if (allA > pa)
      m.addItem((i) =>
        i.setTitle(`Remove lines on all pages (${allA})`).setIcon("eraser").onClick(() => this.removeAreas(true))
      );
    if (evt) m.showAtMouseEvent(evt);
    else m.showAtPosition({ x: 80, y: 200 });
  }
  private linesWholePage() {
    const p = this.pageRef;
    if (!p) return;
    this.clearSelection();
    this.areaPick = { a: [0, 0], b: [p.w, p.h] };
    this.finishAreaPick();
  }
  private startAreaPick() {
    this.clearSelection();
    if (this.tool === "text") this.setTool("pen");
    this.areaPickOn = true;
    new Notice("Drag a box over the part of the page that should get lines.");
  }
  private areaRect(): [number, number, number, number] | null {
    const a = this.areaPick,
      p = this.pageRef;
    if (!a || !p) return null;
    const x0 = Math.max(0, Math.min(a.a[0], a.b[0])),
      y0 = Math.max(0, Math.min(a.a[1], a.b[1]));
    const x1 = Math.min(p.w, Math.max(a.a[0], a.b[0])),
      y1 = Math.min(p.h, Math.max(a.a[1], a.b[1]));
    return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)];
  }
  // The box being dragged (and, from the dialog, a preview of its lines).
  private drawAreaPick(rule?: RuleSpec) {
    const r = this.areaRect();
    if (!this.liveCanvas || !r) return;
    const ctx = this.liveCtx();
    ctx.clearRect(0, 0, this.liveCanvas.width, this.liveCanvas.height);
    if (rule) drawLines(ctx, linesInRect(rule, r[0], r[1], r[2], r[3]));
    ctx.save();
    ctx.strokeStyle = "#1c1c1c";
    ctx.setLineDash([10 / this.scale, 6 / this.scale]);
    ctx.lineWidth = 2 / this.scale;
    ctx.strokeRect(r[0], r[1], r[2], r[3]);
    ctx.restore();
  }
  private finishAreaPick() {
    const r = this.areaRect();
    this.areaPickOn = false;
    if (!r || r[2] < 30 || r[3] < 30) {
      this.areaPick = null;
      this.clearLive();
      new Notice("That box is too small — choose Lined area again and drag a bigger box.");
      return;
    }
    // park the dialog away from the box so its preview stays visible
    const lr = this.liveCanvas?.getBoundingClientRect();
    const midY = lr ? lr.top + ((r[1] + r[3] / 2) / (this.liveCanvas.width / lr.width)) : 0;
    new AreaModal(this.app, {
      h: r[3],
      atTop: midY > window.innerHeight / 2,
      pageNum: this.current + 1,
      pageCount: this.nb.pages.length,
      onPreview: (rule) => this.drawAreaPick(rule),
      onDone: (c) => {
        this.areaPick = null;
        this.clearLive();
        if (c) this.addAreas(c, r);
      },
    }).open();
  }
  private addAreas(c: AreaChoice, r: [number, number, number, number]) {
    const n = this.nb.pages.length;
    const idx =
      c.scope === "page"
        ? [this.current]
        : c.scope === "all"
          ? [...Array(n).keys()]
          : [...Array(c.to - c.from + 1).keys()].map((k) => k + c.from - 1);
    const added: { page: Page; area: LinedArea }[] = [];
    for (const i of idx) {
      const p = this.nb.pages[i];
      if (!p) continue;
      // same place on every page, kept inside pages of another size
      const x = Math.min(r[0], Math.max(0, p.w - 30)),
        y = Math.min(r[1], Math.max(0, p.h - 30));
      const w = Math.min(r[2], p.w - x),
        h = Math.min(r[3], p.h - y);
      if (w < 30 || h < 30) continue;
      const area: LinedArea = { id: uid(), x, y, w, h, rule: { ...c.rule } };
      added.push({ page: p, area });
    }
    if (!added.length) return;
    const apply = (on: boolean) => {
      for (const { page, area } of added) {
        if (on) (page.areas ??= []).push(area);
        else {
          page.areas = (page.areas || []).filter((a) => a !== area);
          if (!page.areas.length) delete page.areas;
        }
        this.touchPage(page);
      }
      void this.renderPage();
    };
    apply(true);
    this.pushUndo({ page: this.nb.pages[this.current], undo: () => apply(false), do: () => apply(true) });
    this.markDirty();
    new Notice(added.length === 1 ? "Lines added." : `Lines added to ${added.length} pages.`);
  }
  private removeAreas(all: boolean) {
    const pages = all ? this.nb.pages : this.pageRef ? [this.pageRef] : [];
    const saved = pages.filter((p) => p.areas?.length).map((p) => ({ page: p, areas: p.areas }));
    if (!saved.length) return;
    const apply = (on: boolean) => {
      for (const s of saved) {
        if (on) s.page.areas = s.areas;
        else delete s.page.areas;
        this.touchPage(s.page);
      }
      void this.renderPage();
    };
    apply(false);
    this.pushUndo({ page: this.nb.pages[this.current], undo: () => apply(true), do: () => apply(false) });
    this.markDirty();
  }

  // ---- pages panel ----------------------------------------------------------
  openSearch() {
    if (!this.panel) return;
    this.panel.open("search");
    this.panelOrder = this.nb.pages.map((p) => p.id).join(",");
    this.pagesBtn?.addClass("ip-active");
  }
  private openBookmarks() {
    if (!this.panel) return;
    this.panel.open("bookmarks");
    this.panelOrder = this.nb.pages.map((p) => p.id).join(",");
    this.pagesBtn?.addClass("ip-active");
  }
  private openOverview() {
    if (!this.panel) return;
    this.panel.toggle();
    this.panelOrder = this.nb.pages.map((p) => p.id).join(",");
    this.pagesBtn?.toggleClass("ip-active", this.panel.isOpen());
  }
  // After a page change: move the highlight, or rebuild if pages were added,
  // removed or reordered.
  private syncPanel() {
    if (!this.panel?.isOpen()) return;
    const order = this.nb.pages.map((p) => p.id).join(",");
    if (order !== this.panelOrder) {
      this.panelOrder = order;
      this.panel.refresh();
    } else this.panel.setCurrent(this.current);
  }
  private panelHost() {
    return {
      app: this.app,
      pages: () => this.nb.pages,
      current: () => this.current,
      thumbUrl: (p: Page, w: number) => {
        this.pruneThumbsOnce();
        return this.thumbUrl(p, w);
      },
      hasPdf: () => !!this.nb.source,
      pdfOutline: () => this.pdfOutline(),
      notebookTags: () => this.nb.tags ?? [],
      go: (i: number) => this.go(i),
      rename: (i: number, title: string) => {
        this.nb.pages[i].title = title || undefined;
        this.markDirty();
      },
      insertAfter: (i: number) => this.insertPageAt(i + 1),
      duplicate: (i: number) => {
        this.current = i;
        this.duplicatePage();
      },
      move: (from: number, to: number) => {
        this.reorderPage(from, to);
        void this.renderPage();
      },
      remove: (i: number) =>
        new ConfirmModal(
          this.app,
          `Delete page ${i + 1}?`,
          "The page and everything written on it are removed from this notebook.",
          "Delete",
          () => this.removePageAt(i)
        ).open(),
      openTag: (t: string) => this.openTagSearch(t),
      toggleBookmark: (i: number) => this.toggleBookmark(i),
      search: (q: string) => this.searchPages(q),
      onClosed: () => this.pagesBtn?.removeClass("ip-active"),
    };
  }
  private touchPage(p: Page) {
    this.pageRev.set(p, (this.pageRev.get(p) || 0) + 1);
  }
  // A signature that stays the same between sessions (the thumbnail store
  // keeps it), recomputed only when the cheap in-session one changes.
  private thumbFp = new WeakMap<Page, { quick: string; sig: string }>();
  private thumbSig(p: Page) {
    const quick = this.thumbQuickSig(p);
    const m = this.thumbFp.get(p);
    if (m && m.quick === quick) return m.sig;
    const sig = [fingerprint(JSON.stringify(p)), this.nb.source?.path ?? "", this.pdfAnnotsShown() ? 1 : 0].join("|");
    this.thumbFp.set(p, { quick, sig });
    return sig;
  }
  private thumbKey(p: Page): string | null {
    return this.file ? `${this.app.vault.getName?.() ?? ""}|${this.file.path}|${p.id}` : null;
  }
  private thumbQuickSig(p: Page) {
    return [
      this.pageRev.get(p) || 0,
      p.kind,
      p.pdfPage ?? "",
      p.template ?? "",
      p.bgImage ?? "",
      p.bgColor ?? "",
      p.w,
      p.h,
      p.rule ? JSON.stringify(p.rule) : "",
      p.strokes.length,
      (p.texts || []).map((t) => t.text.length + "@" + t.x + "," + t.y).join(";"),
      (p.tables || []).map((t) => t.cells.flat().join("").length + "@" + t.x + "," + t.y + "," + t.cols.join("/") + (t.header ? "h" : "")).join(";"),
      this.nb.source?.path ?? "",
    ].join("|");
  }
  private dropThumbs() {
    for (const c of this.thumbCache.values()) URL.revokeObjectURL(c.url);
    this.thumbCache.clear();
    this.dropPdfBg();
  }
  // A thumbnail of the page as it looks (PDF page, template, ink, text) as
  // an image URL; cached until the page changes. JPEG keeps a 300-page
  // notebook's thumbnails to a few MB.
  private async thumbUrl(p: Page, width: number): Promise<string | null> {
    const sig = this.thumbSig(p);
    const hit = this.thumbCache.get(p.id);
    if (hit && hit.sig === sig && hit.w >= width) return hit.url;
    // drawn in an earlier session (and the page hasn't changed since)
    const key = this.thumbKey(p);
    if (key) {
      const st = await getThumb(key);
      if (st && st.sig === sig && st.w >= width) {
        const url = URL.createObjectURL(st.blob);
        const old = this.thumbCache.get(p.id);
        if (old) URL.revokeObjectURL(old.url);
        this.thumbCache.set(p.id, { sig, w: st.w, url });
        this.thumbsFromStore++;
        if (Date.now() - st.at > 86400000) void putThumb(key, { ...st, at: Date.now() });
        return url;
      }
    }
    let pdfBg: HTMLCanvasElement | undefined;
    if (p.kind === "pdf" && p.pdfPage) {
      const doc = await this.ensureSourceDoc();
      if (doc) {
        const { renderPdfPage } = await import("./pdfjs");
        pdfBg = createEl("canvas");
        try {
          await withTimeout(renderPdfPage(doc, p.pdfPage, pdfBg, width, this.pdfAnnotsShown()), 30000, "thumbnail timed out");
        } catch {
          pdfBg = undefined;
        }
      }
    } else if (p.kind === "template" && p.bgImage) {
      await loadVaultImage(this.app, p.bgImage); // so the template image is ready to draw
    }
    const c = createEl("canvas");
    this.drawThumb(p, c, width, pdfBg);
    const blob: Blob | null = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    const old = this.thumbCache.get(p.id);
    if (old) URL.revokeObjectURL(old.url);
    this.thumbCache.set(p.id, { sig, w: width, url });
    if (key) void putThumb(key, { sig, w: width, blob, at: Date.now() });
    this.thumbsDrawn++;
    return url;
  }
  private thumbsFromStore = 0;
  private thumbsDrawn = 0;
  private thumbsPruned = false;
  private pruneThumbsOnce() {
    if (this.thumbsPruned) return;
    this.thumbsPruned = true;
    window.setTimeout(() => void pruneThumbs(), 5000);
  }
  // The source PDF's own outline (table of contents), flattened with levels.
  private async pdfOutline(): Promise<OutlineEntry[]> {
    const src = this.nb.source?.path;
    if (!src) return [];
    if (this.outlineCache?.path === src) return this.outlineCache.items;
    const doc = await this.ensureSourceDoc();
    if (!doc) return [];
    const out: OutlineEntry[] = [];
    const walk = async (items: PdfOutline | null, level: number) => {
      for (const it of items || []) {
        let pdfPage = -1;
        try {
          let dest: unknown[] | string | null = it.dest;
          if (typeof dest === "string") dest = (await doc.getDestination(dest)) as unknown[] | null;
          if (Array.isArray(dest) && dest[0] != null) {
            const ref = dest[0] as number | Parameters<PdfDoc["getPageIndex"]>[0];
            const idx = typeof ref === "number" ? ref : await doc.getPageIndex(ref);
            pdfPage = idx + 1;
          }
        } catch {
          pdfPage = -1;
        }
        out.push({ title: (it.title || "").trim() || "Untitled", pdfPage, level });
        if (out.length > 2000) return;
        await walk(it.items as PdfOutline, level + 1);
      }
    };
    try {
      await walk((await doc.getOutline()), 0);
    } catch (e) {
      console.warn("InkPages: could not read the PDF outline", e);
    }
    this.outlineCache = { path: src, items: out };
    return out;
  }
  // A page for a Markdown note (v0.39, "Insert a handwritten page here"): at
  // the end, saved at once so the note's embed finds it. Returns its id.
  async addPageForNote(): Promise<string> {
    if (this.unreadable) throw new Error("this notebook can't be read; open it to recover it first");
    const page = this.makePage(this.nb.defaultTemplate || "lined", undefined, this.nb.pages.length);
    this.nb.pages.push(page);
    this.markDirty();
    await this.flushSave();
    this.panel?.refresh();
    return page.id;
  }
  // Insert a fresh page (using the notebook's default template/ruling) at a
  // given index. Used by the overview's add buttons.
  private insertPageAt(index: number) {
    const page = this.makePage(this.nb.defaultTemplate || "lined", undefined, index);
    const at = Math.max(0, Math.min(index, this.nb.pages.length));
    this.nb.pages.splice(at, 0, page);
    if (at <= this.current) this.current += 1;
    this.markDirty();
    void this.renderPage();
  }
  // Remove a page by index (keeps at least one). Returns true if removed.
  private removePageAt(i: number): boolean {
    if (this.nb.pages.length <= 1) {
      new Notice("A notebook needs at least one page.");
      return false;
    }
    if (i < 0 || i >= this.nb.pages.length) return false;
    this.nb.pages.splice(i, 1);
    if (this.current >= this.nb.pages.length)
      this.current = this.nb.pages.length - 1;
    else if (i < this.current) this.current -= 1;
    this.markDirty();
    void this.renderPage();
    return true;
  }

  // ---- export ---------------------------------------------------------------
  // Export ▾ menu: flattened PDF, PDF with editable ink, and the way back
  // (ink written on the PDF in NeoReader, Acrobat, Xodo… → editable strokes).
  private pdfMenu(evt: MouseEvent) {
    const m = new Menu();
    const n = this.nb.pages.length;
    const here = `p. ${this.current + 1}`;
    m.addItem((i) =>
      i.setTitle("Export PDF").setIcon("download").onClick(() => void this.exportPdf("flat"))
    );
    m.addItem((i) =>
      i
        .setTitle("Export PDF with editable ink (NeoReader, Acrobat…)")
        .setIcon("pen-line")
        .onClick(() => void this.exportPdf("annots"))
    );
    m.addItem((i) =>
      i.setTitle(`Export this page as PDF (${here})`).setIcon("file").onClick(() => void this.exportPdf("flat", [this.current]))
    );
    if (n > 1)
      m.addItem((i) =>
        i.setTitle("Export pages as PDF…").setIcon("files").onClick(() =>
          this.pickPages("Export pages as PDF", (idx) => void this.exportPdf("flat", idx))
        )
      );
    m.addSeparator();
    m.addItem((i) =>
      i.setTitle(`Export this page as PNG (${here})`).setIcon("image").onClick(() => void this.exportPng([this.current]))
    );
    m.addItem((i) =>
      i.setTitle(n > 1 ? "Export pages as PNG (one per page)…" : "Export as PNG").setIcon("images").onClick(() =>
        n > 1 ? this.pickPages("Export pages as PNG", (idx) => void this.exportPng(idx), `1-${n}`) : void this.exportPng([0])
      )
    );
    m.addItem((i) =>
      i.setTitle("Export text (Markdown)").setIcon("file-text").onClick(() => void this.exportText())
    );
    m.addSeparator();
    const mob = Platform.isMobile;
    m.addItem((i) =>
      i.setTitle(mob ? "Share notebook as PDF…" : "Export PDF and show it in its folder").setIcon("share").onClick(() => void this.shareExport("pdf"))
    );
    m.addItem((i) =>
      i.setTitle(mob ? "Share this page as PNG…" : "Export this page as PNG and show it in its folder").setIcon("share-2").onClick(() => void this.shareExport("png"))
    );
    m.addSeparator();
    if (this.nb.source)
      m.addItem((i) =>
        i
          .setTitle("Import ink written on this PDF")
          .setIcon("import")
          .onClick(() => void this.importPdfInk(null))
      );
    m.addItem((i) =>
      i
        .setTitle("Import ink from another PDF…")
        .setIcon("file-input")
        .onClick(() => {
          const pdfs = this.app.vault.getFiles().filter((f) => f.extension.toLowerCase() === "pdf");
          if (!pdfs.length) return new Notice("No PDFs in this vault.");
          new PdfInkPickModal(this.app, pdfs, (f) => void this.importPdfInk(f)).open();
        })
    );
    m.showAtMouseEvent(evt);
  }

  hasSourcePdf() {
    return !!this.nb?.source;
  }
  // Draw the PDF's own annotations on the page background, unless they were
  // imported as strokes (then the strokes are what you see and edit).
  private pdfAnnotsShown() {
    return !this.nb.source?.annotsImported;
  }

  // Bring a PDF's markup annotations (ink, highlights, shapes, typed text)
  // into the notebook as editable strokes on a "From PDF" layer.
  // `file` null = the notebook's own PDF.
  async importPdfInk(file: TFile | null) {
    const src = this.nb.source;
    const own = !file || (!!src && normalizePath(file.path) === normalizePath(src.path));
    let doc: PdfDoc | null;
    let tmp: PdfDoc | null = null;
    try {
      if (own) {
        doc = await this.ensureSourceDoc();
        if (!doc) return;
      } else {
        await this.plugin.ensurePdfReady();
        const bytes = await this.app.vault.adapter.readBinary(file.path);
        const { loadPdf } = await import("./pdfjs");
        tmp = (await withTimeout(loadPdf(bytes), 30000, "opening the PDF timed out")).doc;
        doc = tmp;
      }
      const n = doc.numPages;
      // PDF page k goes to the notebook page made from PDF page k; a notebook
      // without PDF pages takes them in order.
      const targets: [Page, number][] = [];
      const pdfPages = this.nb.pages.filter((p) => p.kind === "pdf" && p.pdfPage);
      if (pdfPages.length) {
        for (const p of pdfPages) if (p.pdfPage <= n) targets.push([p, p.pdfPage]);
      } else this.nb.pages.forEach((p, i) => i < n && targets.push([p, i + 1]));

      const { readPageAnnots } = await import("./annots");
      const snap = (p: Page) => ({
        strokes: p.strokes.slice(),
        ids: p.strokes.map((s) => s.layer),
        layers: p.layers ? p.layers.map((l) => ({ ...l })) : undefined,
        texts: p.texts ? p.texts.slice() : undefined,
      });
      type Snap = ReturnType<typeof snap>;
      const restore = (p: Page, sn: Snap) => {
        p.strokes.splice(0, p.strokes.length, ...sn.strokes);
        sn.strokes.forEach((s, i) => {
          if (sn.ids[i]) s.layer = sn.ids[i];
          else delete s.layer;
        });
        if (sn.layers) p.layers = sn.layers.map((l) => ({ ...l }));
        else delete p.layers;
        if (sn.texts) p.texts = sn.texts.slice();
        else delete p.texts;
        this.touchPage(p);
      };
      const before = new Map<Page, Snap>();
      let added = 0,
        moved = 0,
        same = 0,
        skipped = 0,
        texts = 0,
        anyFound = false;
      for (const [p, k] of targets) {
        const r = await readPageAnnots(doc, k, p);
        anyFound ||= r.found;
        same += r.unchanged;
        skipped += r.skipped;
        if (!r.strokes.length && !r.texts.length && !r.moved.length) continue;
        before.set(p, snap(p));
        if (r.replaced.length) {
          const gone = new Set(r.replaced);
          p.strokes.splice(0, p.strokes.length, ...p.strokes.filter((s) => !gone.has(s)));
          moved += r.replaced.length;
        }
        let layerId: string | null = null;
        const layerFor = () => {
          if (layerId) return layerId;
          const ex = (p.layers || []).find((l) => l.name === "From PDF");
          if (ex) return (layerId = ex.id);
          const l = newLayer(p);
          l.name = "From PDF";
          return (layerId = l.id);
        };
        for (const s of r.moved) insertStroke(p, s);
        for (const s of r.strokes) {
          s.layer = layerFor();
          added++;
          insertStroke(p, s);
        }
        if (r.texts.length) {
          p.texts = (p.texts || []).concat(r.texts);
          texts += r.texts.length;
        }
        sortStrokes(p);
        this.touchPage(p);
      }
      const after = new Map<Page, Snap>();
      for (const p of before.keys()) after.set(p, snap(p));

      // the notebook's own PDF: hide the annotations now held as strokes
      const flagBefore = src ? { i: src.annotsImported, m: src.annotsMtime } : null;
      if (own && src && anyFound) {
        src.annotsImported = true;
        const st = await this.app.vault.adapter.stat(normalizePath(src.path));
        src.annotsMtime = st?.mtime ?? Date.now();
      }
      const flagAfter = src ? { i: src.annotsImported, m: src.annotsMtime } : null;
      const setFlag = (f: typeof flagBefore) => {
        if (!src || !f) return;
        if (f.i) src.annotsImported = true;
        else delete src.annotsImported;
        if (f.m) src.annotsMtime = f.m;
        else delete src.annotsMtime;
      };
      const changed = before.size > 0 || flagBefore?.i !== flagAfter?.i;
      if (changed) {
        const first = [...before.keys()][0] ?? this.nb.pages[this.current];
        const apply = (which: Map<Page, Snap>, f: typeof flagBefore) => {
          for (const [p, sn] of which) restore(p, sn);
          setFlag(f);
          this.dropThumbs();
          void this.renderPage();
        };
        this.pushUndo({ page: first, undo: () => apply(before, flagBefore), do: () => apply(after, flagAfter) });
        this.dropThumbs();
        this.clearSelection();
        await this.renderPage();
        this.updateLayerBadge();
        if (this.layersEl) this.renderLayers();
        this.markDirty();
      }
      const parts: string[] = [];
      if (added) parts.push(`${added} new stroke${added === 1 ? "" : "s"} (layer “From PDF”)`);
      if (moved) parts.push(`${moved} moved`);
      if (texts) parts.push(`${texts} text box${texts === 1 ? "" : "es"}`);
      if (same) parts.push(`${same} already in the notebook`);
      if (skipped) parts.push(`${skipped} note/line annotation${skipped === 1 ? "" : "s"} left in the PDF`);
      new Notice(
        anyFound
          ? `Imported from ${own ? "this notebook's PDF" : file.name}: ${parts.join(", ") || "nothing new"}.`
          : `No ink or highlight annotations found in ${own ? "this notebook's PDF" : file.name}. ` +
              "If you wrote on it in NeoReader, export it there as a PDF first (that writes the annotations into the file).",
        10000
      );
    } catch (e) {
      console.error("InkPages: importing PDF ink failed", e);
      new Notice(`InkPages could not import the PDF's ink: ${errText(e)}`, 10000);
    } finally {
      void tmp?.destroy().catch(() => {});
    }
  }

  // After the notebook's PDF was changed elsewhere (NeoReader writing into
  // it, then sync), offer to bring the new ink in — once per open.
  private inkCheckDone = false;
  private async checkNewPdfInk() {
    const src = this.nb.source;
    if (this.inkCheckDone || !src?.annotsImported || !src.annotsMtime) return;
    this.inkCheckDone = true;
    const st = await this.app.vault.adapter.stat(normalizePath(src.path)).catch((): null => null);
    if (!st || st.mtime <= src.annotsMtime + 2000) return;
    const frag = createFragment();
    frag.createSpan({
      text: "This notebook's PDF changed since its ink was imported (written on in NeoReader?). New ink in it stays hidden until you import it. ",
    });
    const b = frag.createEl("button", { text: "Import now" });
    b.onclick = () => void this.importPdfInk(null);
    new Notice(frag, 15000);
  }

  private lastExportWay?: string;
  private pickPages(heading: string, then: (idx: number[]) => void, value = `${this.current + 1}`) {
    new PageRangeModal(this.app, heading, this.nb.pages.length, value, then).open();
  }
  private async sourceBytes(): Promise<ArrayBuffer | null> {
    if (!this.nb.source) return null;
    const path = normalizePath(this.nb.source.path);
    return (await this.app.vault.adapter.exists(path)) ? await this.app.vault.adapter.readBinary(path) : null;
  }
  // "<dir>/<notebook> (<tag>).<ext>", "(<tag> 2)"… : a name not yet used
  private async freeName(tag: string, ext: string, dirIn?: string): Promise<string> {
    const base = this.file ? this.file.basename : "notebook";
    const dir = dirIn ?? this.file?.parent?.path ?? "";
    const mk = (t: string) => normalizePath((dir && dir !== "/" ? dir + "/" : "") + `${base} (${t}).${ext}`);
    let out = mk(tag);
    // "(export 2)", but "(p. 2, copy 2)" (not "(p. 2 2)")
    for (let n = 2; await this.app.vault.adapter.exists(out); n++) out = mk(/\d$/.test(tag) ? `${tag}, copy ${n}` : `${tag} ${n}`);
    return out;
  }
  // Write an exported file, saying where it went (or why it didn't).
  private async saveExport(outPath: string, bytes: Uint8Array | ArrayBuffer, what: string): Promise<{ ok: boolean; file: TFile | null }> {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // (no second copy of a big book when the bytes already fill their buffer)
    const ab = (
      u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength
        ? u8.buffer
        : u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
    ) as ArrayBuffer;
    const isPdf = outPath.endsWith(".pdf");
    const saved = await writeBinaryChecked(this.app, outPath, ab, what, isPdf ? () => asciiPdf(u8) : undefined);
    // a write cut short leaves a file nothing can open: say so
    if (!saved.ok) {
      new Notice(
        `The ${isPdf ? "PDF" : "file"} wasn't saved (${mb(ab.byteLength)}): ${saved.why ?? "unknown"}. ` +
          (saved.file ? `${outPath} won't open. ` : "Nothing was left in the vault. ") +
          (Platform.isMobile
            ? "Meanwhile, Export in Obsidian on your computer works with the same notebook."
            : "Try again; if it keeps happening, check the free storage."),
        20000
      );
      return { ok: false, file: null };
    }
    const f = saved.file ?? this.app.vault.getAbstractFileByPath(outPath);
    this.lastExportWay = saved.way;
    return { ok: true, file: f instanceof TFile ? f : null };
  }
  private async exportedPdf(ink: "flat" | "annots", only?: number[]): Promise<Uint8Array> {
    return exportNotebookToPdf(this.nb, await this.sourceBytes(), (path) => this.readVaultBinary(path), { ink, only });
  }

  async exportPdf(ink: "flat" | "annots" = "flat", only?: number[], open = true): Promise<TFile | null> {
    try {
      const part = only && only.length < this.nb.pages.length ? only : undefined;
      new Notice(
        (ink === "annots" ? "Exporting PDF with editable ink" : "Exporting PDF") + (part ? ` (${rangeLabel(part)})` : "") + "…"
      );
      const pdfBytes = await this.exportedPdf(ink, part);
      const tag = (ink === "annots" ? "ink" : "export") + (part ? " " + rangeLabel(part) : "");
      const outPath = await this.freeName(tag, "pdf");
      const { ok, file: f } = await this.saveExport(outPath, pdfBytes, "the PDF");
      if (!ok) return null;
      const way = this.lastExportWay;
      new Notice(`Exported → ${outPath} (${mb(pdfBytes.byteLength)}${way && way !== "one write" ? `, saved as ${way}` : ""})`);
      if (f && open) void this.app.workspace.getLeaf(true).openFile(f);
      return f;
    } catch (e) {
      console.error("InkPages export failed", e);
      new Notice(`Export failed: ${errText(e)}`, 15000);
      return null;
    }
  }

  // Pages as PNG pictures (drawn from the PDF export, so they look the same):
  // one page next to the notebook, several in a folder of their own.
  async exportPng(only: number[], crop?: number[], quiet = false): Promise<TFile | null> {
    const progress = new Notice("Exporting PNG…", 0);
    try {
      const pages = only.map((i) => this.nb.pages[i]).filter(Boolean);
      if (!pages.length) return null;
      const pdf = await this.exportedPdf("flat", only);
      // the page's own pixels (150 dpi), at most 2480 wide
      const widths = pages.map((p) => Math.min(2480, p.w || PAGE_PX.a4.w));
      let dir = this.file?.parent?.path ?? "";
      if (only.length > 1 && !crop) {
        dir = (await this.freeName("png", "x")).replace(/\.x$/, "");
        await this.ensureFolder(dir);
      }
      const base = this.file ? this.file.basename : "notebook";
      let first: TFile | null = null;
      let n = 0;
      await pdfPagesToPng(
        pdf,
        widths,
        async (k, png) => {
          progress.setMessage(`Exporting PNG… ${k + 1} / ${pages.length}`);
          const out =
            only.length > 1 && !crop
              ? normalizePath(`${dir}/${base} p${String(only[k] + 1).padStart(String(this.nb.pages.length).length, "0")}.png`)
              : await this.freeName((crop ? "selection " : "") + `p. ${only[k] + 1}`, "png");
          const { ok, file: f } = await this.saveExport(out, png, "the picture");
          if (ok) n++;
          if (f) first = first ?? f;
        },
        crop ? { box: crop, pageW: pages[0].w || PAGE_PX.a4.w } : undefined
      );
      progress.hide();
      if (!quiet)
        new Notice(n > 1 ? `Exported ${n} pages as PNG → ${dir}/` : n ? `Exported → ${(first)?.path ?? "the vault"}` : "The PNG wasn't saved.", 8000);
      if (first && only.length === 1 && !quiet) void this.app.workspace.getLeaf(true).openFile(first);
      return first;
    } catch (e) {
      progress.hide();
      console.error("InkPages PNG export failed", e);
      new Notice(`PNG export failed: ${errText(e)}`, 15000);
      return null;
    }
  }

  // The selection (lasso) as a PNG, with what is under it on the page.
  async exportSelectionPng() {
    const bb = this.selBBox();
    if (!bb) return;
    const pad = 12;
    const p = this.nb.pages[this.current];
    const box = [Math.max(0, bb[0] - pad), Math.max(0, bb[1] - pad), Math.min(p.w, bb[2] + pad), Math.min(p.h, bb[3] + pad)];
    await this.exportPng([this.current], box);
  }

  // The notebook's words (typed text, tables, recognised handwriting).
  async exportText(): Promise<TFile | null> {
    const title = this.file ? this.file.basename : "Notebook";
    const md = notebookMarkdown(this.nb, title);
    if (!md) {
      new Notice("This notebook has no text yet: no text boxes, tables or handwriting turned into text (⋯ → Handwriting to text).", 10000);
      return null;
    }
    const out = await this.freeName("text", "md");
    const f = await this.app.vault.create(out, md);
    new Notice(`Exported the text → ${out}`);
    void this.app.workspace.getLeaf(true).openFile(f);
    return f;
  }

  // Export, then hand the file to the share sheet (desktop: show it).
  async shareExport(kind: "pdf" | "png") {
    const f = kind === "pdf" ? await this.exportPdf("flat", undefined, false) : await this.exportPng([this.current], undefined, true);
    if (!f) return;
    const r = await shareFile(this.app, f);
    if (!r.ok) new Notice(`Saved ${f.path}, but ${r.how}. Share it from your file manager.`, 12000);
  }
}

class PdfInkPickModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private pdfs: TFile[], private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder("PDF with ink to import (e.g. exported from NeoReader)…");
  }
  getItems(): TFile[] {
    return this.pdfs;
  }
  getItemText(f: TFile): string {
    return f.path;
  }
  onChooseItem(f: TFile): void {
    this.onPick(f);
  }
}

// Fuzzy picker for choosing a note to link to.
// bytes the text takes in UTF-8 (what the file's size on disk should be)
function utf8Length(s: string): number {
  let n = s.length;
  const re = /[\u0080-\uffff]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const c = m[0].charCodeAt(0);
    n += c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 1 : 2;
  }
  return n;
}
function rectInside(a: Rect, b: Rect) {
  return a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
}

interface Slot {
  index: number;
  page: Page;
  wrapper: HTMLElement;
  bg: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  live: HTMLCanvasElement;
  selBar: HTMLElement;
  imageLayer: HTMLElement;
  textLayer: HTMLElement;
  clipLayer: HTMLElement;
  // S2: the part of the page on screen, drawn at screen resolution when zoomed
  sharp?: { c: HTMLCanvasElement; r: Rect; k: number; bg?: HTMLCanvasElement; gen: number };
}

class ConfirmModal extends Modal {
  constructor(
    app: App,
    private heading: string,
    private body: string,
    private cta: string,
    private onYes: () => void
  ) {
    super(app);
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-confirm");
    contentEl.createEl("h3", { text: this.heading });
    contentEl.createEl("p", { text: this.body });
    const row = contentEl.createDiv({ cls: "ip-confirm-row" });
    const no = row.createEl("button", { text: "Cancel" });
    no.onclick = () => this.close();
    const yes = row.createEl("button", { text: this.cta, cls: "mod-warning" });
    yes.onclick = () => {
      this.close();
      this.onYes();
    };
  }
  onClose() {
    this.contentEl.empty();
  }
}

// True if a canvas is (almost) entirely white/transparent. Samples a tiny
// downscaled copy so it's cheap even for a full page.
function isCanvasBlank(c: HTMLCanvasElement): boolean {
  try {
    const s = createEl("canvas");
    s.width = 64;
    s.height = 90;
    const x = s.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, 64, 90);
    x.drawImage(c, 0, 0, 64, 90);
    const d = x.getImageData(0, 0, 64, 90).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// A text box's style on screen (same rules as the PDF export and thumbnails).
function applyTextStyle(body: HTMLElement, tb: TextBox) {
  body.style.fontSize = tb.size + "px";
  body.style.color = tb.color;
  body.style.fontFamily = tb.serif === false ? "sans-serif" : "Georgia, 'Times New Roman', serif";
  body.style.fontWeight = tb.bold ? "bold" : "";
  body.style.fontStyle = tb.italic ? "italic" : "";
  body.style.textAlign = tb.align && tb.align !== "left" ? tb.align : "";
  body.style.lineHeight = tb.spacing ? String(tb.spacing) : "";
  body.style.backgroundColor = tb.hl ? hexAlpha(tb.hl, HL_ALPHA) : "";
}
function hexAlpha(hex: string, a: number) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
