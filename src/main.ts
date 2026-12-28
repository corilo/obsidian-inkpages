import { InkPagesSettingTab } from "./settings-tab";
import { deviceGet, deviceSet, internals } from "./internals";
import { PenHelper, helperSupported, HelperLook, PEN_APP_PAGE } from "./penhelper";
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
  Menu,
  Notice,
  TFile,
  MarkdownView,
  FuzzySuggestModal,
  Modal,
  normalizePath,
  requestUrl,
} from "obsidian";
import { setRecognizer, OcrProvider } from "./recognize";
import {
  Notebook,
  Page,
  TemplateId,
  emptyNotebook,
  newTemplatePage,
  serializeNotebook,
  uid,
  PAGE_PX,
  UserTemplate,
  PageSize,
  Stroke,
  TextBox,
} from "./model";
import { InkPagesView, VIEW_TYPE_INK } from "./view";
import type { PageObj } from "./hand";
import { BibleSuggest, placePassage } from "./bible/suggest";
import { bibleFormatOpts, openBibleInsert, openBibleStudy } from "./bible/modal";
import { studyName, studyPages } from "./bible/study";
import { parseReference } from "./bible/data";
import { withTimeout, errText } from "./util";
import { PenPreset, sanitizePresets } from "./presets";
import { Backups } from "./backup";
import { DeviceCheckModal } from "./devicecheck";
import { OfflineDicts, WORDNET_URL } from "./offline-dict";
import { lookupWord as lookupOnline, DictResult } from "./dict";

export interface InkPagesSettings {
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
  // room at the bottom for Obsidian's floating buttons on a phone, in px;
  // missing: worked out
  phoneBottom?: number;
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
  // folder for new Bible verse studies; empty: that of the open file
  studyFolder?: string;
  // the study page chosen last (see STUDY_CHOICES)
  studyTemplate?: string;
}

