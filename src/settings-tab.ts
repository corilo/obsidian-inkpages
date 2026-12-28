// Settings → InkPages: a short first page, and the rest on pages by subject
// (pages()). Obsidian 1.13+ draws them from getSettingDefinitions(), so every
// row is found by the search in Settings; older versions draw the same pages
// in display(). Rows change in place (refresh()): drawing everything again
// could close the page you are on.
import { App, ButtonComponent, FuzzySuggestModal, Notice, PluginSettingTab, Setting, SettingDefinitionItem, TFile, requireApiVersion } from "obsidian";
import type InkPagesPlugin from "./main";
import type { InkPagesSettings } from "./main";
import { InkPagesView, VIEW_TYPE_INK } from "./view";
import type { PageSize, TemplateId } from "./model";
import { showSliderValue } from "./internals";
import { OfflineDictInfo, WORDNET_ID } from "./offline-dict";
import { PROVIDER_LABELS, Provider } from "./bible/providers";
import { STUDY_CHOICES, TEMPLATE_LABELS, TEMPLATE_ORDER } from "./templates";
import { studyTemplate } from "./bible/study";
import { defaultPresets } from "./presets";
import { errText } from "./util";
import { helperSupported, PEN_APP_PAGE } from "./penhelper";
import { testRecognizer } from "./recognize";

interface Row {
  name: string;
  // a function: worked out each time it's shown (a fragment can be shown only once)
  desc?: string | (() => string | DocumentFragment);
  aliases?: string[]; // more words to find it by
  // the row's controls; none: just the text (what it returns isn't used)
  make?: (s: Setting) => unknown;
  when?: () => boolean; // shown only then
  live?: boolean; // drawn again by refresh()
}
interface Group {
  heading?: string;
  rows: Row[];
}
interface Page {
  name: string;
  desc: string;
  groups: Group[];
  when?: () => boolean;
}
// the settings that are of type T
type KeyOf<T> = { [K in keyof InkPagesSettings]-?: NonNullable<InkPagesSettings[K]> extends T ? K : never }[keyof InkPagesSettings];

const ENGLISH_ROW = "English offline dictionary";

