// Link to the "InkPages Pen" Android helper app (BOOX only).
//
// Obsidian runs in a WebView, so pen input reaches InkPages ~30-70 ms late
// and e-ink then needs its own refresh. The helper app draws a preview of the
// stroke straight onto the e-ink screen with BOOX's pen API (the way BOOX
// Notes does), with no lag. It only knows *where* it may draw and *with
// which pen* because InkPages tells it, a few times a second, over a private
// connection on the tablet (http://127.0.0.1:47291):
//   - the visible parts of the pages (screen rectangles), minus anything
//     InkPages shows on top of them (selection bar, popups, text toolbars…)
//   - the pen: width on screen, colour, pressure or not
//   - "inactive" whenever writing isn't possible: another tool, a menu or
//     dialog open, Obsidian in the background (then the heartbeat stops and
//     the helper switches itself off within ~2.5 s)
// Everything outside those rectangles (toolbars, menus, other apps) gets the
// pen as normal, so nothing is ever drawn on top of buttons.

import { localRequest } from "./localhttp";
import { Platform, requestUrl } from "obsidian";

// Where to get the app: the guide's page for it, with the download and the
// steps. (Not the .apk itself: its name changes with every version.)
export const PEN_APP_PAGE = "https://corilo.github.io/obsidian-inkpages/#install-pen";
export const HELPER_PORT = 47291;
const REST_MS = 5000; // between messages when there is nothing to draw
const BASE = `http://127.0.0.1:${HELPER_PORT}`;

export type Box = [number, number, number, number]; // left, top, right, bottom (CSS px, viewport)

export interface HelperState {
  // (app 0.6.5+) not drawing, but keep the pen reader on the pages to hear
  // the pen button (it switches InkPages' eraser back to the pen)
  listen?: boolean;
  active: boolean;
  why?: string; // when inactive: the reason (shown in the app, for support)
  dpr: number;
  vw: number; // viewport size (CSS px)
  vh: number;
  rects: Box[];
  ex: Box[];
  w: number; // stroke width in CSS px
  color: string;
  style: HelperStyle;
  refresh: number; // ms after pen-up before the screen shows the app's own ink
  quiet: number; // ms of silence after which the helper switches itself off
  // wall-clock ms when InkPages last painted a finished stroke: the app keeps
  // its own copy of the strokes on screen until then (0.31.1)
  inkAt?: number;
  // goes up whenever the ink changes other than by a new pen stroke (undo,
  // erase, a moved selection…): the app then takes its copy of the quick
  // line away at once, and otherwise only when BOOX itself refreshes
  inkRev?: number;
}
export type HelperStyle = "pencil" | "fountain" | "marker" | "brush" | "charcoal";

// User tweaks for the quick line (settings → InkPages Pen)
export interface HelperLook {
  style: "auto" | HelperStyle;
  width: number; // multiplier, 0.5..2
  shade: "pen" | "black" | "dark" | "grey";
  refresh: number; // ms
  quiet: number; // ms
}
export const HELPER_SHADES: Record<string, string> = { black: "#000000", dark: "#404040", grey: "#808080" };

// The user's tweaks from the plugin settings, clamped to safe ranges.
export function helperLookOf(s: {
  penHelperStyle?: HelperLook["style"];
  penHelperWidth?: number;
  penHelperShade?: HelperLook["shade"];
  penHelperRefreshMs?: number;
  penHelperQuietMs?: number;
}): HelperLook {
  const n = (v: unknown, d: number, lo: number, hi: number) =>
    typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  return {
    style: s.penHelperStyle || "auto",
    width: n(s.penHelperWidth, 100, 50, 200) / 100,
    shade: s.penHelperShade || "pen",
    refresh: n(s.penHelperRefreshMs, 600, 150, 3000),
    quiet: n(s.penHelperQuietMs, 2500, 1500, 10000),
  };
}

