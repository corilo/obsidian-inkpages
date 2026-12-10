import { App, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { parseNotebook, serializeNotebook } from "./model";

// One folder per PDF notebook: the PDF, its .ink notebook, the index note
// (.md, which follows the notebook on its own) and exports, together in a
// folder named after the PDF. Files are moved with Obsidian's fileManager,
// so links to them keep working; nothing is ever overwritten.

const parentOf = (f: TFile) => (f.parent && f.parent.path !== "/" ? f.parent.path : "");
const join = (dir: string, name: string) => normalizePath(dir ? `${dir}/${name}` : name);

// A new, empty folder at `path`, or "path 2", "path 3"… when that name is
// taken (an existing empty folder is used as is). Returns its path.
export async function newFolder(app: App, path: string): Promise<string> {
  let p = normalizePath(path);
  for (let n = 2; ; n++) {
    const ex = app.vault.getAbstractFileByPath(p);
    if (!ex) break;
    if (ex instanceof TFolder && ex.children.length === 0) return p;
    p = normalizePath(`${path} ${n}`);
  }
  await app.vault.createFolder(p);
  return p;
}

// Put a vault PDF in a folder of its own named after it, next to where it
// is, unless it is in one already. Returns the folder it was moved to.
export async function intoOwnFolder(app: App, pdf: TFile): Promise<string | null> {
  if (pdf.parent && pdf.parent.name === pdf.basename) return null;
  const want = join(parentOf(pdf), pdf.basename);
  const ex = app.vault.getAbstractFileByPath(want);
  // a folder of that name already there: use it, unless it has a file of the same name
  const dir =
    ex instanceof TFolder && !app.vault.getAbstractFileByPath(join(want, pdf.name)) ? want : await newFolder(app, want);
  await app.fileManager.renameFile(pdf, join(dir, pdf.name));
  return dir;
}

// A PDF moved: closed notebooks made from it point at its new place (open
// ones are updated by their view, listed in `skip`).
export async function retargetNotebooks(app: App, oldPath: string, newPath: string, skip: Set<string>): Promise<number> {
  const needle = JSON.stringify(oldPath).slice(1, -1);
  let n = 0;
  for (const f of app.vault.getFiles()) {
    if (f.extension !== "ink" || skip.has(f.path)) continue;
    try {
      const text = await app.vault.cachedRead(f);
      if (!text.includes(needle)) continue;
      const nb = parseNotebook(text);
      if (!nb.source || nb.source.path !== oldPath) continue;
      nb.source.path = newPath;
      await app.vault.modify(f, serializeNotebook(nb));
      n++;
    } catch (e) {
      console.error("InkPages: could not update", f.path, "for the moved PDF", e);
    }
  }
  return n;
}

// An older notebook: it, its PDF and its exports into one folder (named
// after the PDF, next to the notebook). The index note follows the notebook.
export async function tidyNotebook(app: App, ink: TFile, srcPath?: string): Promise<{ dir: string; moved: number }> {
  const src = srcPath ? app.vault.getAbstractFileByPath(srcPath) : null;
  const pdf = src instanceof TFile ? src : null;
  const name = pdf ? pdf.basename : ink.basename.replace(/ \(notes\)$/, "");
  const here = parentOf(ink);
  let dir: string;
  if (ink.parent && ink.parent.name === name) dir = here;
  else {
    const want = join(here, name);
    dir = app.vault.getAbstractFileByPath(want) instanceof TFolder ? want : await newFolder(app, want);
  }
  const moves: [TAbstractFile, string][] = [];
  if (pdf && parentOf(pdf) !== dir) moves.push([pdf, join(dir, pdf.name)]);
  if (here !== dir) {
    // its exports: "<notebook> (export).pdf", "(ink 2)", "(export p. 3)",
    // "(text).md", "(p. 4).png", "(selection p. 2).png", and "(png)" folders
    const esc = ink.basename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exp = new RegExp(`^${esc} \\((export|ink|text|p\\.|selection)[^)]*\\)\\.(pdf|md|png)$`);
    const pngDir = new RegExp(`^${esc} \\(png( \\d+)?\\)$`);
    for (const c of ink.parent ? ink.parent.children : [])
      if ((c instanceof TFile && exp.test(c.name)) || (c instanceof TFolder && pngDir.test(c.name)))
        moves.push([c, join(dir, c.name)]);
    moves.push([ink, join(dir, ink.name)]);
  }
  let moved = 0;
  for (const [f, to] of moves) {
    if (app.vault.getAbstractFileByPath(to)) continue; // never overwrite
    try {
      await app.fileManager.renameFile(f, to);
      moved++;
    } catch (e) {
      console.error("InkPages: could not move", f.path, e);
    }
  }
  return { dir, moved };
}
