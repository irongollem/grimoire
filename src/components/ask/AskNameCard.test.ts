// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref, shallowRef } from "vue";
import type { NameCulture } from "@/lib/names/types";
import { useAskUiStore } from "@/stores/ui/ask";
import { CHARACTER_NAME_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";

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
const defaultSpecies = ref("human");
vi.mock("@/composables/names/useNameContext", async () => {
  const { computed } = await import("vue");
  return {
    HUMAN: "human",
    useNameContext: () => ({
      speciesOptions: ref([{ value: "human", label: "Human", cultureId: null }, { value: "elf", label: "Elf", cultureId: null }]),
      defaultSpecies,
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
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return isDm.value; }, get isPlayer() { return !isDm.value; } }) }));
const phone = ref(false);
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => phone, useIsTouch: () => ref(false) }));

import AskNameCard from "./AskNameCard.vue";

const card = (seed = 7, cultureId?: string) => mount(AskNameCard, { props: { item: { kind: "names", id: 1, seed, ...(cultureId === undefined ? {} : { cultureId }) } } });
const rowTexts = (w: ReturnType<typeof card>) => w.findAll('[data-testid="ask-name-pick"]').map((r) => r.text());

describe("AskNameCard", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    available.value = [coastal];
    scopeNames.value = [];
    defaultSpecies.value = "human";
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

  // Bug caught: a culture the card was opened on (the editor's Build names, a shelf row) ignored, so it opened on Automatic.
  it("opens on the culture it was asked for, shown as the DM's pick", () => {
    available.value = [coastal, { ...coastal, id: "grimoire_names_rimeholt", name: "Rimeholt" }];
    const w = card(7, "grimoire_names_rimeholt");
    expect(w.get('[data-testid="ask-name-culture"]').text()).toContain("Culture: Rimeholt");
    expect(w.get('[data-testid="ask-name-caption"]').text()).toContain("From your pick");
  });

  // Bug caught: the species' default arriving when the page's reads land counted as a pick, undoing the culture the card was
  // opened on (seen in the running app: Build names opened on Old Weald).
  it("keeps the culture it was opened on when the species default arrives, and starts over when the DM picks a species", async () => {
    available.value = [coastal, { ...coastal, id: "grimoire_names_rimeholt", name: "Rimeholt" }];
    const w = card(7, "grimoire_names_rimeholt");
    defaultSpecies.value = "elf";
    await flushPromises();
    expect(w.get('[data-testid="ask-name-culture"]').text()).toContain("Culture: Rimeholt");
    await w.get('[data-testid="ask-name-species"]').setValue("human");
    expect(w.get('[data-testid="ask-name-culture"]').text()).not.toContain("Rimeholt");
  });

  // Bug caught: the "Copied" timer outliving the card, writing to one that is gone.
  it("clears the copied timer when the card goes", async () => {
    vi.useFakeTimers();
    try {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(() => Promise.resolve()) }, configurable: true });
      const w = card();
      await w.findAll('[data-testid="ask-name-copy"]')[0].trigger("click");
      await flushPromises();
      expect(vi.getTimerCount()).toBe(1);
      w.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("for a player", () => {
    beforeEach(() => { isDm.value = false; phone.value = false; });
    afterEach(() => { isDm.value = true; phone.value = false; });

    const openForm = (apply: (name: string) => void) => useAskFormFillStore().register<string, undefined>(CHARACTER_NAME_FORM, { context: () => undefined, apply });

    // Bug caught: a player offered "Use for a new NPC", which opens a DM page and makes a record.
    it("never offers a new NPC, with or without a character form open", () => {
      expect(card().find('[data-testid="ask-name-use"]').exists()).toBe(false);
      openForm(() => {});
      expect(card().find('[data-testid="ask-name-use"]').exists()).toBe(false);
    });

    // Bugs caught: the name not reaching the field, the first written when another was picked, or an older form written to.
    it("writes the picked name, else the first, into the character form that opened last", async () => {
      const stale = vi.fn();
      const apply = vi.fn();
      openForm(stale);
      openForm(apply);
      useAskUiStore().open = true;
      const w = card();
      const names = rowTexts(w);
      await w.get('[data-testid="ask-name-use-this"]').trigger("click");
      expect(apply).toHaveBeenLastCalledWith(names[0]);
      await w.findAll('[data-testid="ask-name-pick"]')[2].trigger("click");
      await w.get('[data-testid="ask-name-use-this"]').trigger("click");
      expect(apply).toHaveBeenLastCalledWith(names[2]);
      expect(stale).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      expect(useAskUiStore().open).toBe(true);
    });

    // Bug caught: the sheet left over the form on a phone, so the written name is not seen.
    it("closes the sheet on a phone once the name is written", async () => {
      phone.value = true;
      openForm(() => {});
      useAskUiStore().open = true;
      await card().get('[data-testid="ask-name-use-this"]').trigger("click");
      expect(useAskUiStore().open).toBe(false);
    });

    // Bug caught: "Use this name" with no field to take it, so the press does nothing.
    it("copies the name when no character form is open", async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      const w = card();
      expect(w.find('[data-testid="ask-name-use-this"]').exists()).toBe(false);
      await w.get('[data-testid="ask-name-copy-picked"]').trigger("click");
      await flushPromises();
      expect(writeText).toHaveBeenCalledWith(rowTexts(w)[0]);
    });

    // Bug caught: a player told of names learned from a world they cannot read ("Learned from ... 0 names").
    it("invents from the culture, with nothing learned from the campaign", () => {
      useAskUiStore().nameEngine = "invented";
      const w = card();
      expect(w.find('[data-testid="ask-name-fallback"]').exists()).toBe(false);
      expect(w.text()).not.toContain("Learned from");
      expect(w.findAll('[data-testid="ask-name-row"]').length).toBeGreaterThan(0);
    });

    // Bug caught: a player offered a switch, or told nothing about whose it is.
    it("says it is the DM's to switch on", () => {
      available.value = [];
      const w = card();
      expect(w.get('[data-testid="ask-name-no-culture"]').text()).toBe("Your DM hasn't switched on Grimoire Names for this campaign.");
      expect(w.find('[data-testid="ask-name-switch-on"]').exists()).toBe(false);
    });
  });
});
