// The Quick button at the top of a notebook: the switches you may want at
// hand while writing (what costs battery first), without opening Settings.
import { App, setIcon } from "obsidian";
import type InkPagesPlugin from "./main";
import { openPluginSettings } from "./internals";
import { helperSupported } from "./penhelper";

export interface QuickHost {
  app: App;
  plugin: InkPagesPlugin;
  root(): HTMLElement; // the notebook's view: the panel is drawn over it
  button(): HTMLElement | undefined;
  // asks first when online recognition is still off
  allowReading(then: () => void): void;
  // a switch changed: use it now
  changed(): void;
}

interface Switch {
  name: string;
  note: string;
  get(): boolean;
  set(on: boolean): void;
  paused?: boolean; // the battery saver turns it off for now
}

export class QuickPanel {
  private el: HTMLElement | null = null;
  private doc: Document | null = null;
  constructor(private host: QuickHost) {}

  get open(): boolean {
    return !!this.el?.isConnected;
  }
  toggle() {
    if (this.open) this.close();
    else this.show();
  }
  close() {
    this.el?.remove();
    this.el = null;
    this.host.button()?.setAttribute("aria-expanded", "false");
    this.doc?.removeEventListener("pointerdown", this.outside, true);
    this.doc?.removeEventListener("keydown", this.key, true);
    this.doc = null;
  }
  private outside = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (!this.el?.contains(t) && !this.host.button()?.contains(t) && !t.closest?.(".modal-container")) this.close();
  };
  private key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || this.doc?.querySelector(".modal-container")) return;
    e.stopPropagation();
    this.close();
    this.host.button()?.focus();
  };

  private show() {
    this.close();
    const root = this.host.root();
    const el = root.createDiv({ cls: "ip-layers ip-quick" });
    el.setAttr("role", "dialog");
    el.setAttr("aria-label", "Quick settings");
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.el = el;
    const r = root.getBoundingClientRect();
    const b = this.host.button()?.getBoundingClientRect();
    // under its button, inside the notebook (clear of Obsidian's buttons on a phone)
    const below = parseFloat(getComputedStyle(root).paddingBottom) || 0;
    const top = b ? Math.round(b.bottom - r.top + 6) : 8;
    el.style.top = `${top}px`;
    el.style.right = `${Math.max(8, Math.min(Math.round(b ? r.right - b.right : 8), Math.round(r.width) - 348))}px`;
    el.style.maxHeight = `${Math.max(200, Math.round(r.height - below) - top - 8)}px`;
    this.host.button()?.setAttribute("aria-expanded", "true");
    this.doc = root.ownerDocument;
    this.doc.addEventListener("pointerdown", this.outside, true);
    this.doc.addEventListener("keydown", this.key, true);
    this.draw();
  }

  private switches(): { heading: string; list: Switch[] }[] {
    const pl = this.host.plugin;
    const st = pl.settings;
    const saver = pl.batterySaver;
    const battery: Switch[] = [
      {
        name: "Handwriting to text",
        note: "Reads your writing online. Off: nothing is sent",
        get: () => st.onlineOCR,
        set: (on) => {
          if (on) this.host.allowReading(() => this.save());
          else st.onlineOCR = false; // (reading automatically stops with it)
        },
      },
      {
        name: "Read handwriting automatically",
        note: "Sends each page to be read after you write on it",
        paused: saver,
        get: () => st.onlineOCR && st.autoOcr,
        set: (on) => {
          if (!on) st.autoOcr = false;
          else
            this.host.allowReading(() => {
              st.autoOcr = true;
              this.save();
            });
        },
      },
      {
        name: "Sharp ink when zoomed",
        note: "Draws the page again after each zoom",
        paused: saver,
        get: () => st.sharpZoom !== false,
        set: (on) => (st.sharpZoom = on),
      },
    ];
    if (helperSupported())
      battery.push({
        name: "Instant ink (InkPages Pen app)",
        note: pl.penHelper && !pl.penHelper.connected ? "The app isn't answering. Get it in all settings, below" : "Keeps in touch with the app while you write",
        get: () => st.penHelper !== "off",
        set: (on) => {
          st.penHelper = on ? "on" : "off";
          pl.syncPenHelper();
        },
      });
    return [
      { heading: "Uses battery", list: battery },
      {
        heading: "While you write",
        list: [
          { name: "Stylus only", note: "Fingers move the page, they don't draw", get: () => st.penOnly, set: (on) => (st.penOnly = on) },
          { name: "Hold for a clean shape", note: "Keep the pen still at the end of a shape", get: () => st.shapeHold !== false, set: (on) => (st.shapeHold = on) },
          { name: "Scribble to erase", note: "Scratch out ink side to side", get: () => st.scribbleErase === true, set: (on) => (st.scribbleErase = on) },
          { name: "Snap shapes to grid", note: "Lines and shapes follow the ruling", get: () => st.snapToGrid, set: (on) => (st.snapToGrid = on) },
        ],
      },
    ];
  }

  private save() {
    void this.host.plugin.saveSettings();
    this.host.changed();
    this.draw();
  }

  // Draw the rows again (also when the battery saver changes elsewhere).
  draw() {
    const el = this.el;
    if (!el) return;
    const top = el.scrollTop;
    const had = el.contains(el.ownerDocument.activeElement) ? el.ownerDocument.activeElement?.getAttribute("aria-label") : null;
    el.empty();
    const head = el.createDiv({ cls: "ip-layers-head" });
    head.createSpan({ cls: "ip-layers-title", text: "Quick settings" });
    const x = head.createEl("button", { cls: "ip-layers-x" });
    setIcon(x, "x");
    x.setAttr("aria-label", "Close");
    x.onclick = () => this.close();
    const pl = this.host.plugin;
    this.row(el, {
      name: "Battery saver",
      note: "Pauses reading handwriting, sharp zoom and drawing ahead, on this device",
      get: () => pl.batterySaver,
      set: (on) => pl.setBatterySaver(on),
    });
    for (const g of this.switches()) {
      el.createDiv({ cls: "ip-quick-head", text: g.heading });
      for (const s of g.list) this.row(el, s);
    }
    const all = el.createEl("button", { cls: "ip-quick-all", text: "All InkPages settings…" });
    all.onclick = () => {
      this.close();
      openPluginSettings(this.host.app, pl.manifest.id);
    };
    el.scrollTop = top;
    if (had) [...el.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === had)?.focus();
  }
  private row(el: HTMLElement, s: Switch) {
    const on = s.get() && !s.paused;
    const b = el.createEl("button", { cls: "ip-quick-row" });
    b.setAttr("role", "switch");
    b.setAttr("aria-checked", String(on));
    b.setAttr("aria-label", s.name);
    const text = b.createDiv({ cls: "ip-quick-text" });
    text.createDiv({ cls: "ip-quick-name", text: s.name });
    text.createDiv({ cls: "ip-quick-note", text: s.paused ? (s.get() ? "Paused by the battery saver" : "Off") : s.note });
    b.createDiv({ cls: "ip-quick-sw" + (on ? " ip-on" : ""), text: on ? "On" : "Off" });
    if (s.paused) {
      b.disabled = true;
      return;
    }
    b.onclick = () => {
      s.set(!on);
      this.save();
    };
  }
}