export class InkPagesSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: InkPagesPlugin) {
    super(app, plugin);
  }

  // ---- drawing ----------------------------------------------------------------
  getSettingDefinitions(): SettingDefinitionItem[] {
    const group = (g: Group) => ({
      type: "group" as const,
      heading: g.heading,
      items: g.rows.map((r) => ({
        name: r.name,
        desc: typeof r.desc === "function" ? r.desc() : r.desc,
        aliases: r.aliases,
        visible: r.when,
        render: (s: Setting) => this.fill(s, r),
      })),
    });
    return [
      group(this.first()),
      {
        type: "group" as const,
        items: this.pages().map((p) => ({ type: "page" as const, name: p.name, desc: p.desc, visible: p.when, items: p.groups.map(group) })),
      },
    ];
  }
  // Obsidian before 1.13
  display(): void {
    this.drawAll();
  }
  hide(): void {
    super.hide();
    this.dictList = null; // read again next time: sync can bring dictionaries
    this.plugin.dictWatchers.delete(this.watchDicts);
    this.onScreen.clear();
    this.openPage = null;
  }
  // older versions: the page that's open (null: the first one), and how far
  // down the first one was
  private openPage: string | null = null;
  private firstTop = 0;
  private drawAll() {
    const { containerEl } = this;
    containerEl.empty();
    this.onScreen.clear();
    const row = (r: Row) => {
      const s = new Setting(containerEl);
      s.settingEl.toggle(r.when?.() ?? true);
      this.fill(s, r);
    };
    const pages = this.pages().filter((p) => p.when?.() ?? true);
    const page = pages.find((p) => p.name === this.openPage);
    if (!page) {
      this.first().rows.forEach(row);
      for (const p of pages) {
        const s = new Setting(containerEl).setName(p.name).setDesc(p.desc);
        s.settingEl.addClass("ip-set-page");
        const open = () => {
          this.firstTop = containerEl.scrollTop;
          this.openPage = p.name;
          this.drawAll();
          containerEl.scrollTop = 0;
        };
        s.addExtraButton((b) => b.setIcon("chevron-right").setTooltip(`Open ${p.name}`));
        s.settingEl.addEventListener("click", open); // (the arrow too)
      }
      return;
    }
    new Setting(containerEl)
      .setName(page.name)
      .setHeading()
      .addButton((b) =>
        b.setButtonText("‹ All settings").onClick(() => {
          this.openPage = null;
          this.drawAll();
          containerEl.scrollTop = this.firstTop;
        })
      );
    for (const g of page.groups) {
      if (g.heading) new Setting(containerEl).setName(g.heading).setHeading();
      g.rows.forEach(row);
    }
  }
  private fill(s: Setting, r: Row) {
    s.setName(r.name);
    if (r.desc) s.setDesc(typeof r.desc === "function" ? r.desc() : r.desc);
    r.make?.(s);
    this.onScreen.set(r.name, { s, r });
  }
  private onScreen = new Map<string, { s: Setting; r: Row }>();
  // Something other rows depend on changed: draw the live ones again, and
  // show or hide the ones that come and go.
  private refresh() {
    for (const { s, r } of [...this.onScreen.values()])
      if (r.live) {
        s.clear();
        this.fill(s, r);
      }
    if (requireApiVersion("1.13.0")) this.refreshDomState();
    else for (const { s, r } of this.onScreen.values()) if (r.when) s.settingEl.toggle(r.when());
  }

  // ---- kinds of rows ------------------------------------------------------------
  private get st(): InkPagesSettings {
    return this.plugin.settings;
  }
  private save() {
    return this.plugin.saveSettings();
  }
  private toggle(name: string, desc: string, key: KeyOf<boolean>, o: { on?: boolean; after?: () => void } = {}): Row {
    return {
      name,
      desc,
      make: (s) =>
        s.addToggle((t) =>
          t.setValue(this.st[key] ?? o.on ?? false).onChange(async (v) => {
            this.st[key] = v;
            await this.save();
            o.after?.();
          })
        ),
    };
  }
  private choice<T extends string>(
    name: string,
    desc: string | undefined,
    options: Record<T, string>,
    get: () => T,
    set: (v: T) => void,
    after?: () => void
  ): Row {
    return {
      name,
      desc,
      make: (s) =>
        s.addDropdown((d) =>
          d
            .addOptions(options)
            .setValue(get())
            .onChange(async (v) => {
              set(v as T);
              await this.save();
              after?.();
            })
        ),
    };
  }
  private slider(name: string, desc: string, limits: [number, number, number], key: KeyOf<number>, dflt: number): Row {
    return {
      name,
      desc,
      make: (s) =>
        s.addSlider((sl) =>
          showSliderValue(sl.setLimits(...limits).setValue(this.st[key] ?? dflt)).onChange(async (v) => {
            this.st[key] = v;
            await this.save();
          })
        ),
    };
  }
  private text(
    name: string,
    desc: Row["desc"],
    get: () => string,
    set: (v: string) => void,
    o: { placeholder?: string; secret?: boolean } = {}
  ): Row {
    return {
      name,
      desc,
      make: (s) =>
        s.addText((t) => {
          if (o.secret) t.inputEl.type = "password";
          if (o.placeholder) t.setPlaceholder(o.placeholder);
          t.setValue(get() || "").onChange(async (v) => {
            set(v);
            await this.save();
          });
        }),
    };
  }
  private inkViews(): InkPagesView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_INK)
      .map((l) => l.view)
      .filter((v) => v instanceof InkPagesView);
  }

  // ---- the pages ------------------------------------------------------------------
  private first(): Group {
    return {
      rows: [
        {
          name: "Guide and support",
          desc: "The full guide is online. InkPages is free and open source: help support its development and maintenance by donating.",
          aliases: ["help", "donate"],
          make: (s) =>
            s
              .addButton((b) => b.setButtonText("Open the guide").onClick(() => window.open("https://corilo.github.io/obsidian-inkpages/")))
              .addButton((b) => b.setButtonText("♥ Sponsor").onClick(() => window.open("https://github.com/sponsors/corilo")))
              .addButton((b) => b.setButtonText("♥ PayPal").onClick(() => window.open("https://paypal.me/YuriCorilo"))),
        },
        // (on Android, until the app has answered once)
        this.getPenApp(() => helperSupported() && !this.plugin.penAppFound),
        {
          name: "Battery saver",
          desc:
            "Pauses what works on its own while you write or zoom: reading handwriting automatically, sharp ink when " +
            "zoomed and drawing ahead of the pen. They come back as they were. For this device only. " +
            "Also on the Quick button at the top of a notebook, with other switches you may want at hand.",
          aliases: ["power", "energy", "quick settings"],
          make: (s) => s.addToggle((t) => t.setValue(this.plugin.batterySaver).onChange((v) => this.plugin.setBatterySaver(v))),
        },
      ],
    };
  }
  private getPenApp(when?: () => boolean): Row {
    return {
      name: "Get the InkPages Pen app for BOOX",
      desc:
        "Free companion app for BOOX tablets: ink with no lag, and the pen's side button. Opens the download and the " +
        "steps to install it; do this on the tablet.",
      aliases: ["apk", "download", "install", "companion", "helper", "android", "onyx", "instant ink"],
      make: (s) => s.addButton((b) => b.setButtonText("Download").onClick(() => window.open(PEN_APP_PAGE))),
      when,
    };
  }
  private pages(): Page[] {
    return [
      this.writing(),
      this.screen(),
      this.notebooks(),
      this.recognition(),
      this.dictionary(),
      this.bible(),
      this.instantInk(),
      this.tuning(),
    ];
  }

  private writing(): Page {
    const st = this.st;
    return {
      name: "Writing and erasing",
      desc: "Pen button, palm rejection, clean shapes, scribble to erase",
      groups: [
        {
          heading: "Pen",
          rows: [
            this.toggle(
              "Stylus only (palm rejection)",
              "On: the pen draws, and fingers pan/pinch-zoom the page (recommended for Boox). " +
                "Off: a single finger also draws, two fingers still pinch-zoom.",
              "penOnly"
            ),
            this.choice(
              "Pen side button",
              "What the stylus side button (or a pen's eraser end) does. Hold to erase: erase while you hold it, " +
                "back to your pen when you let go. Switch to the eraser: press it once and the eraser stays on; " +
                "press it again to go back to your pen. Off: InkPages leaves the button alone. " +
                "On a BOOX, InkPages sees the button through the InkPages Pen app (switching back needs app 0.6.5); " +
                "if nothing happens, check that BOOX's own settings don't use the side button for something else.",
              { hold: "Hold to erase", toggle: "Switch to the eraser (press again to go back)", off: "Off" },
              () => st.penButton ?? (st.penButtonErases === false ? "off" : "hold"),
              (v) => {
                st.penButton = v;
                st.penButtonErases = v !== "off";
              }
            ),
            this.choice(
              "Pen settings open as",
              "Tap a pen at the top to change it. Pop-up: under that pen, as on a computer. " +
                "Panel at the bottom: full width along the bottom of the screen, on a touch screen only.",
              { popup: "Pop-up under the pen", sheet: "Panel at the bottom (touch screens)" },
              () => (st.penPanel === "sheet" ? "sheet" : "popup"),
              (v) => (st.penPanel = v)
            ),
            {
              name: "Pen presets",
              desc: "Pens, widths and colours are set from the preset row in the notebook's top bar (tap a preset twice to edit it, ＋ to add one). This restores the four starting presets.",
              make: (s) =>
                s.addButton((b) =>
                  b.setButtonText("Reset presets").onClick(async () => {
                    this.st.presets = defaultPresets();
                    this.st.activePreset = this.st.presets[0].id;
                    await this.save();
                    new Notice("Pen presets reset. Reopen notebooks to see them.");
                  })
                ),
            },
          ],
        },
        {
          heading: "Shapes",
          rows: [
            this.toggle(
              "Hold to make a clean shape",
              "Draw a line, box, circle, triangle or arrow with the pen or highlighter and keep the pen still " +
                "for a moment at the end: it turns into a clean shape. Lift without pausing to keep it as drawn. " +
                "Undo brings the hand-drawn one back.",
              "shapeHold"
            ),
            this.toggle(
              "Snap shapes to grid",
              "When drawing lines/shapes, snap endpoints to the template's grid/lines and snap line & arrow angles to 45°.",
              "snapToGrid"
            ),
          ],
        },
        {
          heading: "Erasing",
          rows: [
            this.toggle(
              "Scribble to erase",
              "Without switching to the eraser, scratch out ink with the pen or highlighter: go side to side " +
                "across it at least three times, on top of the ink, and it is erased when you lift the pen. " +
                "Handwriting never does that, so it still writes. Undo brings it back. Also in the Erase menu.",
              "scribbleErase",
              { after: () => this.refresh() }
            ),
            {
              ...this.choice(
                "Scribble erases",
                "What a scribble takes out. Whole strokes it crosses: the simplest and most predictable. " +
                  "Just the ink under the scribble: rubs out only the covered part, splitting strokes.",
                { stroke: "Whole strokes it crosses", partial: "Just the ink under the scribble" },
                () => (st.scribbleEraseMode === "partial" ? "partial" : "stroke"),
                (v) => (st.scribbleEraseMode = v)
              ),
              when: () => st.scribbleErase === true,
            },
          ],
        },
      ],
    };
  }

  private screen(): Page {
    const st = this.st;
    const relayout = () => this.plugin.refreshLayout();
    return {
      name: "Screen and page turning",
      desc: "Tool rail side, background, sharp zoom, swiping and scrolling",
      groups: [
        {
          heading: "Screen",
          rows: [
            this.choice(
              "Tool rail side",
              "Left suits right-handed writing; right keeps the rail away from a left hand.",
              { left: "Left (right-handed)", right: "Right (left-handed)" },
              () => st.railSide,
              (v) => (st.railSide = v),
              relayout
            ),
            this.choice<string>(
              "Room for Obsidian's buttons (phone)",
              "On a phone, Obsidian's tab, search and add buttons float over the bottom of the screen. InkPages keeps " +
                "its bottom bar above them. If it is covered, or there is an empty band, choose the room yourself.",
              { auto: "Automatic", "0": "None", "60": "Small", "84": "Medium", "110": "Large", "140": "Very large" },
              () => (st.phoneBottom == null ? "auto" : String(st.phoneBottom)),
              (v) => (st.phoneBottom = v === "auto" ? undefined : Number(v)),
              relayout
            ),
            this.choice(
              "Background around the page",
              "The 'desk' the page sits on. A darker desk makes a white page stand out. " +
                "Auto: medium grey with a light Obsidian theme, dark grey with a dark theme.",
              { auto: "Auto (follow theme)", light: "Light grey", medium: "Medium grey", dark: "Dark" },
              () => st.deskColor || "auto",
              (v) => (st.deskColor = v),
              () => this.inkViews().forEach((v) => v.applyDesk())
            ),
            this.toggle(
              "Sharp ink when zoomed",
              "When you zoom in past the page's fitted size, redraw what is on screen (ink, lines, PDF) " +
                "at full screen resolution once the page stops moving. Off: the page is enlarged as is, " +
                "which is a little softer but saves one redraw (and one e-ink refresh) after each zoom. Battery saver pauses it.",
              "sharpZoom",
              { on: true, after: relayout }
            ),
            this.toggle("Show tag markers on pages", "Dotted outline + tag chip around tagged handwriting (screen only, never exported).", "showTagMarkers"),
          ],
        },
        {
          heading: "Turning pages",
          rows: [
            this.toggle(
              "Swipe to turn pages",
              "A quick sideways finger swipe turns the page while the page fits the width (not zoomed in). " +
                "Zoomed in, a swipe pans as before.",
              "swipePages"
            ),
            this.toggle(
              "Scroll past a page to turn it",
              "Scrolling (finger or mouse wheel) well past the bottom of a page opens the next page at its top; " +
                "past the top, the previous page at its bottom. Always on with scroll lock.",
              "scrollPages"
            ),
            this.toggle(
              "Page in the chapter",
              "On PDF notebooks with a table of contents, show by the page slider which page of its chapter you are on (1/6 on the chapter's first page, 6/6 on its last).",
              "chapterLeft",
              { after: relayout }
            ),
          ],
        },
      ],
    };
  }

  private notebooks(): Page {
    const st = this.st;
    const templates = Object.fromEntries(TEMPLATE_ORDER.map((t) => [t, TEMPLATE_LABELS[t]])) as Record<TemplateId, string>;
    return {
      name: "Notebooks and files",
      desc: "Page size and template, folders, backups, index notes",
      groups: [
        {
          heading: "New notebooks",
          rows: [
            this.choice<PageSize>(
              "Default page size",
              undefined,
              { a4: "A4", a5: "A5", b5: "B5", letter: "US Letter", legal: "US Legal" },
              () => st.defaultPageSize,
              (v) => (st.defaultPageSize = v)
            ),
            this.choice(
              "Default template",
              undefined,
              templates,
              () => st.defaultTemplate,
              (v) => (st.defaultTemplate = v)
            ),
            this.text(
              "Notebook for pages made in notes",
              "“Insert a handwritten page here” (in a Markdown note) adds the page to this notebook. " +
                "Empty: each note gets its own, next to it (“Meeting (handwriting).ink”).",
              () => st.notePagesNotebook,
              (v) => (st.notePagesNotebook = v.trim()),
              { placeholder: "one per note" }
            ),
          ],
        },
        {
          heading: "Files",
          rows: [
            this.toggle(
              "Keep each PDF notebook in its own folder",
              "Importing a PDF, or annotating one already in the vault, puts the PDF in a folder named after it, " +
                "with its notebook, index note and exports. Links to the PDF keep working. For older notebooks: " +
                "the command “Put this notebook, its PDF and exports in one folder”.",
              "pdfFolders"
            ),
            this.text(
              "InkPages folder",
              "Where clip snapshots (…/clips) and your template images (…/templates) are stored.",
              () => st.assetFolder,
              (v) => (st.assetFolder = v.trim().replace(/^\/+|\/+$/g, "") || "InkPages")
            ),
            this.toggle(
              "Backup copies of notebooks",
              "Before InkPages first saves over a notebook you opened, and then at most every 10 minutes, " +
                `it keeps a copy in its own folder (${this.plugin.manifest.dir || `${this.app.vault.configDir}/plugins/inkpages`}/backups, the 12 most ` +
                "recent notebooks). A notebook that can't be read offers to restore one. Big notebooks " +
                "take as much space again.",
              "backups",
              { on: true }
            ),
          ],
        },
        {
          heading: "Index notes",
          rows: [
            {
              name: "How index notes work",
              desc: "Each notebook (Name.ink) has an index note (Name.md) next to it. Its properties and tags are the notebook's; InkPages keeps a generated block in it listing tagged pages, tagged selections (with a snapshot) and links, each linking back into the notebook. Write anything else in that note freely.",
            },
            this.toggle(
              "Live pictures in index notes",
              "Tagged and linked selections in a notebook's index note are shown straight from the notebook " +
                "(always up to date, no picture files in InkPages/clips). Off: a PNG snapshot each, which also " +
                "shows on devices without InkPages.",
              "indexEmbeds",
              // rewrite the index notes of open notebooks now, not at their next save
              { after: () => this.inkViews().forEach((v) => void v.syncIndexNow()) }
            ),
          ],
        },
      ],
    };
  }

  private recognition(): Page {
    const st = this.st;
    const where = () =>
      createFragment((f) => {
        f.appendText("Sign up at ");
        f.createEl("a", { text: "developer.myscript.com", href: "https://developer.myscript.com/" });
        f.appendText(
          ", create a key for the cloud (web) API, and paste its application key and HMAC key here. " +
            "The free developer plan has a monthly allowance; MyScript's terms apply. " +
            "The keys are kept in this plugin's settings file in your vault, so they sync with it."
        );
      });
    const myscript = () => st.ocrProvider === "myscript";
    const hmac = this.text(
      "MyScript HMAC key",
      "Used to sign each request on this device; it is never sent itself.",
      () => st.myscriptHmacKey,
      (v) => (st.myscriptHmacKey = v.trim()),
      { secret: true }
    );
    return {
      name: "Handwriting to text",
      desc: "Online recognition, recognizer and language, reading automatically",
      groups: [
        {
          rows: [
            this.toggle(
              "Handwriting to text (online)",
              "Turns handwriting into text: Handwriting to text (lasso Aa Text, ⋯ menu, commands) " +
                "and the ✍ Tag / ✍ Property tools. When on, the pen strokes being read (their points, " +
                "not a picture) are sent over the network to the recognizer chosen below. Off by default. Also on the Quick button in a notebook.",
              "onlineOCR"
            ),
            this.toggle(
              "Read handwriting automatically",
              "Read a page again a few seconds after you stop writing on it, so Search and the index " +
                "note (Obsidian search) always find your handwriting. Needs the switch above; sends " +
                "every page you write on, which uses battery and data. Battery saver pauses it; the Quick button in a notebook turns it on and off.",
              "autoOcr"
            ),
            this.text(
              "Recognition language",
              "Language code for recognition, e.g. en, es, fr, de, zh, ja (or with a region: pt-BR, en-GB).",
              () => st.ocrLang,
              (v) => (st.ocrLang = v.trim() || "en")
            ),
            this.choice(
              "Recognizer",
              "Google: free, nothing to set up, reads one line at a time (inputtools.google.com). " +
                "MyScript: more accurate, reads whole pages at once, needs your own keys (cloud.myscript.com).",
              { google: "Google (free, no setup)", myscript: "MyScript (most accurate, your keys)" },
              () => st.ocrProvider || "google",
              (v) => (st.ocrProvider = v),
              () => this.refresh()
            ),
          ],
        },
        {
          rows: [
            {
              ...this.text(
                "MyScript application key",
                where,
                () => st.myscriptAppKey,
                (v) => (st.myscriptAppKey = v.trim()),
                { secret: true, placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" }
              ),
              when: myscript,
            },
            {
              ...hmac,
              when: myscript,
              make: (s) => {
                hmac.make?.(s);
                s.addButton((b) =>
                  b.setButtonText("Test").onClick(async () => {
                    b.setDisabled(true);
                    try {
                      const r = await testRecognizer(st.ocrLang || "en");
                      new Notice(r ? `MyScript works: it read “${r}”.` : "MyScript answered, but read no text.");
                    } catch (e) {
                      new Notice(`MyScript test failed: ${errText(e)}`, 10000);
                    } finally {
                      b.setDisabled(false);
                    }
                  })
                );
              },
            },
          ],
        },
      ],
    };
  }

  private bible(): Page {
    const st = this.st;
    const providers = Object.fromEntries((["web", "esv", "nlt", "apibible"] as Provider[]).map((p) => [p, PROVIDER_LABELS[p]]));
    return {
      name: "Bible verses",
      desc: "Inserting verses, translations and their keys, Logos links",
      groups: [
        {
          rows: [
            {
              name: "How it works",
              desc: "Type a reference like “John 3:16” in any Markdown note and pick the suggestion to insert the verse. ESV, NIV and NLT are copyrighted, so their text is fetched from official/licensed APIs using your own key — none is bundled. WEB (public domain) works with no key.",
            },
            this.toggle("Recognize references while typing", "", "bibleEnabled"),
            this.text(
              "Optional trigger prefix",
              "Leave empty to recognize book names directly. Set e.g. “+” to only trigger after that character (quieter in long prose).",
              () => st.bibleTriggerPrefix,
              (v) => (st.bibleTriggerPrefix = v)
            ),
            this.choice(
              "Default translation",
              undefined,
              providers,
              () => st.bibleDefault,
              (v) => (st.bibleDefault = v)
            ),
          ],
        },
        {
          heading: "Inserted verses",
          rows: [
            this.choice(
              "Insert style",
              undefined,
              { blockquote: "Blockquote", callout: "Quote callout (> [!quote])", inline: "Inline" },
              () => st.bibleFormat,
              (v) => (st.bibleFormat = v)
            ),
            this.toggle("Verse numbers (when there is more than one verse)", "", "bibleVerseNumbers"),
            this.toggle("Include the reference", "", "bibleIncludeRef"),
            this.toggle(
              "Link references to Logos",
              "The reference of an inserted passage is a link that opens it in Logos Bible Software (the app if it's " +
                "installed, app.logos.com if not), in the same translation when Logos has it, otherwise the ESV. " +
                "Also offers “Link” to insert just the reference. Needs “Include the reference”.",
              "bibleLogosLinks",
              { on: true }
            ),
            this.toggle(
              "Include the translation label",
              "ESV and NLT always keep their initials, “(ESV)” / “(NLT)”, after each quotation: their publishers require it.",
              "bibleIncludeTranslation"
            ),
            this.toggle("Include the copyright / attribution line", "", "bibleIncludeCopyright"),
          ],
        },
        {
          heading: "Verse studies",
          rows: [
            this.choice(
              "Study page",
              "What a new Bible verse study is written on. The dialog offers the same choice and remembers it.",
              Object.fromEntries(STUDY_CHOICES),
              () => studyTemplate(st.studyTemplate) as string,
              (v) => (st.studyTemplate = v)
            ),
            this.text(
              "Folder for verse studies",
              "Where “New Bible verse study…” puts its notebooks, e.g. “Bible/Studies” (made if it isn't there). " +
                "Empty: next to the open note.",
              () => st.studyFolder || "",
              (v) => (st.studyFolder = v.trim()),
              { placeholder: "Bible/Studies" }
            ),
          ],
        },
        {
          heading: "Bible translations and keys",
          rows: [
            this.text(
              "ESV API key",
              "ESV (Crossway): free from api.esv.org. Subject to Crossway's usage limits.",
              () => st.esvApiKey,
              (v) => (st.esvApiKey = v.trim())
            ),
            this.text(
              "NLT API key",
              "NLT (Tyndale): from api.nlt.to (the demo key “TEST” works for up to 50 verses at a time). Tyndale closes the NLT API on 1 January 2027; after that InkPages gets the NLT from API.Bible with your API.Bible key below.",
              () => st.nltApiKey,
              (v) => (st.nltApiKey = v.trim())
            ),
            this.text(
              "API.Bible key",
              "For the NIV and others. The NIV has no free public API: this works if API.Bible (api.bible) has given your key access to it. You are responsible for your licensing.",
              () => st.apiBibleKey,
              (v) => (st.apiBibleKey = v.trim())
            ),
            this.text(
              "API.Bible Bible (ID or abbreviation)",
              "The Bible to use with that key: its ID, or just its abbreviation (e.g. NIV).",
              () => st.apiBibleId,
              (v) => (st.apiBibleId = v.trim())
            ),
            this.text(
              "Public-domain translation code",
              "For the free option (bible-api.com): web, kjv, asv, bbe, bsb, oeb-us, webbe… and other languages; the list is at bible-api.com.",
              () => st.webTranslation,
              (v) => (st.webTranslation = v.trim() || "web")
            ),
          ],
        },
      ],
    };
  }

  private instantInk(): Page {
    const st = this.st;
    // on other devices: just where to get the app for the tablet
    if (!helperSupported())
      return {
        name: "Instant ink on BOOX",
        desc: "Get the InkPages Pen app for a BOOX tablet",
        groups: [{ rows: [this.getPenApp()] }],
      };
    return {
      name: "Instant ink on BOOX",
      desc: "The InkPages Pen app: how its quick line looks and behaves",
      groups: [
        {
          rows: [
            this.getPenApp(),
            {
              name: "Instant ink with the InkPages Pen app",
              desc:
                "On a BOOX, the free InkPages Pen app draws your stroke straight onto the e-ink " +
                "screen while you write, with no lag, the way BOOX Notes does. InkPages tells it " +
                "where the page is and which pen you hold, so it never draws on menus, toolbars " +
                "or other apps. Install the app, open it once, then leave this on.",
              make: (s) =>
                s
                  .addDropdown((d) =>
                    d
                      .addOptions({ on: "On", off: "Off" })
                      .setValue(st.penHelper || "on")
                      .onChange(async (v) => {
                        st.penHelper = v === "off" ? "off" : "on";
                        await this.save();
                        this.plugin.syncPenHelper();
                      })
                  )
                  .addButton((b) => b.setButtonText("Test").onClick(() => this.testPenApp())),
            },
          ],
        },
        {
          heading: "Quick line",
          rows: [
            this.choice(
              "Quick line: brush",
              "How the app draws while you write. “Match my pen” uses an even pencil line for " +
                "pencil and low-pressure pens and a pressure fountain pen otherwise. The finished " +
                "stroke always uses your InkPages pen.",
              {
                auto: "Match my pen",
                pencil: "Pencil (even width)",
                fountain: "Fountain pen (pressure)",
                brush: "Brush (pressure, soft)",
                charcoal: "Charcoal (textured)",
                marker: "Marker (wide, flat)",
              },
              () => st.penHelperStyle || "auto",
              (v) => (st.penHelperStyle = v)
            ),
            this.slider("Quick line: width", "Relative to your pen's width at the current zoom. 100% = the same.", [50, 200, 10], "penHelperWidth", 100),
            this.choice(
              "Quick line: darkness",
              "Light pen colours can be hard to see on e-ink while you write; this only changes the quick line.",
              { pen: "My pen's colour", black: "Black", dark: "Dark grey", grey: "Grey" },
              () => st.penHelperShade || "pen",
              (v) => (st.penHelperShade = v)
            ),
            this.slider(
              "Quick line: stays after lifting the pen (ms)",
              "How long the screen keeps the quick line before it refreshes to show InkPages' " +
                "finished stroke. Shorter feels snappier; too short (under ~300 ms) can flash an " +
                "empty spot before the finished stroke appears, and more refreshes cost battery. Default 600.",
              [150, 3000, 50],
              "penHelperRefreshMs",
              600
            ),
            this.slider(
              "Switch off after leaving Obsidian (ms)",
              "When Obsidian goes to the background it stops talking to the app; after this long " +
                "the app stops drawing. Shorter protects other apps sooner; too short can switch it " +
                "off while Obsidian is just busy. Default 2500.",
              [1500, 10000, 250],
              "penHelperQuietMs",
              2500
            ),
            this.toggle(
              "Also draw InkPages' own live stroke",
              "Off: while the app shows the stroke, InkPages skips drawing it a second time " +
                "(less work, no double line). The finished stroke is drawn when you lift the pen either way.",
              "penHelperOwnInk"
            ),
          ],
        },
      ],
    };
  }

  private tuning(): Page {
    const st = this.st;
    const fitted = () => !!(st.kbScale || st.kbNudge);
    return {
      name: "Speed and troubleshooting",
      desc: "Ink speed, fitting the keyboard, measuring this device",
      groups: [
        {
          heading: "Ink speed",
          rows: [
            this.toggle(
              "Low-latency ink",
              "Draw the stroke you're writing on a separate screen-sized layer that the system can " +
                "show without waiting for the rest of the page (fastest on most devices). Turn off " +
                "to compare, if writing feels slower with it.",
              "fastInk",
              { on: true }
            ),
            this.choice(
              "Draw ahead of the pen",
              "While you write, draw a short guessed line past the last pen sample and " +
                "replace it with the real ink as samples arrive. Off by default: the guess " +
                "overshoots on sharp turns, especially on e-ink. Needs Low-latency ink. Battery saver pauses it.",
              { off: "Off", short: "A little (25 ms)", long: "More (50 ms)" },
              () => st.penPredict || "off",
              (v) => (st.penPredict = v)
            ),
          ],
        },
        {
          heading: "On-screen keyboard",
          rows: [
            this.toggle(
              "Show the fit to keyboard tab",
              "While you type, a ⇕ tab on top of the footer lets you drag the page's bottom to the keyboard's top " +
                "(remembered; double-tap it for the automatic fit). Turn it on only if the page and the keyboard don't line up.",
              "kbGrip",
              { after: () => this.inkViews().forEach((v) => v.refreshKeyboardFit()) }
            ),
            {
              name: "Keyboard fit",
              live: true,
              desc: () =>
                fitted()
                  ? "Fitted by hand with the ⇕ tab (applies even while the tab is hidden). Reset to go back to the automatic fit."
                  : "Automatic. If the page doesn't reach the keyboard while typing, turn on the tab above and drag it to the keyboard.",
              make: (s) =>
                s.addButton((b) =>
                  b
                    .setButtonText("Reset")
                    .setDisabled(!fitted())
                    .onClick(async () => {
                      delete st.kbScale;
                      delete st.kbNudge;
                      await this.save();
                      this.refresh();
                    })
                ),
            },
            this.toggle(
              "Show keyboard measurements",
              "Troubleshooting: while on, a line at the top of the screen shows how InkPages sizes the page " +
                "around the on-screen keyboard. If the keyboard leaves a gap or covers the page, take a photo of it while typing.",
              "kbDebug"
            ),
          ],
        },
        {
          heading: "Measure",
          rows: [
            {
              name: "Device check",
              desc:
                "A writing pad that measures what this device gives InkPages: pen samples per second, how late " +
                "they arrive, frame rate, the pen's side button and eraser end, and palm touches. Run it once " +
                "per refresh mode and copy the report into an issue: it is how InkPages gets tuned for devices.",
              make: (s) => s.addButton((b) => b.setButtonText("Open").onClick(() => this.plugin.openDeviceCheck())),
            },
            this.toggle(
              "Show pen latency stats",
              "After each stroke, show in the bottom bar how long pen events waited before being " +
                "drawn, how long drawing took, and the pen's sample rate. Useful for tuning a device.",
              "showInputStats"
            ),
          ],
        },
      ],
    };
  }

  private async testPenApp() {
    if (!helperSupported()) return void new Notice("The InkPages Pen app is for BOOX (Android) tablets.");
    this.plugin.syncPenHelper();
    const h = this.plugin.penHelper;
    if (!h) return void new Notice("Turn the setting on first.");
    const r = await h.ping();
    new Notice(
      r
        ? `InkPages Pen ${r.version ?? ""} is running` +
            (r.cal ? ` (screen offset ${r.cal[0]}, ${r.cal[1]} px).` : ".") +
            (r.pen ? ` Pen: ${r.pen}.` : r.button ? ` Pen button: ${r.button}.` : "") +
            " Open a notebook and write."
        : `No answer from the InkPages Pen app (${h.lastError || "not running"}). ` +
            "Not installed yet? Tap Download, above. If it is, open the app once; if it is open, restart Obsidian.",
      10000
    );
  }

  // ---- dictionary (Define on a selected word): offline dictionaries (v0.43) ------
  private dictList: OfflineDictInfo[] | null = null; // null: not read yet
  private dictReading = false;
  private async readDicts() {
    if (this.dictReading) return;
    this.dictReading = true;
    try {
      this.dictList = await this.plugin.dicts.list();
    } finally {
      this.dictReading = false;
    }
    this.refresh();
  }
  // An install that is running shows its step, also after Settings is opened
  // again; when it ends the list is read again.
  private dictWasBusy = false;
  private watchDicts = () => {
    const busy = !!this.plugin.dictBusy;
    if (this.dictWasBusy && !busy) void this.readDicts();
    else if (busy !== this.dictWasBusy) this.refresh();
    else if (busy) this.onScreen.get(ENGLISH_ROW)?.s.setDesc(this.plugin.dictBusy ?? "");
    this.dictWasBusy = busy;
  };
  private dictionary(): Page {
    const st = this.st;
    const wordnet = () => this.dictList?.find((d) => d.id === WORDNET_ID);
    const others = () => (this.dictList ?? []).filter((d) => d.id !== WORDNET_ID);
    const remove = async (b: ButtonComponent, d: OfflineDictInfo) => {
      b.setDisabled(true).setButtonText("Removing…");
      await this.plugin.dicts.remove(d.id).catch(() => {});
      await this.readDicts();
    };
    return {
      name: "Dictionary",
      desc: "Looking words up online or offline, offline dictionaries",
      groups: [
        {
          rows: [
            this.choice(
              "Look words up",
              "Define (select a word on a page) shows its meaning. Offline: from the dictionaries below, on this device, " +
                "nothing sent. Online: the Free Dictionary API and Wiktionary (only the word is sent).",
              { auto: "Offline first, then online", offline: "Offline only", online: "Online only" },
              () => st.dictMode || "auto",
              (v) => (st.dictMode = v)
            ),
            {
              name: ENGLISH_ROW,
              live: true,
              desc: () => {
                const wn = wordnet();
                return (
                  this.plugin.dictBusy ||
                  (wn
                    ? `Installed: ${wn.name}, ${wn.count.toLocaleString()} words and phrases, with irregular forms (ran → run). WordNet 3.1 © 2011 Princeton University.`
                    : "WordNet 3.1 (Princeton University): about 150,000 English words and phrases, with examples. A 6.4 MB download, once; about 25 MB on the device.")
                );
              },
              make: (s) => {
                this.dictWasBusy = !!this.plugin.dictBusy;
                this.plugin.dictWatchers.add(this.watchDicts);
                if (!this.dictList) void this.readDicts();
                const busy = this.dictWasBusy;
                const wn = wordnet();
                s.addButton((b) => {
                  b.setButtonText(busy ? "Working…" : wn ? "Remove" : "Download").setDisabled(busy || !this.dictList);
                  if (!wn && !busy) b.setCta();
                  // (the download says itself what went wrong)
                  b.onClick(() => (wn ? remove(b, wn) : this.plugin.downloadEnglishDictionary().catch(() => {})));
                });
              },
            },
            {
              name: "Add a dictionary (any language)",
              live: true,
              desc:
                "A StarDict dictionary, the format BOOX and many reading apps use: copy its files (.ifo, .idx, .dict or .dict.dz, " +
                "and .syn if there is one) into your vault, then pick its .ifo file here. It is converted once and kept with InkPages. " +
                "The English one can be added this way too: put en-wordnet-3.1.ipd.gz (from the InkPages repository) in the vault.",
              make: (s) =>
                s.addButton((b) =>
                  b
                    .setButtonText("Add…")
                    .setDisabled(!!this.plugin.dictBusy)
                    .onClick(() => this.addDictionary())
                ),
            },
            {
              name: "Your dictionaries",
              live: true,
              when: () => others().length > 0,
              desc: () =>
                createFragment((f) => {
                  for (const d of others()) {
                    const line = f.createDiv({ cls: "ip-set-dict" });
                    line.createSpan({ text: `${d.name}: ${d.count.toLocaleString()} words, added ${new Date(d.added).toLocaleDateString()}` });
                    const b = new ButtonComponent(line).setButtonText("Remove").setDisabled(!!this.plugin.dictBusy);
                    b.buttonEl.setAttr("aria-label", `Remove ${d.name}`);
                    b.onClick(() => remove(b, d));
                  }
                }),
            },
          ],
        },
      ],
    };
  }
  private addDictionary() {
    const files = this.app.vault.getFiles().filter((f) => f.extension.toLowerCase() === "ifo" || /\.ipd\.gz$/i.test(f.name));
    if (!files.length) {
      new Notice("No .ifo (or .ipd.gz) file in the vault. Copy the dictionary's files into the vault first (any folder).", 8000);
      return;
    }
    new IfoPickerModal(this.app, files, (f) => void this.plugin.addDictionaryFile(f).catch(() => {})).open(); // (it says what went wrong)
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
