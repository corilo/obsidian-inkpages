// Online handwriting recognition (off by default). Two recognizers:
// - Google Input Tools (free, no setup): the pen strokes being read are sent
//   to inputtools.google.com, one line of writing at a time.
// - MyScript Cloud (v0.48, more accurate, needs the user's own free keys from
//   developer.myscript.com): the strokes are sent to cloud.myscript.com, a
//   whole selection or page at once, signed with the user's HMAC key.
// Only the points of the strokes are sent, never a picture. Obsidian's
// requestUrl() is used so it works on mobile without CORS problems.

import { requestUrl } from "obsidian";
import { isObj, objs, plain } from "./util";

const BASE = "https://inputtools.google.com/request";

export type OcrProvider = "google" | "myscript";
export interface RecognizerConfig {
  provider: OcrProvider;
  myscriptAppKey?: string;
  myscriptHmacKey?: string;
}
let cfg: RecognizerConfig = { provider: "google" };
// main.ts calls this whenever the settings are loaded or saved
export function setRecognizer(c: RecognizerConfig) {
  cfg = { ...c };
}
export const recognizerName = () => (cfg.provider === "myscript" ? "MyScript" : "Google");
// MyScript reads a whole block (it finds the lines itself, and reading them
// together gives it context); Google reads one line per request
export const readsWholeBlocks = () => cfg.provider === "myscript";

// how strokes were measured: page pixels are 150 per inch (A4 = 1240 wide),
// the capture box is screen pixels (96 per inch)
export interface RecOpts {
  dpi?: number;
}

// strokes: array of strokes; each stroke is an array of [x, y] points.
export function recognizeHandwriting(
  strokes: number[][][],
  width: number,
  height: number,
  lang = "en",
  opts: RecOpts = {}
): Promise<string[]> {
  if (cfg.provider === "myscript") return recognizeMyScript(strokes, width, height, lang, opts);
  return recognizeGoogle(strokes, width, height, lang);
}

async function recognizeGoogle(
  strokes: number[][][],
  width: number,
  height: number,
  lang = "en"
): Promise<string[]> {
  if (!strokes.length) return [];
  const ink = strokes.map((s) => {
    const xs = s.map((p) => Math.round(p[0]));
    const ys = s.map((p) => Math.round(p[1]));
    const ts = s.map((_, i) => i * 8);
    return [xs, ys, ts];
  });

  const body = {
    options: "enable_pre_space",
    requests: [
      {
        writing_guide: {
          writing_area_width: width,
          writing_area_height: height,
        },
        pre_context: "",
        max_num_results: 10,
        max_completions: 0,
        ink,
      },
    ],
  };

  // Google's handwriting input method is "<lang>-t-i0-handwrit": the
  // "<lang>-t-i0-handwriting" name InkPages used is refused now (the answer is
  // ["INVALID_INPUT_METHOD_NAME"], so every reading failed as "offline?").
  // The older ime=handwriting form is the fallback for a language code the
  // first one refuses (it reads, but ignores the language).
  const req = body.requests[0];
  const tries = [
    { url: `${BASE}?itc=${encodeURIComponent(lang)}-t-i0-handwrit&app=mobilesearch`, body },
    { url: `${BASE}?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8`, body: { ...body, requests: [{ ...req, language: lang }] } },
  ];
  let why = "";
  for (const tr of tries) {
    const res = await requestUrl({
      url: tr.url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tr.body),
      throw: false,
    });
    let data: unknown = null;
    try {
      data = res.json;
    } catch {
      /* not JSON */
    }
    if (Array.isArray(data) && data[0] === "SUCCESS") {
      // ["SUCCESS", [["id", ["reading", …], …]]]
      const list: unknown = data[1];
      const first: unknown = Array.isArray(list) ? list[0] : null;
      const cands: unknown = Array.isArray(first) ? first[1] : null;
      return Array.isArray(cands) ? cands.map(plain) : [];
    }
    why = res.status !== 200 ? `HTTP ${res.status}` : (Array.isArray(data) && plain(data[0])) || "unexpected answer";
  }
  // reached Google, but it said no: say what it said (not "offline?")
  throw new Error(`the recognizer refused the request (${why})`);
}

// ---- MyScript Cloud ------------------------------------------------------------
// The REST "batch" call of MyScript's iink web SDK (iink-ts): the JSON body is
// signed with HMAC-SHA512, keyed with application key + HMAC key, sent hex in
// an "hmac" header; the answer asked for is JIIX (text, plus candidates for
// each word).

