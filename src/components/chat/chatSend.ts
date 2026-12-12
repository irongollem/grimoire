/** What posting a chat line needs from its surroundings, passed in so the order can be tested without the panel. */
export interface ChatSendSteps {
  /** Whether a played character might answer this line (`mightBeAnswered`). */
  mightBeAnswered: boolean;
  /** The AI-use notice (`useAiUseGate().ensureAiNotice`); false when the DM chooses Not now. */
  ensureAiNotice: () => Promise<boolean>;
  /** Posts the line; the new message's id, or null. Throws when the line was not posted. */
  post: () => Promise<string | null | undefined>;
  /** Asks the server for a played character's answer to the line. */
  askCharacterReply: (messageId: string) => void;
}

/**
 * Posts a chat line, and asks for a played character's answer when one might come. That answer is
 * generated text, so the AI-use notice is asked on the Send click, before anything is posted
 * (#1437 l5): Not now leaves the line in the composer, unsent, as the Familiar does. A line no
 * character could answer asks nothing. Resolves false when nothing was posted; a failed post throws.
 */
export async function sendChatLine(steps: ChatSendSteps): Promise<boolean> {
  if (steps.mightBeAnswered && !(await steps.ensureAiNotice())) return false;
  const id = await steps.post();
  if (id && steps.mightBeAnswered) steps.askCharacterReply(id);
  return true;
}
