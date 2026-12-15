// Optional online handwriting recognition via Google Input Tools.
// This is OFF by default. When enabled, the ink points you write in the
// capture box are sent to inputtools.google.com over the network and
// candidate words are returned. Obsidian's requestUrl() is used so it works
// on mobile without CORS problems.

import { requestUrl } from "obsidian";

const BASE = "https://inputtools.google.com/request";

// strokes: array of strokes; each stroke is an array of [x, y] points.
export async function recognizeHandwriting(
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
    let data: any = null;
    try {
      data = res.json;
    } catch (_) {
      /* not JSON */
    }
    if (Array.isArray(data) && data[0] === "SUCCESS") {
      const cands = data[1]?.[0]?.[1];
      return Array.isArray(cands) ? (cands as string[]) : [];
    }
    why = res.status !== 200 ? `HTTP ${res.status}` : Array.isArray(data) && typeof data[0] === "string" ? data[0] : "unexpected answer";
  }
  // reached Google, but it said no: say what it said (not "offline?")
  throw new Error(`the recognizer refused the request (${why})`);
}
