import {
  App,
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  TFile,
  FuzzySuggestModal,
  normalizePath,
} from "obsidian";
import {
  Notebook,
  Page,
  TemplateId,
  emptyNotebook,
  serializeNotebook,
  uid,
  PAGE_PX,
} from "./model";
import { InkPagesView, VIEW_TYPE_INK } from "./view";
import { TEMPLATE_LABELS, TEMPLATE_ORDER } from "./templates";

interface InkPagesSettings {
  penColor: string;
  penSize: number;
  penOnly: boolean;
  defaultTemplate: TemplateId;
  defaultPageSize: "a4" | "letter";
  onlineOCR: boolean;
  ocrLang: string;
  snapToGrid: boolean;
}

const DEFAULTS: InkPagesSettings = {
  penColor: "#111111",
  penSize: 4,
  penOnly: true,
  defaultTemplate: "lined",
  defaultPageSize: "a4",
  onlineOCR: false,
  ocrLang: "en",
  snapToGrid: true,
};

export default class InkPagesPlugin extends Plugin {
  settings: InkPagesSettings = DEFAULTS;
  private pdfReady = false;

  async onload() {
    await this.loadSettings();

    this.registerView(
      VIEW_TYPE_INK,
      (leaf) => new InkPagesView(leaf, this)
    );
    this.registerExtensions(["ink"], VIEW_TYPE_INK);

    this.addRibbonIcon("pencil", "New InkPages notebook", () =>
      this.createBlankNotebook()
    );

    this.addCommand({
      id: "inkpages-new-notebook",
      name: "New blank notebook",
      callback: () => this.createBlankNotebook(),
    });

    this.addCommand({
      id: "inkpages-import-pdf",
      name: "Import a PDF as a notebook",
      callback: () => this.pickPdfToImport(),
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

    this.addSettingTab(new InkPagesSettingTab(this.app, this));
  }

  onunload() {}

  async ensurePdfReady() {
    if (this.pdfReady) return;
    const { initPdfWorker } = await import("./pdfjs");
    await initPdfWorker(this.app, this.manifest.dir);
    this.pdfReady = true;
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
  }
  async saveSettings() {
    await this.saveData(this.settings);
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

  async importPdf(pdf: TFile) {
    try {
      new Notice("Importing PDF…");
      await this.ensurePdfReady();
      const bytes = await this.app.vault.adapter.readBinary(pdf.path);
      const { loadPdf, getPageSize } = await import("./pdfjs");
      const loaded = await loadPdf(bytes);
      const pages: Page[] = [];
      const targetW = PAGE_PX.a4.w;
      for (let i = 1; i <= loaded.numPages; i++) {
        let h = PAGE_PX.a4.h;
        try {
          const { pdfWidth, pdfHeight } = await getPageSize(loaded.doc, i);
          h = Math.round(targetW * (pdfHeight / pdfWidth));
        } catch (_) {}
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
      await this.openInk(file);
      new Notice(`Imported ${loaded.numPages} page(s).`);
    } catch (e) {
      console.error("InkPages import failed", e);
      new Notice("Import failed — see console for details.");
    }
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

class InkPagesSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: InkPagesPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "InkPages" });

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
          .addOption("letter", "US Letter")
          .setValue(this.plugin.settings.defaultPageSize)
          .onChange(async (v) => {
            this.plugin.settings.defaultPageSize = v as "a4" | "letter";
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

    containerEl.createEl("h3", { text: "Handwriting recognition (tags & properties)" });

    new Setting(containerEl)
      .setName("Enable online recognition")
      .setDesc(
        "Lets the ✍ Tag / ✍ Property tools turn your handwriting into text. " +
          "When on, the strokes you write in the capture box are sent to " +
          "Google Input Tools over the network. Off by default — you can always " +
          "type the text instead."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.onlineOCR).onChange(async (v) => {
          this.plugin.settings.onlineOCR = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Recognition language")
      .setDesc("Language code for recognition, e.g. en, es, fr, de, zh, ja.")
      .addText((t) =>
        t
          .setValue(this.plugin.settings.ocrLang)
          .onChange(async (v) => {
            this.plugin.settings.ocrLang = v.trim() || "en";
            await this.plugin.saveSettings();
          })
      );

    containerEl.createEl("h3", { text: "Pages & pen" });

    new Setting(containerEl)
      .setName("Default pen width")
      .addSlider((s) =>
        s
          .setLimits(1, 12, 0.5)
          .setValue(this.plugin.settings.penSize)
          .setDynamicTooltip()
          .onChange(async (v) => {
            this.plugin.settings.penSize = v;
            await this.plugin.saveSettings();
          })
      );

    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Tip: on your Boox, open a .ink notebook, pick a template with “＋ Page”, and write with the stylus. Use “⤓ Export PDF” to flatten everything (including imported PDF pages) into a shareable PDF.",
    });
  }
}
