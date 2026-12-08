# InkPages — Boox-style handwriting & PDF notes for Obsidian

An Obsidian plugin for handwriting notes with a stylus on your Boox (or any
tablet), in the spirit of BOOX Notes:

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
  horizontal **and** vertical line spacing independently, margin inset, line
  style (solid / dashed / dotted), color, and an optional red margin rule.
  Apply it to this page, all pages, or set it as the default for new pages.
- **Handwriting** with pressure-sensitive pen, highlighter, and a stroke eraser.
- **Pinch-zoom & pan with your fingers** while the pen keeps drawing, plus
  **saved views** (★) you can name and jump back to.
- **Shapes** — straight line, rectangle, ellipse/circle, arrow, with optional
  **snapping** to the template grid and 45° angles.
- **Lasso select** — loop around strokes to **move, resize, rotate**,
  duplicate, or delete them.
- **Overview / table of contents** — thumbnail grid, per-page titles, jump
  links, reordering, and your tags.
- **Typed text boxes on the page** — drop editable text anywhere on a page
  alongside your handwriting; moves/resizes/exports with the page.
- **Bible reference recognition** — type `John 3:16` in any note, or use the
  📖 Verse button to drop the verse into a text box **on the page** — from ESV /
  NLT / WEB (your API key) — see the copyright note below.
- **Handwritten tags & properties** — write a tag or a property with the pen,
  recognize it to text, and it's saved as real Obsidian metadata (searchable).
- **Palm rejection** (stylus-only mode) so your hand resting on the screen
  doesn't draw.
- **Page management** — add, insert, duplicate, reorder, delete.
- **Export / flatten to a single PDF** that merges the original PDF pages,
  your added template pages, and all handwriting — ready to share.
- **E-ink optimized UI**: flat, high-contrast, big tap targets, no animations.

Notebooks are saved as `.ink` files in your vault (plain JSON), so they sync
through Obsidian Sync / your own sync like any other note.

---

## Install (manual)

1. In your vault, create the folder:
   `<vault>/.obsidian/plugins/inkpages/`
2. Copy these four files into it:
   - `main.js`
   - `manifest.json`
   - `styles.css`
   - `pdf.worker.js`
3. In Obsidian: **Settings → Community plugins** → turn **Community plugins**
   on if needed → **Reload plugins** (or restart Obsidian) → enable
   **InkPages (Boox-style Notes)**.

> On the Boox, the easiest path is to put the four files into that folder using
> the Boox file manager (or sync them into the vault), then enable the plugin
> in Obsidian's mobile settings.

If you installed from the provided `inkpages-plugin.zip`, it already contains
the correctly-named `inkpages/` folder — just unzip it into
`<vault>/.obsidian/plugins/`.

---

## Use

**Make a blank handwriting notebook**
- Click the pencil ribbon icon, or run the command **"InkPages: New blank notebook"**.

**Annotate an existing PDF**
- Put the PDF anywhere in your vault.
- Right-click it in the file explorer → **"Annotate with InkPages"**, or run
  **"InkPages: Import a PDF as a notebook"** and pick it.
- A `<name> (notes).ink` notebook opens with one page per PDF page. Write on
  any page. Use **＋ Page** to insert a lined/grid/etc. template page wherever
  you want.

**Writing**
- Toolbar: **Pen / Highlight / Erase**, four ink colours, three sizes (S/M/L),
  undo/redo.
