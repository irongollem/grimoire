/**
 * A page's side of "Advise on …" (#1449 round 5): registers the open form so an advisor card can fill it
 * (`useAskFormFill`, the id is the advisor's `fillerId`) and returns what the page's button calls. `open()` puts the card
 * in the Familiar with this form's token, so the card starts from the form's fields and its Apply writes them back.
 */
import type { AskRecordType } from "@edge-shared/agent/askContract";
import { useAskFormFill } from "@/ai/ask/useAskFormFill";
import { advisorMeta, type AdvisorId } from "@/lib/ask/askAdvisor";
import { useAskUiStore } from "@/stores/ui/ask";
import type { FormFiller } from "@/stores/ui/askFormFill";

export function useAdvisorOpen<R, C>(
  advisor: AdvisorId,
  /** `apply` is optional: a card with nothing to write into the page (Encounter difficulty) is read-only and draws no Apply. */
  filler: Omit<FormFiller<R, C>, "apply"> & { apply?: FormFiller<R, C>["apply"] },
  options: { type: AskRecordType; name: () => string; active?: () => boolean; record?: () => string | null },
): { open: () => void } {
  const ui = useAskUiStore();
  const { bind } = useAskFormFill<R, C>(advisorMeta(advisor).fillerId, { context: filler.context, apply: filler.apply ?? (() => {}) }, options.active, options.record);
  return { open: () => ui.openAdvisor(advisor, bind(options.type, options.name())?.id) };
}
