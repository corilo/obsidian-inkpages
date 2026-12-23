import esbuild from "esbuild";
import process from "process";
import { builtinModules as builtins } from "node:module";
import { pdfWorkerPlugin } from "./scripts/pdf-worker-plugin.mjs";

const prod = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  plugins: [pdfWorkerPlugin],
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  platform: "browser",
  define: {
    global: "globalThis",
  },
  outfile: "main.js",
  minify: prod,
});

if (prod) {
  await context.rebuild();
  // The plugin must stay three files (main.js, manifest.json, styles.css):
  // Obsidian Sync only syncs those, so any extra .js (a chunk, a worker
  // file) would be missing on the other devices. Fail the build if main.js
  // would load a file of its own.
  const fs = await import("fs");
  const out = fs.readFileSync("main.js", "utf8");
  const own = out.match(/(?:require|import)\(\s*["'`]\.{1,2}\/[^"'`]*["'`]\s*\)/g);
  const extra = fs.readdirSync(".").filter((f) => /\.(js|mjs|cjs)$/.test(f) && !["main.js", "esbuild.config.mjs", "version-bump.mjs", "eslint.config.mjs"].includes(f));
  if (own || extra.length) {
    console.error("InkPages build: the plugin must be a single main.js (Obsidian Sync syncs only main.js, manifest.json, styles.css).");
    if (own) console.error("  main.js loads files of its own: " + [...new Set(own)].join(", "));
    if (extra.length) console.error("  extra script files next to main.js: " + extra.join(", "));
    process.exit(1);
  }
  // Nothing in main.js may add <script> elements or run text as code (the
  // community directory's review refuses it). Libraries can bring it in.
  const unsafe = out.match(/createElement\(\s*["'`]script["'`]|\bnew Function\b|\bFunction\(\s*["'`]|(?<![\w.$])eval\(/g);
  if (unsafe) {
    console.error("InkPages build: main.js adds scripts or runs text as code: " + [...new Set(unsafe)].join(", "));
    process.exit(1);
  }
  process.exit(0);
} else {
  await context.watch();
}
