import { shallowMount } from "@vue/test-utils";
import { nextTick, ref, shallowRef } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import PlayerCharacterView from "./PlayerCharacterView.vue";

const state = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  isDruid: false,
  session: null as null | { data: { value: unknown }; isLoading: { value: boolean } },
}));

// The lazy tabs' chunks would still be loading when the test world is torn down.
vi.mock("@/components/common/feedback/lazyPanel", () => ({ lazyPanel: () => ({ render: () => null }) }));
vi.mock("vue-router", () => ({
  useRoute: () => ({ query: state.query }),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: "pm-1", isDM: false, user: { id: "u1" } }) }));
vi.mock("@/aiTable/public/table", () => ({ useTableUiStore: () => ({ playingAs: false, playingAsMemberId: null }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1", activeCampaign: null }) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref([{ id: "pm-1", name: "Bram", owner_user_id: "u1", campaign_id: null }]), isPending: ref(false) }),
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ usePlayerSessionState: () => state.session }));
vi.mock("@/composables/rules/useRuleset", () => ({ provideCharacterRuleset: vi.fn() }));
vi.mock("@/composables/rules/useRules", () => ({
  useRules: () => ({ data: ref([]) }),
  usePlayerVisibleRules: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/party/useCharacterRolls", () => ({
  useCharacterRolls: () => ({
    rolls: {},
    activeWildshape: ref(null),
    beastMonster: ref(null),
    effectiveScores: ref({}),
    overrideScores: ref(undefined),
    saves: ref({}),
    abilityCheckBonus: ref(null),
    lastRoll: ref(null),
  }),
}));
vi.mock("@/composables/player/useWildshapeDruid", () => ({ useWildshapeDruid: () => ({ isDruid: ref(state.isDruid) }) }));
vi.mock("@/composables/party/useCaretaking", () => ({
  useCaretaking: () => ({ loaded: ref(true), handOver: ref(null), isMindingThis: ref(false) }),
}));
vi.mock("@/composables/memorials/useMemorials", () => ({ useCampaignMemorials: () => ({ data: ref([]) }) }));
vi.mock("@/composables/features/useCharacterFeatures", () => ({ useCharacterFeatures: () => ({ granted: ref([]) }) }));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [] }) }));
vi.mock("@/rules/features/unlocks", () => ({ holdsUnlock: () => false }));

const running = (isRunning: boolean) => ({ isRunning });
const session = { data: shallowRef<unknown>(undefined), isLoading: ref(false) };

beforeEach(() => {
  state.query = {};
  state.isDruid = false;
  session.data.value = running(false);
  session.isLoading.value = false;
  state.session = session;
});

const page = (props: { memberId?: string } = {}) =>
  shallowMount(PlayerCharacterView, { props, global: { renderStubDefaultSlot: true } });
type Page = ReturnType<typeof page>;
const tabs = (w: Page) => w.findComponent(SegmentedControl);
// SegmentedControl is generic, which leaves its wrapper's prop names untyped.
const tabProps = (w: Page) => tabs(w).props() as unknown as { options: { label: string }[]; modelValue: string };
const order = (w: Page) => tabProps(w).options.map((o) => o.label);
const open = (w: Page) => tabProps(w).modelValue;
const hasTable = (w: Page) => w.findComponent(AbilityScoreTable).exists();

describe("PlayerCharacterView during a session (#1437 y3)", () => {
  it("leads with Combat and leaves out the abilities the Hearth already shows", () => {
    session.data.value = running(true);
    const w = page();
    expect(order(w)).toEqual(["Combat", "Features", "Skills", "Lore"]);
    expect(open(w)).toBe("combat");
    expect(hasTable(w)).toBe(false);
  });

  it("keeps Wild Shape last for a druid, not ahead of Combat", () => {
    state.isDruid = true;
    session.data.value = running(true);
    expect(order(page())).toEqual(["Combat", "Features", "Skills", "Lore", "Wild Shape"]);
  });

  it("opens on Skills with the ability table between sessions", () => {
    const w = page();
    expect(order(w)).toEqual(["Skills", "Features", "Combat", "Lore"]);
    expect(open(w)).toBe("skills");
    expect(hasTable(w)).toBe(true);
  });

  it("opens the tab a link asks for, even in play", () => {
    session.data.value = running(true);
    state.query = { tab: "lore" };
    expect(open(page())).toBe("lore");
  });

  it("leaves the DM's party page as it was while their player's table sits", () => {
    session.data.value = running(true);
    const w = page({ memberId: "pm-1" });
    expect(order(w)[0]).toBe("Skills");
    expect(open(w)).toBe("skills");
    expect(hasTable(w)).toBe(true);
    expect(w.find("[data-columns]").exists()).toBe(false);
  });

  it("gives the player's own sheet the side-by-side layout of a landscape tablet", () => {
    expect(page().find("[data-columns]").exists()).toBe(true);
  });

  it("draws no tabs or table to swap away while the session state is still loading", async () => {
    session.data.value = undefined;
    session.isLoading.value = true;
    const w = page();
    expect(tabs(w).exists()).toBe(false);
    expect(hasTable(w)).toBe(false);

    session.data.value = running(true);
    session.isLoading.value = false;
    await nextTick();
    expect(open(w)).toBe("combat");
  });

  it("still draws the sheet when the answer never comes (no campaign, or offline)", () => {
    session.data.value = undefined;
    const w = page();
    expect(open(w)).toBe("skills");
    expect(hasTable(w)).toBe(true);
  });

  it("does not pull the tab out from under a reader when the session starts", async () => {
    const w = page();
    session.data.value = running(true);
    await nextTick();
    expect(open(w)).toBe("skills");
    expect(order(w)[0]).toBe("Combat");
  });

  it("does not wait on a session before drawing the DM's party page", () => {
    session.data.value = undefined;
    session.isLoading.value = true;
    expect(tabs(page({ memberId: "pm-1" })).exists()).toBe(true);
  });
});
