import { App, Modal, Notice, Platform, TFile, apiVersion, normalizePath } from "obsidian";

// "InkPages: Device check" (S1, S4): a writing pad that measures what the
// device gives InkPages (pen samples, how late they arrive, frame rate, the
// pen button and eraser end, palm and finger contacts) and writes a report
// to paste into an issue. Runs add up, so one report can compare refresh
// modes, or with and without the InkPages Pen app.

export interface CheckEnv {
  pluginVersion: string;
  settings: Record<string, unknown>;
  // the InkPages Pen app, if linked: its version and what it saw of the button
  penApp: () => Promise<string>;
}

const MODES = ["Not BOOX", "HD / Regal", "Balanced / Smooth", "Fast / Speed", "Ultrafast / A2", "X mode", "Other"];

interface Run {
  mode: string;
  penApp: string;
  seenLag: string; // from a slow-motion video, typed in
  strokes: number;
  samples: number;
  moves: number;
  raw: number;
  coalescedPerMove: number;
  predicted: number;
  hz: number;
  waitAvg: number;
  waitP95: number;
  waitMax: number;
  firstInk: number; // pen-down to the first ink on screen (software part), avg ms
  fps: number;
  gapMax: number;
  pressure: string;
  tilt: string;
  contact: string;
  hover: number;
  buttons: string; // `buttons` values seen with the pen
  downButton: string; // `button` at pen-down
  eraserEnd: number;
  contextMenu: number;
  keys: string;
  palm: number; // touches that started while the pen was down
  touchMax: string;
  fingers: number; // most touches at once
  pointerTypes: string;
}

function stats(list: number[]) {
  if (!list.length) return { avg: 0, p95: 0, max: 0, med: 0 };
  const s = [...list].sort((a, b) => a - b);
  return {
    avg: list.reduce((a, b) => a + b, 0) / list.length,
    p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))],
    max: s[s.length - 1],
    med: s[Math.floor(s.length / 2)],
  };
}
const r1 = (n: number) => Math.round(n * 10) / 10;

export class DeviceCheckModal extends Modal {
  private runs: Run[] = [];
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private live!: HTMLElement;
  private reportEl!: HTMLTextAreaElement;
  private modeSel!: HTMLSelectElement;
  private lagInput!: HTMLInputElement;
  private penAppNow = "";
  // device model and browser, from the User-Agent Client Hints (Chromium:
  // Android WebView, desktop Electron); empty where the browser has none
  private uaNow = { model: "", browser: "" };
  private cleanup: (() => void)[] = [];
  private rec = this.fresh();

  constructor(app: App, private env: CheckEnv) {
    super(app);
  }

  private fresh() {
    return {
      strokes: 0,
      samples: 0,
      moves: 0,
      raw: 0,
      coalesced: 0,
      predicted: 0,
      gaps: [] as number[], // between samples, ms
      waits: [] as number[],
      firstInk: [] as number[],
      frames: 0,
      frameGaps: [] as number[],
      penMs: 0,
      pMin: 1,
      pMax: 0,
      pSet: new Set<number>(),
      tiltSeen: 0,
      tiltMax: 0,
      twist: 0,
      cw: 0,
      ch: 0,
      hover: 0,
      buttons: new Set<number>(),
      downButton: new Set<number>(),
      eraserEnd: 0,
      contextMenu: 0,
      keys: new Set<string>(),
      palm: 0,
      tw: 0,
      th: 0,
      fingers: 0,
      types: new Map<string, number>(),
    };
  }

  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("ip-devcheck-modal");
    this.titleEl.setText("InkPages device check");
    contentEl.createEl("p", {
      cls: "ip-devcheck-help",
      text:
        "1. Pick the screen's refresh mode. 2. Write on the pad for about 10 seconds: a few words, then fast " +
        "scribbles, with your hand resting on the screen as usual. 3. Hold the pen's side button and draw a " +
        "line; touch the pad with the eraser end if your pen has one. 4. Add the run. Change the refresh mode " +
        "(or turn the InkPages Pen app on/off) and repeat. Then copy the report.",
    });
    const row = contentEl.createDiv({ cls: "ip-devcheck-row" });
    row.createSpan({ text: "Refresh mode " });
    this.modeSel = row.createEl("select", { cls: "dropdown" });
    for (const m of MODES) this.modeSel.createEl("option", { text: m, value: m });
    if (!Platform.isAndroidApp) this.modeSel.value = "Not BOOX";
    row.createSpan({ text: "  Ink behind the pen (ms, optional) " });
    this.lagInput = row.createEl("input", { type: "number", attr: { min: "0", step: "10", placeholder: "from a slow-mo video" } });
    this.lagInput.addClass("ip-devcheck-lag");

