import { computed } from "vue";
import { useUpdateCanonEntry } from "@/composables/canon/useCanonEntries";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useParty } from "@/composables/party/useParty";
import { audienceFromMembers, audienceWidened, wholePartyAudience } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";

/**
 * The id of the session that is running, or null when none runs: what every "revealed" or "told" stamp records as
 * `revealed_session_id`. Shared by revealing a secret and telling a truth so the rule is written once.
 */
export function useOpenSessionId() {
  const { session } = useCampaignSession();
  return () => session.value?.id ?? null;
}

/**
 * The one way a canon secret is revealed (#1255 item 21): stamp `revealed_at` and the session that is running
 * (`revealed_session_id`, null when none runs, as a Found clue does; #1258 item 23), and share it through
 * `audience`: the party itself, or the members chosen (all of them is the party, so a character who joins later reads it). The secret's own page and a quest beat tied to
 * it both come here, so the rule is written once. The caller asks first (a confirm, or the beat's own prompt, or the
 * picker's Tell); this only writes. Widening a reveal that is already out is `widenReveal`.
 */
export function useRevealSecret() {
  const { mutate } = useUpdateCanonEntry();
  const { data: party } = useParty();
  const openSessionId = useOpenSessionId();
  /** False until the party has loaded: choosing members against a party that has not loaded cannot tell "everyone" from "some". */
  const ready = computed(() => party.value !== undefined);

  /** Reveals the secret to the party, or only to `memberIds`; returns false (and writes nothing) while the party has not loaded or none is chosen. */
  function revealSecret(secretId: string, memberIds?: readonly string[]): boolean {
    const members = party.value;
    if (!members) return false;
    if (memberIds !== undefined && memberIds.length === 0) return false;
    const audience = memberIds === undefined ? wholePartyAudience() : audienceFromMembers(memberIds, members.map((m) => m.id));
    mutate({
      id: secretId,
      patch: { revealed_at: new Date().toISOString(), revealed_session_id: openSessionId(), ...audience },
    });
    return true;
  }

  /**
   * "Reveal to more…": adds `added` to those who already read the secret (`current`). Only the audience is written, so
   * `revealed_at` and `revealed_session_id` stay as the first reveal stamped them, and nobody is ever taken off by it. Returns
   * false, writing nothing, when no one new is named.
   */
  function widenReveal(secretId: string, current: AudienceValue, added: readonly string[]): boolean {
    const next = audienceWidened(current, added, (party.value ?? []).map((m) => m.id));
    if (next === null) return false;
    mutate({ id: secretId, patch: next });
    return true;
  }

  return { ready, revealSecret, widenReveal };
}
