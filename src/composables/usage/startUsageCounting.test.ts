import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";
import { drain, resetUsageBuffer } from "@/lib/usage/usageBuffer";
import { startUsageCounting, startUsageSignalsAfterPaint, USAGE_SIGNALS_DELAY_MS } from "./startUsageCounting";

const auth = {
  isAuthenticated: true,
  childLinkLoaded: true,
  isChildAccount: false,
  isAppAdmin: false,
};
const app = { userMode: "dm" as "dm" | "player" | "" };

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

beforeEach(() => {
  resetUsageBuffer();
  Object.assign(auth, { isAuthenticated: true, childLinkLoaded: true, isChildAccount: false, isAppAdmin: false });
  app.userMode = "dm";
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
});
