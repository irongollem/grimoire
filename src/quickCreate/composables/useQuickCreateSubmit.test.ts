import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ count: vi.fn(), insert: vi.fn(), canCreate: true, mutation: () => ({ mutateAsync: (...a: unknown[]) => h.insert(...a) }) }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count: h.count }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), fromError: String }) }));
vi.mock("@/composables/billing/useQuota", async () => ({ useQuota: () => ({ canCreate: { get value() { return h.canCreate; } } }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useCreateEncounter: h.mutation }));
vi.mock("@/composables/locations/useLocations", () => ({ useCreateLocation: h.mutation }));
vi.mock("@/composables/notes/useNotes", () => ({ useCreateNote: h.mutation }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useCreateNpc: h.mutation }));
vi.mock("@/composables/quests/useQuests", () => ({ useCreateQuest: h.mutation }));

import { useQuickCreateSubmit } from "./useQuickCreateSubmit";

const draft = { type: "npc", name: "Orla", line: "", placeId: "" } as const;

beforeEach(() => {
  h.count.mockReset();
  h.insert.mockReset().mockResolvedValue({ id: "n1" });
  h.canCreate = true;
});

describe("useQuickCreateSubmit usage count", () => {
  // Bug caught: the count dropped, so the audit sees no quick creates.
  it("counts quick_create once the record is filed", async () => {
    expect(await useQuickCreateSubmit().submit(draft)).toBe("n1");
    expect(h.count).toHaveBeenCalledExactlyOnceWith("action", "quick_create");
  });

  // Bug caught: the count moved before the insert, so a refused insert reads as a created record.
  it("counts nothing when the insert fails", async () => {
    h.insert.mockRejectedValue(new Error("refused"));
    expect(await useQuickCreateSubmit().submit(draft)).toBeNull();
    expect(h.count).not.toHaveBeenCalled();
  });

  // Bug caught: the count moved before the guards, so an empty name or a full plan reads as a created record.
  it.each([["an empty name", { ...draft, name: "  " }, true], ["a full plan", draft, false]] as const)("counts nothing for %s", async (_n, d, room) => {
    h.canCreate = room;
    expect(await useQuickCreateSubmit().submit(d)).toBeNull();
    expect(h.count).not.toHaveBeenCalled();
  });
});