    this.canvas = contentEl.createEl("canvas", { cls: "ip-devcheck-pad" });
    this.live = contentEl.createDiv({ cls: "ip-devcheck-live", text: "Write on the pad…" });
    const btns = contentEl.createDiv({ cls: "ip-devcheck-btns" });
    const add = btns.createEl("button", { cls: "mod-cta", text: "Add this run" });
    const clear = btns.createEl("button", { text: "Clear the pad" });
    const copy = btns.createEl("button", { text: "Copy the report" });
    const save = btns.createEl("button", { text: "Save as a note" });
    this.reportEl = contentEl.createEl("textarea", { cls: "ip-devcheck-report" });
    this.reportEl.readOnly = true;
    contentEl.createEl("p", {
      cls: "ip-devcheck-help",
      text:
        "The report has your device's model and settings and these numbers, nothing else. What software can't " +
        "see is the screen's own refresh: to measure the lag you see, film a fast line in slow motion and type " +
        "how far (in ms) the ink trails the pen.",
    });

    add.onclick = () => this.addRun();
    clear.onclick = () => {
      this.rec = this.fresh();
      this.paintPad(true);
      this.live.setText("Write on the pad…");
    };
    copy.onclick = async () => {
      const t = this.report();
      try {
        await navigator.clipboard.writeText(t);
        new Notice("Device report copied.");
      } catch {
        this.reportEl.select();
        new Notice("Select the report below and copy it.");
      }
    };
    save.onclick = () => void this.saveNote();

