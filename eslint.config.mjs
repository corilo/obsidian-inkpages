// Obsidian's own review rules (the community directory's automated review
// uses eslint-plugin-obsidianmd). Run: npm run lint
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  // build output, Node build scripts, the Android companion app, dictionaries
  globalIgnores(["node_modules", "main.js", "android", "dictionaries", "docs", "tools", "scripts", "esbuild.config.mjs"]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.mjs"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // the directory's review also runs the original, stricter rule
    files: ["src/**/*.ts"],
    rules: { "@typescript-eslint/no-misused-promises": "error" },
  },
]);
