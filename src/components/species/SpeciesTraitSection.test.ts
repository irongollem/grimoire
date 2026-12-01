import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SpeciesTraitSection from "./SpeciesTraitSection.vue";
import type { SpeciesTraitDraft } from "@/types/species.types";

const stubs = { RichTextEditor: true, AppInput: true, AppButton: true, MechanicsEditor: true };

function mountRows(rows: SpeciesTraitDraft[]) {
  return mount(SpeciesTraitSection, { props: { label: "Racial Trait", modelValue: rows, ruleset: "2014" }, global: { stubs } });
}

const heft: SpeciesTraitDraft = { id: "t1", name: "Heft", description: "", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } };

describe("SpeciesTraitSection", () => {
  // Bug caught: the editor holding a trait as words only, so a save wrote back a row with no effect.
  it("gives each trait the feature editor's mechanics fields, carrying the trait's own effects", () => {
    const editors = mountRows([heft, { name: "Eyes", description: "", mechanics: {} }]).findAllComponents({ name: "MechanicsEditor" });
    expect(editors).toHaveLength(2);
    expect(editors[0]!.props("mechanics")).toEqual(heft.mechanics);
    expect(editors[0]!.props("canReplace")).toBe(false);
    expect(editors[0]!.props("ruleset")).toBe("2014");
  });

  it("changing one trait's effects keeps its id and name and leaves the others as they were", async () => {
    const eyes: SpeciesTraitDraft = { id: "t2", name: "Eyes", description: "", mechanics: {} };
    const wrapper = mountRows([heft, eyes]);
    const next = { passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] };
    wrapper.findAllComponents({ name: "MechanicsEditor" })[1]!.vm.$emit("update:mechanics", next);
    const emitted = wrapper.emitted("update:modelValue")!.at(-1)![0] as SpeciesTraitDraft[];
    expect(emitted[1]).toEqual({ ...eyes, mechanics: next });
    expect(emitted[0]).toBe(heft);
  });

  it("flags an effect left half filled in beside the trait", () => {
    const half = { name: "Odd", description: "", mechanics: { passive: [{ kind: "sense" }] } } as unknown as SpeciesTraitDraft;
    const editor = mountRows([half]).findComponent({ name: "MechanicsEditor" });
    expect((editor.props("errors") as string[]).length).toBeGreaterThan(0);
  });

  // Bug caught: a background (one feature) offered a second one, which its single-row map could not hold.
  it("stops offering to add a row once it holds `max`", () => {
    const add = (rows: SpeciesTraitDraft[], max?: number) =>
      mount(SpeciesTraitSection, { props: { label: "Feature", modelValue: rows, ruleset: "2014", max }, global: { stubs: { ...stubs, AppButton: false } } })
        .findAll("button").some((b) => b.text().includes("+ Add"));
    expect(add([heft], 1)).toBe(false);
    expect(add([], 1)).toBe(true);
    expect(add([heft])).toBe(true);
  });

  // Bug caught: no way to put a trait at level 3 or 5, so a species' later spells could not be made; and a background's
  // feature, which has no level, offered one.
  it("offers a level per trait only where asked, and keeps what is typed to a whole level from 1 to 20", () => {
    const base = { label: "Racial Trait", modelValue: [heft], ruleset: "2014" as const };
    const plain = mount(SpeciesTraitSection, { props: base, global: { stubs } });
    expect(plain.findAllComponents({ name: "AppInput" }).some((c) => c.props("type") === "number")).toBe(false);

    const wrapper = mount(SpeciesTraitSection, { props: { ...base, leveled: true }, global: { stubs } });
    const level = wrapper.findAllComponents({ name: "AppInput" }).find((c) => c.props("type") === "number")!;
    expect(level.props("modelValue")).toBe(1);
    level.vm.$emit("update:modelValue", "3");
    expect((wrapper.emitted("update:modelValue")!.at(-1)![0] as SpeciesTraitDraft[])[0]).toEqual({ ...heft, level: 3 });
    level.vm.$emit("update:modelValue", 99);
    expect((wrapper.emitted("update:modelValue")!.at(-1)![0] as SpeciesTraitDraft[])[0]!.level).toBe(20);
  });
});
