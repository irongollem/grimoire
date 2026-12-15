// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref, shallowRef } from "vue";
import type { NameCulture } from "@/lib/names/types";
import { useAskUiStore } from "@/stores/ui/ask";

const coastal: NameCulture = {
  id: "grimoire_names_coastal",
  name: "Coastal",
  patterns: ["family", "given_short", "given_family"],
  parts: [
    ...["gull", "salt", "brine", "tide", "marrow", "hesk", "skerr", "wren"].map((text) => ({ text, slot: "start" as const, concept: `c-${text}` })),
    ...["wick", "mere", "moor", "well", "by", "holt", "ness", "stow"].map((text) => ({ text, slot: "end" as const, concept: `c-${text}` })),
  ],
};
const loaded = ref(true);
const available = shallowRef<NameCulture[]>([coastal]);
const switchOn = vi.fn(() => Promise.resolve());
vi.mock("@/composables/names/useNameCultures", () => ({
  useNameCultures: () => ({
    cultures: available,
    groups: ref([{ label: "Grimoire Names", cultures: [{ id: coastal.id, name: "Coastal" }] }]),
    cultureById: (id: string) => available.value.find((c) => c.id === id) ?? null,
    loaded,
    failed: ref(false),
    switchOn,
    switching: ref(false),
    switchFailed: ref(false),
  }),
}));

const scopeNames = shallowRef<string[]>([]);
vi.mock("@/composables/names/useNameContext", async () => {
  const { computed } = await import("vue");
  return {
    HUMAN: "human",
    useNameContext: () => ({
      speciesOptions: ref([{ value: "human", label: "Human", cultureId: null }]),
      defaultSpecies: ref("human"),
      biome: ref("coast"),
      pins: ref([{ cultureId: null, label: "Saltmere" }]),
      avoid: ref(new Set<string>()),
      defaultScope: computed(() => ({ label: "Saltmere", names: scopeNames.value })),
      wholeScope: ref({ label: "the whole campaign", names: [] }),
      loading: ref(false),
      failed: ref(false),
    }),
  };
});

const push = vi.fn(() => Promise.resolve());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
const isDm = ref(true);
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return isDm.value; } }) }));

import AskNameCard from "./AskNameCard.vue";

const card = (seed = 7) => mount(AskNameCard, { props: { item: { kind: "names", id: 1, seed } } });
const rowTexts = (w: ReturnType<typeof card>) => w.findAll('[data-testid="ask-name-pick"]').map((r) => r.text());

