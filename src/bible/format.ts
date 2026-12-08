import { BibleRef } from "./data";
import { PassageResult } from "./providers";

export interface BibleFormatOpts {
  format: "blockquote" | "inline";
  includeRef: boolean;
  includeTranslation: boolean;
  includeCopyright: boolean;
}

export function formatPassage(
  ref: BibleRef,
  res: PassageResult,
  opts: BibleFormatOpts
): string {
  const head: string[] = [];
  if (opts.includeRef) head.push(ref.human);
  if (opts.includeTranslation) head.push(`(${res.short})`);
  const headStr = head.join(" ");
  const body = res.text.replace(/\s+\n/g, "\n").trim();

  if (opts.format === "inline") {
    let out = headStr ? headStr + " " : "";
    out += body.replace(/\n+/g, " ");
    if (opts.includeCopyright && res.attribution) out += `  — ${res.attribution}`;
    return out;
  }

  // blockquote
  const lines: string[] = [];
  if (headStr) lines.push(`> **${headStr}**`);
  for (const ln of body.split("\n")) lines.push(`> ${ln}`);
  if (opts.includeCopyright && res.attribution) {
    lines.push(">");
    lines.push(`> <small>${res.attribution}</small>`);
  }
  return lines.join("\n");
}
