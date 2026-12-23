// Thin wrapper around pdf.js for rendering imported PDF pages to a canvas.
// The worker runs as a classic Web Worker from a blob, which is the approach
// that works reliably on Obsidian mobile / Android. Its source is built into
// main.js (v0.27.1): as a separate pdf.worker.js it went missing on devices
// that get the plugin through Obsidian Sync or BRAT.

import { App } from "obsidian";
import workerSource from "inkpages-pdf-worker";
import { PDFDocument } from "pdf-lib";
// The "legacy" build: made for older browsers, which matters for the Android
// WebView on Boox. The build (scripts/pdf-worker-plugin.mjs) turns its worker
// into a classic script.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { errText } from "./util";

export type PdfDoc = PDFDocumentProxy;

let workerInitialised = false;
let workerInitError: string | null = null;

// (app and manifestDir are no longer needed; kept so callers don't change)
export async function initPdfWorker(_app?: App, _manifestDir?: string) {
  if (workerInitialised) return;
  if (workerInitError) throw new Error(workerInitError);
  try {
    const blob = new Blob([workerSource], { type: "application/javascript" });
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
    workerInitialised = true;
  } catch (e) {
    workerInitError = `could not start the PDF reader: ${errText(e)}`;
    throw new Error(workerInitError, { cause: e });
  }
}

export interface LoadedPdf {
  doc: PdfDoc;
  numPages: number;
  // the PDF was damaged and was rebuilt (in memory) before opening
  repaired?: boolean;
}

// What is wrong with these bytes, in words, if it can be seen without
// parsing: not a PDF at all, or cut off (still copying / syncing).
export function pdfBytesProblem(bytes: ArrayBuffer): string | null {
  const u = new Uint8Array(bytes);
  if (!u.length) return "the file is empty (0 bytes)";
  const text = (a: Uint8Array) => {
    let s = "";
    for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return s;
  };
  const head = text(u.subarray(0, Math.min(1024, u.length)));
  if (!head.includes("%PDF-")) {
    const t = head.replace(/^[\s\ufeff]+/, "").slice(0, 16).toLowerCase();
    const what =
      t.startsWith("<!doctype") || t.startsWith("<html")
        ? "a web page — a cloud placeholder or a download error page?"
        : t.startsWith("pk")
        ? "a ZIP file"
        : t.startsWith("{") || t.startsWith("[")
        ? "a JSON file"
        : "something else";
    return `this file is not a PDF (it looks like ${what})`;
  }
  const tail = text(u.subarray(Math.max(0, u.length - 2048)));
  if (!tail.includes("%%EOF"))
    return "the file looks cut off (no end-of-file marker) — it may still be copying or syncing";
  return null;
}

function isStructureError(e: unknown) {
  const name = e instanceof Error ? e.name : "";
  const msg = e instanceof Error ? e.message : errText(e);
  return /InvalidPDF|FormatError|XRef|MissingPDF/i.test(name) || /Invalid PDF|xref|startxref|bad XRef/i.test(msg);
}

export async function loadPdf(bytes: ArrayBuffer): Promise<LoadedPdf> {
  try {
    return await openPdf(bytes);
  } catch (e) {
    if (!isStructureError(e)) throw e;
    // A damaged cross-reference table (common after an incomplete save by
    // another app): pdf-lib reads the objects one by one and writes a
    // clean copy, which pdf.js can open. Nothing is written to the vault.
    const problem = pdfBytesProblem(bytes);
    if (!problem || /cut off/.test(problem)) {
      try {
        const fixed = await PDFDocument.load(bytes.slice(0), {
          ignoreEncryption: true,
          throwOnInvalidObject: false,
          updateMetadata: false,
        });
        const out = await fixed.save({ useObjectStreams: false });
        const r = await openPdf(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer);
        return { ...r, repaired: true };
      } catch {
        /* fall through to the original error */
      }
    }
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : errText(e);
    throw new Error(problem ? `${msg} — ${problem}` : msg, { cause: e });
  }
}

async function openPdf(bytes: ArrayBuffer): Promise<LoadedPdf> {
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
  doc: PdfDoc,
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
  const ctx = canvas.getContext("2d", { willReadFrequently: false });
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

// Render only part of a page: `r` (x0, y0, x1, y1) in the pixels of a page
// rendered `pageW` wide, at `k` canvas pixels per page pixel. For sharp PDF
// text when zoomed in: the whole page at that resolution would be huge.
export async function renderPdfRegion(
  doc: PdfDoc,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  pageW: number,
  r: [number, number, number, number],
  k: number,
  annotations = true
): Promise<void> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (pageW / base.width) * k });
  canvas.width = Math.max(1, Math.round((r[2] - r[0]) * k));
  canvas.height = Math.max(1, Math.round((r[3] - r[1]) * k));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    canvasContext: ctx,
    viewport,
    transform: [1, 0, 0, 1, -r[0] * k, -r[1] * k],
    annotationMode: annotations ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE,
  }).promise;
}

export async function getPageSize(
  doc: PdfDoc,
  pageNumber: number
): Promise<{ pdfWidth: number; pdfHeight: number }> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  return { pdfWidth: base.width, pdfHeight: base.height };
}
