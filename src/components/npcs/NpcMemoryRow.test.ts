import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import NpcMemoryRow from "./NpcMemoryRow.vue";
import type { NpcMemory } from "@/types/npcMemory.types";

const updateAsync = vi.fn().mockResolvedValue(undefined);
vi.mock("@/composables/npcs/useNpcMemories", () => ({
  useUpdateNpcMemory: () => ({ mutateAsync: updateAsync, isPending: ref(false) }),
  useDeleteNpcMemory: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/npcs/useCampaignSecrets", () => ({
  useCampaignSecrets: () => ({ data: ref([]), isSuccess: ref(true) }),
}));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ useCampaignSessions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session: ref(null), isRunning: ref(false) }) }));

const memory = (over: Partial<NpcMemory>): NpcMemory =>
  ({
    id: "m1",
    npc_id: "n1",
    kind: "promise",
    body: "Swore to keep the ferry open.",
    session_id: null,
    party_member_ids: [],
    audience: "nobody",
    audience_members: [],
    ai_provenance: null,
    secret_entity_type: null,
    secret_entity_id: null,
    secret_id: null,
    keystone: false,
    created_at: "2026-12-01T10:00:00Z",
    ...over,
  }) as NpcMemory;

describe("NpcMemoryRow", () => {
  // Bug caught: a line shared with the whole party ('party' holds no member ids) shown as DM-only, because the
  // label still counted a list of ids.
  it.each([
    ["party", [], true],
    ["members", ["p1"], true],
    ["nobody", [], false],
  ] as const)("says players see a line shared as %s: %s", (audience, audience_members, seen) => {
    const w = mount(NpcMemoryRow, { props: { memory: memory({ audience, audience_members: [...audience_members] }), members: [] } });
    expect(w.text().includes("Players see this")).toBe(seen);
  });

  // Bug caught: the pin sending the line's current state back (a no-op), or touching more than the keystone.
  it("pins an unpinned line and unpins a pinned one, changing only the keystone", async () => {
    updateAsync.mockClear();
    const loose = mount(NpcMemoryRow, { props: { memory: memory({ keystone: false }), members: [] } });
    await loose.get('[data-testid="memory-pin"] button').trigger("click");
    await flushPromises();
    expect(updateAsync).toHaveBeenLastCalledWith({ id: "m1", patch: { keystone: true } });

    const pinned = mount(NpcMemoryRow, { props: { memory: memory({ keystone: true }), members: [] } });
    await pinned.get('[data-testid="memory-pin"] button').trigger("click");
    await flushPromises();
    expect(updateAsync).toHaveBeenLastCalledWith({ id: "m1", patch: { keystone: false } });
  });

  // Bug caught: a pinned line marked "In the summary" (it is always sent), or a folded loose line not saying why
  // pinning matters.
  it("says a line is in the summary only when it is folded in and not pinned", () => {
    const summary = { id: "s1", body: "Mara remembers.", covers_until: "2026-12-02T00:00:00Z" };
    const state = (m: Partial<NpcMemory>, sum: typeof summary | null) => {
      const note = mount(NpcMemoryRow, { props: { memory: memory(m), members: [], summary: sum } }).find('[data-testid="memory-pin-state"]');
      return note.exists() ? note.text() : "";
    };
    expect(state({ keystone: false }, summary)).toBe("In the summary");
    expect(state({ keystone: true }, summary)).toBe("Always remembered");
    expect(state({ keystone: false, created_at: "2026-12-03T00:00:00Z" }, summary)).toBe("");
    expect(state({ keystone: false }, null)).toBe("");
  });
});
