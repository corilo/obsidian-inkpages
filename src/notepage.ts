// A handwritten page from a Markdown note (v0.39): the command "Insert a
// handwritten page here" adds a page to the note's notebook, puts its embed at
// the cursor and opens the page to write on. The embed shows what you write.
//
// Which notebook: by default one per note, next to it ("Meeting
// (handwriting).ink" for "Meeting.md"); or a single notebook for every note
// (Settings → InkPages → Notebook for pages made in notes).
import { App, Editor, Notice, TFile, normalizePath } from "obsidian";
import { Notebook, PageSize, TemplateId, emptyNotebook, newTemplatePage, parseNotebook, serializeNotebook } from "./model";

export interface NotePageOpts {
  pageSize: PageSize;
  template: TemplateId;
  // a notebook path for every note; empty: one notebook per note
  single: string;
}

export function notebookPathFor(note: TFile, single: string): string {
  const s = single.trim();
  if (s) return normalizePath(s.endsWith(".ink") ? s : s + ".ink");
  const dir = note.parent && note.parent.path !== "/" ? note.parent.path + "/" : "";
  return normalizePath(`${dir}${note.basename} (handwriting).ink`);
}

// An open notebook view can add the page itself (its unsaved state wins over
// the file); otherwise the file is changed directly.
export interface OpenNotebook {
  addPageForNote(): Promise<string>;
}

export async function addNotePage(
  app: App,
  note: TFile,
  opts: NotePageOpts,
  openView: (path: string) => OpenNotebook | null
): Promise<{ path: string; pageId: string; created: boolean }> {
  const path = notebookPathFor(note, opts.single);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) {
    const v = openView(path);
    if (v) return { path, pageId: await v.addPageForNote(), created: false };
    let pageId = "";
    const add = (data: string) => {
      const nb: Notebook = parseNotebook(data);
      const pg = newTemplatePage(nb.defaultTemplate || opts.template, nb.pageSize || opts.pageSize, nb.defaultRule ? { ...nb.defaultRule } : undefined, {
        orientation: nb.orientation,
        bgColor: nb.defaultBgColor,
      });
      nb.pages.push(pg);
      pageId = pg.id;
      return serializeNotebook(nb);
    };
    const vp = app.vault as any;
    if (typeof vp.process === "function") await vp.process(existing, add);
    else await app.vault.modify(existing, add(await app.vault.read(existing)));
    return { path, pageId, created: false };
  }
  const nb = emptyNotebook(opts.pageSize, opts.template);
  const dir = path.split("/").slice(0, -1).join("/");
  if (dir && !(await app.vault.adapter.exists(dir))) await app.vault.createFolder(dir);
  await app.vault.create(path, serializeNotebook(nb));
  return { path, pageId: nb.pages[0].id, created: true };
}

export async function insertNotePage(
  app: App,
  editor: Editor,
  note: TFile,
  opts: NotePageOpts,
  openView: (path: string) => OpenNotebook | null
) {
  let r: { path: string; pageId: string; created: boolean };
  try {
    r = await addNotePage(app, note, opts, openView);
  } catch (e) {
    new Notice("InkPages: could not add the page: " + (e instanceof Error ? e.message : String(e)));
    return;
  }
  const ink = app.vault.getAbstractFileByPath(r.path);
  const lt = ink instanceof TFile ? app.metadataCache.fileToLinktext(ink, note.path, false) : r.path;
  const cur = editor.getCursor();
  const line = editor.getLine(cur.line);
  const pre = line.trim() ? "\n" : "";
  editor.replaceSelection(`${pre}![[${lt}#p=${r.pageId}]]\n`);
  // open the new page, ready to write: in the pane that already shows this
  // notebook if there is one, otherwise beside the note
  const shown = app.workspace
    .getLeavesOfType("inkpages-view")
    .find((l) => (l.view as any).file?.path === r.path);
  if (shown) {
    app.workspace.setActiveLeaf(shown, { focus: true });
    shown.view.setEphemeralState({ subpath: `#p=${r.pageId}` });
    return;
  }
  await app.workspace.openLinkText(`${r.path}#p=${r.pageId}`, note.path, "split");
}
