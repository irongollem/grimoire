import { defineComponent, h, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));

import { useMemberSpeciesGrants, useMembersSpeciesFeatures, useSpeciesTraits } from "./useSpeciesGrants";

const trait = (id: string, name: string, passive: unknown[]) => ({ id, name, kind: "species_trait", user_id: null, ruleset: "2014", mechanics: { passive } });

beforeEach(() => {
  fake.reset();
  fake.seed("library_species", [
    { id: "srd_stout", name: "Stoutfolk", size: "medium", features: { "1": ["t-heft"] }, subraces: [{ name: "Deep", features: { "1": ["t-eyes"] } }] },
    { id: "srd_plain", name: "Plainfolk", size: "medium", features: {}, subraces: null },
  ]);
  fake.seed("species", []);
  fake.seed("class_features", [
    trait("t-heft", "Giant's Heft", [{ kind: "size", purpose: "carry", steps: 1 }]),
    trait("t-eyes", "Night Eyes", [{ kind: "sense", sense: "darkvision", feet: 90 }]),
  ]);
});

function setup<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

describe("a character's species grants its trait rows to the engine", () => {
  // Bug caught: species resolved by id but its trait rows never read, so the engine saw a species with no traits.
  it("reads the species by id, then the rows its map and the chosen subrace's list", async () => {
    const grants = setup(() => useMemberSpeciesGrants(ref({ species_id: "srd_stout", subrace: "Deep" })));
    await flushPromises();
    expect(grants.features.value.map((f) => f.feature.name)).toEqual(["Giant's Heft", "Night Eyes"]);
  });

  it("grants nothing of a subrace the character did not choose", async () => {
    const grants = setup(() => useMemberSpeciesGrants(ref({ species_id: "srd_stout", subrace: null })));
    await flushPromises();
    expect(grants.features.value.map((f) => f.feature.name)).toEqual(["Giant's Heft"]);
  });

  it("grants nothing to a character with no species", async () => {
    const grants = setup(() => useMemberSpeciesGrants(ref({ species_id: null, subrace: null })));
    await flushPromises();
    expect(grants.features.value).toEqual([]);
  });

  it("gives a roster each member's own features from one read", async () => {
    const featuresOf = setup(() =>
      useMembersSpeciesFeatures(ref([{ species_id: "srd_stout", subrace: "Deep" }, { species_id: "srd_plain", subrace: null }])),
    );
    await flushPromises();
    expect(featuresOf.value({ species_id: "srd_stout", subrace: "Deep" }).map((f) => f.feature.name)).toEqual(["Giant's Heft", "Night Eyes"]);
    expect(featuresOf.value({ species_id: "srd_plain", subrace: null })).toEqual([]);
  });
});

describe("useSpeciesTraits", () => {
  it("returns the rows a species lists, its subraces' too, in the order of its map", async () => {
    const species = [{ features: { "1": ["t-heft"] }, subraces: [{ name: "Deep", features: { "1": ["t-eyes"] } }] }];
    const traits = setup(() => useSpeciesTraits(() => species as never));
    await flushPromises();
    expect(traits.rowsOf(species[0]!.features).map((r) => r.name)).toEqual(["Giant's Heft"]);
    expect(traits.rowsOf(species[0]!.subraces[0]!.features).map((r) => r.name)).toEqual(["Night Eyes"]);
    expect(traits.rowsOf(null)).toEqual([]);
  });
});
