// Copies the pdf.js worker into the plugin folder so it can be loaded at
// runtime as a classic Web Worker (works in Obsidian mobile / Android WebView).
import { copyFileSync, existsSync, mkdirSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const candidates = [
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.js",
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.js",
  "node_modules/pdfjs-dist/build/pdf.worker.min.js",
];

let src = null;
for (const c of candidates) {
  const p = join(root, c);
  if (existsSync(p)) {
    src = p;
    break;
  }
}

if (!src) {
  console.error("[copy-assets] Could not find pdf.worker file in pdfjs-dist. Did you run npm install?");
  process.exit(1);
}

const dest = join(root, "pdf.worker.js");
copyFileSync(src, dest);
console.log(`[copy-assets] Copied ${src} -> ${dest}`);
