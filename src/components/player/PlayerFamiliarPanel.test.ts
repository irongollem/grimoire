// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, reactive, ref } from "vue";
import { useAskUiStore } from "@/stores/ui/ask";
import { CHARACTER_BACKSTORY_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";

const campaign = reactive({ activeCampaignId: "c1", activeCampaign: { name: "The Lantern Coast" } });
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: false, isPlayer: true }) }));
vi.mock("vue-router", () => ({ useRoute: () => ({ fullPath: "/play", meta: { title: "Character" } }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => ref(true), useIsTouch: () => ref(true) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: () => "no" }) }));

const bookOn = ref(true);
const books: Record<string, { id: string; name: string; dice: null; entries: { label: string }[] }> = {
  grimoire_tables_trinkets: { id: "grimoire_tables_trinkets", name: "Trinkets", dice: null, entries: [{ label: "A brass thimble" }] },
  grimoire_tables_backstory_hooks: { id: "grimoire_tables_backstory_hooks", name: "Backstory hooks", dice: null, entries: [{ label: "You owe a ferryman" }] },
};
vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({
    own: computed(() => []),
    library: computed(() => []),
    loaded: ref(true),
    ready: ref(true),
    failed: ref(false),
    resolve: (id: string) => (bookOn.value ? (books[id] ?? null) : null),
  }),
}));
vi.mock("@/components/ask/FamiliarShelf.vue", () => ({ __esModule: true, default: { props: ["words", "audience"], template: '<div data-testid="shelf-stub">{{ audience }} {{ words }}</div>' } }));
vi.mock("@/components/ask/FamiliarAvatar.vue", () => ({ __esModule: true, default: { template: "<span />" } }));
vi.mock("@/components/ask/AskNameCard.vue", () => ({ __esModule: true, default: { props: ["item"], template: '<div data-testid="name-card">{{ item.cultureId }}</div>' } }));
// Loaded up front, so the panel's lazy card resolves within a flush.
import "@/components/ask/AskRolledCard.vue";

import PlayerFamiliarPanel from "./PlayerFamiliarPanel.vue";

const open = async () => {
  const w = mount(PlayerFamiliarPanel, { global: { stubs: { Teleport: true, RouterLink: true } } });
  useAskUiStore().open = true;
  await settle();
  return w;
};
const settle = async () => {
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
};
const roll = async (w: Awaited<ReturnType<typeof open>>, id: "trinket" | "backstory") => {
  useAskUiStore().openPlayerRoller(id);
  await settle();
  return w;
};

describe("PlayerFamiliarPanel", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    campaign.activeCampaignId = "c1";
    bookOn.value = true;
  });

  // Bugs caught: the panel opening on an empty thread with nothing to press; the DM's shelf (words, AI rows) shown.
  it("opens on the player's shelf, with no box to type in", async () => {
    const w = await open();
    expect(w.get('[data-testid="shelf-stub"]').text()).toBe("player false");
    expect(w.find("textarea").exists()).toBe(false);
    expect(w.find('[data-testid="ask-new"]').exists()).toBe(false);
  });

  // Bug caught: a player's roll offering to make a record or to hand it to a model.
  it.each([["trinket", "A brass thimble"], ["backstory", "You owe a ferryman"]] as const)("rolls a %s to copy, with no Create and no AI", async (id, line) => {
    const w = await roll(await open(), id);
    const card = w.get('[data-testid="ask-rolled"]');
    expect(card.text()).toContain(line);
    expect(card.get('[data-testid="ask-rolled-action"]').text()).toBe("Copy");
    expect(card.find('[data-testid="ask-rolled-create"]').exists()).toBe(false);
    expect(card.find('[data-testid="ask-rolled-flesh"]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/\bAI\b|credits/);
  });

  // Bugs caught: the hook offered to a form that is not open; added twice by a second press; offered for a trinket.
  it("adds a backstory hook to the open form, once, and only a hook", async () => {
    const w = await roll(await open(), "trinket");
    await roll(w, "backstory");
    expect(w.find('[data-testid="player-add-backstory"]').exists()).toBe(false);
    const apply = vi.fn();
    useAskFormFillStore().register<string, undefined>(CHARACTER_BACKSTORY_FORM, { context: () => undefined, apply });
    await flushPromises();
    const buttons = w.findAll('[data-testid="player-add-backstory"]');
    expect(buttons).toHaveLength(1);
    await buttons[0].trigger("click");
    await buttons[0].trigger("click");
    expect(apply).toHaveBeenCalledExactlyOnceWith("You owe a ferryman");
    expect(buttons[0].text()).toBe("Added to backstory");
  });

  // Bug caught: a Names row, or a culture found on the shelf, opening no card in the player's panel.
  it("opens a Name card with the culture asked for", async () => {
    const w = await open();
    useAskUiStore().openNames("coastal");
    await settle();
    expect(w.get('[data-testid="name-card"]').text()).toBe("coastal");
  });

  // Bug caught: one campaign's rolls still on screen in another.
  it("drops the thread when the campaign changes", async () => {
    const w = await roll(await open(), "trinket");
    campaign.activeCampaignId = "c2";
    await flushPromises();
    expect(w.find('[data-testid="ask-rolled"]').exists()).toBe(false);
    expect(w.find('[data-testid="shelf-stub"]').exists()).toBe(true);
  });
});