export interface HelperReply {
  ok: boolean;
  app?: string;
  version?: string;
  drawing?: boolean; // the helper is drawing for us right now
  // (app 0.6.8+) it can't hear this tablet's pen (one that writes through the
  // touch screen, as on the Palma 3): send it the strokes, and it draws them
  feed?: boolean;
  pen?: string; // what it found out about the pen (for the status)
  listening?: boolean; // (app 0.6.5+) its pen reader is on, drawing nothing (eraser)
  cal?: [number, number]; // its screen offset of the Obsidian window (px)
  // (app 0.6.2+) where it really draws, in Obsidian's CSS px: the page
  // areas it was given, as it turned them into screen areas and back
  area?: number[][];
  why?: string;
  error?: string;
  // answer to /pen (app 0.5.0+)
  known?: boolean; // its pen reader saw that pen-down
  erasing?: boolean; // ... with the side button held / the eraser end
  // (app 0.6.6+) the pen button's erase strokes of the last 20 s, as paths in
  // Obsidian's CSS px; and whether one is under way now
  erasingNow?: boolean;
  erases?: AppErase[];
  button?: string; // what the app saw of the button (for the status line)
}

export interface AppErase {
  id: number;
  t0: number; // wall-clock ms, pen down
  t1: number; // pen up
  pts: number[]; // x, y, x, y… (CSS px, viewport)
}

// a piece of a stroke for the app: x, y, x, y… in Obsidian's CSS px
interface StrokePart {
  id: number;
  pts: number[];
  begin?: boolean;
  end?: boolean;
  cancel?: boolean;
  sx?: number; // where the pen went down on the screen
  sy?: number;
}
const px = (v: number) => Math.round(v * 10) / 10;

type Transport = (path: string, body: string | null) => Promise<HelperReply>;

// requestUrl goes through Android's own HTTP stack (no CORS); the browser's
// request is the fallback. Whichever works first is kept.
async function viaRequestUrl(path: string, body: string | null): Promise<HelperReply> {
  const r = await requestUrl({
    url: BASE + path,
    method: body === null ? "GET" : "POST",
    body: body ?? undefined,
    contentType: "text/plain",
    throw: false,
  });
  if (r.status !== 200) throw new Error("HTTP " + r.status);
  return r.json as HelperReply;
}
async function viaBrowser(path: string, body: string | null): Promise<HelperReply> {
  const r = await localRequest(BASE + path, { body: body ?? undefined, timeout: 1500 });
  if (r.status !== 200) throw new Error("HTTP " + r.status);
  return JSON.parse(new TextDecoder().decode(r.data)) as HelperReply;
}

export function helperSupported() {
  return Platform.isAndroidApp;
}

export class PenHelper {
  private transport: Transport | null = null;
  private timer: number | null = null;
  private inflight = false;
  private lastBody = "";
  private lastCore = ""; // lastBody without the pen-down position
  private lastSentAt = 0;
  private lastOkAt = 0;
  private failures = 0;
  private triedAt = 0;
  private pendingDown: { x: number; y: number; t: number } | null = null;
  reply: HelperReply | null = null;
  lastError = "";
  onFound: (() => void) | null = null; // the first answer

  constructor(
    // the state to send, or null when nothing of ours is on screen
    private getState: () => HelperState | null,
    // true while a stroke is being written: the regions must not change then
    private busy: () => boolean = () => false,
    // test hook
    transports?: Transport[],
    // the app's erase strokes not handled yet; returns the ones it took
    private onErases: (list: AppErase[]) => AppErase[] = () => []
  ) {
    this.candidates = transports ?? [viaRequestUrl, viaBrowser];
  }
  private candidates: Transport[];

