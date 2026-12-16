/**
 * An advisor card's side of "a form open on the page" (#1449 round 5): the page registered a filler under the advisor's
 * `fillerId` (`useAdvisorOpen`) and the card carries its token. `start()` reads the form's fields when the card opens,
 * `apply` writes the answer into that open form and nothing else (nothing is saved, nothing navigates). A card the shelf
 * opened has no token, so it is not `bound` and draws no Apply.
 */
import { computed } from "vue";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";

export function useAdvisorTarget<R, C>(fillerId: string, target: () => string | null) {
  const store = useAskFormFillStore();
  const filler = computed(() => store.fillerFor<R, C>(fillerId, target()));
  return {
    /** The page's form is still open, so Apply has somewhere to go. */
    bound: computed(() => filler.value !== null),
    /** What the form says now (the starting fields), or undefined when no form is bound. */
    start: (): C | undefined => filler.value?.context(),
    apply: (result: R): void => filler.value?.apply(result),
  };
}
