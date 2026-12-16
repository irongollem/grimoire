// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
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
  const target = context ? store.register<SpellLevelResult, SpellLevelContext>("advisor_spell_level", { context: () => context, apply }) : null;
  const item: Item = { kind: "advisor", id: 1, advisor: "spell-level", target };
  return mount(AdvisorSpellLevelCard, { props: { item } });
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
});