- Footer: page navigation, **＋ Page** (choose a template, incl. **Custom
  ruling…**), **⊞ Template** (open the ruling gallery to redesign the current
  page's lines, with live preview), duplicate / move / delete page,
  and zoom.
- The eraser removes whole strokes it touches (fast and clean on e-ink).

**Navigation & views**
- **Fingers**: one finger pans/scrolls, two fingers pinch to zoom. The pen
  still draws (set *Stylus only* off to also draw with one finger).
- Footer **★ Views** → *Save current view…* to remember the current page +
  zoom + position under a name; pick it later to jump straight back.

**Shapes & selection**
- Toolbar **◇ Shapes** → pick line / rectangle / ellipse / arrow, then drag.
  Endpoints snap to the template grid and lines/arrows snap to 45° (toggle in
  settings).
- **⬚ Select** → draw a loop around some strokes. A blue box with handles
  appears: drag **inside** to move, drag a **corner** to resize, drag the
  **top circle** to rotate; the **Delete / Duplicate / Done** bar is top-right.

**Overview / contents**
- Metabar **▦ Overview** opens a panel with a thumbnail of every page, an
  editable **title** per page, **jump links**, up/down **reordering**, and your
  tags (tap a tag to search the vault for it).

**Handwritten tags & properties**
- **✍ Tag** opens a box — write a word with your pen, tap **Recognize ✨**
  (or type), and it's added as an Obsidian tag.
- **✍ Property** does the same for a key then a value (e.g. `subject: biology`).
- These are written to a companion markdown note next to the notebook
  (`<name>.md`), so Obsidian indexes them for search, graph, and Dataview. The
  current tags/properties show in the bar under the toolbar; tap one to remove.
- Recognition is **off by default**. Turn on *Settings → InkPages → Enable
  online recognition* to use it — note it sends the ink you write in the box to
  Google Input Tools. You can always just type instead.

**Text boxes**
- Toolbar **T Text** → tap an empty spot to create a box and type. While the
  Text tool is active, select a box to get its toolbar: **✥** drag to move,
  **A− / A+** font size, **✕** delete, and the corner dot resizes width.
- Boxes use the current colour; S/M/L set the text size when the Text tool is
  active. They render in the overview thumbnails and in the exported PDF.
- (While the Text tool is active, finger pan/zoom is paused — switch to another
  tool, or use the zoom buttons, to navigate.)

**Bible verses**
- Type a reference like `John 3:16` in **any markdown note**. As you type a
  book name it autocompletes; once you add `chapter:verse` a suggestion appears
  to **insert the passage** in your chosen translation.
- Command **"InkPages: Insert Bible passage…"** inserts into the focused note.
  The notebook toolbar's **📖 Verse** button drops the passage into a **text
  box on the current page** (position it with the Text tool).
- Supports ranges (`Rom 8:28-30`), compact forms (`1cor13:4`), roman numerals
  (`ii tim 2:15`), and all 66 books with abbreviations.
- Optional **trigger prefix** in settings (e.g. `+`) if you want recognition
  only after a marker instead of on every book-like word.

  **Copyright — read this:** ESV, NIV and NLT are copyrighted; their text is
  **not** bundled. Instead it's fetched at run time from official/licensed APIs
  with **your own key**, entered in settings:
  - **ESV** — free key from `api.esv.org` (Crossway usage limits apply).
  - **NLT** — key from `api.nlt.to` (the demo key `TEST` works for light use).
  - **NIV / others** — no free public API. If you've been granted an NIV (or
    any) Bible on `scripture.api.bible`, enter that key + Bible ID; you are
    responsible for your own licensing.
  - **WEB** (World English Bible, public domain) works with **no key** via
    `bible-api.com` and is the default. You can also set `kjv`, `bbe`, etc.

  Attribution lines required by ESV/NLT are added automatically (toggle off in
  settings if you must).

**Export**
- **⤓ Export PDF** writes `<name> (export).pdf` next to the notebook, merging
  the source PDF pages + template pages + all your handwriting into one flat
  PDF.

### Settings
- **Stylus only (palm rejection)** — on by default. Turn off if your Boox pen
  reports as touch, or to draw with a finger.
- Default page size (A4 / Letter), default template, default pen width.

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
- Built and type-checked, and the PDF export path is tested headlessly, but the
  on-device stylus feel hasn't been tested on a physical Boox yet. Report how it
  behaves and I'll tune pressure/smoothing and the e-ink refresh.

## Build from source
```bash
npm install
npm run build   # produces main.js + pdf.worker.js
```
Then copy `main.js`, `manifest.json`, `styles.css`, `pdf.worker.js` into your
plugin folder as above. `npm run dev` watches and rebuilds.