  // The helper answered recently and says it is drawing for us.
  get drawing(): boolean {
    return !!this.reply?.drawing && performance.now() - this.lastOkAt < 3000;
  }
  // It wants the strokes sent to it (see HelperReply.feed).
  get feeding(): boolean {
    return !!this.reply?.feed && performance.now() - this.lastOkAt < 3000;
  }
  // ---- a stroke for the app to draw (feeding) ---------------------------------
  // One request at a time, so the points arrive in order; what comes in
  // meanwhile goes in the next one.
  private feedId = 0;
  private feedOn = false;
  private feedQueue: StrokePart[] = [];
  private feedBusy = false;
  private feedVia: Transport | null = null;
  feedBegin(e: PointerEvent) {
    if (this.feedOn) this.feedEnd();
    if (!this.feeding) return;
    this.feedOn = true;
    this.feedId = Date.now();
    this.feedQueue.push({ id: this.feedId, begin: true, sx: e.screenX, sy: e.screenY, pts: [px(e.clientX), px(e.clientY)] });
    void this.pump();
  }
  feedPoint(x: number, y: number) {
    if (!this.feedOn) return;
    const last = this.feedQueue[this.feedQueue.length - 1];
    if (last && last.id === this.feedId) last.pts.push(px(x), px(y));
    else this.feedQueue.push({ id: this.feedId, pts: [px(x), px(y)] });
    void this.pump();
  }
  // cancel: what was drawn isn't ink (an erase, a gesture taken back)
  feedEnd(cancel = false) {
    if (!this.feedOn) return;
    this.feedOn = false;
    const last = this.feedQueue[this.feedQueue.length - 1];
    if (last && last.id === this.feedId) {
      last.end = true;
      last.cancel = cancel;
    } else this.feedQueue.push({ id: this.feedId, pts: [], end: true, cancel });
    void this.pump();
  }
  private async pump() {
    if (this.feedBusy) return;
    this.feedBusy = true;
    try {
      for (let m = this.feedQueue.shift(); m; m = this.feedQueue.shift()) {
        const body = JSON.stringify({ v: 1, ...m });
        // the browser's own request is the quick one; the other way round if
        // it isn't let through
        for (const t of this.feedVia ? [this.feedVia] : [...this.candidates].reverse()) {
          try {
            await t("/stroke", body);
            this.feedVia = t;
            break;
          } catch {
            this.feedVia = null;
          }
        }
        if (!this.feedVia) {
          // not getting through: leave this stroke to InkPages' own line
          this.feedOn = false;
          this.feedQueue = [];
        }
      }
    } finally {
      this.feedBusy = false;
    }
  }
  // Its pen reader is on (drawing, or listening for the pen button while
  // InkPages' eraser is on), so it can say whether a pen-down was erasing.
  get hearing(): boolean {
    return (!!this.reply?.drawing || !!this.reply?.listening) && performance.now() - this.lastOkAt < 3000;
  }
  // Where the app really draws now (null: an older app, or not drawing).
  get area(): number[][] | null {
    const a = this.reply?.area;
    return this.drawing && Array.isArray(a) ? a : null;
  }
  get connected(): boolean {
    return this.lastOkAt > 0 && performance.now() - this.lastOkAt < (this.resting ? REST_MS + 2000 : 3000);
  }

