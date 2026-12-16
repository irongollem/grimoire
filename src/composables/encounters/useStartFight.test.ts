// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";

const h = vi.hoisted(() => ({ mutateAsync: vi.fn(), error: vi.fn() }));
const usage = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: usage.count }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useCreateEncounter: () => ({ mutateAsync: h.mutateAsync }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.error, fromError: (e: unknown) => String(e) }) }));

import { useStartFight } from "./useStartFight";

function setup() {
  return effectScope().run(() => useStartFight())!;
}

describe("useStartFight", () => {
  beforeEach(() => vi.clearAllMocks());

  // #1125 decision 9: the fight is anchored where the party stands, so the Play screen seats them from exploring.
  it("creates an empty encounter at the place and hands back its id", async () => {
    h.mutateAsync.mockResolvedValue({ id: "e9" });
    await expect(setup().startFightAt("crypt", "Crypt fight")).resolves.toBe("e9");
    expect(h.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ name: "Crypt fight", location_id: "crypt", combatants: [] }));
    expect(usage.count).toHaveBeenCalledExactlyOnceWith("action", "fight_setup");
  });

  it("tells the DM when the encounter could not be made, and hands back nothing to set up", async () => {
    h.mutateAsync.mockRejectedValue(new Error("offline"));
    const fight = setup();
    await expect(fight.startFightAt("crypt", "Crypt fight")).resolves.toBeNull();
    expect(h.error).toHaveBeenCalled();
    expect(fight.starting.value).toBe(false);
    expect(usage.count).not.toHaveBeenCalled();
  });
});
