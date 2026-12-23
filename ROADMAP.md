# InkPages roadmap — toward BOOX‑Notes parity

We build this **one step at a time**. Each step is a self‑contained, shippable
chunk. Check items off as they land. Shipped work is listed at the bottom so the
picture is complete.

Legend: `[ ]` todo · `[~]` in progress · `[x]` done

---

## Build order (do these next, top to bottom)

### Phase 2 — Obsidian, both ways (v0.38–v0.39, done Dec 2026)
The point of InkPages is that handwriting and typed notes are one system,
inside Obsidian's tags, links and properties. Phase 1 (v0.1 → v0.37) built a
complete notebook app and sent handwriting *into* Obsidian (tags, links,
properties, recognised text in the index note). Phase 2 closes the loop the
other way, from Markdown notes back to the page, and makes the round trip
feel like one app.

- [x] **O1. Pages and selections inside Markdown notes** — `![[Notebook.ink]]`
  (flip with ‹ ›), `#p=<id>`, `#page=3`, `#c=<selection>` (cropped to it),
  `|400` width. Redraws when the notebook saves; tap opens it on that page;
  PDF pages show the PDF; drawn only when on screen. Reading view and Live
  Preview (Obsidian's embed registry, with a Reading-view fallback).
  *Copy embed of this page / selection* in the menus. *(v0.38)*
- [x] **O2. Properties both ways** — edits made in the index note's
  Properties panel show in the open notebook at once (today they are read
  when it opens), and the notebook's property dialog knows Obsidian's types
  (text, list, number, checkbox, date).
- [x] **O3. `[[` and `#` suggestions while typing on the page** — in text
  boxes and tables: vault notes, headings and aliases after `[[`, existing
  tags after `#`, as in Obsidian's editor.
- [x] **O4. Send handwriting to a note** — lasso → *Send to note…*: append
  the recognised text, the embed, or both to a chosen note or today's daily
  note, with a link back to the page.
- [x] **O5. A handwritten page from a note** — command in a Markdown note:
  *Insert handwritten page here* makes a page (new notebook or the one set
  in settings), drops its embed at the cursor and opens it to write.
- [x] **O6. Index note with live embeds** — tagged selections in the index
  note shown with the O1 embed instead of a PNG snapshot (no more
  `InkPages/clips` files to sync), as a setting at first.
- [x] **O7. Notebook pages in search and a page switcher** — page titles
  and bookmarks offered as `Notebook › page` entries that jump to the page.
  Obsidian's search finds them through the index note; Obsidian's own Quick
  switcher has no way for a plugin to add entries, so pages get their own
  switcher, *Go to a notebook page…* (give it a hotkey).
  *(v0.39: O2–O7 done. O2: the open notebook re-reads the index note when
  Obsidian does; values saved as Obsidian's property type; Edit value… on
  the chip. O3: in text boxes and table cells. O4: lasso ⋯ → Send to a
  note… (picture / text / both; daily note or any note; link back; the
  selection links to the note). O5: command and editor menu; one notebook
  per note, or one for all. O6: setting "Live pictures in index notes".
  O7: command "Go to a notebook page…", built from the page links Obsidian
  already indexes.)*
  *(v0.39.1: Phase 2 checked by hand in Obsidian 1.15 desktop. Fixed: the
  `|400` width was ignored in Live Preview; property types were not read
  or saved on Obsidian 1.15; `[[` now offers aliases and non-Markdown files
  and no longer matches letters scattered along a folder path; the Send to
  a note list offered the notebook's own pages first; Picture and text sent
  nothing when recognition was offline; a second inserted page opened a
  second pane; the Live pictures setting now rewrites open index notes at
  once.)*
  *(v0.44: property names and values suggested from the vault, as in the
  Properties panel; links to notes that don't exist yet, made when opened,
  as with `[[New note]]` in Obsidian.)*

### Phase 3 — speed & devices
Make the feel on real hardware measurable, then fast everywhere.
- [x] **S1. Measure on real BOOX devices** (P1 below) in every refresh mode
  (Regal / Smooth / Speed / Fast / Ultrafast / X), with and without the
  InkPages Pen app; publish the numbers in the docs.
  *(v0.42: the tool is in — InkPages: Device check, a pad that measures
  samples/s, event lateness, frames, pen-down→ink, pen button / eraser end
  and palm touches per run, one run per refresh mode, as a Markdown report
  with a GitHub issue template. Dec 2026: closed without measuring every
  refresh mode: in use on a BOOX the latency is good enough with the
  InkPages Pen app. Reports that come in still go in the README table.)*
- [x] **S2. Sharp ink when zoomed** — draw the page canvas at screen
  resolution when zoomed in (P6 below: today it is 1240 px wide and scaled
  up, so committed ink is a little softer at high zoom).
  *(v0.40: once the view is still, the on-screen part of each page (plus a
  15% margin for small pans) is drawn again at device resolution: ink, the
  template, and on PDF pages the PDF region itself (pdf.js with a
  transform). The 1240 px canvases stay underneath, hidden only under the
  sharp rectangle by a clip-path, so a pan never uncovers blank ink. Every
  ink change goes through the three paths that already existed (full
  redraw, area redraw, stroke commit), which update both, pixel-identical to
  a fresh render. Only zoomed in past fit (at fit on a BOOX it would double
  drawing and memory), never mid-stroke, 6 Mpx budget on mobile / 12 on
  desktop. Setting "Sharp ink when zoomed", on.)*
- [x] **S3. Very large notebooks** — 500+ page PDFs and 10,000‑stroke pages:
  open time, memory, save time; load pages lazily from the `.ink` file.
  *(v0.40, measured at 4× CPU slowdown on a 45 MB, 600-page notebook with a
  10,000-stroke page: open 1.8 → 0.9 s; that page 3.2 s frozen → shown in
  0.45 s and filled in over frames; undo there 2.5 → 0.08 s; back to it
  3.2 → 0.04 s; writing the file 1.4 → 0.12 s; longest autosave freeze
  1.4 → 0.12 s. Lazy pages for files ≥ 4 MB (strokes kept as text until
  read; unopened pages written back verbatim; one scan with whole point
  arrays skipped by a regex; any odd shape falls back to JSON.parse).
  Heavy pages (≥ 60,000 samples) draw in frame-sized slices; the last 2–4
  heavy pages left are kept as pixels while unchanged; undo entries for
  strokes carry their area; autosave serializes in ~12 ms slices and
  restarts on a change. Not done: points as typed arrays (memory, GC) —
  would change every stroke consumer; not needed at these numbers.)*
- [ ] **S4. Pen button on more devices** — confirm the side-button eraser
  on several BOOX models and firmware, Samsung S Pen, Wacom and Surface
  pens; fix what the InkPages Pen app's *Pen button* line reports.
  *(v0.42: the device check records every `buttons`/`button` value the pen
  sends, eraser-end contacts, context-menu events and keys, plus the Pen
  app's Pen button line, so a report shows what each pen sends. Open:
  reports from those devices, then fixes.)*
- [x] **S5. The device pass of step 23** — autosave and crash safety,
  gesture tuning. *(v0.41: a file that can't be read is never saved over
  (the old code opened it empty and the next stroke replaced it); a panel
  offers to recover every whole page or restore a backup, keeping the
  damaged file first. Backups: the file as opened, before the first save
  over it, and the saved text at most every 10 min, in the plugin folder
  for the 12 most recent notebooks. Each save's size on disk is checked
  and written again if short; quitting waits for pending saves. Gesture
  tuning needs measurements from devices: moved to the device report of
  S1/S4.)*

### Phase 4 — canvas & workspace
- [ ] **W1. Expandable canvas** (step 18) — a page that grows down or
  sideways as you write near its edge, for mind maps and long derivations.
- [ ] **W2. Toolbar your way** (step 22) — a floating, movable toolbar, a
  favourite‑tools bar, and the rail hidden and slid in from the edge (left
  open from D3).
- [ ] **W3. E‑ink refresh control** — a button and an automatic option to
  clear ghosting (a full refresh) after page turns or every N strokes.
- [ ] **W4. Notebook covers and a shelf** — a notebook's first page as its
  cover in a grid of notebooks, grouped by folder or tag.

### Phase 5 — privacy & offline
- [ ] **V1. Offline handwriting recognition** — recognition that works with
  no network (step 16 left it online only), so search and tags work on a
  plane and nothing leaves the device.
- [x] **V4. Offline dictionary** — Define with no connection: English
  WordNet 3.1 (one 6.4 MB download, irregular forms), and any StarDict
  dictionary from the vault (any language, converted once); offline
  first, offline only or online only. *(v0.43)*
- [ ] **V2. Notebook lock** (step 21) — a password per notebook, with the
  `.ink` file encrypted, so it stays private in sync and backups.
- [ ] **V3. Online only when you say so** — one page in settings listing
  every online feature (recognition, dictionary, Bible verses) with its
  switch, all off until turned on.

### Phase 6 — ready to share
- [x] **R1. Docs site** — GitHub Pages guide (`docs/index.html`). *(v0.38)*
- [ ] **R2. Release builds** — a tagged release per version with the zip,
  the APK and a changelog, built the same way each time.
- [ ] **R3. First‑run tour** — a short guided tour on the first notebook:
  pen presets, eraser, lasso, tags, links, embeds.
- [ ] **R4. Translations** — the interface text in a few languages,
  starting with Portuguese and Spanish.
- [ ] **R5. Plugin guidelines review** — go through Obsidian's plugin
  guidelines (no `innerHTML` with user text, clean unload, no global
  styles), so a community submission is possible whenever you decide.

*The numbered items below are the detailed history (Phase 1) and the
details for the steps the phases above refer to.*

### Next up — speed & e‑ink polish (before new features)
These come first, ahead of step 8: they make what already exists feel right on
a Boox. *(Ideas from an outside review, checked against the code; items that
were already done or didn't hold up are noted at the bottom of this list.)*

- [ ] **P1. Measure on a real Boox first** — turn on *Show pen latency stats*,
  write a page in each pen type, note the numbers (pen‑down → first ink,
  pen‑up time, save time) for fast and normal refresh. Every later speed item
  is judged against these. No file‑format change unless the numbers demand it.
  *(Dec 2026: a video from the device shows ink ~150–200 ms behind the pen on
  fast strokes, mostly WebView + e‑ink refresh. v0.22 adds an opt‑in "Draw
  ahead of the pen" (25/50 ms extrapolation, capped, wiped every event and on
  pen‑up).)*
  *(Stats from the device, v0.22.2: wait 33.5/40 ms, draw 0.03 ms, 39 samples/s
  at 1.0 sample per event, raw 83 / move 83 events, 38 fps. The WebView gives
  one sample per frame at ~38 Hz, ~33 ms after the pen; raw updates come no
  earlier. Not a plugin limit. Huion on Windows, same build: wait 0.1 ms,
  260 samples/s.)*
  *(v0.22.4: the overlay canvas is position:fixed on document.body so it is
  not clipped by the stage — a clipped canvas cannot take the low-latency
  present path. Backing store capped at 1.5× CSS pixels. Pen-up clears only
  the stroke's rectangle, not the whole screen, so the panel is not asked to
  refresh the full page after every stroke. The stroke was also extended by
  the sample's measured lateness, about 33 ms on the Boox above, with no
  setting; v0.22.5 removed that automatic guess (it overshot). The
  Draw-ahead setting (25/50 ms) is unchanged. Still wanted:
  the same stats in Fast / Ultrafast.)*
- [x] **P2. Partial redraws for eraser & selection** — keep a bounding box per
  stroke; the eraser repaints only the area of the strokes it removed instead
  of the whole page. While moving / resizing / rotating a lasso selection,
  draw the selected strokes on the live layer only and repaint the page once
  on pen‑up (today every move repaints the whole page).
  *(v0.19: done. Bounding boxes cached per stroke; the eraser, area/box
  eraser and lasso move/resize/rotate repaint only the affected area, with
  pixels identical to a full redraw. A move step on a 3,000‑stroke page went
  from ~470 ms to ~3 ms in testing.)*
- [x] **P3. Faster page turns** — keep the rendered backgrounds (template /
  PDF page) of the previous, current and next page in a small cache, so
  turning a page (or the two‑page spread) doesn't re‑render the PDF page
  every time. Pre‑render the next page when the pen is idle.
  *(v0.23: rendered PDF pages are kept for the shown page(s) and their
  neighbours (3 pages, 6 in a spread, ~9 MB each), and the next and previous
  page are rendered ahead once the pen has been idle for ~0.6 s, never while
  writing. Lined areas are drawn on top each time, so cached pages are pixel
  for pixel the same as a fresh render. With the CPU slowed 6× to approximate
  a Boox, a page turn went from ~390 ms to ~155 ms in testing (desktop:
  ~45 → ~27 ms).)*
- [x] **P4. Cached thumbnails** — store a small raster per page, refreshed when
  the page is idle after an edit, so the overview opens instantly instead of
  replaying every stroke of every page. *(v0.21: the new Pages panel draws
  only the thumbnails in view, one at a time, with the real PDF page, and
  keeps them (JPEG) until the page changes. v0.33: kept between sessions in
  the device's IndexedDB (no vault files, nothing synced), keyed by notebook
  and page, used only while the page's content fingerprint matches; least
  recently used beyond 4,000 are dropped.)*
- [x] **P5. Cap the fast‑ink layer's resolution** at about 1.5× the screen's
  CSS pixels on high‑DPI panels. *(v0.22.4: the cap is in, the layer moved
  onto document.body so it can use the desynchronized present path, and
  pen‑up clears only the stroke's rectangle.)*
- [x] **P6. Small cleanups** — removed the unused `perfect-freehand`
  dependency (v0.23). Pencil grain checked at zoom: the stroke looks the
  same before and after pen‑up, grain included; for every pen type the
  only difference is slightly softer edges once committed when zoomed in,
  because the page canvas is 1240 px wide and scaled up. (Possible later:
  render the page canvas at screen resolution when zoomed.) The brush's
  running length is already capped at 28 px; left as is.

- [x] **D1. Monochrome chrome** — replace the blue selection / text‑box /
  active colours with black, remove drop shadows, use `:active` feedback
  instead of `:hover` (no hover on a pen screen, and greys/blues ghost on
  e‑ink). Ink colours stay as chosen.
- [x] **D2. Bigger touch targets** — every button at least 48×48 px;
  selection handles about twice today's 18 px; more space between rail
  buttons.
- [x] **D3. Left‑ / right‑hand layout** — a setting that moves the tool rail
  to the other side, plus an option to hide the rail and slide it in from the
  edge, leaving only the presets strip on screen. (Overlaps step 22.)
- [x] **D4. Calmer footer** — a page scrubber (drag to any page) with the
  page number, and the less‑used buttons (add page, tag, zoom, views, spread,
  scroll lock) moved into a ⋯ overflow menu.
- [x] **D5. Preset editor as a bottom sheet** — larger controls, easier to use
  with the pen than the current popup.
- [x] **D6. Margin swipe to turn pages** — a finger swipe in the page margin
  turns the page (using the P3 cache, so it is instant).
  *(v0.28: D1–D6 done. D3 moves the rail to either side; hiding it and
  sliding it in from the edge is still open (step 22). D6: a quick
  sideways flick anywhere turns the page while it fits the width — at fit
  width the margins are only a few pixels wide; zoomed in, it pans.)*

*Checked and not needed:* the area/box eraser already shipped (v0.17); the
brush's distance calculation is already capped at 28 px, so it is not the
slowdown it was reported as; deferred saves, rounding and the shared renderer
stay as they are.

### Pages & templates
- [x] **1. Custom ruling engine** — a page whose lines you define: independent
  **horizontal** and **vertical** spacing (either can be off), margin inset,
  line color, and style (solid / dashed / dotted), plus an optional red margin
  rule. Stored per page; renders on screen and in the PDF export.
  *(v0.20: chosen as a number of lines per page (and vertical lines, or a
  square grid) instead of a spacing in pixels.)*
- [x] **2. Template gallery** — a picker with **live preview** and sliders for
  the custom ruling, built‑in presets (blank, ruled wide/medium/narrow, grid
  S/L, dots, Cornell, music), and **Apply to: this page / all pages / set as
  default** for new pages.
- [x] **3. More built‑in templates** — planner/calendar, weekly, to‑do /
  checklist, handwriting practice (baseline + midline), isometric, log/graph,
  storyboard, Cornell variants. *(v0.11: to‑do, daily, weekly, monthly,
  handwriting practice, isometric, graph 2 mm, semi‑log, storyboard,
  Cornell + header — labels render on screen and in the PDF export.)*
- [x] **4. Import your own template** — use an image or a PDF page as a page
  background/template. *(v0.11: from the device or the vault; a PDF page is
  rendered once to PNG; kept in a "My templates" library in the gallery and
  the add‑page menu; exported into the PDF.)*
- [x] **5. Page setup** — landscape orientation, page‑size presets, per‑page
  background color. *(v0.12: A4/A5/B5/Letter/Legal, portrait/landscape,
  8 paper colours; this page / all / default; per‑page size in the export.)*

### Ink & tools
- [x] **6. Pen types & palette** — fountain / ballpoint / pencil / marker /
  brush feel, a custom color palette, and a quick‑access pen presets bar.
  *(v0.10: presets bar, 16‑colour palette, width slider, pressure.
  v0.14: ballpoint, fountain (45° nib), pencil (grain), brush (pressure +
  speed + tapers), felt‑tip, marker; custom colours; all identical live,
  committed and in the PDF.)*
- [x] **7. Eraser upgrades** — area/box eraser, erase‑by‑color, clear page.
  *(v0.15: hold the pen's side button, or use its eraser end, to erase;
  release to return to the previous tool. v0.17: stroke / area (loop) /
  box modes, "only erase this colour" filter for every mode, clear page
  (all or one colour) with confirmation, one undo step per swipe.
  v0.37: partial eraser — cuts strokes where it rubs, three sizes, one
  undo step per swipe. v0.46: scribble to erase with the pen — scratch
  out ink side to side to erase whole strokes or just the ink under it;
  v0.46.1: off by default, no longer fires on fast handwriting.)*
- [x] **8. Lasso upgrades** — copy/paste **across pages**, cut, change color,
  z‑order (front/back), non‑uniform resize, rotate with angle snap.
  *(v0.27: the lasso selects text boxes too. v0.28: copy / cut / paste on
  any page or notebook, colour, front / back, Ctrl/⌘+C/X/V. v0.29: side
  handles stretch one way; rotation snaps to 15° steps and shows the angle.)*
- [x] **9. Shape recognition** — draw a rough shape, snap it to a clean one.
  *(v0.29: draw with the pen or highlighter and rest the pen at the end:
  lines (snapped to 0/45/90°), arrows, boxes, circles/ellipses, triangles
  and four-sided shapes become clean ones; undo once brings the hand-drawn
  stroke back. Setting: “Hold to make a clean shape”.)*
- [x] **10. Ruler / straight‑edge** + snapping to existing strokes & angles.
  *(v0.33: rail **Ruler**: a see-through 18 cm ruler (mm/cm marks); finger
  to move, two fingers or the round handle to turn, 15° clicks with the angle
  shown; pen / highlighter strokes that start on it or beside a long edge are
  drawn exactly on that edge; kept out of the InkPages Pen quick line. Shapes
  already snap to the grid and to 45°; possible later: shape endpoints
  snapping to existing strokes.)*
- [x] **11. Layers** — per‑page layers with show/hide/lock/reorder.
  *(v0.22: Layers panel on the rail; add, pick, hide, lock, rename, move,
  merge down, delete with undo; eraser and lasso stay on the current layer;
  hidden layers skipped in thumbnails and export.)*
- [x] **11b. Lined areas** — drag a box on any page (PDF pages too) and add
  lines / a grid inside it, on this page, all pages or a range. *(v0.22)*

### Objects & media
- [x] **12. Insert images** — from file (and camera where available); move,
  resize, crop. *(v0.8: insert from file, move, resize. v0.34: crop
  (non-destructive: the vault file is untouched, re-crop or "Whole picture"
  any time; same in thumbnails and PDF export) and Insert → Take a photo
  (camera; saved scaled to 2000 px JPEG).)*
- ~~**13. Audio notes**~~ — dropped (Dec 2026).
- [x] **14. Tables.** *(v0.34: Insert → Table… (size grid up to 8 × 8);
  type in cells, Tab / Shift+Tab, Tab in the last cell adds a row; rows grow
  with wrapped text; + / − row and column, heading row, move, drag column
  borders, delete, all undoable; ink goes over it; in thumbnails, the PDF
  export (as real text) and the index note (Markdown tables).)*
- [x] **15. Links & bookmarks** — internal links between pages, page bookmarks.
  *(Links to vault notes/URLs shipped in v0.8. v0.13: link handwriting
  selections, typed words and pages to notes, URLs or other pages, which feeds
  backlinks/graph through the index note. v0.35: bookmarks — footer button,
  ribbon on the page, marks under the slider, Pages → Bookmarks tab,
  next/previous commands, index note section, PDF outline.)*

### Text & recognition
- [x] **16. Handwriting OCR** — recognize a page or a lasso selection to text;
  search handwriting across notebooks. *(v0.35: online (Google Input Tools,
  asks first); strokes cut into lines and read a few at a time; lasso → Aa
  Text (copy / add as text box / replace); page and whole-notebook reading
  kept with the page and re-read only when its strokes change; optional
  "Keep handwriting searchable"; Pages → Search tab; index note
  "Handwriting" section = Obsidian search across notebooks. v0.47: lasso
  → Aa Text can also add the text to the notebook's note, with a link
  back to the page. v0.47.1: Google's renamed input method. v0.48:
  MyScript Cloud as a second recognizer (user's own keys, whole block per
  request). Offline recognition still open (idea: ML Kit Digital Ink in
  InkPages Pen).)*
- [x] **17. Text box styling** — bold/italic, alignment, line spacing,
  background highlight. *(v0.35: per box: B, I, Aa → align, spacing,
  highlight colour, serif/sans; undoable; same in thumbnails and PDF (PDF
  fonts: Times / Helvetica families; non-Latin characters become "?").)*

### Canvas & navigation
- [~] **18. Infinite / expandable canvas** and vertical scroll (continuous)
  mode, in addition to paginated. *(v0.32: continuous scrolling — all pages
  in one column, only the current page and its neighbours built. Remaining:
  expandable canvas.)* *(v0.18: scroll lock — vertical‑only
  scrolling that rolls into the next/previous page at the same zoom — and a
  two‑page side‑by‑side spread in landscape. Remaining: expandable canvas,
  true continuous multi‑page scrolling.)*
  *(v0.30: scrolling past the end of a page turns to the next / previous
  page in any mode; notebooks reopen on their last page.)*

### Documents & export
- [x] **19. Export options** — PNG per page, plain‑text export, export a single
  page or a selection, OS share sheet. *(v0.36: this page / a page range as
  PDF; PNG of a page, of every page into a folder, or of a lasso selection;
  the text as Markdown (text boxes, tables, recognised handwriting); share
  sheet on mobile, show in folder on a computer.)*
- [x] **20. Split view** — PDF (or reference) beside the note. *(v0.36: a
  pane inside the notebook, beside or below the page, resizable: the book
  following your page or browsed, another page of the notebook, a vault
  PDF, or a note; remembered per notebook; the pen never writes on it.)*

### Security & UI
- [ ] **21. Notebook lock** — optional password/lock.
- [ ] **22. Toolbar customization** — floating/movable toolbar, left/right‑hand
  layout, favorite‑tools bar, e‑ink refresh control.

### Quality
- [ ] **23. Device + performance pass** (see P1–P6 above) — real Boox testing, large‑stroke
  performance, autosave/robustness, gesture tuning. *(v0.16: low‑latency
  screen‑space ink layer, saves deferred until the pen is idle (no more
  whole‑notebook serialize on every pen‑up), rounded/thinned points, input
  isolated from Obsidian's gesture handlers, on‑screen latency stats.
  Measured on a BOOX since: see P1. Remaining: every refresh mode, with
  and without the InkPages Pen app — S1.)*

---

## Already shipped (v0.1 → v0.35)
- [x] v0.6 custom ruling + template gallery; v0.7–0.9 BOOX‑style layout,
      low‑latency pen, device PDF import, Insert menu (links, images, date);
      v0.10 pen presets; v0.11 more templates + your own templates;
      v0.12 tagging of selections / text / pages, the index‑note structure
      (deep links `#p=` / `#c=` / `#page=`, snapshots, links section) and
      page setup; v0.13 links on selections / text / pages; v0.14 pen types
      and custom colours; v0.15 side‑button eraser;
      v0.16 writing‑latency pass; v0.17 eraser modes; v0.18 two‑page spread
      in landscape + scroll lock; v0.19 partial redraws for eraser and
      selection, page/desk contrast; v0.20 lines per page; v0.21 pages panel
      (thumbnails, PDF outline, tags); v0.22 lined areas, layers, draw
      ahead of the pen, dark-theme chrome, selection bar at any zoom;
      v0.23 faster page turns (page cache + idle pre-render); v0.23.1 PDFs
      render again after closing and reopening a notebook (each open used to
      leave a pdf.js worker holding the whole PDF in memory).
      v0.24 PDF ink round trip with BOOX NeoReader / Acrobat / Xodo:
      export strokes as editable PDF ink annotations, import a PDF's ink,
      highlights, shapes and typed notes as editable strokes (moved strokes
      come back moved, re-imports add nothing).
      v0.25 InkPages Pen: BOOX helper app (based on Boox Rapid Draw) that
      draws the stroke with BOOX's pen engine — only inside the page
      rectangles InkPages sends, with the current pen, never on menus,
      toolbars or other apps; InkPages skips its own live ink meanwhile.
      v0.26 quick-line tweaks: brush, width, darkness, hand-over time after
      pen-up and switch-off time (InkPages Pen 0.2.0).
      v0.26.1 typing with the soft keyboard: no blank band between the
      footer and the keyboard (editor pinned to the visible area); release
      zips carry the version in their name.
      v0.27 the lasso selects text boxes and link chips along with
      strokes (move, resize, rotate, duplicate, delete, tag, link, undo).
      InkPages Pen 0.3.0 learns the screen scale from pen touches (the
      quick line worked on only part of the page when Obsidian's pixel
      ratio didn't match the screen), never changes the drawing area
      mid-stroke, and the pen-up refresh of one stroke no longer cuts the
      next one short.
      v0.27.1 the PDF reader is built into main.js (a separate
      pdf.worker.js went missing on devices that get the plugin through
      Obsidian Sync / BRAT: "pdf.worker.js not found"); a damaged or
      cut-off PDF is repaired in memory with pdf-lib, a file that is still
      syncing is read again, and a file that isn't a PDF says so; a source
      PDF that can't be opened shows its error once, not once per page.
      v0.28 e‑ink polish D1–D6 (black chrome, no shadows, press feedback,
      48 px targets, bigger handles, page scrubber + ⋯ footer, pen settings
      as a bottom sheet, swipe to turn pages, rail on either side) and
      lasso copy / cut / paste across pages, colour, front / back.
      v0.29 lasso side handles + 15° rotation snap; hold the pen to make a
      clean shape. InkPages Pen 0.4.0 restarts BOOX's pen when the screen
      changes (quick line on only half the page); "Show where instant ink
      works".
      v0.30 PDF notebooks reopen on their last page; scrolling past a page
      turns it; lines on part of / the whole of a PDF page. Pen 0.5.0: the
      pen's side button erases on BOOX (asked of the app per stroke).
      v0.31 pick printed words of a PDF (hold, drag, or loop on any layer):
      Define (dictionary), Copy, Highlight; pages to the next chapter.
      v0.31.1–.4 Pen 0.6.x keeps finished strokes on screen until
      Obsidian's ink shows, and stays on through long strokes; PDF export of
      books no longer copies the fonts for every page (165 MB → book size);
      # Tag and 🔗 Link for picked PDF words.
      v0.32 continuous scrolling; chapter counter "3/11" by the slider.
      v0.33 ruler / straight-edge; page thumbnails kept between sessions.
      v0.34 crop pictures; Insert → Take a photo; tables. Audio notes
      (step 13) dropped.
      v0.35 bookmarks (+ PDF outline); handwriting to text + search;
      text box styling.
- [x] `.ink` notebooks; custom editor view; e‑ink‑optimized flat UI.
- [x] Add / insert / duplicate / reorder / **remove** pages.
- [x] Built‑in templates: blank, lined, narrow, grid, dots, Cornell, music.
- [x] Import a PDF and write on it; export/flatten a merged PDF.
- [x] Pressure pen, highlighter, stroke eraser (perfect‑freehand).
- [x] Shapes (line/rect/ellipse/arrow) with grid + 45° **snapping**.
- [x] Lasso select: move, **resize, rotate**, duplicate, delete.
- [x] Finger **pinch‑zoom & pan**; saved **views (★)**; palm rejection.
- [x] Handwritten **tags & properties** → native Obsidian metadata.
- [x] **Pages panel** (v0.21, replaces the overview): rendered thumbnails,
      PDF outline, tags; per-page title / insert / duplicate / move / delete.
- [x] **Bible reference recognition** → insert verses (ESV/NLT/WEB via API; NIV
      via licensed API.Bible). No copyrighted text bundled. *(v0.45: reviewed
      against the live services: parser rewritten, NLT/ESV text cleaned,
      NLT via API.Bible after api.nlt.to closes on 1 Jan 2027.)*
- [x] **Typed text boxes** on the page; scripture inserted into a text box.
