// @vitest-environment happy-dom
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  drawerTransition,
  railTransition,
  revealIfOutOfView,
  revealKeyframes,
  originTransform,
  REST_TRANSFORM,
  flipDelta,
  captureFlipPositions,
  playFlipTransition,
  FLIP_MOVE_THRESHOLD_PX,
  cardTurnStyle,
  CARD_TURN_MS,
  playBlockResize,
  resizeDuration,
  travel,
  travelMs,
  type FlipSnapshot,
} from "./motion";

const PANEL = { top: 100, left: 200, width: 400, height: 300 };

/**
 * Runs `body` as if the OS had reduce-motion on, and puts `matchMedia` back
 * afterwards however the body exits.
 *
 * Shared rather than written per test on purpose: two blocks had the same
 * twelve-line stub, which is the exact duplication `motion.ts` exists to stop
 * — and a reduce-motion double that drifts between tests is worse than none,
 * because both still pass while checking different things.
 */
function withReducedMotion(body: () => void): void {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) =>
    ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList) as typeof window.matchMedia;
  try {
    body();
  } finally {
    window.matchMedia = original;
  }
}

describe("originTransform", () => {
  it("moves the panel onto the origin's centre and shrinks it to the origin's width", () => {
    // Origin centre (60, 40); panel centre (400, 250) → travel (-340, -210).
    const from = originTransform({ top: 20, left: 20, width: 80, height: 40 }, PANEL);
    expect(from).toBe("translate(-340px, -210px) scale(0.2)");
  });

  it("lands where REST_TRANSFORM leaves it when the two rects coincide", () => {
    expect(originTransform(PANEL, PANEL)).toBe("translate(0px, 0px) scale(1)");
    expect(REST_TRANSFORM).toBe("translate(0, 0) scale(1)");
  });

  it("never scales up from an origin wider than the panel", () => {
    // Concentric with the panel, so only the scale is in question.
    const from = originTransform({ top: -50, left: -50, width: 900, height: 600 }, PANEL);
    expect(from).toBe("translate(0px, 0px) scale(1)");
  });

  it("falls back to scale 1 rather than NaN when the panel has not been laid out", () => {
    const from = originTransform({ top: 0, left: 0, width: 0, height: 0 }, { top: 0, left: 0, width: 0, height: 0 });
    expect(from).toBe("translate(0px, 0px) scale(1)");
  });
});

const BOX = {
  size: 240,
  startPadding: "6px",
  endPadding: "12px",
  startBorder: "1px",
  endBorder: "0px",
};

describe("revealKeyframes", () => {
  it("travels between a zero box and the measured one, on the block axis", () => {
    const [shut, open] = revealKeyframes("block", BOX);
    expect(shut).toEqual({
      height: "0px",
      paddingTop: "0px",
      paddingBottom: "0px",
      borderTopWidth: "0px",
      borderBottomWidth: "0px",
      opacity: 0,
    });
    expect(open).toEqual({
      height: "240px",
      paddingTop: "6px",
      paddingBottom: "12px",
      borderTopWidth: "1px",
      borderBottomWidth: "0px",
      opacity: 1,
    });
  });

  it("drives width and the horizontal edges on the inline axis", () => {
    const [shut, open] = revealKeyframes("inline", BOX);
    expect(Object.keys(shut).sort()).toEqual(
      ["borderLeftWidth", "borderRightWidth", "opacity", "paddingLeft", "paddingRight", "width"],
    );
    expect(open.width).toBe("240px");
    expect(open.paddingLeft).toBe("6px");
    expect(open.borderLeftWidth).toBe("1px");
    // Nothing vertical: a rail that also collapsed its height would fold away
    // upward on its way in.
    expect(open.height).toBeUndefined();
  });

  it("collapses padding and borders too, not just the size", () => {
    // Left at rest, a padded panel shuts onto a stub of empty card and an
    // accordion's header rule is left hanging over nothing.
    const [shut] = revealKeyframes("block", { ...BOX, startPadding: "1rem", endPadding: "1rem" });
    expect(shut.paddingTop).toBe("0px");
    expect(shut.paddingBottom).toBe("0px");
    expect(shut.borderTopWidth).toBe("0px");
  });
});

