// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import { PASSIVE_EFFECT_KINDS } from "@/systems/dnd5e/engine/effects.types";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import MechanicsEditor from "./MechanicsEditor.vue";
import { newPassive } from "./passiveKinds";

vi.mock("@/composables/rules/useCustomClasses", () => ({
  useAllSystemClasses: () => ({ data: ref([]) }),
  useAllCustomClasses: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/rules/useFeatures", () => ({ useAllFeatures: () => ({ data: ref([]) }) }));

const stored = { replaces: "prim_key", replaces_class: "Ranger" };

describe("MechanicsEditor Replaces section", () => {
  // Bug: a stored `replaces` was invisible, and so could not be removed, without a 2014 ruleset.
  it.each([[undefined], ["2024" as const]])("shows a stored value and lets it be removed when the ruleset is %s", async (ruleset) => {
    const w = mount(MechanicsEditor, { props: { mechanics: stored, ruleset } });
    expect(w.text()).toContain("prim_key");
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{}]);
  });

  it("offers adding a replacement only for a 2014 class feature", () => {
    const add = (props: Record<string, unknown>) => mount(MechanicsEditor, { props: { mechanics: {}, ...props } }).text().includes("Replaces another feature");
    expect(add({ ruleset: "2014" })).toBe(true);
    expect(add({ ruleset: "2024" })).toBe(false);
    expect(add({ ruleset: "2014", canReplace: false })).toBe(false);
  });
});

describe("MechanicsEditor passive effects", () => {
  const kindSelect = (w: ReturnType<typeof mount>) => w.findAll("select").find((s) => s.text().includes("Advantage or disadvantage"));

  // Bug: the editor had no way to author a passive effect, so a homebrew feature could not carry one.
  it("adds an always-on effect from the Add button and emits it in the mechanics", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: {} } });
    const add = w.findAll("button").find((b) => b.text().includes("Add an effect that is always on"));
    expect(add).toBeDefined();
    await add?.trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }] }]);
  });

  // Bug: a kind in the registry that the form could not switch to, or that came out in the wrong shape.
  it.each(PASSIVE_EFFECT_KINDS)("switching an effect to %s saves that kind's blank", async (kind) => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("d20_mode")] } } });
    await kindSelect(w)?.setValue(kind);
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual(kind === "d20_mode" ? undefined : [{ passive: [newPassive(kind)] }]);
  });

  it("edits a field of the effect and keeps the others", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    await w.find('input[type="number"]').setValue("3");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 3 }] }] }]);
  });

  // Bug: the test, the amounts and the `when` could not be edited, so every effect applied to every roll.
  it("edits the roll an effect applies to, and what it is only while", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("d20_mode")] } } });
    const rollSelect = w.findAll("select").find((s) => s.text().includes("Concentration saves"));
    await rollSelect?.setValue("save");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "d20_mode", test: { roll: "save" }, mode: "advantage" }] }]);
    const armor = w.findAll("select").find((s) => s.text().includes("Any but heavy armor"));
    await armor?.setValue("not_heavy");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage", when: { armor: "not_heavy" } }] }]);
  });

  // Bug: "any armour" (a worn armour of any kind) missing from the editor, so a feature that waits on it could not be authored.
  it("offers Any armour as a thing an effect waits on", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    const armor = w.findAll("select").find((s) => s.text().includes("Any armor"));
    await armor?.setValue("any");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { armor: "any" } }] }]);
  });

  // Bug: a restriction that could be added but not edited (ticks that did nothing), or one ticked down to nothing saved as an empty list.
  it("ticks the gear a restriction forbids, in the book's order, and drops the key when none is ticked", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("armor_restriction")] } } });
    const tick = (label: string) => w.findAll('input[type="checkbox"]').find((c) => c.element.closest("label")?.textContent?.includes(label));
    await tick("Light armor")?.setValue(true);
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "armor_restriction", forbids: ["light", "heavy"] }] }]);
    await w.setProps({ mechanics: { passive: [{ kind: "armor_restriction", forbids: ["light"] }] } });
    await tick("Light armor")?.setValue(false);
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{ passive: [{ kind: "armor_restriction" }] }]);
  });

  it("adds an effect to a prompted save's failure list", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("prompt_save")] } } });
    const add = w.findAll("button").filter((b) => b.text().includes("Add an effect")).at(-1);
    await add?.trigger("click");
    const last = w.emitted("update:mechanics")?.at(-1)?.[0] as { passive: Array<{ on_fail: unknown[] }> };
    expect(last.passive[0]?.on_fail).toEqual([newPassive("d20_mode")]);
  });

  it("removes the part when the last effect is removed", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    await w.find('button[aria-label="Remove"]').trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)).toEqual([{}]);
  });

  // Bug: the toggle and condition names were trimmed on every keystroke, so a two-word name could not be typed.
  it("keeps the space typed inside a multi-word condition and stores it trimmed", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("ac_bonus")] } } });
    const input = w.find('input[placeholder="Poisoned"]');
    await input.setValue("Heavily ");
    const saved = w.emitted("update:mechanics")?.at(-1) as [FeatureMechanics];
    expect(saved).toEqual([{ passive: [{ kind: "ac_bonus", add: [{ kind: "flat", value: 1 }], when: { condition: "Heavily" } }] }]);
    // The owner writes the trimmed value back; the box must still hold the space the DM typed.
    await w.setProps({ mechanics: saved[0] });
    expect((w.find('input[placeholder="Poisoned"]').element as HTMLInputElement).value).toBe("Heavily ");
  });

  // Bug: a critical-hit-against effect offered "Applies to", and the bearer's own rolls made their own attacks critical.
  it("offers no 'Applies to' for a critical hit against the bearer", () => {
    expect(mount(MechanicsEditor, { props: { mechanics: { passive: [newPassive("auto_crit_against")] } } }).text()).not.toContain("Applies to");
  });
});

