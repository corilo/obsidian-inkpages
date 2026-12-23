// esbuild plugin for pdf.js:
// - `import src from "inkpages-pdf-worker"` gives the pdf.js worker's source
//   as a string, so it is built into main.js. (As a separate file it went
//   missing on devices that get the plugin through Obsidian Sync or BRAT,
//   which only copy main.js / manifest.json / styles.css.)
// - code pdf.js has for Node.js, for loading scripts and for running text as
//   code is taken out of the bundle. InkPages never needs it and a plugin
//   shouldn't ship it. The files in node_modules stay as published.
import esbuild from "esbuild";
import { readFile } from "fs/promises";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = "4.10.38";
const WORKER = join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs");

const NOT_NODE = [/^const isNodeJS = .*;$/m, "const isNodeJS = false;"];
// core-js: only used under Node.js, to load its own modules
const NO_BUILTINS = [/^module\.exports = function \(name\) \{\n {2}if \(IS_NODE\) \{\n[\s\S]*?\n {2}\}\n\};\n/m, "module.exports = function () {};\n"];
// core-js: finds the global object where nothing else does
const NO_GLOBAL_FUNCTION = [" || Function('return this')()", ""];
const NO_EVAL = [/^function isEvalSupported\(\) \{\n[\s\S]*?\n\}\n/m, "function isEvalSupported() {\n  return false;\n}\n"];
// one of pdf.js's own source files inside the bundle
const file = (path, put) => [new RegExp(`^;// \\./src/${path.replace(/[./]/g, "\\$&")}\\n[\\s\\S]*?(?=^;// \\./src/)`, "m"), put];

const LIB_EDITS = [
  NOT_NODE,
  NO_BUILTINS,
  NO_GLOBAL_FUNCTION,
  NO_EVAL,
  // reading files with Node.js
  file("display/node_utils.js", "const NodeCanvasFactory = null, NodeCMapReaderFactory = null, NodeFilterFactory = null, NodeStandardFontDataFactory = null;\n"),
  file("display/node_stream.js", "const PDFNodeStream = null;\n"),
  // The worker comes from main.js itself (a blob of this page), so it is never
  // on another origin, and it is built as a classic script: older Android
  // WebViews (Boox) start those more reliably than module workers.
  [/ {6}if \(!PDFWorker\._isSameOrigin\(window\.location\.href, workerSrc\)\) \{\n.*\n {6}\}\n/, ""],
  [/ {4}this\._createCDNWrapper = url => \{\n[\s\S]*?\n {4}\};\n/, ""],
  ['new Worker(workerSrc, {\n        type: "module"\n      })', "new Worker(workerSrc)"],
  // no worker: pdf.js would load the file as a script. There is no such file.
  [
    "const worker = await import(/*webpackIgnore: true*/this.workerSrc);\n      return worker.WorkerMessageHandler;",
    'throw new Error("the PDF reader\'s background worker could not start on this device");',
  ],
  // structuredClone is missing before Chrome 98; this is an image's data
  ["this.commonObjs.resolve(id, structuredClone(data));", "this.commonObjs.resolve(id, copyImageData(data));"],
];
const LIB_EXTRA = `
// An image used on several pages: its own copy, as structuredClone makes.
// (ImageBitmap can't be copied without waiting; both may show the same one.)
function copyImageData(data) {
  if (typeof structuredClone === "function") return structuredClone(data);
  const copy = { ...data };
  if (ArrayBuffer.isView(copy.data)) copy.data = copy.data.slice();
  return copy;
}
`;
const WORKER_EDITS = [
  NOT_NODE,
  NO_BUILTINS,
  NO_GLOBAL_FUNCTION,
  NO_EVAL,
  // an optional speed-up, already off (isEvalSupported: false)
  [/^ {4}if \(isEvalSupported && FeatureTest\.isEvalSupported\) \{\n[\s\S]*?\n {4}\}\n/m, ""],
];
// Array.prototype.at is missing before Chrome 92, and pdf.js 4 no longer
// brings its own. Only inside the worker, where nothing else runs.
const WORKER_EXTRA = `
for (const C of [Array, String, Object.getPrototypeOf(Uint8Array)]) {
  if (!C.prototype.at) {
    Object.defineProperty(C.prototype, "at", {
      configurable: true,
      writable: true,
      value: function (i) {
        const n = Math.trunc(i) || 0;
        return this[n < 0 ? this.length + n : n];
      },
    });
  }
}
`;

// Each edit must match exactly once: another pdf.js version has to be looked
// at again rather than built half-edited.
function edit(source, edits, name) {
  if (!source.includes(`"${VERSION}"`)) throw new Error(`${name}: expected pdf.js ${VERSION} (npm ci?)`);
  for (const [find, put] of edits) {
    const n = typeof find === "string" ? source.split(find).length - 1 : (source.match(new RegExp(find.source, find.flags + "g")) || []).length;
    if (n !== 1) throw new Error(`${name}: expected one match, found ${n}, for ${String(find).slice(0, 90)}`);
    source = source.replace(find, () => put);
  }
  return source;
}

export const pdfWorkerPlugin = {
  name: "inkpages-pdf-worker",
  setup(build) {
    build.onResolve({ filter: /^inkpages-pdf-worker$/ }, () => ({ path: WORKER, namespace: "inkpages-pdf-worker" }));
    build.onLoad({ filter: /.*/, namespace: "inkpages-pdf-worker" }, async (a) => {
      const r = await esbuild.build({
        stdin: { contents: WORKER_EXTRA + edit(await readFile(a.path, "utf8"), WORKER_EDITS, "pdf.worker.mjs"), loader: "js" },
        bundle: true,
        write: false,
        format: "iife",
        target: build.initialOptions.target,
        minify: true,
        legalComments: "none",
        logLevel: "warning",
      });
      return { contents: `/* pdf.js ${VERSION} (Apache-2.0), changed for InkPages: see scripts/pdf-worker-plugin.mjs */\n${r.outputFiles[0].text}`, loader: "text" };
    });
    build.onLoad({ filter: /pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/ }, async (a) => ({
      contents: edit(await readFile(a.path, "utf8"), LIB_EDITS, "pdf.mjs") + LIB_EXTRA,
      loader: "js",
    }));
  },
};
