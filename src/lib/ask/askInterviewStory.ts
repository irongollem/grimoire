/**
 * What the DM told the Familiar in an interview (#1282, story 8b). The Familiar writes it up as the concept of its
 * `import_story` proposal, and that story is what the document import reads: handing it over is `offerToldStory` in
 * `composables/ask/useAskInterview.ts` (a store write, which `lib/` may not make).
 */
import type { AskItem } from "@/composables/ask/askItems";

/** The screen the told story is offered to, and where it lives. */
export const IMPORT_SCREEN_ID = "document_import";
export const IMPORT_PATH = "/canon/import";
export const TOLD_STORY_NAME = "Told to the Familiar";

/** Whether the DM has written at least one message in the interview that began at item `from`. */
export function hasTold(items: readonly AskItem[], from: number): boolean {
  return items.some((i) => i.kind === "user" && i.id >= from);
}
