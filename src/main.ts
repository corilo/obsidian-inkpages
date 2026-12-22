import { PenHelper, helperSupported, HelperLook } from "./penhelper";
import { registerInkEmbeds, inkEmbedPostProcessor } from "./embed";
import { insertNotePage } from "./notepage";
import { NotebookPageSwitcher } from "./switcher";
import { writeBinaryChecked, mb, saveTest } from "./savefile";
import { asciiPdf } from "./asciipdf";
import { newFolder, intoOwnFolder, retargetNotebooks, tidyNotebook } from "./folders";
import type { ViewSpot } from "./view";
import {
  App,
  Plugin,
  PluginSettingTab,
  Setting,
  Menu,
  Notice,
  TFile,
  MarkdownView,
  FuzzySuggestModal,
  Modal,
  normalizePath,
  requestUrl,
} from "obsidian";
import { setRecognizer, testRecognizer, OcrProvider } from "./recognize";
import {
  Notebook,
  Page,
  TemplateId,
  emptyNotebook,
  serializeNotebook,
  uid,
  PAGE_PX,
  UserTemplate,
  PageSize,
} from "./model";
import { InkPagesView, VIEW_TYPE_INK } from "./view";
import { TEMPLATE_LABELS, TEMPLATE_ORDER } from "./templates";
import { BibleSuggest, placePassage } from "./bible/suggest";
import { openBibleInsert } from "./bible/modal";
import { Provider, PROVIDER_LABELS } from "./bible/providers";
import { withTimeout, errText } from "./util";
import { PenPreset, defaultPresets, sanitizePresets } from "./presets";
import { Backups } from "./backup";
import { DeviceCheckModal } from "./devicecheck";
import { OfflineDicts, WORDNET_URL, WORDNET_ID } from "./offline-dict";
import { lookupWord as lookupOnline, DictResult } from "./dict";

interface InkPagesSettings {
  penColor: string;
  penSize: number;
  // BOOX-style pen presets (top bar) and which one is in use
  presets: PenPreset[];
  activePreset: string;
  lastPenPreset: string;
  lastMarkPreset: string;
  // colours you added with "Custom…" in the pen pop-up (newest first)
  customColors: string[];
  // the user's own templates (images / PDF pages)
  userTemplates: UserTemplate[];
  // vault folder for InkPages assets (clip snapshots, template images)
  assetFolder: string;
  showTagMarkers: boolean;
  penOnly: boolean;
  // tool rail on the left (right-handed) or right (left-handed)
  railSide: "left" | "right";
  // a quick sideways finger swipe turns the page (when not zoomed in)
  swipePages: boolean;
  shapeHold: boolean;
  scrollPages: boolean;
  chapterLeft: boolean;
  // the page each notebook was last on (v0.30): path -> page id + index
  lastPages: Record<string, { id: string; i: number; v?: ViewSpot }>;
  // holding the pen's side button (or using its eraser end) erases
  penButtonErases: boolean;
  // what the pen's side button does (absent: from penButtonErases)
  penButton?: "hold" | "toggle" | "off";
  // pen settings: a pop-up under the tapped pen, or a panel along the bottom (tablet)
  penPanel?: "popup" | "sheet";
  // eraser: "stroke" (touch strokes), "lasso" (draw a loop), "box" (rectangle)
  eraserMode: "stroke" | "partial" | "lasso" | "box";
  // partial eraser radius, in A4 page pixels
  eraserSize?: number;
  // scribble-to-erase: a quick back-and-forth scribble over ink with the pen
  // (or highlighter) erases it, without switching to the eraser
  scribbleErase?: boolean;
  // what a scribble erases: "stroke" removes whole strokes it crosses,
  // "partial" rubs out just the ink under the scribble
  scribbleEraseMode?: "stroke" | "partial";
  // 0.46.1: scribble to erase was on by default in 0.46.0 and erased fast
  // handwriting; it is switched off once, then left to the user
  scribbleOptIn?: boolean;
  // handwriting to text (lasso): also add the text to the notebook's note
  ocrToNote?: boolean;
  // show what the soft-keyboard fix measures (troubleshooting)
  kbDebug?: boolean;
  // soft keyboard height correction fitted by hand (grip under the page)
  kbScale?: number;
  // ...or, from v0.42.2, an offset in px from the automatic keyboard top,
  // portrait (p) and landscape (l)
  kbNudge?: { p?: number; l?: number };
  // show the "⇕ fit to keyboard" tab while typing (off: hidden)
  kbGrip?: boolean;
  // two pages side by side when the screen is in landscape
  spreadView: boolean;
  deskColor: "auto" | "light" | "medium" | "dark";
  // one-finger scrolling moves pages up/down only (horizontal locked)
  scrollLock: boolean;
  // all pages in one long column: scroll from one page into the next
  continuous: boolean;
  // draw live ink on a screen-sized low-latency layer
  fastInk: boolean;
  sharpZoom?: boolean;
  // keep backup copies of notebooks in the plugin's folder (S5)
  backups?: boolean;
  // show pen latency numbers in the bottom bar
  showInputStats: boolean;
  // draw a short guessed line ahead of the pen to hide display lag
  penPredict: "off" | "short" | "long";
  // BOOX: link to the InkPages Pen helper app (instant e-ink preview)
  penHelper: "on" | "off";
  // keep drawing InkPages' own live stroke while the helper draws its preview
  penHelperOwnInk: boolean;
  // how the InkPages Pen app draws its quick line
  penHelperStyle: HelperLook["style"];
  penHelperWidth: number; // percent, 50..200
  penHelperShade: HelperLook["shade"];
  penHelperRefreshMs: number; // quick line stays this long after pen-up
  penHelperQuietMs: number; // off this long after Obsidian stops talking
  defaultTemplate: TemplateId;
  defaultPageSize: PageSize;
  // "Insert a handwritten page here": one notebook for every note (a path),
  // or empty for one notebook per note (v0.39)
  notePagesNotebook?: string;
  // index notes show tagged selections as live embeds, not PNG files (v0.39)
  indexEmbeds?: boolean;
  // a PDF notebook's files (the PDF, the notebook, its index note, exports)
  // live together in a folder named after the PDF
  pdfFolders: boolean;
  onlineOCR: boolean;
  // Define: "auto" = offline dictionary first, then online; "offline" =
  // never online; "online" = online only (v0.43)
  dictMode?: "auto" | "offline" | "online";
  ocrLang: string;
  // which online recognizer: Google (free, no setup) or MyScript (the user's
  // own keys from developer.myscript.com) (v0.48)
  ocrProvider?: OcrProvider;
  myscriptAppKey?: string;
  myscriptHmacKey?: string;
  // read pages automatically after writing (keeps handwriting searchable)
  autoOcr: boolean;
  snapToGrid: boolean;
  // Bible
  bibleEnabled: boolean;
  bibleDefault: string;
  bibleTriggerPrefix: string;
  esvApiKey: string;
  nltApiKey: string;
  apiBibleKey: string;
  apiBibleId: string;
  webTranslation: string;
  bibleFormat: "blockquote" | "callout" | "inline";
  bibleVerseNumbers: boolean;
  bibleIncludeRef: boolean;
  bibleIncludeTranslation: boolean;
  bibleIncludeCopyright: boolean;
  // references are links that open Logos Bible Software (v0.49)
  bibleLogosLinks?: boolean;
}

const DEFAULTS: InkPagesSettings = {
  penColor: "#111111",
  penSize: 4,
  presets: [],
  activePreset: "",
  lastPenPreset: "",
  lastMarkPreset: "",
  customColors: [],
  userTemplates: [],
  assetFolder: "InkPages",
  showTagMarkers: true,
  penOnly: true,
  railSide: "left",
  swipePages: true,
  shapeHold: true,
  scrollPages: true,
  chapterLeft: true,
  lastPages: {},
  penButtonErases: true,
  eraserMode: "stroke",
  scribbleErase: false,
  scribbleEraseMode: "stroke",
  spreadView: false,
  deskColor: "auto",
  scrollLock: false,
  continuous: false,
  fastInk: true,
  showInputStats: false,
  penPredict: "off",
  penHelper: "on",
  penHelperOwnInk: false,
  penHelperStyle: "auto",
  penHelperWidth: 100,
  penHelperShade: "pen",
  penHelperRefreshMs: 600,
  penHelperQuietMs: 2500,
  defaultTemplate: "lined",
  defaultPageSize: "a4",
  pdfFolders: true,
  onlineOCR: false,
  ocrLang: "en",
  ocrProvider: "google",
  myscriptAppKey: "",
  myscriptHmacKey: "",
  autoOcr: false,
  snapToGrid: true,
  bibleEnabled: true,
  bibleDefault: "web",
  bibleTriggerPrefix: "",
  esvApiKey: "",
  nltApiKey: "",
  apiBibleKey: "",
  apiBibleId: "",
  webTranslation: "web",
  bibleFormat: "blockquote",
  bibleVerseNumbers: true,
  bibleIncludeRef: true,
  bibleIncludeTranslation: true,
  bibleIncludeCopyright: true,
  bibleLogosLinks: true,
};

