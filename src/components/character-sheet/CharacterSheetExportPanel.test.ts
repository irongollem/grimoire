// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { PartyMember } from "@/types/party.types";

const h = vi.hoisted(() => ({ exportPdf: vi.fn(), release: null as null | (() => void), gate: null as null | Promise<void>, speedGate: null as null | Promise<void>, releaseSpeed: null as null | (() => void) }));
const acValue = ref(10);
const numbers = ref({ speed: { walkFeet: 30 }, hpMax: 32 });
vi.mock("@/composables/party/useSheetNumbers", () => ({ useSheetNumbers: () => ({ numbers, settled: () => h.speedGate }) }));
vi.mock("@/composables/party/useArmorClass", () => ({
  useMemberArmorClass: () => ({ ac: acValue, settled: () => h.gate }),
}));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: ref({}), settledJack: () => Promise.resolve({ mode: "none", features: [] }) }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useClassDefinitionsByIds", () => ({ useClassDefinitionsByIds: () => ({ loaded: ref(true), definitions: ref({ system: [], custom: [], subclasses: [] }) }) }));
vi.mock("@/composables/party/usePartyMemberBackstory", () => ({ useBackstoryOpening: () => ({ data: ref(null) }) }));
vi.mock("@/composables/party/useCharacterSheetPdf", () => ({
  useCharacterSheetPdf: () => ({ isGenerating: ref(false), exportPdf: h.exportPdf }),
  SHEET_THEMES: [], ILLUSTRATED_THEMES: [],
}));

import CharacterSheetExportPanel from "./CharacterSheetExportPanel.vue";

describe("CharacterSheetExportPanel", () => {
  // Bug caught: the PDF printed with the AC of a character whose features had not loaded (the unarmoured number), never corrected.
  it("waits for the armour class to settle, then prints the number it settled on", async () => {
    h.gate = new Promise<void>((resolve) => { h.release = resolve; });
    h.speedGate = Promise.resolve();
    const w = mount(CharacterSheetExportPanel, {
      props: { member: { id: "m" } as PartyMember, inventory: [], storageKey: "" },
      global: { stubs: { CharacterSheetRenderer: true, IllustratedSheetDocument: true } },
    });
    const button = w.findAll("button").find((b) => /export|download|pdf/i.test(b.text()));
    await button?.trigger("click");
    await flushPromises();
    expect(h.exportPdf).not.toHaveBeenCalled();
    acValue.value = 17;
    h.release?.();
    await flushPromises();
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
    expect(h.exportPdf.mock.calls[0]?.[3]).toMatchObject({ ac: 17 });
  });

  // Bug caught: the PDF printed the walk of a character whose features and gear had not loaded, so Fast Movement or heavy armor's penalty was missing.
  it("waits for the speed to settle, then prints the numbers it settled on", async () => {
    h.exportPdf.mockClear();
    h.gate = Promise.resolve();
    h.speedGate = new Promise<void>((resolve) => { h.releaseSpeed = resolve; });
    numbers.value = { speed: { walkFeet: 30 }, hpMax: 32 };
    const w = mount(CharacterSheetExportPanel, {
      props: { member: { id: "m" } as PartyMember, inventory: [], storageKey: "" },
      global: { stubs: { CharacterSheetRenderer: true, IllustratedSheetDocument: true } },
    });
    await w.findAll("button").find((b) => /export|download|pdf/i.test(b.text()))?.trigger("click");
    await flushPromises();
    expect(h.exportPdf).not.toHaveBeenCalled();
    numbers.value = { speed: { walkFeet: 40 }, hpMax: 37 };
    h.releaseSpeed?.();
    await flushPromises();
    expect(h.exportPdf.mock.calls[0]?.[3]).toMatchObject({ numbers: { speed: { walkFeet: 40 }, hpMax: 37 } });
  });
});
