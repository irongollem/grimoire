import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import type { Router } from "vue-router";
import { drain, resetUsageBuffer } from "@/lib/usage/usageBuffer";
// Loaded up front so the dynamic import the timer makes is a cache hit and the "loads nothing" cases below are not vacuous.
import "./usageSignals";
import { startUsageCounting, startUsageSignalsAfterPaint, USAGE_SIGNALS_DELAY_MS } from "./startUsageCounting";

const auth = reactive({
  user: { id: "u1" } as { id: string } | null,
  isAuthenticated: true,
  childLinkLoaded: true,
  isChildAccount: false,
  isAppAdmin: false,
});
const app = reactive({ userMode: "dm" as "dm" | "player" | "" });

vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => app }));

const startUsageFlushing = vi.fn();
const installClickSignals = vi.fn();
vi.mock("@/lib/usage/usageFlush", () => ({ startUsageFlushing: () => startUsageFlushing() }));
vi.mock("@/lib/usage/clickSignals", () => ({ installClickSignals: () => installClickSignals() }));

type Hook = (to: { name?: unknown }, from: unknown, failure?: unknown) => void;
let hook: Hook;

function navigate(name: unknown, failure?: unknown) {
  hook({ name }, {}, failure);
}

beforeEach(async () => {
  resetUsageBuffer();
  Object.assign(auth, { user: { id: "u1" }, isAuthenticated: true, childLinkLoaded: true, isChildAccount: false, isAppAdmin: false });
  app.userMode = "dm";
  // A watcher a previous test left waiting wakes on the reset above: let it finish before the mocks are cleared.
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  startUsageFlushing.mockClear();
  installClickSignals.mockClear();
  const router = { afterEach: (fn: Hook) => (hook = fn) } as unknown as Router;
  startUsageCounting(router);
});

describe("startUsageCounting", () => {
  it("counts a route by its name, under the lens the account is in", () => {
    navigate("npc-detail");
    app.userMode = "player";
    navigate("play-home");
    expect(drain()).toEqual([
      { kind: "route", name: "npc-detail", lens: "dm", n: 1 },
      { kind: "route", name: "play-home", lens: "player", n: 1 },
    ]);
  });

  it.each([
    ["signed out", { isAuthenticated: false }],
    ["before the child link has loaded", { childLinkLoaded: false }],
    ["a child account", { isChildAccount: true }],
    ["the app admin", { isAppAdmin: true }],
  ])("counts nothing for %s", (_label, patch) => {
    Object.assign(auth, patch);
    navigate("npc-detail");
    expect(drain()).toEqual([]);
  });

  it("counts nothing before the lens is known", () => {
    app.userMode = "";
    navigate("npc-detail");
    expect(drain()).toEqual([]);
  });

  // Bug caught: counts made as one account sent under the next session (sign-out, or another account on the same tab).
  it("drops what is held when the account changes or signs out", async () => {
    navigate("npc-detail");
    auth.user = null;
    await nextTick();
    expect(drain()).toEqual([]);
    auth.user = { id: "u2" };
    navigate("npcs");
    auth.user = { id: "u3" };
    await nextTick();
    expect(drain()).toEqual([]);
  });

  it("does not count a failed navigation or a route without a name", () => {
    navigate("npc-detail", new Error("cancelled"));
    navigate(undefined);
    expect(drain()).toEqual([]);
  });
});

describe("startUsageSignalsAfterPaint", () => {
  it("loads the flusher and the click detectors only after the first minute", async () => {
    vi.useFakeTimers();
    try {
      startUsageSignalsAfterPaint({ currentRoute: { value: { name: "npcs" } } } as unknown as Router);
      await vi.advanceTimersByTimeAsync(USAGE_SIGNALS_DELAY_MS - 1);
      expect(startUsageFlushing).not.toHaveBeenCalled();
      expect(installClickSignals).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(startUsageFlushing).toHaveBeenCalledTimes(1);
      expect(installClickSignals).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // Bug caught: two chunks fetched and click listeners installed for visitors whose counts are thrown away.
  it.each([
    ["signed out", { isAuthenticated: false }],
    ["a child account", { isChildAccount: true }],
    ["the app admin", { isAppAdmin: true }],
  ])("loads nothing for %s, even after the delay", async (_label, patch) => {
    vi.useFakeTimers();
    try {
      Object.assign(auth, patch);
      startUsageSignalsAfterPaint({ currentRoute: { value: { name: "npcs" } } } as unknown as Router);
      await vi.advanceTimersByTimeAsync(USAGE_SIGNALS_DELAY_MS + 10_000);
      expect(startUsageFlushing).not.toHaveBeenCalled();
      expect(installClickSignals).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts when a visitor signs in after the delay", async () => {
    vi.useFakeTimers();
    try {
      auth.isAuthenticated = false;
      startUsageSignalsAfterPaint({ currentRoute: { value: { name: "npcs" } } } as unknown as Router);
      await vi.advanceTimersByTimeAsync(USAGE_SIGNALS_DELAY_MS + 1_000);
      expect(startUsageFlushing).not.toHaveBeenCalled();
      auth.isAuthenticated = true;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(startUsageFlushing).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