const MS_URL = "https://cloud.myscript.com/api/v4.0/iink/batch";
// the languages MyScript Cloud reads (its availableLanguageList)
const MS_LANGS = ["af_ZA", "ar", "az_AZ", "be_BY", "bg_BG", "bs_BA", "ca_ES", "ceb_PH", "cs_CZ", "da_DK", "de_AT", "de_DE", "el_GR", "en_CA", "en_GB", "en_PH", "en_US", "en_ZA", "es_CO", "es_ES", "es_MX", "et_EE", "eu_ES", "fa_IR", "fi_FI", "fil_PH", "fr_CA", "fr_FR", "ga_IE", "gl_ES", "he_IL", "hr_HR", "hu_HU", "hy_AM", "id_ID", "is_IS", "it_IT", "ja_JP", "ka_GE", "kk_KZ", "ko_KR", "lt_LT", "lv_LV", "mg_MG", "mk_MK", "mn_MN", "ms_MY", "mul_Latn", "nl_BE", "nl_NL", "no_NO", "pl_PL", "pt_BR", "pt_PT", "ro_RO", "ru_RU", "sk_SK", "sl_SI", "sq_AL", "sr_Cyrl_RS", "sr_Latn_RS", "sv_SE", "sw_TZ", "th_TH", "tr_TR", "tt_RU", "uk_UA", "ur_PK", "vi_VN", "zh_CN", "zh_HK", "zh_TW"];
// a bare language code → the variant most people mean
const MS_DEFAULT: Record<string, string> = {
  en: "en_US", pt: "pt_BR", es: "es_ES", fr: "fr_FR", de: "de_DE", nl: "nl_NL", zh: "zh_CN", sr: "sr_Latn_RS",
};
// "en", "pt-BR", "zh_tw", "en_US" → a MyScript language code
export function myscriptLang(lang: string): string {
  const raw = (lang || "en").trim().replace(/-/g, "_");
  const exact = MS_LANGS.find((l) => l.toLowerCase() === raw.toLowerCase());
  if (exact) return exact;
  const base = raw.split("_")[0].toLowerCase();
  if (MS_DEFAULT[base]) return MS_DEFAULT[base];
  return MS_LANGS.find((l) => l.split("_")[0] === base) || "en_US";
}

async function hmacHex(body: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: { name: "SHA-512" } }, false, [
    "sign",
  ]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(body)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function recognizeMyScript(
  strokes: number[][][],
  width: number,
  height: number,
  lang: string,
  opts: RecOpts
): Promise<string[]> {
  if (!strokes.length) return [];
  const appKey = (cfg.myscriptAppKey || "").trim();
  const hmacKey = (cfg.myscriptHmacKey || "").trim();
  if (!appKey || !hmacKey)
    throw new Error("add your MyScript application key and HMAC key in Settings → InkPages → Handwriting recognition");
  const dpi = opts.dpi || 96;
  const body = JSON.stringify({
    configuration: {
      lang: myscriptLang(lang),
      // the writing doesn't follow MyScript's own guide lines: let it find the lines
      text: { guides: { enable: false } },
      export: { jiix: { "bounding-box": false, strokes: false, text: { chars: false, words: true } } },
    },
    xDPI: dpi,
    yDPI: dpi,
    contentType: "Text",
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
    strokeGroups: [
      {
        strokes: strokes.map((s) => ({
          pointerType: "PEN",
          x: s.map((p) => Math.round(p[0] * 10) / 10),
          y: s.map((p) => Math.round(p[1] * 10) / 10),
        })),
      },
    ],
  });
  const res = await requestUrl({
    url: MS_URL,
    method: "POST",
    headers: {
      Accept: "application/json,application/vnd.myscript.jiix",
      "Content-Type": "application/json",
      applicationKey: appKey,
      hmac: await hmacHex(body, appKey + hmacKey),
    },
    body,
    throw: false,
  });
  let data: unknown = null;
  try {
    data = res.json;
  } catch {
    /* not JSON */
  }
  if (res.status !== 200 || !isObj(data)) {
    const code = isObj(data) ? plain(data.code) : "";
    if (res.status === 401 || res.status === 403 || code === "access.not.granted")
      throw new Error("MyScript refused the keys: check the application key and HMAC key in the settings");
    if (res.status === 429) throw new Error("MyScript says too many requests (free plan limit?)");
    const msg = isObj(data) ? plain(data.message) : "";
    throw new Error(`MyScript refused the request (HTTP ${res.status}${msg || code ? ": " + (msg || code) : ""})`);
  }
  const label = plain(data.label);
  if (!label.trim()) return [];
  // one word written: offer MyScript's other readings of it too
  const words = objs(data.words);
  const real = words.filter((w) => plain(w.label).trim());
  const out = [label];
  const other: unknown = real.length === 1 ? real[0].candidates : null;
  if (Array.isArray(other))
    for (const c of other) if (typeof c === "string" && c.trim() && !out.includes(c)) out.push(c);
  return out;
}

// Settings → Test: read a small handwritten "hi" with the chosen recognizer.
export async function testRecognizer(lang: string): Promise<string> {
  const line = (x0: number, y0: number, x1: number, y1: number, n = 12) =>
    Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  const arch = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / 12;
    return [32 + 14 * Math.cos(a) + 14, 60 - 16 * Math.sin(a)];
  });
  const h = [...line(20, 10, 20, 80), ...line(20, 80, 20, 60, 4).slice(1), ...arch.slice(1), ...line(60, 60, 60, 80, 4).slice(1)];
  const i = line(85, 50, 85, 80);
  const dot = line(85, 32, 86, 34, 3);
  const c = await recognizeHandwriting([h, i, dot], 120, 100, lang);
  return (c[0] || "").trim();
}
