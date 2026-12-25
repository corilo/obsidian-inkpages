// Small screens (v0.53). On a phone Obsidian's own buttons (tabs, search, ＋)
// float over the bottom of every view: `coveredBottom` says how much of ours
// they cover, so the bars stay clear of them.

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
  from: "not a phone" | "set by hand" | "hidden" | "buttons" | "obsidian" | "native" | "nothing";
}

export function coveredBottom(root: HTMLElement, byHand?: number): Covered {
  const doc = root.ownerDocument;
  const cl = doc.body.classList;
  if (!cl.contains("is-phone")) return { px: 0, from: "not a phone" };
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
