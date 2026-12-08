// Optional online handwriting recognition via Google Input Tools.
// This is OFF by default. When enabled, the ink points you write in the
// capture box are sent to inputtools.google.com over the network and
// candidate words are returned. Obsidian's requestUrl() is used so it works
// on mobile without CORS problems.

import { requestUrl } from "obsidian";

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

  const res = await requestUrl({
    url: `https://inputtools.google.com/request?itc=${lang}-t-i0-handwriting&app=mobilesearch`,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    throw: false,
  });

  try {
    const data = res.json;
    if (Array.isArray(data) && data[0] === "SUCCESS") {
      const cands = data[1]?.[0]?.[1];
      if (Array.isArray(cands)) return cands as string[];
    }
  } catch (_) {
    /* ignore parse errors */
  }
  return [];
}
