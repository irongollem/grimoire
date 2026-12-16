// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { createPinia, setActivePinia } from "pinia";
import type { AskItem } from "@/composables/ask/askItems";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";
import { useAskUiStore } from "@/stores/ui/ask";
import type { SpellLevelContext, SpellLevelResult } from "@/lib/spells/advisorApply";
import AdvisorSpellLevelCard from "./AdvisorSpellLevelCard.vue";

type Item = Extract<AskItem, { kind: "advisor" }>;
const apply = vi.fn<(r: SpellLevelResult) => void>();
const SAVE_HALF_FIREBALL: SpellLevelContext = {
  school: "evocation",
  fields: { effectType: "damage", damageDice: "8d6", targetingMode: "aoe_medium", saveType: "save_for_half", durationTier: "instantaneous" },
};

function mountCard(context: SpellLevelContext | null) {
  const store = useAskFormFillStore();
  // A reactive context, as the real form's refs are: tests move `form` to play the DM or the AI editing the open form.
  const form = reactive<SpellLevelContext>(context ?? { school: "evocation", fields: {} });
  const target = context ? store.register<SpellLevelResult, SpellLevelContext>("advisor_spell_level", { context: () => ({ school: form.school, fields: { ...form.fields } }), apply }) : null;
  const item: Item = { kind: "advisor", id: 1, advisor: "spell-level", target };
  const w = mount(AdvisorSpellLevelCard, { props: { item } });
  return Object.assign(w, { form });
}
const headline = (w: ReturnType<typeof mountCard>) => w.get('[data-testid="ask-advisor-headline"]').text();

beforeEach(() => { setActivePinia(createPinia()); apply.mockClear(); });