export default class InkPagesPlugin extends Plugin {
  settings: InkPagesSettings = DEFAULTS;
  private pdfReady = false;
  penHelper: PenHelper | null = null;
  // lasso copy / cut: kept in memory (any page, any notebook) until replaced
  inkClipboard: { strokes: any[]; texts: any[] } | null = null;
  // backup copies of notebooks (S5)
  backups!: Backups;
  dicts!: OfflineDicts;
  dictUrl = WORDNET_URL; // where the English offline dictionary comes from

  // Start/stop the link to the InkPages Pen app (BOOX, Android only). It
  // follows whichever InkPages notebook is the active tab.
  syncPenHelper() {
    const want = helperSupported() && this.settings.penHelper !== "off";
    if (want && !this.penHelper) {
      const active = () => this.app.workspace.getActiveViewOfType(InkPagesView);
      this.penHelper = new PenHelper(
        () => active()?.helperState() ?? null,
        () => !!active()?.isDrawingNow(),
        undefined,
        (list) => active()?.appErases(list) ?? []
      );
      this.penHelper.start();
    } else if (!want && this.penHelper) {
      this.penHelper.stop();
      this.penHelper = null;
    }
  }

  openDeviceCheck() {
    const st = this.settings;
    new DeviceCheckModal(this.app, {
      pluginVersion: this.manifest.version,
      settings: {
        "instant ink layer": st.fastInk !== false ? "on" : "off",
        "draw ahead": st.penPredict,
        "pen only": st.penOnly ? "on" : "off",
        "Pen app link": st.penHelper,
        "sharp zoom": st.sharpZoom !== false ? "on" : "off",
      },
      penApp: async () => {
        if (!helperSupported()) return "not Android";
        if (st.penHelper === "off" || !this.penHelper) return "link off";
        const r = await this.penHelper.ping().catch(() => null);
        return r ? `${r.version ?? "?"} running${r.button ? `, button: ${r.button}` : ""}` : `no answer (${this.penHelper.lastError || "not running"})`;
      },
    }).open();
  }

  // Define: the meaning of a word, from the offline dictionaries and/or
  // online (Settings → Dictionary). Throws a message to show when it can't.
  async lookupWord(raw: string): Promise<DictResult | null> {
    const mode = this.settings.dictMode || "auto";
    const have = (await this.dicts.list()).length > 0;
    if (mode !== "online" && have) {
      const r = await this.dicts.lookup(raw);
      if (r || mode === "offline") return r;
    }
    if (mode === "offline") throw new Error("No offline dictionary yet: download one in Settings → InkPages → Dictionary.");
    try {
      return await lookupOnline(raw);
    } catch (_) {
      throw new Error(
        have && mode === "auto"
          ? "Not in your offline dictionary, and there is no connection to look further."
          : have
            ? "No connection: the online dictionary needs the internet. Your offline dictionary works without one (Settings → InkPages → Dictionary → Look words up)."
            : "No connection: the online dictionary needs the internet. For look-ups without one, download the offline dictionary (Settings → InkPages → Dictionary)."
      );
    }
  }

  // An offline dictionary being installed: what it is doing now (shown in
  // a notice and in Settings), and who wants to know.
  dictBusy: string | null = null;
  dictWatchers = new Set<() => void>();
  private dictStatus(msg: string | null, n?: Notice) {
    this.dictBusy = msg;
    if (msg && n) n.setMessage(msg);
    for (const f of this.dictWatchers) f();
  }