describe("flipDelta", () => {
  it("reports rightward and downward movement as positive dx/dy", () => {
    // A card that moved to a later column/row in the grid. If the sign
    // flipped here, every reorder would visibly slide the wrong direction.
    const { dx, dy } = flipDelta({ left: 0, top: 0 }, { left: 100, top: 50 });
    expect(dx).toBe(100);
    expect(dy).toBe(50);
  });

  it("reports leftward and upward movement as negative dx/dy", () => {
    const { dx, dy } = flipDelta({ left: 200, top: 150 }, { left: 80, top: 20 });
    expect(dx).toBe(-120);
    expect(dy).toBe(-130);
  });

  it("reports zero movement for a rect that stayed put", () => {
    const rect = { left: 40, top: 40 };
    expect(flipDelta(rect, rect)).toEqual({ dx: 0, dy: 0 });
  });

  it("treats a sub-threshold delta as unmoved so layout rounding never animates", () => {
    // Below FLIP_MOVE_THRESHOLD_PX this must read as a no-op — otherwise
    // every grid render plays a barely-visible twitch on cards that never
    // actually reordered.
    const justUnder = FLIP_MOVE_THRESHOLD_PX - 0.1;
    const { dx, dy } = flipDelta({ left: 0, top: 0 }, { left: justUnder, top: -justUnder });
    expect(dx).toBe(0);
    expect(dy).toBe(0);
  });

  it("still reports a delta right at the threshold", () => {
    const { dx } = flipDelta({ left: 0, top: 0 }, { left: FLIP_MOVE_THRESHOLD_PX, top: 0 });
    expect(dx).toBe(FLIP_MOVE_THRESHOLD_PX);
  });
});

describe("captureFlipPositions", () => {
  it("is a safe no-op over an empty iterable", () => {
    // A reorder helper wired up before the grid has any cards should not
    // throw on its first render.
    expect(captureFlipPositions([]).size).toBe(0);
  });

  it("keys the snapshot by element so playFlipTransition can look each one up again", () => {
    const el = document.createElement("div");
    document.body.append(el);
    Object.defineProperty(el, "getBoundingClientRect", {
      value: () => ({ left: 10, top: 20, right: 0, bottom: 0, width: 0, height: 0, x: 10, y: 20, toJSON() {} }),
    });
    const snapshot = captureFlipPositions([el]);
    expect(snapshot.get(el)).toMatchObject({ left: 10, top: 20 });
    el.remove();
  });
});

describe("cardTurnStyle", () => {
  it("rotates a played card a half turn and leaves an unplayed one square on", () => {
    expect(cardTurnStyle(true).transform).toBe("rotateY(180deg)");
    // Explicitly rotateY(0deg) rather than "none": the card has to travel back
    // when a draw is cancelled, and a transition needs two transforms to
    // interpolate between.
    expect(cardTurnStyle(false).transform).toBe("rotateY(0deg)");
  });

  it("takes long enough to be seen rotating rather than swapping faces", () => {
    expect(CARD_TURN_MS).toBeGreaterThan(400);
    expect(cardTurnStyle(true).transitionDuration).toBe(`${CARD_TURN_MS}ms`);
  });

  it("keeps the back face under reduced motion, and only drops the travel", () => {
    withReducedMotion(() => {
      const style = cardTurnStyle(true);
      expect(style.transitionDuration).toBe("0ms");
      // The rotation is state, not decoration — a reader who asked for less
      // motion must still end up looking at the back of a played card.
      expect(style.transform).toBe("rotateY(180deg)");
    });
  });
});

describe("playFlipTransition", () => {
  /** A connected element that reports `rect` when measured and has a spy for Web Animations. */
  function movableCard(rect: { left: number; top: number }, connected = true) {
    const el = document.createElement("div");
    if (connected) document.body.append(el);
    Object.defineProperty(el, "getBoundingClientRect", { value: () => rect as DOMRect });
    const animate = vi.fn();
    el.animate = animate as unknown as typeof el.animate;
    return { el, animate };
  }

  it("slides a card that moved from where it was to where it is", () => {
    // Moved 100px right and 50px down: it starts 100px left and 50px up of its
    // new place and settles at rest. A flipped sign slides every reorder the wrong way.
    const { el, animate } = movableCard({ left: 100, top: 50 });
    playFlipTransition(new Map([[el, { left: 0, top: 0 }]]));
    expect(animate).toHaveBeenCalledOnce();
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames).toEqual([{ transform: "translate(-100px, -50px)" }, { transform: REST_TRANSFORM }]);
    el.remove();
  });

  it("leaves a card that did not move alone", () => {
    const { el, animate } = movableCard({ left: 40, top: 40 });
    playFlipTransition(new Map([[el, { left: 40, top: 40 }]]));
    expect(animate).not.toHaveBeenCalled();
    el.remove();
  });

  it("is a no-op under prefers-reduced-motion, without touching the DOM at all", () => {
    withReducedMotion(() => {
      const el = document.createElement("div");
      document.body.append(el);
      const getRect = vi.fn(() => ({ left: 0, top: 0 }) as DOMRect);
      Object.defineProperty(el, "getBoundingClientRect", { value: getRect });
      const snapshot: FlipSnapshot = new Map([[el, { left: 999, top: 999 }]]);
      playFlipTransition(snapshot);
      // Reduced motion bails before it re-measures anything, so a user who
      // asked the OS for no motion never pays for the layout read either.
      expect(getRect).not.toHaveBeenCalled();
      el.remove();
    });
  });

  it("does not animate an element that has since left the document", () => {
    // A reorder can be followed immediately by a delete — the FLIP snapshot
    // captured before both mutations may point at an element the delete just removed.
    const { el, animate } = movableCard({ left: 100, top: 100 }, false);
    playFlipTransition(new Map([[el, { left: 0, top: 0 }]]));
    expect(animate).not.toHaveBeenCalled();
  });
});

