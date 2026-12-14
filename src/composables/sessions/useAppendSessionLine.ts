import { ref } from "vue";
import { useUpdateNote } from "@/composables/notes/useNotes";
import { useStartRecapNote } from "@/composables/sessions/useRecapNote";
import { fetchRecapNote } from "@/lib/sessions/recapNote";
import { appendParagraph } from "@/lib/sessions/sessionLog";
import type { CampaignSession } from "@/types/session.types";

/**
 * Add one line to a session's recap note, creating it on first use. Backs the dashboard widget's quick input: the DM
 * jots a line during play and finds it in the session note afterwards.
 *
 * Content that is not an editor document (a legacy HTML note) is never
 * overwritten: the append refuses and says why, so the DM opens the note instead.
 */
export function useAppendSessionLine() {
  const start = useStartRecapNote();
  const update = useUpdateNote();
  const busy = ref(false);

  async function write(session: CampaignSession, text: string): Promise<void> {
    const existing = await fetchRecapNote(session.id);
    if (existing) {
      const content = appendParagraph(existing.content, text);
      if (content === null) {
        throw new Error("This session's note is in an older format. Open it to add the line.");
      }
      await update.mutateAsync({ id: existing.id, update: { content } });
      return;
    }
    const content = appendParagraph(null, text);
    if (content === null) throw new Error("The line could not be added");
    await start(session, () => content);
  }

  async function append(session: CampaignSession, line: string): Promise<void> {
    const text = line.trim();
    if (text === "") return;
    busy.value = true;
    try {
      await write(session, text);
    } finally {
      busy.value = false;
    }
  }

  return { append, pending: () => busy.value };
}
