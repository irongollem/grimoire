import { useAiAcknowledgements } from "@/composables/ai/useAiAcknowledgements";
import { createAckGate } from "@/composables/ai/ackGate";
import { AI_LIKENESS_NOTICE_VERSION } from "@/lib/legal";

/** One question for the whole app, answered by `LikenessNoticeGate`, mounted in both shells. */
const gate = createAckGate();

export function useLikenessGate() {
  const { hasAcknowledged, loaded } = useAiAcknowledgements();

  /**
   * Client pre-flight for the EU AI Act likeness gate (context/compliance/
   * provenance-architecture.md §3) — call before any portrait-bearing
   * generation (Simulacrum stylize/sculpt, chronicle scene references, group
   * portrait, NPC disguise). Resolves `true` at once if the account already
   * acknowledged the current version (once the acknowledgements have loaded:
   * still loading is not "never acknowledged"). Otherwise opens the dialog
   * mounted by `LikenessNoticeGate` and resolves once the user confirms (the
   * dialog itself records the acknowledgement) or cancels. Callers must abort
   * silently on `false` — the user declined, no error toast. This is a UX
   * nicety only; `forge-mini` and `generate-chronicle-image` enforce the same
   * rule server-side regardless, which is why a failed read still asks.
   */
  async function ensureLikenessAck(): Promise<boolean> {
    if ((await loaded()) && hasAcknowledged("likeness", AI_LIKENESS_NOTICE_VERSION)) return true;
    return gate.ask();
  }

  return { open: gate.open, ensureLikenessAck, confirm: gate.confirm, cancel: gate.cancel };
}
