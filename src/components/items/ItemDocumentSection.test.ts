import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { Item } from "@/types/item.types";

const written = vi.hoisted(() => ({ entries: [] as unknown[] }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "u1" } }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignDmIds", () => ({ useCampaignDmIds: () => ref(new Set<string>()) }));
vi.mock("@/composables/items/useItemEntries", () => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: ref(false) });
  return {
    useItemEntries: () => ({ data: ref(written.entries) }),
    useAddItemEntry: mutation,
    useUpdateItemEntry: mutation,
    useDeleteItemEntry: mutation,
  };
});
vi.mock("@/composables/useImageUpload", () => ({
  extractRichTextImageUrls: () => [],
}));
vi.mock("@/components/common/richtext/RichTextEditor.vue", () => ({ default: { template: "<div data-composer />" } }));
vi.mock("@/components/common/richtext/RichTextViewer.vue", () => ({ default: { template: "<div />" } }));

import ItemDocumentSection from "./ItemDocumentSection.vue";

function section(id: string, over: { canWriteEntries?: boolean; campaignId?: string | null } = {}) {
  return mount(ItemDocumentSection, {
    props: {
      item: { id, content: null } as Item,
      campaignId: "11111111-1111-4111-8111-111111111111",
      canWriteEntries: true,
      authorPartyMemberId: null,
      canModerate: true,
      ...over,
    },
  });
}

const VAULT_ITEM = "22222222-2222-4222-8222-222222222222";
const LIBRARY_ITEM = "srd_grimoire_bundled_forged_document";
const COPY_FIRST = "Copy this shared item to your Vault";

/** DUNGEON-GRIMOIRE-17: the composer was offered on a library item, and every Add failed on its text id. */
describe("ItemDocumentSection on a library item", () => {
  it("offers no composer, and says to copy the item first", () => {
    const wrapper = section(LIBRARY_ITEM);
    expect(wrapper.find("[data-composer]").exists()).toBe(false);
    expect(wrapper.text()).toContain(COPY_FIRST);
  });

  it("keeps the composer on an item of the DM's own, without the note", () => {
    const wrapper = section(VAULT_ITEM);
    expect(wrapper.find("[data-composer]").exists()).toBe(true);
    expect(wrapper.text()).not.toContain(COPY_FIRST);
  });

  it.each([
    ["someone who may not write", { canWriteEntries: false }],
    ["no active campaign", { campaignId: null }],
  ])("does not tell %s to copy it", (_who, over) => {
    expect(section(LIBRARY_ITEM, over).text()).not.toContain(COPY_FIRST);
  });
});

// Bug: the reader of the Look up tab (#1437) offers Edit and Delete on the reader's own entry.
describe("ItemDocumentSection read only", () => {
  it("offers no way to change an entry, the reader's own included", () => {
    written.entries = [{ id: "e1", user_id: "u1", party_member_id: null, created_at: "2026-01-01T00:00:00Z", content: "{}" }];
    const props = { item: { id: VAULT_ITEM, content: null } as Item, campaignId: "11111111-1111-4111-8111-111111111111", canWriteEntries: false, authorPartyMemberId: null, canModerate: true };
    const labels = (readOnly: boolean) => mount(ItemDocumentSection, { props: { ...props, readOnly } }).findAll("button").map((b) => b.text());
    expect(labels(false)).toEqual(["Edit", "Delete"]);
    expect(labels(true)).toEqual([]);
    written.entries = [];
  });
});