    window.setTimeout(() => this.setupPad(), 0);
    void this.env.penApp().then((s) => {
      this.penAppNow = s;
      this.reportEl.value = this.report();
    });
    void readUserAgent().then((u) => {
      this.uaNow = u;
      this.reportEl.value = this.report();
    });
    this.reportEl.value = this.report();
  }

  onClose() {
    for (const f of this.cleanup) f();
    this.cleanup = [];
    this.contentEl.empty();
  }

  private paintPad(clear = false) {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(200, c.clientWidth),
      h = Math.max(160, c.clientHeight);
    if (clear || c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      this.ctx = c.getContext("2d", { desynchronized: true } as any) as CanvasRenderingContext2D;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx.lineCap = "round";
      this.ctx.lineJoin = "round";
      this.ctx.fillStyle = "#fff";
      this.ctx.fillRect(0, 0, w, h);
    }
  }

  private setupPad() {
    const c = this.canvas;
    this.paintPad(true);
    let penId: number | null = null;
    let last: { x: number; y: number; t: number } | null = null;
    let downAt = 0;
    let inkPending = false;
    const touches = new Set<number>();
    let frameLoop = 0;
    let lastFrame = 0;
    const loop = (t: number) => {
      if (penId === null) {
        frameLoop = 0;
        return;
      }
      if (lastFrame) {
        this.rec.frames++;
        this.rec.frameGaps.push(t - lastFrame);
      }
      lastFrame = t;
      frameLoop = window.requestAnimationFrame(loop);
    };
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const seePen = (e: PointerEvent) => {
      const R = this.rec;
      R.buttons.add(e.buttons);
      if (e.buttons & 32) R.eraserEnd++;
      if (e.pressure > 0) {
        R.pMin = Math.min(R.pMin, e.pressure);
        R.pMax = Math.max(R.pMax, e.pressure);
        R.pSet.add(Math.round(e.pressure * 1000));
      }
      const tilt = Math.max(Math.abs(e.tiltX || 0), Math.abs(e.tiltY || 0));
      if (tilt) R.tiltSeen++;
      R.tiltMax = Math.max(R.tiltMax, tilt);
      if (e.twist) R.twist++;
      R.cw = Math.max(R.cw, e.width || 0);
      R.ch = Math.max(R.ch, e.height || 0);
    };
    const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, ev: K | string, f: (e: any) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(ev, f, opts);
      this.cleanup.push(() => el.removeEventListener(ev, f, opts));
    };
    on(c, "pointerdown", (e: PointerEvent) => {
      const R = this.rec;
      R.types.set(e.pointerType, (R.types.get(e.pointerType) ?? 0) + 1);
      e.preventDefault();
      e.stopPropagation();
      if (e.pointerType === "touch") {
        touches.add(e.pointerId);
        R.fingers = Math.max(R.fingers, touches.size);
        R.tw = Math.max(R.tw, e.width || 0);
        R.th = Math.max(R.th, e.height || 0);
        if (penId !== null) R.palm++;
        return;
      }
      if (penId !== null) return;
      penId = e.pointerId;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* not needed */
      }
      R.strokes++;
      R.downButton.add(e.button);
      seePen(e);
      downAt = e.timeStamp;
      inkPending = true;
      last = { ...pos(e), t: e.timeStamp };
      lastFrame = 0;
      if (!frameLoop) frameLoop = window.requestAnimationFrame(loop);
      this.ctx.beginPath();
      this.ctx.fillStyle = e.buttons & 34 ? "#c00" : "#111";
      this.ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2);
      this.ctx.fill();
    });
    const move = (e: PointerEvent) => {
      const R = this.rec;
      if (e.pointerType === "touch") {
        R.tw = Math.max(R.tw, e.width || 0);
        R.th = Math.max(R.th, e.height || 0);
        return;
      }
      if (penId === null) {
        if (e.pointerType === "pen") {
          R.hover++;
          R.buttons.add(e.buttons);
          if (e.buttons & 32) R.eraserEnd++; // the eraser end, hovering
        }
        return;
      }
      if (e.pointerId !== penId) return;
      e.preventDefault();
      R.moves++;
      R.waits.push(Math.max(0, performance.now() - e.timeStamp));
      seePen(e);
      const list = (e as any).getCoalescedEvents?.() as PointerEvent[] | undefined;
      const pts = list && list.length ? list : [e];
      R.coalesced += pts.length;
      const pred = (e as any).getPredictedEvents?.() as PointerEvent[] | undefined;
      if (pred && pred.length) R.predicted++;
      this.ctx.strokeStyle = e.buttons & 34 ? "#c00" : "#111";
      this.ctx.lineWidth = 1 + 2.5 * (e.pressure || 0.5);
      this.ctx.beginPath();
      if (last) this.ctx.moveTo(last.x, last.y);
      for (const q of pts) {
        const p = pos(q);
        if (last && q.timeStamp > last.t) R.gaps.push(q.timeStamp - last.t);
        this.ctx.lineTo(p.x, p.y);
        last = { ...p, t: q.timeStamp };
        R.samples++;
      }
      this.ctx.stroke();
      if (inkPending) {
        inkPending = false;
        const t0 = downAt;
        // two frames: the canvas has been handed to the screen by then
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => this.rec.firstInk.push(performance.now() - t0)));
      }
    };
    on(c, "pointermove", move);
    on(c, "pointerrawupdate", () => this.rec.raw++);
    const up = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        touches.delete(e.pointerId);
        return;
      }
      if (e.pointerId !== penId) return;
      this.rec.penMs += Math.max(0, e.timeStamp - downAt);
      penId = null;
      last = null;
      this.showLive();
    };
    on(c, "pointerup", up);
    on(c, "pointercancel", up);
    on(c, "contextmenu", (e: Event) => {
      e.preventDefault();
      this.rec.contextMenu++;
    });
    on(c, "touchstart", (e: Event) => e.stopPropagation(), { passive: true });
    on(c, "touchmove", (e: Event) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    on(window, "keydown", (e: KeyboardEvent) => {
      if (!this.modalEl.isConnected) return;
      this.rec.keys.add(e.key + (e.code && e.code !== e.key ? `/${e.code}` : ""));
    });
    on(window, "resize", () => this.paintPad());
  }

  private summary(): Run {
    const R = this.rec;
    const w = stats(R.waits),
      g = stats(R.gaps),
      f = stats(R.frameGaps),
      ink = stats(R.firstInk);
    const secs = R.penMs / 1000;
    return {
      mode: this.modeSel?.value ?? "",
      penApp: this.penAppNow,
      seenLag: this.lagInput?.value ? `${this.lagInput.value} ms` : "",
      strokes: R.strokes,
      samples: R.samples,
      moves: R.moves,
      raw: R.raw,
      coalescedPerMove: R.moves ? r1(R.coalesced / R.moves) : 0,
      predicted: R.predicted,
      hz: g.med > 0 ? Math.round(1000 / g.med) : secs > 0 ? Math.round(R.samples / secs) : 0,
      waitAvg: r1(w.avg),
      waitP95: r1(w.p95),
      waitMax: r1(w.max),
      firstInk: r1(ink.avg),
      fps: f.avg > 0 ? Math.round(1000 / f.avg) : 0,
      gapMax: Math.round(f.max),
      pressure: R.pMax > 0 ? `${R.pMin.toFixed(2)}–${R.pMax.toFixed(2)}, ${R.pSet.size} levels` : "none",
      tilt: R.tiltSeen ? `yes, up to ${Math.round(R.tiltMax)}°${R.twist ? ", twist" : ""}` : "no",
      contact: R.cw || R.ch ? `${r1(R.cw)}×${r1(R.ch)} px` : "-",
      hover: R.hover,
      buttons: [...R.buttons].sort((a, b) => a - b).join(", ") || "-",
      downButton: [...R.downButton].sort((a, b) => a - b).join(", ") || "-",
      eraserEnd: R.eraserEnd,
      contextMenu: R.contextMenu,
      keys: [...R.keys].join(", ") || "-",
      palm: R.palm,
      touchMax: R.tw || R.th ? `${r1(R.tw)}×${r1(R.th)} px` : "-",
      fingers: R.fingers,
      pointerTypes: [...R.types].map(([k, v]) => `${k || "?"} ${v}`).join(", ") || "-",
    };
  }

  private showLive() {
    const s = this.summary();
    this.live.setText(
      `${s.strokes} strokes · ${s.hz} samples/s · late ${s.waitAvg}/${s.waitMax} ms · ${s.fps} fps (longest gap ${s.gapMax} ms) · ` +
        `pen buttons seen: ${s.buttons}` +
        (s.eraserEnd ? ` · eraser end ✓` : "") +
        (s.palm ? ` · ${s.palm} palm/finger touches while writing` : "")
    );
  }

  private addRun() {
    const s = this.summary();
    if (!s.strokes) {
      new Notice("Write on the pad first.");
      return;
    }
    this.runs.push(s);
    this.rec = this.fresh();
    this.paintPad(true);
    this.lagInput.value = "";
    this.live.setText(`Run ${this.runs.length} added. Change the refresh mode (or the Pen app) and write again, or copy the report.`);
    void this.env.penApp().then((p) => {
      this.penAppNow = p;
      this.reportEl.value = this.report();
    });
    this.reportEl.value = this.report();
  }

  report(): string {
    const { model, browser } = this.uaNow;
    const plat = Platform.isAndroidApp ? "Android" : Platform.isIosApp ? "iOS/iPadOS" : Platform.isMacOS ? "macOS" : Platform.isWin ? "Windows" : Platform.isLinux ? "Linux" : "?";
    const mm = (q: string) => (window.matchMedia?.(q).matches ? "yes" : "no");
    const lines = [
      "## InkPages device report",
      "",
      `- Device: ${model || "(model not given)"} · ${plat}${Platform.isMobile ? " (mobile app)" : ""}`,
      `- Screen: ${screen.width}×${screen.height} CSS px, pixel ratio ${window.devicePixelRatio}, window ${window.innerWidth}×${window.innerHeight}`,
      `- Input: touch points ${navigator.maxTouchPoints}, fine pointer ${mm("(any-pointer: fine)")}, hover ${mm("(any-hover: hover)")}`,
      `- Obsidian ${apiVersion}, InkPages ${this.env.pluginVersion}`,
      `- Settings: ${Object.entries(this.env.settings).map(([k, v]) => `${k} ${v}`).join(", ")}`,
      `- InkPages Pen app: ${this.penAppNow || "…"}`,
      `- Browser: ${browser || "(not given)"}`,
      "",
    ];
    if (!this.runs.length) {
      lines.push("(no runs yet: write on the pad, then *Add this run*)");
      return lines.join("\n");
    }
    const cols: [string, (r: Run) => string | number][] = [
      ["Refresh mode", (r) => r.mode],
      ["Pen app", (r) => r.penApp],
      ["Ink behind pen (video)", (r) => r.seenLag || "-"],
      ["Strokes", (r) => r.strokes],
      ["Samples/s", (r) => r.hz],
      ["Samples per event", (r) => r.coalescedPerMove],
      ["Events late avg/p95/max ms", (r) => `${r.waitAvg}/${r.waitP95}/${r.waitMax}`],
      ["Pen-down → ink drawn ms", (r) => r.firstInk],
      ["Frames/s while writing", (r) => r.fps],
      ["Longest frame gap ms", (r) => r.gapMax],
      ["Raw updates / moves", (r) => `${r.raw}/${r.moves}`],
      ["Predicted events", (r) => (r.predicted ? `yes (${r.predicted})` : "no")],
      ["Pressure", (r) => r.pressure],
      ["Tilt", (r) => r.tilt],
      ["Pen contact size", (r) => r.contact],
      ["Hover events", (r) => r.hover],
      ["Pen `buttons` seen", (r) => r.buttons],
      ["`button` at pen-down", (r) => r.downButton],
      ["Eraser end events", (r) => r.eraserEnd],
      ["Context menu events", (r) => r.contextMenu],
      ["Keys", (r) => r.keys],
      ["Touches while writing", (r) => r.palm],
      ["Largest touch", (r) => r.touchMax],
      ["Most touches at once", (r) => r.fingers],
      ["Pointer types", (r) => r.pointerTypes],
    ];
    lines.push(`| | ${this.runs.map((_, i) => `Run ${i + 1}`).join(" | ")} |`);
    lines.push(`|---|${this.runs.map(() => "---").join("|")}|`);
    for (const [name, f] of cols) lines.push(`| ${name} | ${this.runs.map((r) => String(f(r)).replace(/\|/g, "/")).join(" | ")} |`);
    lines.push(
      "",
      "Pen `buttons`: 1 tip, 2 side button, 32 eraser end (0 = hovering). `button` at pen-down: 0 tip, 2 side button, 5 eraser."
    );
    return lines.join("\n");
  }

  private async saveNote() {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const base = `InkPages device report ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
    let path = normalizePath(`${base}.md`);
    for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = normalizePath(`${base} (${i}).md`);
    try {
      const f = await this.app.vault.create(path, this.report() + "\n");
      new Notice(`Saved “${f.basename}”.`);
      if (f instanceof TFile) void this.app.workspace.getLeaf("tab").openFile(f);
      this.close();
    } catch (e) {
      new Notice("Could not save the report: " + (e instanceof Error ? e.message : String(e)));
    }
  }
}

// The device model and browser versions, for the report. Platform tells which
// system it is, not which device; the User-Agent Client Hints tell the model
// (Chromium only: the Android WebView, desktop Obsidian).
interface UaData {
  brands?: { brand: string; version: string }[];
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; fullVersionList?: { brand: string; version: string }[] }>;
}
async function readUserAgent(): Promise<{ model: string; browser: string }> {
  const uad = (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
  if (!uad) return { model: "", browser: "" };
  let list = uad.brands ?? [];
  let model = "";
  try {
    const h = await uad.getHighEntropyValues?.(["model", "fullVersionList"]);
    model = h?.model ?? "";
    if (h?.fullVersionList?.length) list = h.fullVersionList;
  } catch (_) {
    /* hints refused: brands only */
  }
  const browser = list
    .filter((b) => !/not.?a.?brand/i.test(b.brand))
    .map((b) => `${b.brand} ${b.version}`)
    .join(", ");
  return { model, browser };
}
