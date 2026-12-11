// Builds InkPages' offline English dictionary from Princeton WordNet 3.1.
//
//   node tools/build-wordnet-dict.mjs <wordnet dict folder> dictionaries/en-wordnet-3.1.ipd.gz
//
// The WordNet folder is the "dict" folder of wn3.1.dict.tar.gz
// (https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz).
//
// Output (gzip, UTF-8 text): a header line (JSON), then one line per word:
//   key \t {"w": word, "s": [{"p": part of speech, "d": [[definition, example?], …]}], "r": [base forms]}
// "r" lists the base forms of an irregular form (ran -> run, mice -> mouse).
// Keys are lower case, with spaces between the words of a phrase.
import fs from "fs";
import path from "path";
import zlib from "zlib";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error("usage: node tools/build-wordnet-dict.mjs <wordnet dict folder> <out.ipd.gz>");
  process.exit(1);
}
const POS = { noun: "n", verb: "v", adj: "a", adv: "r" };
const POS_NAME = { n: "noun", v: "verb", a: "adjective", s: "adjective", r: "adverb" };

const lines = (f) =>
  fs
    .readFileSync(path.join(dir, f), "latin1")
    .split("\n")
    .filter((l) => l && !l.startsWith("  ")); // the license header lines start with two spaces

// synset offset -> [definition, example?] for each part of speech
const glosses = {};
for (const [file, p] of Object.entries(POS)) {
  const m = new Map();
  for (const l of lines(`data.${file}`)) {
    const bar = l.indexOf(" | ");
    if (bar < 0) continue;
    const off = l.slice(0, 8);
    const gloss = l.slice(bar + 3).trim();
    // "definition; "example one"; "example two""
    const q = gloss.indexOf('"');
    let def = (q >= 0 ? gloss.slice(0, q) : gloss).replace(/[;\s]+$/, "").trim();
    const ex = q >= 0 ? (gloss.slice(q).match(/"([^"]+)"/) || [])[1] : undefined;
    if (!def && ex) def = ex;
    m.set(off, ex ? [def, ex.trim()] : [def]);
  }
  glosses[p] = m;
}

// word -> its senses, most frequent first (the index files list a word's
// synsets in frequency order)
const words = new Map();
for (const [file, p] of Object.entries(POS)) {
  for (const l of lines(`index.${file}`)) {
    const f = l.trim().split(" ");
    const lemma = f[0];
    const synsetCnt = +f[2];
    const pCnt = +f[3];
    const tagged = +f[5 + pCnt];
    const offs = f.slice(6 + pCnt, 6 + pCnt + synsetCnt);
    const defs = offs.map((o) => glosses[p].get(o)).filter(Boolean);
    if (!defs.length) continue;
    const key = lemma.replace(/_/g, " ").toLowerCase();
    const e = words.get(key) || { w: key, groups: [] };
    e.groups.push({ p: POS_NAME[p], d: defs, tagged });
    words.set(key, e);
  }
}
// parts of speech: the more used first (run: verb before noun)
const entries = new Map();
for (const [key, e] of words) {
  const s = e.groups.sort((a, b) => b.tagged - a.tagged || b.d.length - a.d.length).map(({ p, d }) => ({ p, d }));
  entries.set(key, { w: e.w, s });
}

// irregular forms
let irregular = 0;
for (const file of Object.keys(POS)) {
  for (const l of lines(`${file}.exc`)) {
    const [form, ...bases] = l.trim().split(" ").map((x) => x.replace(/_/g, " ").toLowerCase());
    const real = bases.filter((b) => b !== form && entries.has(b));
    if (!real.length) continue;
    const e = entries.get(form) || { w: form };
    e.r = [...new Set([...(e.r || []), ...real])];
    entries.set(form, e);
    irregular++;
  }
}

const keys = [...entries.keys()].sort();
const header = {
  format: "inkpages-dict",
  version: 1,
  id: "en-wordnet-3.1",
  name: "English (WordNet 3.1)",
  lang: "en",
  source: "WordNet 3.1, Princeton University",
  license: "WordNet 3.1 license (see WORDNET-LICENSE.txt): free to use, copy and distribute with the copyright notice",
  count: keys.length,
};
const body = [JSON.stringify(header), ...keys.map((k) => `${k}\t${JSON.stringify(entries.get(k))}`)].join("\n") + "\n";
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zlib.gzipSync(Buffer.from(body, "utf8"), { level: 9 }));
console.log(`${keys.length} words (${irregular} irregular forms), ${(body.length / 1048576).toFixed(1)} MB of text, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB gzipped -> ${out}`);
