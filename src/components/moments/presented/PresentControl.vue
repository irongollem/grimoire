<template>
  <div class="flex flex-wrap items-center gap-2" data-present-control>
    <template v-if="presented">
      <AppButton as="span" variant="tinted" size="xs" tone="primary" label="On the players' screens" data-present-chip role="status" />
      <AppButton variant="outline" :size="size" label="Stop" :icon="IconCast" :disabled="stopping" data-present-stop @click="stop()" />
      <p class="basis-full text-caption text-muted-foreground" data-present-audience>{{ audienceLine }}</p>
      <AppButton
        v-for="member in lacking"
        :key="member.id"
        variant="ghost"
        size="sm"
        :label="`Reveal to ${member.name}`"
        :disabled="revealing"
        data-present-reveal
        @click="revealTo(member.id)"
      />
    </template>
    <AppButton
      v-else
      variant="primary"
      :size="size"
      :icon="IconCast"
      :label="startLabel"
      :disabled="hidden || starting"
      :tooltip="hidden ? HIDDEN_REASON : 'Puts it on the screen of every player who already has it.'"
      data-present-start
      @click="present({ kind, id })"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * "Present to the table" (#1299): the one action for showing a person, a place, a handout or a notice board to the
 * players who are looking at their phones. It sits beside the reveal control, because the two are different things:
 * revealing decides who has something, presenting puts it in front of them now, any number of times. A thing nobody
 * has yet cannot be presented, and one only some have says who is missing it, with the reveal to fix that.
 * Stopping leaves a card on a screen until its player closes it.
 */
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { usePresentable } from "@/composables/campaign/usePresentable";
import { useIsPresented, usePresent, useStopPresenting } from "@/composables/campaign/usePresentation";
import { useToast } from "@/composables/useToast";
import { IconCast } from "@/lib/icons";
import { presentedAudienceLine, type PresentedKind } from "@/lib/moments/presented";

const { kind, id, size = "md", startLabel = "Present to the table" } = defineProps<{
  kind: PresentedKind;
  id: string;
  size?: "sm" | "md";
  /** Shorter wording for a narrow card (the Atlas details card says "Present"). */
  startLabel?: string;
}>();

const HIDDEN_REASON = "Players only see what they already have. Reveal it to someone first.";

const presented = useIsPresented(kind, () => id);
const { present, isPending: starting } = usePresent();
const { stop, isPending: stopping } = useStopPresenting();
const { name, hidden, holders, lacking, revealTo: giveTo } = usePresentable(kind, () => id);

const toast = useToast();
const revealing = ref(false);
async function revealTo(memberId: string) {
  revealing.value = true;
  try {
    await giveTo(memberId);
  } catch (e) {
    toast.error(toast.fromError(e));
  } finally {
    revealing.value = false;
  }
}

const audienceLine = computed(() =>
  presentedAudienceLine(kind, name.value ?? "it", holders.value.map((m) => m.name), lacking.value.map((m) => m.name)),
);
</script>
