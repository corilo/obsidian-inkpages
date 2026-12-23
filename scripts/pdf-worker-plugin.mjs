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
];

// Code in pdf.js that turns text into running code or adds <script> elements.
// InkPages never needs it, and a plugin shouldn't ship it, so it is taken out
// of the bundle here (the files in node_modules stay as published):
// - loadScript: loads the worker with a <script> element when a Web Worker
//   can't start. The worker is in main.js, so there is no file to load; pdf.js
//   now reports the problem instead.
// - eval("require"): only for Node.js.
// - new Function: an optional speed-up, already off (isEvalSupported: false).
// - Function("return this"): finds the global object where nothing else does.
const REMOVED = "removed from this build by InkPages";
const LIB_EDITS = [
  [/^function loadScript\(src\) \{\n[\s\S]*?\n\}\n/m, ""],
  [/^exports\.loadScript = loadScript;\n/m, ""],
  [/^Object\.defineProperty\(exports, "loadScript", \(\{\n[\s\S]*?\n\}\)\);\n/m, ""],
  [
    "await (0, _display_utils.loadScript)(this.workerSrc);\n      return window.pdfjsWorker.WorkerMessageHandler;",
    'throw new Error("the PDF reader\'s background worker could not start on this device");',
  ],
  [/ +if \(_util\.isNodeJS && typeof require === "function"\) \{\n +const worker = eval\("require"\)[\s\S]*?\n +\}\n/, ""],
  [/function isEvalSupported\(\) \{\n[\s\S]*?\n\}\n/, "function isEvalSupported() {\n  return false;\n}\n"],
  [/ +if \(this\.isEvalSupported && _util\.FeatureTest\.isEvalSupported\) \{\n[\s\S]*?\n {4}\}\n/, ""],
  [" || Function('return this')()", ""],
];
const WORKER_EDITS = [
  ['function isEvalSupported(){try{new Function("");return!0}catch{return!1}}', "function isEvalSupported(){return!1}"],
  [
    'if(a&&n.FeatureTest.isEvalSupported){const e=(new PostScriptCompiler).compile(h,o,c);if(e)return new Function("src","srcOffset","dest","destOffset",e)}',
    "",
  ],
  ['||Function("return this")()', ""],
];
// Each edit must match exactly once: another pdf.js version has to be looked
// at again rather than built half-edited.
function edit(source, edits, name) {
  for (const [find, put] of edits) {
    const n = typeof find === "string" ? source.split(find).length - 1 : (source.match(new RegExp(find.source, find.flags + "g")) || []).length;
    if (n !== 1) throw new Error(`${name}: expected one match, found ${n}, for ${String(find).slice(0, 90)}`);
    source = source.replace(find, () => put);
  }
  return `/* pdf.js 3.11.174 (Apache-2.0), with script loading and eval ${REMOVED} */\n${source}`;
}

export const pdfWorkerPlugin = {
  name: "inkpages-pdf-worker",
  setup(build) {
    build.onResolve({ filter: /^inkpages-pdf-worker$/ }, () => {
      const f = candidates.map((c) => join(root, c)).find((p) => existsSync(p));
      if (!f) return { errors: [{ text: "pdf.js worker not found in node_modules/pdfjs-dist (npm install?)" }] };
      return { path: f, namespace: "inkpages-pdf-worker" };
    });
    build.onLoad({ filter: /.*/, namespace: "inkpages-pdf-worker" }, async (a) => ({
      contents: edit(await readFile(a.path, "utf8"), WORKER_EDITS, "pdf.worker.min.js"),
      loader: "text",
    }));
    build.onLoad({ filter: /pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.js$/ }, async (a) => ({
      contents: edit(await readFile(a.path, "utf8"), LIB_EDITS, "pdf.js"),
      loader: "js",
    }));
  },
};
