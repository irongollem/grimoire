<template>
  <div class="rounded-lg border border-border bg-card overflow-hidden">
    <div v-if="moving" class="px-4 py-3 space-y-2">
      <p class="text-caption text-muted-foreground">Move {{ whenLabel }} to:</p>
      <VueDatePicker v-model="newDatetime" :teleport="true" :min-date="minDate" placeholder="Pick a date & time…" class="grimoire-datepicker" />
      <div class="flex justify-end gap-2">
        <AppButton variant="subtle" size="sm" label="Cancel" @click="moving = false" />
        <AppButton variant="primary" size="sm" label="Move evening" :disabled="!newDatetime || busy" @click="submitMove" />
      </div>
    </div>
    <form v-else-if="renaming" class="px-4 py-3 space-y-2" @submit.prevent="submitRename">
      <p class="text-caption text-muted-foreground">Name {{ whenLabel }}:</p>
      <AppInput v-model="newTitle" :placeholder="rhythmTitle" aria-label="Evening title" autofocus />
      <p class="text-caption text-muted-foreground">Leave it empty to use the rhythm's title, "{{ rhythmTitle }}".</p>
      <div class="flex justify-end gap-2">
        <AppButton variant="subtle" size="sm" label="Cancel" @click="renaming = false" />
        <AppButton type="submit" variant="primary" size="sm" label="Save name" :disabled="busy" />
      </div>
    </form>
    <div v-else class="flex items-center gap-3 px-4 py-3 flex-wrap">
      <IconRepeat class="h-4 w-4 text-muted-foreground shrink-0" />
      <div class="flex-1 min-w-0">
        <p class="text-heading-sm font-semibold text-foreground">
          {{ evening.title ?? rhythmTitle }}
          <AppButton as="span" variant="chip" size="xs" label="Regular" class="ml-1 align-middle" />
        </p>
        <p class="text-caption text-muted-foreground">{{ whenLabel }}</p>
        <p v-if="absentNames.length > 0" class="text-caption text-muted-foreground">
          {{ absentNames.map((n) => `${n} can't make it`).join(", ") }}
        </p>
      </div>
      <AppButton
        v-if="playerCount > 0"
        as="span"
        size="xs"
        :variant="absentNames.length > 0 ? 'tinted' : 'chip'"
        tone="success"
        :label="`${playerCount - absentNames.length}/${playerCount} available`"
      />
      <div class="flex items-center gap-1 shrink-0">
        <AppButton v-if="canStart" variant="live" size="xs" label="Start" :disabled="busy" @click="emit('start')" />
        <AppButton variant="ghost" size="icon-xs" :icon="IconEdit" tooltip="Rename this evening" :disabled="busy" @click="startRename" />
        <AppButton variant="subtle" size="xs" :icon="IconCalendar" label="Move" :disabled="busy" @click="startMove" />
        <AppButton variant="ghost" size="xs" class="hover:text-destructive" :icon="IconRemoveEvent" label="Cancel evening" :disabled="busy" @click="emit('cancel')" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * One regular evening of the campaign's cadence (#1213), computed rather than
 * stored. Moving it asks for a new date here; the parent turns that into a
 * planned session that replaces this evening, and cancelling it (a skipped
 * date on the rhythm) is the parent's too. Renaming names this one evening;
 * the rest of the rhythm keeps its title.
 */
import { computed, ref } from "vue";
import { VueDatePicker } from "@vuepic/vue-datepicker";
import "@/assets/vendor/datepicker.css";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { IconCalendar, IconEdit, IconRemoveEvent, IconRepeat } from "@/lib/icons";
import type { ScheduledEvening } from "@/lib/sessions/sessionSchedule";

const { evening, rhythmTitle, whenLabel, absentNames, playerCount, busy = false, canStart = false } = defineProps<{
  evening: ScheduledEvening;
  /** The rhythm's own title, which every evening carries until it is renamed. */
  rhythmTitle: string;
  whenLabel: string;
  /** Display names of the players who said they cannot make it. */
  absentNames: readonly string[];
  playerCount: number;
  busy?: boolean;
  /** This evening is the one Start would begin: the row offers it. */
  canStart?: boolean;
}>();

const emit = defineEmits<{
  (e: "move", to: Date): void;
  (e: "cancel"): void;
  (e: "rename", title: string): void;
  (e: "start"): void;
}>();

const moving = ref(false);
const newDatetime = ref<Date | null>(null);

// Date-only minimum, (see the note on `minDate` in SessionScheduleDialog).
const minDate = computed(() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
});

function startMove() {
  newDatetime.value = new Date(`${evening.date}T${evening.time ?? "19:00"}`);
  moving.value = true;
}

const renaming = ref(false);
const newTitle = ref("");

function startRename() {
  newTitle.value = evening.session ? (evening.title ?? "") : "";
  renaming.value = true;
}

function submitRename() {
  emit("rename", newTitle.value);
  renaming.value = false;
}

function submitMove() {
  if (!newDatetime.value) return;
  emit("move", newDatetime.value);
  moving.value = false;
  newDatetime.value = null;
}
</script>
