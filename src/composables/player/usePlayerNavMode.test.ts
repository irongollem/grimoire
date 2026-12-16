import { afterEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick } from "vue";
import { usePlayerNavMode } from "./usePlayerNavMode";

interface Screen {
  widthRem: number;
  finePointer: boolean;
}

/** Answers a media query for the screen, clause by clause, so the queries under test are read rather than recognised. */
function answer(query: string, screen: Screen): boolean {
  const negated = query.startsWith("not (");
  const body = negated ? query.slice("not (".length, -1) : query;
  const holds = body.split(" and ").every((clause) => {
    if (clause === "(any-pointer: fine)") return screen.finePointer;
    const width = clause.match(/^\(width >= (\d+)rem\)$/);
    if (!width) throw new Error(`unknown media clause: ${clause}`);
    return screen.widthRem >= Number(width[1]);
  });
  return negated ? !holds : holds;
}

function fakeScreen(initial: Screen) {
  let screen = initial;
  const lists: { query: string; listeners: Set<(e: { matches: boolean }) => void> }[] = [];
  vi.stubGlobal("matchMedia", (query: string) => {
    const list = { query, listeners: new Set<(e: { matches: boolean }) => void>() };
    lists.push(list);
    return {
      get matches() {
        return answer(query, screen);
      },
      addEventListener: (_: string, listener: (e: { matches: boolean }) => void) => list.listeners.add(listener),
      removeEventListener: (_: string, listener: (e: { matches: boolean }) => void) => list.listeners.delete(listener),
    };
  });
  return (next: Screen) => {
    screen = next;
    for (const list of lists) for (const listener of list.listeners) listener({ matches: answer(list.query, screen) });
  };
}

const scope = () => effectScope();
let running: ReturnType<typeof scope> | null = null;
function mode() {
  running = scope();
  const value = running.run(() => usePlayerNavMode());
  if (!value) throw new Error("scope did not run");
  return value;
}

afterEach(() => {
  running?.stop();
  vi.unstubAllGlobals();
});

describe("usePlayerNavMode (#1437 y5)", () => {
  // Design: fine pointer at md (48rem) and up is the sidebar; otherwise 64rem and up is the rail; else the bar.
  // Bug caught: a boundary off by one step, a phone given the rail, or a touchscreen laptop (#575) locked out of the sidebar.
  it.each([
    [24, false, "bar"],
    [63, false, "bar"],
    [64, false, "rail"],
    [80, false, "rail"],
    [47, true, "bar"],
    [48, true, "sidebar"],
    [80, true, "sidebar"],
  ])("at %drem with a fine pointer %s it is the %s", (widthRem, finePointer, expected) => {
    fakeScreen({ widthRem, finePointer });
    expect(mode().value).toBe(expected);
  });

  // Bug caught: the mode read once at setup, so a trackpad attached to an iPad leaves the rail up.
  it("follows a pointer attached while the page is open", async () => {
    const change = fakeScreen({ widthRem: 74, finePointer: false });
    const current = mode();
    expect(current.value).toBe("rail");
    change({ widthRem: 74, finePointer: true });
    await nextTick();
    expect(current.value).toBe("sidebar");
  });
});