const SAVER_KEY = "inkpages-battery-saver"; // on this device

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
  inkClipboard: { strokes: Stroke[]; texts: TextBox[]; objs: PageObj[] } | null = null;
  // backup copies of notebooks (S5)
  backups!: Backups;
  dicts!: OfflineDicts;
  dictUrl = WORDNET_URL; // where the English offline dictionary comes from

  // Has the InkPages Pen app ever answered on this device?
  get penAppFound(): boolean {
    return deviceGet(this.app, "inkpages-pen-app") === true;
  }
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
      this.penHelper.onFound = () => {
        if (!this.penAppFound) deviceSet(this.app, "inkpages-pen-app", true);
      };
      this.penHelper.start();
    } else if (!want && this.penHelper) {
      this.penHelper.stop();
      this.penHelper = null;
    }
  }

  // Battery saver: pauses what works on its own (reading handwriting, sharp
  // ink when zoomed, drawing ahead) without changing those settings. Each
  // device has its own: a tablet's shouldn't slow down the computer.
  batterySaver = false;
  setBatterySaver(on: boolean) {
    this.batterySaver = on;
    deviceSet(this.app, SAVER_KEY, on ? true : null);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK))
      if (leaf.view instanceof InkPagesView) leaf.view.saverChanged();
  }

  // How the open notebook fits this screen (for the device report)
  private layoutReport(): string {
    const v = this.app.workspace.getLeavesOfType(VIEW_TYPE_INK).map((l) => l.view).find((x) => x instanceof InkPagesView);
    const cl = Array.from(activeDocument.body.classList).filter((c) => /^(is-(phone|tablet|floating-nav|hidden-nav)|has-native|auto-full)/.test(c));
    return `${v instanceof InkPagesView ? v.covered : "no notebook open"}; ${cl.join(" ") || "no phone classes"}`;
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
        "battery saver": this.batterySaver ? "on" : "off",
        layout: this.layoutReport(),
      },
      penApp: async () => {
        if (!helperSupported()) return "not Android";
        if (st.penHelper === "off" || !this.penHelper) return "link off";
        const r = await this.penHelper.ping().catch((): null => null);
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
    } catch {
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

  private async fetchDictionary(url: string): Promise<ArrayBuffer> {
    const r = await withTimeout(requestUrl({ url, method: "GET", throw: false }), 180_000, "the download took over 3 minutes");
    if (r.status !== 200) throw new Error(`the server answered ${r.status}`);
    return r.arrayBuffer;
  }

  async downloadEnglishDictionary(): Promise<void> {
    if (this.dictBusy) return;
    const n = new Notice("Downloading the English dictionary (6.4 MB)…", 0);
    const say = (m: string) => this.dictStatus(m, n);
    const t0 = Date.now();
    try {
      say("Downloading 6.4 MB…");
      const data = await this.fetchDictionary(this.dictUrl);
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
    this.batterySaver = deviceGet(this.app, SAVER_KEY) === true;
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
      id: "device-check",
      name: "Device check (pen, refresh, pen button)",
      callback: () => this.openDeviceCheck(),
    });

    // the companion app for BOOX: its download and how to install it
    this.addCommand({
      id: "get-pen-app",
      name: "Get the pen app for BOOX tablets (instant ink)",
      callback: () => void window.open(PEN_APP_PAGE),
    });

    // Which ways of saving a file work on this device (BOOX: exports came out
    // cut short). Leaves the test files in "InkPages save test/".
    this.addCommand({
      id: "save-test",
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
      id: "goto-page",
      name: "Go to a notebook page…",
      callback: () => new NotebookPageSwitcher(this.app).open(),
    });

    // A handwritten page inside a Markdown note (v0.39)
    this.addCommand({
      id: "insert-note-page",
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
              internals(this.app).commands?.executeCommandById?.(`${this.manifest.id}:insert-note-page`)
            )
        );
      })
    );

    this.addCommand({
      id: "new-notebook",
      name: "New blank notebook",
      callback: () => this.createBlankNotebook(),
    });

    // The "does it all" import: pick a PDF from the device, copy it into the
    // vault, and open it as an annotatable notebook — one step.
    this.addCommand({
      id: "import-pdf",
      name: "Import a PDF (from this device) and open it",
      callback: () => this.importPdfFromDevice(),
    });

    this.addCommand({
      id: "open-vault-pdf",
      name: "Annotate a PDF already in the vault",
      callback: () => this.pickPdfToImport(),
    });

    // Bible reference recognition while typing in markdown notes
    this.registerEditorSuggest(new BibleSuggest(this));
    this.addCommand({
      id: "insert-bible",
      name: "Insert Bible passage…",
      callback: () => this.insertBibleCommand(),
    });
    // a notebook with the passage to read and a study sheet (v0.52)
    this.addCommand({
      id: "bible-study",
      name: "New Bible verse study…",
      callback: () => {
        const sel = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor.getSelection() || "";
        return this.createStudy(parseReference(sel) ? sel : "");
      },
    });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const sel = editor.getSelection().trim();
        const ref = sel && sel.length < 80 ? parseReference(sel) : null;
        if (!ref) return;
        menu.addItem((i) =>
          i
            .setTitle(`Study ${ref.human}…`)
            .setIcon("book-open-check")
            .onClick(() => this.createStudy(sel))
        );
      })
    );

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
      this.app.vault.on("rename", (file, oldPath) => void (async () => {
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
      })())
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
      id: "split-view",
      name: "Split view: the book, another page or a note beside this page",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) v.toggleSplit();
        return true;
      },
    });
    this.addCommand({
      id: "export-text",
      name: "Export this notebook's text (Markdown)",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) void v.exportText();
        return true;
      },
    });
    this.addCommand({
      id: "tidy-folder",
      name: "Put this notebook, its PDF and exports in one folder",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v || !v.file) return false;
        if (!checking) void this.tidyNotebook(v);
        return true;
      },
    });

    this.addCommand({
      id: "open-index-note",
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
    viewCmd("bookmark", "Bookmark this page (on/off)", (v) => v.toggleBookmark());
    viewCmd("next-bookmark", "Go to the next bookmarked page", (v) => v.stepBookmark(1));
    viewCmd("prev-bookmark", "Go to the previous bookmarked page", (v) => v.stepBookmark(-1));
    viewCmd("search", "Search this notebook", (v) => v.openSearch());
    viewCmd("page-to-text", "Handwriting to text: this page", (v) => v.pageToText());
    viewCmd("notebook-to-text", "Handwriting to text: whole notebook (makes it searchable)", (v) => v.notebookToText());
    viewCmd("selection-to-text", "Handwriting to text: lasso selection", (v) => v.selectionToTextFlow());

    this.addCommand({
      id: "ruler",
      name: "Ruler on/off",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) v.toggleRuler();
        return true;
      },
    });
    this.addCommand({
      id: "continuous",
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
      id: "export-editable-ink",
      name: "Export PDF with editable ink (NeoReader, Acrobat…)",
      checkCallback: (checking) => {
        const v = this.app.workspace.getActiveViewOfType(InkPagesView);
        if (!v) return false;
        if (!checking) void v.exportPdf("annots");
        return true;
      },
    });
    this.addCommand({
      id: "import-pdf-ink",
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
    selCmd("copy-selection", "Copy the lasso selection", (v) => v.hasSelection(), (v) => v.copySelection());
    selCmd("cut-selection", "Cut the lasso selection", (v) => v.hasSelection(), (v) => v.cutSelection());
    selCmd("pen-show-area", "InkPages Pen: show where instant ink works", () => !!this.penHelper, (v) => v.showHelperArea());
    selCmd("quick-settings", "Quick settings", () => true, (v) => v.toggleQuick());
    this.addCommand({
      id: "battery-saver",
      name: "Battery saver on or off",
      callback: () => {
        this.setBatterySaver(!this.batterySaver);
        new Notice(this.batterySaver ? "Battery saver is on, on this device." : "Battery saver is off.");
      },
    });
    selCmd("paste-selection", "Paste handwriting / text here", () => !!this.inkClipboard, (v) => v.pasteClip());

    this.addSettingTab(new InkPagesSettingTab(this.app, this));
  }

  onunload() {
    this.penHelper?.stop();
    this.penHelper = null;
  }

  private async insertBibleCommand() {
    // in a notebook: on the page
    const ink = this.app.workspace.getActiveViewOfType(InkPagesView);
    if (ink) return ink.insertVerseFlow();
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
      } catch {
        new Notice("No markdown note is focused to insert into.");
      }
    }
  }


  // settings that change the view's layout: apply to the open notebooks
  refreshLayout() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      if (leaf.view instanceof InkPagesView) leaf.view.applyLayoutSettings();
    }
  }

  async ensurePdfReady() {
    if (this.pdfReady) return;
    const { initPdfWorker } = await import("./pdfjs");
    await initPdfWorker(this.app, this.manifest.dir);
    this.pdfReady = true;
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULTS, (await this.loadData()) as Partial<InkPagesSettings> | null);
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

  // A Bible verse study: pick the passage, then a new notebook with its text
  // to read and a study page. Pages added to it are of the same kind.
  private async createStudy(initial = "") {
    const s = await openBibleStudy(this.app, this, initial);
    if (!s) return;
    try {
      const nb = emptyNotebook(this.settings.defaultPageSize, s.template);
      nb.pages = studyPages(s, (t) => newTemplatePage(t, nb.pageSize), bibleFormatOpts(this));
      const set = (this.settings.studyFolder || "").trim();
      const folder = set ? normalizePath(set) : (this.app.workspace.getActiveFile()?.parent?.path ?? "");
      if (set && !(await this.app.vault.adapter.exists(folder))) await this.app.vault.createFolder(folder);
      const path = await this.uniquePath((folder ? folder + "/" : "") + studyName(s.ref), "ink");
      await this.openInk(await this.app.vault.create(path, serializeNotebook(nb)));
    } catch (e) {
      new Notice(`InkPages: could not create the study: ${errText(e)}`, 10000);
    }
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
        .setTitle("New Bible verse study…")
        .setIcon("book-open-check")
        .onClick(() => this.createStudy())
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
    if ("clientX" in evt) menu.showAtMouseEvent(evt);
    else menu.showAtPosition({ x: 0, y: 0 });
  }

  // Open the device's native file picker, copy the chosen PDF into the vault,
  // then open it as a notebook. Works on desktop and on mobile/Boox (Obsidian
  // runs in a WebView, so a file <input> opens the system picker).
  private importPdfFromDevice() {
    const input = createEl("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.hide();
    input.addEventListener("change", () => void (async () => {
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
    })());
    // Safari/WebView needs the element in the DOM before click().
    activeDocument.body.appendChild(input);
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
    new PdfPickerModal(this.app, pdfs, (f) => void this.importPdf(f)).open();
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
        } catch {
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
