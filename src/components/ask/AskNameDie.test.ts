// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref, shallowRef } from "vue";
import type { NameCulture } from "@/lib/names/types";
import { NAME_DIE_OFF } from "@/composables/names/useNameDie";

/** A culture whose every word is made of `starts` and `ends` only, so a built name says which culture built it. */
const culture = (id: string, starts: string[], ends: string[]): NameCulture => ({
  id,
  name: id,
  patterns: ["compound_given_family"],
  parts: [...starts.map((text) => ({ text, slot: "start" as const, concept: "c" })), ...ends.map((text) => ({ text, slot: "end" as const, concept: "c" }))],
});
const COASTAL = culture("grimoire_names_coastal", ["gull", "salt"], ["wick", "mere"]);
const GRASSLAND_HUMAN = culture("grimoire_names_old_weald", ["oak", "fern"], ["glen", "hurst"]);
const PINNED = culture("pinned", ["xan", "xel"], ["zor", "zul"]);
const SPECIES = culture("species", ["qar", "qur"], ["vok", "vil"]);

const loaded = ref(true);
const available = shallowRef<NameCulture[]>([COASTAL, GRASSLAND_HUMAN, PINNED, SPECIES]);
vi.mock("@/composables/names/useNameCultures", () => ({
  useNameCultures: () => ({ cultures: available, cultureById: (id: string) => available.value.find((c) => c.id === id) ?? null, loaded, failed: ref(false) }),
}));

const place = (id: string, parent_id: string | null, name_culture_id: string | null, terrain: string | null = null) => ({
  id, name: id, parent_id, location_type: null, terrain, climate: null, name_culture_id,
});
const places = shallowRef(new Map([
  ["country", place("country", null, "pinned")],
  ["town", place("town", "country", null)],
  ["bare", place("bare", null, null)],
]));
vi.mock("@/composables/names/useNameContext", () => ({
  HUMAN: "human",
  useNameContext: () => ({
    placesById: places,
    speciesOptions: ref([{ value: "human", label: "Human", cultureId: null }, { value: "s1", label: "Qarrin", cultureId: "species" }]),
    avoid: ref(new Set<string>()),
    loading: ref(false),
    failed: ref(false),
  }),
}));

import AskNameDie from "./AskNameDie.vue";

const die = (inputs: Record<string, unknown> = {}) => mount(AskNameDie, { props: { inputs } });
/** Every word of the emitted name is built from one culture's parts. */
const builtFrom = (name: string, c: NameCulture) => {
  const re = (slot: "start" | "end") => c.parts.filter((p) => p.slot === slot).map((p) => p.text).join("|");
  return new RegExp(`^(${re("start")})(${re("end")}) (${re("start")})(${re("end")})$`).test(name.toLowerCase());
};
const press = async (w: ReturnType<typeof die>) => {
  await w.get('[data-testid="ask-name-die"]').trigger("click");
  return w.emitted("roll")?.at(-1)?.[0] as string;
};

describe("AskNameDie", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    loaded.value = true;
    available.value = [COASTAL, GRASSLAND_HUMAN, PINNED, SPECIES];
  });

  // Bug caught: a die that draws from some culture but not the one the card's place leads to (an ancestor's pin ignored).
  it("builds the name from the culture the place's chain pins", async () => {
    const name = await press(die({ location_id: "town" }));
    expect(builtFrom(name, PINNED)).toBe(true);
  });

  // Bug caught: the species ignored, so a Qarrin standing nowhere in particular is named like a human.
  it("builds from the species' culture when no place pins one", async () => {
    const name = await press(die({ race: "qarrin", location_id: "bare" }));
    expect(builtFrom(name, SPECIES)).toBe(true);
  });

  // Bug caught: a place's pin losing to the species (the pin is the nearer fact).
  it("lets the place's pin win over the species", async () => {
    const name = await press(die({ race: "Qarrin", location_id: "town" }));
    expect(builtFrom(name, PINNED)).toBe(true);
  });

  // Bug caught: a card with no place and no species rolling nothing, instead of the human grid's culture.
  it("falls to the human grid with nothing picked", async () => {
    const name = await press(die());
    expect(builtFrom(name, GRASSLAND_HUMAN)).toBe(true);
  });

  // Bug caught: the die rolling (or crashing) with no cultures, instead of saying how to get them.
  it("is disabled with the reason when Grimoire Names is off, and emits nothing", async () => {
    available.value = [];
    const w = die();
    const button = w.get('[data-testid="ask-name-die"]');
    expect(button.attributes("disabled")).toBeDefined();
    expect(button.attributes("title") ?? w.html()).toContain(NAME_DIE_OFF);
    await button.trigger("click");
    expect(w.emitted("roll")).toBeUndefined();
  });

  // Bug caught: a die pressed while the cultures are still arriving building from half a campaign.
  it("waits while the cultures are being read", () => {
    loaded.value = false;
    expect(die().get('[data-testid="ask-name-die"]').attributes("disabled")).toBeDefined();
  });

  // Bug caught: the die drawing a name without being pressed, overwriting the DM's own.
  it("emits nothing until it is pressed", () => {
    expect(die({ location_id: "town" }).emitted("roll")).toBeUndefined();
  });
});
