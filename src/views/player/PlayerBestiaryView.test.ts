import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerBestiaryView from "./PlayerBestiaryView.vue";

const mocks = vi.hoisted(() => ({
  discoveries: [] as { id: string; monster_id: string | null; library_monster_id: string | null; audience: string; audience_members: string[] }[],
  asked: [] as string[][],
}));

vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({
  usePlayerDiscoveries: () => ({ data: ref(mocks.discoveries), isLoading: ref(false) }),
  useAutoDiscoverMonsters: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/player/useReadItems", () => ({ useMarkRead: () => ({ mutate: vi.fn() }) }));
vi.mock("@/composables/player/useMyUnread", () => ({ useIsUnread: () => () => false }));
vi.mock("@/composables/player/usePinnedForms", () => ({
  usePinnedForms: () => ({ data: ref([]) }),
  useTogglePinnedForm: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ is2024: ref(false), ruleset: ref("2014") }) }));
vi.mock("@/composables/player/useWildshapeDruid", () => ({
  useWildshapeDruid: () => ({ isDruid: ref(false), isCircleOfMoon: ref(false), rules: ref({ maxCr: 0, flyAllowed: false, swimAllowed: false }), maxCrDisplay: ref("0") }),
}));
vi.mock("@/composables/monsters/useWildShapeCandidates", () => ({ useWildShapeCandidates: () => ({ data: ref([]) }) }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({
  usePlayerMonstersByIds: (ids: MaybeRefOrGetter<string[]>) => {
    mocks.asked.push(toValue(ids));
    return { data: computed(() => new Map()), isLoading: ref(false) };
  },
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "pm1", name: "Brann" }]) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSpeaker: () => ({ speakerName: () => "Brann" }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: vi.fn() }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: vi.fn() }) }));

const stubs = {
  VirtualGrid: true,
  ListSkeleton: true,
  AppModal: true,
  PlayerNotesWidget: true,
  MonsterFormCard: true,
  MiniPortraitOverlay: true,
  PortraitOnRequest: true,
  FocalImage: true,
};

beforeEach(() => {
  setActivePinia(createPinia());
  mocks.asked = [];
});

describe("PlayerBestiaryView", () => {
  // Bug caught: the view re-tested `visible_to` on what get_player_discoveries returned (against the played character
  // only), second-guessing a server that already answered for that reader.
  it("resolves every discovery the server returned, whatever its own audience says", async () => {
    mocks.discoveries = [
      { id: "d1", monster_id: null, library_monster_id: "srd_wolf", audience: "party", audience_members: [] },
      { id: "d2", monster_id: "11111111-1111-4111-8111-111111111111", library_monster_id: null, audience: "members", audience_members: ["someone-else"] },
    ];
    const { useTableUiStore } = await import("@/aiTable/public/table");
    useTableUiStore().enterTablePlay("pm1");
    mount(PlayerBestiaryView, { global: { stubs } });
    expect(mocks.asked.at(-1)).toEqual(["srd_wolf", "11111111-1111-4111-8111-111111111111"]);
  });
});
