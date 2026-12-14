import { flushPromises, mount } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerCampaignsSheet from "./PlayerCampaignsSheet.vue";

const TOKEN = "3f2b6c1e-9a4d-4e8b-b1c2-0d5e7f8a9b10";

const state = vi.hoisted(() => ({
  memberships: undefined as Array<{ campaign_id: string; role: string; party_member_id: string | null }> | undefined,
  pool: [] as Array<{ id: string; name: string }>,
  poolPending: false,
  party: [] as Array<{ id: string; name: string }>,
  push: vi.fn(),
  playingAs: false,
  log: [] as string[],
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ refreshMembership: async (id: string) => { state.log.push(`membership:${id}`); } }) }));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ activeCampaignId: "kind", switchToCampaign: (c: { id: string }) => state.log.push(`campaign:${c.id}`) }),
}));
vi.mock("@/composables/useModeSwitch", () => ({ useModeSwitch: () => ({ switchMode: async (mode: string) => { state.log.push(`mode:${mode}`); } }) }));
vi.mock("@/aiTable/public/table", () => ({
  useTableUiStore: () => ({
    get playingAs() { return state.playingAs; },
    exitTablePlay: () => state.log.push("leave-seat"),
  }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({
  usePlayerCampaigns: () => ({
    data: ref([
      { id: "kind", name: "The Kind Country" },
      { id: "well", name: "Sugarwell" },
    ]),
  }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useMyMemberships: () => ({ data: ref(state.memberships) }) }));
vi.mock("@/composables/party/useCharacterPool", () => ({
  useCharacterPool: () => ({ data: ref(state.pool), isPending: ref(state.poolPending) }),
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref(state.party) }) }));

beforeEach(() => {
  state.memberships = [
    { campaign_id: "kind", role: "player", party_member_id: "bram" },
    { campaign_id: "well", role: "player", party_member_id: "pip" },
  ];
  state.pool = [{ id: "bram", name: "Bram" }, { id: "pip", name: "Pip" }];
  state.poolPending = false;
  state.party = [];
  state.push.mockReset();
  state.playingAs = false;
  state.log = [];
});

const sheet = () =>
  mount(PlayerCampaignsSheet, {
    props: { open: true },
    global: { stubs: { teleport: true, transition: false, PaywallModal: true } },
  });

/** A campaign's row, by its name. */
const row = (w: ReturnType<typeof sheet>, name: string) => w.findAll("button").find((b) => b.text().includes(name))!;
const line = (w: ReturnType<typeof sheet>, name: string) => {
  const found = row(w, name).find('[data-testid="playing-line"]');
  return found.exists() ? found.text() : null;
};

describe("PlayerCampaignsSheet: who is played where", () => {
  it("names the character of each campaign's own seat, not the same one on every row", () => {
    const w = sheet();
    expect(line(w, "The Kind Country")).toBe("Playing Bram");
    expect(line(w, "Sugarwell")).toBe("Playing Pip");
  });

  it("says a seat with no character has none", () => {
    state.memberships![1].party_member_id = null;
    expect(line(sheet(), "Sugarwell")).toBe("No character yet");
  });

  it("claims nothing about a seat before the memberships are read", () => {
    state.memberships = undefined;
    const w = sheet();
    expect(line(w, "The Kind Country")).toBeNull();
    expect(line(w, "Sugarwell")).toBeNull();
  });

  it("finds a character looked after for someone else in the active campaign's party", () => {
    state.pool = [];
    state.party = [{ id: "bram", name: "Bram" }];
    expect(line(sheet(), "The Kind Country")).toBe("Playing Bram");
  });

  it("does not look another campaign's seat up in the active party", () => {
    state.pool = [];
    state.party = [{ id: "pip", name: "Somebody else's Pip" }];
    expect(line(sheet(), "Sugarwell")).toBe("Playing a character");
  });

  it("stays quiet while the player's characters are still loading, rather than 'a character'", () => {
    state.pool = [];
    state.poolPending = true;
    expect(line(sheet(), "Sugarwell")).toBeNull();
  });

  it("marks only the campaign in play as 'here now'", () => {
    const w = sheet();
    expect(row(w, "The Kind Country").text()).toContain("here now");
    expect(row(w, "Sugarwell").text()).not.toContain("here now");
  });
});

describe("PlayerCampaignsSheet: joining by invite", () => {
  async function join(w: ReturnType<typeof sheet>, value: string) {
    await w.find("input").setValue(value);
    await w.find("form").trigger("submit");
    await flushPromises();
  }

  it("takes a pasted link to the join page and closes the sheet over it", async () => {
    const w = sheet();
    await join(w, `https://app.example/join/${TOKEN}`);
    expect(state.push).toHaveBeenCalledWith(`/join/${TOKEN}`);
    expect(w.emitted("update:open")).toEqual([[false]]);
  });

  it("says what is wrong with a bad code and stays put", async () => {
    const w = sheet();
    await join(w, "sugarwell");
    expect(w.find('[role="alert"]').text()).toContain("valid invite");
    expect(state.push).not.toHaveBeenCalled();
    expect(w.emitted("update:open")).toBeUndefined();
  });

  it("does not reopen with the last code and its complaint still there", async () => {
    const w = sheet();
    await join(w, "sugarwell");
    await w.setProps({ open: false });
    await w.setProps({ open: true });
    await nextTick();
    expect((w.find("input").element as HTMLInputElement).value).toBe("");
    expect(w.find('[role="alert"]').exists()).toBe(false);
  });
});

describe("PlayerCampaignsSheet: switching campaign", () => {
  it("switches a player and leaves them on their page", async () => {
    await row(sheet(), "Sugarwell").trigger("click");
    await flushPromises();
    expect(state.log).toEqual(["campaign:well", "membership:well"]);
    expect(state.push).not.toHaveBeenCalled();
  });

  // Bug caught: the old campaign's seat stays, so the pages of the new campaign follow a stranger's character.
  it("gives up the seat of a DM who was playing a character, and takes them to their own Hearth", async () => {
    state.playingAs = true;
    await row(sheet(), "Sugarwell").trigger("click");
    await flushPromises();
    expect(state.log).toEqual(["mode:player", "leave-seat", "campaign:well", "membership:well"]);
    expect(state.push).toHaveBeenCalledWith({ name: "play" });
  });
});
