import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useLookupUiStore } from "./lookup";

const campaign = reactive({ activeCampaignId: "c1" });
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));

describe("useLookupUiStore", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: a second press of the hotkey, with the panel already open, not returning focus to the box.
  it("asks for focus on every open, not only the first", () => {
    const lookup = useLookupUiStore();
    lookup.openPanel();
    lookup.openPanel();
    expect([lookup.open, lookup.focusRequest]).toEqual([true, 2]);
  });

  // Bug caught: showing a record from a link also pulling the caret into the search box (a phone keyboard over it).
  it("shows a subject without asking for focus", () => {
    const lookup = useLookupUiStore();
    lookup.show({ kind: "condition", name: "Prone" });
    expect([lookup.open, lookup.focusRequest]).toEqual([true, 0]);
    expect(lookup.subject).toEqual({ kind: "condition", name: "Prone" });
  });
});

describe("useLookupUiStore across campaigns", () => {
  // Bug caught: the record read in one campaign still showing after switching to another.
  it("drops what was being read when the campaign changes", async () => {
    setActivePinia(createPinia());
    const lookup = useLookupUiStore();
    lookup.show({ kind: "npc", id: "n1" });
    lookup.showRow({ kind: "item", id: "i1", name: "Rope", note: "your inventory" });
    campaign.activeCampaignId = "c2";
    await nextTick();
    expect([lookup.subject, lookup.playerSubject]).toEqual([null, null]);
  });
});
