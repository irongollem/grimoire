import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EncounterState, RunCombatant } from "@/types/encounter.types";
import HearthLiveBanner from "./HearthLiveBanner.vue";

const h = await vi.hoisted(async () => {
  const { shallowRef } = await import("vue");
  return { live: shallowRef<unknown>(null) };
});

vi.mock("@/composables/encounters/useEncounterLive", () => ({ liveState: h.live }));

const fighter = (instance_id: string, initiative: number | null, party_member_id: string) =>
  ({ instance_id, type: "player", party_member_id, name: party_member_id, initiative, faction_id: "players" }) as RunCombatant;

/** A fight in which `active` acts, with the player's hero ("me") at `initiative` among two allies (20 and 15). */
function fight(initiative: number | null, active = "p-me", round = 2) {
  h.live.value = {
    is_running: true,
    current_round: round,
    active_combatant_index: 0,
    active_combatant_instance_id: active,
    combatants_live: [fighter("p-me", initiative, "me"), fighter("p-a", 20, "a"), fighter("p-b", 15, "b")],
  } as EncounterState;
}

const banner = (named: { number: number | null; title: string | null } = { number: 11, title: null }) =>
  shallowMount(HearthLiveBanner, { props: { memberId: "me", ...named } });
const line = () => banner().find('[role="status"]').text();

beforeEach(() => {
  h.live.value = null;
});

describe("HearthLiveBanner", () => {
  // Bug caught: a hero who joins without initiative is told where they stand instead of being asked to roll.
  it.each([1, 3])("asks a hero with no initiative to roll in round %i", (round) => {
    fight(null, "p-a", round);
    expect(line()).toBe(`Round ${round}: roll for initiative`);
  });

  // Bug caught: a turn, or the one before it, read as waiting; a roll of 0 read as no roll.
  it.each([
    [0, "p-me", "Round 2: it's your turn"],
    [18, "p-a", "Round 2: your turn is next"],
  ])("says so when the player has to act (initiative %i)", (initiative, active, text) => {
    fight(initiative, active);
    expect(line()).toBe(text);
  });

  // Bug caught: the player no longer told whose turn theirs follows, or the way into the fight gone meanwhile.
  it("says who the player is waiting on, with the way into the fight", () => {
    fight(5, "p-a");
    const wrapper = banner();
    expect(wrapper.find('[role="status"]').text()).toBe("Round 2 · you're up after b");
    expect(wrapper.find('[label="Join the fight"]').exists()).toBe(true);
  });

  // Bug caught: "up after" with nobody in it for the first in the order, who has no one before them.
  it("says it is waiting when nobody can be named before the player", () => {
    fight(30, "p-a");
    expect(line()).toBe("Round 2 · waiting for your turn");
  });

  // Bug caught: a turn promised to a character who is not in the fight.
  it("names the session for a character who is not in the fight", () => {
    fight(5, "p-a");
    const wrapper = shallowMount(HearthLiveBanner, { props: { memberId: "elsewhere", number: 11, title: null } });
    expect(wrapper.find('[role="status"]').text()).toBe("Session 11");
    expect(wrapper.find('[label="Join the fight"]').exists()).toBe(true);
  });

  // Bug caught: a button into a fight that is not running, or an unnamed session showing an empty line.
  it.each([
    [{ number: 11, title: "Into the Mere" }, "Session 11: Into the Mere"],
    [{ number: null, title: null }, "The session is underway"],
  ])("is the session's name alone out of a fight", (named, text) => {
    const wrapper = banner(named);
    expect(wrapper.text()).toBe(text);
    expect(wrapper.find('[label="Join the fight"]').exists()).toBe(false);
  });
});