describe("drawerTransition / railTransition", () => {
  it("hands control back immediately where Web Animations is unavailable", () => {
    // jsdom has no `animate`, which is also the reduced-motion path: the panel
    // opens, it just does not travel. Vue still has to be told the transition ended.
    for (const hooks of [drawerTransition(), railTransition()]) {
      const el = document.createElement("div");
      const entered = vi.fn();
      const left = vi.fn();
      hooks.onEnter(el, entered);
      hooks.onLeave(el, left);
      expect(entered).toHaveBeenCalledOnce();
      expect(left).toHaveBeenCalledOnce();
      expect(hooks.css).toBe(false);
    }
  });
});

describe("drawerTransition travelling", () => {
  /** A bordered, padded drawer 100px tall inside, with a spy standing in for Web Animations. */
  function drawer() {
    const el = document.createElement("div");
    el.style.paddingTop = "4px";
    el.style.paddingBottom = "6px";
    el.style.borderStyle = "solid";
    el.style.borderTopWidth = "2px";
    el.style.borderBottomWidth = "1px";
    el.style.overflow = "auto";
    Object.defineProperty(el, "scrollHeight", { value: 100 });
    document.body.append(el); // computed borders only resolve on an attached element
    const animate = vi.fn(() => ({ finished: Promise.resolve() }) as unknown as Animation);
    el.animate = animate as unknown as typeof el.animate;
    return { el, animate };
  }
  afterEach(() => {
    document.body.innerHTML = "";
  });
  const framesOf = (animate: ReturnType<typeof vi.fn>) => (animate.mock.calls[0] as unknown as [Keyframe[]])[0];

  it("opens from a shut box to the content's height plus its borders", () => {
    // scrollHeight leaves the borders out, so a bordered drawer measured naively
    // opens a hairline short and clips its last row.
    const { el, animate } = drawer();
    drawerTransition().onEnter(el, () => {});
    const [shut, open] = framesOf(animate);
    expect(shut.height).toBe("0px");
    expect(open.height).toBe("103px");
  });

  it("closes the other way, from open to shut", () => {
    const { el, animate } = drawer();
    drawerTransition().onLeave(el, () => {});
    const [from, to] = framesOf(animate);
    expect(from.height).toBe("103px");
    expect(to.height).toBe("0px");
  });

  it("clips while it travels, gives the overflow back afterwards and tells Vue it is done", async () => {
    const { el } = drawer();
    const done = vi.fn();
    drawerTransition().onEnter(el, done);
    expect(el.style.overflow).toBe("hidden");
    await Promise.resolve();
    await Promise.resolve();
    expect(el.style.overflow).toBe("auto");
    expect(done).toHaveBeenCalledOnce();
  });
});

