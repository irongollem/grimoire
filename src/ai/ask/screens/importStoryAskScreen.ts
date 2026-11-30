/**
 * Ask Grimoire (#1282): "Turn this into my canon", the model's offer at the end of an interview. A `screen` generator
 * has no quote and no run: the story waits for the document import's paste step, where the DM ticks the rights box and
 * presses Start, and sees the price as always.
 *
 * The text is the proposal's concept: the story as the Familiar wrote it up from what the DM told. Not the transcript
 * (the maintainer, 30 Nov 2026): the DM drops details in shorthand and wants a story worth reading back.
 */
import type { AskProposal } from "@edge-shared/agent/askContract";
import type { AskScreenAdapter } from "@/lib/ask/askAdapter";
import { offerToldStory } from "@/composables/ask/useAskInterview";

export function useImportStoryAskScreen(): AskScreenAdapter {
  return {
    id: "import_story",
    route: (proposal: AskProposal): string => offerToldStory(proposal.concept.trim()),
  };
}

export default useImportStoryAskScreen;
