import type { DmNoteEntityType } from "@/lib/dmNotes/registry";
import type { Tables } from "./database.generated.ts";

/** The entity a DM note is about, as the scratchpad and the inline boxes pass it around. */
export type DmNoteSubject = { type: DmNoteEntityType; id: string; label: string };

/** One entity the DM wrote a note on, kept so "what did I touch this session" is a read. `name` is the entity's own, as it is now. */
export type DmNoteTouch = Omit<Tables<"dm_note_touches">, "entity_type"> & { entity_type: DmNoteEntityType; name: string };
