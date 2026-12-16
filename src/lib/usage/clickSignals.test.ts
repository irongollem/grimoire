// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ClickSignal, installClickSignals } from "./clickSignals";

let dispose: (() => void) | null = null;
let signals: unknown[][];

function setup() {
  signals = [];
  dispose = installClickSignals((...args) => signals.push(args));
}

function click(el: Element, x = 10, y = 10) {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
}

function add(html: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  return wrap.firstElementChild as HTMLElement;
}

const kinds = () => signals.map((s) => s[0] as ClickSignal);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
  setup();
});
afterEach(() => {
  dispose?.();
  dispose = null;
  vi.useRealTimers();
});

describe("rage clicks", () => {
  it("fires on three fast clicks close together", () => {
    const d = add("<div></div>");
    click(d, 10, 10);
    vi.advanceTimersByTime(200);
    click(d, 14, 12);
    vi.advanceTimersByTime(200);
    click(d, 12, 8);
    expect(kinds()).toEqual(["rage_click"]);
  });

  it("does not fire when the three clicks are spread over more than a second", () => {
    const d = add("<div></div>");
    click(d);
    vi.advanceTimersByTime(600);
    click(d);
    vi.advanceTimersByTime(600);
    click(d);
    expect(kinds()).toEqual([]);
  });

  it("does not fire when a click lands more than 24px from the first", () => {
    const d = add("<div></div>");
    click(d, 0, 0);
    click(d, 5, 5);
    click(d, 40, 0);
    expect(kinds()).toEqual([]);
  });

  it("fires once for a burst of ten rapid clicks", () => {
    const d = add("<div></div>");
    for (let i = 0; i < 10; i++) {
      click(d);
      vi.advanceTimersByTime(50);
    }
    expect(kinds()).toEqual(["rage_click"]);
  });

  it("keeps absorbing a long unbroken burst instead of firing every second", () => {
    const d = add("<div></div>");
    for (let i = 0; i < 30; i++) {
      click(d);
      vi.advanceTimersByTime(100);
    }
    expect(kinds()).toEqual(["rage_click"]);
  });

  it("fires again after a pause and a new burst", () => {
    const d = add("<div></div>");
    for (let i = 0; i < 3; i++) click(d);
    vi.advanceTimersByTime(2000);
    for (let i = 0; i < 3; i++) click(d);
    expect(kinds()).toEqual(["rage_click", "rage_click"]);
  });
});

describe("dead clicks", () => {
  it("fires for a button that does nothing", () => {
    click(add("<button>Save</button>"));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual(["dead_click"]);
  });

  it("does not fire when the DOM changes after the click", async () => {
    const b = add("<button>Open</button>");
    click(b);
    document.body.appendChild(document.createElement("section"));
    await Promise.resolve();
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("does not fire when the address changes without any event (router push)", () => {
    const b = add("<button>Go</button>");
    click(b);
    history.pushState({}, "", "/somewhere-else");
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("does not fire when focus moves to another element", () => {
    const b = add("<button>Edit</button>");
    const field = add("<textarea></textarea>") as HTMLTextAreaElement;
    click(b);
    field.focus();
    field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("still fires when focus lands on the element that already had it", () => {
    const b = add("<button>Same</button>");
    b.focus();
    click(b);
    b.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual(["dead_click"]);
  });

  it("does not fire when the page scrolls", () => {
    click(add("<button>Down</button>"));
    document.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it.each(["input", "change"])("does not fire when a %s event follows", (type) => {
    const box = add('<input type="checkbox" />');
    click(box);
    box.dispatchEvent(new Event(type, { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it.each(["popstate", "hashchange", "pagehide"])("does not fire after window %s", (type) => {
    click(add("<button>Back</button>"));
    window.dispatchEvent(new Event(type));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("still fires if the response comes after the one second window", () => {
    click(add("<button>Slow</button>"));
    vi.advanceTimersByTime(1000);
    document.body.appendChild(document.createElement("p"));
    expect(kinds()).toEqual(["dead_click"]);
  });

  it("ignores a disabled button and an aria-disabled one", () => {
    click(add("<button disabled>No</button>"));
    click(add('<button aria-disabled="true">No</button>'));
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("ignores a click inside data-usage-quiet", () => {
    const wrap = add('<div data-usage-quiet><button>Copy</button></div>');
    click(wrap.querySelector("button") as Element);
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("ignores plain text, divs, textareas and text inputs", () => {
    click(add("<div>just text</div>"), 0, 0);
    click(add("<p>paragraph</p>"), 100, 0);
    click(add("<textarea></textarea>"), 200, 0);
    click(add('<input type="text" />'), 300, 0);
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual([]);
  });

  it("counts a click on a span inside a button as a click on the button", () => {
    const b = add("<button><span>Label</span></button>");
    click(b.querySelector("span") as Element);
    vi.advanceTimersByTime(1000);
    expect(kinds()).toEqual(["dead_click"]);
  });
});

describe("dispose", () => {
  it("cancels a pending dead click and ignores later clicks", () => {
    const b = add("<button>Save</button>");
    click(b);
    dispose?.();
    for (let i = 0; i < 3; i++) click(b);
    vi.advanceTimersByTime(5000);
    expect(kinds()).toEqual([]);
  });
});

describe("privacy", () => {
  it("hands onSignal the kind and nothing else, even for a button full of text and data", () => {
    const b = add(
      '<button id="secret-id" class="c" data-token="abc123" value="v">Private note text</button>',
    );
    click(b, 5, 5);
    vi.advanceTimersByTime(1000);
    for (let i = 0; i < 3; i++) click(b, 5, 5);
    expect(signals).toEqual([["dead_click"], ["rage_click"]]);
    expect(signals.every((args) => args.length === 1)).toBe(true);
  });
});
