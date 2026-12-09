// Open a PDF from the vault, with one second chance: a file that is still
// being copied or synced is cut off at the end, so wait a moment and read it
// again before giving up.
import { App } from "obsidian";
import { loadPdf, pdfBytesProblem, LoadedPdf } from "./pdfjs";
export { getPageSize } from "./pdfjs";

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export async function loadPdfFromVault(
  app: App,
  path: string,
  bytes: ArrayBuffer,
  canReread: boolean
): Promise<LoadedPdf> {
  try {
    return await loadPdf(bytes);
  } catch (e) {
    const problem = pdfBytesProblem(bytes);
    if (!canReread || !problem || !/cut off/.test(problem)) throw e;
    await sleep(2500);
    const again = await app.vault.adapter.readBinary(path);
    if (!again || again.byteLength === bytes.byteLength) throw e;
    return await loadPdf(again);
  }
}
