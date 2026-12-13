<template>
  <div class="space-y-2 rounded-md border border-border bg-card p-3" data-test="child-batch">
    <p class="text-caption text-muted-foreground">Each name, and what it does here:</p>
    <ul class="space-y-1.5">
      <li v-for="plan in plans" :key="plan.name" class="flex items-center gap-2">
        <span class="text-caption font-semibold text-foreground truncate flex-1 min-w-0">{{ plan.name }}</span>
        <span v-if="plan.here" class="text-caption text-muted-foreground shrink-0">Already here</span>
        <AppSelect
          v-else
          :model-value="choiceOf(plan)"
          :aria-label="`What to do with ${plan.name}`"
          @update:model-value="choose(plan, $event)"
        >
          <option v-for="match in plan.matches" :key="match.id" :value="`move:${match.id}`">
            Move it here{{ plan.matches.length > 1 ? ` (from ${parentName(match)})` : "" }}
          </option>
          <option value="new">New place</option>
          <option value="skip">Leave out</option>
        </AppSelect>
      </li>
    </ul>
    <div class="flex flex-wrap items-center gap-2 pt-1">
      <label v-if="batch.create.length" class="flex items-center gap-1.5 text-caption text-muted-foreground">
        New ones are
        <AppSelect v-model="locationType" aria-label="Kind of the new places">
          <option v-for="(label, type) in LOCATION_TYPE_LABELS" :key="type" :value="type">{{ label }}</option>
        </AppSelect>
      </label>
      <AppButton
        variant="primary"
        size="sm"
        class="ml-auto"
        :label="confirmLabel"
        :loading="isPending"
        :disabled="total === 0 || overQuota"
        @click="add"
      />
    </div>
    <p v-if="overQuota" class="text-caption text-destructive">
      Your plan has room for {{ remaining }} more {{ remaining === 1 ? "place" : "places" }}; leave some out or make
      them later.
    </p>
    <p v-if="failure" class="text-caption text-destructive">{{ failure }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * The review for several names typed into a place's "Add child…" box (`lib/locations/childBatch.ts`): every name with
 * what it will do, the existing places of that name offered as a move first, one kind for the new ones, and one
 * button. Nothing is made until the DM presses it, and the plan's room is checked before, so a batch never half lands.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { useAddChildLocations } from "@/composables/locations/useLocations";
import { useQuota } from "@/composables/billing/useQuota";
import { isQuotaExceeded } from "@/lib/quotaError";
import { batchFrom, defaultChoice, type ChildChoice, type ChildPlan } from "@/lib/locations/childBatch";
import { LOCATION_TYPE_LABELS, type LocationSummary, type LocationType } from "@/types/location.types";

const { placeId, plans, allLocations } = defineProps<{
  placeId: string;
  plans: ChildPlan[];
  allLocations: LocationSummary[];
}>();
const emit = defineEmits<{ added: [] }>();

const choices = ref(new Map<string, ChildChoice>());
const locationType = ref<LocationType>("building");
const failure = ref<string | null>(null);

const choiceOf = (plan: ChildPlan): ChildChoice => choices.value.get(plan.name) ?? defaultChoice(plan);
function choose(plan: ChildPlan, choice: string) {
  choices.value = new Map(choices.value).set(plan.name, choice as ChildChoice);
}

const parentName = (place: Pick<LocationSummary, "parent_id">) =>
  allLocations.find((l) => l.id === place.parent_id)?.name ?? "the top level";

const batch = computed(() => batchFrom(plans, choices.value));
const total = computed(() => batch.value.create.length + batch.value.move.length);

const { remaining } = useQuota("locations");
// Only new places count against the plan; a move makes nothing.
const overQuota = computed(() => remaining.value !== null && batch.value.create.length > remaining.value);

const confirmLabel = computed(() => {
  const { create, move } = batch.value;
  if (create.length && move.length) return `Make ${create.length}, move ${move.length}`;
  if (create.length) return `Make ${create.length} ${create.length === 1 ? "place" : "places"}`;
  if (move.length) return `Move ${move.length} here`;
  return "Nothing to add";
});

const { mutateAsync, isPending } = useAddChildLocations();
async function add() {
  failure.value = null;
  try {
    await mutateAsync({ parentId: placeId, ...batch.value, locationType: locationType.value });
    choices.value = new Map();
    emit("added");
  } catch (e) {
    failure.value = isQuotaExceeded(e)
      ? "Your plan has no room for that many places, so none were made."
      : "Not every place could be added. The list above shows what made it; try the rest again.";
  }
}
</script>