describe("AdvisorSpellLevelCard", () => {
  // Bug caught: the card ignoring the open form and starting on its defaults.
  it("starts from the open form's fields", () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    expect(w.text()).toContain("Avg: 28");
    expect(headline(w)).toMatch(/^Level \d/);
  });

  // Bug caught: the answer not following a changed field (a frozen estimate): more dice must move the level up.
  it("recomputes the headline when a field changes", async () => {
    const w = mountCard({ ...SAVE_HALF_FIREBALL, fields: { ...SAVE_HALF_FIREBALL.fields, damageDice: "1d6", targetingMode: "single" } });
    const before = headline(w);
    expect(before).toContain("cantrip fits");
    await w.get('input[placeholder^="e.g. 8d6"]').setValue("12d8");
    expect(headline(w)).not.toBe(before);
    expect(headline(w)).toMatch(/level \d+ fits$/);
  });

  // Bug caught: Apply writing a level other than the one the button promises, or leaving the school and inputs behind.
  it("Apply writes the level on its label, with the school and inputs, through the form's filler", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    const label = w.get('[data-testid="ask-advisor-apply"]').text();
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(apply).toHaveBeenCalledOnce();
    const r = apply.mock.calls[0][0];
    expect(label).toBe(`Apply to spell (level ${r.level})`);
    expect(r.school).toBe("evocation");
    expect(r.inputs.damageDice).toBe("8d6");
  });

  // Bug caught: Apply offered with no form to take it (a shelf-opened card): the click would do nothing.
  it("draws no Apply and no Skip when no form is bound", () => {
    const w = mountCard(null);
    expect(w.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
    expect(w.find('[data-testid="advisor-spell-skip"]').exists()).toBe(false);
  });

  // Bug caught: Apply writing a level on the strength of no dice at all.
  it("keeps Apply disabled until there is something to weigh", () => {
    const w = mountCard({ school: "evocation", fields: { effectType: "damage", damageDice: "" } });
    expect(headline(w)).toBe("No estimate yet");
    expect(w.get('[data-testid="ask-advisor-apply"]').attributes("disabled")).toBeDefined();
  });

  // Bug caught: Skip leaving the Familiar open over the new-spell form it was meant to hand back.
  it("Skip closes the Familiar panel", async () => {
    const ui = useAskUiStore();
    ui.openPanel();
    const w = mountCard(SAVE_HALF_FIREBALL);
    await w.get('[data-testid="advisor-spell-skip"]').trigger("click");
    expect(ui.open).toBe(false);
  });

  // Bug caught: the school's design notes cut to one tip, or not following the School field.
  it("lists every design note of the chosen school and changes with it", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    const tips = () => w.get('[data-testid="advisor-spell-school-tips"]');
    expect(tips().text()).toContain("Evocation design notes");
    const evocationCount = tips().findAll("li").length;
    expect(evocationCount).toBeGreaterThan(1);
    await w.findAll("select")[0].setValue("necromancy");
    expect(tips().text()).toContain("Necromancy design notes");
  });

  // Bug caught: the conditional fields shown for every effect (clutter) or never (the control maths cannot be fed).
  it("shows intensity only off damage and healing, and the rider checkboxes only for control or a rider", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    expect(w.text()).not.toContain("Effect intensity");
    expect(w.text()).not.toContain("saves again each turn");
    expect(w.text()).toContain("Damage dice");
    await w.findAll("select")[1].setValue("control");
    expect(w.text()).toContain("Effect intensity");
    expect(w.text()).toContain("saves again each turn");
    expect(w.text()).toContain("break free with a check");
    expect(w.text()).toContain("humanoids only");
    expect(w.text()).not.toContain("Damage dice");
    await w.findAll("select")[1].setValue("healing");
    expect(w.text()).toContain("Healing dice");
    expect(w.text()).not.toContain("saves again each turn");
    await w.findAll("select")[1].setValue("damage");
    await w.findAll('input[type="checkbox"]')[1].setValue(true);
    expect(w.text()).toContain("saves again each turn");
  });

  // Bug caught: the books' reference spells shown for damage (noise) or missing for a buff.
  it("shows the spells from the books only for a non-damage effect", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    expect(w.find('[data-testid="advisor-spell-refs"]').exists()).toBe(false);
    await w.findAll("select")[1].setValue("buff");
    expect(w.get('[data-testid="advisor-spell-refs"]').text()).toContain("Buff:");
  });

  // Bug caught: the damage table toggle lost with the panel.
  it("toggles the spell damage table", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    expect(w.find('[data-testid="advisor-spell-table"]').exists()).toBe(false);
    await w.get('[data-testid="advisor-spell-table-toggle"]').trigger("click");
    expect(w.get('[data-testid="advisor-spell-table"]').text()).toContain("Cantrip");
  });

  // Bug caught: a blank new spell's card starting on "automatic" (x1.25), over-levelling a damage spell: 8d6 must measure 28.
  it("starts a blank form on Saving throw: half, and Apply leaves the blank attack type alone", async () => {
    const w = mountCard({ school: "evocation", fields: { effectType: "damage", damageDice: "8d6" } });
    expect(w.text()).toContain("Avg: 28");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(apply.mock.calls[0][0].changed).not.toContain("saveType");
  });

  // Bug caught: Apply writing an attack type for a save the DM changed on the card being dropped (the change must reach the form).
  it("Apply names the save as changed once the DM moved it on the card", async () => {
    const w = mountCard({ school: "evocation", fields: { effectType: "damage", damageDice: "8d6" } });
    await w.get('select[data-testid="advisor-spell-save"]').setValue("save_negates");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(apply.mock.calls[0][0].changed).toEqual(["saveType"]);
  });

  // Bug caught: the card following only its start, so School changed on the form was written back as the card's old one.
  it("follows School, Concentration and Ritual edited in the form, and Apply does not write them back", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    w.form.school = "necromancy";
    w.form.fields.requiresConcentration = true;
    w.form.fields.isRitual = true;
    await nextTick();
    expect(w.get('[data-testid="advisor-spell-school-tips"]').text()).toContain("Necromancy design notes");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    const r = apply.mock.calls[0][0];
    expect(r.school).toBe("necromancy");
    expect(r.inputs).toMatchObject({ requiresConcentration: true, isRitual: true });
    expect(r.changed).toEqual([]);
  });

  // Bug caught: the AI filling the form under an open card leaving the card on its old dice and save, so Apply wrote them back.
  it("re-reads every input when the form is filled, and replaces only the fields the form changed", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    await w.get('input[placeholder^="e.g. 8d6"]').setValue("9d6"); // the DM's un-applied edit
    await w.get('select[data-testid="advisor-spell-save"]').setValue("save_negates"); // another un-applied edit
    w.form.fields = { ...w.form.fields, saveType: "attack_roll", targetingMode: "single" }; // the AI fills save and targeting only
    await nextTick();
    expect((w.get('select[data-testid="advisor-spell-save"]').element as HTMLSelectElement).value).toBe("attack_roll");
    expect((w.get('input[placeholder^="e.g. 8d6"]').element as HTMLInputElement).value).toBe("9d6"); // dice untouched by the form: kept
    w.form.fields = { ...w.form.fields, damageDice: "2d6" };
    await nextTick();
    expect((w.get('input[placeholder^="e.g. 8d6"]').element as HTMLInputElement).value).toBe("2d6");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(apply.mock.calls[0][0].changed).toEqual([]);
  });

  // Bug caught: the button promising "(level 0)" before any estimate exists.
  it("reads Apply to spell, with no level, until there is an estimate", async () => {
    const w = mountCard({ school: "evocation", fields: { effectType: "damage", damageDice: "" } });
    expect(w.get('[data-testid="ask-advisor-apply"]').text()).toBe("Apply to spell");
    w.form.fields = { ...w.form.fields, damageDice: "8d6" };
    await nextTick();
    expect(w.get('[data-testid="ask-advisor-apply"]').text()).toMatch(/^Apply to spell \(level \d\)$/);
  });

  // Bug caught: after Apply the form's own reading of what was written (a small area reads back as medium) taken for an edit
  // and thrown over the card's choice, so the card jumped under the DM's finger.
  it("keeps the card's own choice after Apply, though the form reads it back differently", async () => {
    const w = mountCard(SAVE_HALF_FIREBALL);
    apply.mockImplementationOnce(() => { w.form.fields = { ...w.form.fields, targetingMode: "aoe_medium" }; });
    const targeting = () => w.findAll("select").find((s) => s.find('option[value="aoe_small"]').exists())!;
    await targeting().setValue("aoe_small");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    await nextTick();
    expect((targeting().element as HTMLSelectElement).value).toBe("aoe_small");
  });
});
