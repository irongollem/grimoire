import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import PlayerRollModeControl from "@/components/player/PlayerRollModeControl.vue";
import { setNextRollMode } from "@/composables/dice/useNextRollMode";
import type { DmRuling } from "@/rules/dmRulings";

vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useBreakpoint", async (orig) => ({ ...(await orig<object>()), useBelow: () => ref(false) }));

const CANCEL = "They cancel out: those rolls will be normal.";
const advantageRuling: DmRuling = { id: "r1", mode: "advantage", ends: "next_roll", reason: "High ground on the cart" };
// PHB 2014 "Conditions": Exhaustion level 1 is disadvantage on ability checks.
const exhausted = { conditions: [{ name: "Exhaustion", level: 1 }] };

function mountControl(creature: { conditions: { name: string; level?: number }[] }, rulings: DmRuling[]) {
  return mount(PlayerRollModeControl, { props: { creature, shown: ["ability checks"], rulings } });
}

describe("PlayerRollModeControl rulings (#1437 t11)", () => {
  beforeEach(() => setNextRollMode("normal"));

  it("names the DM's ruling with the reason they gave", () => {
    const text = mountControl({ conditions: [] }, [advantageRuling]).text();
    expect(text).toContain("Your DM gave you advantage on your next roll (High ground on the cart).");
  });

  it("says they cancel out when a ruling's advantage meets a condition's disadvantage, with the pick on Normal", () => {
    const text = mountControl(exhausted, [advantageRuling]).text();
    expect(text).toContain("Exhaustion 1: disadvantage on ability checks.");
    expect(text).toContain(CANCEL);
  });

  it("stays quiet about cancelling when a ruling's advantage meets no disadvantage", () => {
    expect(mountControl({ conditions: [] }, [advantageRuling]).text()).not.toContain(CANCEL);
  });

  it("still says they cancel out when the player's own pick is the advantage", () => {
    setNextRollMode("advantage");
    expect(mountControl(exhausted, []).text()).toContain(CANCEL);
  });
});

describe("PlayerRollModeControl on the Hearth", () => {
  // Bug caught: the tip line back in the Vitals card, pushing Attacks off a phone's first screen.
  it("shows the press-and-hold tip on the sheet but not in the compact row", () => {
    const mountAs = (flat: boolean) => mount(PlayerRollModeControl, { props: { creature: { conditions: [] }, shown: ["ability checks"], flat } }).text();
    expect(mountAs(false)).toContain("Tip: press and hold");
    expect(mountAs(true)).not.toContain("Tip: press and hold");
  });
});
