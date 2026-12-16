// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import InventoryCatalogueCreate from "./InventoryCatalogueCreate.vue";

const h = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@/composables/items/useItems", () => ({ useCreateItem: () => ({ mutateAsync: h.create }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1", canGenerate: false }) }));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: () => 1 }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => true }) }));
vi.mock("@/composables/ai/useCampaignProviders", () => ({ useCampaignProviders: () => ({ textCredits: () => 1 }) }));
vi.mock("@/ai/useItemGeneration", () => ({ useItemGeneration: () => ({ generate: vi.fn(), error: ref(null) }) }));

const mountForm = () => mount(InventoryCatalogueCreate, { props: { mode: "manual", name: "Test", notes: null, campaignId: "c1" }, global: { stubs: { RichTextEditor: true } } });

beforeEach(() => {
  vi.clearAllMocks();
  h.create.mockResolvedValue({ id: "new" });
});

describe("InventoryCatalogueCreate armour", () => {
  // Bug caught: the form still writing the dropped `armor_class` text, so a created armour wore as nothing.
  it("creates a typed armour with its structured armor and no effects", async () => {
    const w = mountForm();
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("armor");
    await w.findAll("select").find((s) => s.text().includes("Chain mail"))?.setValue("breastplate");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(h.create.mock.calls[0][0]).toMatchObject({ item_type: "armor", armor: { kind: "body", category: "medium", base: 14, dex: 2 } });
    expect(h.create.mock.calls[0][0].mechanics).toEqual({});
  });

  // Bug caught: switching the type to a weapon keeping the armour chosen under armor, so a sword saved with plate's numbers.
  it("keeps no armour for an item that is not armour", async () => {
    const w = mountForm();
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("armor");
    await w.findAll("select").find((s) => s.text().includes("Chain mail"))?.setValue("plate");
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("gear");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(h.create.mock.calls[0][0].armor).toBeNull();
  });

  // Bug caught: a refused armour (a base outside the table) being saved anyway.
  it("will not create armour the rules refuse, and says why", async () => {
    const w = mountForm();
    await w.findAll("select").find((s) => s.text().includes("Wondrous"))?.setValue("armor");
    await w.findAll("select").find((s) => s.text().includes("Chain mail"))?.setValue("plate");
    await w.find('input[min="0"][max="40"]').setValue("99");
    await w.find("form").trigger("submit");
    await flushPromises();
    expect(h.create).not.toHaveBeenCalled();
    expect(w.text()).toContain("armor.base");
  });
});