describe("MechanicsEditor roll sources", () => {
  const save = { effect: { kind: "save", save: { ability: "str", dc_ability: "spell", success: "none" } } } as const;
  const offered = (props: Record<string, unknown>) =>
    mount(MechanicsEditor, { props: { mechanics: save, ...props } }).text().includes("The ability this feat raised");

  // Bug: a class feature was offered an ability only a feat records, and could then never resolve a DC.
  it("offers the ability a feat raised only for a feat", () => {
    expect(offered({ feat: true })).toBe(true);
    expect(offered({})).toBe(false);
  });

  it("offers it in a feat's sub-action rolls too", () => {
    const actions = { actions: [{ name: "Shove", activation: "bonus_action" as const, effect: save.effect }] };
    const text = (feat: boolean) => mount(MechanicsEditor, { props: { mechanics: actions, feat } }).text();
    expect(text(true)).toContain("The ability this feat raised");
    expect(text(false)).not.toContain("The ability this feat raised");
  });
});

describe("MechanicsEditor option_of (#1296 wave 3)", () => {
  // Bug: editing any other part rebuilt the mechanics without `option_of`, silently turning a homebrew infusion
  // into a plain feature that is no longer offered as an infusion.
  it("keeps option_of when another part is edited", async () => {
    const option_of = { set: "artificer_infusion", min_level: 6 } as const;
    const w = mount(MechanicsEditor, { props: { mechanics: { option_of } } });
    const add = w.findAll("button").find((b) => b.text().includes("Add an effect that is always on"));
    await add?.trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)?.[0]).toMatchObject({ option_of });
  });

  // Bug: a DM had no way to make a homebrew infusion, or made a feat into one, which Infuse Item would never offer.
  it("lets a class feature, never a feat, become an infusion offered from 2nd level", async () => {
    const button = (props: Record<string, unknown>) =>
      mount(MechanicsEditor, { props: { mechanics: {}, ...props } }).findAll("button").find((b) => b.text().includes("Make it an Artificer infusion"));
    expect(button({ canReplace: false })).toBeUndefined();
    const w = mount(MechanicsEditor, { props: { mechanics: {} } });
    await w.findAll("button").find((b) => b.text().includes("Make it an Artificer infusion"))?.trigger("click");
    expect(w.emitted("update:mechanics")?.at(-1)?.[0]).toEqual({ option_of: { set: "artificer_infusion", min_level: 2 } });
  });

  // Bug: clearing the level box stored min_level 0 or NaN, which parseMechanics refuses, so the infusion vanished.
  it("changes the level only to a real artificer level", async () => {
    const w = mount(MechanicsEditor, { props: { mechanics: { option_of: { set: "artificer_infusion", min_level: 2 } } } });
    const input = w.find('input[type="number"]');
    await input.setValue("");
    await input.setValue("0");
    expect(w.emitted("update:mechanics")).toBeUndefined();
    await input.setValue("6");
    expect(w.emitted("update:mechanics")?.at(-1)?.[0]).toEqual({ option_of: { set: "artificer_infusion", min_level: 6 } });
  });
});