describe("revealIfOutOfView", () => {
  /** An IntersectionObserver that reports whatever the test says, once. */
  function observeAs(isIntersecting: boolean) {
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() {
          this.callback([{ isIntersecting }]);
        }
        disconnect = disconnect;
      },
    );
    return disconnect;
  }
  afterEach(() => vi.unstubAllGlobals());

  it("scrolls an element that is off screen into view, nearest edge, and stops watching", () => {
    const disconnect = observeAs(false);
    const el = document.createElement("div");
    const scrollIntoView = vi.fn();
    el.scrollIntoView = scrollIntoView;
    revealIfOutOfView(el);
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest", inline: "nearest", behavior: "smooth" });
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("leaves an element that is already on screen where it is", () => {
    observeAs(true);
    const el = document.createElement("div");
    const scrollIntoView = vi.fn();
    el.scrollIntoView = scrollIntoView;
    revealIfOutOfView(el);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("jumps instead of gliding under reduced motion", () => {
    observeAs(false);
    withReducedMotion(() => {
      const el = document.createElement("div");
      const scrollIntoView = vi.fn();
      el.scrollIntoView = scrollIntoView;
      revealIfOutOfView(el);
      expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
    });
  });
});

describe("resizeDuration", () => {
  it("gives a short hop the drawer's time and never less", () => {
    expect(resizeDuration(0)).toBe(200);
    expect(resizeDuration(40)).toBe(200);
  });

  it("gives distance more time, so a long unroll is seen to travel", () => {
    // The soundboard widget's ~640px crossing is the measured reference point.
    expect(resizeDuration(640)).toBe(340);
    expect(resizeDuration(300)).toBeGreaterThan(resizeDuration(100));
  });

  it("stops growing past a screen's worth of travel", () => {
    expect(resizeDuration(5000)).toBe(380);
  });

  it("times a collapse by how far it travels, not by its sign", () => {
    expect(resizeDuration(-640)).toBe(resizeDuration(640));
  });
});

describe("playBlockResize", () => {
  /** An element with a fixed measured height and a spy standing in for Web Animations. */
  function panel(height: number) {
    const el = document.createElement("div");
    Object.defineProperty(el, "getBoundingClientRect", {
      value: () => ({ height }) as DOMRect,
    });
    let settle: () => void = () => {};
    let fail: (reason: unknown) => void = () => {};
    const finished = new Promise<void>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    const cancel = vi.fn(() => fail(new DOMException("cancelled", "AbortError")));
    const animate = vi.fn(() => ({ finished, cancel }) as unknown as Animation);
    return { el, animate, settle, fail, cancel };
  }

  /** Let a settled or rejected `finished` reach its handlers. */
  async function flush() {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }

  it("reports done at once where Web Animations is unavailable", () => {
    // The test DOM, and anyone who asked for reduced motion: the card is simply
    // at its new height, and the caller still hears that it is at rest.
    const { el } = panel(600);
    const done = vi.fn();
    playBlockResize(el, 200, done);
    expect(done).toHaveBeenCalledOnce();
  });

  it("does not animate a height that did not change", () => {
    const { el, animate } = panel(300);
    el.animate = animate as unknown as typeof el.animate;
    const done = vi.fn();
    playBlockResize(el, 300, done);
    expect(animate).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledOnce();
  });

  it("travels from the old height to the measured new one, clipped on the way", async () => {
    const { el, animate, settle } = panel(600);
    el.animate = animate as unknown as typeof el.animate;
    el.style.overflow = "visible";
    const done = vi.fn();
    playBlockResize(el, 200, done);

    expect(animate).toHaveBeenCalledWith(
      [
        { height: "200px", maxHeight: "none" },
        { height: "600px", maxHeight: "none" },
      ],
      expect.objectContaining({ duration: resizeDuration(400) }),
    );
    expect(el.style.overflow).toBe("hidden");
    expect(done).not.toHaveBeenCalled();

    settle();
    await Promise.resolve();
    await Promise.resolve();
    // Restored, not blanked: the panel had an overflow of its own.
    expect(el.style.overflow).toBe("visible");
    expect(done).toHaveBeenCalledOnce();
  });

  it("still reports done when the animation is cancelled", async () => {
    // A cancelled animation rejects. A caller waiting on `done` to drop its
    // "in flight" state would otherwise wait forever.
    const { el, animate, fail } = panel(600);
    el.animate = animate as unknown as typeof el.animate;
    const done = vi.fn();
    playBlockResize(el, 200, done);
    fail(new DOMException("cancelled", "AbortError"));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });

  it("holds max-height open for the journey, so a ceiling cannot clamp it", () => {
    // Rolling up, the panel regains `max-h-*` the instant its state flips. An
    // animated height above that ceiling is clamped to it for the whole run:
    // the card snapped shut and then animated nothing.
    const { el, animate } = panel(304);
    el.animate = animate as unknown as typeof el.animate;
    playBlockResize(el, 800);
    const [keyframes] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(keyframes.every((frame) => frame.maxHeight === "none")).toBe(true);
  });

  it("replaces a run in flight instead of stacking on it", async () => {
    // A double-click. The first run must not report rest while the second is
    // travelling, and must not leave its `hidden` behind as the value to restore.
    const el = document.createElement("div");
    Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ height: 600 }) as DOMRect });
    el.style.overflow = "visible";

    const runs: Array<{ settle: () => void; cancel: ReturnType<typeof vi.fn> }> = [];
    el.animate = vi.fn(() => {
      let settle: () => void = () => {};
      let fail: (reason: unknown) => void = () => {};
      const finished = new Promise<void>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
      const cancel = vi.fn(() => fail(new DOMException("cancelled", "AbortError")));
      runs.push({ settle, cancel });
      return { finished, cancel } as unknown as Animation;
    }) as unknown as typeof el.animate;

    const first = vi.fn();
    const second = vi.fn();
    playBlockResize(el, 200, first);
    playBlockResize(el, 400, second);

    expect(runs[0].cancel).toHaveBeenCalledOnce();
    await flush();
    // The cancelled run is silent: no `done`, and the panel is still clipped
    // for the run that replaced it.
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(el.style.overflow).toBe("hidden");

    runs[1].settle();
    await flush();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
    // What the panel had before the *first* run, not the `hidden` that run wrote.
    expect(el.style.overflow).toBe("visible");
  });

  it("measures the destination only after cancelling the run in flight", () => {
    // Measured first, the "destination" would be whatever height the old
    // animation happened to be passing through.
    const order: string[] = [];
    const el = document.createElement("div");
    Object.defineProperty(el, "getBoundingClientRect", {
      value: () => {
        order.push("measure");
        return { height: 600 } as DOMRect;
      },
    });
    el.animate = vi.fn(
      () =>
        ({
          finished: new Promise<void>(() => {}),
          cancel: () => order.push("cancel"),
        }) as unknown as Animation,
    ) as unknown as typeof el.animate;

    playBlockResize(el, 200);
    order.length = 0;
    playBlockResize(el, 400);
    expect(order).toEqual(["cancel", "measure"]);
  });
});

