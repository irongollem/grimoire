// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref, shallowRef } from "vue";
import type { RollTableRollResult } from "@/lib/rollTables/rollTableRoll";

const OWN = "0b8f2c1e-6a53-4c0e-9a1d-7c1d2f3a4b5c";
const table = { id: OWN, name: "Rumours", dice: "1d6", entries: [{ min: 1, max: 6, label: "Fog rolls in" }] };
const known = shallowRef<Record<string, unknown>>({});
vi.mock("@/composables/ask/useFamiliarTables", () => ({
  useFamiliarTables: () => ({ ready: ref(true), resolve: (id: string) => known.value[id] ?? null }),
}));
vi.mock("@/composables/tableQuestions/useEntryPictures", () => ({ useEntryPictures: () => ref(new Map([["npc:n1", { name: "Mara", image_url: null, focal: null }]])) }));

vi.mock("@/components/ask/AskNameCard.vue", () => ({
  __esModule: true,
  default: { props: ["item"], template: '<p data-testid="name-card">{{ item.kind }} {{ item.cultureId }}</p>' },
}));

const player = ref(false);
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isPlayer() { return player.value; } }) }));

import AskTableCard from "./AskTableCard.vue";

const roll = (text: string, rolled: number, entry: object | null = { min: 1, max: 6, label: text }) =>
  ({ seed: 1, rolled, entry, text, root: { tableId: OWN, tableName: "Rumours", sides: 6, rolled, entry, text, children: [] } }) as unknown as RollTableRollResult;

const card = (rolls: RollTableRollResult[], tableId = OWN) =>
  mount(AskTableCard, {
    props: { item: { kind: "table", id: 1, tableId, tableName: "Rumours", dice: "1d6", rolls } },
    global: { stubs: { RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' } } },
  });

describe("AskTableCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    player.value = false;
    known.value = { [OWN]: table, lib_rumours: { ...table, id: "lib_rumours" } };
  });

  // Bug caught: the newest result swapped for an earlier one, or the history dropped.
  it("leads with the newest roll and lists the earlier ones under it", () => {
    const w = card([roll("newest", 3), roll("older", 2), roll("nothing", 5, null)]);
    expect(w.get('[data-testid="ask-table-result"]').text()).toBe("newest");
    expect(w.get('[data-testid="ask-table-earlier"]').text()).toBe("Earlier: older · no entry (5)");
    expect(w.get('[data-testid="ask-table-rolled"]').text()).toBe("1d6: 3");
  });

  // Bug caught: a sparse table's uncovered face drawn as an empty box, with a Copy of nothing.
  it("says which face no entry covers", () => {
    const w = card([roll("(nothing)", 5, null)]);
    expect(w.get('[data-testid="ask-table-uncovered"]').text()).toBe("No entry covers this result (5).");
    expect(w.find('[data-testid="ask-table-copy"]').exists()).toBe(false);
  });

  // Bug caught: "Ask the table" offered on a book's table, which is not the DM's to send.
  it("offers to ask the table for the DM's own tables only", () => {
    expect(card([roll("a", 1)]).find('[data-testid="ask-table-send"]').exists()).toBe(true);
    expect(card([roll("a", 1)], "lib_rumours").find('[data-testid="ask-table-send"]').exists()).toBe(false);
  });

  // Bugs caught: a player offered "Ask the table" (a shared row looks like an own one), or told the table left the
  // campaign when the DM only stopped sharing it.
  it("lets a player roll a shared table but not put it to the table, and says when it is no longer shared", () => {
    player.value = true;
    const w = card([roll("a", 1)]);
    expect(w.find('[data-testid="ask-table-send"]').exists()).toBe(false);
    known.value = {};
    expect(card([roll("a", 1)]).get('[data-testid="ask-table-deleted"]').text()).toBe("Your DM no longer shares this table.");
  });

  // Bug caught: Roll again on a deleted table throwing or rolling nothing, with no word about why.
  it("says a deleted table is gone and keeps what was rolled", async () => {
    known.value = {};
    const w = card([roll("Fog rolls in", 1)]);
    expect(w.find('[data-testid="ask-table-deleted"]').exists()).toBe(true);
    expect(w.get('[data-testid="ask-table-again"]').attributes("disabled")).toBeDefined();
    expect(w.get('[data-testid="ask-table-result"]').text()).toBe("Fog rolls in");
  });

  it("rolls the live table again and hands the roll up", async () => {
    const w = card([roll("old", 1)]);
    await w.get('[data-testid="ask-table-again"]').trigger("click");
    const [rolledTable, result] = w.emitted("rolled")![0] as [typeof table, RollTableRollResult];
    expect(rolledTable.id).toBe(OWN);
    expect(result.text).toBe("Fog rolls in");
  });

  // Bug caught: Copy taking an earlier result, or claiming to have copied when the clipboard refused.
  it("copies the newest result, and says so only when it was copied", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const w = card([roll("newest", 1), roll("older", 2)]);
    const copy = w.get('[data-testid="ask-table-copy"]');
    await copy.trigger("click");
    await flushPromises();
    expect(copy.text()).toBe("Copy");
    await copy.trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith("newest");
    expect(copy.text()).toBe("Copied");
  });

  // Bug caught: the thing an entry names not linked from its result.
  it("links the creature, item or NPC the entry names", () => {
    const w = card([roll("a", 1, { min: 1, max: 6, label: "a", ref: { kind: "npc", id: "n1" } })]);
    const link = w.get('[data-testid="ask-table-ref"]');
    expect(link.text()).toBe("Open Mara →");
    expect(link.attributes("href")).toBe("/npcs/n1");
  });

  // Bug caught: what a table inside the table named (or a "roll twice" result) left with no way to it.
  it("links what a roll inside the roll names", () => {
    const nested = roll("a", 1);
    nested.root.children.push({ ...nested.root, entry: { min: 1, max: 6, label: "a", ref: { kind: "npc", id: "n1" } } as never, children: [] });
    expect(card([nested]).get('li a[href="/npcs/n1"]').text()).toBe("Open Mara →");
  });

  // Bug caught: a card for a culture (a conversation kept from before) rolling a part as "gull", or showing a roll card at all.
  it("is the Name card with that culture picked when the table is a culture", async () => {
    known.value = { culture_1: { id: "culture_1", name: "Coastal", dice: null, entries: [{ label: "gull", slot: "start", concept: "bird" }], name_patterns: ["family"] } };
    const w = card([], "culture_1");
    await flushPromises();
    expect(w.get('[data-testid="name-card"]').text()).toBe("names culture_1");
    expect(w.find('[data-testid="ask-table-card"]').exists()).toBe(false);
  });
});
