// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import PlayRoster from "./PlayRoster.vue";
import { useBulkSelection } from "@/composables/useBulkSelection";
import { underTestRun } from "@/test/testRunProvide";
import type { RunCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import type { CharacterMemorial } from "@/types/memorial.types";

const mocks = vi.hoisted(() => ({
  party: [] as unknown[],
  memorials: undefined as unknown[] | undefined,
  selection: undefined as unknown as { selection: unknown },
}));

vi.mock("@/composables/encounters/useRunnerGroupActions", () => ({ useInjectedRunnerGroupActions: () => mocks.selection }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: { value: mocks.party } }) }));
vi.mock("@/composables/memorials/useMemorials", () => ({ useCampaignMemorials: () => ({ data: { value: mocks.memorials } }) }));

enableAutoUnmount(afterEach);

const stubs = {
  SetDownDialog: { name: "SetDownDialog", props: ["open", "mode", "member"], template: "<div data-testid='dialog' />" },
  PlayRosterRow: {
    name: "PlayRosterRow",
    props: ["combatant", "factions", "active", "selected", "picked"],
    emits: ["select", "pick"],
    template: `<div class="row" :data-row-id="combatant.instance_id" :data-picked="picked" :data-active="active" @click="$emit('select', combatant.instance_id)">
      <input class="hp" :data-for="combatant.instance_id" />
      <input type="checkbox" class="pick" @change="$emit('pick', combatant.instance_id)" />
    </div>`,
  },
};

const pc = (id: string, failures = 0): RunCombatant =>
  ({ instance_id: id, type: "player", name: id, party_member_id: "pm1", death_saves: { successes: 0, failures } }) as unknown as RunCombatant;
const mon = (id: string): RunCombatant =>
  ({ instance_id: id, type: "monster", name: id, death_saves: { successes: 0, failures: 0 } }) as unknown as RunCombatant;

const mountRoster = (combatants: RunCombatant[], extra: Record<string, unknown> = {}, global: Record<string, unknown> = {}) =>
  mount(PlayRoster, {
    props: { combatants, factions: [], selectedId: null, activeId: null, ...extra },
    global: { stubs, ...global },
    attachTo: document.body,
  });

describe("PlayRoster", () => {
  beforeEach(() => {
    mocks.selection = { selection: useBulkSelection() };
    mocks.party = [{ id: "pm1", name: "Chicory" } as PartyMember];
    mocks.memorials = [];
  });

  describe("fallen offer", () => {
    const shown = (cs: RunCombatant[], global: Record<string, unknown> = {}) =>
      mountRoster(cs, {}, global).find("[data-testid=fallen-offer]").exists();

    it("offers to mark a party member with three failed saves and opens the dialog for them", async () => {
      const w = mountRoster([pc("i1", 3)]);
      expect(w.find("[data-testid=fallen-offer]").exists()).toBe(true);
      await w.get("[data-testid=offer-mark]").trigger("click");
      const dialog = w.findComponent({ name: "SetDownDialog" });
      expect(dialog.props("open")).toBe(true);
      expect(dialog.props("mode")).toBe("fallen");
      expect(dialog.props("member")).toMatchObject({ id: "pm1" });
    });

    // Bug caught (#1437): a rehearsed death offered to memorialise the real character.
    it("makes no offer in a test run", () => {
      expect(shown([pc("i1", 3)], { provide: underTestRun() })).toBe(false);
    });
    it("waits for the third failed save", () => {
      expect(shown([pc("i1", 2)])).toBe(false);
    });
    it("makes no offer once a memorial is in effect, or while memorials load", () => {
      mocks.memorials = [{ party_member_id: "pm1", restored_at: null } as CharacterMemorial];
      expect(shown([pc("i1", 3)])).toBe(false);
      mocks.memorials = undefined;
      expect(shown([pc("i1", 3)])).toBe(false);
    });
    it("makes no offer for a monster, and 'Not yet' hides it for the run", async () => {
      expect(shown([{ ...mon("m1"), death_saves: { successes: 0, failures: 3 } } as RunCombatant])).toBe(false);
      const w = mountRoster([pc("i1", 3)]);
      await w.get("[data-testid=offer-dismiss]").trigger("click");
      expect(w.find("[data-testid=fallen-offer]").exists()).toBe(false);
    });
    it("draws the offer under its own row", () => {
      const w = mountRoster([mon("m1"), pc("i1", 3), mon("m2")]);
      const kids = [...w.element.children].map((e) => e.getAttribute("data-row-id") ?? e.getAttribute("data-testid"));
      expect(kids.slice(0, 4)).toEqual(["m1", "i1", "fallen-offer", "m2"]);
    });
  });

  describe("active row", () => {
    const scrolled = vi.fn();
    beforeEach(() => {
      scrolled.mockReset();
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled(this.getAttribute("data-row-id"));
      };
    });

    // Bug caught: the turn moved off the bottom of a long roster and the DM had to hunt for it.
    it("scrolls the row into view when the turn moves to it", async () => {
      const w = mountRoster([mon("a"), mon("b")], { activeId: "a" });
      await nextTick();
      scrolled.mockReset();
      await w.setProps({ activeId: "b" });
      await nextTick();
      expect(scrolled).toHaveBeenCalledWith("b");
    });

    it("tells the row it is the active one, and only that row", () => {
      const w = mountRoster([mon("a"), mon("b")], { activeId: "b" });
      expect(w.findAll(".row").map((r) => r.attributes("data-active"))).toEqual(["false", "true"]);
    });
  });

  // Bug caught: rows keyed by position handed a half-typed HP to whichever creature took the slot after a re-sort.
  it("keeps a half-typed value with its own creature when the list re-sorts", async () => {
    const [a, b] = [mon("a"), mon("b")];
    const w = mountRoster([a, b]);
    await w.get(".hp[data-for=b]").setValue("17");
    await w.setProps({ combatants: [b, a] });
    expect((w.get(".hp[data-for=b]").element as HTMLInputElement).value).toBe("17");
    expect((w.get(".hp[data-for=a]").element as HTMLInputElement).value).toBe("");
  });

  describe("selection", () => {
    // Bug caught: the roster kept a selection of its own, so the map's Shift-pick and the checkboxes disagreed.
    it("toggles the shared selection and passes it back as picked", async () => {
      const w = mountRoster([mon("a"), mon("b")]);
      await w.findAll(".pick")[1]!.trigger("change");
      const sel = mocks.selection.selection as ReturnType<typeof useBulkSelection>;
      expect(sel.isSelected("b")).toBe(true);
      expect(w.findAll(".row").map((r) => r.attributes("data-picked"))).toEqual(["false", "true"]);
    });

    it("shows a pick made elsewhere (the map)", async () => {
      const w = mountRoster([mon("a"), mon("b")]);
      (mocks.selection.selection as ReturnType<typeof useBulkSelection>).toggle("a");
      await nextTick();
      expect(w.findAll(".row").map((r) => r.attributes("data-picked"))).toEqual(["true", "false"]);
    });

    // Decision 10: clicking a picked row again does nothing at the roster level beyond select(id).
    it("forwards a row click as select(id), also for the already selected row, and does not toggle", async () => {
      const w = mountRoster([mon("a")], { selectedId: "a" });
      await w.get(".row").trigger("click");
      expect(w.emitted("select")).toEqual([["a"]]);
    });
  });
});