describe("travelMs", () => {
  it("is 140 ms per 64 px, floored at 260 and capped at 900", () => {
    expect(travelMs(64)).toBe(260);
    expect(travelMs(320)).toBe(700);
    expect(travelMs(1)).toBe(260);
    expect(travelMs(5000)).toBe(900);
    expect(travelMs(-320)).toBe(700);
  });
});

describe("travel", () => {
  // Fails on a hang: a caller chains "then the dice roll" on this, so an environment that cannot animate must not
  // leave the promise pending.
  it("resolves at once where Web Animations is absent", async () => {
    const el = document.createElement("div");
    (el as unknown as { animate?: unknown }).animate = undefined;
    await expect(travel(el, [{ x: -64, y: 0 }], 300)).resolves.toBeUndefined();
  });

  it("resolves at once under reduced motion without animating", async () => {
    const el = document.createElement("div");
    const animate = vi.fn();
    (el as unknown as { animate: unknown }).animate = animate;
    let result: Promise<void> | null = null;
    withReducedMotion(() => { result = travel(el, [{ x: -64, y: 0 }], 300); });
    await expect(result).resolves.toBeUndefined();
    expect(animate).not.toHaveBeenCalled();
  });

  it("slides through the given offsets and ends at rest, resolving when the animation settles", async () => {
    const el = document.createElement("div");
    let finish: () => void = () => {};
    const animate = vi.fn(() => ({ finished: new Promise<void>((r) => { finish = r; }) }));
    (el as unknown as { animate: unknown }).animate = animate;
    let settled = false;
    const run = travel(el, [{ x: -64, y: 0 }, { x: -64, y: -64 }], 400).then(() => { settled = true; });
    expect(animate).toHaveBeenCalledWith(
      [
        { transform: "translate(-64px, 0px)" },
        { transform: "translate(-64px, -64px)" },
        { transform: "translate(0px, 0px)" },
      ],
      expect.objectContaining({ duration: 400 }),
    );
    await Promise.resolve();
    expect(settled).toBe(false);
    finish();
    await run;
    expect(settled).toBe(true);
  });

  it("resolves when the animation is cancelled, which rejects its finished promise", async () => {
    const el = document.createElement("div");
    (el as unknown as { animate: unknown }).animate = () => ({ finished: Promise.reject(new Error("cancel")) });
    await expect(travel(el, [{ x: 10, y: 0 }], 300)).resolves.toBeUndefined();
  });
});
