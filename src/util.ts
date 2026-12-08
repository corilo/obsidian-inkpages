// Small shared helpers.

// Reject if `p` hasn't settled within `ms` (a stalled PDF load/render would
// otherwise leave a blank page or a hung import forever).
export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(what)), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      }
    );
  });
}

// A short, human-readable error string (shown on screen, since there's no
// developer console on a Boox).
export function errText(e: unknown): string {
  if (!e) return "unknown error";
  const m = (e as any).message ?? String(e);
  const name =
    (e as any).name && (e as any).name !== "Error" ? (e as any).name + ": " : "";
  return (name + m).slice(0, 300);
}
