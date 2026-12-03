import { describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import NpcMemoryTab from "./NpcMemoryTab.vue";
import type { NpcListRow } from "@/types/npc.types";

const mutateAsync = vi.fn().mockResolvedValue({});
const updateAsync = vi.fn().mockResolvedValue(undefined);
const summary = ref<{ id: string; body: string; covers_until: string | null } | null>(null);
vi.mock("@/composables/npcs/useNpcMemories", () => ({
  useNpcMemories: () => ({ data: ref([]), isPending: ref(false), error: ref(null) }),
  useNpcMemorySummary: () => ({ data: summary }),
  useCreateNpcMemory: () => ({ mutateAsync }),
  useUpdateNpcMemory: () => ({ mutateAsync: updateAsync, isPending: ref(false) }),
  useDeleteNpcMemory: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/npcs/useCampaignSecrets", () => ({
  useCampaignSecrets: () => ({ data: ref([]), isSuccess: ref(true) }),
}));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ useCampaignSessions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: ref(null), isRunning: ref(false) }) }));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref([{ id: "p1", name: "Wren" }, { id: "p2", name: "Tomas" }]) }),
}));

const npc = { id: "n1", name: "Mara", disguise_name: null, disguise_portrait_url: null, is_revealed: true } as unknown as NpcListRow;

describe("NpcMemoryTab", () => {
  // Bug caught: a "no summary" card with an editor over a row that does not exist (the DM never creates one).
  it("explains there is no summary yet instead of offering to write one", () => {
    summary.value = null;
    const w = mount(NpcMemoryTab, { props: { npc } });
    expect(w.find('[data-testid="memory-summary-empty"]').exists()).toBe(true);
    expect(w.find('[data-testid="memory-summary-body"]').exists()).toBe(false);
  });

  // Bug caught: the summary edit sending `covers_until` (the fold's mark) or writing a different row than the summary.
  it("saves an edited summary as its words only", async () => {
    vi.useFakeTimers();
    try {
      summary.value = { id: "s1", body: "Mara trusts the party.", covers_until: "2026-12-01T00:00:00Z" };
      updateAsync.mockClear();
      const w = mount(NpcMemoryTab, { props: { npc } });
      await w.get('[data-testid="memory-summary-body"]').setValue("Mara trusts the party, but not Tomas.");
      await vi.advanceTimersByTimeAsync(1500);
      expect(updateAsync).toHaveBeenCalledTimes(1);
      expect(updateAsync).toHaveBeenCalledWith({ id: "s1", patch: { body: "Mara trusts the party, but not Tomas." } });
    } finally {
      vi.useRealTimers();
      summary.value = null;
    }
  });

  it("adds a line shared with the whole party and clears only the body", async () => {
    const w = mount(NpcMemoryTab, { props: { npc } });
    expect(w.text()).toContain("Nothing remembered yet");
    const input = w.get('[data-testid="npc-memory-body"]');
    await input.setValue("Admitted the key is hers");
    await w.get('input[type="checkbox"]').setValue(true);
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(mutateAsync).toHaveBeenCalledWith({
      memory: {
        npc_id: "n1",
        kind: "revealed",
        body: "Admitted the key is hers",
        session_id: null,
        party_member_ids: [],
        audience: "party",
        audience_members: [],
        keystone: true,
        secret_entity_type: null,
        secret_entity_id: null,
        secret_id: null,
      },
    });
    expect((input.element as HTMLInputElement).value).toBe("");
  });
  it("keeps what was typed when the line could not be saved", async () => {
    mutateAsync.mockRejectedValueOnce(new Error("offline"));
    const w = mount(NpcMemoryTab, { props: { npc } });
    const input = w.get('[data-testid="npc-memory-body"]');
    await input.setValue("Promised to return at dawn");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect((input.element as HTMLInputElement).value).toBe("Promised to return at dawn");
  });
});
