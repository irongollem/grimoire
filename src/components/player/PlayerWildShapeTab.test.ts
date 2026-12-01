import { mount } from "@vue/test-utils";
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { PartyMember } from "@/types/party.types";
import PlayerWildShapeTab from "./PlayerWildShapeTab.vue";

const mocks = vi.hoisted(() => ({
  discoveries: [] as { monster_id: string | null; library_monster_id: string | null; audience: string; audience_members: string[] }[],
  asked: [] as string[][],
}));

vi.mock("@/composables/party/useHpMax", async () => (await import("@/test/hpMaxFake")).hpMaxFake());
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: vi.fn() }) }));
vi.mock("@/composables/encounters/useDiscoveredMonsters", () => ({
  usePlayerDiscoveries: () => ({ data: ref(mocks.discoveries) }),
}));
vi.mock("@/composables/library/useLibraryArtOverrides", () => ({ fetchLibraryArtOverrideEntry: vi.fn() }));
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({
  usePlayerMonstersByIds: (ids: MaybeRefOrGetter<string[]>) => {
    mocks.asked.push(toValue(ids));
    return { data: computed(() => new Map()), isLoading: ref(false) };
  },
}));
vi.mock("@/composables/party/useClassDefinitionLookup", () => ({
  useClassDefinitionLookup: () => ({ characterClasses: ref([]), classDefinitionFor: vi.fn(), subclassDefinitionFor: vi.fn() }),
}));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/player/usePinnedForms", () => ({ usePinnedForms: () => ({ data: ref([]) }) }));
vi.mock("@/composables/player/useWildShapeExchange", () => ({ useWildShapeExchange: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }) }));
vi.mock("@/composables/player/useWildshapeDruid", () => ({
  useWildshapeDruid: () => ({
    isDruid: ref(true),
    isCircleOfMoon: ref(false),
    rules: ref({ maxUses: 2, maxCr: 0.25, flyAllowed: false, swimAllowed: false, bonusAction: false, durationHours: 1, shortRestRegain: 1, slotHealing: false }),
  }),
}));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));

const stubs = {
  PlayerWildShapeKnownForms: true,
  PlayerWildShapeResurgence: true,
  PlayerWildShapeSlotTrade: true,
  WildshapePreviewLightbox: true,
};

describe("PlayerWildShapeTab", () => {
  // Bug caught: the tab re-tested `visible_to` on the rows get_player_discoveries returned, so a creature the server
  // had already decided this character knows was dropped (or, for a DM at the table, the server's answer was second-guessed).
  it("holds every discovery the server returned, whatever its own audience says", () => {
    mocks.discoveries = [
      { monster_id: null, library_monster_id: "srd_wolf", audience: "party", audience_members: [] },
      { monster_id: "11111111-1111-4111-8111-111111111111", library_monster_id: null, audience: "members", audience_members: ["someone-else"] },
    ];
    const member = { id: "druid-1", wildshape_state: null, class_choices: null, wildshapes_used: 0 } as unknown as PartyMember;
    mount(PlayerWildShapeTab, { props: { member, canManage: true }, global: { stubs } });
    expect(mocks.asked.at(-1)).toEqual(["srd_wolf", "11111111-1111-4111-8111-111111111111"]);
  });
});
