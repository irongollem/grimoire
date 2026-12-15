import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { computed, ref } from "vue";
import type { DocumentImport } from "@/types/documentImport.types";

const mocks = vi.hoisted(() => ({ active: { value: null as unknown }, canSmartSearch: true }));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ get canSmartSearch() { return mocks.canSmartSearch; } }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ fromError: (_e: unknown, f: string) => f, info: vi.fn() }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: ref(false) }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => true }) }));
vi.mock("@/composables/campaign/useDocumentImport", () => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: ref(false) });
  return {
    useActiveDocumentImport: () => ({ data: computed(() => mocks.active.value), isPending: ref(false) }),
    useCreateDocumentImport: mutation,
    useStartExtraction: mutation,
    useRetryDocumentImport: mutation,
    useAbandonDocumentImport: mutation,
    useImportCost: () => ({ estimate: ref(null), isLoading: ref(false), isError: ref(false) }),
  };
});
vi.mock("@/components/campaign/DocumentImportWizard.vue", () => ({ default: { name: "DocumentImportWizard", template: "<div class='wizard' />" } }));
vi.mock("@/components/campaign/DocumentImportPasteStep.vue", () => ({ default: { name: "DocumentImportPasteStep", template: "<div class='paste' />" } }));
vi.mock("@/components/campaign/ArchiveImportPanel.vue", () => ({
  default: { name: "ArchiveImportPanel", props: ["importRow"], template: "<div class='archive' />" },
}));

import { useAskPrefillStore } from "@/stores/ui/askPrefill";
import DocumentImportTab from "./DocumentImportTab.vue";

function row(over: Partial<DocumentImport>): DocumentImport {
  return {
    id: "r1",
    user_id: "u",
    campaign_id: "c",
    display_name: "Import",
    page_count: 3,
    status: "review",
    source_paths: [],
    rights_attested_at: "2026-10-07T00:00:00Z",
    error: null,
    expires_at: "2026-11-07T00:00:00Z",
    created_at: "2026-10-07T00:00:00Z",
    updated_at: "2026-10-07T00:00:00Z",
    ...over,
  } as DocumentImport;
}

beforeEach(() => setActivePinia(createPinia()));

describe("DocumentImportTab and the Familiar's told story", () => {
  // Bug caught: the DM pressing Turn this into my canon and landing on Upload, where nothing shows what they told.
  it("opens on the paste step when the Familiar has left a story for it, and not otherwise", () => {
    mocks.active.value = null;
    mocks.canSmartSearch = true;
    expect(mount(DocumentImportTab).find(".paste").exists()).toBe(false);
    useAskPrefillStore().offer("document_import", "I said: hi");
    expect(mount(DocumentImportTab).find(".paste").exists()).toBe(true);
    // The tab only switches the source: taking the text is the paste step's, so it is still waiting.
    expect(useAskPrefillStore().pending.document_import).toBeDefined();
  });

  // Bug caught: landing on an old import in review with the new story gone and nothing said about it. A wiki export's
  // review counts too: it sits on the same screen as the paste step, which would otherwise take the story.
  it.each(["text", "archive"] as const)("says the story is waiting while a %s import is in review", (source_kind) => {
    mocks.canSmartSearch = true;
    mocks.active.value = row({ source_kind });
    expect(mount(DocumentImportTab).find("[data-testid=held-story]").exists()).toBe(false);
    useAskPrefillStore().offer("document_import", "The light is out.");
    const wrapper = mount(DocumentImportTab);
    expect(wrapper.find("[data-testid=held-story]").exists()).toBe(true);
    expect(wrapper.find(".paste").exists()).toBe(false);
  });
});

describe("DocumentImportTab and a wiki export", () => {
  it("offers Wiki export as a third source", () => {
    mocks.active.value = null;
    const wrapper = mount(DocumentImportTab);
    expect(wrapper.text()).toContain("Wiki export");
    expect(wrapper.text()).toContain("Paste text");
  });

  it("offers only the wiki export, and says why, when the campaign has AI off", () => {
    mocks.active.value = null;
    mocks.canSmartSearch = false;
    const wrapper = mount(DocumentImportTab);
    expect(wrapper.findComponent({ name: "ArchiveImportPanel" }).exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Paste text");
    expect(wrapper.text()).toContain("uses AI, which is off for this campaign");
    mocks.canSmartSearch = true;
  });

  it("never hands an archive row in review to the AI wizard: it goes to the archive panel", () => {
    mocks.active.value = row({
      source_kind: "archive",
      extracted: { archive: { version: 1, source: "obsidian", pages: [] } },
      imported_counts: {},
      ai_provenance: null,
    });
    const wrapper = mount(DocumentImportTab);
    expect(wrapper.findComponent({ name: "DocumentImportWizard" }).exists()).toBe(false);
    const panel = wrapper.findComponent({ name: "ArchiveImportPanel" });
    expect(panel.exists()).toBe(true);
    expect(panel.props("importRow")).toMatchObject({ id: "r1", source_kind: "archive" });
  });

  it("still hands an AI row in review to the wizard", () => {
    mocks.active.value = row({ source_kind: "text", extracted: {}, imported_counts: {}, ai_provenance: null });
    const wrapper = mount(DocumentImportTab);
    expect(wrapper.findComponent({ name: "DocumentImportWizard" }).exists()).toBe(true);
    expect(wrapper.findComponent({ name: "ArchiveImportPanel" }).exists()).toBe(false);
  });

  describe("a failed AI import", () => {
    const failed = (expires_at: string) =>
      row({ source_kind: "text", status: "failed", error: "The model gave up.", expires_at, extracted: {}, imported_counts: {}, ai_provenance: null });
    const retry = (w: ReturnType<typeof mount>) => w.findAll("button").find((b) => b.text() === "Retry extraction");

    it("offers Retry while the stored document still exists", () => {
      mocks.active.value = failed(new Date(Date.now() + 86_400_000).toISOString());
      const wrapper = mount(DocumentImportTab);
      expect(wrapper.text()).toContain("The model gave up.");
      expect(retry(wrapper)).toBeDefined();
    });

    it("withdraws Retry once the document has expired and been swept, keeping Discard", () => {
      mocks.active.value = failed(new Date(Date.now() - 86_400_000).toISOString());
      const wrapper = mount(DocumentImportTab);
      expect(retry(wrapper)).toBeUndefined();
      expect(wrapper.findAll("button").some((b) => b.text() === "Discard")).toBe(true);
    });
  });
});
