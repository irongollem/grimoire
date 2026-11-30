import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const speciesAsked = vi.hoisted(() => [] as (readonly (string | null | undefined)[])[]);
const members = vi.hoisted(() => ({ value: [] as Record<string, unknown>[] }));

vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref(members.value) }) }));
// The members' species and what their trait rows grant (#911 wave 3a), as one function from a member to its engine features.
const speciesFeatures = vi.hoisted(() => ({ bySpecies: {} as Record<string, unknown[]> }));
vi.mock("@/composables/features/useSpeciesGrants", () => ({
  useMembersSpeciesFeatures: (members: () => readonly { species_id: string | null }[]) => {
    speciesAsked.push(members().map((m) => m.species_id));
    return ref((member: { species_id: string | null }) => (member.species_id ? (speciesFeatures.bySpecies[member.species_id] ?? []) : []));
  },
}));

import { usePartySenses } from "./usePartySenses";

describe("usePartySenses", () => {
  it("gives a member the darkvision their species' trait row grants, beside their own senses field", () => {
    speciesFeatures.bySpecies = {
      s1: [{ feature: { id: "t", name: "Keen Eyes" }, mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] } }],
    };
    members.value = [
      { id: "m1", species_id: "s1", subrace: null, ruleset: "2014", senses: "Tremorsense 10 ft." },
      { id: "m2", species_id: null, subrace: null, ruleset: "2014", senses: "" },
    ];
    const senses = usePartySenses();
    expect(senses.value("m1")).toMatchObject({ darkvision: 60, tremorsense: 10 });
    expect(senses.value("m2")?.darkvision).toBe(0);
    speciesFeatures.bySpecies = {};
  });

  it("gives a member the senses their own senses field lists", () => {
    members.value = [{ id: "m1", species_id: "s1", subrace: null, ruleset: "2014", senses: "Darkvision 60 ft." }];
    const senses = usePartySenses();
    expect(senses.value("m1")?.darkvision).toBe(60);
  });

  it("gives null for an unknown member, a missing id and an unreadable member", () => {
    members.value = [{ id: "m1", species_id: null, subrace: null, ruleset: "2014", senses: "" }];
    const senses = usePartySenses();
    expect(senses.value("other")).toBeNull();
    expect(senses.value(null)).toBeNull();
    expect(senses.value(undefined)).toBeNull();
  });

  it("does not leak one member's senses to another", () => {
    members.value = [
      { id: "m1", species_id: null, subrace: null, ruleset: "2014", senses: "Darkvision 60 ft." },
      { id: "m2", species_id: null, subrace: null, ruleset: "2014", senses: "" },
    ];
    expect(usePartySenses().value("m2")?.darkvision).toBe(0);
  });

  it("asks for every member's species in one lookup", () => {
    members.value = [
      { id: "m1", species_id: "a", subrace: null, ruleset: "2014", senses: "" },
      { id: "m2", species_id: "b", subrace: null, ruleset: "2014", senses: "" },
    ];
    speciesAsked.length = 0;
    usePartySenses();
    expect(speciesAsked).toEqual([["a", "b"]]);
  });
});
