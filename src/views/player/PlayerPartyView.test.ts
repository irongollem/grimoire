import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { systemOffers, type GameFeature, type GameSystemKey } from "@/systems/registry";
import PlayerPartyView from "./PlayerPartyView.vue";

const mocks = vi.hoisted(() => ({
  system: "dnd5e-2024",
  lg: false,
  newToYou: [] as { npc: { id: string }; kind: string }[],
  inLedger: true,
  unreadError: false,
  ready: true,
  companions: null as null | { value: { id: string; combat_ready: boolean }[] },
}));

vi.mock("vue-router", () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: "pm1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: null }) }));
vi.mock("@/composables/rules/useGameSystem", () => ({
  useGameSystem: () => ({ offers: (feature: string) => systemOffers(mocks.system as GameSystemKey, feature as GameFeature) }),
}));
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref([{ id: "pm1", name: "Brann" }]), isLoading: ref(false) }),
}));
vi.mock("@/composables/encounters/useCompanions", async () => {
  const { ref } = await import("vue");
  mocks.companions = ref([]);
  return { useCompanions: () => ({ data: mocks.companions }) };
});
vi.mock("@/composables/npcs/useNpcs", () => ({
  useSharedNpcs: () => ({
    // n2 is met through a place's shared NPCs: the server returns it though its own audience does not list the character.
    data: ref([
      { id: "n1", name: "Mira", audience: "party", audience_members: [] },
      { id: "n2", name: "Odo", audience: "nobody", audience_members: [] },
    ]),
    isLoading: ref(false),
  }),
}));
vi.mock("@/composables/npcs/useNpcReveals", () => ({
  useMyNpcRevealMoments: () => ({ data: ref(new Map()), isLoading: ref(false) }),
}));
vi.mock("@/composables/player/useMyUnread", () => ({
  useMyUnread: () => ({ data: ref(mocks.unreadError ? undefined : []), isError: ref(mocks.unreadError) }),
  unreadIdsOf: () => new Set<string>(),
}));
vi.mock("@/composables/player/useReadItems", () => ({
  useReadItems: () => ({ isNew: () => false, readAt: ref(new Map()), isError: ref(false) }),
  useMarkRead: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/player/useNewToYou", () => ({
  useNewToYou: (npcs: { value: unknown[] }) => ({
    ready: ref(mocks.ready),
    entries: ref(mocks.newToYou),
    ledger: mocks.inLedger ? npcs : ref([]),
    turn: vi.fn(),
  }),
  toNewToYouItem: vi.fn(),
}));
vi.mock("@/composables/player/usePlayerPeople", () => ({
  usePlayerPeople: (npcs: { value: unknown[] }) => ({
    getRating: () => 0,
    place: () => null,
    places: ref([]),
    sortOptions: ref([]),
    effectiveSortBy: ref("name"),
    activeFilterCount: ref(0),
    groups: ref([]),
    groupsPending: ref(false),
    people: mocks.inLedger ? npcs : ref([]),
  }),
}));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useAbove: () => ref(mocks.lg),
}));

const stub = (name: string) => ({ name, template: `<div data-test="${name}" />` });
const stubs = {
  PeopleCompanyStrip: { name: "PeopleCompanyStrip", props: ["canAdd"], emits: ["add"], template: '<div data-test="PeopleCompanyStrip" />' },
  PeopleLedger: stub("PeopleLedger"),
  PeopleToolbar: stub("PeopleToolbar"),
  NewToYouStrip: { name: "NewToYouStrip", emits: ["open", "turned"], template: '<div data-test="NewToYouStrip" />' },
  PeopleDetailPane: { name: "PeopleDetailPane", props: ["npc", "place"], template: '<aside data-test="PeopleDetailPane">{{ npc.name }}</aside>' },
  PeopleWaitingPane: { name: "PeopleWaitingPane", props: ["count"], template: '<aside data-test="PeopleWaitingPane">{{ count }}</aside>' },
  PeopleFilterSheet: stub("PeopleFilterSheet"),
  PartyMemberLightbox: stub("PartyMemberLightbox"),
  PlayerNpcLightbox: stub("PlayerNpcLightbox"),
  PlayerPartyCompanionLightbox: { name: "PlayerPartyCompanionLightbox", props: ["companion"], template: "<div />" },
  CompanionForm: stub("CompanionForm"),
  ImageLightbox: stub("ImageLightbox"),
};

function mountView() {
  return mount(PlayerPartyView, { global: { stubs } });
}

