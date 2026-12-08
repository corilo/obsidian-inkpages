// Fetch scripture text from official / licensed sources. No copyrighted text
// is bundled — everything is fetched at runtime with the user's own API keys.
// Obsidian's requestUrl() avoids CORS issues on mobile.

import { requestUrl } from "obsidian";
import { BibleRef } from "./data";

export type Provider = "web" | "esv" | "nlt" | "apibible";

export const PROVIDER_LABELS: Record<Provider, string> = {
  web: "WEB · World English Bible (free)",
  esv: "ESV (needs Crossway key)",
  nlt: "NLT (needs Tyndale key)",
  apibible: "API.Bible (NIV/other — needs key + ID)",
};

export interface BibleConfig {
  esvApiKey: string;
  nltApiKey: string;
  apiBibleKey: string;
  apiBibleId: string;
  webTranslation: string; // e.g. "web", "kjv", "bbe"
}

export interface PassageResult {
  text: string;
  short: string; // ESV / NLT / WEB / NIV...
  attribution: string;
}

function stripHtml(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, "")
    .replace(/<a\b[^>]*class="[^"]*(tn|footnote|a-tn)[^"]*"[^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export async function fetchPassage(
  provider: Provider,
  ref: BibleRef,
  cfg: BibleConfig
): Promise<PassageResult> {
  switch (provider) {
    case "esv":
      return fetchEsv(ref, cfg);
    case "nlt":
      return fetchNlt(ref, cfg);
    case "apibible":
      return fetchApiBible(ref, cfg);
    case "web":
    default:
      return fetchWeb(ref, cfg);
  }
}

async function fetchEsv(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  if (!cfg.esvApiKey) throw new Error("No ESV API key set (InkPages settings).");
  const q = encodeURIComponent(ref.human);
  const url =
    `https://api.esv.org/v3/passage/text/?q=${q}` +
    `&include-headings=false&include-footnotes=false&include-passage-references=false` +
    `&include-verse-numbers=true&include-short-copyright=false&indent-paragraphs=0`;
  const res = await requestUrl({
    url,
    headers: { Authorization: `Token ${cfg.esvApiKey}` },
    throw: false,
  });
  if (res.status >= 400) throw new Error(`ESV API error ${res.status}`);
  const json = res.json;
  const text = (json.passages || []).join("\n").trim();
  if (!text) throw new Error("ESV: passage not found.");
  return {
    text,
    short: "ESV",
    attribution:
      "Scripture quotations are from the ESV® Bible, © 2001 by Crossway.",
  };
}

async function fetchNlt(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  const key = cfg.nltApiKey || "TEST";
  const url = `https://api.nlt.to/api/passages?ref=${encodeURIComponent(
    ref.human
  )}&version=NLT&key=${encodeURIComponent(key)}`;
  const res = await requestUrl({ url, throw: false });
  if (res.status >= 400) throw new Error(`NLT API error ${res.status}`);
  const text = stripHtml(res.text || "");
  if (!text) throw new Error("NLT: passage not found.");
  return {
    text,
    short: "NLT",
    attribution:
      "Scripture quotations are from the Holy Bible, New Living Translation, © 1996, 2004, 2015 by Tyndale House Foundation.",
  };
}

async function fetchApiBible(
  ref: BibleRef,
  cfg: BibleConfig
): Promise<PassageResult> {
  if (!cfg.apiBibleKey || !cfg.apiBibleId)
    throw new Error("Set API.Bible key and Bible ID in InkPages settings.");
  const passageId = ref.osisEnd ? `${ref.osisStart}-${ref.osisEnd}` : ref.osisStart;
  const url =
    `https://api.scripture.api.bible/v1/bibles/${cfg.apiBibleId}/passages/${passageId}` +
    `?content-type=text&include-notes=false&include-titles=false` +
    `&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false`;
  const res = await requestUrl({
    url,
    headers: { "api-key": cfg.apiBibleKey },
    throw: false,
  });
  if (res.status >= 400) throw new Error(`API.Bible error ${res.status}`);
  const data = res.json?.data;
  const text = (data?.content || "").trim();
  if (!text) throw new Error("API.Bible: passage not found.");
  return {
    text,
    short: (data?.bibleId || "API.Bible").toString().slice(0, 8),
    attribution: data?.copyright?.trim() || "",
  };
}

async function fetchWeb(ref: BibleRef, cfg: BibleConfig): Promise<PassageResult> {
  const t = (cfg.webTranslation || "web").toLowerCase();
  const url = `https://bible-api.com/${encodeURIComponent(
    ref.human
  )}?translation=${encodeURIComponent(t)}`;
  const res = await requestUrl({ url, throw: false });
  if (res.status >= 400) throw new Error(`bible-api error ${res.status}`);
  const json = res.json;
  const text = (json.text || "").trim();
  if (!text) throw new Error("Passage not found.");
  return {
    text,
    short: (json.translation_id || t).toUpperCase(),
    attribution: json.translation_name
      ? `${json.translation_name} (public domain)`
      : "public domain",
  };
}
