import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFObject, PDFRawStream, PDFStream, PDFString } from "pdf-lib";

// The same PDF, written only with plain-text characters (bytes < 128): every
// stream gets an ASCII85 filter in front of its own, odd strings become hex
// strings, and the header's binary marker becomes letters. About 25 % bigger,
// opens in every reader. On BOOX, Obsidian can't add binary pieces to a file
// but can save text, so a big export goes this way there.

export function ascii85(u: Uint8Array): Uint8Array {
  const n = u.length;
  const out = new Uint8Array(Math.ceil(n / 4) * 5 + 2);
  let o = 0;
  let i = 0;
  for (; i + 4 <= n; i += 4) {
    const v = ((u[i] << 24) | (u[i + 1] << 16) | (u[i + 2] << 8) | u[i + 3]) >>> 0;
    if (v === 0) {
      out[o++] = 122; // z
      continue;
    }
    let x = v;
    const c4 = x % 85;
    x = (x - c4) / 85;
    const c3 = x % 85;
    x = (x - c3) / 85;
    const c2 = x % 85;
    x = (x - c2) / 85;
    const c1 = x % 85;
    const c0 = (x - c1) / 85;
    out[o++] = c0 + 33;
    out[o++] = c1 + 33;
    out[o++] = c2 + 33;
    out[o++] = c3 + 33;
    out[o++] = c4 + 33;
  }
  const r = n - i;
  if (r > 0) {
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < r ? u[i + k] : 0);
    const c: number[] = [];
    for (let k = 0; k < 5; k++) {
      c.unshift(v % 85);
      v = Math.floor(v / 85);
    }
    for (let k = 0; k <= r; k++) out[o++] = c[k] + 33;
  }
  out[o++] = 126; // ~>
  out[o++] = 62;
  return out.subarray(0, o);
}

const A85 = PDFName.of("ASCII85Decode");
const FILTER = PDFName.of("Filter");
const PARMS = PDFName.of("DecodeParms");

function plainStrings(o: PDFObject): PDFObject {
  if (o instanceof PDFString) {
    const b = o.asBytes();
    if (b.every((x) => x < 128 && x !== 13)) return o;
    return PDFHexString.of(Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
  }
  if (o instanceof PDFDict) for (const [k, v] of o.entries()) o.set(k, plainStrings(v));
  else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) o.set(i, plainStrings(o.get(i)));
  return o;
}

// null when the result still isn't plain text (something pdf-lib couldn't read)
export async function asciiPdf(bytes: Uint8Array | ArrayBuffer): Promise<Uint8Array | null> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const ctx = doc.context;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream) {
      const dict = obj.dict;
      const contents = obj.getContents();
      plainStrings(dict);
      const f = dict.get(FILTER);
      const filters = f instanceof PDFArray ? f.asArray() : f ? [f] : [];
      dict.set(FILTER, ctx.obj([A85, ...filters]));
      const dp = dict.get(PARMS);
      if (dp) {
        const parms = dp instanceof PDFArray ? dp.asArray() : [dp];
        dict.set(PARMS, ctx.obj([PDFNull, ...parms]));
      }
      ctx.assign(ref, PDFRawStream.of(dict, ascii85(contents)));
    } else plainStrings(obj);
  }
  plainStrings(ctx.trailerInfo.Info ?? PDFNull);
  const out = await doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
  // the header's "this file is binary" marker (%âãÏÓ-like): letters instead
  for (let i = 0; i < Math.min(24, out.length); i++) if (out[i] > 127) out[i] = 65;
  for (let i = 0; i < out.length; i++) if (out[i] > 127) return null;
  return out;
}
