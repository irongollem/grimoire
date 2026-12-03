import { computed } from "vue";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { swapCandidates } from "@/rules/features/levelUpChoices";
import type { ClassFeature } from "@/types/feature.types";

/** The alternative class features this table may offer, read by level-up and by the sheet (#1286, #1296). */
export function useSwapCandidates() {
  const { data: features } = useAllFeatures();
  const { slugs } = useLibrarySourceSlugs();
  return computed<ClassFeature[]>(() => (features.value === undefined || slugs.value === null ? [] : swapCandidates(features.value, slugs.value)));
}
