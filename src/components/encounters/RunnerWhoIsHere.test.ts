import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";

const h = await vi.hoisted(async () => {
  const { ref } = await import("vue");
  return {
    synced: ref(true),
    online: ref<string[]>([]),
    members: ref<{ user_id: string; role: string; party_member_id: string | null; display_name: string | null }[]>([]),
    party: ref<{ id: string; player_name?: string; ai_speaks?: boolean; ai_stands_in?: boolean }[]>([]),
    running: ref(true),
  };
});
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: h.members }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({
  useCampaignPresence: () => ({ synced: h.synced, isOnline: (id: string) => h.online.value.includes(id) }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({ useActiveParty: () => ({ data: h.party }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  useCampaignSession: () => ({ isRunning: h.running, loaded: { value: true } }),
}));

import RunnerWhoIsHere from "./RunnerWhoIsHere.vue";
import { useHeroesWhoRoll } from "@/composables/encounters/useHeroesWhoRoll";

enableAutoUnmount(afterEach);

const hero = (partyMemberId: string, name: string) => ({ partyMemberId, name, portraitUrl: null, portraitFocalPoint: null });
const heroes = [hero("pm-1", "Mira"), hero("pm-2", "Tob"), hero("pm-3", "Ash")];
const seat = (user_id: string, party_member_id: string | null, role = "player") => ({ user_id, role, party_member_id, display_name: `${user_id} name` });

/** Opens the list and returns each hero's row as text. */
async function listed(testRun = false) {
  const wrapper = mount(RunnerWhoIsHere, { props: { heroes, testRun }, attachTo: document.body });
  await wrapper.get("button").trigger("click");
  await flushPromises();
  return [...document.body.querySelectorAll('[role="dialog"] li')].map((li) => li.textContent ?? "");
}

beforeEach(() => {
  h.synced.value = true;
  h.running.value = true;
  // pm-1 has a player, pm-2 is played by the AI though its player is seated, pm-3 has nobody.
  h.members.value = [seat("dm", null, "dm"), seat("u1", "pm-1"), seat("u2", "pm-2")];
  h.party.value = [{ id: "pm-1" }, { id: "pm-2", ai_speaks: true, ai_stands_in: true }, { id: "pm-3" }];
  h.online.value = ["dm"];
});

describe("RunnerWhoIsHere", () => {
  it("waits for players when only the DM is connected, and calls no stand-in or unclaimed hero away", async () => {
    const rows = await listed();
    expect(document.body.textContent).toContain("Waiting for players");
    expect(rows[0]).toContain("u1 name");
    expect(rows[0]).toContain("Away");
    expect(rows[1]).toContain("AI stand-in");
    expect(rows[2]).toContain("No player");
    expect(rows.slice(1).join()).not.toContain("Away");
  });

  // Nobody connected dims every face, the stand-in's and the unclaimed hero's too.
  it.each([
    ["nobody is connected", ["dm"], 3],
    ["the player is here", ["dm", "u1"], 0],
  ])("fades the right faces when %s", (_name, online, faded) => {
    h.online.value = online;
    expect(mount(RunnerWhoIsHere, { props: { heroes, testRun: false } }).findAll(".hero-face.is-faded")).toHaveLength(faded);
  });

  it("calls nobody away before presence has synced", async () => {
    h.synced.value = false;
    const rows = await listed();
    expect(rows.join()).not.toContain("Away");
    expect(document.body.textContent).not.toContain("Waiting for players");
  });

  it("says only the DM is here on a test run, with no list to open", () => {
    h.online.value = ["dm", "u1"];
    const wrapper = mount(RunnerWhoIsHere, { props: { heroes, testRun: true } });
    expect(wrapper.text()).toBe("Only you");
    expect(wrapper.find("button").exists()).toBe(false);
  });

  it("says there is no session when none is open", () => {
    h.running.value = false;
    expect(mount(RunnerWhoIsHere, { props: { heroes, testRun: false } }).text()).toBe("Only you · no session");
  });

  it("shows the count only on a phone", () => {
    h.online.value = ["dm", "u1"];
    expect(mount(RunnerWhoIsHere, { props: { heroes, testRun: false, compact: true } }).text()).toBe("1/1");
  });

  // A co-DM's character sits out; the DM being connected must not stand in for its new player.
  it("judges the player's seat, not a co-DM's on the same character", async () => {
    h.members.value = [seat("dm", "pm-1", "dm"), seat("u1", "pm-1")];
    expect((await listed())[0]).toContain("Away");
  });

  it("shows a hero on a co-DM's own seat as here while that account is connected", async () => {
    h.members.value = [seat("dm", "pm-1", "dm")];
    expect((await listed())[0]).toContain("Here");
  });
});

describe("useHeroesWhoRoll", () => {
  // #1437: "nobody online" before the first sync had the app roll for players who were there.
  it("is unknown until presence has synced", () => {
    h.synced.value = false;
    expect(useHeroesWhoRoll().value).toBeUndefined();
  });

  it("waits for no roll from a seat only a co-DM holds", () => {
    h.members.value = [seat("dm", "pm-1", "dm")];
    expect(useHeroesWhoRoll().value?.size).toBe(0);
  });
});
