import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock("@/composables/notes/useNotes", () => ({
  useNotes: () => ({ data: ref([]) }),
  useCreateNote: () => ({ mutateAsync: mocks.create, isPending: ref(false) }),
  useUpdateNote: () => ({ mutateAsync: mocks.update, isPending: ref(false) }),
}));

import { useAppendSessionLine } from "@/composables/sessions/useAppendSessionLine";
import type { CampaignSession } from "@/types/session.types";

describe("useAppendSessionLine (#1292 PR 6c)", () => {
  beforeEach(() => {
    mocks.create.mockReset();
    mocks.update.mockReset();
  });

  // Bug caught: the first line of a session creating its note with no audience (or the dropped player_visible_to list),
  // so the insert failed or the note could read as shared before the DM chose.
  it("creates the session's note shown to nobody", async () => {
    const { append } = useAppendSessionLine();
    await append({ id: "s1", number: 1, played_on: null } as unknown as CampaignSession, "The party met a heron.");
    const row = mocks.create.mock.calls[0][0];
    expect(row).toMatchObject({ session_id: "s1", audience: "nobody", audience_members: [] });
    expect(row).not.toHaveProperty("player_visible_to");
  });
});
