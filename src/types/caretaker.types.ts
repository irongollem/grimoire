import type { Tables, TablesInsert } from "./database.generated.ts";

/**
 * A character handed to another member for a session (#1059,
 * `public.character_caretakers`). The caretaker's seat points at the character
 * while they play it; the owner's seat never moves. Active while not revoked
 * and its session, if it has one yet, has not ended: see `lib/player/caretaking`.
 *
 * `granted_by` is the owner or a DM of the table, null once that account is gone; `session_id` is the session it
 * is for, null until the next session starts; `return_member_id` is the caretaker's own character, where their
 * seat goes back to.
 */
export type CharacterCaretaker = Tables<"character_caretakers">;

/** What a client sends: who, for whom, at which table. The server fills the rest. */
export type CharacterCaretakerInsert = Pick<
  TablesInsert<"character_caretakers">,
  "campaign_id" | "party_member_id" | "caretaker_user_id"
>;