  // The download, with its progress. fetch() gives the progress (GitHub
  // allows it from any page); if it can't be used, Obsidian's requestUrl.
  private async fetchDictionary(url: string, say: (m: string) => void): Promise<ArrayBuffer> {
    let status = 0;
    try {
      const ctl = new AbortController();
      let timer = window.setTimeout(() => ctl.abort(), 60_000);
      const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
      status = res.status;
      if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
      const total = Number(res.headers.get("content-length")) || 0;
      const reader = res.body.getReader();
      const parts: Uint8Array[] = [];
      let n = 0;
      let shown = -1;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => ctl.abort(), 60_000); // 60 s without data: give up
        parts.push(value);
        n += value.length;
        const pct = total ? Math.floor((n * 100) / total) : -1;
        if (pct !== shown) {
          shown = pct;
          say(total ? `Downloading… ${pct}%` : `Downloading… ${mb(n)}`);
        }
      }
      window.clearTimeout(timer);
      const out = new Uint8Array(n);
      let o = 0;
      for (const p of parts) {
        out.set(p, o);
        o += p.length;
      }
      return out.buffer;
    } catch (e) {
      if (status && status !== 200) throw e; // the server said no: requestUrl won't do better
      say("Downloading…");
      const r = await withTimeout(requestUrl({ url, method: "GET", throw: false }), 180_000, "the download took over 3 minutes");
      if (r.status !== 200) throw new Error(`the server answered ${r.status}`);
      return r.arrayBuffer;
    }
  }

  async downloadEnglishDictionary(): Promise<void> {
    if (this.dictBusy) return;
    const n = new Notice("Downloading the English dictionary (6.4 MB)…", 0);
    const say = (m: string) => this.dictStatus(m, n);
    const t0 = Date.now();
    try {
      say("Downloading…");
      const data = await this.fetchDictionary(this.dictUrl, say);
      const info = await this.dicts.installIpd(data, say);
      n.hide();
      new Notice(`Offline dictionary ready: ${info.name}, ${info.count.toLocaleString()} words (${Math.round((Date.now() - t0) / 1000)} s). Define now works without a connection.`, 8000);
    } catch (e) {
      n.hide();
      new Notice(`The English dictionary wasn't installed: ${errText(e).replace(/\.$/, "")}. Check the connection and try again.`, 12000);
      throw e;
    } finally {
      this.dictStatus(null);
    }
  }

  // a dictionary file from the vault: StarDict (.ifo, with its other files
  // next to it) or an InkPages dictionary (.ipd.gz, e.g. downloaded by hand)
  async addDictionaryFile(f: TFile): Promise<void> {
    if (this.dictBusy) return;
    const n = new Notice(`Adding ${f.name}…`, 0);
    const say = (m: string) => this.dictStatus(m, n);
    try {
      say(`Adding ${f.name}…`);
      const info = /\.ipd\.gz$/i.test(f.name)
        ? await this.dicts.installIpd(await this.app.vault.adapter.readBinary(f.path), say)
        : await this.dicts.installStarDict(f.path, say);
      n.hide();
      new Notice(`Offline dictionary added: ${info.name} (${info.count.toLocaleString()} words). You can delete its files from the vault now.`, 9000);
    } catch (e) {
      n.hide();
      new Notice(`That dictionary wasn't added: ${errText(e)}`, 12000);
      throw e;
    } finally {
      this.dictStatus(null);
    }
  }

  async onload() {
    await this.loadSettings();
    this.backups = new Backups(this.app, this.manifest.dir || `${this.app.vault.configDir}/plugins/${this.manifest.id}`);
    this.dicts = new OfflineDicts(this.app.vault.adapter, `${this.manifest.dir || `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/dict`);
    // Obsidian is quitting: let open notebooks finish saving first
    this.registerEvent(
      this.app.workspace.on("quit", (tasks) => {
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
          const v = leaf.view as InkPagesView;
          if (typeof v.saveNow === "function") tasks.add(() => v.saveNow());
        }
      })
    );
    this.app.workspace.onLayoutReady(() => this.syncPenHelper());

    this.registerView(
      VIEW_TYPE_INK,
      (leaf) => new InkPagesView(leaf, this)
    );
    this.registerExtensions(["ink"], VIEW_TYPE_INK);
    // notebook pages inside Markdown notes: ![[Notebook.ink#p=…]]
    if (!registerInkEmbeds(this)) this.registerMarkdownPostProcessor(inkEmbedPostProcessor(this));

    this.addRibbonIcon("pencil", "InkPages", (evt) =>
      this.showCreateMenu(evt)
    );

    // What this device gives InkPages: pen samples, lateness, frame rate,
    // the pen button, palm touches (S1, S4). Makes a report to send.
    this.addCommand({
      id: "inkpages-device-check",
      name: "Device check (pen, refresh, pen button)",
      callback: () => this.openDeviceCheck(),
    });

    // Which ways of saving a file work on this device (BOOX: exports came out
    // cut short). Leaves the test files in "InkPages save test/".
    this.addCommand({
      id: "inkpages-save-test",
      name: "Test saving PDFs on this device",
      callback: async () => {
        const n = new Notice("InkPages: testing ways of saving a 3 MB file…", 0);
        try {
          const lines = await saveTest(this.app);
          n.hide();
          const m = new Modal(this.app);
          m.titleEl.setText("Saving files on this device");
          for (const l of lines) m.contentEl.createDiv({ text: l });
          m.contentEl.createEl("p", {
            text: "OK means the whole file was read back from the disk. Take a photo of this and send it to the developer if exports don't work.",
          });
          m.open();
        } catch (e) {
          n.hide();
          new Notice(`InkPages: the save test failed: ${errText(e)}`, 15000);
        }
      },
    });

    // every notebook and its titled / tagged / bookmarked pages (v0.39)
    this.addCommand({
      id: "inkpages-goto-page",
      name: "Go to a notebook page…",
      callback: () => new NotebookPageSwitcher(this.app).open(),
    });

    // A handwritten page inside a Markdown note (v0.39)
    this.addCommand({
      id: "inkpages-insert-note-page",
      name: "Insert a handwritten page here",
      editorCheckCallback: (checking, editor, ctx) => {
        const note = ctx.file;
        if (!note || note.extension !== "md") return false;
        if (!checking)
          void insertNotePage(
            this.app,
            editor,
            note,
            {
              pageSize: this.settings.defaultPageSize,
              template: this.settings.defaultTemplate,
              single: this.settings.notePagesNotebook || "",
            },
            (path) => {
              for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
                const v = leaf.view as InkPagesView;
                if (v.file?.path === path) return v;
              }
              return null;
            }
          );
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        const note = info.file;
        if (!note || note.extension !== "md") return;
        menu.addItem((i) =>
          i
            .setTitle("Insert a handwritten page here")
            .setIcon("pen-tool")
            .onClick(() =>
              (this.app as any).commands?.executeCommandById?.(`${this.manifest.id}:inkpages-insert-note-page`)
            )
        );
      })
    );

    this.addCommand({
      id: "inkpages-new-notebook",
      name: "New blank notebook",
      callback: () => this.createBlankNotebook(),
    });

    // The "does it all" import: pick a PDF from the device, copy it into the
    // vault, and open it as an annotatable notebook — one step.
    this.addCommand({
      id: "inkpages-import-pdf",
      name: "Import a PDF (from this device) and open it",
      callback: () => this.importPdfFromDevice(),
    });

    this.addCommand({
      id: "inkpages-open-vault-pdf",
      name: "Annotate a PDF already in the vault",
      callback: () => this.pickPdfToImport(),
    });

    // Bible reference recognition while typing in markdown notes
    this.registerEditorSuggest(new BibleSuggest(this));
    this.addCommand({
      id: "inkpages-insert-bible",
      name: "Insert Bible passage…",
      callback: () => this.insertBibleCommand(),
    });

    // Right-click a PDF in the file explorer → import
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "pdf") {
          menu.addItem((item) =>
            item
              .setTitle("Annotate with InkPages")
              .setIcon("pencil")
              .onClick(() => this.importPdf(file))
          );
        }
      })
    );

    // Keep the companion index note with its notebook when it is renamed or
    // moved (Obsidian updates the links inside it).
    this.registerEvent(
      this.app.vault.on("rename", async (file, oldPath) => {
        if (file instanceof TFile && file.extension.toLowerCase() === "pdf") {
          await this.pdfMoved(oldPath, file.path);
          return;
        }
        if (!(file instanceof TFile) || file.extension !== "ink") return;
        void this.backups.moved(oldPath, file.path);
        const lp = this.settings.lastPages;
        if (lp && lp[oldPath]) {
          lp[file.path] = lp[oldPath];
          delete lp[oldPath];
          this.saveLastPagesSoon();
        }
        const oldMd = oldPath.replace(/\.ink$/i, ".md");
        const newMd = file.path.replace(/\.ink$/i, ".md");
        const md = this.app.vault.getAbstractFileByPath(oldMd);
        if (md instanceof TFile && !this.app.vault.getAbstractFileByPath(newMd)) {
          try {
            await this.app.fileManager.renameFile(md, newMd);
          } catch (e) {
            console.error("InkPages: could not move the index note", e);
          }
        }
      })
    );

    // Right-click a notebook → open its index note
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "ink") {
          menu.addItem((item) =>
            item
              .setTitle("Open InkPages index note")
              .setIcon("file-text")
              .onClick(async () => {
                const md = this.app.vault.getAbstractFileByPath(file.path.replace(/\.ink$/i, ".md"));
                if (md instanceof TFile) await this.app.workspace.getLeaf(true).openFile(md);
                else new Notice("This notebook has no index note yet. Tag a page or open it and use Insert → Open index note.");
              })
          );
        }
      })
    );

    this.addCommand({
      id: "inkpages-split-view",
      name: "Split view: the book, another page or a note beside this page",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) v.toggleSplit();
        return true;
      },
    });
    this.addCommand({
      id: "inkpages-export-text",
      name: "Export this notebook's text (Markdown)",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) void v.exportText();
        return true;
      },
    });
    this.addCommand({
      id: "inkpages-tidy-folder",
      name: "Put this notebook, its PDF and exports in one folder",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v || !v.file) return false;
        if (!checking) void this.tidyNotebook(v);
        return true;
      },
    });

    this.addCommand({
      id: "inkpages-open-index-note",
      name: "Open the index note of this notebook",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) void v.openIndexNote();
        return true;
      },
    });

    const viewCmd = (id: string, name: string, run: (v: InkPagesView) => void) =>
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const v = this.app.workspace.getActiveViewOfType(InkPagesView);
          if (!v) return false;
          if (!checking) run(v);
          return true;
        },
      });
    viewCmd("inkpages-bookmark", "Bookmark this page (on/off)", (v) => v.toggleBookmark());
    viewCmd("inkpages-next-bookmark", "Go to the next bookmarked page", (v) => v.stepBookmark(1));
    viewCmd("inkpages-prev-bookmark", "Go to the previous bookmarked page", (v) => v.stepBookmark(-1));
    viewCmd("inkpages-search", "Search this notebook", (v) => v.openSearch());
    viewCmd("inkpages-page-to-text", "Handwriting to text: this page", (v) => v.pageToText());
    viewCmd("inkpages-notebook-to-text", "Handwriting to text: whole notebook (makes it searchable)", (v) => v.notebookToText());
    viewCmd("inkpages-selection-to-text", "Handwriting to text: lasso selection", (v) => v.selectionToTextFlow());

    this.addCommand({
      id: "inkpages-ruler",
      name: "Ruler on/off",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) v.toggleRuler();
        return true;
      },
    });
    this.addCommand({
      id: "inkpages-continuous",
      name: "Continuous scrolling (pages in one long column) on/off",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) v.toggleContinuous();
        return true;
      },
    });

    // PDF ink round trip (BOOX NeoReader, Acrobat, Xodo…)
    this.addCommand({
      id: "inkpages-export-editable-ink",
      name: "Export PDF with editable ink (NeoReader, Acrobat…)",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) void v.exportPdf("annots");
        return true;
      },
    });
    this.addCommand({
      id: "inkpages-import-pdf-ink",
      name: "Import ink written on this notebook's PDF",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v || !v.hasSourcePdf()) return false;
        if (!checking) void v.importPdfInk(null);
        return true;
      },
    });

    // lasso clipboard (assign hotkeys in Settings → Hotkeys if you like;
    // in the notebook Ctrl/Cmd+C, X, V work too)
    const selCmd = (id: string, name: string, can: (v: InkPagesView) => boolean, run: (v: InkPagesView) => void) =>
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const v = this.app.workspace.getActiveViewOfType(InkPagesView);
          if (!v || !can(v)) return false;
          if (!checking) run(v);
          return true;
        },
      });
    selCmd("inkpages-copy-selection", "Copy the lasso selection", (v) => v.hasSelection(), (v) => v.copySelection());
    selCmd("inkpages-cut-selection", "Cut the lasso selection", (v) => v.hasSelection(), (v) => v.cutSelection());
    selCmd("inkpages-pen-show-area", "InkPages Pen: show where instant ink works", () => !!this.penHelper, (v) => v.showHelperArea());
    selCmd("inkpages-paste-selection", "Paste handwriting / text here", () => !!this.inkClipboard, (v) => v.pasteClip());

    this.addSettingTab(new InkPagesSettingTab(this.app, this));
  }

  onunload() {
    this.penHelper?.stop();
    this.penHelper = null;
  }

  private async insertBibleCommand() {
    const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
    const editor = mdView?.editor;
    const initial = editor?.getSelection() || "";
    const got = await openBibleInsert(this.app, this, initial);
    if (!got) return;
    const md = got.text;
    if (editor) placePassage(editor, editor.getCursor("from"), editor.getCursor("to"), md, got.linkOnly || this.settings.bibleFormat === "inline");
    else {
      try {
        await navigator.clipboard.writeText(md);
        new Notice("No note focused — passage copied to clipboard.");
      } catch (_) {
        new Notice("No markdown note is focused to insert into.");
      }
    }
  }


  // settings that change the view's layout: apply to the open notebooks
  refreshLayout() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      const v = leaf.view as any;
      if (v && typeof v.applyLayoutSettings === "function") v.applyLayoutSettings();
    }
  }

  async ensurePdfReady() {
    if (this.pdfReady) return;
    const { initPdfWorker } = await import("./pdfjs");
    await initPdfWorker(this.app, this.manifest.dir);
    this.pdfReady = true;
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.settings.presets = sanitizePresets(this.settings.presets);
    if (!Array.isArray(this.settings.userTemplates)) this.settings.userTemplates = [];
    this.settings.customColors = (Array.isArray(this.settings.customColors) ? this.settings.customColors : [])
      .filter((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
      .slice(0, 8);
    if (!["stroke", "partial", "lasso", "box"].includes(this.settings.eraserMode)) this.settings.eraserMode = "stroke";
    if (this.settings.scribbleEraseMode !== "partial") this.settings.scribbleEraseMode = "stroke";
    if (!this.settings.scribbleOptIn) {
      this.settings.scribbleErase = false;
      this.settings.scribbleOptIn = true;
    }
    if (!this.settings.presets.some((p) => p.id === this.settings.activePreset))
      this.settings.activePreset = this.settings.presets[0].id;
    if (this.settings.ocrProvider !== "myscript") this.settings.ocrProvider = "google";
    this.applyRecognizer();
  }
  async saveSettings() {
    this.applyRecognizer();
    await this.saveData(this.settings);
  }
  private applyRecognizer() {
    const s = this.settings;
    setRecognizer({ provider: s.ocrProvider || "google", myscriptAppKey: s.myscriptAppKey, myscriptHmacKey: s.myscriptHmacKey });
  }

  // ---- last page per notebook --------------------------------------------------
  // Kept in the plugin's data, not in the notebook: turning a page must not
  // rewrite (and sync) the notebook file.
  private lastPagesTimer: number | null = null;
  lastPageOf(path: string): { id: string; i: number; v?: ViewSpot } | null {
    return this.settings.lastPages?.[path] ?? null;
  }
  // `v`: the zoom and the spot on the page (kept when only the page changes)
  rememberPage(path: string, id: string, i: number, v?: ViewSpot) {
    const lp = (this.settings.lastPages ||= {});
    const cur = lp[path];
    if (cur && cur.id === id && cur.i === i && (!v || JSON.stringify(v) === JSON.stringify(cur.v))) return;
    delete lp[path]; // re-insert: the most recent ones are last
    lp[path] = { id, i, ...(v ? { v } : cur?.v ? { v: cur.v } : {}) };
    const keys = Object.keys(lp);
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete lp[k];
    this.saveLastPagesSoon();
  }
  private saveLastPagesSoon() {
    if (this.lastPagesTimer !== null) window.clearTimeout(this.lastPagesTimer);
    this.lastPagesTimer = window.setTimeout(() => {
      this.lastPagesTimer = null;
      void this.saveSettings();
    }, 2000);
  }

  // ---- notebook creation ----------------------------------------------------
  private async uniquePath(base: string, ext: string): Promise<string> {
    let p = normalizePath(`${base}.${ext}`);
    let n = 2;
    while (await this.app.vault.adapter.exists(p)) {
      p = normalizePath(`${base} ${n}.${ext}`);
      n++;
    }
    return p;
  }

  private async createBlankNotebook() {
    const nb = emptyNotebook(
      this.settings.defaultPageSize,
      this.settings.defaultTemplate
    );
    const folder = this.app.workspace.getActiveFile()?.parent?.path ?? "";
    const base = (folder ? folder + "/" : "") + "Handwritten note";
    const path = await this.uniquePath(base, "ink");
    const file = await this.app.vault.create(path, serializeNotebook(nb));
    await this.openInk(file);
  }

  private showCreateMenu(evt: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i
        .setTitle("New blank notebook")
        .setIcon("file-plus")
        .onClick(() => this.createBlankNotebook())
    );
    menu.addItem((i) =>
      i
        .setTitle("Import a PDF (from this device)…")
        .setIcon("file-down")
        .onClick(() => this.importPdfFromDevice())
    );
    menu.addItem((i) =>
      i
        .setTitle("Annotate a PDF already in the vault…")
        .setIcon("folder-open")
        .onClick(() => this.pickPdfToImport())
    );
    if (evt instanceof MouseEvent) menu.showAtMouseEvent(evt);
    else menu.showAtPosition({ x: 0, y: 0 });
  }

  // Open the device's native file picker, copy the chosen PDF into the vault,
  // then open it as a notebook. Works on desktop and on mobile/Boox (Obsidian
  // runs in a WebView, so a file <input> opens the system picker).
  private importPdfFromDevice() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.hide();
    input.addEventListener("change", async () => {
      const chosen = input.files && input.files[0];
      input.remove();
      if (!chosen) return;
      try {
        new Notice("Reading PDF…");
        const buf = await chosen.arrayBuffer();
        const folder = this.app.workspace.getActiveFile()?.parent?.path ?? "";
        const rawName =
          chosen.name.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "_") ||
          "Imported PDF";
        if (!buf || buf.byteLength === 0) {
          new Notice(
            "InkPages: the picked file came through empty (0 bytes). Try copying the PDF to the device's storage first, then import it again.",
            12000
          );
          return;
        }
        let base = (folder ? folder + "/" : "") + rawName;
        // its own folder: the PDF, its notebook and index note, exports
        if (this.settings.pdfFolders) base = (await this.newFolder(base)) + "/" + rawName;
        const destPath = await this.uniquePath(base, "pdf");
        // createBinary returns the new file directly — don't look it up by path
        // (on mobile the vault index can lag behind the write).
        const { ok, file: tf, why } = await writeBinaryChecked(this.app, destPath, buf, "the PDF", () =>
          asciiPdf(new Uint8Array(buf))
        );
        if (!ok || !tf) {
          new Notice(
            `InkPages: the PDF wasn't copied into the vault (${mb(buf.byteLength)})` + (why ? `: ${why}` : "") + ".",
            15000
          );
          return;
        }
        // reuse the bytes we already hold instead of re-reading the file
        await this.importPdf(tf, buf, true);
      } catch (e) {
        console.error("InkPages: device PDF import failed", e);
        new Notice(`InkPages could not import that PDF: ${errText(e)}`, 12000);
      }
    });
    // Safari/WebView needs the element in the DOM before click().
    document.body.appendChild(input);
    input.click();
  }

  private pickPdfToImport() {
    const pdfs = this.app.vault
      .getFiles()
      .filter((f) => f.extension === "pdf");
    if (pdfs.length === 0) {
      new Notice("No PDFs found in your vault. Add one first.");
      return;
    }
    new PdfPickerModal(this.app, pdfs, (f) => this.importPdf(f)).open();
  }

  // `placed`: the PDF was just put where it belongs (device import), don't move it
  async importPdf(pdf: TFile, bytesIn?: ArrayBuffer, placed = false) {
    const progress = new Notice("Importing PDF…", 0);
    try {
      if (this.settings.pdfFolders && !placed) await this.intoOwnFolder(pdf);
      await this.ensurePdfReady();
      const bytes = bytesIn ?? (await this.app.vault.adapter.readBinary(pdf.path));
      if (!bytes || bytes.byteLength === 0)
        throw new Error(`"${pdf.name}" is empty (0 bytes)`);
      const mb = (bytes.byteLength / 1048576).toFixed(1);
      progress.setMessage(`Opening ${pdf.name} (${mb} MB)…`);
      const { loadPdfFromVault, getPageSize } = await import("./pdfjs-vault");
      const loaded = await withTimeout(
        loadPdfFromVault(this.app, pdf.path, bytes, !bytesIn),
        90000,
        "opening the PDF timed out"
      );
      if (loaded.repaired)
        new Notice(`${pdf.name} is slightly damaged; InkPages repaired it to open it (the file itself is unchanged).`, 8000);
      const pages: Page[] = [];
      const targetW = PAGE_PX.a4.w;
      for (let i = 1; i <= loaded.numPages; i++) {
        if (i % 20 === 0)
          progress.setMessage(`Reading pages… ${i} / ${loaded.numPages}`);
        let h = PAGE_PX.a4.h;
        try {
          const { pdfWidth, pdfHeight } = await withTimeout(
            getPageSize(loaded.doc, i),
            15000,
            `page ${i} timed out`
          );
          h = Math.round(targetW * (pdfHeight / pdfWidth));
        } catch (_) {
          /* ignore */
        }
        pages.push({
          id: uid(),
          kind: "pdf",
          w: targetW,
          h,
          pdfPage: i,
          strokes: [],
        });
      }
      const nb: Notebook = {
        version: 2,
        pageSize: this.settings.defaultPageSize,
        defaultTemplate: this.settings.defaultTemplate,
        source: { path: pdf.path },
        pages,
      };
      const base =
        (pdf.parent?.path ? pdf.parent.path + "/" : "") + pdf.basename;
      const path = await this.uniquePath(base + " (notes)", "ink");
      const file = await this.app.vault.create(path, serializeNotebook(nb));
      progress.hide();
      await this.openInk(file);
      new Notice(`Imported ${loaded.numPages} page(s) from ${pdf.name} (${mb} MB).`);
    } catch (e) {
      progress.hide();
      console.error("InkPages import failed", e);
      new Notice(`InkPages import failed: ${errText(e)}`, 12000);
    }
  }

  // ---- one folder per PDF notebook (see folders.ts) -------------------------
  private newFolder(path: string): Promise<string> {
    return newFolder(this.app, path);
  }
  async intoOwnFolder(pdf: TFile): Promise<void> {
    const dir = await intoOwnFolder(this.app, pdf);
    if (dir) new Notice(`InkPages: ${pdf.name} is now in its own folder, "${dir}", with its notebook.`, 6000);
  }
  // A PDF was renamed or moved: notebooks made from it follow.
  private async pdfMoved(oldPath: string, newPath: string) {
    const open = new Set<string>();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      const v = leaf.view;
      if (!(v instanceof InkPagesView)) continue;
      if (v.file) open.add(v.file.path);
      v.sourceMoved(oldPath, newPath);
    }
    await retargetNotebooks(this.app, oldPath, newPath, open);
  }
  // Command: this notebook, its PDF, index note and exports into one folder.
  async tidyNotebook(v: InkPagesView) {
    if (!v.file) return;
    const r = await tidyNotebook(this.app, v.file, v.nb.source?.path);
    new Notice(
      r.moved ? `InkPages: moved ${r.moved} file(s) into "${r.dir}".` : `InkPages: this notebook's files are already together in "${r.dir || "/"}".`,
      6000
    );
  }

  private async openInk(file: TFile) {
    const leaf = this.app.workspace.getLeaf(true);
    await leaf.openFile(file);
  }
}

class IfoPickerModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private files: TFile[], private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder("Pick the dictionary's .ifo (or .ipd.gz) file…");
  }
  getItems() {
    return this.files;
  }
  getItemText(f: TFile) {
    return f.path;
  }
  onChooseItem(f: TFile) {
    this.onPick(f);
  }
}

class PdfPickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private pdfs: TFile[],
    private onPick: (f: TFile) => void
  ) {
    super(app);
    this.setPlaceholder("Pick a PDF to annotate…");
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

class InkPagesSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: InkPagesPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Guide and support")
      .setDesc("The full guide is online. InkPages is free and open source: help support its development and maintenance by donating.")
      .addButton((b) => b.setButtonText("Open the guide").onClick(() => window.open("https://corilo.github.io/obsidian-inkpages/")))
      .addButton((b) => b.setButtonText("♥ Sponsor").onClick(() => window.open("https://github.com/sponsors/corilo")))
      .addButton((b) => b.setButtonText("♥ PayPal").onClick(() => window.open("https://paypal.me/YuriCorilo")));

    new Setting(containerEl)
      .setName("Stylus only (palm rejection)")
      .setDesc(
        "On: the pen draws, and fingers pan/pinch-zoom the page (recommended for Boox). " +
          "Off: a single finger also draws, two fingers still pinch-zoom."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.penOnly).onChange(async (v) => {
          this.plugin.settings.penOnly = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Tool rail side")
      .setDesc("Left suits right-handed writing; right keeps the rail away from a left hand.")
      .addDropdown((d) =>
        d
          .addOption("left", "Left (right-handed)")
          .addOption("right", "Right (left-handed)")
          .setValue(this.plugin.settings.railSide)
          .onChange(async (v) => {
            this.plugin.settings.railSide = v === "right" ? "right" : "left";
            await this.plugin.saveSettings();
            this.plugin.refreshLayout();
          })
      );

    new Setting(containerEl)
      .setName("Swipe to turn pages")
      .setDesc(
        "A quick sideways finger swipe turns the page while the page fits the width (not zoomed in). " +
          "Zoomed in, a swipe pans as before."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.swipePages).onChange(async (v) => {
          this.plugin.settings.swipePages = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Scroll past a page to turn it")
      .setDesc(
        "Scrolling (finger or mouse wheel) well past the bottom of a page opens the next page at its top; " +
          "past the top, the previous page at its bottom. Always on with scroll lock."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.scrollPages).onChange(async (v) => {
          this.plugin.settings.scrollPages = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Page in the chapter")
      .setDesc("On PDF notebooks with a table of contents, show by the page slider which page of its chapter you are on (1/6 on the chapter's first page, 6/6 on its last).")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.chapterLeft).onChange(async (v) => {
          this.plugin.settings.chapterLeft = v;
          await this.plugin.saveSettings();
          this.plugin.refreshLayout();
        })
      );

    new Setting(containerEl)
      .setName("Hold to make a clean shape")
      .setDesc(
        "Draw a line, box, circle, triangle or arrow with the pen or highlighter and keep the pen still " +
          "for a moment at the end: it turns into a clean shape. Lift without pausing to keep it as drawn. " +
          "Undo brings the hand-drawn one back."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.shapeHold).onChange(async (v) => {
          this.plugin.settings.shapeHold = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Scribble to erase")
      .setDesc(
        "Without switching to the eraser, scratch out ink with the pen or highlighter: go side to side " +
          "across it at least three times, on top of the ink, and it is erased when you lift the pen. " +
          "Handwriting never does that, so it still writes. Undo brings it back. Also in the Erase menu."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.scribbleErase === true).onChange(async (v) => {
          this.plugin.settings.scribbleErase = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Scribble erases")
      .setDesc(
        "What a scribble takes out. Whole strokes it crosses: the simplest and most predictable. " +
          "Just the ink under the scribble: rubs out only the covered part, splitting strokes."
      )
      .addDropdown((d) =>
        d
          .addOption("stroke", "Whole strokes it crosses")
          .addOption("partial", "Just the ink under the scribble")
          .setValue(this.plugin.settings.scribbleEraseMode === "partial" ? "partial" : "stroke")
          .onChange(async (v) => {
            this.plugin.settings.scribbleEraseMode = v as "stroke" | "partial";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Low-latency ink")
      .setDesc(
        "Draw the stroke you're writing on a separate screen-sized layer that the system can " +
          "show without waiting for the rest of the page (fastest on most devices). Turn off " +
          "to compare, if writing feels slower with it."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.fastInk !== false).onChange(async (v) => {
          this.plugin.settings.fastInk = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Sharp ink when zoomed")
      .setDesc(
        "When you zoom in past the page's fitted size, redraw what is on screen (ink, lines, PDF) " +
          "at full screen resolution once the page stops moving. Off: the page is enlarged as is, " +
          "which is a little softer but saves one redraw (and one e-ink refresh) after each zoom."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.sharpZoom !== false).onChange(async (v) => {
          this.plugin.settings.sharpZoom = v;
          await this.plugin.saveSettings();
          this.plugin.refreshLayout();
        })
      );

    new Setting(containerEl)
      .setName("Backup copies of notebooks")
      .setDesc(
        "Before InkPages first saves over a notebook you opened, and then at most every 10 minutes, " +
          `it keeps a copy in its own folder (${this.plugin.manifest.dir || `${this.app.vault.configDir}/plugins/inkpages`}/backups, the 12 most ` +
          "recent notebooks). A notebook that can't be read offers to restore one. Big notebooks " +
          "take as much space again."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.backups !== false).onChange(async (v) => {
          this.plugin.settings.backups = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Draw ahead of the pen")
      .setDesc(
        "While you write, draw a short guessed line past the last pen sample and " +
          "replace it with the real ink as samples arrive. Off by default: the guess " +
          "overshoots on sharp turns, especially on e-ink. Needs Low-latency ink."
      )
      .addDropdown((d) =>
        d
          .addOptions({
            off: "Off",
            short: "A little (25 ms)",
            long: "More (50 ms)",
          })
          .setValue(this.plugin.settings.penPredict || "off")
          .onChange(async (v) => {
            this.plugin.settings.penPredict = v as any;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("BOOX: InkPages Pen app").setHeading();
    new Setting(containerEl)
      .setName("Instant ink with the InkPages Pen app")
      .setDesc(
        "On a BOOX, the free InkPages Pen app draws your stroke straight onto the e-ink " +
          "screen while you write, with no lag, the way BOOX Notes does. InkPages tells it " +
          "where the page is and which pen you hold, so it never draws on menus, toolbars " +
          "or other apps. Install the app, open it once, then leave this on."
      )
      .addDropdown((d) =>
        d
          .addOptions({ on: "On", off: "Off" })
          .setValue(this.plugin.settings.penHelper || "on")
          .onChange(async (v) => {
            this.plugin.settings.penHelper = v as any;
            await this.plugin.saveSettings();
            this.plugin.syncPenHelper();
          })
      )
      .addButton((b) =>
        b.setButtonText("Test").onClick(async () => {
          if (!helperSupported()) return new Notice("The InkPages Pen app is for BOOX (Android) tablets.");
          this.plugin.syncPenHelper();
          const h = this.plugin.penHelper;
          if (!h) return new Notice("Turn the setting on first.");
          const r = await h.ping();
          new Notice(
            r
              ? `InkPages Pen ${r.version ?? ""} is running` +
                  (r.cal ? ` (screen offset ${r.cal[0]}, ${r.cal[1]} px).` : ".") +
                  (r.button ? ` Pen button: ${r.button}.` : "") +
                  " Open a notebook and write."
              : `No answer from the InkPages Pen app (${h.lastError || "not running"}). ` +
                  "Open the app once on the tablet; if it is open, restart Obsidian.",
            10000
          );
        })
      );
    new Setting(containerEl)
      .setName("Quick line: brush")
      .setDesc(
        "How the app draws while you write. “Match my pen” uses an even pencil line for " +
          "pencil and low-pressure pens and a pressure fountain pen otherwise. The finished " +
          "stroke always uses your InkPages pen."
      )
      .addDropdown((d) =>
        d
          .addOptions({
            auto: "Match my pen",
            pencil: "Pencil (even width)",
            fountain: "Fountain pen (pressure)",
            brush: "Brush (pressure, soft)",
            charcoal: "Charcoal (textured)",
            marker: "Marker (wide, flat)",
          })
          .setValue(this.plugin.settings.penHelperStyle || "auto")
          .onChange(async (v) => {
            this.plugin.settings.penHelperStyle = v as any;
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName("Quick line: width")
      .setDesc("Relative to your pen's width at the current zoom. 100% = the same.")
      .addSlider((sl) =>
        sl
          .setLimits(50, 200, 10)
          .setValue(this.plugin.settings.penHelperWidth ?? 100)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.penHelperWidth = v;
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName("Quick line: darkness")
      .setDesc("Light pen colours can be hard to see on e-ink while you write; this only changes the quick line.")
      .addDropdown((d) =>
        d
          .addOptions({ pen: "My pen's colour", black: "Black", dark: "Dark grey", grey: "Grey" })
          .setValue(this.plugin.settings.penHelperShade || "pen")
          .onChange(async (v) => {
            this.plugin.settings.penHelperShade = v as any;
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName("Quick line: stays after lifting the pen (ms)")
      .setDesc(
        "How long the screen keeps the quick line before it refreshes to show InkPages' " +
          "finished stroke. Shorter feels snappier; too short (under ~300 ms) can flash an " +
          "empty spot before the finished stroke appears, and more refreshes cost battery. Default 600."
      )
      .addSlider((sl) =>
        sl
          .setLimits(150, 3000, 50)
          .setValue(this.plugin.settings.penHelperRefreshMs ?? 600)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.penHelperRefreshMs = v;
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName("Switch off after leaving Obsidian (ms)")
      .setDesc(
        "When Obsidian goes to the background it stops talking to the app; after this long " +
          "the app stops drawing. Shorter protects other apps sooner; too short can switch it " +
          "off while Obsidian is just busy. Default 2500."
      )
      .addSlider((sl) =>
        sl
          .setLimits(1500, 10000, 250)
          .setValue(this.plugin.settings.penHelperQuietMs ?? 2500)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.penHelperQuietMs = v;
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName("Also draw InkPages' own live stroke")
      .setDesc(
        "Off: while the app shows the stroke, InkPages skips drawing it a second time " +
          "(less work, no double line). The finished stroke is drawn when you lift the pen either way."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.penHelperOwnInk).onChange(async (v) => {
          this.plugin.settings.penHelperOwnInk = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Show pen latency stats")
      .setDesc(
        "After each stroke, show in the bottom bar how long pen events waited before being " +
          "drawn, how long drawing took, and the pen's sample rate. Useful for tuning a device."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.showInputStats).onChange(async (v) => {
          this.plugin.settings.showInputStats = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Device check")
      .setDesc(
        "A writing pad that measures what this device gives InkPages: pen samples per second, how late " +
          "they arrive, frame rate, the pen's side button and eraser end, and palm touches. Run it once " +
          "per refresh mode and copy the report into an issue: it is how InkPages gets tuned for devices."
      )
      .addButton((b) => b.setButtonText("Open").onClick(() => this.plugin.openDeviceCheck()));

    new Setting(containerEl)
      .setName("Pen settings open as")
      .setDesc(
        "Tap a pen at the top to change it. Pop-up: under that pen, as on a computer. " +
          "Panel at the bottom: full width along the bottom of the screen, on a touch screen only."
      )
      .addDropdown((d) =>
        d
          .addOption("popup", "Pop-up under the pen")
          .addOption("sheet", "Panel at the bottom (touch screens)")
          .setValue(this.plugin.settings.penPanel === "sheet" ? "sheet" : "popup")
          .onChange(async (v) => {
            this.plugin.settings.penPanel = v as "popup" | "sheet";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show keyboard measurements")
      .setDesc(
        "Troubleshooting: while on, a line at the top of the screen shows how InkPages sizes the page " +
          "around the on-screen keyboard. If the keyboard leaves a gap or covers the page, take a photo of it while typing."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.kbDebug).onChange(async (v) => {
          this.plugin.settings.kbDebug = v;
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Show the fit to keyboard tab")
      .setDesc(
        "While you type, a ⇕ tab on top of the footer lets you drag the page's bottom to the keyboard's top " +
          "(remembered; double-tap it for the automatic fit). Turn it on only if the page and the keyboard don't line up."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.kbGrip).onChange(async (v) => {
          this.plugin.settings.kbGrip = v;
          await this.plugin.saveSettings();
          for (const lf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) (lf.view as InkPagesView).refreshKeyboardFit?.();
        })
      );
    new Setting(containerEl)
      .setName("Keyboard fit")
      .setDesc(
        this.plugin.settings.kbScale || this.plugin.settings.kbNudge
          ? "Fitted by hand with the ⇕ tab (applies even while the tab is hidden). Reset to go back to the automatic fit."
          : "Automatic. If the page doesn't reach the keyboard while typing, turn on the tab above and drag it to the keyboard."
      )
      .addButton((b) =>
        b
          .setButtonText("Reset")
          .setDisabled(!this.plugin.settings.kbScale && !this.plugin.settings.kbNudge)
          .onClick(async () => {
            delete this.plugin.settings.kbScale;
            delete this.plugin.settings.kbNudge;
            await this.plugin.saveSettings();
            this.display();
          })
      );

    new Setting(containerEl)
      .setName("Pen side button")
      .setDesc(
        "What the stylus side button (or a pen's eraser end) does. Hold to erase: erase while you hold it, " +
          "back to your pen when you let go. Switch to the eraser: press it once and the eraser stays on; " +
          "press it again to go back to your pen. Off: InkPages leaves the button alone. " +
          "On a BOOX, InkPages sees the button through the InkPages Pen app (switching back needs app 0.6.5); " +
          "if nothing happens, check that BOOX's own settings don't use the side button for something else."
      )
      .addDropdown((d) =>
        d
          .addOption("hold", "Hold to erase")
          .addOption("toggle", "Switch to the eraser (press again to go back)")
          .addOption("off", "Off")
          .setValue(this.plugin.settings.penButton ?? (this.plugin.settings.penButtonErases === false ? "off" : "hold"))
          .onChange(async (v) => {
            this.plugin.settings.penButton = v as "hold" | "toggle" | "off";
            this.plugin.settings.penButtonErases = v !== "off";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Snap shapes to grid")
      .setDesc(
        "When drawing lines/shapes, snap endpoints to the template's grid/lines " +
          "and snap line & arrow angles to 45°."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.snapToGrid).onChange(async (v) => {
          this.plugin.settings.snapToGrid = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Default page size")
      .addDropdown((d) =>
        d
          .addOption("a4", "A4")
          .addOption("a5", "A5")
          .addOption("b5", "B5")
          .addOption("letter", "US Letter")
          .addOption("legal", "US Legal")
          .setValue(this.plugin.settings.defaultPageSize)
          .onChange(async (v) => {
            this.plugin.settings.defaultPageSize = v as PageSize;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Live pictures in index notes")
      .setDesc(
        "Tagged and linked selections in a notebook's index note are shown straight from the notebook " +
          "(always up to date, no picture files in InkPages/clips). Off: a PNG snapshot each, which also " +
          "shows on devices without InkPages."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.indexEmbeds).onChange(async (v) => {
          this.plugin.settings.indexEmbeds = v;
          await this.plugin.saveSettings();
          // rewrite the index notes of open notebooks now, not at their next save
          for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK))
            void (leaf.view as InkPagesView).syncIndexNow?.();
        })
      );

    new Setting(containerEl)
      .setName("Notebook for pages made in notes")
      .setDesc(
        "“Insert a handwritten page here” (in a Markdown note) adds the page to this notebook. " +
          "Empty: each note gets its own, next to it (“Meeting (handwriting).ink”)."
      )
      .addText((t) =>
        t
          .setPlaceholder("one per note")
          .setValue(this.plugin.settings.notePagesNotebook || "")
          .onChange(async (v) => {
            this.plugin.settings.notePagesNotebook = v.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Keep each PDF notebook in its own folder")
      .setDesc(
        "Importing a PDF, or annotating one already in the vault, puts the PDF in a folder named after it, " +
          "with its notebook, index note and exports. Links to the PDF keep working. For older notebooks: " +
          "the command “Put this notebook, its PDF and exports in one folder”."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.pdfFolders).onChange(async (v) => {
          this.plugin.settings.pdfFolders = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Default template")
      .addDropdown((d) => {
        for (const t of TEMPLATE_ORDER) d.addOption(t, TEMPLATE_LABELS[t]);
        d.setValue(this.plugin.settings.defaultTemplate).onChange(
          async (v) => {
            this.plugin.settings.defaultTemplate = v as TemplateId;
            await this.plugin.saveSettings();
          }
        );
      });

    this.renderDictionarySettings(containerEl);

    new Setting(containerEl).setName("Handwriting recognition").setHeading();

    new Setting(containerEl)
      .setName("Enable online recognition")
      .setDesc(
        "Turns handwriting into text: Handwriting to text (lasso Aa Text, ⋯ menu, commands) " +
          "and the ✍ Tag / ✍ Property tools. When on, the pen strokes being read (their points, " +
          "not a picture) are sent over the network to the recognizer chosen below. Off by default."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.onlineOCR).onChange(async (v) => {
          this.plugin.settings.onlineOCR = v;
          await this.plugin.saveSettings();
        })
      );

    const st = this.plugin.settings;
    new Setting(containerEl)
      .setName("Recognizer")
      .setDesc(
        "Google: free, nothing to set up, reads one line at a time (inputtools.google.com). " +
          "MyScript: more accurate, reads whole pages at once, needs your own keys (cloud.myscript.com)."
      )
      .addDropdown((d) =>
        d
          .addOption("google", "Google (free, no setup)")
          .addOption("myscript", "MyScript (most accurate, your keys)")
          .setValue(st.ocrProvider || "google")
          .onChange(async (v) => {
            st.ocrProvider = v === "myscript" ? "myscript" : "google";
            await this.plugin.saveSettings();
            this.display();
          })
      );
    if (st.ocrProvider === "myscript") {
      const keyDesc = createFragment((f) => {
        f.appendText("Sign up at ");
        f.createEl("a", { text: "developer.myscript.com", href: "https://developer.myscript.com/" });
        f.appendText(
          ", create a key for the cloud (web) API, and paste its application key and HMAC key here. " +
            "The free developer plan has a monthly allowance; MyScript's terms apply. " +
            "The keys are kept in this plugin's settings file in your vault, so they sync with it."
        );
      });
      new Setting(containerEl).setName("MyScript application key").setDesc(keyDesc).addText((t) => {
        t.inputEl.type = "password";
        t.setPlaceholder("xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx")
          .setValue(st.myscriptAppKey || "")
          .onChange(async (v) => {
            st.myscriptAppKey = v.trim();
            await this.plugin.saveSettings();
          });
      });
      new Setting(containerEl)
        .setName("MyScript HMAC key")
        .setDesc("Used to sign each request on this device; it is never sent itself.")
        .addText((t) => {
          t.inputEl.type = "password";
          t.setValue(st.myscriptHmacKey || "").onChange(async (v) => {
            st.myscriptHmacKey = v.trim();
            await this.plugin.saveSettings();
          });
        })
        .addButton((b) =>
          b.setButtonText("Test").onClick(async () => {
            b.setDisabled(true);
            try {
              const r = await testRecognizer(st.ocrLang || "en");
              new Notice(r ? `MyScript works: it read “${r}”.` : "MyScript answered, but read no text.");
            } catch (e) {
              new Notice(`MyScript test failed: ${e instanceof Error ? e.message : String(e)}`, 10000);
            } finally {
              b.setDisabled(false);
            }
          })
        );
    }

    new Setting(containerEl)
      .setName("Recognition language")
      .setDesc("Language code for recognition, e.g. en, es, fr, de, zh, ja (or with a region: pt-BR, en-GB).")
      .addText((t) =>
        t
          .setValue(this.plugin.settings.ocrLang)
          .onChange(async (v) => {
            this.plugin.settings.ocrLang = v.trim() || "en";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Keep handwriting searchable")
      .setDesc(
        "Read a page again a few seconds after you stop writing on it, so Search and the index " +
          "note (Obsidian search) always find your handwriting. Needs online recognition; sends " +
          "every page you write on."
      )
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.autoOcr).onChange(async (v) => {
          this.plugin.settings.autoOcr = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName("Tags & index notes").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Each notebook (Name.ink) has an index note (Name.md) next to it. Its properties and tags are the notebook's; InkPages keeps a generated block in it listing tagged pages, tagged selections (with a snapshot) and links, each linking back into the notebook. Write anything else in that note freely.",
    });
    new Setting(containerEl)
      .setName("InkPages folder")
      .setDesc("Where clip snapshots (…/clips) and your template images (…/templates) are stored.")
      .addText((t) =>
        t.setValue(this.plugin.settings.assetFolder).onChange(async (v) => {
          this.plugin.settings.assetFolder = v.trim().replace(/^\/+|\/+$/g, "") || "InkPages";
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Background around the page")
      .setDesc(
        "The 'desk' the page sits on. A darker desk makes a white page stand out. " +
          "Auto: medium grey with a light Obsidian theme, dark grey with a dark theme."
      )
      .addDropdown((d) =>
        d
          .addOptions({ auto: "Auto (follow theme)", light: "Light grey", medium: "Medium grey", dark: "Dark" })
          .setValue(this.plugin.settings.deskColor || "auto")
          .onChange(async (v) => {
            this.plugin.settings.deskColor = v as InkPagesSettings["deskColor"];
            await this.plugin.saveSettings();
            this.app.workspace.getLeavesOfType(VIEW_TYPE_INK).forEach((l) => {
              const v = l.view;
              if (v instanceof InkPagesView) v.applyDesk();
            });
          })
      );

    new Setting(containerEl)
      .setName("Show tag markers on pages")
      .setDesc("Dotted outline + tag chip around tagged handwriting (screen only, never exported).")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.showTagMarkers).onChange(async (v) => {
          this.plugin.settings.showTagMarkers = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName("Pages & pen").setHeading();

    new Setting(containerEl)
      .setName("Pen presets")
      .setDesc(
        "Pens, widths and colours are set from the preset row in the notebook's top bar (tap a preset twice to edit it, ＋ to add one). This restores the four starting presets."
      )
      .addButton((b) =>
        b.setButtonText("Reset presets").onClick(async () => {
          this.plugin.settings.presets = defaultPresets();
          this.plugin.settings.activePreset = this.plugin.settings.presets[0].id;
          await this.plugin.saveSettings();
          new Notice("Pen presets reset. Reopen notebooks to see them.");
        })
      );

    this.renderBibleSettings(containerEl);

    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Tip: on your Boox, open a .ink notebook, pick a template with “＋ Page”, and write with the stylus. Use “⤓ Export PDF” to flatten everything (including imported PDF pages) into a shareable PDF.",
    });
  }

  // Dictionary (Define on a selected word): offline dictionaries (v0.43)
  private renderDictionarySettings(containerEl: HTMLElement) {
    const st = this.plugin.settings;
    new Setting(containerEl).setName("Dictionary").setHeading();
    const sec = containerEl.createDiv();
    // an install running: its step, live (also after reopening Settings)
    let busyEl: HTMLElement | null = null;
    let wasBusy = !!this.plugin.dictBusy;
    const watch = () => {
      if (!sec.isConnected) return void this.plugin.dictWatchers.delete(watch);
      const busy = this.plugin.dictBusy;
      if (busy && busyEl) busyEl.setText(busy);
      if (!!busy !== wasBusy) {
        wasBusy = !!busy;
        void draw(); // started or finished: buttons as they should be now
      }
    };
    this.plugin.dictWatchers.add(watch);
    const draw = async () => {
      sec.empty();
      const dicts = await this.plugin.dicts.list();
      const busy = this.plugin.dictBusy;
      busyEl = busy ? sec.createDiv({ cls: "setting-item-description ip-dict-busy", text: busy }) : null;
      new Setting(sec)
        .setName("Look words up")
        .setDesc(
          "Define (select a word on a page) shows its meaning. Offline: from the dictionaries below, on this device, " +
            "nothing sent. Online: the Free Dictionary API and Wiktionary (only the word is sent)."
        )
        .addDropdown((d) =>
          d
            .addOptions({ auto: "Offline first, then online", offline: "Offline only", online: "Online only" })
            .setValue(st.dictMode || "auto")
            .onChange(async (v) => {
              st.dictMode = v as "auto" | "offline" | "online";
              await this.plugin.saveSettings();
            })
        );
      const wn = dicts.find((d) => d.id === WORDNET_ID);
      new Setting(sec)
        .setName("English offline dictionary")
        .setDesc(
          wn
            ? `Installed: ${wn.name}, ${wn.count.toLocaleString()} words and phrases, with irregular forms (ran → run). WordNet 3.1 © 2011 Princeton University.`
            : "WordNet 3.1 (Princeton University): about 150,000 English words and phrases, with examples. A 6.4 MB download, once; about 25 MB on the device."
        )
        .addButton((b) => {
          b.setButtonText(busy ? "Working…" : wn ? "Remove" : "Download");
          if (!wn && !busy) b.setCta();
          b.setDisabled(!!busy);
          b.onClick(async () => {
            b.setDisabled(true);
            try {
              if (wn) {
                b.setButtonText("Removing…");
                await this.plugin.dicts.remove(wn.id);
              } else await this.plugin.downloadEnglishDictionary();
            } catch (_) {
              /* ignore */
            }
            void draw();
          });
        });
      new Setting(sec)
        .setName("Add a dictionary (any language)")
        .setDesc(
          "A StarDict dictionary, the format BOOX and many reading apps use: copy its files (.ifo, .idx, .dict or .dict.dz, " +
            "and .syn if there is one) into your vault, then pick its .ifo file here. It is converted once and kept with InkPages. " +
            "The English one can be added this way too: put en-wordnet-3.1.ipd.gz (from the InkPages repository) in the vault."
        )
        .addButton((b) =>
          b
            .setButtonText("Add…")
            .setDisabled(!!busy)
            .onClick(() => {
              const files = this.app.vault.getFiles().filter((f) => f.extension.toLowerCase() === "ifo" || /\.ipd\.gz$/i.test(f.name));
              if (!files.length) {
                new Notice("No .ifo (or .ipd.gz) file in the vault. Copy the dictionary's files into the vault first (any folder).", 8000);
                return;
              }
              new IfoPickerModal(this.app, files, async (f) => {
                try {
                  await this.plugin.addDictionaryFile(f);
                } catch (_) {
                  /* ignore */
                }
                void draw();
              }).open();
            })
        );
      for (const d of dicts.filter((x) => x.id !== WORDNET_ID))
        new Setting(sec)
          .setName(d.name)
          .setDesc(`${d.count.toLocaleString()} words · added ${new Date(d.added).toLocaleDateString()}`)
          .addButton((b) =>
            b
              .setButtonText("Remove")
              .setDisabled(!!busy)
              .onClick(async () => {
                b.setDisabled(true);
                b.setButtonText("Removing…");
                await this.plugin.dicts.remove(d.id);
                void draw();
              })
          );
    };
    void draw();
  }

  private renderBibleSettings(containerEl: HTMLElement) {
    const s = this.plugin.settings;
    new Setting(containerEl).setName("Bible verses").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Type a reference like “John 3:16” in any markdown note and pick the suggestion to insert the verse. ESV, NIV and NLT are copyrighted, so their text is fetched from official/licensed APIs using your own key — none is bundled. WEB (public domain) works with no key.",
    });

    new Setting(containerEl)
      .setName("Recognize references while typing")
      .addToggle((t) =>
        t.setValue(s.bibleEnabled).onChange(async (v) => {
          s.bibleEnabled = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Default translation")
      .addDropdown((d) => {
        (["web", "esv", "nlt", "apibible"] as Provider[]).forEach((p) =>
          d.addOption(p, PROVIDER_LABELS[p])
        );
        d.setValue(s.bibleDefault).onChange(async (v) => {
          s.bibleDefault = v;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Optional trigger prefix")
      .setDesc(
        "Leave empty to recognize book names directly. Set e.g. “+” to only " +
          "trigger after that character (quieter in long prose)."
      )
      .addText((t) =>
        t.setValue(s.bibleTriggerPrefix).onChange(async (v) => {
          s.bibleTriggerPrefix = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Insert style")
      .addDropdown((d) =>
        d
          .addOption("blockquote", "Blockquote")
          .addOption("callout", "Quote callout (> [!quote])")
          .addOption("inline", "Inline")
          .setValue(s.bibleFormat)
          .onChange(async (v) => {
            s.bibleFormat = v as "blockquote" | "callout" | "inline";
            await this.plugin.saveSettings();
          })
      );

    const toggles: [keyof typeof s, string][] = [
      ["bibleVerseNumbers", "Verse numbers (when there is more than one verse)"],
      ["bibleIncludeRef", "Include the reference"],
      ["bibleIncludeTranslation", "Include the translation label"],
      ["bibleIncludeCopyright", "Include the copyright / attribution line"],
    ];
    for (const [k, name] of toggles)
      new Setting(containerEl).setName(name).addToggle((t) =>
        t.setValue(s[k] as boolean).onChange(async (v) => {
          (s as any)[k] = v;
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Link references to Logos")
      .setDesc(
        "The reference of an inserted passage is a link that opens it in Logos Bible Software (the app if it's " +
          "installed, app.logos.com if not), in the same translation when Logos has it, otherwise the ESV. " +
          "Also offers “Link” to insert just the reference. Needs “Include the reference”."
      )
      .addToggle((t) =>
        t.setValue(s.bibleLogosLinks !== false).onChange(async (v) => {
          s.bibleLogosLinks = v;
          await this.plugin.saveSettings();
        })
      );
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "ESV and NLT always keep their initials, “(ESV)” / “(NLT)”, after each quotation: their publishers require it.",
    });

    new Setting(containerEl).setName("ESV (Crossway)").setHeading();
    new Setting(containerEl)
      .setName("ESV API key")
      .setDesc("Free from api.esv.org. Subject to Crossway's usage limits.")
      .addText((t) =>
        t.setValue(s.esvApiKey).onChange(async (v) => {
          s.esvApiKey = v.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName("NLT (Tyndale)").setHeading();
    new Setting(containerEl)
      .setName("NLT API key")
      .setDesc("From api.nlt.to (the demo key “TEST” works for up to 50 verses at a time). Tyndale closes the NLT API on 1 January 2027; after that InkPages gets the NLT from API.Bible with your API.Bible key below.")
      .addText((t) =>
        t.setValue(s.nltApiKey).onChange(async (v) => {
          s.nltApiKey = v.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName("NIV / other (API.Bible)").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "NIV has no free public API. If API.Bible (api.bible) has given your key access to the NIV or another Bible, paste the key and the Bible here: its ID, or just its abbreviation (e.g. NIV). You are responsible for your licensing.",
    });
    new Setting(containerEl).setName("API.Bible key").addText((t) =>
      t.setValue(s.apiBibleKey).onChange(async (v) => {
        s.apiBibleKey = v.trim();
        await this.plugin.saveSettings();
      })
    );
    new Setting(containerEl).setName("API.Bible Bible (ID or abbreviation)").addText((t) =>
      t.setValue(s.apiBibleId).onChange(async (v) => {
        s.apiBibleId = v.trim();
        await this.plugin.saveSettings();
      })
    );

    new Setting(containerEl).setName("WEB / public-domain").setHeading();
    new Setting(containerEl)
      .setName("Public-domain translation code")
      .setDesc("For the free option (bible-api.com): web, kjv, asv, bbe, bsb, oeb-us, webbe… and other languages; the list is at bible-api.com.")
      .addText((t) =>
        t.setValue(s.webTranslation).onChange(async (v) => {
          s.webTranslation = v.trim() || "web";
          await this.plugin.saveSettings();
        })
      );
  }
}
