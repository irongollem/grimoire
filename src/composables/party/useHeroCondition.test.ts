import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHeroCondition } from "./useHeroCondition";
import type { PartyMember } from "@/types/party.types";

const update = vi.hoisted(() => vi.fn());
const end = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/party/useConcentration", async (orig) => ({ ...(await orig<object>()), useConcentration: () => ({ endConcentration: end }) }));

const hero = (conditions: PartyMember["conditions"] = []) =>
  ({ id: "m1", conditions, concentration: { spellName: "Bless" } }) as unknown as PartyMember;

beforeEach(() => {
  update.mockReset();
  end.mockReset();
});

describe("addHeroCondition", () => {
  // Bug: a stunned cleric keeps Bless running because the sheet's path never asked.
  it.each([
    ["Stunned", 1],
    ["Prone", 0],
  ])("%s ends concentration %i time(s)", async (name, times) => {
    await useHeroCondition().addHeroCondition(hero(), name);
    expect(update).toHaveBeenCalledWith({ id: "m1", update: { conditions: [{ name }] } });
    expect(end).toHaveBeenCalledTimes(times);
  });

  // Bug: a party-wide pick replaces the record, so the spell that holds it and its end time are lost.
  it("leaves a condition the hero already has", async () => {
    await useHeroCondition().addHeroCondition(hero([{ name: "Stunned", source: { spell: "Power Word" } }] as unknown as PartyMember["conditions"]), "Stunned");
    expect(update).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });

  // Bug: a second forced march leaves an exhausted hero at level 1.
  it("adds a level of Exhaustion", async () => {
    await useHeroCondition().addHeroCondition(hero([{ name: "Exhaustion", level: 2 }]), "Exhaustion");
    expect(update.mock.calls[0]![0].update.conditions).toEqual([{ name: "Exhaustion", level: 3 }]);
  });
});
