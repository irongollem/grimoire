import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuestDetailsSection from "./QuestDetailsSection.vue";
import type { Quest } from "@/types/quest.types";

const mocks = vi.hoisted(() => ({
  updateQuest: vi.fn(),
  npcs: [] as Array<{ id: string; name: string }>,
  locations: [] as Array<{ id: string; name: string }>,
  allQuests: [] as Array<{ id: string; title: string }>,
  xpLevelling: false,
  arcs: [] as Array<{ id: string; name: string }>,
}));
vi.mock("@/composables/canon/useCanonArcs", () => ({ useCanonArcs: () => ({ data: { value: mocks.arcs } }) }));

vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: (enabled?: () => boolean) => ({ data: { value: enabled?.() ? mocks.npcs : undefined } }),
  useNpc: (id: { value: string }) => ({ data: { value: mocks.npcs.find((n) => n.id === id.value) } }),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useAllLocations: (enabled?: () => boolean) => ({ data: { value: enabled?.() ? mocks.locations : undefined } }),
  useLocation: (id: () => string | null) => ({ data: { value: mocks.locations.find((l) => l.id === id()) } }),
}));
vi.mock("@/composables/rules/useOptionalRules", async () => {
  const { computed } = await import("vue");
  // A real ref: the template tests it, and a plain object is always truthy there.
  return { useIsRuleEnabled: () => computed(() => mocks.xpLevelling) };
});
vi.mock("@/composables/quests/useQuests", () => ({
  useQuests: () => ({ data: { value: mocks.allQuests } }),
  useUpdateQuest: () => ({ mutateAsync: mocks.updateQuest }),
}));

