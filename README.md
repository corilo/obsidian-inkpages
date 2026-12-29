# InkPages — handwriting and typed notes that live inside Obsidian

[![Plugin version](https://img.shields.io/github/manifest-json/v/corilo/obsidian-inkpages?label=plugin&color=7c3aed)](https://github.com/corilo/obsidian-inkpages/blob/main/manifest.json)
[![Install from Obsidian's community plugins](https://img.shields.io/badge/install-Obsidian_community_plugins-7c3aed?logo=obsidian&logoColor=white)](https://community.obsidian.md/plugins/inkpages)
[![Obsidian](https://img.shields.io/github/manifest-json/minAppVersion/corilo/obsidian-inkpages?label=Obsidian&logo=obsidian&logoColor=white&color=483699)](https://obsidian.md)
[![InkPages Pen app](https://img.shields.io/badge/InkPages_Pen-0.6.8-3ddc84?logo=android&logoColor=white)](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.8.apk)
[![E-ink ready](https://img.shields.io/badge/e--ink-ready-000000)](#why-inkpages)
[![Tested on](https://img.shields.io/badge/tested_on-BOOX_%7C_Windows_%7C_Linux-555555)](#notes--current-limits-v01)
[![License: MIT](https://img.shields.io/github/license/corilo/obsidian-inkpages?color=blue)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/corilo/obsidian-inkpages)](https://github.com/corilo/obsidian-inkpages/commits/main)
[![Docs](https://img.shields.io/badge/docs-corilo.github.io%2Fobsidian--inkpages-111111)](https://corilo.github.io/obsidian-inkpages/)
[![Sponsor on GitHub](https://img.shields.io/badge/sponsor-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/corilo)
[![Donate with PayPal](https://img.shields.io/badge/donate-PayPal-0070ba?logo=paypal&logoColor=white)](https://paypal.me/YuriCorilo)

**Write by hand or type, on the same page, and it all becomes part of your
vault: real Obsidian tags, real links, real properties.** InkPages is a
complete note-taking app for the pen *and* the keyboard that runs inside
Obsidian, on e-readers and every drawing tablet, with ink that keeps up with
your pen.

<p align="center"><img src="docs/img/obsidian-notebook.webp" alt="InkPages in Obsidian: a handwritten notebook page between the file explorer, where the notebook sits next to its Markdown index note, and the Tags pane counting the handwritten tags" width="860"></p>
<p align="center"><sub>Real Obsidian 1.15 with InkPages 0.39. Left: the notebook (<code>.ink</code>) and its index note in the file explorer. Right: the Tags pane counts tags written on the page.</sub></p>

## Why InkPages

- **Built into Obsidian's tag, link and property systems.** Tag a scribble
  and it is a real `#tag` in the Tags pane and search. Link a handwritten
  word to a note and it shows up in that note's **backlinks** and in the
  **graph**. Notebook properties sit in the **Properties** panel and work
  with **Dataview**. Every result links straight back to the exact page or
  selection.
- **Both ways: handwriting ⇄ typed notes.**
  - *From the page to your notes:* tag, link, or turn handwriting into
    text (search finds it too); type straight onto the page in text boxes
    and tables.
  - *From your notes to the page:* put a handwritten page, or just one
    tagged selection, inside any Markdown note with `![[Notebook.ink#p=…]]`.
    It redraws as you write, and a tap opens the notebook right there. Links
    like `[[Notebook.ink#p=…]]` jump to the page.
  - *Round trips:* send a lasso selection to any note or today's daily
    note; start a handwritten page from inside a note; type `[[` and `#` on
    the page with Obsidian's suggestions; edit properties on either side.
- **A full note-taking app, not a sketch pad.** Notebooks and PDFs, page
  templates and a ruling designer, text boxes, tables, pictures, layers,
  lasso editing, clean shapes, a ruler, bookmarks, split view, handwriting
  recognition, PDF / PNG / Markdown export.
- **No writing lag on e-ink.** On BOOX, the free **InkPages Pen** companion
  app draws the stroke with BOOX's own pen engine, so the ink appears
  under the nib the moment it touches. The pen's side button erases, as in
  BOOX Notes.
- **Any pen Obsidian can see.** Pressure-sensitive, low-latency ink with
  palm rejection, built on the browser's standard pen input. Tested on BOOX
  and on a Huion pen display under Windows; other Android tablets, iPad,
  macOS, Surface and Wacom / XP-Pen tablets should work the same way but
  haven't been tested yet (see *Notes & current limits*).
- **Your files, plain and synced.** A notebook is one `.ink` file (plain
  JSON) plus an ordinary Markdown index note, so Obsidian Sync, iCloud,
  Syncthing or git carry it like any other note.

### See it in Obsidian

All taken in the Obsidian desktop app, with the plugin as it is in this repository.

| | |
|:---:|:---:|
| <img src="docs/img/obsidian-embed.webp" alt="A Markdown note with properties and a live embedded handwritten page, beside the notebook" width="400"> | <img src="docs/img/obsidian-backlinks.webp" alt="The Backlinks pane of a note lists the notebook, because a handwritten selection links to it" width="400"> |
| **Handwriting inside a note**, redrawn as you write | **Backlinks** from handwriting to your notes |
| <img src="docs/img/obsidian-graph.webp" alt="The graph view with the notebook, its index note, the notes it links to and its tags" width="400"> | <img src="docs/img/obsidian-search.webp" alt="Obsidian search finds a handwritten word through the notebook's index note" width="400"> |
| **Graph view**: notebooks, notes and tags together | **Search** finds handwriting |
| <img src="docs/img/obsidian-daily-note.webp" alt="Today's daily note with a handwritten selection sent from the notebook and a link back to it" width="400"> | <img src="docs/img/obsidian-pdf.webp" alt="A PDF with highlights and handwritten margin notes, next to its index note listing the tagged selection" width="400"> |
| **Send handwriting** to today's daily note | **PDFs** with their own index note |
| <img src="docs/img/obsidian-link-suggest.webp" alt="Typing [[Pho in a text box on the page shows Obsidian notes to link" width="400"> | <img src="docs/img/obsidian-page-switcher.webp" alt="The Go to a notebook page switcher listing notebook pages by title" width="400"> |
| **`[[` and `#` suggestions** while typing on the page | **Go to a notebook page…**: every titled page |

**Get it**

- **The plugin:** [InkPages in Obsidian's community plugins](https://community.obsidian.md/plugins/inkpages)
  ([how to install](#install)).
- **For BOOX tablets, the InkPages Pen app:**
  **[download InkPages Pen 0.6.8 (APK)](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.8.apk)**
  ([how to install](#on-a-boox-the-inkpages-pen-app)). Free; ink with no lag.

📖 **Guide:** [corilo.github.io/obsidian-inkpages](https://corilo.github.io/obsidian-inkpages/)

> ❤️ **Help support the development and maintenance of InkPages by donating.** InkPages is free and open source, and every new
> feature, fix and BOOX device test is done in spare time. A donation of any
> size keeps it going: **[GitHub Sponsors](https://github.com/sponsors/corilo)** or **[PayPal](https://paypal.me/YuriCorilo)**.

## Contents

- [Why InkPages](#why-inkpages)
  - [See it in Obsidian](#see-it-in-obsidian)
- [Features](#features)
- [How notebooks live in your vault](#how-notebooks-live-in-your-vault)
  - [PDF notebooks: one folder each (v0.36)](#pdf-notebooks-one-folder-each-v036)
- [Install](#install)
  - [On a BOOX: the InkPages Pen app](#on-a-boox-the-inkpages-pen-app)
  - [Install by hand](#install-by-hand)
- [Network use and privacy](#network-use-and-privacy)
- [Use](#use)
  - [Make a notebook or import a PDF](#make-a-notebook-or-import-a-pdf)
  - [Screen layout (BOOX Notes style)](#screen-layout-boox-notes-style)
  - [Page templates](#page-templates)
  - [Pen presets (like BOOX Notes)](#pen-presets-like-boox-notes)
  - [Writing](#writing)
  - [Navigation & views](#navigation--views)
  - [Pictures: crop and camera (v0.34)](#pictures-crop-and-camera-v034)
  - [Shapes & selection](#shapes--selection)
  - [Page setup](#page-setup)
  - [Bookmarks (v0.35)](#bookmarks-v035)
  - [Handwriting to text (v0.35)](#handwriting-to-text-v035)
  - [Tags & properties](#tags--properties)
  - [Links](#links)
  - [Handwriting inside your Markdown notes (v0.38)](#handwriting-inside-your-markdown-notes-v038)
  - [Notes and notebooks, both ways (v0.39)](#notes-and-notebooks-both-ways-v039)
  - [Text boxes](#text-boxes)
  - [Bible verses](#bible-verses)
  - [Bible verse study (v0.52)](#bible-verse-study-v052)
  - [On the e-ink tablet (v0.28)](#on-the-e-ink-tablet-v028)
  - [Instant ink on BOOX (InkPages Pen app)](#instant-ink-on-boox-inkpages-pen-app)
  - [Fixes in v0.43.1 (offline dictionary on BOOX)](#fixes-in-v0431-offline-dictionary-on-boox)
  - [Offline dictionary (v0.43)](#offline-dictionary-v043)
  - [Changes in v0.42.4](#changes-in-v0424)
  - [Fixes in v0.42.3 (keyboard band on BOOX, found from a measurement photo)](#fixes-in-v0423-keyboard-band-on-boox-found-from-a-measurement-photo)
  - [Fixes in v0.42.2 (from testing on a BOOX)](#fixes-in-v0422-from-testing-on-a-boox)
  - [Fixes in v0.37.4 (with InkPages Pen 0.6.6)](#fixes-in-v0374-with-inkpages-pen-066)
  - [Fixes in v0.37.3](#fixes-in-v0373)
  - [Fixes in v0.37.2](#fixes-in-v0372)
  - [Fixes in v0.36](#fixes-in-v036)
  - [Settings](#settings)
- [Notes & current limits (v0.1)](#notes--current-limits-v01)
- [Support InkPages](#support-inkpages)
- [Build from source](#build-from-source)

Full guide, nicer to read: **[InkPages docs](https://corilo.github.io/obsidian-inkpages/)**.
❤️ Help support the development and maintenance of InkPages by donating: **[GitHub Sponsors](https://github.com/sponsors/corilo)** or **[PayPal](https://paypal.me/YuriCorilo)**.

## Features

In the spirit of BOOX Notes:

- **Import a PDF** straight from your device — the ribbon's InkPages menu (or
  the "Import a PDF (from this device) and open it" command) opens the system
  file picker, copies the PDF into your vault, and opens it ready to annotate.
  (You can still annotate a PDF already in the vault, too.)
- **Insert menu** on the bottom bar — drop in a **link to another note**
  (tap to open it), an **image / attachment** (move & resize; exported into the
  PDF), a **text box**, a **Bible verse**, a **date stamp**, or a **tag /
  property**.
- **Add pages from templates** — lined, narrow-ruled, grid, dot grid, Cornell,
  music staff, or blank.
- **Custom ruling designer** — a live-preview gallery where you choose
  **how many lines** the page has (*Lines per page*, 0–60) and, optionally,
  how many **vertical lines** (or a **square grid** that matches the line
  spacing); the spacing follows from the page size and margin, so 20 lines
  is 20 lines on A4, A5 or Letter. Also margin inset, line style (solid /
  dashed / dotted), color, and an optional red margin rule. (Pages made
  before v0.20 keep their exact spacing until you change their ruling.)
  Apply it to this page, all pages, or set it as the default for new pages.
- **Lined areas on any page, PDF pages included** (v0.22) — *Insert → Lined
  area…* (v0.30: on a PDF page, also **Paper** on the left rail → *Lines on
  part of the page…* or *Lines on the whole page…*), drag a box over the part of the page that needs room to write
  (a margin, the space under a question), and choose how many lines, an
  optional grid, style and colour, with a live preview. Add it to this page,
  all pages, or a page range; it is drawn under your ink, shows in
  thumbnails and in the exported PDF, and can be removed (this page / all
  pages) from the Insert menu. Undo works for all of it.
- **Select the printed text of a PDF, look words up** (v0.31) — on a PDF
  page, **press and hold** on a word: with your **finger** (any tool), or
  with the **pen** in **Select**. Keep holding and drag to take in more
  words. A **loop** with the lasso around printed words picks them too
  (when there's no ink of the current layer inside, so it works on an
  empty layer). The bar above the words has **Define** (the meaning: from an
  **offline dictionary** on the device, v0.43, see *Offline dictionary*;
  or online from the Free Dictionary API / Wiktionary, and only the word
  is sent),
  **Copy**, and **Highlight** (a marker stroke over the words, on the
  current layer, one undo step), **# Tag** and **🔗 Link** (v0.31.3: the
  words are highlighted and become a tagged / linked selection, like
  handwriting: a chip on the page, and a line in the index note that
  quotes the words, with your note; the same words again add to it).
  Works on PDFs that contain text; scanned pages have none to pick.
- **Page in the chapter** (v0.31; v0.32: shorter, left of the page
  slider; v0.35.1: counts from the chapter's start) — on a PDF with a table
  of contents, the bottom bar shows **3/11**: page 3 of the 11 pages of
  this chapter (**1/11** on its first page, **11/11** on its last). Hold or
  hover on it for the chapter's name and the pages left; tap it to open the
  outline. Pages you added inside a chapter count too. (Settings: *Page in
  the chapter*.)
- **Layers, per page** (v0.22) — the **Layers** button on the left rail
  opens a small panel: add layers, pick the one you write on, **hide** or
  **lock** a layer, rename, move up/down, merge into the layer below, or
  delete (with undo). The eraser and lasso only touch the layer you're on;
  hidden layers are left out of thumbnails and the PDF export. A page with a
  single layer stores nothing extra.
- **Handwriting** with pressure-sensitive pen, highlighter, and a stroke or partial eraser.
- **Pinch-zoom & pan with your fingers** while the pen keeps drawing, plus
  **saved views** (★) you can name and jump back to.
- **Shapes** — straight line, rectangle, ellipse/circle, arrow, with optional
  **snapping** to the template grid and 45° angles.
- **Hold to make a clean shape** (v0.29) — draw a line, box, circle,
  triangle or arrow with the pen (or highlighter) and **keep the pen still
  for a moment** before lifting: it turns into a clean shape. Lift without
  pausing to keep it as drawn; **undo** once brings the hand-drawn one back.
  Handwriting is left alone. Can be turned off in settings.
- **Lasso select** — loop around strokes **and text boxes** to **move,
  resize, rotate**, duplicate, delete, **tag** or **link** them; **⋯** on the selection bar
  has **Copy**, **Cut**, **Colour** and **Bring to front / Send to back**,
  and **Paste** (bottom bar ⋯, or Ctrl/⌘+V on a PC) puts a copy on any
  page — of any notebook — at the same spot, ready to move (v0.28). (v0.27: text
  boxes and link chips are picked up too; resizing scales their font and
  width, rotating turns their position and keeps the text upright). v0.29: the
  **side handles** stretch in one direction only, and **rotation snaps to
  15° steps** (0°, 45°, 90°…) with the angle shown while you turn. The bar with these actions
  appears right next to the selection, at the same size at any zoom
  (v0.22.3: before, it sat at the page's top-right corner and was off
  screen when zoomed in).
- **Pages panel** (BOOX style) — slides in beside the page: rendered
  thumbnails (PDF page + your ink), the **PDF's own outline**, and tags.
  (v0.33: thumbnails are kept on the device between sessions, so the panel
  opens straight away next time; a page that changed, here or on another
  device, is drawn again. They live in the app's own storage, not in your
  vault, so nothing extra is synced.)
- **Typed text boxes on the page** — drop editable text anywhere on a page
  alongside your handwriting; moves/resizes/exports with the page.
- **Bible reference recognition** — type `John 3:16` in any note, or use the
  📖 Verse button to drop the verse into a text box **on the page** — from ESV /
  NLT / WEB (your API key) — see the copyright note below.
- **Handwritten tags & properties** — write a tag or a property with the pen,
  recognize it to text, and it's saved as real Obsidian metadata (searchable).
- **Handwriting in your Markdown notes** (v0.38) — `![[Notebook.ink#p=…]]`
  shows a page (or one selection) inside any note, kept up to date as you
  write; tap it to open the notebook there.
- **Notes and notebooks, both ways** (v0.39) — properties that update both
  ways, `[[` and `#` suggestions while typing on the page, *Send to a
  note* (or today's daily note), *Insert a handwritten page here* from any
  note, and a quick switcher for notebook pages.
- **Palm rejection** (stylus-only mode) so your hand resting on the screen
  doesn't draw.
- **Page management** — add, insert, duplicate, reorder, delete.
- **Export / flatten to a single PDF** that merges the original PDF pages,
  your added template pages, and all handwriting — ready to share.
- **Instant ink on BOOX** with the small **InkPages Pen** helper app: the stroke
  appears under the pen with no lag (BOOX's own pen engine), only on the
  page — never on menus, toolbars or other apps. See `android/README.md`.
- **Write on the same PDF in BOOX NeoReader and InkPages**: export your
  handwriting as *editable* PDF ink, and bring ink written in NeoReader
  (or Acrobat, Xodo, Drawboard…) back as editable strokes.
- **E-ink optimized UI**: flat, high-contrast, big tap targets, no animations.

Notebooks are saved as `.ink` files in your vault (plain JSON), so they sync
through Obsidian Sync / your own sync like any other note. A damaged file is
never saved over: InkPages offers to recover its pages or restore a backup
(see *When a notebook file is damaged*).

## How notebooks live in your vault

```
Notes/
  Biology lecture.ink    ← the handwriting (opened by InkPages)
  Biology lecture.md     ← its index note: properties, tags, and a generated
                           list of tagged pages / selections / links
  Other note.md          ← your regular notes can link into the notebook:
                           [[Biology lecture.ink#p=<page id>|p.3]]
InkPages/
  clips/                 ← snapshots of tagged handwriting (shown in index notes)
  templates/             ← your own page templates
```

- **The `.ink` file is the source of truth** for the handwriting. Obsidian
  can't read it, so InkPages keeps an **index note** (`same name.md`, same
  folder) that Obsidian *can* index.
- The index note's **frontmatter** holds the notebook's tags and properties
  (Properties panel, Dataview, search). Below it InkPages maintains one
  **generated block** (between `inkpages:index` comments):
  - **Pages**: every titled or tagged page, e.g.
    `- [[Biology lecture.ink#p=…|p.3 · Photosynthesis]] #exam`
  - **Tagged**: every tagged handwriting selection (with its tags, your
    note and a snapshot image) and every typed text box containing a tag
  - **Links**: everything you linked: handwriting selections, linked words
    in text boxes, link boxes and pages (`→ [[Photosynthesis]]`). Since the
    links are real wikilinks in a real note, the notebook shows up in
    **backlinks and the graph** of every note it points to
  - **Tables**: every table with text in it, as a Markdown table under a
    link to its page
- Everything **outside** the generated block is yours. Write summaries, add
  links, and embed the note anywhere. The block is rewritten (only when
  something changed) a few seconds after you edit, and when the notebook
  closes.
- Because the tags are real tags in a real note, **tag search, the Tags
  pane, the graph, backlinks and Dataview all work**, and each result line
  links straight back to the exact page or selection.
- **Deep links** open the notebook on the right page:
  `#p=<page id>` (stable even if pages are reordered), `#c=<selection id>`
  (also centres and outlines the selection) or `#page=3` (by number). The
  link button in the bottom bar copies a link to the current page.
- Renaming/moving a notebook moves its index note with it. The index note
  is created the first time there's something to index (a tag, property,
  page title or link), or via *Insert → Open index note*.

### When a notebook file is damaged (v0.41)

A notebook is one JSON file. If a save is interrupted (the tablet's battery
runs out, the app is killed mid-write), a sync service writes a conflict
into it, or it is edited by hand, it may no longer read as JSON.

- **It is never saved over.** Earlier versions opened such a file as an
  empty notebook, and the first stroke saved that over it. Now the notebook
  opens to a panel that says what's wrong; InkPages writes nothing to the
  file (also not when you close it, quit, or another feature asks it to).
- **Recover the readable pages.** InkPages reads every page that is still
  whole — a file cut short keeps all pages before the cut, a damaged page
  in the middle is left out and the rest kept — with the notebook's
  settings, tags and properties.
- **Restore a backup.** Before InkPages first saves over a notebook you
  opened, it keeps the file as it was; while you work it also keeps the
  saved notebook at most every 10 minutes. Both go to
  `.obsidian/plugins/inkpages/backups` (one of each per notebook, the 12
  notebooks you edited last). The panel offers the newest backup; it also
  appears if a notebook's file turns up empty.
- Either way, the damaged file is first copied to that backups folder, so
  nothing is lost if you'd rather repair it by hand.
- **Saves that arrive cut short.** After each save InkPages checks the
  file's size on disk. If it's short (some tablets cut big writes off) it
  writes it again; if it's still short you're told, a full copy goes to the
  backups, and it tries again shortly.
- **Quitting Obsidian** waits for open notebooks to finish saving.
- *Settings → Backup copies of notebooks* turns the backups off (a big
  notebook takes as much space again in the backups).

### PDF notebooks: one folder each (v0.36)

A PDF you write on has three files of its own (the PDF, its notebook
and the notebook's index note), plus exports. InkPages keeps them together
in a folder named after the PDF:

```
Romans/
  Romans.pdf                   ← the book (unchanged)
  Romans (notes).ink           ← your handwriting on it
  Romans (notes).md            ← its index note
  Romans (notes) (export).pdf  ← exports, PNGs, text
```

- **Import a PDF from this device** makes the folder and puts the PDF in it.
- **Annotate a PDF already in the vault**: the PDF is first moved into a
  folder of its own next to where it was (with Obsidian's own move, so links
  to it keep working), unless it is already in a folder of that name.
- **Moving or renaming a PDF** anywhere in the vault is fine: notebooks made
  from it, open or closed, follow it to its new place.
- **Older notebooks**: the command *Put this notebook, its PDF and exports in
  one folder* tidies the one that is open. Nothing is ever overwritten; a
  file whose name is taken is left where it is.
- Prefer the files where they are? Turn off **Keep each PDF notebook in its
  own folder** in settings.

---

## Install

InkPages is in Obsidian's community plugins:
**[community.obsidian.md/plugins/inkpages](https://community.obsidian.md/plugins/inkpages)**.
It needs Obsidian 1.4.4 or newer, on a computer, tablet or phone.

**In Obsidian**

1. **Settings → Community plugins**. If they are off, tap **Turn on community
   plugins**.
2. **Browse** → search for **InkPages** → **Install** → **Enable**.

**From your browser:** open the
[InkPages page](https://community.obsidian.md/plugins/inkpages) on the device
that has Obsidian and click **Add to Obsidian**. Obsidian opens at InkPages:
**Install**, then **Enable**.

**Then**

- **Start writing:** tap the pencil icon (*InkPages*) in Obsidian's ribbon,
  or see [Make a notebook or import a PDF](#make-a-notebook-or-import-a-pdf).
- **On a BOOX:** also install the free
  [InkPages Pen app](#on-a-boox-the-inkpages-pen-app) for ink without lag.
- **Updates:** **Settings → Community plugins → Check for updates**.

### On a BOOX: the InkPages Pen app

A small free companion app that draws your ink with no lag. On the tablet:

1. **[Download InkPages Pen 0.6.8 (APK, 21 MB)](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.8.apk)**
   and tap the file to install it. If Android asks, allow installing apps from
   your browser.
2. Let it show on top of other apps. **On a BOOX, do this in the BOOX's own
   Settings**: find **InkPages Pen** among the apps there and turn on displaying
   over other apps. The Android screen that the app's button opens may not let
   you switch it on. (If Android says *restricted setting*: App info → ⋮ →
   **Allow restricted settings**.) Then open **InkPages Pen**: it should say
   *Permission: granted* and *Running: yes*.
3. In Obsidian: **Settings → InkPages → Instant ink on BOOX → Test**.

The same link is in the plugin (v0.55): **Settings → InkPages → Get the InkPages
Pen app for BOOX**, or the command *Get the pen app for BOOX tablets*. How it works:
[Instant ink on BOOX](#instant-ink-on-boox-inkpages-pen-app).

### Install by hand

For a version that isn't in the directory yet, or a device that can't reach
it.

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/corilo/obsidian-inkpages/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/inkpages/` (make the folder if it
   isn't there). On a BOOX, use its file manager, or let your sync bring them.
3. Restart Obsidian, then turn **InkPages** on in **Settings → Community
   plugins**.

Already installed by hand? There is nothing to move: it is the same plugin,
and **Check for updates** brings the next versions. Your notebooks and settings
stay.

## Network use and privacy

InkPages works offline. It goes online only for the features below, only
when you use them, and sends only what each one needs. There are no ads, no
accounts and no analytics or telemetry.

| Feature (and when) | Sends what | To |
| :--- | :--- | :--- |
| Handwriting recognition: Handwriting to text, ✍ Handwrite, searchable handwriting. **Off by default**: asks first. | The points of the pen strokes being read (not a picture) and the language code | Google Input Tools (`inputtools.google.com`), or, if you choose it, MyScript Cloud (`cloud.myscript.com`) with your own MyScript keys |
| **Define** (dictionary), when the online dictionary is used (Settings → Dictionary) | The word looked up | `api.dictionaryapi.dev` (English), `en.wiktionary.org` (other languages, or words it does not know) |
| Offline dictionary download, when you tap Download | Nothing (a file download) | `raw.githubusercontent.com` (this repository) |
| Bible verses, when you insert a passage | The reference (e.g. John 3:16) and your API key for that provider | `bible-api.com` (default, no key), or `api.esv.org`, `api.nlt.to`, `rest.api.bible` / `api.scripture.api.bible`, with your own keys |
| Logos links, only when you tap one | The reference and the translation, in the link's address | `ref.ly`, which opens the Logos app or `app.logos.com` |
| InkPages Pen app (BOOX, optional) | Pen and page positions | Only the app on the same tablet (`127.0.0.1`), never the internet |

What it touches on your device:

- **Your vault's files.** It lists the vault's files to offer them in its
  pickers (link to a note, pick a PDF, find a picture or a dictionary), to
  suggest property values already in use, and to keep links to a PDF right when
  it moves. The list never leaves the device. It reads and writes files only
  in the vault; on Android and iOS, a big export or a shared one is first put
  together in Obsidian's own app storage.
- **The clipboard.** It only writes to it, when you tap a copy button (a link,
  a Bible passage, the recognized text, the device report). It never reads it.

API keys you enter (MyScript, ESV, NLT, API.Bible) are kept in the plugin's
settings file in your vault, so they sync with the vault. The settings
buttons *Open the guide* and the donation links only open web pages in your
browser.

---

## Use

### Make a notebook or import a PDF
- Tap the pencil ribbon icon. It offers:
  - **New blank notebook**
  - **Import a PDF (from this device)…**: pick any PDF from the tablet's
    storage. It is copied into your vault and opened right away, one page per
    PDF page.
  - **Annotate a PDF already in the vault…**
- The same actions are commands ("InkPages: …"), and a vault PDF can also be
  right-clicked → **Annotate with InkPages**.
- If a PDF page can't be drawn, the page shows the reason in large text
  instead of staying blank. Please send that message if it happens.

<p align="center"><img src="docs/img/obsidian-pdf.webp" alt="A PDF with highlights and handwritten margin notes, next to its index note" width="760"></p>

### Screen layout (BOOX Notes style)
- **Left rail**: Pen · Mark (highlighter) · Shapes · Erase · Select (lasso) ·
  **Hand** (v0.55) · Text · **Layers** (the badge shows which layer you're on when a page has
  more than one) · **Ruler** | **Insert** · **Paper** (page template gallery) · **Pages** (thumbnails, outline, tags).
- **Top strip**: your **pen presets**, undo / redo, Split, Export, **Quick**
  (battery saver and other switches at hand, v0.51).
- **Bottom bar**: ‹ page › · add page (pick template) · duplicate · delete ·
  zoom − / + / fit · ★ saved views.
- **Insert** menu: link to a note, image / attachment, take a photo, table,
  text box, Bible verse, tag, property, date stamp.

### Page templates

<p align="center"><img src="docs/img/templates.webp" alt="The page template gallery: lines and grids, planners, study layouts and your own templates" width="620"></p>

- **Paper** (left rail) opens the template gallery with a live preview:
  - *Lines & grids*: ruled wide/medium/narrow, grid small/large, dot grid,
    graph paper (2 mm), isometric, semi‑log, music, blank, plus the custom
    ruling sliders.
  - *Planners*: to‑do checklist, daily (hours 6–21 + priorities + notes),
    weekly (Mon–Sun + notes), monthly calendar.
  - *Study & creative*: Cornell, Cornell + header, handwriting practice,
    storyboard.
  - Apply to **this page**, **all pages**, or **set as default** for new pages.
- **My templates**: *Import image / PDF page…* picks a file from the
  device (for a multi-page PDF you choose the page), or *From vault…* uses a
  file already in the vault. The image is stored in `InkPages/templates/`
  and becomes a reusable template (the page takes the image's shape). Tap
  ✕ twice to remove it from the list. The image file and pages already
  using it are kept.
- The bottom bar's add-page button offers every template, your own
  templates, and *Import my own template…*.

### Pen presets (like BOOX Notes)
- Each button in the top strip is a saved pen: its width in mm is shown
  above the icon and its colour below it.
- Tap a preset to use it. Tap the **active** preset again to open its
  settings: the **pen type** with a live preview, a **line-width slider**
  (with ‹ › fine steps: pens 0.1–3 mm, brush 0.3–8 mm, marker 1–15 mm),
  **pressure sensitivity** (0% = constant width, 100% = strongest response)
  and **colours**: 16 built-in plus **＋** for any colour you like (the last
  8 you picked stay in the palette). Changes apply immediately and are
  remembered.
- **Pen types** (each one looks the same while you write, after you lift
  the pen, and in the exported PDF):
  - **Ballpoint**: smooth line; pressure makes it wider.
  - **Fountain**: a broad nib held at 45°. Up‑right strokes are hairlines,
    down‑right strokes are full width, so writing gets calligraphic
    thick/thin contrast. Pressure adds a little.
  - **Pencil**: graphite grain. Press harder for a darker, slightly wider
    line. (The PDF export uses a matching solid grey tone, since PDFs
    have no grain.)
  - **Brush**: strong pressure response, thinner when you move fast, with a
    tapered start and end.
  - **Felt‑tip**: constant width, ignores pressure.
  - **Marker**: the translucent highlighter.
- Your existing presets stay as they are (they become Ballpoint).
  *Settings → Writing and erasing → Reset presets* gives the new defaults: ballpoint, fountain,
  pencil, brush and marker.
- **＋** adds a new preset (a copy of the current one, opened for editing);
  the trash icon in the pop-up deletes a preset. Up to 10.
- The rail's **Pen** / **Mark** buttons switch to the last pen / marker
  preset you used. *Settings → Writing and erasing → Reset presets* restores the defaults.

### Writing
- **Eraser**: tap **Erase** in the left rail to pick it, and tap it again
  for its options:
  - **Stroke eraser**: removes whole strokes it touches (fast and clean on
    e-ink).
  - **Partial eraser** (v0.37): rubs out only the ink under the eraser, like
    a real eraser. Strokes it crosses are cut where it passes and the rest
    of each stroke stays; drag along the end of a word to trim it. A grey
    ring shows the eraser while you rub. Pick **Eraser size: small / medium
    / large** in the same menu. The pieces keep their colour, pen, layer
    and tags.
  - **Area eraser**: draw a loop around what to erase. Every stroke that is
    at least half inside the loop is removed when you lift the pen.
  - **Box eraser**: drag a rectangle, same rule.
  - **Only erase one colour**: pick a colour used on the page (e.g. *Only
    erase red ink*) and every eraser mode leaves the other colours alone.
    A coloured dot on the Erase button shows the filter is on; *Erase
    every colour* turns it off.
  - **Clear all ink on this page…** (or *all red ink…* with a filter):
    asks first. Text boxes and images stay.
  - **Text boxes** (v0.37.1): the eraser takes a whole text box or link
    chip it touches (area / box eraser: whose middle is inside). With a
    colour filter, only boxes of that colour. Undo brings the box back
    together with the ink of the same swipe.
  - Each eraser swipe, loop, box or clear is **one undo step**.
- **Scribble to erase** (v0.46, off by default): no need to switch to the
  eraser. Turn it on in the Erase menu (tap **Erase** twice → *Scribble to
  erase with the pen*) or in Settings. Then, with the pen or marker,
  scratch out ink **side to side** — across it at least three times, on top
  of the ink — and it's erased when you lift the pen. Handwriting moves on
  along the line and never does that, so it still writes, however fast.
  A zig-zag in empty space stays ink. One undo brings it back; text boxes
  are never touched, and with layers only the current layer is erased.
  *Scribble erases* picks **whole strokes it crosses** (default) or **just
  the ink under the scribble** (cuts strokes like the partial eraser).
  - The Erase button's icon shows the mode, and the pen's side button uses
    the same mode and colour filter.
- **Pen button = eraser**: press and hold the stylus **side button**
  (Wacom EMR pens such as the BOOX Pen) and the pen erases. Let go and
  you're back on the tool you were using (pen, marker, shape or lasso).
  - The Erase button lights up while the side button is held, whether the
    pen is hovering or touching the screen.
  - Pressing or releasing the button mid-stroke switches right there. A
    short line drawn just before you pressed is dropped, because that
    usually means you pressed a moment late.
  - Pens with an **eraser end** work the same way: flip the pen and erase.
  - **On a BOOX** (v0.30.1 with InkPages Pen 0.5.0): Obsidian isn't told
    about the side button there, but the InkPages Pen app's pen reader is.
    With the app running, InkPages asks it about each stroke and erases
    when the button is held: the first moment of the stroke is dropped, and
    a very quick swipe is turned into erasing right after you lift. This
    works where the app's quick line works (the page, with the pen or
    marker selected).
  - Turn this off with *Settings → Writing and erasing → Pen side
    button*. If nothing happens on
    a Boox, check that the InkPages Pen app is running and draws the quick
    line; the system may also be using the side button for something else
    (the stylus settings in the Boox system settings).
- Ink is drawn exactly the same while you write and after you lift the pen,
  so strokes don't change shape when you finish them.
- **Speed tip for Boox**: open *E-Ink Center* (pull-down shade → the
  refresh/"E-Ink" tile, or long-press the Obsidian icon → *Optimize*), pick
  **Obsidian**, and pick the fastest refresh mode your firmware offers:
  **Speed** (on firmware whose modes are Regal / Smooth / Speed), or
  **Fast** / **Ultrafast** / "X mode" on others. Regal looks cleanest but
  is the slowest for writing.
- **What InkPages does for speed** (v0.16):
  - The stroke you're writing is drawn on a separate screen-sized
    **low-latency layer** (`desynchronized` canvas), which the system can put
    on screen without recompositing the whole page.
  - **Saving never happens while you write.** It waits until the pen has
    been idle for about 1.5 s, and also happens when Obsidian goes to the
    background or the notebook closes. Before v0.16, every pen-up
    re-serialized the whole notebook, which took about a second on a large
    notebook and delayed the start of the next stroke.
  - Points are stored rounded (0.1 px) and samples that don't move are
    dropped, so `.ink` files are roughly 2–3× smaller and save faster.
    Older notebooks are converted when you open them.
  - Pen and touch events on the page no longer bubble up to Obsidian's
    own gesture handlers.
  - **Draw ahead of the pen** (optional, off by default). *Settings → Draw
    ahead of the pen* draws a short guessed line 25 or 50 ms past the last
    sample and wipes it as real samples arrive. None of the guess is saved.
    v0.22.4 also extended every stroke by the sample's measured lateness
    even when this was off; that automatic guess overshot on the Boox and
    is off again in v0.22.5. The setting is still there.
  - **The ink overlay no longer covers the whole screen** (v0.22.4). It sits
    on top of the page only, outside the clipped stage (so the browser is
    allowed to present it immediately), at most 1.5× the screen's CSS pixels,
    and lifting the pen clears just the stroke's rectangle. A full-screen
    clear was making the panel refresh the whole page after every stroke.
  - Where the rest of the lag comes from: a slow-motion video of a Boox
    (Dec 2026) showed the ink about 150–200 ms behind the pen tip on fast
    strokes. InkPages' own work per pen sample is well under a millisecond;
    the rest is Android's WebView compositor and the e-ink refresh. That is
    why the refresh mode above matters most. BOOX's own Notes app draws through
    a native pen path that web apps such as Obsidian can't use.
  - **What the Boox stats show** (Dec 2026, Obsidian on a Boox, v0.22.2):
    `wait 33.5/40ms · draw 0.03ms · 39 samples/s (1.0/event) · events raw
    83/move 83 · 38 fps`. The WebView hands over one pen sample per screen
    frame, at about 38–39 frames per second, and each one about 33 ms after the
    pen was there. `pointerrawupdate` arrives no earlier than `pointermove`.
    InkPages' own drawing takes 0.03 ms. So the pen rate and that ~33 ms are
    set by Android/the WebView on the device, not by the plugin. v0.22.4
    tried drawing ahead by that measured wait on every stroke; v0.22.5
    stopped, because the guess overshot. *Draw ahead of the pen* still adds
    25 or 50 ms when you turn it on (the stats line shows it as `lead`).
    (For comparison, the same plugin on a Windows PC with a Huion tablet:
    wait 0.1 ms, 260 samples/s.) v0.22.1 also changed how repeated samples are
    recognised (time *and* position), for WebViews that stamp a whole batch
    with one time; the Boox turned out not to batch at all.
  - *Settings → Show pen latency stats* prints, after each stroke, how long
    pen events waited (`wait avg/max`), the draw time, the pen's sample
    rate (and samples per event, with "same-time" when a batch shares one
    timestamp), how many raw / move events arrived, the screen's frame rate
    while you wrote and its longest gap, and whether the low-latency layer is
    active. *Settings →
    Low-latency ink* turns the layer off, to compare.
  - **Faster page turns** (v0.23): rendered PDF pages are kept for the
    page you're on and the ones next to it, and the next and previous pages
    are rendered ahead while the pen is idle (never while you write), so
    turning a page usually copies a ready image instead of rendering the
    PDF again.
  - **Erasing and moving a selection repaint only the area that changed**
    (v0.19). Before, every eraser frame and every step of a lasso move,
    resize or rotate redrew the whole page: on a page with a few thousand
    strokes that was close to half a second per step. Now the selected
    strokes ride on the live layer while you drag and the page is touched up
    once when you lift the pen; the result is pixel-for-pixel the same as a
    full redraw.
  - **Sharp ink when zoomed** (v0.40, *Settings → Sharp ink when zoomed*,
    on). The page is drawn 1240 px wide (A4) and enlarged when you zoom,
    which made ink, ruling and PDF text a little soft. Now, once the page
    stops moving, the part on screen is drawn again at the screen's own
    resolution: ink, the ruled / grid / dotted template, and on PDF pages
    the PDF itself (only that part, so even small print is crisp). Only
    when zoomed in past fit, never while the pen is down, and within a
    memory budget (lower resolution beyond it). Off: one less redraw, and
    one less e-ink refresh, after each zoom.
  - **Very large notebooks** (v0.40). Measured with the CPU slowed 4× (about
    an e-ink tablet) on a 600-page PDF notebook with 55,000 strokes (45 MB),
    one page holding 10,000 strokes:
    | | before | v0.40 |
    |---|---|---|
    | open the notebook | 1.8 s | 0.9 s |
    | open the 10,000-stroke page | 3.2 s, frozen | shows in 0.45 s, the ink fills in over the next frames without freezing |
    | undo a stroke there | 2.5 s | 0.08 s |
    | turn back to that page | 3.2 s | 0.04 s |
    | write the file (nothing changed) | 1.4 s | 0.12 s |
    | longest freeze during an autosave | 1.4 s | 0.12 s |

    How: a big file (4 MB or more) opens with each page's strokes left as
    text until the page is used, and pages never opened are written back
    from that text, unchanged; if one page's strokes are damaged, that page
    shows empty and the rest opens, and saving writes the damaged text
    back rather than losing it. A heavy page draws in slices sized to the
    screen's frame time (a stroke you start meanwhile waits for the rest,
    so strokes stay in order). The last few heavy pages you left are kept
    as pictures while unchanged (2 on a phone or tablet, 4 on a computer).
    Undo and redo of strokes, erasing and shape clean-up repaint only the
    area that changed. The autosave builds the file text in slices of
    ~12 ms and starts again if you change something meanwhile; saving when
    Obsidian goes to the background or the notebook closes is still done in
    one go.
  - Honest limit: BOOX's own Notes app draws through a Boox system API
    straight to the e-ink controller. Apps inside a WebView, like Obsidian,
    can't use it, so some extra delay remains.

### Navigation & views

<p align="center"><img src="docs/img/pages-panel.webp" alt="The pages panel with thumbnails of six pages on ruled, grid, Cornell, dotted and to-do templates" width="640"></p>
- **Fingers**: one finger pans/scrolls, two fingers pinch to zoom. The pen
  still draws (set *Stylus only* off to also draw with one finger).
- **Changing page keeps your zoom and position** (handy for multi-page
  PDFs): the next page appears at the same zoom, showing the same part of
  the page. The page is fitted to the width only when you open a notebook,
  tap *Fit width*, switch the two-page view, or rotate the screen.
- **★** → *Save current view…* remembers page + zoom + position by name.
- **Two pages side by side** (landscape): when the screen is wider than it is
  tall, the bottom bar's **⋯** menu has *Two pages side by side*. Tap it to see pages
  **1–2, 3–4, …** next to each other, like an open notebook.
  - You can write on either page: touching a page makes it the active one
    (framed in black, and in bold in the page counter, e.g. **1–2** / 5).
    Tag, link, duplicate and delete in the bottom bar's ⋯ menu apply to the active
    page.
  - ‹ › move by two pages. Turn the device back to portrait and you're
    back to one page; turn it to landscape again and the spread returns.
  - Works with PDF pages too.
- **Scroll lock** (bottom bar **⋯** → *Scroll lock*): pages fit the width and
  one-finger scrolling only moves **up and down**. The horizontal position
  stays fixed, even if your finger drifts sideways.
  - When you're zoomed in, you roll down the page without it sliding
    sideways.
  - Scroll well past the bottom and the **next page** follows, at the same
    zoom and position. Scroll well past the top and the previous page shows
    its bottom. Otherwise the page snaps so its edge sits at the screen edge.
  - Pinch-zoom still works. Tap ↕ again to pan freely.
- **Continuous scrolling** (v0.32; bottom bar **⋯** → *Continuous
  scrolling*, or the command *Continuous scrolling on/off*): all the pages
  of a notebook or PDF in one long column. Scroll from the bottom of one
  page straight into the next one: no page turn, no jump.
  - The page in the middle of the screen is the one you're on (page
    counter, chapter counter, ⋯ menu). Write on any page on screen.
  - ‹ › and the pages panel scroll to the top of that page.
  - Only the page you're on and the ones next to it are drawn at a time
    (the tablet's memory), so a long book scrolls as lightly as a short one.
  - Works with zoom and with scroll lock (which then stops at the top of
    the first page and the bottom of the last). Two pages side by side is
    off while it's on. Instant ink (InkPages Pen) works on every page on
    screen.
- On a computer, the mouse wheel / trackpad scrolls (Ctrl + wheel zooms);
  with scroll lock on, only vertically.

**Ruler** (v0.33; rail **Ruler**, or the command *Ruler on/off*)
- A see-through ruler (18 cm, with mm and cm marks) over the page you're on.
- **Draw along it**: a pen or highlighter stroke that starts on the ruler or
  just beside one of its long edges is drawn exactly along that edge, however
  your hand wobbles. Strokes elsewhere are free as usual.
- **Move it** with a finger; **turn it** with two fingers, or by dragging the
  round handle at its right end (finger or pen). It clicks into 15° steps
  (0°, 15°, 30°, 45°…) and shows its angle in the middle.
- It isn't saved with the page: tap **Ruler** again to put it away. With the
  InkPages Pen app, strokes along the ruler are drawn by InkPages itself (the
  app's quick line can't follow the edge).

### Pictures: crop and camera (v0.34)
- **Insert → Take a photo…** opens the tablet's camera (on a computer, a
  file picker). The photo is saved in the vault next to the notebook as
  `Photo 2026-12-09 14.05.jpg`, scaled down to 2000 px on its long side so
  notebooks stay small.
- **Crop**: in **Text** mode tap ✂ on a picture's bar. Drag the frame, or its
  corners and sides, then **Crop**. The picture keeps its size and place on
  the page; only its edges move. The file in your vault isn't changed, so you
  can crop again later, or tap **Whole picture** to undo the crop. Undo works
  too. Cropped pictures show the same way in thumbnails and in the PDF export.

**Tables** (v0.34; **Insert → Table…**)
- Tap a size on the grid (up to 8 × 8). The table goes on the page you're on,
  Text mode turns on and you can type in the first cell straight away.
- Type in a cell; **Tab** goes to the next cell (Shift+Tab back). Tab in the
  last cell adds a row. Long text wraps and the row grows.
- In **Text** mode a bar sits above the table: **✥** move · **+ Row** (below
  the cell you're in) · **+ Col** (to its right) · **− Row** · **− Col** ·
  **H** heading row (bold, shaded) on/off · **✕** delete. Drag a column's
  right border to make it wider or narrower. Everything can be undone.
- In the other tools the table is part of the page: you write over it with
  the pen as on paper. Cells are filled with the paper's colour, so ruled
  lines don't run through the text.
- Tables are in thumbnails and in the PDF export (as text, so it can be
  searched and copied), and the index note lists each table as a
  **Markdown table** under **Tables**, so Obsidian search finds what you
  typed.

### Shapes & selection

<p align="center"><img src="docs/img/lasso.webp" alt="A lasso selection with handles and the selection bar" width="620"></p>

- **Shapes** → line / rectangle / ellipse / arrow, then drag. Endpoints snap
  to the template grid and lines/arrows snap to 45° (toggle in settings).
- **Select** → draw a loop around strokes. Drag inside to move, a corner to
  resize, a **side bar** (the white handles midway along each edge) to
  stretch only that way, the top circle to rotate (it clicks into 15° steps
  when you're close; the angle shows beside it). Delete / Duplicate / Done
  is on the selection bar.
- A **tap** with Select (v0.55) picks what is under it: a text box, a link, a
  picture, a table, or a word of handwriting. **Delete**, **Escape** and the
  **arrow keys** (Shift: bigger steps) work on a selection.
- **Hand** (v0.55) moves the page and the things on it:
  - Drag an empty part of the page, or your handwriting, and the page moves
    (with a pen or a mouse too).
  - Drag a **text box, Bible verse, link, picture or table** and it moves. A
    picture that fills the screen, such as a scanned page, has to be tapped
    first, so you can still scroll over it.
  - **Tap** something to select it: corners size it, the side bars set the width
    of a text, and the bar has Edit, Open, Crop, Delete, Duplicate and so on,
    whichever apply. Tap a selected text or table again to type in it.
  - Tapped **handwriting** is selected a word at a time; then drag it.
  - Tap an empty part of the page to let go.
- **Clean shapes by hand**: with the pen, draw a rough line, box, circle,
  triangle or arrow (shaft, then the head without lifting) and hold the
  pen still for about half a second at the end. The clean shape appears;
  lift to keep it.

### Page setup
- **Paper** (left rail) also sets the **page size** (A4, A5, B5, US Letter,
  US Legal), **orientation** (portrait / landscape) and **paper colour**
  (white, cream, greys, pale yellow/blue/green/pink), with a live preview.
- *Apply to this page*, *All pages*, or *Set as default* (new pages use it).
- Existing writing isn't scaled when a page changes size. Imported PDF pages
  keep the PDF's size; image templates keep the image's shape.
- The exported PDF uses each page's own size and orientation.

**Pages panel** (tap **Pages** in the rail; **Back** or Pages again closes it)
- It slides in over the right half, so the page stays visible on the left;
  ⤢ makes it full width. Five tabs:
  - **Pages**: a thumbnail of every page as it really looks: the PDF page,
    the template, your handwriting and text. Only the thumbnails you scroll
    to are drawn, one at a time, and they're kept until the page changes,
    so a 300-page PDF opens instantly. Tap a thumbnail to go there; the
    page you're on has a thick frame. *Go to page 12 / 263*: tap the number
    and type a page. Each page's **⋮** menu: go to it, give it a title,
    insert a page after it, duplicate, move up / down, delete (asks first).
  - **Outline**: the **PDF's own table of contents** (chapters and
    sub-chapters, indented) with page numbers; tap one to jump. The chapter
    you're in is highlighted. Pages you gave a title are listed below
    (*Your page titles*), so plain notebooks get an outline too.
  - **Tags**: the notebook's tags, and every tag on a page or on tagged
    handwriting with the pages it's on (tap a number to go there).
  - **Bookmarks** (v0.35): your bookmarked pages (with their title if they
    have one). Tap one to go there, **✕** to take the bookmark off.
  - **Search** (v0.35): finds words in page titles, text boxes, tables,
    quoted PDF text and **handwriting that was turned into text** (see
    below). Tap a result to go to its page.

### Bookmarks (v0.35)
- Tap the **bookmark** button at the bottom (next to *Add page*) to
  bookmark the page you're on; tap it again to take the bookmark off. A
  bookmarked page has a black ribbon at its top corner, a mark under the
  page slider, and a bookmark on its thumbnail.
- **⋯ → Bookmarks…** / **Next bookmark**, the Pages panel's **Bookmarks**
  tab, and the commands *Bookmark this page*, *Go to the next / previous
  bookmarked page* (give them hotkeys in Settings → Hotkeys).
- The index note lists them under **Bookmarks**, and the exported PDF gets
  an **outline** (the bookmarks list of a PDF reader, NeoReader included)
  with every bookmarked or titled page.

### Handwriting to text (v0.35)

<p align="center"><img src="docs/img/obsidian-search.webp" alt="Obsidian search finds a handwritten word through the notebook's index note" width="720"></p>
- **Select** (lasso) some handwriting → **Aa Text**. InkPages reads it and
  shows the text to check and correct: **Copy**, **Add as text box** (under
  the handwriting) or **Replace handwriting** (the strokes become a text box
  in the same place; undo brings them back).
  Tick **Also add the text to Notebook.md** (v0.47) and the text also goes
  to the end of the notebook's own note — Biology.md for Biology.ink — with
  a link back to the page (`— from [[Biology.ink#p=…|Biology p.3]]`). It
  lands below the note's generated index, which never touches it, and the
  tick is remembered. So: lasso → **Aa Text** → tick → **Replace
  handwriting** turns the writing into typed text on the page *and* in your
  Markdown.
- **⋯ → Handwriting to text (this page)…** reads the whole page, line by
  line, and keeps the text with the page: Pages → **Search** finds it, and
  the index note shows it under **Handwriting**, so **Obsidian's search finds
  your handwriting across all notebooks**. Correct it in the same dialog.
- Command *Handwriting to text: whole notebook* reads every page whose
  handwriting changed since it was last read. **Read
  handwriting automatically** (the Quick button, or Settings) does that by
  itself a few seconds after you stop writing on a page.
- **Turn it on or off** with *Handwriting to text* on the Quick button at the
  top of a notebook. Off, nothing is read or sent.
- Reading is done online (the same recognizer as ✍ Handwrite for tags): the
  first time, InkPages asks before turning it on. Only pen strokes are sent
  (their points, not a picture); highlighter strokes and ruler / shape lines
  are left out. Set the language in Settings → InkPages → *Recognition
  language*.
- **Pick the recognizer** (v0.48) in Settings → InkPages → *Recognizer*:
  - **Google** (default): free, nothing to set up. Reads one line at a time
    (strokes go to `inputtools.google.com`).
  - **MyScript**: the most accurate handwriting recognizer (the one behind
    Nebo). It reads a whole selection or page at once, so it gets the lines
    and the context right. Strokes go to `cloud.myscript.com`. You need your
    own keys: sign up at [developer.myscript.com](https://developer.myscript.com/),
    create a key for the cloud (web) API, then paste the **application key**
    and **HMAC key** into the settings and tap **Test**. The free developer
    plan has a monthly allowance and MyScript's terms apply. The keys are kept
    in the plugin's settings file in your vault, so they sync with it. The
    HMAC key only signs requests on your device; it is never sent.

### Tags & properties
- **Tag a selection of handwriting**: **Select** (lasso) a few words or a
  drawing → **# Tag** in the selection bar. Tap tags you already use
  (this notebook's and your vault's most-used), type new ones (`idea, exam
  prep` → `#idea #exam-prep`), or **✍ Handwrite** one. Add an optional note.
  The selection gets a dotted outline and a tag chip (screen only). Tap the
  chip to edit tags, copy a link, search the tag, or remove the tags. Moving
  or resizing the strokes keeps them tagged.
- **Tag typed text**: type `#tags` straight into a text box, or use the
  **#** button on the text box's toolbar.
- **Tag a page**: bottom bar **⋯** → *Tag this page* (or *Insert → Tag this page…*).
  Page tags show in the strip under the top bar.
- **Tag the whole notebook / set a property**: *Insert → Tag this notebook…*
  and *Insert → Property…* (e.g. `subject: biology`). They go into the index
  note's frontmatter.
- **Property suggestions** (v0.44): the property dialog works like
  Obsidian's Properties panel. The **name** suggests the property names your
  vault already uses, most used first, with their type (Text, List, Date…);
  type a few letters to narrow them down. The **value** suggests the values
  that property has in your other notes (`draft · 2 notes`), ✓/✗ for a
  checkbox, Today / Tomorrow for a date, and notes after `[[`. For a list
  property, each tap adds one more (comma separated). Tap a suggestion, type,
  or **✍** to handwrite either field. On a tablet the keyboard stays down
  until you tap a field. Tap a property chip → *Edit value…* to change it
  with the same suggestions.
- All of these appear in the notebook's **index note** (see *How notebooks
  live in your vault*), so they're searchable everywhere in Obsidian.

### Links

<p align="center"><img src="docs/img/obsidian-backlinks.webp" alt="The Backlinks pane lists the notebook, because a handwritten selection links to this note" width="720"></p>

<p align="center"><img src="docs/img/obsidian-graph.webp" alt="The graph view with the notebook, its index note, the linked notes and the tags" width="640"></p>
- **Link a selection of handwriting**: **Select** (lasso) → **🔗 Link** in
  the selection bar, then pick a note. The picker searches your vault
  (fuzzy), offers **🔗 Link to “…”** for a note that doesn't exist yet (as
  `[[New note]]` in Obsidian: nothing is made until you open the link, then
  Obsidian creates it in your folder for new notes) or **＋ Create note “…”
  now**, accepts a web
  address, and `p3` (or words from a page title) links to another page of
  this notebook. The selection gets a **🔗 pill**: tap it to open the target.
  A selection can have tags *and* links. Tap its tag chip (or **⋯**) to add
  more links, remove one, or copy a link to the selection.
- **Link typed words**: in a text box, select the words and tap **🔗** in
  its toolbar. They become `[[Note|your words]]` (or `[your words](url)`).
  With nothing selected, the link is added at the end. Every link in a box
  gets a pill above it.
- **Link a page**: bottom bar **⋯** → *Links of this page…* → *Link this page to a
  note…* (or *Insert → Link this page to a note…*). Page links show next to
  the page tags under the top bar. Tap one to open it.
- **Link boxes** (*Insert → Link to a note*) still drop a tappable link
  card on the page.
- A link to a note that doesn't exist yet shows with a **dashed** outline
  (Obsidian fades such links). Tap it and Obsidian makes the note and opens
  it; the link turns solid. Such links are listed in the index note too, so
  they appear in Obsidian's unlinked/unresolved lists and the graph.
- Every link is written into the index note, so the target note's
  **backlinks** list the notebook (with the page), and the **graph** connects
  them.

### Handwriting inside your Markdown notes (v0.38)

<p align="center"><img src="docs/img/obsidian-embed.webp" alt="A Markdown note with properties and a live embedded handwritten page, beside the notebook" width="760"></p>

- **Show a page in any note**: bottom bar **⋯** → *Links of this page…* →
  *Copy embed of this page* (or *Insert → Copy embed of this page*), then
  paste it into a note. It looks like `![[Biology.ink#p=…]]`.
- **Show just one selection**: tap a tagged / linked selection's chip →
  *Copy embed of this selection* (`![[Biology.ink#c=…]]`). The note shows
  only that part of the page.
- Also: `![[Biology.ink]]` shows the notebook with **‹ ›** to flip through
  its pages, `![[Biology.ink#page=3]]` shows page 3, and `|400` sets the
  width (`![[Biology.ink#page=3|400]]`).
- The picture **follows the notebook**: write on the page and the note
  redraws a moment after the notebook saves. PDF pages show the PDF under
  your ink. Tap the picture (or **Open**) to open the notebook on that page.
- Works in Reading view and Live Preview. Only the pages on screen are drawn,
  so a note with many embeds stays quick.

### Notes and notebooks, both ways (v0.39)
- **Properties both ways**: change a notebook's tags or properties in its
  index note (the Properties panel, by hand, or on another device) and the
  open notebook shows them at once. Tap a property chip → **Edit value…**
  to change it from the notebook. Values are saved as the type Obsidian has
  for that property (Settings → Properties): `4` as a number, `a, b` as a
  list, `25/12/2026` or `today` as a date, `yes` as a checkbox. A property
  with no type yet saves numbers and `true` / `false` as themselves.
<p align="center"><img src="docs/img/obsidian-link-suggest.webp" alt="Typing [[Pho in a text box on the page shows Obsidian notes to link" width="640"></p>

- **`[[` and `#` while typing on the page**: in a text box or a table
  cell, type `[[` for your notes (most recent first, then by name as you
  type; a note's aliases too, inserted as `[[Note|alias]]`, and other files
  such as notebooks, PDFs and pictures; type a `/` to match folders),
  `[[Note#` for that note's headings, or `#` for the tags in your vault,
  most used first. Arrow keys and Enter or Tab pick one, or tap it;
  Esc closes. A name that isn't a note yet is offered as a new note.
<p align="center"><img src="docs/img/send-to-note.webp" alt="The Send to a note dialog" width="560"></p>
<p align="center"><img src="docs/img/obsidian-daily-note.webp" alt="Today's daily note with the sent handwriting and a link back to the notebook" width="700"></p>

- **Send handwriting to a note**: lasso → **⋯** → **Send to a note…**.
  Choose what the note gets (**Picture and text**, **Picture**, or
  **Text**) and where (**Today's daily note**, made from your Daily notes
  settings if it isn't there yet, or **Choose a note…**, where a new name
  makes a new note). It is added at the end of the note with
  `— from [[Notebook.ink#c=…|Notebook p.3]]` under it. The picture is a
  live embed, so it changes when you change the handwriting. The selection
  gets a 🔗 to that note, so the notebook shows in the note's backlinks.
  Text uses online recognition, as *Handwriting to text* does; with
  **Picture and text** and no connection, the picture is still sent and a
  notice says the text could not be read. The note list here shows only
  notes, not the notebook's own pages.
- **A handwritten page from a note**: in a Markdown note, run **Insert a
  handwritten page here** (command palette, or the editor's right-click
  menu). InkPages adds a page to the note's own notebook (`Meeting
  (handwriting).ink` next to `Meeting.md`, made the first time), puts the
  page's embed at the cursor, and opens the page beside the note (or in
  the pane that already shows that notebook). Write,
  and the note shows it. Prefer one notebook for all of them? Set
  *Notebook for pages made in notes* in settings.
- **Live pictures in index notes** (setting, off by default): tagged and
  linked selections in a notebook's index note are shown straight from the
  notebook, always up to date, with no PNG files in `InkPages/clips`. Off:
  a PNG snapshot each, which also shows on devices without InkPages.
<p align="center"><img src="docs/img/obsidian-page-switcher.webp" alt="The Go to a notebook page switcher" width="640"></p>

- **Go to a notebook page…** (command): a quick switcher over every
  notebook and every titled, tagged or bookmarked page in your vault.
  Type a few letters of the notebook or the page title and press Enter.
- Recognition is **off by default**. Flip the *Online handwriting recognition*
  switch inside the box (or in settings) to use it (it also powers
  **Handwriting to text**). Note that it sends the ink you write in the box to
  the recognizer chosen in settings (Google Input Tools, or MyScript with
  your own keys). You can always just type instead.

### Text boxes
- **Text** (left rail) → tap an empty spot to create a box and type.
- With the Text tool (v0.55): **tap** a text to type in it, right where you
  tapped; **drag** it to move it (the one you're typing in moves by its edge);
  tap beside it to stop typing, and tap again for a new box. A finger drag on
  the page scrolls it, two fingers zoom.
- The box you're typing in has a toolbar: **✥** drag to move,
  **A− / A+** font size, **B** bold, **I** italic, **Aa** style, **✕**
  delete, and the corner dot resizes width. It keeps its size at any zoom and
  stays on screen.
- To move, size or copy texts without typing in them, use the
  [Hand](#shapes--selection).
- **Deleting a text box** (v0.37.1): tap **✕** on its toolbar (fixed: it
  used to do nothing), or **Aa → Delete text box**, or rub it with the
  **eraser**. An empty box is tidied away when you make the next box, pick
  another tool or turn the page (v0.37.2: no longer the moment it loses
  focus, which on BOOX made a new box vanish as the keyboard opened). Undo
  brings a deleted box back.
- **Aa** (v0.35): align left / centre / right, line spacing (tight, normal,
  1½, double), a see-through **highlight** behind the box (yellow, green,
  blue, pink, grey) and serif / sans-serif font. Styles apply to the whole
  box, can be undone, and look the same in thumbnails and the PDF export.
  (The PDF's built-in fonts have Latin letters only: other characters, such
  as Greek or emoji, come out as "?" in the PDF instead of stopping the
  export.)
- Boxes use the current colour; S/M/L set the text size when the Text tool is
  active. They render in the overview thumbnails and in the exported PDF.

### Bible verses
- Type a reference like `John 3:16` in **any markdown note**: a suggestion
  appears to **insert the passage** in a translation you can use (the
  default first). Plain book names (*Mark*, *job*, *Acts*, *James*) never
  open suggestions, so Enter after an ordinary word is just Enter. Nothing
  is recognized inside code, `[[links]]`, web addresses or the frontmatter.
- The same suggestions appear **on the page of a notebook** (v0.55), in text
  boxes and table cells. A box with nothing but the reference becomes the verse
  itself, with its link above it; inside other text the passage takes the place
  of the reference.
- Command **"InkPages: Insert Bible passage…"** opens a dialog (it starts
  from the selected text). It shows at once how it reads your reference
  (`→ Isaiah 53:5`) or what's wrong (`John has 21 chapters`), offers the
  books when the name could be several (`Jo 3:16` → tap John), has **✍** to
  handwrite the reference, and previews the passage as it will be inserted.
  Enter previews; Enter again inserts.
- In a notebook, that command and **Insert → Bible verse…** put the passage on
  the **page you are looking at** (v0.55), in an empty place in sight, with
  superscript verse numbers. It is held by the Hand: drag it where you want it,
  then tap beside it, or just write on. The verse and its reference move, copy
  and delete as one. A long passage is set smaller to fit; one that is longer
  than a page isn't added: use a [verse study](#bible-verse-study-v052), which
  spreads it over several pages.
- References: ranges (`Rom 8:28-30`), across chapters (`John 3:16-4:2`),
  whole chapters (`Ps 23`, `John 3-4`), lists (`John 3:16, 18; 4:1`),
  one-chapter books (`Jude 3`), `8.28` and `3 v16`, abbreviations with or
  without dots (`Matt. 5:3`, `1Jn 1:9`), `I`/`II`, `1st`/`First`, *Song of
  Songs*, *Revelations*.
- **Insert style**: blockquote, Obsidian **quote callout** (`> [!quote]`),
  or inline. Verse numbers when there's more than one verse (setting),
  poetry a line each. A quote placed after other words goes on lines of
  its own, with a blank line after it. While a passage loads, a ⏳ marker
  holds its place, so you can keep typing; if the lookup fails, your
  reference is put back.
- **Links to Logos** (v0.49): the reference of an inserted passage is a link
  that opens it in **Logos Bible Software**: the app if it's installed,
  `app.logos.com` if not. It opens the same translation when Logos has it
  under a name InkPages knows (ESV, NIV, NLT, KJV, NKJV, NASB95, CSB,
  NRSVue, LEB), otherwise the ESV. In a list (`John 3:16, 18`) each part is
  its own link. In a notebook the reference is a 🔗 box above the text;
  outside Text mode, a tap opens it.
  - Just the link, without the passage: **Link John 3:16** in the
    suggestions, or **Link only** in the dialog. For a reference already in
    a note, select it and run *Insert Bible passage…*.
  - Turn it off with *Link references to Logos* in settings. Passages
    inserted before v0.49 stay as they are.
  - If a tap opens the browser instead of the app on Android, allow the
    Logos app to open `ref.ly` links: Android Settings → Apps → Logos →
    *Open by default*.
- Optional **trigger prefix** in settings (e.g. `+`): then only `+John 3:16`
  is recognized, and `+Mar` also completes book names.

  **Copyright — read this:** ESV, NIV and NLT are copyrighted; their text is
  **not** bundled. Instead it's fetched at run time from official/licensed APIs
  with **your own key**, entered in settings:
  - **ESV**: free key from `api.esv.org` (Crossway's limits: 500 verses per
    query or half a book).
  - **NLT**: `api.nlt.to` (the demo key `TEST` works for up to 50 verses).
    **Tyndale closes that API on 1 January 2027** and moves the NLT to
    API.Bible; from then on InkPages fetches the NLT through API.Bible with
    your API.Bible key (also if api.nlt.to stops answering earlier).
  - **NIV / others**: no free public API. If API.Bible (`api.bible`) gives
    your key access to the NIV or another Bible, enter the key and the
    Bible's **ID or just its abbreviation** (`NIV`); you are responsible
    for your own licensing.
  - **Public domain** (WEB by default) works with **no key** via
    `bible-api.com`. Set another code for KJV, ASV, BSB, BBE, OEB… or other
    languages.

  The full notices are added when *Include the copyright line* is on (for
  ESV with the link to esv.org its terms ask for). **(ESV)** and **(NLT)**
  always follow the quotation, even with every label turned off: Crossway
  and Tyndale require their initials with each quotation.

**Export** (top strip) opens a menu:
- **Export PDF** writes `<name> (export).pdf` next to the notebook, merging
  the source PDF pages + template pages + all your handwriting into one flat
  PDF.
- **Export PDF with editable ink** writes `<name> (ink).pdf`. It looks the
  same, but every stroke is a standard PDF *ink annotation*, so NeoReader,
  Acrobat, Xodo… can show, move and erase it. Typed text, pictures and
  templates are still drawn into the page.
- **Export this page as PDF** / **Export pages as PDF…** (v0.36): one page,
  or the pages you type (`3`, `2-5`, `1, 4-6, 9-`), as
  `<name> (export p. 2-5).pdf`.
- **Export this page as PNG** / **Export pages as PNG (one per page)…**: a
  picture of a page at its own resolution (1240 px wide for A4), drawn from
  the PDF export so it looks the same. Several pages go into a folder,
  `<name> (png)/`. **⋯ → Save as PNG** on a lasso selection saves just that
  part of the page, with what is under it.
- **Export text (Markdown)**: the notebook's words in a note, page by page:
  page titles and tags, typed text boxes in reading order, tables as
  Markdown tables and handwriting turned into text (*Handwriting to text*).
  Also a command.
- **Share notebook as PDF…** / **Share this page as PNG…**: exports, then
  opens the system share sheet (email, messages, cloud drives…). On a
  computer: **…and show it in its folder**. If the device offers Obsidian no
  share sheet, the file is still saved and the message says where.
- **Page sizes** (v0.36): a page added to a PDF notebook is the shape of the
  book's pages, and every page comes out of the export the size of the
  book's pages. Pages added before v0.36 (A4) are fitted onto a sheet the
  size of the nearest book page.

**Split view** (v0.36, the columns button in the top strip, or the command):
a reference beside the page you write on, at the right when the notebook is
wider than tall, below the page otherwise. Drag the divider to resize it.
- **This notebook's PDF**, following your page: on a notes page you added,
  it shows the book page nearest to it. **‹ ›** browse the book on their own
  (the link button follows your page again); tap the page label to go to
  that page in the notebook.
- **Another page of this notebook** (the page before, at first): copy from
  one page while writing on another.
- **A PDF in the vault** or **a note in the vault** (rendered as Markdown).
- **− +** zoom it; the pen never writes on it (on BOOX the quick line
  stays on the page). What was beside a notebook is there again when you
  reopen it.
- Saving PDFs on BOOX / Android (v0.35.5; exports and **Import a PDF from
  this device**, any size): on BOOX, whatever is added to a file in the
  vault after its first write never arrives. That covers Obsidian's own
  write past the first 1 MB, its "add to the file" call and Android's. So
  InkPages makes the file with Obsidian's one write and reads it back from
  the disk. If it isn't whole, it is written again in the same place:
  - a PDF up to 12 MB in a single call through Android's own file plugin;
  - a bigger one (a whole book) is put together in Obsidian's own app
    storage, outside the vault, in 2 MB pieces, then Android copies it into
    the vault in one go. Handing Android a whole book at once (v0.35.4) ran
    Obsidian out of memory and closed it.

  A big PDF is checked by reading pieces of it back from the disk, not a
  second whole copy. The way that worked is used first next time. If it
  still fails, the message says how far each way got. The command **Test
  saving PDFs on this device** saves a 3 MB file each possible way into
  `InkPages save test/` and lists what arrived; send that list to the
  developer.
- v0.31.2: exporting a book (a PDF with embedded fonts) made a file many
  times the size of the book (one copy of the fonts for every page), which
  a tablet could fail to save, leaving a PDF nothing could open. The export
  is now about the size of the book plus your ink, and if the file isn't
  saved completely InkPages says so instead of leaving a broken PDF.
- **Import ink written on this PDF** / **Import ink from another PDF…** turn
  the PDF's annotations into editable InkPages ink: ink → pen strokes,
  highlights → highlighter, underline / strike-out / rectangles / ellipses /
  polygons → lines, typed (FreeText) notes → text boxes. They land on a new
  layer **“From PDF”** on the matching page (PDF page 3 → the notebook page made
  from PDF page 3), and one Undo takes the whole import back. Sticky notes,
  links, stamps and straight-line annotations stay in the PDF.

#### Writing on the same PDF in NeoReader (BOOX) and InkPages

NeoReader keeps your scribbles in its own database until you **export** the
book from NeoReader as a PDF; the export holds them as standard annotations
(vector since BOOX firmware 3.2). So the round trip is:

1. In InkPages (PC or Boox): **Export → Export PDF with editable ink**.
2. Open that `(ink).pdf` in NeoReader on the Boox and write on it.
3. In NeoReader, export the PDF with annotations and put it in your vault
   (or let NeoReader save into the vault's file if your setup syncs it).
4. In the notebook: **Export → Import ink from another PDF…** and pick it
   (or **Import ink written on this PDF** if it's the notebook's own PDF).

What comes back:
- ink that InkPages exported and nobody touched is recognised and skipped;
- an InkPages stroke you **moved** in NeoReader comes back moved, keeping its
  pen type and layer;
- new ink is added; importing the same PDF twice adds nothing the second time.
- Not carried over: strokes you **erased** in NeoReader stay in InkPages
  (erase them there too), and NeoReader's own pen textures become plain lines
  of the same colour and width.
- Once a notebook's own PDF has been imported, its page background no longer
  draws those annotations (they're your strokes now). If that PDF changes
  later (more ink from NeoReader), opening the notebook offers **Import now**.

Untested on hardware yet: whether NeoReader lets you *edit* ink annotations
another app wrote, or only shows them. Writing new ink next to them works
either way.

### Bible verse study (v0.52)
- **Start one**: the ribbon's InkPages menu → **New Bible verse study…**, or
  the command of that name. In a Markdown note, select a reference
  (`John 3:16-18`) and right-click → **Study John 3:16-18…**.
- **Pick the passage**: tap the book, the chapter, then a verse; tap a second
  verse to take all the verses between them, or **Whole chapter**. Or type or
  handwrite the reference.
- **Choose the study page**; the dialog remembers your choice:

  | Study page | What is on it |
  |---|---|
  | EMAW (*Every Man a Warrior*) | Major themes, best verse and thoughts, two lines of prayer, with questions to ask |
  | SOAP | Scripture, Observation, Application, Prayer |
  | HEAR | Highlight, Explain, Apply, Respond |
  | Inductive | Observe, Interpret, Apply |
  | Swedish method | What stands out, what is unclear, what to change, who to tell |
  | Verse mapping | The verse, other translations, key words, context, cross references, main idea |
  | Cornell notes | Cues, notes, summary |
  | Lined page | Just lines |
- **Create study** makes a notebook, *John 3.16-18 study*, with the study page of
  the kind you chose, the date and the passage filled in:
  - **a short passage** (less than a third of the page) is printed at the top of
    the study page itself, with the sheet starting under it;
  - **a longer one** comes first, on its own page or pages, with room between the
    lines to underline and ruled lines under it.
- **Page only** leaves out the text: offline, or when you read in a paper
  Bible. With no reference you get an empty study page.
- **More pages**: the add-page button (bottom bar) → **Another study page**. It
  is of the same kind, with the date and the passage filled in; for another kind,
  pick it under *Bible study* in that menu. **Study another passage…** there,
  or **Insert → Bible verse study…**, adds the next study to the same notebook,
  so one notebook can be your journal.
- The sheets are also page templates, under *Paper* → *Bible study* and for new
  notebooks in the settings.
- Settings → InkPages → *Bible verses* → **Folder for verse studies**: where new
  ones go (empty: next to the open note).
- The EMAW sheet follows the Quiet Time method of
  [Every Man a Warrior](https://everymanawarrior.com) by Lonnie Berger. InkPages
  is not affiliated with it; its own journal is on that site.

### Device check (v0.42)

*Command palette → InkPages: Device check* (or *Settings → Device check →
Open*) opens a writing pad that measures what your device gives InkPages
and writes a report you can paste into an issue
([New issue → Device report](https://github.com/corilo/obsidian-inkpages/issues/new?template=device-report.md)).

1. Pick the screen's refresh mode (BOOX: HD/Regal, Balanced, Fast, Ultrafast,
   X…). The WebView can't see it, so the report takes your word for it.
2. Write for about 10 seconds: words, then fast scribbles, your hand resting
   on the screen as usual.
3. Hold the pen's side button and draw a line; touch the pad with the eraser
   end if your pen has one.
4. *Add this run*. Change the refresh mode (or turn the InkPages Pen app on
   or off) and repeat; each run is a column of the report.

The report: the device model (from Android's browser string), screen size
and pixel ratio, Obsidian and InkPages versions, the speed settings, the
InkPages Pen app's status, and per run — pen samples per second, samples
per event, how late events arrive (avg / 95th percentile / max), pen-down to
the first ink drawn, frames per second and the longest frame gap, raw
updates, predicted events, pressure range and levels, tilt, hover, the pen
`buttons` / `button` values (what the side button and eraser end send),
context-menu events and keys (some pens' buttons arrive as those), and
finger/palm touches that started while the pen was down, with their size.

What software can't measure is the e-ink panel's own refresh. For the lag
you actually see, film a fast line in slow motion, count how far the ink
trails the pen in ms, and type it into *Ink behind the pen*.

#### Measured so far

| Device | Refresh mode | Samples/s | Events late (avg/max) | Frames/s | Notes |
|---|---|---|---|---|---|
| BOOX tablet, Android WebView (v0.22.2) | not recorded | 39 | 33.5 / 40 ms | 38 | one sample per event, no batching; ink ~150–200 ms behind the pen on video; the InkPages Pen app draws natively instead |
| Huion pen display, Windows (v0.22.2) | — | 260 | 0.1 ms | — | |

More rows come from your device reports.

### On the e-ink tablet (v0.28)
- Black-and-white chrome: selection, text boxes, link chips and bars are
  black instead of blue (blue is a washed-out grey on e-ink), no drop
  shadows, and a pressed button flashes black instead of leaving a grey
  hover highlight behind.
- Bigger targets: buttons are at least 48×48 px, selection handles about
  twice as big. The pen settings open as a pop-up under the pen you tap
  (v0.36; before, a **bottom sheet** on the tablet, still available:
  setting **Pen settings open as → Panel at the bottom**).
- **Bottom bar**: ‹ **page scrubber** › (drag to any page — only the number
  changes while you drag, the page turns when you let go), add page, zoom,
  fit, and **⋯** with duplicate / delete / tag / links / scroll lock / two
  pages / saved views / paste.
- **Swipe to turn pages**: a quick sideways finger swipe turns the page
  while it fits the width; zoomed in, a swipe pans (Settings: *Swipe to
  turn pages*).
- **Scroll past a page to turn it** (v0.30): scrolling down (finger or
  mouse wheel) well past the bottom of a page opens the next page at its
  top; scrolling up past the top opens the previous page at its bottom
  (Settings: *Scroll past a page to turn it*; always on with scroll lock).
- **Back where you left off** (v0.30): every notebook — PDF notes included —
  reopens on the page you were last on (a link to a page still opens that
  page). Remembered in the plugin's data, so turning pages doesn't change
  or sync the notebook file.
- **Tool rail on the right** for left-handed writing (Settings: *Tool rail
  side*).

**A PDF won't open?** InkPages repairs slightly damaged PDFs (a broken
cross-reference table, a file cut off by an interrupted copy) in memory —
the file in your vault is not changed — and reads a file again if it looks
like it was still syncing. If it says *this file is not a PDF (it looks like
a web page)*, the vault holds a cloud placeholder or an error page instead of
the PDF: download it again.

**Just want your BOOX Notes notebooks in Obsidian?** That already exists —
the community plugins **BOOX Notes Sync** (notebooks as PDFs, from the tablet
or BOOX cloud) and **Boox Sync** (your exported PDF/PNG notes). InkPages can
open those PDFs and you can write on them. BOOX `.note` files themselves are
an undocumented format that changes between firmware versions, so InkPages
doesn't read them.

### Instant ink on BOOX (InkPages Pen app)

Obsidian on Android runs in a WebView, so the pen reaches InkPages late and
BOOX's fast handwriting mode only exists for a few approved apps (OneNote,
Evernote, WPS). The **InkPages Pen** app (source in `android/`; download
[InkPages-Pen-0.6.8.apk](https://raw.githubusercontent.com/corilo/obsidian-inkpages/main/android/InkPages-Pen-0.6.8.apk)
from this repository)
draws the stroke straight onto the e-ink screen with BOOX's pen engine while
you write, and InkPages' own finished stroke replaces it when you lift the pen.
InkPages tells the app where the pages are and which pen you hold, so:

- it only draws on the visible page(s), with your pen's width (at the current
  zoom) and colour; the highlighter shows as a grey marker;
- it never draws on toolbars, the side bar, menus, dialogs, link chips, the
  pages panel, or in other apps, and it is off for the eraser, lasso, text and
  shape tools, while typing, and on a locked layer;
- it learns where Obsidian sits on the screen, and how big Obsidian's pixels
  are, from your first pen touches (app 0.3.0: before, it trusted Obsidian's
  pixel ratio, which on some BOOX setups is wrong, so the quick line only
  worked on part of the page). Write a couple of strokes far apart (left and
  right side of the page) and it covers the whole page; the app's screen shows
  the learned scale. **Re-learn screen position and scale** starts over.
- app 0.4.0: BOOX's pen engine keeps the screen area it was started with,
  so after turning the tablet the quick line worked on only part of the
  page. The app now restarts it whenever the screen turns or changes size,
  and if InkPages reports two strokes on the page that the app didn't see,
  it restarts it again (and, if that doesn't help, re-learns the screen
  position). The app's screen shows the **Pen area** it is using.
- app 0.6.0 (with InkPages 0.31.1): strokes no longer vanish for a second or
  two while you write. BOOX hands the screen back to Obsidian shortly after
  each stroke, but Obsidian's own ink takes a moment longer to reach the
  e-ink panel. The app now keeps a copy of every finished stroke on its
  (otherwise see-through) layer until you have rested the pen for about 2 s
  and InkPages says its ink is drawn (4 s at most); the copy also goes as
  soon as the page scrolls, zooms or turns, or you erase.
- app 0.6.1 (with InkPages 0.31.4): the quick line no longer goes off in
  the middle of a stroke when you write for a while without pausing.
  InkPages kept quiet while the pen was down, and after 2.5 s of silence
  the app thought Obsidian had gone. Now InkPages says "still here" once a
  second while you write (without moving the area), the app never switches
  off while the pen is down, and its copy of your strokes is only redrawn
  between strokes.
- app 0.6.5 (with InkPages 0.36): the pen side button can switch to the
  eraser and back (setting **Pen side button → Switch to the eraser**).
  With InkPages' eraser on, the app keeps BOOX's pen reader listening on the
  pages without drawing anything, so it can still tell InkPages that the
  button was pressed and switch back to the pen. With an older app, the
  button switches to the eraser but not back.
- app 0.6.6 (with InkPages 0.37.4): **the pen side button erases on BOOX**.
  Three things were in the way: (1) the app told BOOX's pen reader once, at
  start, to treat the side button as an eraser, but every time the quick
  line switches on or off BOOX forgets that (reported by the Notable app's
  developers on a Note Air 4C), so it is now said again after every switch;
  (2) some BOOX firmware reports a button stroke as an ordinary stroke with
  a flag set, which the app ignored (it now counts, once ordinary strokes
  have shown the flag off); (3) BOOX can keep a button stroke to itself, so
  Obsidian never sees the pen: the app now sends each button stroke's path
  to InkPages, which erases along it (within about a second; never twice).
  The app's screen shows a **Pen button** line (what BOOX reported, and
  how), and Settings → InkPages Pen → *Test* includes it.
- app 0.6.8 (with InkPages 0.55.1): **pens that write through the touch
  screen**, such as InkSense Plus on the Palma 3. Those tablets have no pen
  layer, and BOOX's pen reader, which the app listens to, only knows pen
  layers (`Wacom`, `hanvon`, `onyx_emp`): it never heard the pen, so there was
  no instant ink. There InkPages now sends the app each stroke while you write
  it, and the app draws it straight on the e-ink screen. InkPages keeps drawing
  its own live line as well. Not yet confirmed on a real Palma 3: if no quick
  line shows, send what the app says after **Pen:**. Nothing changes on tablets
  with a pen layer (Wacom EMR pens).
- app 0.6.7: **the quick line no longer borrows another app's pen**. BOOX has
  one pen engine for the whole device; writing in NeoReader (or another
  native app) leaves its pen — say a green marker — in that shared state, and
  turning BOOX's raw drawing on resets the firmware's pen/style (and, on some
  firmware, the draw area) to it. The app only re-sent InkPages' pen on a
  page/pen change, so after such a reset the quick line kept drawing with the
  other app's pen, outside the page, until something changed (a reboot cleared
  it). The app now re-applies its own colour, style, width and page area after
  every time it re-enables drawing (the area only between strokes, never
  mid-stroke). InkPages' finished strokes were never affected.
- app 0.6.4 / InkPages 0.35.6: the quick line no longer stays off on part
  of the page (for example the right half) while the finished stroke still
  appears. InkPages keeps the quick line off things drawn over the page
  (the ruler, panels, notices, toolbars). BOOX's pen library ignores an
  empty list of such areas and keeps the previous ones, so once the last of
  them had gone its area stayed blocked. Now the list is never empty: when
  nothing is over the page, a tiny box in the window's corner replaces the
  old areas. InkPages 0.35.6 alone fixes it with app 0.6.2 or 0.6.3 too,
  and app 0.6.4 does it for older InkPages versions.
- app 0.6.3 (with InkPages 0.35.5): a stroke started about 2 s after the
  previous one no longer vanishes until the pen lifts (the page flashed and
  the previous line disappeared for a moment). At that moment the app took
  its copy of the quick line away, and repainting it while BOOX drew the new
  stroke wiped that stroke. Now InkPages tells the app when its ink changes
  (undo, redo, erase…), and the app removes its copy then, or at BOOX's own
  refresh after a stroke. InkPages also sends pen-down times on the wall
  clock: its old clock stops while Android sleeps, so on a tablet left on
  for days the app stopped recognising InkPages' strokes.
- app 0.6.2 (with InkPages 0.35.1): fixes the quick line showing on only
  part of the page (for example the left half) and the rest of the stroke
  appearing only after lifting the pen. The app now checks what it learned
  about the screen (a scale far from the screen's own, or a position that
  puts Obsidian off the screen, is thrown away and learned again) and tells
  InkPages where the quick line really works. Outside that area, and for
  any stroke whose start the app says it didn't see, InkPages draws its
  own live ink while you write, so the line always follows the pen.
- **Quick line missing on part of the page?** In the notebook, bottom bar
  **⋯ → Show where instant ink works** (or the command *InkPages Pen: show
  where instant ink works*) outlines, for a few seconds, the area InkPages
  hands to the app (dashed) and the parts kept clear (grey), with the app's
  status. With app 0.6.2 or later a solid outline shows where the app
  really draws; if it is smaller than the dashed box, open the app and tap
  **Re-learn screen position and scale**, then write a few strokes far
  apart on the page. The app's screen (“Pen area”, “Screen position”) says
  what it is using.

Settings → InkPages → *Instant ink on BOOX*:
- **Instant ink** (On by default; **Test** checks the connection).
- **Quick line: brush** — *Match my pen* (default), Pencil (even width),
  Fountain pen (pressure), Brush, Charcoal, Marker. Only the quick line; the
  finished stroke always uses your InkPages pen.
- **Quick line: width** — 50–200 % of your pen's width at the current zoom.
- **Quick line: darkness** — your pen's colour, black, dark grey or grey
  (light colours can be hard to see on e-ink while writing).
- **Quick line: stays after lifting the pen** — 150–3000 ms (default 600)
  before the screen refreshes to InkPages' finished stroke. Shorter feels
  snappier; under ~300 ms can flash an empty spot first.
- **Switch off after leaving Obsidian** — 1.5–10 s (default 2.5).
- **Also draw InkPages' own live stroke** (Off: InkPages skips drawing the
  stroke a second time).

Changes apply within a quarter of a second, no restart needed; the app's
screen shows what it is using.

### Changes in v0.55.1 (Apple Pencil, instant ink with touch-screen pens)

- **iPad: no more wait between two strokes.** After each stroke iPadOS held the
  Apple Pencil back for a moment (its Scribble feature, and the wait for a
  double tap), so quick strokes came late or were lost. The page now tells
  iPadOS that it handles the Pencil itself. Not yet confirmed on a real iPad; if
  it still happens, turn off **Settings → Apple Pencil → Scribble** on the iPad.
- **BOOX tablets whose pen writes through the touch screen** (InkSense Plus on
  the Palma 3): the InkPages Pen app couldn't hear these pens, so there was no
  instant ink. InkPages now sends it the strokes to draw. Needs
  [InkPages Pen 0.6.8](#on-a-boox-the-inkpages-pen-app); not yet confirmed on a
  real Palma 3. Nothing changes on other tablets.
- The app's own screen now says to allow displaying over other apps in the
  BOOX's own Settings, and shows which pen it found (**Pen:**).

### Changes in v0.55.0 (Hand tool, Bible verses on the page)

- **Hand**, a new tool in the left rail: drag the page to move it; drag a text
  box, Bible verse, link, picture or table to move that; tap to select, tap a
  selected text again to edit it. A tap on handwriting selects the word. See
  [Shapes & selection](#shapes--selection).
- **Bible verses go where you are looking.** With continuous scrolling, or two
  pages side by side, an inserted verse could land far below its page, out of
  sight. It now goes on the page in view, in an empty place, inside the margins,
  and so do links, pictures, tables and date stamps. The verse and its reference
  are one thing to move. The command *Insert Bible passage…* puts it on the page
  too (it used to copy it to the clipboard).
- **Bible references while typing on the page**: `John 3:16` in a text box or a
  table cell offers the passage, as in your notes.
- **The Text tool is calmer.** Tap a text to type where you tapped, drag it to
  move it, tap beside it to finish (no new box each time). A finger scrolls the
  page. The toolbar keeps its size at any zoom and stays on screen. Moving and
  resizing a text or a picture can now be undone.
- The selection bar takes two rows on a phone, so all of it can be reached.
- **The InkPages Pen app for BOOX is easier to find**: a **Download** button in
  Settings → InkPages, a command (*Get the pen app for BOOX tablets*), and its
  own place under [Install](#on-a-boox-the-inkpages-pen-app). The steps now say
  to allow it to show on top in the BOOX's own Settings.

### Changes in v0.54.0 (verse on the study page)

- **The verse on the study page.** In a new Bible verse study, a passage that
  takes less than a third of the page is printed at the top of the study page,
  instead of on a page of its own. This goes for every kind: EMAW, SOAP, HEAR,
  Inductive, Swedish, Verse mapping, Cornell and lined. A longer passage still
  comes first on its own page.
- **EMAW**: the prayer is now two lines at the foot of the page, which leaves more
  room for the best verse and your thoughts.
- Pages you already have keep their layout, so nothing moves under your
  handwriting. Update InkPages on all your devices: an older version draws the
  new pages with the old lines.

### Changes in v0.53.1 (Obsidian's status bar)

- On a computer, Obsidian's status bar (words, sync…) no longer covers the
  buttons at the bottom right of the notebook: the InkPages bar, the Pages panel
  and the pen settings stay above it.
- The rows that scroll sideways on a phone hide their scroll bar in a way every
  supported Obsidian version understands.

### Changes in v0.53.0 (phones)

InkPages now fits a phone screen, with every button within reach.

- **Clear of Obsidian's buttons.** On a phone, Obsidian's tab, search and **+**
  buttons float over the bottom of the screen and covered part of the InkPages
  bar. The bar, the Pages panel, the pen settings and the Quick settings now
  stay above them. If the room is wrong on your phone, choose it yourself:
  Settings → InkPages → Screen and page turning → **Room for Obsidian's buttons
  (phone)**.
- **One row at the top.** The pens scroll sideways; undo, redo and Quick
  settings are always there.
- **One row at the bottom.** Tap the page number to show the page slider.
  Split view, Export and zoom are in the **⋯** menu.
- **All the tools.** The tool rail makes its buttons smaller when they don't
  all fit. What still doesn't fit is under **More** at the end of the rail.
- **More room for the page.** Tags and properties take one low row that scrolls
  sideways, and are hidden while the phone is on its side or its keyboard is
  open.
- A narrow pane on a computer or tablet gets the same one-row bars. On a wide
  screen only the tool rail changes, and only when the tools don't all fit.
- The device report now says how the notebook fits the screen.

### Changes in v0.52.0 (Bible verse study)
- **Bible verse study.** Pick a passage and InkPages makes a notebook with its
  text to read, then a one-page study sheet with the date and the reference
  filled in. Choose the kind: **EMAW** (*Every Man a Warrior*), **SOAP**,
  **HEAR**, **Inductive**, **Swedish method**, **Verse mapping**, **Cornell**
  notes or a plain **lined** page. Add as many study pages as you need. See
  [Bible verse study](#bible-verse-study-v052).
- **Browse** in the Bible dialogs: pick the book, the chapter and the verses by
  tapping, without a keyboard.
- **Exported PDFs**: verse numbers came out as `¹??`; they are now right. Bold
  labels of templates (planners, Cornell) are bold there too, as on screen.

### Changes in v0.51.0 (quick settings, battery, tidier settings)
- **Quick button** at the top of a notebook (also the command *Quick
  settings*): switches at hand, without opening Settings. *Handwriting to
  text*, *Read handwriting automatically*, *Sharp ink when zoomed*, *Instant
  ink*, *Stylus only*, *Hold for a clean shape*, *Scribble to erase* and
  *Snap shapes to grid*.
- **Battery saver**, there and in Settings (also the command *Battery saver
  on or off*): pauses reading handwriting automatically, sharp ink when zoomed
  and drawing ahead of the pen. They come back as they were when you turn it
  off. Each device has its own. While it is on, the Quick button has a frame.
- **Less work in the background on Android.** Without the InkPages Pen app,
  InkPages worked out the page's layout four times a second for it; now once
  every 5 seconds. With the app, it sends a message every 5 seconds instead of
  every second while there is nothing to draw (eraser, a menu, Obsidian in the
  background). Writing is as before.
- **Settings are on pages by subject** instead of one long list: *Writing and
  erasing*, *Screen and page turning*, *Notebooks and files*, *Handwriting to
  text*, *Dictionary*, *Bible verses*, *Instant ink on BOOX* (on Android) and
  *Speed and troubleshooting*. Your settings are kept. *Keep handwriting
  searchable* is now called *Read handwriting automatically*, and *Enable
  online recognition* is *Handwriting to text (online)*.

### Fixes in v0.50.1 (community directory review)
- Settings page: the review's last 11 warnings are fixed. Nothing changes in
  how the plugin looks or works.

### Changes in v0.50.0 (community directory review, warnings and recommendations)
- **Custom hotkeys for InkPages commands need setting once more.** The
  commands' internal names no longer repeat the plugin's name (Obsidian adds
  it itself), so Obsidian sees them as new commands: Settings → Hotkeys,
  search for *InkPages*. The commands themselves are the same.
- **Settings are found by Obsidian's own settings search** (Obsidian 1.13 and
  newer). Older versions show the same page. A few rows moved: *Notebooks* and
  *Pen, keyboard and device* are sections now, and the Bible keys are together.
- **Newer PDF reader** (pdf.js 4.10): JPEG 2000 pictures in scanned PDFs, which
  could come out nearly black, are drawn right. It no longer contains code
  that reads files outside the vault, and a library with known security
  problems (`tar`) is gone.
- Deleted pictures go to the trash you chose in Obsidian (Settings → Files and
  links), not always the system's.
- The split view's size and what was open in it are kept in Obsidian's own
  per-device storage. They start fresh once after this update.
- Notebooks moved to a pop-out window hear the keyboard shortcuts there.
- The offline dictionary downloads through Obsidian's own network function;
  it no longer counts the percentage.
- Releases are built and attested by GitHub, so anyone can check that the files
  come from this source: `gh attestation verify main.js -R corilo/obsidian-inkpages`.
- No change to see: every value from files and web services is checked before
  it is used, `styles.css` has no `!important`, and the code passes
  `npm run lint` with nothing left to report.

### Fixes in v0.49.1 (community directory review)
- **No code in the plugin can load scripts or run text as code any more.**
  pdf.js, the library that draws PDFs, brought a `<script>` loader and a few
  uses of `eval` / `new Function`. InkPages never needed them; they are now
  taken out when the plugin is built, and the build stops if a library
  brings any back. PDFs look the same.
- Needs Obsidian **1.4.4** or newer (it was 1.4.0): writing tags and
  properties uses a function added in that version.
- Settings: the section for the InkPages Pen app is now called **Instant ink
  on BOOX**.
- Inline styles are cleared the way the review asks for. No visible change.

### Changes in v0.49.0 (Bible references open Logos)
- References of inserted Bible passages are links that open the passage in
  Logos Bible Software, in notes and on notebook pages.
- Insert just the reference as a link: **Link …** in the suggestions, **Link
  only** in the dialog.
- New setting *Link references to Logos* (on by default). See
  [Bible verses](#bible-verses).

### Changes in v0.48.1 (ready for the Obsidian community directory)
- Passes the checks the community directory's automated review treats as
  errors (Obsidian's `eslint-plugin-obsidianmd`, `npm run lint`):
  - Styles that were set in code now live in `styles.css`: the keyboard-pinned
    editor, cropped pictures, the capture box's text field. Panels and file
    pickers are hidden with Obsidian's own helpers.
  - Settings section titles use Obsidian's heading style, and the page no
    longer repeats the plugin's name at the top.
  - Saving big files in pieces checks that Obsidian has `appendBinary`
    (new in Obsidian 1.12.3) before using it.
  - The device report (pen latency check) reads the device model and browser
    version from the browser's client hints instead of the user-agent string.
- Texts that named the backups folder show the vault's real configuration
  folder (it doesn't have to be `.obsidian`).
- Tidying with no change in behaviour: unhandled promises marked, empty
  `catch` blocks commented, unused code and type assertions removed.
- README: a **Network use and privacy** section lists every feature that goes
  online, what it sends and where.

### Changes in v0.48.0 (MyScript handwriting recognition)
- **New recognizer choice: MyScript.** Settings → InkPages → *Recognizer* →
  **MyScript (most accurate, your keys)**, paste the application key and
  HMAC key from [developer.myscript.com](https://developer.myscript.com/),
  tap **Test**. It reads a whole lasso selection or page in one request
  (Google reads one line per request), so mixed line heights, slanted lines
  and words that only make sense in context come out better. Every
  handwriting tool uses it: Lasso → Aa Text, page and notebook reading,
  searchable handwriting, ✍ Tag / Property. Language codes with a region
  work too (`pt-BR`, `en-GB`); a bare code picks the usual variant (`pt` →
  Brazilian Portuguese, `en` → US English).
- Google stays the default: free, no setup.
- The "Turn on handwriting recognition?" prompt and the capture box now name
  the recognizer that will receive your strokes.

### Fixes in v0.47.1 (handwriting recognition works again)
- **Handwriting to text always failed with "no answer from the recognizer
  (offline?)", even online.** Google renamed its handwriting input method:
  the name InkPages asked for (`en-t-i0-handwriting`) is now refused with
  `INVALID_INPUT_METHOD_NAME`. InkPages now asks for `en-t-i0-handwrit`
  (your *Recognition language* still applies), and falls back to Google's
  older request form if a language code is refused. Lasso → Aa Text, page
  and notebook reading, searchable handwriting and the ✍ Tag / Property
  tools all work again.
- When Google does refuse, the message now says what it answered instead
  of guessing "offline?".

### Changes in v0.47.0 (handwriting to text, into the note)
- **Lasso → Aa Text** has a new tick box, **Also add the text to
  Notebook.md**: with whichever button you pick (Copy, Add as text box,
  Replace handwriting), the recognised text is also added to the end of the
  notebook's own Markdown note, with a link back to the page it came from.
  The note's generated index block is left alone and leaves the text alone.
  The choice is remembered.

### Fixes in v0.46.1 (scribble to erase erased handwriting)
- **Fast handwriting was taken for a scribble and erased.** 0.46.0 counted
  sharp turns, and quick cursive (m, n, u, w) is full of them, so a word
  written next to other text could vanish. A scribble is now a scratch-out:
  side to side across its whole width at least three times, with at least
  a quarter of it lying on existing ink. Tested on generated fast cursive
  (below, touching and over old text): never erased; scratch-outs of three
  or more passes and scribble balls: always erased.
- **Off by default**, and switched off once on update (it was on by default
  in 0.46.0). Turn it on in the Erase menu (tap **Erase** twice) or in
  Settings → *Scribble to erase*. Anything it took: **Undo**.

### Changes in v0.46.0 (scribble to erase)
- **Scribble to erase**: scribble quickly back and forth over ink with the
  pen or marker and it is erased, without switching to the eraser. A plain
  stroke still writes; only a tight zig-zag (several sharp turns, far
  more path than span) that crosses existing ink erases. One undo step.
  New settings: *Scribble to erase* (on by default) and *Scribble erases*
  (whole strokes it crosses, or just the ink under the scribble).
- **InkPages Pen 0.6.7** (BOOX): the quick line no longer borrows another
  app's pen. After writing in NeoReader with, say, a green marker, the
  quick line could keep drawing that green marker, outside the page, until
  the tablet was restarted (InkPages' finished strokes were always right).
  See *app 0.6.7* under the InkPages Pen app. Install the new app as well.

### Changes in v0.45.0 (Bible passages, reviewed)
- **Wrong passages fixed**: `Isa 53` and `Is 53:5` gave **1 Samuel**;
  `Isaiah 53:5`, `Matt. 5:3`, `Rom 8:28.`, `Song of Songs`, `First John`
  and cross-chapter ranges weren't read at all; `Jude 3` asked for a
  chapter 3; with API.Bible a whole chapter gave only its first verse, and
  `John 3:16, 18` gave 16-18.
- **NLT text fixed**: the page title “NLT API”, blank lines, the heading,
  footnote text in the middle of the verse (“He gave3:16 Or…”) and verse
  numbers stuck to words (“17God”) were inserted. The NLT is now read as
  HTML: just the verses, LORD in capitals, poetry a line each.
- **ESV**: poetry came indented with four spaces, which turns a Psalm into a
  code block inside a quote; now a line each, no indent.
- The same layout for every translation (verse numbers, poetry, chapter
  changes as `4:1`), and lists/chapter ranges fetched part by part (the
  free service refused them).
- **In notes**: everyday words no longer take over Enter; nothing happens
  in code, links or URLs; typing elsewhere while a passage loads no longer
  puts it in the wrong place; a quote after other words gets its own lines.
- **Dialog**: changing the reference after Preview then Insert gave the old
  passage; now it fetches the new one. Live reading of the reference, book
  choices, ✍ handwriting, translations without a key marked.
- **API.Bible**: its current address (`rest.api.bible`), Bible by ID or
  abbreviation, its abbreviation as the label (not the ID).
- **NLT after 1 Jan 2027** through API.Bible (see above); ESV and NLT
  initials always kept; quote **callout** style; clear messages (no
  connection, key refused, not found, too many requests); a passage isn't
  fetched twice.

### Changes in v0.44.0
- **Property name and value suggestions**, like Obsidian's Properties
  panel: names from your vault with their type, values that property has in
  other notes, ✓/✗ for checkboxes, Today/Tomorrow for dates, notes after
  `[[`, several values for a list. One dialog for the name and the value
  (it was two handwriting boxes); ✍ still handwrites either field. See
  *Tags & properties*.
- **Links to notes that don't exist yet.** The link picker offers
  **🔗 Link to “…”**, which only writes the link (like typing `[[New note]]`
  in Obsidian); the note is created the first time you open the link.
  **＋ Create note “…” now** is still there. *Send to a note…* still creates
  the note, since the handwriting has to go somewhere.
- Links to missing notes look dashed, and update by themselves when the
  note is made, renamed or deleted.

### Fixes in v0.43.1 (offline dictionary on BOOX)
- **Installing shows where it is.** On a BOOX the English dictionary did
  install, but the screen stayed on "installing" the whole time. The work
  now pauses regularly so the screen can redraw, and both the notice and
  *Settings → Dictionary* show the step: *Downloading… 45%*, *Unpacking…
  80,000 words*, *Saving… 128 / 256 files*. The settings update when it's
  done, also if you closed and reopened them meanwhile.
- **Only file operations InkPages has always used on tablets.** The
  install no longer appends to files, renames folders or deletes whole
  folders (each behaves differently in Obsidian's Android app). Each file
  is written once, with a 30 s limit: if a step stalls, you get a message
  saying which one instead of a wait. A dictionary installed by 0.43.0
  keeps working; installing again tidies its files.
- **Install from a file**: *Add…* also takes `en-wordnet-3.1.ipd.gz` put
  in the vault by hand (from this repository's `dictionaries` folder), for
  a tablet that can't download it.

### Offline dictionary (v0.43)

**Define** works without a connection once you have an offline dictionary.
*Settings → InkPages → Dictionary*:

- **English offline dictionary → Download**: WordNet 3.1 (Princeton
  University), about 150,000 English words and phrases with examples. One
  6.4 MB download (from this repository's
  [`dictionaries`](dictionaries/) folder), about 25 MB on the device,
  kept in the plugin's folder. It knows irregular forms (*ran* → *run*,
  *mice* → *mouse*) and InkPages also tries the plain form of what you
  picked (*graces* → *grace*, *carried* → *carry*).
- **Add a dictionary (any language)**: a **StarDict** dictionary, the
  format BOOX and many reading apps use. Copy its files into your vault
  (`.ifo`, `.idx`, `.dict` or `.dict.dz`, and `.syn` if there is one; any
  folder), tap **Add…** and pick its `.ifo` file. It is converted once
  (seconds), then you can delete the copied files. HTML and other markup
  in its entries is shown as plain text.
- **Look words up**: *Offline first, then online* (the default: words the
  offline dictionaries don't have are looked up online), *Offline only*
  (nothing is ever sent), or *Online only*.

When several dictionaries have the word, Define shows each one's entry
(WordNet first), with their names at the bottom. **Remove** deletes a
dictionary's files. An install that fails (a cut-off download, missing
files) leaves the dictionaries you had as they were.

### Changes in v0.42.4
- **The ⇕ fit to keyboard tab is hidden unless you want it.** Now that the
  page fits the keyboard on its own, the tab only shows while you type if
  *Settings → Show the fit to keyboard tab* is on. A fit you made with it
  earlier still applies while it's hidden (*Settings → Keyboard fit →
  Reset* clears it).

### Fixes in v0.42.3 (keyboard band on BOOX, found from a measurement photo)
- **No more blank band above the keyboard.** Obsidian pads the bottom of
  every view by the screen's "safe area" (at least 32 px). On BOOX tablets
  Android counts the open keyboard as part of that safe area, so the page
  box did reach the keyboard, but the footer inside it stood a whole
  keyboard height above it. InkPages now leaves no padding under its
  footer while you type (and only the real gesture-bar inset otherwise;
  on desktop the footer now sits on the window's edge).
- **The ⇕ fit to keyboard tab sits on the footer's top edge.** It used to
  hang just under the page, which on BOOX is under the keyboard's own
  toolbar row, so you couldn't see it.
- The keyboard measurements line also shows where the footer ends
  (`footBot`), the padding under it (`padB`) and the safe area Obsidian
  reports (`sab`).

### Fixes in v0.42.2 (from testing on a BOOX)
- **The quick line no longer draws on the split view's divider.** The
  divider sits right at the page's edge, so a pen landing a little short
  of it started a stroke while you dragged. A strip along the divider is
  now kept clear of the InkPages Pen app, the app stops while the divider
  moves, and the divider is twice as wide on tablets (easier to hit).
- **Keyboard: the ⇕ fit to keyboard tab is always there while you type.**
  On some BOOX tablets Android shrinks the window for the keyboard but the
  page still ended well above it (a blank band), and the tab was hidden in
  exactly that case. Now it shows whenever the page is fitted to the
  keyboard: drag it down to the keyboard's top and that is remembered,
  separately for portrait and landscape; double-tap it for the automatic
  fit again (or *Settings → Keyboard fit → Reset*).
- A keyboard that takes the focus away from the page while it's up no
  longer leaves the page unfitted: with the Text tool on, or a table cell
  being edited, InkPages still treats it as typing.
- If the automatic fit is still off on your tablet, turn on *Settings →
  Show keyboard measurements* and send a photo of the line it shows while
  typing.

### Fixes in v0.37.4 (with InkPages Pen 0.6.6)
- **The pen side button erases on BOOX** (hold, or switch to the eraser) —
  see *app 0.6.6* under the InkPages Pen app. Install the new app as well.

### Fixes in v0.37.3
- **The page now reaches the keyboard on BOOX.** Measured on a Tab Ultra C:
  the window doesn't shrink for the keyboard, and Obsidian makes room for it
  using its height in screen pixels instead of page units (1.875× too much
  there), which left the blank band. InkPages now measures the room Obsidian
  made, even when no keyboard event reaches the page, and fits the page to
  the keyboard's real top.
- **⇕ fit to keyboard**: if a gap is still left on some device, a small tab
  under the page lets you drag it down to the keyboard; that is remembered.
  Double-tap the tab, or Settings → *Keyboard fit* → Reset, for automatic.
- The keyboard measurements line now sits below the status bar, so it stays
  visible while the keyboard is up.

### Fixes in v0.37.2
- **New text boxes stay put** on BOOX (in v0.37.1 they vanished unless you
  tapped twice very fast).
- **No blank band above the keyboard** after tapping from one text box to
  another: the keyboard-closed screen height was sometimes learned while
  the keyboard was still up, and the keyboard was then taken off twice.
- Settings → **Show keyboard measurements**: if the keyboard still leaves a
  gap or covers the page, turn this on and send a photo while typing.

### Fixes in v0.36
- **Back in a notebook, you are where you left it**: the same page, the same
  zoom and the same spot on the page, after opening another document (in
  continuous scrolling too, which used to land on the page before and fit
  the width again). When the page area changes width (the split view opens,
  the tablet turns, Obsidian rearranges), the page, the spot and the zoom
  relative to the width stay.
- **Typing with the on-screen keyboard (BOOX)**: no more blank band between
  the bottom bar and the keyboard. On BOOX the window doesn't shrink when
  the keyboard opens, so InkPages couldn't tell it was open while Obsidian
  made room for it twice. InkPages now also listens to the keyboard reports
  Obsidian's app gets from Android, and keeps the bottom bar right on top of
  the keyboard.
- **Removed tags leave every list at once**: the tag strip, *Pages → Tags*,
  the tag editor's suggestions and the index note (so Obsidian's own tag
  list) as soon as you remove one. A notebook tag written in the note's
  properties as one line (`tags: a, b`) or with a `#` is removed too, and it
  no longer comes back right after.

### Settings
*Settings → InkPages* starts with the guide and the battery saver; the rest is
on pages: *Writing and erasing*, *Screen and page turning*, *Notebooks and
files*, *Handwriting to text*, *Dictionary*, *Bible verses*, *Instant ink on
BOOX* (on Android only) and *Speed and troubleshooting*. The switches you may
want while writing are also on the **Quick** button at the top of a notebook.

- **Battery saver** (v0.51, off) — pauses what works on its own: reading
  handwriting automatically, sharp ink when zoomed and drawing ahead of the
  pen. Only on the device where you turn it on.
- **Stylus only (palm rejection)** — on by default. Turn off if your Boox pen
  reports as touch, or to draw with a finger.
- **Pen side button** (v0.36) — what the stylus side button (or a pen's
  eraser end) does:
  - *Hold to erase* (default): erase while you hold it, back to your pen
    when you let go.
  - *Switch to the eraser*: press it once and the eraser stays on, even
    after you let go; press it again to go back to your pen. On a BOOX the
    press is noticed when the pen touches the screen with the button held:
    that touch erases when it switches to the eraser, and does nothing when
    it switches back.
  - *Off*: InkPages leaves the button alone.

  On a BOOX, InkPages sees the button through the InkPages Pen app (switching
  back needs app 0.6.5; erasing reliably needs app 0.6.6). If nothing
  happens, open the InkPages Pen app and look at its **Pen button** line:
  "not seen yet" after pressing the button while writing means BOOX didn't
  tell the app; check that BOOX's own settings don't give the side button
  another job.
- **Sharp ink when zoomed** (v0.40, on) — see *What InkPages does for speed*.
- **Backup copies of notebooks** (v0.41, on) — see *When a notebook file is
  damaged*.
- **Live pictures in index notes** (v0.39, off) and **Notebook for pages
  made in notes** (v0.39, empty = one per note): see *Notes and notebooks,
  both ways*.
- **Dictionary** (v0.43): *Look words up* (offline first / offline only /
  online only), *English offline dictionary* (download / remove), *Add a
  dictionary* (StarDict, any language): see *Offline dictionary*.
- **Guide and support**: buttons for the online guide and donations.
- **Keep each PDF notebook in its own folder** (v0.36, on) — see *PDF
  notebooks: one folder each*.
- Default page size (A4 / Letter), default template, default pen width.
- **Dark theme** (v0.22.2): the toolbars, left rail, bottom bar and the
  pen, layers and pages panels are dark like the rest of Obsidian; the page
  itself stays white paper. A button under the pointer, or the selected
  tool, turns light with dark text and icons, so it always reads. The light
  theme (and e-ink) look is unchanged.
- **Background around the page** — the grey "desk" the page sits on.
  *Auto* (default) is medium grey with a light Obsidian theme and dark grey
  with a dark theme; or pick Light grey / Medium grey / Dark. The page also
  has a dark edge that stays the same thickness at any zoom, so a white
  page never blends into its surroundings.

---

## Notes & current limits (v0.1)

- The imported PDF is referenced by its vault path (not copied into the `.ink`
  file), so keep the PDF in your vault. Export reads it fresh.
- Export draws handwriting as crisp vector paths. Pen strokes keep their
  pressure-tapered shape; the highlighter exports as a translucent constant-
  width stroke.
- PDFs with unusual embedded-font setups may render with some glyphs missing in
  the live preview; the original pages are still copied faithfully on export.
- PDF pages with a `/Rotate` flag may place overlay ink incorrectly — tell me if
  you hit this and I'll add rotation handling.
- **Where it has been tested.** On BOOX hardware: pen latency measured on
  the device (pen events arrive ~33 ms late at ~39 samples/s in Obsidian's
  WebView, ink ~150–200 ms behind the pen on video, which is why the
  InkPages Pen app exists), and the on-screen keyboard fix measured on a
  Tab Ultra C. On Windows with a Huion pen display (260 samples/s, under
  1 ms late). On Linux, the Obsidian desktop app runs InkPages' automated
  tests, with simulated pen input. Not tested yet: iPad, macOS, Android
  tablets other than BOOX, Surface, and BOOX refresh modes one by one. If
  you use one of these, run *InkPages: Device check* and send the report
  (see *Device check*): it is how pressure, smoothing and refresh get
  tuned for a device.

## Support InkPages

❤️ **Help support the development and maintenance of InkPages by donating.**

InkPages is free and open source, built in spare time. Donations pay for
the time that goes into new features, bug fixes, keeping up with new
Obsidian releases, and testing on BOOX and other tablets. If InkPages
helps your notes, please consider giving what it is worth to you:

- **[GitHub Sponsors: github.com/sponsors/corilo](https://github.com/sponsors/corilo)** (monthly or
  one-time, by card)
- **[PayPal: paypal.me/YuriCorilo](https://paypal.me/YuriCorilo)** (GitHub Sponsors no longer
  takes PayPal, so it has its own link)

Both are behind the **Sponsor** button at the top of this repository and
Obsidian's **Donate** button on the plugin (Settings → Community plugins).
Bug reports, photos from your device and ideas help just as much: open an
[issue](https://github.com/corilo/obsidian-inkpages/issues).

## Build from source
```bash
npm install
npm run build   # produces main.js (pdf.js worker included)
npm run lint    # Obsidian's review rules (eslint-plugin-obsidianmd)
```
Then copy `main.js`, `manifest.json`, `styles.css` into your
plugin folder as above. `npm run dev` watches and rebuilds.

The plugin is deliberately **just these three files**: Obsidian Sync (and
most sync setups) only carry `main.js`, `manifest.json` and `styles.css`
of a plugin, so a separate script (a code chunk, `pdf.worker.js`) would be
missing on your other devices. Everything — the PDF reader and its worker
included — is bundled into `main.js`, and `npm run build` fails if
`main.js` would load any file of its own.
