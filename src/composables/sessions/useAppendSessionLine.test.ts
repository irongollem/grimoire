import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake, other } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  /** `namesFirst`: another device names this note as the recap just before the claim here. */
  return { fake: createSupabaseFake(), other: { namesFirst: "" } };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ CAMPAIGN_SESSIONS_KEY: "campaign-sessions" }));
vi.mock("@/composables/notes/useNotes", () => ({
  useCreateNote: () => ({
    mutateAsync: async (note: Record<string, unknown>) => {
      const { data } = await fake.client.from("notes").insert({ ...note, id: "mine" }).select().single();
      if (other.namesFirst) await fake.client.from("campaign_sessions").update({ recap_note_id: other.namesFirst }).eq("id", "s1");
      return data;
    },
  }),
  useUpdateNote: () => ({
    mutateAsync: async ({ id, update }: { id: string; update: Record<string, unknown> }) => fake.client.from("notes").update(update).eq("id", id),
  }),
  useDeleteNote: () => ({ mutateAsync: async (id: string) => fake.client.from("notes").delete().eq("id", id) }),
}));

import { useAppendSessionLine } from "@/composables/sessions/useAppendSessionLine";
import type { CampaignSession } from "@/types/session.types";

const session = { id: "s1", number: 1, played_on: null } as unknown as CampaignSession;
const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const contentOf = (id: string) => fake.rows("notes").find((n) => n.id === id)?.content as string;
const pointer = () => fake.rows("campaign_sessions")[0]!.recap_note_id;

beforeEach(() => {
  fake.reset();
  other.namesFirst = "";
});

describe("useAppendSessionLine", () => {
  // Bug caught (#1292 PR 6c): the first line creating its note with no audience, so it could read as shared before the
  // DM chose. And (#1437) the new note never named as the recap, so the next line made a second note.
  it("creates the session's recap, shown to nobody", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: null }]);
    await useAppendSessionLine().append(session, "The party met a heron.");
    expect(fake.rows("notes")[0]).toMatchObject({ session_id: "s1", audience: "nobody", audience_members: [] });
    expect(pointer()).toBe("mine");
  });

  // Bug caught: the line added to whichever note of the session came first, not to its recap.
  it("adds to the recap, not to another note written that evening", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: "recap" }]);
    fake.seed("notes", [
      { id: "other", session_id: "s1", content: doc("a shop list") },
      { id: "recap", session_id: "s1", content: doc("the story") },
    ]);
    await useAppendSessionLine().append(session, "heron");
    expect(contentOf("recap")).toContain("heron");
    expect(contentOf("other")).toBe(doc("a shop list"));
    expect(fake.rows("notes")).toHaveLength(2);
  });

  // Bug caught: losing the claim to another device left the line in a second, unread note.
  it("moves the line to the note that was named first", async () => {
    fake.seed("campaign_sessions", [{ id: "s1", recap_note_id: null }]);
    fake.seed("notes", [{ id: "theirs", session_id: "s1", content: doc("theirs") }]);
    other.namesFirst = "theirs";
    await useAppendSessionLine().append(session, "heron");
    expect(contentOf("theirs")).toContain("heron");
    expect(fake.rows("notes").map((n) => n.id)).toEqual(["theirs"]);
  });
});
