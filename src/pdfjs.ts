// Thin wrapper around pdf.js for rendering imported PDF pages to a canvas.
// The worker is loaded from the plugin folder as a classic Web Worker blob,
// which is the approach that works reliably on Obsidian mobile / Android.

import { App, normalizePath } from "obsidian";
// Use the "legacy" build: it is a classic (UMD) script, so its worker can run
// as a classic Web Worker — important for the Android WebView on Boox.
// eslint-disable-next-line @typescript-eslint/no-var-requires
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.js";

const pdfjs: any = pdfjsLib as any;

let workerInitialised = false;
let workerInitError: string | null = null;

export async function initPdfWorker(app: App, manifestDir: string | undefined) {
  if (workerInitialised) return;
  if (!manifestDir) {
    throw new Error("Plugin directory unknown; cannot load the PDF worker.");
  }
  const path = normalizePath(`${manifestDir}/pdf.worker.js`);
  const exists = await app.vault.adapter.exists(path);
  if (!exists) {
    workerInitError = `pdf.worker.js not found at ${path}`;
    throw new Error(workerInitError);
  }
  const code = await app.vault.adapter.read(path);
  const blob = new Blob([code], { type: "application/javascript" });
  pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
  workerInitialised = true;
}

export interface LoadedPdf {
  doc: any;
  numPages: number;
}

export async function loadPdf(bytes: ArrayBuffer): Promise<LoadedPdf> {
  // pdf.js detaches the buffer, so hand it a copy.
  const data = bytes.slice(0);
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    // Older Android WebViews (common on Boox) can produce blank pages when
    // pdf.js decodes images via OffscreenCanvas; decode on the main path.
    isOffscreenCanvasSupported: false,
  });
  const doc = await task.promise;
  return { doc, numPages: doc.numPages };
}

export interface RenderedPageInfo {
  width: number; // rendered canvas pixel width
  height: number; // rendered canvas pixel height
  pdfWidth: number; // intrinsic page width in PDF points
  pdfHeight: number; // intrinsic page height in PDF points
}

export async function renderPdfPage(
  doc: any,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetWidth: number,
  annotations = true
): Promise<RenderedPageInfo> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = targetWidth / base.width;
  const viewport = page.getViewport({ scale });
  const width = Math.floor(viewport.width);
  const height = Math.floor(viewport.height);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: false })!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  await page.render({
    canvasContext: ctx,
    viewport,
    // AnnotationMode.ENABLE (1) draws the PDF's annotations, DISABLE (0) not
    annotationMode: annotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
  }).promise;
  return { width, height, pdfWidth: base.width, pdfHeight: base.height };
}

export async function getPageSize(
  doc: any,
  pageNumber: number
): Promise<{ pdfWidth: number; pdfHeight: number }> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  return { pdfWidth: base.width, pdfHeight: base.height };
}