function quest(overrides: Partial<Quest> = {}): Quest {
  return {
    id: "quest-1",
    user_id: "u1",
    campaign_id: "campaign-1",
    parent_quest_id: null,
    arc_id: null,
    title: "The Unseen",
    summary: "A rumor of something wrong at the mill.",
    dm_content: null,
    status: "active",
    giver_npc_id: null,
    location_id: null,
    tags: ["mill"],
    started_at: null,
    resolved_at: null,
    entry_beat_id: null, xp_reward: null, xp_awarded_at: null, demo_source: null, ai_provenance: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function mountDetails(overrides: Partial<Quest> = {}) {
  return mount(QuestDetailsSection, {
    props: { quest: quest(overrides) },
    global: { stubs: { EntityCombobox: true } },
  });
}

describe("QuestDetailsSection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.updateQuest.mockReset();
    mocks.updateQuest.mockResolvedValue(undefined);
    mocks.npcs = [];
    mocks.locations = [];
    mocks.allQuests = [];
    mocks.xpLevelling = false;
    mocks.arcs = [];
  });
  afterEach(() => vi.useRealTimers());

  // Fields autosave through useAutosave: an edit waits out the 2s debounce.
  async function settle() {
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
  }

  const box = (w: ReturnType<typeof mountDetails>, placeholder: string) =>
    w.findAllComponents({ name: "EntityCombobox" }).find((c) => c.props("placeholder") === placeholder)!;

  // Fails on an "Opens at", a sharing field or a second status control creeping back into the
  // panel: the entry is set on a beat, sharing is the Players section's own write, and the status is the quest column's.
  it("shows the quest-level details only: no opening beat, no sharing, no status", () => {
    const fields = mountDetails().findAll("span.text-caption").map((span) => span.text());
    expect(fields).toEqual(["Giver", "Location", "Part of", "Tags"]);
    expect(mountDetails().findAll("input")[0]!.attributes("aria-label")).toBe("Title");
    // The players' line moved to the quest column; a second copy here would fight it.
    expect(mountDetails().find('input[aria-label="Premise"]').exists()).toBe(false);
  });

  // The quest column and the run cockpit write `status`; a details save must never put a stale one back.
  it("never writes the status: a save sends only what changed here", async () => {
    const wrapper = mountDetails({ status: "active" });
    await wrapper.setProps({ quest: quest({ status: "completed" }) });
    await wrapper.find('input[aria-label="Title"]').setValue("A new title");
    await settle();
    expect(mocks.updateQuest).toHaveBeenCalledOnce();
    expect(mocks.updateQuest.mock.calls[0]![0].update).toEqual({ title: "A new title" });
  });

  it("a cleared quest giver is saved as no giver, not as an empty id", async () => {
    mocks.npcs = [{ id: "npc-1", name: "Oarus" }];
    const wrapper = mountDetails({ giver_npc_id: "npc-1" });
    box(wrapper, "Search NPCs…").vm.$emit("update:modelValue", "");
    await settle();
    expect(mocks.updateQuest.mock.calls[0]![0].update).toEqual({ giver_npc_id: null });
  });

  it("a quest cannot be made part of itself", () => {
    mocks.allQuests = [{ id: "quest-1", title: "The Unseen" }, { id: "quest-2", title: "" }];
    expect(box(mountDetails(), "Search quests…").props("options")).toEqual([{ id: "quest-2", name: "Untitled Quest" }]);
  });

  it("opening another quest saves the pending edit to the quest it was made on, at once", async () => {
    const wrapper = mountDetails();
    await wrapper.find('input[aria-label="Title"]').setValue("Edited title");
    await wrapper.setProps({ quest: quest({ id: "quest-2", title: "Another" }) });
    await flushPromises();
    expect(mocks.updateQuest).toHaveBeenCalledTimes(1);
    expect(mocks.updateQuest).toHaveBeenCalledWith({ id: "quest-1", update: { title: "Edited title" } });
  });

  // Fails if the quest title cannot be edited from the panel, now that the header only shows it.
  it("saves an edited title, trimmed", async () => {
    const wrapper = mountDetails();
    await wrapper.find('input[aria-label="Title"]').setValue("  The Seen  ");
    await settle();
    expect(mocks.updateQuest).toHaveBeenCalledWith({ id: "quest-1", update: { title: "The Seen" } });
  });

  // Fails if clearing the field writes an empty title over the quest's name.
  it("never saves an empty title: the last saved one stays", async () => {
    const wrapper = mountDetails();
    await wrapper.find('input[aria-label="Title"]').setValue("   ");
    await settle();
    expect(mocks.updateQuest).not.toHaveBeenCalled();
  });

  describe("the arc it belongs to (#1258 item 7)", () => {
    const arcSelect = (w: ReturnType<typeof mountDetails>) => w.find('select[aria-label="The arc it belongs to"]');

    // Bug caught: the picker shown (or its write sent) with no arc to choose, cluttering every quest of a campaign without arcs.
    it("stays out of the way until the campaign has an arc", () => {
      expect(arcSelect(mountDetails()).exists()).toBe(false);
      mocks.arcs = [{ id: "a1", name: "The drowned god" }];
      expect(arcSelect(mountDetails()).exists()).toBe(true);
    });

    // Bug caught: the choice kept in the draft but never written, or written under another column, so a quest never joined its arc.
    it("saves the chosen arc, and no arc as null rather than an empty id", async () => {
      mocks.arcs = [{ id: "a1", name: "The drowned god" }];
      const w = mountDetails();
      await arcSelect(w).setValue("a1");
      await settle();
      expect(mocks.updateQuest).toHaveBeenLastCalledWith({ id: "quest-1", update: { arc_id: "a1" } });
      await arcSelect(w).setValue("");
      await settle();
      expect(mocks.updateQuest).toHaveBeenLastCalledWith({ id: "quest-1", update: { arc_id: null } });
    });
  });

  describe("what the quest is worth (#1021 row 27)", () => {
    const xpField = (w: ReturnType<typeof mountDetails>) => w.find('input[aria-label="XP for completing it"]');

    it("a campaign that levels by milestone is not asked what a quest is worth", () => {
      expect(xpField(mountDetails()).exists()).toBe(false);
    });

    it("saves a typed amount as a number, and an emptied field as no XP rather than zero", async () => {
      mocks.xpLevelling = true;
      const w = mountDetails({ xp_reward: 900 });
      await xpField(w).setValue("1800");
      await settle();
      expect(mocks.updateQuest).toHaveBeenLastCalledWith({ id: "quest-1", update: { xp_reward: 1800 } });
      await xpField(w).setValue("");
      await settle();
      expect(mocks.updateQuest).toHaveBeenLastCalledWith({ id: "quest-1", update: { xp_reward: null } });
    });
  });
});
