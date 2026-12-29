// Requests that never leave the device: a vault file as the web view itself
// serves it, and the InkPages Pen app on this tablet. Obsidian's requestUrl
// can't read the first (it has no address on a network), so these use the
// browser's own request. Everything on the internet goes through requestUrl.

export interface LocalReply {
  status: number;
  range: string; // Content-Range
  length: number; // Content-Length, -1 when not given
  data: ArrayBuffer;
}

export interface LocalRequest {
  range?: string; // "bytes=0-99"
  body?: string; // sent as text/plain (POST)
  timeout?: number; // ms
  // An answer of another status is dropped before its content is read (the
  // whole of a big book instead of the piece asked for).
  only?: number;
}

export function localRequest(url: string, o: LocalRequest = {}): Promise<LocalReply> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(o.body === undefined ? "GET" : "POST", url);
    x.responseType = "arraybuffer";
    if (o.timeout) x.timeout = o.timeout;
    if (o.range) x.setRequestHeader("Range", o.range);
    if (o.body !== undefined) x.setRequestHeader("Content-Type", "text/plain");
    const reply = (data: ArrayBuffer): LocalReply => {
      const len = x.getResponseHeader("Content-Length");
      return { status: x.status, range: (o.range && x.getResponseHeader("Content-Range")) || "", length: len ? +len : -1, data };
    };
    x.onreadystatechange = () => {
      if (x.readyState !== XMLHttpRequest.HEADERS_RECEIVED || !o.only || x.status === o.only) return;
      resolve(reply(new ArrayBuffer(0)));
      x.abort();
    };
    x.onload = () => resolve(reply(x.response as ArrayBuffer));
    x.onerror = () => reject(new Error("no answer"));
    x.ontimeout = () => reject(new Error("no answer in time"));
    x.send(o.body);
  });
}
