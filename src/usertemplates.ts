// "Import your own template": a page background made from the user's image,
// or from one page of a PDF (rendered once to a PNG). Templates live in the
// plugin settings (so every notebook can use them); the image files live in
// the vault under "InkPages templates/".

import { App, Modal, FuzzySuggestModal, Notice, TFile, normalizePath } from "obsidian";
import { Page, UserTemplate } from "./model";
import { drawPageTemplateToCanvas, drawPageAreas } from "./templates";
import { withTimeout, errText } from "./util";
import type InkPagesPlugin from "./main";

export function templateFolder(plugin: InkPagesPlugin): string {
  return normalizePath(`${plugin.settings.assetFolder || "InkPages"}/templates`);
}
const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

// ---- image loading (cached, blob URLs so canvases stay readable) ----------
const cache = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<HTMLImageElement | null>>();

export function cachedVaultImage(path: string): HTMLImageElement | null {
  return cache.get(normalizePath(path)) || null;
}

export function loadVaultImage(app: App, path: string): Promise<HTMLImageElement | null> {
  const key = normalizePath(path);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const inflight = pending.get(key);
  if (inflight !== undefined) return inflight;
  const pr = (async () => {
    try {
      if (!(await app.vault.adapter.exists(key))) return null;
      const bytes = await app.vault.adapter.readBinary(key);
      const ext = key.split(".").pop()?.toLowerCase() || "png";
      const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      const img = await new Promise<HTMLImageElement | null>((res) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => res(null);
        im.src = url;
      });
      if (img) cache.set(key, img);
      return img;
    } catch (e) {
      console.error("InkPages: could not load template image", key, e);
      return null;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, pr);
  return pr;
}

// Draw a template page's background (ruling, or the user's image). Returns
// false if an image is needed but not loaded yet (caller may load + redraw).
export function drawPageBackground(ctx: CanvasRenderingContext2D, page: Page): boolean {
  if (page.template === "image") {
    ctx.save();
    ctx.fillStyle = page.bgColor || "#ffffff";
    ctx.fillRect(0, 0, page.w, page.h);
    const img = page.bgImage ? cachedVaultImage(page.bgImage) : null;
    if (img) ctx.drawImage(img, 0, 0, page.w, page.h);
    ctx.restore();
    drawPageAreas(ctx, page);
    return !!img || !page.bgImage;
  }
  drawPageTemplateToCanvas(ctx, page);
  return true;
}

// ---- import -----------------------------------------------------------------
function safeName(s: string) {
  return (s || "template").replace(/[\\/:*?"<>|#^[\]]/g, "_").trim() || "template";
}

async function uniquePath(app: App, base: string, ext: string) {
  let p = normalizePath(`${base}.${ext}`);
  let n = 2;
  while (await app.vault.adapter.exists(p)) p = normalizePath(`${base} ${n++}.${ext}`);
  return p;
}

async function ensureFolder(app: App, folder: string) {
  const parts = folder.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const sub = parts.slice(0, i).join("/");
    if (!(await app.vault.adapter.exists(sub))) {
      try {
        await app.vault.createFolder(sub);
      } catch {
        /* created concurrently */
      }
    }
  }
}

async function canvasToPng(c: HTMLCanvasElement): Promise<ArrayBuffer> {
  const b = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
  if (!b) throw new Error("could not encode PNG");
  return b.arrayBuffer();
}

async function decode(bytes: ArrayBuffer, mime: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    return await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error("this image format can't be read on this device"));
      im.src = url;
    });
  } finally {
    // keep the URL alive until decoded; the element holds the pixels after
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// Store image bytes as a template (re-encoded to PNG unless PNG/JPEG, since
// the PDF exporter can only embed those).
async function saveImageTemplate(
  plugin: InkPagesPlugin,
  name: string,
  bytes: ArrayBuffer,
  ext: string
): Promise<UserTemplate> {
  const app = plugin.app;
  ext = ext.toLowerCase();
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext || "png"}`;
  const img = await decode(bytes, mime);
  let out = bytes;
  if (ext !== "png" && ext !== "jpg" && ext !== "jpeg") {
    const c = createEl("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    out = await canvasToPng(c);
    ext = "png";
  }
  const folder = templateFolder(plugin);
  await ensureFolder(app, folder);
  const path = await uniquePath(app, `${folder}/${safeName(name)}`, ext);
  await app.vault.createBinary(path, out);
  return addToLibrary(plugin, name, path, img.naturalWidth, img.naturalHeight);
}

async function addToLibrary(plugin: InkPagesPlugin, name: string, path: string, w: number, h: number) {
  const t: UserTemplate = {
    id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    path,
    w: w || 1240,
    h: h || 1754,
  };
  plugin.settings.userTemplates.push(t);
  await plugin.saveSettings();
  return t;
}

// Render one page of a PDF to a PNG template.
async function pdfPageTemplate(
  plugin: InkPagesPlugin,
  name: string,
  bytes: ArrayBuffer
): Promise<UserTemplate | null> {
  await plugin.ensurePdfReady();
  const { loadPdf, renderPdfPage } = await import("./pdfjs");
  const doc = await withTimeout(loadPdf(bytes), 60000, "opening the PDF timed out");
  let n = 1;
  if (doc.numPages > 1) {
    const picked = await askPageNumber(plugin.app, doc.numPages);
    if (picked == null) return null;
    n = picked;
  }
  const c = createEl("canvas");
  // 1.5x the page pixel width: crisp when zoomed, still light on memory
  await withTimeout(renderPdfPage(doc.doc, n, c, 1860), 30000, "rendering the PDF page timed out");
  const png = await canvasToPng(c);
  const folder = templateFolder(plugin);
  await ensureFolder(plugin.app, folder);
  const base = `${name} p${n}`;
  const path = await uniquePath(plugin.app, `${folder}/${safeName(base)}`, "png");
  await plugin.app.vault.createBinary(path, png);
  return addToLibrary(plugin, base, path, c.width, c.height);
}

// From the device: an image, or a PDF (then pick the page).
export function importTemplateFromDevice(plugin: InkPagesPlugin): Promise<UserTemplate | null> {
  return new Promise((resolve) => {
    const input = createEl("input");
    input.type = "file";
    input.accept = "image/*,application/pdf,.pdf";
    input.hide();
    input.addEventListener("change", () => void (async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return resolve(null);
      const progress = new Notice("Importing template…", 0);
      try {
        const bytes = await file.arrayBuffer();
        if (!bytes.byteLength) throw new Error("the picked file is empty (0 bytes)");
        const ext = (file.name.split(".").pop() || "").toLowerCase();
        const name = file.name.replace(/\.[^.]+$/, "") || "Template";
        const isPdf = ext === "pdf" || file.type === "application/pdf";
        const t = isPdf
          ? await pdfPageTemplate(plugin, name, bytes)
          : await saveImageTemplate(plugin, name, bytes, ext || file.type.split("/")[1] || "png");
        progress.hide();
        if (t) new Notice(`Template "${t.name}" added.`);
        resolve(t);
      } catch (e) {
        progress.hide();
        console.error("InkPages: template import failed", e);
        new Notice(`Could not import that template: ${errText(e)}`, 12000);
        resolve(null);
      }
    })());
    activeDocument.body.appendChild(input);
    input.click();
  });
}

// From a file already in the vault (image or PDF).
export function importTemplateFromVault(plugin: InkPagesPlugin): Promise<UserTemplate | null> {
  const files = plugin.app.vault
    .getFiles()
    .filter((f) => f.extension.toLowerCase() === "pdf" || IMAGE_EXT.includes(f.extension.toLowerCase()));
  if (!files.length) {
    new Notice("No images or PDFs in your vault yet.");
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    new FilePickModal(plugin.app, files, (f) => void (async () => {
      try {
        const ext = f.extension.toLowerCase();
        if (ext === "pdf") {
          const bytes = await plugin.app.vault.adapter.readBinary(f.path);
          resolve(await pdfPageTemplate(plugin, f.basename, bytes));
        } else if (ext === "png" || ext === "jpg" || ext === "jpeg") {
          // use the file in place, no copy
          const bytes = await plugin.app.vault.adapter.readBinary(f.path);
          const img = await decode(bytes, ext === "png" ? "image/png" : "image/jpeg");
          resolve(await addToLibrary(plugin, f.basename, f.path, img.naturalWidth, img.naturalHeight));
        } else {
          const bytes = await plugin.app.vault.adapter.readBinary(f.path);
          resolve(await saveImageTemplate(plugin, f.basename, bytes, ext));
        }
      } catch (e) {
        new Notice(`Could not use that file as a template: ${errText(e)}`, 12000);
        resolve(null);
      }
    })()).open();
  });
}

class FilePickModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private files: TFile[], private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder("Image or PDF to use as a template…");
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

function askPageNumber(app: App, max: number): Promise<number | null> {
  return new Promise((resolve) => {
    let done = false;
    const m = new Modal(app);
    m.titleEl.setText("Which page should be the template?");
    const row = m.contentEl.createDiv({ cls: "ip-pagepick" });
    row.createSpan({ text: `Page (1–${max}): ` });
    const input = row.createEl("input", { type: "number" });
    input.min = "1";
    input.max = String(max);
    input.value = "1";
    const ok = m.contentEl.createEl("button", { text: "Use this page", cls: "mod-cta" });
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      resolve(v);
      m.close();
    };
    ok.onclick = () => {
      const n = Math.round(Number(input.value));
      if (!(n >= 1 && n <= max)) {
        new Notice(`Enter a page between 1 and ${max}.`);
        return;
      }
      finish(n);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") ok.click();
    };
    m.onClose = () => finish(null);
    m.open();
    window.setTimeout(() => input.focus(), 50);
  });
}