  start() {
    if (this.timer !== null) return;
    // 4×/s: cheap (a few getBoundingClientRect calls); only sends when
    // something changed, or once a second as a heartbeat while the app
    // draws (or listens to the pen button).
    this.timer = window.setInterval(() => void this.tick(), 250);
    void this.tick();
  }
  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    // tell the helper right away (it would also time out by itself)
    if (this.lastBody && this.connected) void this.post(JSON.stringify({ v: 1, active: false, why: "closed" }));
    this.lastBody = "";
    this.lastCore = "";
  }

  // A pen touched down at this viewport point: lets the helper line its
  // screen coordinates up with ours (status bar, window insets).
  penDown(clientX: number, clientY: number, eventTimeStamp: number) {
    this.pendingDown = { x: clientX, y: clientY, t: wallOf(eventTimeStamp) };
  }
  // Something visible changed (tool, pen, zoom, menu…): send soon.
  poke() {
    this.lastSentAt = 0;
  }

  // Nothing is being drawn (another tool, a menu, Obsidian in the background):
  // the app has nothing to keep going, so it hears from us less often.
  private resting = false;

  private async tick(force = false) {
    if (this.inflight) return;
    // the app isn't there (not installed, or stopped): don't even work out
    // the page's state until it's time to look again
    if (!force && this.failures > 3 && performance.now() - this.triedAt < REST_MS) return;
    if (this.busy()) {
      // Mid-stroke the regions must not change, but the app still needs to
      // hear from us: it switches itself off after `quiet` ms of silence, and
      // when writing without pauses that silence came mid-stroke (the quick
      // line vanished until the pen was lifted). Repeat the last state as it
      // was (no pen-down position: that one was already sent).
      if (this.lastCore && performance.now() - this.lastSentAt >= 1000) {
        this.lastSentAt = performance.now();
        await this.post(this.lastCore);
      }
      return;
    }
    const st = this.getState();
    const core = st ? { v: 1, ...st } : { v: 1, active: false, why: "no notebook on screen" };
    const body = JSON.stringify(st ? { ...core, down: this.pendingDown ?? undefined } : core);
    const now = performance.now();
    const changed = body !== this.lastBody;
    // ask often while (and just after) the pen button erases
    if (this.reply?.erasingNow) this.fastUntil = now + 1500;
    this.resting = !st || (!st.active && !st.listen);
    const every = now < this.fastUntil ? 250 : this.resting ? REST_MS : 1000;
    if (!force && !changed && now - this.lastSentAt < every) return;
    this.pendingDown = null;
    this.lastBody = body;
    this.lastCore = JSON.stringify(core);
    this.lastSentAt = now;
    await this.post(body);
  }

  private async post(body: string): Promise<HelperReply | null> {
    this.inflight = true;
    this.triedAt = performance.now();
    try {
      const order = this.transport ? [this.transport] : this.candidates;
      for (const t of order) {
        try {
          const r = await t("/state", body);
          this.transport = t;
          this.reply = r;
          if (!this.lastOkAt) this.onFound?.();
          this.lastOkAt = performance.now();
          this.takeErases(r);
          this.failures = 0;
          this.lastError = "";
          return r;
        } catch (e) {
          this.lastError = e instanceof Error ? e.message : String(e);
        }
      }
      this.transport = null;
      this.failures++;
      this.reply = null;
      return null;
    } finally {
      this.inflight = false;
    }
  }

  private fastUntil = 0;
  private doneErases = new Set<string>();
  private takeErases(r: HelperReply) {
    const list = Array.isArray(r.erases) ? r.erases : [];
    const key = (e: AppErase) => `${e.t0}:${e.id}`;
    const fresh = list.filter((e) => e && Array.isArray(e.pts) && !this.doneErases.has(key(e)));
    if (fresh.length) this.fastUntil = performance.now() + 1500;
    if (!fresh.length) return;
    for (const e of this.onErases(fresh)) this.doneErases.add(key(e));
    if (this.doneErases.size > 200) this.doneErases = new Set([...this.doneErases].slice(-100));
  }

  // The pen went down at `wallMs`: did the app's BOOX pen reader see it as
  // erasing (side button held, or the eraser end)? Obsidian's WebView isn't
  // told about the button on BOOX. Null when the app can't say (old app,
  // not answering, too slow).
  async penQuery(wallMs: number): Promise<HelperReply | null> {
    const t = this.transport;
    if (!t || !this.connected) return null;
    try {
      const r = await Promise.race([
        t("/pen", JSON.stringify({ v: 1, t: wallMs })),
        new Promise<null>((res) => window.setTimeout(() => res(null), 700)),
      ]);
      return r && r.ok && r.known !== undefined ? r : null;
    } catch {
      return null;
    }
  }

  // For the settings "Test" button.
  async ping(): Promise<HelperReply | null> {
    for (const t of this.transport ? [this.transport] : this.candidates) {
      try {
        const r = await t("/ping", null);
        this.transport = t;
        return r;
      } catch (e) {
        this.lastError = e instanceof Error ? e.message : String(e);
      }
    }
    return null;
  }
}

// ---- helpers for the view ---------------------------------------------------

export function boxOf(r: DOMRect): Box {
  return [r.left, r.top, r.right, r.bottom];
}
export function clip(a: Box, b: Box): Box | null {
  const l = Math.max(a[0], b[0]),
    t = Math.max(a[1], b[1]),
    r = Math.min(a[2], b[2]),
    bo = Math.min(a[3], b[3]);
  return r - l >= 4 && bo - t >= 4 ? [l, t, r, bo] : null;
}
export function roundBox(b: Box): Box {
  return [Math.floor(b[0]), Math.floor(b[1]), Math.ceil(b[2]), Math.ceil(b[3])];
}

// An event's time on the wall clock (what the app's pen reader uses).
// Not performance.timeOrigin + timeStamp: that clock stops while Android
// sleeps, so on a tablet left open for days it fell behind by minutes, and
// the app no longer recognised InkPages' pen-downs.
export function wallOf(eventTimeStamp: number): number {
  return Math.round(Date.now() - Math.max(0, performance.now() - eventTimeStamp));
}
