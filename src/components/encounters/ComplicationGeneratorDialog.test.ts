// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref, shallowRef } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { AI_PROMPT_LIMIT_SHORT } from "@/ai/utils";

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  clearResult: vi.fn(),
  addEvent: vi.fn(),
  result: { value: null as object | null },
  npcs: [] as { id: string; name: string }[],
  monsters: [] as { id: string; name: string }[],
}));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ isAiEnabled: true }) }));
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => ({ availableNpcs: mocks.npcs, factions: [{ id: "enemy", name: "Enemies" }], addGeneratedEvent: mocks.addEvent }) }));
vi.mock("@/composables/monsters/useMonsterIndex", () => ({ useMonsterIndex: () => ({ data: ref(mocks.monsters) }) }));
vi.mock("@/ai/useComplicationGeneration", () => ({
  useComplicationGeneration: () => ({
    isGenerating: ref(false), error: ref(null), result: shallowRef(mocks.result.value), generate: mocks.generate, clearResult: mocks.clearResult,
  }),
}));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: () => 1 }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => true }) }));
vi.mock("@/composables/ai/useCampaignProviders", () => ({
  useCampaignProviders: () => ({ textCredits: (n: number) => n }),
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import ComplicationGeneratorDialog from "./ComplicationGeneratorDialog.vue";
import { useMadeUpDraftStore } from "@/stores/ui/madeUpDraft";

function mountDialog(props: { mode?: "complication" | "reinforcements"; steerSeed?: { text: string } | null } = {}) {
  return mount(ComplicationGeneratorDialog, {
    props: { modelValue: true, mode: "complication", ...props },
    global: { stubs: { Transition: false, GenerationCostBadge: true, AiOffNotice: true, AppCheckbox: true } },
    attachTo: document.body,
  });
}

enableAutoUnmount(afterEach);

describe("ComplicationGeneratorDialog", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    mocks.generate.mockReset();
    mocks.clearResult.mockReset();
    mocks.addEvent.mockReset();
    mocks.result.value = null;
    mocks.npcs.length = 0;
    mocks.monsters.length = 0;
    setActivePinia(createPinia());
  });

  // Bug caught: Ask Grimoire opened the fight's complication dialog with an empty steer, so the DM typed it again.
  it("fills the steer from the request Ask Grimoire left and does not generate by itself", () => {
    const w = mountDialog({ steerSeed: { text: "a rope bridge starts to fray" } });
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe("a rope bridge starts to fray");
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  // Bug caught: asking twice with the same words did nothing the second time (the prop looked unchanged).
  it("takes a second request even when its words are the same", async () => {
    const w = mountDialog({ steerSeed: { text: "same" } });
    await w.get("textarea").setValue("edited by the DM");
    await w.setProps({ steerSeed: { text: "same" } });
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe("same");
  });

  // Bug caught: a long request rode to the server uncut and was refused for its length.
  it("cuts the request to the steer's limit", () => {
    const w = mountDialog({ steerSeed: { text: "x".repeat(AI_PROMPT_LIMIT_SHORT + 40) } });
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toHaveLength(AI_PROMPT_LIMIT_SHORT);
  });

  it("leaves the steer empty when nothing was asked", () => {
    const w = mountDialog();
    expect((w.get("textarea").element as HTMLTextAreaElement).value).toBe("");
  });

  // Bug caught: an existing NPC or monster copied into a made-up one, losing its id (and a disguised NPC's cover).
  it.each([
    ["npc", "Innkeeper", "n1"],
    ["monster", "Goblin", "srd_goblin"],
  ] as const)("hands an existing %s back to the spawn picker by id, not to the form as a copy", async (kind, name, id) => {
    (kind === "npc" ? mocks.npcs : mocks.monsters).push({ id, name });
    mocks.result.value = { name: "Horn", narration: "A horn sounds.", reinforcements: [{ name, count: 1 }] };
    const madeUp = useMadeUpDraftStore();
    madeUp.ask("Bandit Captain", "2");
    mountDialog({ mode: "reinforcements" });
    const use = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Select it in the picker");
    use!.click();
    await flushPromises();
    expect(madeUp.pick).toEqual({ kind, id, name });
    expect(madeUp.result).toBeNull();
  });

  // Bug caught: the new creature the DM asked for was struck through as "will not be added", on the way to being added.
  it("does not strike through a new name the spawn form asked for", () => {
    mocks.result.value = { name: "Horn", narration: "A horn sounds.", reinforcements: [{ name: "Red Sash Captain", count: 1 }] };
    useMadeUpDraftStore().ask("Bandit Captain", "2");
    mountDialog({ mode: "reinforcements" });
    expect(document.body.textContent).toContain("Red Sash Captain");
    expect(document.body.textContent).not.toContain("will not be added");
  });

  // Bug caught: a creature asked for by the spawn form became an event in the list instead of filling the form.
  it("hands the first proposed creature to the form that asked, and adds no event", async () => {
    mocks.result.value = { name: "Horn", narration: "A horn sounds.", reinforcements: [{ name: "Red Sash Captain", count: 1 }], ai_provenance: { model: "m" } };
    const madeUp = useMadeUpDraftStore();
    madeUp.ask("Bandit Captain", "2");
    const w = mountDialog({ mode: "reinforcements" });
    const use = [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Check it in the form");
    use!.click();
    await flushPromises();
    expect(madeUp.result).toMatchObject({ name: "Red Sash Captain", cr: "2", ac: 14, hp: 45, provenance: { model: "m" } });
    expect(madeUp.pick).toBeNull();
    expect(mocks.addEvent).not.toHaveBeenCalled();
    expect(w.emitted("update:modelValue")?.at(-1)).toEqual([false]);
  });
});