beforeEach(() => {
  setActivePinia(createPinia());
  mocks.system = "dnd5e-2024";
  mocks.lg = false;
  mocks.newToYou = [];
  mocks.inLedger = true;
  mocks.unreadError = false;
  mocks.ready = true;
});

describe("PlayerPartyView", () => {
  // #934: the People tab carries the neutral NPC ledger as well as the party, so a
  // Generic campaign keeps the ledger and loses only the company.
  // Adding a companion lives on the company's own rubric now, not in a page header.
  it("keeps the company strip in a system with a party, and its add opens the companion form", async () => {
    const w = mountView();
    const strip = w.findComponent({ name: "PeopleCompanyStrip" });
    expect(strip.props("canAdd")).toBe(true);
    expect(w.find('[data-test="CompanionForm"]').exists()).toBe(false);
    strip.vm.$emit("add");
    await w.vm.$nextTick();
    expect(w.find('[data-test="CompanionForm"]').exists()).toBe(true);
  });

  it("in a Generic campaign drops the company but keeps the NPC ledger", () => {
    mocks.system = "generic";
    const w = mountView();
    expect(w.find('[data-test="PeopleCompanyStrip"]').exists()).toBe(false);
    expect(w.find('[data-test="PeopleLedger"]').exists()).toBe(true);
  });

  // Bug caught: the page re-tested the audience on what get_player_visible_npcs returned and dropped every NPC
  // the character meets through a place (is_npcs_shared) rather than by name.
  it("shows a person the server returned through a place, though their own audience does not list the character", async () => {
    mocks.lg = true;
    mocks.inLedger = false;
    mocks.newToYou = [{ npc: { id: "n2" }, kind: "new" }];
    const w = mountView();
    w.findComponent({ name: "NewToYouStrip" }).vm.$emit("open", "n2");
    await w.vm.$nextTick();
    expect(w.find('[data-test="PeopleDetailPane"]').text()).toBe("Odo");
  });

  // From lg up there is no lightbox, only the pane beside the ledger. It used to
  // accept only ledger people, so opening a card in "New to you" showed nothing,
  // and with everyone still new the page sat in a 28rem column beside empty space.
  it("from lg up, a person opened from New to you shows in the pane while the ledger is empty", async () => {
    mocks.lg = true;
    mocks.inLedger = false;
    mocks.newToYou = [{ npc: { id: "n1" }, kind: "new" }];
    const w = mountView();
    expect(w.find('[data-test="PeopleDetailPane"]').exists()).toBe(false);
    w.findComponent({ name: "NewToYouStrip" }).vm.$emit("open", "n1");
    await w.vm.$nextTick();
    expect(w.find('[data-test="PeopleDetailPane"]').text()).toBe("Mira");
  });

  // The canvas "Player People", frame 03: the pane never disappears from lg up,
  // so the layout does not jump when the first card is turned.
  it("from lg up, with nobody selected, the waiting pane stands beside the ledger and counts who is waiting", () => {
    mocks.lg = true;
    mocks.inLedger = false;
    mocks.newToYou = [{ npc: { id: "n1" }, kind: "new" }];
    const w = mountView();
    expect(w.find('[data-test="PeopleWaitingPane"]').text()).toBe("1");
  });

  it("below lg there is no pane beside the ledger, waiting or otherwise", () => {
    const w = mountView();
    expect(w.find('[data-test="PeopleWaitingPane"]').exists()).toBe(false);
    expect(w.find('[data-test="PeopleDetailPane"]').exists()).toBe(false);
  });

  // Bug caught: the card held a copy of the row as tapped, so its own Joining / Elsewhere and HP writes never showed.
  it("shows the companion card the row as it is now, not as it was tapped", async () => {
    mocks.companions!.value = [{ id: "c1", combat_ready: true }];
    const w = mountView();
    w.findComponent({ name: "PeopleCompanyStrip" }).vm.$emit("open-companion", mocks.companions!.value[0]);
    mocks.companions!.value = [{ id: "c1", combat_ready: false }];
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "PlayerPartyCompanionLightbox" }).props("companion")).toEqual({ id: "c1", combat_ready: false });
  });

  // Fails if a failed get_my_unread leaves the ledger on its skeleton for good (the page never classifies without the
  // unread set) with the failure shown nowhere.
  it("says the people could not be loaded when the unread read fails, instead of a skeleton forever", () => {
    mocks.unreadError = true;
    mocks.ready = false;
    const w = mountView();
    expect(w.text()).toContain("Your people could not be loaded");
    expect(w.find('[data-test="PeopleLedger"]').exists()).toBe(false);
  });
});
