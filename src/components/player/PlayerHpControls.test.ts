import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerHpControls from "./PlayerHpControls.vue";
import type { PartyMember } from "@/types/party.types";
import type { WildshapeState } from "@/types/encounter.types";

const h = vi.hoisted(() => ({ known: true, update: vi.fn(), error: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: h.count }));
vi.mock("@/composables/party/useHpMax", async () => {
  const kit = await import("@/test/hpMaxFake");
  return { ...kit.hpMaxFake({ features: [kit.TOUGHNESS], known: () => h.known }), HP_MAX_UNKNOWN: "not loaded" };
});
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: h.update }) }));
vi.mock("@/composables/party/useConcentration", () => ({ useConcentration: () => ({ concentrationAfterDamage: vi.fn() }) }));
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
  h.count.mockReset();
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

describe("PlayerHpControls usage counts", () => {
  // Bug caught: the count dropped, or sent as the wrong action, so the audit reads no sheet damage or heal.
  it.each([["Damage", "sheet_damage"], ["Heal", "sheet_heal"]] as const)("counts %s as %s once the write lands", async (button, action) => {
    await press(button);
    expect(h.count).toHaveBeenCalledExactlyOnceWith("action", action);
  });

  // Bug caught: the count moved before the write, so a write still in flight (or refused) reads as a used sheet.
  it.each(["Damage", "Heal"] as const)("counts nothing while the %s write is still pending", async (button) => {
    let land: (v?: unknown) => void = () => {};
    h.update.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    const wrapper = mount(PlayerHpControls, { props: { member } });
    await wrapper.find("input").setValue("5");
    await wrapper.findAll("button").find((b) => b.text() === button)?.trigger("click");
    await flushPromises();
    expect(h.update).toHaveBeenCalled();
    expect(h.count).not.toHaveBeenCalled();
    land();
    await flushPromises();
    expect(h.count).toHaveBeenCalledTimes(1);
  });

  // Bug caught: counting nothing when the heal goes to a beast form's pool (its own branch).
  it("counts a heal that goes to a Wild Shape form", async () => {
    const wildshape = { monster_id: "wolf", beast_name: "Wolf", beast_image_url: null, beast_hp: 3, beast_max_hp: 10, beast_ac: "13", beast_dex: 15 } as unknown as WildshapeState;
    const wrapper = mount(PlayerHpControls, { props: { member, wildshape } });
    await wrapper.find("input").setValue("2");
    await wrapper.findAll("button").find((b) => b.text() === "Heal")?.trigger("click");
    await flushPromises();
    expect(h.count).toHaveBeenCalledWith("action", "sheet_heal");
  });
});

describe("PlayerHpControls opened for one thing", () => {
  const entry = (intent: "damage" | "heal") => mount(PlayerHpControls, { props: { member: { ...member, current_hp: 20 }, intent } });

  // Bug caught: the Hearth's "+ Heal" entry offering Damage a thumb's width away, or losing Temp.
  it.each([["damage", ["Damage", "Temp"]], ["heal", ["Heal", "Temp"]]] as const)("offers only %s and Temp", (intent, labels) => {
    expect(entry(intent).findAll("button").map((b) => b.text())).toEqual(labels);
  });

  // Bug caught: Enter on the number pad doing nothing, or damaging from the heal entry.
  it.each([["damage", 15], ["heal", 25]] as const)("applies %s on Enter and says an amount was taken", async (intent, hp) => {
    const wrapper = entry(intent);
    await wrapper.find("input").setValue("5");
    await wrapper.find("input").trigger("keydown.enter");
    await flushPromises();
    expect(h.update).toHaveBeenCalledWith({ id: "pm1", update: { current_hp: hp } });
    expect(wrapper.emitted("applied")).toHaveLength(1);
  });

  // Bug caught: the entry closing on an amount that was not written, taking the typed number with it.
  it("stays open while the maximum is unknown", async () => {
    h.known = false;
    const wrapper = entry("damage");
    await wrapper.find("input").setValue("5");
    await wrapper.find("input").trigger("keydown.enter");
    await flushPromises();
    expect(wrapper.emitted("applied")).toBeUndefined();
  });
});
