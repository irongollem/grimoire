// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import PlayRosterRow from "./PlayRosterRow.vue";
import type { RunCombatant } from "@/types/encounter.types";

const mocks = vi.hoisted(() => ({
  hp: undefined as unknown as { value: number },
  wildshape: undefined as unknown as { value: unknown },
  conditions: [] as { name: string }[],
}));

vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: () => ({
    wildshape: mocks.wildshape,
    displayHp: mocks.hp,
    displayMaxHp: ref(20),
    displayTempHp: ref(0),
    displayAc: ref("14"),
  }),
}));
vi.mock("@/composables/encounters/useRunnerConditions", () => ({
  useRunnerConditions: () => ({ displayConditions: ref(mocks.conditions), pcConcentration: ref(null) }),
}));

enableAutoUnmount(afterEach);

const goblin = { instance_id: "m1", type: "monster", name: "Goblin", faction_id: "f", initiative: 12, hp: 10, max_hp: 20 } as unknown as RunCombatant;
const stubs = {
  CombatantPortrait: true,
  RunnerInitiativeField: { props: { combatant: Object, editable: { type: Boolean, default: true } }, template: "<button class='init' :data-editable='editable'>init</button>" },
  RunnerRollStatus: true,
  RunnerStandInTag: true,
  RunnerConditionBadges: { template: "<button class='badges'>badges</button>" },
  CombatantHpBox: { template: "<button class='hp-box'>hp</button>" },
  CombatantRevealButton: { template: "<button class='reveal'>reveal</button>" },
  CombatantSurprisedToggle: true,
};
const mountRow = (props: Record<string, unknown> = {}) =>
  mount(PlayRosterRow, { props: { combatant: goblin, factions: [], ...props }, global: { stubs } });

describe("PlayRosterRow", () => {
  beforeEach(() => {
    mocks.hp = ref(10);
    mocks.wildshape = ref(undefined);
    mocks.conditions = [{ name: "Prone" }, { name: "Poisoned" }, { name: "Stunned" }];
  });

  it("emits select with its own id when the row is clicked", async () => {
    const w = mountRow();
    await w.get(".roster-row").trigger("click");
    expect(w.emitted("select")).toEqual([["m1"]]);
  });

  // Bug caught: a tap in the HP box, on the reveal button, on the checkbox or in the initiative field also opened the card.
  it.each([
    ["the HP box", ".hp-box"],
    ["the reveal button", ".reveal"],
    ["the select checkbox", "[data-testid=row-pick]"],
    ["the initiative field", "[data-testid=row-init-cell]"],
    ["the condition badges", ".badges"],
  ])("does not select when %s is clicked", async (_name, selector) => {
    const w = mountRow();
    await w.get(selector).trigger("click");
    expect(w.emitted("select")).toBeUndefined();
  });

  // Bug caught: only the active creature got a pill, but the old list never said "Now" anywhere.
  it("shows the Now pill on the active row only", () => {
    expect(mountRow({ active: true }).find("[data-testid=initiative-now]").text()).toBe("Now");
    expect(mountRow({ active: false }).find("[data-testid=initiative-now]").exists()).toBe(false);
  });

  it("emits pick (not select) from the checkbox", async () => {
    const w = mountRow();
    await w.get("[data-testid=row-pick] input").setValue(true);
    expect(w.emitted("pick")).toEqual([["m1"]]);
    expect(w.emitted("select")).toBeUndefined();
  });

  describe("HP flash", () => {
    // Bug caught: going into Wild Shape (30/30 to a 13 HP wolf) flashed "-17" as if someone was hurt.
    it("does not flash when the shown HP changes only because of a wild-shape swap", async () => {
      const w = mountRow();
      mocks.wildshape.value = { beast_name: "Wolf" };
      mocks.hp.value = 3;
      await nextTick();
      expect(w.find("[data-testid=row-flash]").exists()).toBe(false);
    });

    it("flashes the delta when HP moves in the same form", async () => {
      const w = mountRow();
      mocks.hp.value = 4;
      await nextTick();
      expect(w.get("[data-testid=row-flash]").text()).toBe("-6");
    });
  });

  // jsdom has no container queries, so the width contract is tested in two halves: the DOM holds the compact-only and
  // the full-only pieces under their marker classes, and the stylesheet swaps those classes at 30rem of the row's own
  // width. The second half reads the .vue source, which pins the rule's existence and threshold, not its rendering.
  describe("one component, two widths", () => {
    it("has the full-only pieces in the DOM under .row-full-only and the compact-only ones under .row-compact-only", () => {
      const w = mountRow();
      const full = w.get("[data-testid=row-hp-box]");
      expect(full.classes()).toContain("row-full-only");
      expect(full.find(".hp-box").exists()).toBe(true);
      expect(w.get("[data-testid=row-conditions]").classes()).toContain("row-full-only");
      expect(w.get("[data-testid=row-type]").classes()).toContain("row-full-only");
      expect(w.get("[data-testid=row-detail]").classes()).toContain("row-compact-only");
      expect(w.get("[data-testid=row-hp]").element.closest(".row-compact-only")).not.toBeNull();
      // Shared by both widths: never under a width class.
      for (const id of ["row-ac", "row-pick"]) {
        expect(w.get(`[data-testid=${id}]`).element.closest(".row-compact-only, .row-full-only")).toBeNull();
      }
    });

    it("keeps one editable initiative field at every width", () => {
      // Bug caught: the compact roster showing a plain number, so a DM could not fix or roll initiative from the map screen's left column.
      const w = mountRow();
      expect(w.findAll(".init")).toHaveLength(1);
      expect(w.get(".init").attributes("data-editable")).toBe("true");
    });

    it("summarises conditions in one compact line", () => {
      expect(mountRow().get("[data-testid=row-detail]").text()).toBe("Prone · Poisoned · +1");
    });

    // Bug caught: a long name cut to one line with an ellipsis in the full row (the centre of a no-map fight, and a wide column).
    it("clamps a name at two lines in the compact row and in the full row", () => {
      const src = readFileSync("src/components/encounters/play/PlayRosterRow.vue", "utf8");
      const full = src.match(/@container roster-row \(min-width: 30rem\)\s*\{[\s\S]*?\.row-name\s*\{([^}]*)\}/)![1];
      const compact = src.match(/\n\.row-name\s*\{([^}]*)\}/)![1];
      for (const rule of [compact, full]) expect(rule).toMatch(/line-clamp:\s*2/);
    });

    // Bug caught: the swap fired on the page's width, so a narrow column on a wide screen drew the full row.
    it("swaps at 30rem of the row's own container, not the viewport", () => {
      const src = readFileSync("src/components/encounters/play/PlayRosterRow.vue", "utf8");
      expect(src).toMatch(/container:\s*roster-row\s*\/\s*inline-size/);
      expect(src).toMatch(/@container roster-row \(min-width: 30rem\)\s*\{[^}]*\.row-compact-only\s*\{\s*display:\s*none/s);
      expect(src).toMatch(/\.row-full-only\s*\{\s*display:\s*none;\s*\}/);
      expect(src).not.toMatch(/@media/);
    });
  });
});
