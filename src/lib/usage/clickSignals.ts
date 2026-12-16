/**
 * Rage-click and dead-click detection (#1437 d1).
 *
 * Sentry Replay has this built in but is off on purpose: it records the DOM.
 * This detector emits only a signal kind. It never reads or keeps text, ids,
 * classes, hrefs, values or selectors; the pointer position lives only in a
 * local variable for the radius test, and the page address is compared, never
 * read out. Nothing runs until `installClickSignals` is called.
 */

export type ClickSignal = "rage_click" | "dead_click";

const WINDOW_MS = 1000;
const RAGE_CLICKS = 3;
const RAGE_RADIUS = 24;
const INTERACTIVE =
  'button, a[href], [role="button"], input:not([type="hidden"]), select, summary, label';
const TEXT_LIKE = new Set(["text", "search", "email", "url", "tel", "password", "number", ""]);

interface Burst {
  x: number;
  y: number;
  start: number;
  last: number;
  count: number;
  fired: boolean;
}

interface Pending {
  timer: ReturnType<typeof setTimeout>;
  href: string;
  focus: Element | null;
}

function isDeadCandidate(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  const el = target as Element;
  if (el.closest("[data-usage-quiet]")) return false;
  const hit = el.closest(INTERACTIVE);
  if (!hit) return false;
  if ((hit as HTMLButtonElement).disabled || hit.getAttribute("aria-disabled") === "true") {
    return false;
  }
  if (hit.tagName === "TEXTAREA") return false;
  if (hit.tagName === "INPUT" && TEXT_LIKE.has((hit as HTMLInputElement).type)) return false;
  return true;
}

export function installClickSignals(
  onSignal: (kind: ClickSignal) => void,
  doc: Document = document,
): () => void {
  const win = doc.defaultView;
  const href = () => win?.location.href ?? "";
  let burst: Burst | null = null;
  const pending = new Set<Pending>();
  let observer: MutationObserver | null = null;

  const settle = () => {
    for (const p of pending) clearTimeout(p.timer);
    pending.clear();
    observer?.disconnect();
    observer = null;
  };

  const trackRage = (e: MouseEvent) => {
    const now = Date.now();
    const b = burst;
    const near =
      b !== null &&
      Math.hypot(e.clientX - b.x, e.clientY - b.y) <= RAGE_RADIUS &&
      now - (b.fired ? b.last : b.start) <= WINDOW_MS;
    if (!b || !near) {
      burst = { x: e.clientX, y: e.clientY, start: now, last: now, count: 1, fired: false };
      return;
    }
    b.count += 1;
    b.last = now;
    if (!b.fired && b.count >= RAGE_CLICKS) {
      b.fired = true;
      onSignal("rage_click");
    }
  };

  const trackDead = (target: EventTarget | null) => {
    if (!isDeadCandidate(target)) return;
    if (!observer && typeof MutationObserver !== "undefined" && doc.body) {
      observer = new MutationObserver(settle);
      observer.observe(doc.body, {
        childList: true,
        attributes: true,
        characterData: true,
        subtree: true,
      });
    }
    const entry: Pending = {
      href: href(),
      focus: doc.activeElement,
      timer: setTimeout(() => {
        pending.delete(entry);
        if (pending.size === 0) {
          observer?.disconnect();
          observer = null;
        }
        if (href() === entry.href) onSignal("dead_click");
      }, WINDOW_MS),
    };
    pending.add(entry);
  };

  const onClick = (e: Event) => {
    trackRage(e as MouseEvent);
    trackDead(e.target);
  };
  const onFocusIn = (e: Event) => {
    for (const p of pending) {
      if (e.target !== p.focus) {
        settle();
        return;
      }
    }
  };

  doc.addEventListener("click", onClick, { capture: true, passive: true });
  doc.addEventListener("focusin", onFocusIn, true);
  doc.addEventListener("scroll", settle, { capture: true, passive: true });
  doc.addEventListener("input", settle, true);
  doc.addEventListener("change", settle, true);
  const winEvents = ["popstate", "hashchange", "pagehide"] as const;
  for (const name of winEvents) win?.addEventListener(name, settle);

  return () => {
    settle();
    burst = null;
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("focusin", onFocusIn, true);
    doc.removeEventListener("scroll", settle, true);
    doc.removeEventListener("input", settle, true);
    doc.removeEventListener("change", settle, true);
    for (const name of winEvents) win?.removeEventListener(name, settle);
  };
}
