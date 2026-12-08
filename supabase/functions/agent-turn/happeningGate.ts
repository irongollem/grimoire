// The happening check for one turn (`_shared/agent/happeningCheck.ts`), as the speech tools call it.
//
// It fails open like the narration check: no judge, a judge that throws, secrets that cannot be read or an answer
// slower than the limit all hand the character the narrator's text whole. A character that cannot answer is worse
// than one told a little too much; the prompt's rule still stands behind the check.

import { happeningKept, teachKept } from "../_shared/agent/happeningCheck.ts";
import type { NarrationJudge } from "./narration.ts";

/**
 * How long a character's turn waits on the check. Shorter than the narration check's 1.5 s, because it is paid on
 * every speak call, before the character's own model call starts: measured on 3 Dec 2026 from a laptop, twelve
 * judgments of one to three sentences took 141 to 387 ms (median about 165), overlapping the speaker's record read.
 */
export const HAPPENING_JUDGE_LIMIT_MS = 800;

export function happeningCheckFor(input: {
  judge: NarrationJudge | null;
  /** The campaign's secrets as statements; read once a turn by the caller. */
  secrets: () => Promise<readonly string[]>;
}): ((happening: string) => Promise<string>) | undefined {
  const { judge } = input;
  if (judge === null) return undefined;
  return async (happening) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(happening), HAPPENING_JUDGE_LIMIT_MS);
    });
    const judged = (async () => {
      const secrets = await input.secrets();
      return happeningKept({
        happening,
        secrets,
        judge,
        // Counts only: what the narrator wrote, and what a secret says, never go into a log.
        onDropped: ({ inner, secret }) => console.warn(`agent-turn: the happening check left out ${inner} sentence(s) of inner life and ${secret} that stated a secret.`),
      });
    })().catch((error) => {
      console.error("agent-turn: the happening check failed; the character is told the text whole.", error);
      return happening;
    });
    try {
      return await Promise.race([judged, slow]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * The same bounds for `teach` (`teachKept`): what the speaker is handed, minus anything that states a campaign secret,
 * or null when nothing is left. Fails open like the happening check, to the text whole. Absent with no judge.
 */
export function teachCheckFor(input: {
  judge: NarrationJudge | null;
  secrets: () => Promise<readonly string[]>;
}): ((teach: string) => Promise<string | null>) | undefined {
  const { judge } = input;
  if (judge === null) return undefined;
  return async (teach) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<string | null>((resolve) => {
      timer = setTimeout(() => resolve(teach), HAPPENING_JUDGE_LIMIT_MS);
    });
    const judged = (async () => {
      const secrets = await input.secrets();
      return teachKept({
        teach,
        secrets,
        judge,
        onDropped: (count) => console.warn(`agent-turn: the teach check left out ${count} sentence(s) that stated a secret.`),
      });
    })().catch((error) => {
      console.error("agent-turn: the teach check failed; the character is taught the text whole.", error);
      return teach;
    });
    try {
      return await Promise.race([judged, slow]);
    } finally {
      clearTimeout(timer);
    }
  };
}
