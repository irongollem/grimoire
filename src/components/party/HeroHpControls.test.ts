import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HeroHpControls from "./HeroHpControls.vue";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember } from "@/types/party.types";

const update = vi.hoisted(() => vi.fn());
const grantsState = vi.hoisted(() => ({ ready: true }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/composables/features/useGrantedClassFeatures", async (orig) => ({ ...(await orig<object>()), useCampaignGrants: () => ({ ready: { get value() { return grantsState.ready; } }, grantedFor: () => [], settled: () => Promise.resolve() }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: { value: true } }) }));

/** A standing hero at 5 of 10 hit points. */
function hero(over: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "m1",
    name: "Mira",
    ruleset: "2014",
    conditions: [],
    class_choices: {},
    origin_grants: { species: null, background: null },
    skill_proficiencies: {},
    level: 3,
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
    current_hp: 5,
    max_hp: 10,
    temp_hp: 0,
    death_save_successes: 0,
    death_save_failures: 0,
    ...over,
  } as unknown as PartyMember;
}

const mountControls = (member: PartyMember, density: "card" | "compact" = "card") => mount(HeroHpControls, { props: { member, density } });
type Controls = ReturnType<typeof mountControls>;

async function press(w: Controls, amount: number, label: string) {
  await w.find("input[type=number]").setValue(amount);
  const button = w.findAll("button").find((b) => b.text() === label || b.attributes("aria-label") === label);
  await button!.trigger("click");
  await flushPromises();
}
const written = () => update.mock.calls[0][0].update;

beforeEach(() => {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
  update.mockReset();
  update.mockResolvedValue(undefined);
  grantsState.ready = true;
});

describe("HeroHpControls", () => {
  it("damage spends temporary hit points before real ones", async () => {
    // PHB 2014 "Temporary Hit Points": 3 temp absorbs 3 of the 5, the other 2 come off 10 HP.
    await press(mountControls(hero({ current_hp: 10, temp_hp: 3 })), 5, "Damage");
    expect(update.mock.calls[0][0]).toMatchObject({ id: "m1", update: { current_hp: 8, temp_hp: 0 } });
  });

  it("clears the amount box after a damage, so the next click does not repeat it", async () => {
    const w = mountControls(hero());
    await press(w, 2, "Damage");
    expect((w.find("input[type=number]").element as HTMLInputElement).value).toBe("0");
  });

  it("writes nothing for a zero or negative amount", async () => {
    const w = mountControls(hero());
    await press(w, 0, "Damage");
    await press(w, -4, "Heal");
    await press(w, 0, "+Temp");
    expect(update).not.toHaveBeenCalled();
  });

  it("healing never lifts a character above their maximum", async () => {
    await press(mountControls(hero({ current_hp: 8 })), 9, "Heal");
    expect(written().current_hp).toBe(10);
  });

  it("refuses to heal the dead without writing", async () => {
    await press(mountControls(hero({ current_hp: 0, death_save_failures: 3 })), 6, "Heal");
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    [3, 5],
    [8, 8],
  ])("temporary hit points do not stack: %i offered on 5 keeps %i", async (offered, kept) => {
    // PHB 2014 "Temporary Hit Points": new temp HP replace the old only if higher.
    await press(mountControls(hero({ temp_hp: 5 })), offered, "+Temp");
    expect(written().temp_hp).toBe(kept);
  });

  // Bug: a shaped druid's damage comes off their own hit points and the beast never moves.
  it("damages the beast's pool while wild-shaped, leaving the druid's own hit points", async () => {
    const form = { monster_id: "wolf", beast_name: "Wolf", beast_hp: 11, beast_max_hp: 11 };
    await press(mountControls(hero({ wildshape_state: form as PartyMember["wildshape_state"] })), 4, "Damage");
    expect(written().current_hp).toBe(5);
    expect(written().wildshape_state).toMatchObject({ beast_hp: 7 });
  });

  // PHB 2014 "Damage at 0 Hit Points": one death save failure, two from a critical hit.
  it.each([
    [false, 1],
    [true, 2],
  ])("damage at 0 HP, critical %s, adds %i failed death save(s)", async (critical, failures) => {
    const w = mountControls(hero({ current_hp: 0 }), "compact");
    if (critical) await w.find("input[type=checkbox]").setValue(true);
    await press(w, 3, "Damage Mira");
    expect(written().death_save_failures).toBe(failures);
  });

  it.each([
    [{ current_hp: 0, death_save_failures: 1 }, true],
    [{ current_hp: 0, death_save_failures: 3 }, false],
    [{ current_hp: 5 }, false],
  ])("offers the critical hit only to the dying: %o", (state, offered) => {
    expect(mountControls(hero(state), "compact").find("input[type=checkbox]").exists()).toBe(offered);
  });

  // Bug: the icon buttons are wired the wrong way round, so plus takes hit points away.
  it.each([
    ["Damage Mira", 3],
    ["Heal Mira", 7],
  ])("compact %s writes %i current hit points from 5", async (label, hp) => {
    await press(mountControls(hero(), "compact"), 2, label);
    expect(written().current_hp).toBe(hp);
  });

  // Bug: with the features still loading the maximum is only the hit dice part, and a hit or a heal saved current hit points capped to it.
  it.each(["Damage", "Heal"])("writes nothing on %s before the maximum is known", async (label) => {
    grantsState.ready = false;
    await press(mountControls(hero()), 3, label);
    expect(update).not.toHaveBeenCalled();
  });
});
