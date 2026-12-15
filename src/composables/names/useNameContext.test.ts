import { describe, expect, it } from "vitest";
import { speciesOptionsFrom, subtreeOf, type NamePlace, type SpeciesRow } from "./useNameContext";

const place = (id: string, parent_id: string | null): NamePlace => ({ id, name: id, parent_id, location_type: null, terrain: null, climate: null, name_culture_id: null });

describe("subtreeOf", () => {
  // Bug caught: the place's children left out (learned names from "Saltmere" missing its streets), or a sibling's included.
  it("is the place and everything under it, nothing beside it", () => {
    const places = [place("coast", null), place("saltmere", "coast"), place("quay", "saltmere"), place("lane", "quay"), place("holt", "coast")];
    expect(subtreeOf("saltmere", places).map((p) => p.id).sort()).toEqual(["lane", "quay", "saltmere"]);
  });

  // Bug caught: a parent cycle in the data looping the walk forever.
  it("stops on a cycle", () => {
    expect(subtreeOf("a", [place("a", "b"), place("b", "a")]).map((p) => p.id).sort()).toEqual(["a", "b"]);
  });
});

describe("speciesOptionsFrom", () => {
  const row = (id: string, name: string, campaign_id: string | null, name_culture_id: string | null = null): SpeciesRow => ({ id, name, campaign_id, name_culture_id });
  // Bug caught: a homebrew species named Human swallowed by the free "Human" option, losing its pinned culture.
  it("keeps a homebrew Human with its pinned culture and offers no second free Human", () => {
    const opts = speciesOptionsFrom([row("h1", "Human", "camp", "coastal"), row("e1", "Elf", null)]);
    expect(opts.filter((o) => o.label === "Human")).toEqual([{ value: "h1", label: "Human", cultureId: "coastal" }]);
  });
  // Bug caught: no way to pick Human at all in a campaign with no Human row.
  it("offers the free Human only when no row of that name exists", () => {
    expect(speciesOptionsFrom([row("e1", "Elf", null)])[0]).toEqual({ value: "human", label: "Human", cultureId: null });
  });
  // Bug caught: the library row winning a name tie over the campaign's own.
  it("prefers the campaign's row over the library's on a name tie, keyed by id", () => {
    const opts = speciesOptionsFrom([row("lib", "Elf", null, "elvish"), row("own", "elf", "camp", "old_weald")]);
    expect(opts.filter((o) => o.label.toLowerCase() === "elf")).toEqual([{ value: "own", label: "elf", cultureId: "old_weald" }]);
  });
});