describe("AskNameCard", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    available.value = [coastal];
    scopeNames.value = [];
    push.mockClear();
    switchOn.mockClear();
  });

  // Bug caught: the six names shown without the parts and meanings they were built from.
  it("shows six names, each with its parts and their concepts under it", () => {
    const w = card();
    const rows = w.findAll('[data-testid="ask-name-row"]');
    expect(rows).toHaveLength(6);
    const first = rows[0];
    const parts = first.findAll('[data-testid="ask-name-part"]').map((p) => p.text());
    expect(parts.length).toBeGreaterThanOrEqual(1);
    for (const p of parts) expect(p).toMatch(/^[a-z]+ \(c-[a-z]+\)$/);
  });

  // Bug caught: pressing one part rebuilding the whole name, or a neighbouring name.
  it("swaps the part pressed and no other", async () => {
    const w = card();
    const row = () => w.findAll('[data-testid="ask-name-row"]')[0];
    const before = row().findAll('[data-testid="ask-name-part"]').map((p) => p.text());
    const othersBefore = rowTexts(w).slice(1);
    await row().findAll('[data-testid="ask-name-part"]')[0].trigger("click");
    const after = row().findAll('[data-testid="ask-name-part"]').map((p) => p.text());
    expect(after[0]).not.toBe(before[0]);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(rowTexts(w).slice(1)).toEqual(othersBefore);
  });

  // Bug caught: a re-render (a pick elsewhere on the card) rerolling the six names.
  it("keeps the names while the seed stands, and builds others from another seed", async () => {
    const w = card(7);
    const first = rowTexts(w);
    await w.get('[data-testid="ask-name-kind"] button:first-child').trigger("click");
    await w.get('[data-testid="ask-name-kind"] button:last-child').trigger("click");
    expect(rowTexts(w)).toEqual(first);
    await w.setProps({ item: { kind: "names", id: 1, seed: 8 } });
    expect(rowTexts(w)).not.toEqual(first);
  });

  // Bug caught: "Roll 6 more" doing nothing, so the DM is stuck with six names.
  it("asks for six more", async () => {
    const w = card();
    await w.get('[data-testid="ask-name-again"]').trigger("click");
    expect(w.emitted("again")).toHaveLength(1);
  });

  // Bug caught: an invented name offering parts to swap, or hiding that it has no meaning.
  it("shows an invented name as invented, with no part to press", async () => {
    useAskUiStore().nameEngine = "invented";
    scopeNames.value = Array.from({ length: 14 }, (_, i) => ["Marren Holt", "Orlo Pennick", "Bryn Salter", "Neve Harrowgate", "Alis Gannet", "Perrin Wick", "Hobb Skerry"][i % 7] + (i > 6 ? "e" : ""));
    const w = card();
    await flushPromises();
    expect(w.findAll('[data-testid="ask-name-row"]').length).toBeGreaterThan(0);
    expect(w.findAll('[data-testid="ask-name-part"]')).toHaveLength(0);
    expect(w.get('[data-testid="ask-name-invented"]').text()).toBe("invented · no meaning");
    expect(w.find('[data-testid="ask-name-hint"]').exists()).toBe(false);
  });

  // Bug caught: a chain trained on seven names (it would echo them) instead of falling back to the culture, silently.
  it("says so when the place has too few names to learn from, and uses the culture", () => {
    useAskUiStore().nameEngine = "invented";
    scopeNames.value = ["Marren Holt", "Orlo Pennick", "Bryn Salter", "Neve Harrowgate", "Alis Gannet", "Perrin Wick", "Hobb Skerry"];
    const w = card();
    expect(w.get('[data-testid="ask-name-fallback"]').text()).toBe("Learned from Saltmere needs about a dozen names (has 7): using Coastal.");
    expect(w.get('[data-testid="ask-name-culture"]').text()).toContain("Coastal");
  });

  // Bug caught: twelve names (the threshold itself) still refused, or the count left off the line.
  it("learns from the place at exactly twelve names and names the count", () => {
    useAskUiStore().nameEngine = "invented";
    scopeNames.value = Array.from({ length: 12 }, (_, i) => `Marren Holt${"e".repeat(i)}`);
    const w = card();
    expect(w.find('[data-testid="ask-name-fallback"]').exists()).toBe(false);
    expect(w.get('[data-testid="ask-name-culture"]').text()).toContain("Learned from Saltmere (12 names)");
  });

  // Bug caught: Use for a new NPC taking the first name when the DM picked another, or the picked one without opening the form.
  it("opens a new NPC with the picked name, else the first", async () => {
    const w = card();
    const names = rowTexts(w);
    await w.get('[data-testid="ask-name-use"]').trigger("click");
    expect(push).toHaveBeenLastCalledWith({ path: "/npcs/new", query: { name: names[0] } });
    await w.findAll('[data-testid="ask-name-pick"]')[3].trigger("click");
    await w.get('[data-testid="ask-name-use"]').trigger("click");
    expect(push).toHaveBeenLastCalledWith({ path: "/npcs/new", query: { name: names[3] } });
  });

  // Bug caught: a swapped part surviving "Roll 6 more", overriding the fresh name in that row.
  it("drops swapped parts when new names are rolled", async () => {
    const w = card(7);
    await w.findAll('[data-testid="ask-name-part"]')[0].trigger("click");
    await w.setProps({ item: { kind: "names", id: 1, seed: 9 } });
    expect(rowTexts(w)).toEqual(rowTexts(card(9)));
  });

  // Bug caught: a pick surviving "Roll 6 more", so Use for a new NPC carries a name no longer on screen.
  it("forgets the picked name when new names are rolled", async () => {
    const w = card(7);
    await w.findAll('[data-testid="ask-name-pick"]')[1].trigger("click");
    expect(w.find('[data-picked="true"]').exists()).toBe(true);
    await w.setProps({ item: { kind: "names", id: 1, seed: 9 } });
    expect(w.find('[data-picked="true"]').exists()).toBe(false);
  });

  // Bug caught: the copy icon picking the name too, or copying a different row.
  it("copies the name of its own row", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const w = card();
    const names = rowTexts(w);
    await w.findAll('[data-testid="ask-name-copy"]')[2].trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(names[2]);
    expect(w.find('[data-picked="true"]').exists()).toBe(false);
    expect(w.findAll('[data-testid="ask-name-copy"]')[2].attributes("aria-label")).toBe("Copied");
  });

  // Bug caught: a campaign without the book showing an empty card with no way forward.
  it("offers to switch Grimoire Names on when no culture is available", async () => {
    available.value = [];
    const w = card();
    expect(w.get('[data-testid="ask-name-no-culture"]').text()).toContain("Grimoire Names isn't switched on for this campaign.");
    await w.get('[data-testid="ask-name-switch-on"]').trigger("click");
    expect(switchOn).toHaveBeenCalledOnce();
  });

  // Bug caught: a player offered a switch that only the DM may press.
  it("offers no switch to someone who is not the DM", () => {
    available.value = [];
    isDm.value = false;
    expect(card().find('[data-testid="ask-name-switch-on"]').exists()).toBe(false);
    isDm.value = true;
  });

  // Bug caught: a culture too thin to build anything drawing nothing at all.
  it("says so when the culture has too few parts", () => {
    available.value = [{ ...coastal, parts: coastal.parts.filter((p) => p.slot === "start") }];
    available.value = [{ ...available.value[0], patterns: ["family"] }];
    const w = card();
    expect(w.get('[data-testid="ask-name-empty"]').text()).toBe("This culture has too few parts to build names.");
  });
});
