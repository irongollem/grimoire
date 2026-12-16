import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: { isDM: true },
  appUi: { playingAs: false },
  rule: { value: true },
}));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => mocks.auth }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => mocks.appUi }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => mocks.rule }));

import { useLootDropChoice, useLootDropPolicy } from "./useLootDropChoice";

beforeEach(() => {
  mocks.auth.isDM = true;
  mocks.appUi.playingAs = false;
  mocks.rule.value = true;
  useLootDropChoice().resolve(null);
});

describe("the DM is asked about a batch only while the rule is on", () => {
  // Fails if a gate is dropped: a player, or a table without the rule, would be asked to hand out loot.
  it.each([
    ["the rule is off", () => { mocks.rule.value = false; }],
    ["the sender is a player", () => { mocks.auth.isDM = false; }],
    ["the DM is playing a character at the table", () => { mocks.appUi.playingAs = true; }],
  ])("is not asked when %s", (_why, setup) => {
    setup();
    expect(useLootDropPolicy().asks.value).toBe(false);
  });

  it("the DM with the rule on is asked", () => {
    expect(useLootDropPolicy().asks.value).toBe(true);
  });
});

describe("asking", () => {
  // Fails if the answer does not reach the waiting caller.
  it("resolves with the DM's choice and closes the question", async () => {
    const { ask, request, resolve } = useLootDropChoice();
    const pending = ask("3\u00d7 Rope");
    expect(request.value?.itemLabel).toBe("3\u00d7 Rope");
    resolve({ mode: "free" });
    await expect(pending).resolves.toEqual({ mode: "free" });
    expect(request.value).toBeNull();
  });

  // Fails if a second question orphans the first promise: its caller would wait forever.
  it("a second question cancels the first", async () => {
    const { ask, resolve } = useLootDropChoice();
    const first = ask("Rope");
    void ask("Ruby");
    await expect(first).resolves.toBeNull();
    resolve(null);
  });
});
