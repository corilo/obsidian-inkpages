// esbuild plugin: `import src from "inkpages-pdf-worker"` gives the pdf.js
// worker's source as a string, so it is built into main.js. (It used to be a
// separate pdf.worker.js next to main.js, but Obsidian Sync and BRAT only copy
// main.js / manifest.json / styles.css, so it went missing or out of date on
// other devices: "pdf.worker.js not found".)
import { readFile } from "fs/promises";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.js",
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.js",
];

export const pdfWorkerPlugin = {
  name: "inkpages-pdf-worker",
  setup(build) {
    build.onResolve({ filter: /^inkpages-pdf-worker$/ }, () => {
      const f = candidates.map((c) => join(root, c)).find((p) => existsSync(p));
      if (!f) return { errors: [{ text: "pdf.js worker not found in node_modules/pdfjs-dist (npm install?)" }] };
      return { path: f, namespace: "inkpages-pdf-worker" };
    });
    build.onLoad({ filter: /.*/, namespace: "inkpages-pdf-worker" }, async (a) => ({
      contents: await readFile(a.path, "utf8"),
      loader: "text",
    }));
  },
};
