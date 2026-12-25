// What Obsidian draws over the bottom of a notebook (v0.53): on a phone its
// buttons (tabs, search, ＋), on a computer the status bar in the corner of the
// window. `coveredBottom` says how much of ours they cover, so the bars stay
// clear of them.

// Height of the floating buttons drawn by the phone itself (Obsidian 1.16's
// native interface), where the page can't measure them: from the bottom of the
// screen to just above them, on a BOOX Palma.
const NATIVE_BAR = 84;

// The room Obsidian itself says it needs ("0" without a unit counts as none).
function obsidianSpacing(root: HTMLElement): number {
  const probe = root.createDiv({ cls: "ip-probe" });
  const v = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return v;
}

function keyboardUp(doc: Document): boolean {
  return parseFloat(getComputedStyle(doc.body).getPropertyValue("--keyboard-height")) > 60;
}

export interface Covered {
  px: number;
  from: "not a phone" | "set by hand" | "hidden" | "buttons" | "obsidian" | "native" | "status bar" | "nothing";
}

// The status bar (words, sync…) floats over the bottom right of the window:
// how much of this notebook's height it takes, if it is over it at all.
function statusBarOver(root: HTMLElement): number {
  const bar = root.ownerDocument.querySelector<HTMLElement>(".status-bar");
  if (!bar) return 0;
  const b = bar.getBoundingClientRect();
  const cs = getComputedStyle(bar);
  if (b.height < 4 || b.width < 4 || cs.visibility === "hidden" || cs.opacity === "0") return 0;
  const r = root.getBoundingClientRect();
  if (b.left >= r.right - 1 || b.right <= r.left + 1 || b.top < r.top + r.height / 2) return 0;
  return Math.max(0, Math.ceil(r.bottom - b.top));
}

export function coveredBottom(root: HTMLElement, byHand?: number): Covered {
  const doc = root.ownerDocument;
  const cl = doc.body.classList;
  if (!cl.contains("is-phone")) {
    const px = statusBarOver(root);
    return px > 0 ? { px, from: "status bar" } : { px: 0, from: "not a phone" };
  }
  if (keyboardUp(doc)) return { px: 0, from: "hidden" };
  if (byHand != null && byHand >= 0) return { px: byHand, from: "set by hand" };
  if (cl.contains("is-hidden-nav")) return { px: 0, from: "hidden" };
  const r = root.getBoundingClientRect();
  // the bar as part of the page: exactly what it covers
  let px = 0,
    seen = false;
  doc.querySelectorAll<HTMLElement>(".mobile-navbar").forEach((el) => {
    const b = el.getBoundingClientRect();
    if (b.height < 20 || b.width < 40 || getComputedStyle(el).visibility === "hidden") return;
    seen = true;
    if (b.top > r.top + r.height / 2) px = Math.max(px, r.bottom - b.top + 4);
  });
  if (px > 0) return { px: Math.round(px), from: "buttons" };
  const own = obsidianSpacing(root);
  if (own > 0) return { px: Math.round(own), from: "obsidian" };
  // drawn by the phone over a page that fills the screen
  const win = doc.defaultView;
  if (!seen && win && cl.contains("has-native-chrome") && win.screen.height - win.innerHeight < 70) return { px: NATIVE_BAR, from: "native" };
  return { px: 0, from: "nothing" };
}

// How far Obsidian's title bar reaches over the top of the view; null when it
// isn't part of the page (then Obsidian's own spacing stays).
export function coveredTop(root: HTMLElement): number | null {
  const doc = root.ownerDocument;
  const cl = doc.body.classList;
  if (!cl.contains("is-phone") || cl.contains("has-native-chrome")) return null;
  const head = root.parentElement?.querySelector<HTMLElement>(":scope > .view-header");
  const b = head?.getBoundingClientRect();
  if (!b || b.height < 20) return null;
  return Math.max(0, Math.round(b.bottom - root.getBoundingClientRect().top));
}
