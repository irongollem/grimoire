// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdvisorMonsterCrCard from "./AdvisorMonsterCrCard.vue";

const h = vi.hoisted(() => ({ bound: true, start: undefined as undefined | { hp: number | null; ac: number | null }, apply: vi.fn() }));
vi.mock("@/ai/ask/useAdvisorTarget", () => ({ useAdvisorTarget: () => ({ bound: computed(() => h.bound), start: () => h.start, apply: h.apply }) }));

const item = { kind: "advisor", id: 1, advisor: "monster-cr", target: "t" } as const;
const mountCard = () => mount(AdvisorMonsterCrCard, { props: { item } });
const headline = (w: ReturnType<typeof mountCard>) => w.get('[data-testid="ask-advisor-headline"]').text();
const fill = async (w: ReturnType<typeof mountCard>, id: string, v: string) => w.get(`[data-testid="advisor-cr-${id}"]`).setValue(v);

describe("AdvisorMonsterCrCard", () => {
  beforeEach(() => {
  setActivePinia(createPinia());
    h.bound = true;
    h.start = undefined;
    h.apply.mockReset();
  });

  // Bug: NaN or a rating shown before the DM has typed anything.
  it("asks for the numbers and shows no rating while any is missing", async () => {
    const w = mountCard();
    expect(headline(w)).toBe("Fill in the numbers below");
    expect(w.text()).not.toContain("NaN");
    expect(w.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
    await fill(w, "hp", "59");
    await fill(w, "ac", "11");
    await fill(w, "damage", "13");
    expect(headline(w)).toBe("Fill in the numbers below");
  });

  // Bug: card ignoring the editor's AC and hit points.
  it("starts from the open form's hit points and armor class", () => {
    h.start = { hp: 59, ac: 11 };
    const w = mountCard();
    expect((w.get('[data-testid="advisor-cr-hp"]').element as HTMLInputElement).value).toBe("59");
    expect((w.get('[data-testid="advisor-cr-ac"]').element as HTMLInputElement).value).toBe("11");
    expect((w.get('[data-testid="advisor-cr-damage"]').element as HTMLInputElement).value).toBe("");
  });

  // Ogre worked by hand: defence 1/4, offence 2, average 1.125 = CR 1 (200 XP, +2).
  it("shows the working and updates as the fields change", async () => {
    const w = mountCard();
    await fill(w, "hp", "59");
    await fill(w, "ac", "11");
    await fill(w, "damage", "13");
    await fill(w, "offence", "6");
    expect(headline(w)).toBe("Challenge rating 1 (estimate)");
    expect(w.text()).toContain("Defensive CR: HP 59 sits in the CR 1/2 band; AC 11 is 2 under 13, so one step down: CR 1/4.");
    expect(w.text()).toContain("Offensive CR: 13 damage a round sits in the CR 1 band; attack +6 is 3 over +3, so one step up: CR 2.");
    expect(w.text()).toContain("Average of the two: CR 1.");
    expect(w.text()).toContain("200 XP and a +2 proficiency bonus");
    expect(w.text()).toContain("not counted");
    await fill(w, "damage", "24");
    expect(w.text()).toContain("sits in the CR 3 band");
  });

  // Bug: the save choice still reading the attack column.
  it("switching to Save DC compares with the table's DC", async () => {
    const w = mountCard();
    await fill(w, "hp", "100");
    await fill(w, "ac", "13");
    await fill(w, "damage", "29");
    await fill(w, "offence", "16");
    const save = w.findAll("button").find((b) => b.text() === "Save DC");
    await save!.trigger("click");
    expect(w.text()).toContain("save DC 16 is 2 over 14, so one step up: CR 5.");
  });

  // Bug: no warning when the numbers run off the end of the table.
  it("says so when held at CR 30", async () => {
    const w = mountCard();
    await fill(w, "hp", "900");
    await fill(w, "ac", "19");
    await fill(w, "damage", "10");
    await fill(w, "offence", "5");
    expect(w.text()).toContain("held at CR 30");
  });

  // Bug: Apply writing something other than the estimate, or drawn with no form open.
  it("Apply passes the rating to the open form, and is absent when unbound", async () => {
    const w = mountCard();
    await fill(w, "hp", "59");
    await fill(w, "ac", "11");
    await fill(w, "damage", "13");
    await fill(w, "offence", "6");
    expect(w.get('[data-testid="ask-advisor-apply"]').text()).toBe("Apply to monster (CR 1)");
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(h.apply).toHaveBeenCalledWith("1");

    h.bound = false;
    const shelf = mountCard();
    await fill(shelf, "hp", "59");
    await fill(shelf, "ac", "11");
    await fill(shelf, "damage", "13");
    await fill(shelf, "offence", "6");
    expect(shelf.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });
});
