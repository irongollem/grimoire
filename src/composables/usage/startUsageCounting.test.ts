import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";
import { drain, resetUsageBuffer } from "@/lib/usage/usageBuffer";
import { startUsageCounting } from "./startUsageCounting";

const auth = {
  isAuthenticated: true,
  childLinkLoaded: true,
  isChildAccount: false,
  isAppAdmin: false,
};
const app = { userMode: "dm" as "dm" | "player" | "" };

vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => app }));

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
