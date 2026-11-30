import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import NpcMemoryRow from "./NpcMemoryRow.vue";
import type { NpcMemory } from "@/types/npcMemory.types";

vi.mock("@/composables/npcs/useNpcMemories", () => ({
  useUpdateNpcMemory: () => ({ mutateAsync: vi.fn() }),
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
});
