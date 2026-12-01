import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerHpControls from "./PlayerHpControls.vue";
import type { PartyMember } from "@/types/party.types";

const h = vi.hoisted(() => ({ known: true, update: vi.fn(), error: vi.fn() }));
vi.mock("@/composables/party/useHpMax", async () => {
  const kit = await import("@/test/hpMaxFake");
  return { ...kit.hpMaxFake({ features: [kit.TOUGHNESS], known: () => h.known }), HP_MAX_UNKNOWN: "not loaded" };
});
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: h.update }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ rollConcentrationSave: vi.fn(), endConcentration: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), error: h.error }) }));

// 40 from hit dice, +5 Dwarven Toughness, at full health.
const member = {
  id: "pm1", name: "Brun", max_hp: 40, current_hp: 45, temp_hp: 0, conditions: [], death_save_successes: 0, death_save_failures: 0, concentration: null,
} as unknown as PartyMember;

async function press(button: "Damage" | "Heal") {
  const wrapper = mount(PlayerHpControls, { props: { member } });
  await wrapper.find("input").setValue("5");
  await wrapper.findAll("button").find((b) => b.text() === button)?.trigger("click");
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  h.known = true;
  h.update.mockReset();
  h.error.mockReset();
});

describe("PlayerHpControls", () => {
  it("takes damage from the composed maximum", async () => {
    await press("Damage");
    expect(h.update).toHaveBeenCalledWith({ id: "pm1", update: { current_hp: 40 } });
  });

  // Bug: while features or gear were loading, the pools capped 45 to the stored 40, so 5 damage saved 35.
  it.each(["Damage", "Heal"] as const)("writes nothing on %s while the maximum is unknown, and keeps the typed amount", async (button) => {
    h.known = false;
    const wrapper = await press(button);
    expect(h.update).not.toHaveBeenCalled();
    expect(h.error).toHaveBeenCalledWith("not loaded");
    expect(wrapper.find("input").element.value).toBe("5");
  });
});
