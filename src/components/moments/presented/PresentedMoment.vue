<template>
  <AppModal
    v-if="held"
    :open="shown"
    :size="wide ? 'full' : 'md'"
    :label="`${eyebrow}: ${title}`"
    panel-class="h-[92dvh]"
    @close="close"
  >
    <div class="flex items-start justify-between gap-3 px-4 pt-3" data-presented-header>
      <p class="pt-2 text-eyebrow text-primary" data-presented-eyebrow>{{ eyebrow }}</p>
      <AppButton variant="ghost" size="icon-sm" :icon="IconClose" aria-label="Close" data-presented-close @click="close" />
    </div>
    <div class="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-2">
      <template v-if="held.thing.kind === 'npc' || held.thing.kind === 'location'">
        <PresentedFace :face="held.thing.face" :kind="held.thing.kind" />
        <AppButton class="mt-3 w-full" variant="subtle" size="md" :label="readLabel" :to="held.thing.to" data-presented-read @click="close" />
      </template>
      <PresentedHandout v-else-if="held.thing.kind === 'handout'" :handout="held.thing.handout" class="min-h-0 flex-1" />
      <PlayerNoticeBoard v-else :board="held.thing.board" class="min-h-0 flex-1" @navigated="close" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
/**
 * What the DM presents to the table, on a player's phone (#1299; the Presented frames of the moments canvas). It reads
 * the campaign's one presentation through the player's own projections, so someone who does not have the thing sees
 * nothing. It stays until the player closes it, even after the DM stops ("Your DM has moved on"); closing is per
 * device. A handout reads in its own reader, a notice board is the player's board, which takes notices only while it
 * is presented. The board is not shown over its own page, which already holds it.
 *
 * Self-contained: the player layout mounts it and listens to `active` to know a moment is up.
 */
import { computed, defineAsyncComponent, watch } from "vue";
import { useRoute } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import PresentedFace from "@/components/moments/presented/PresentedFace.vue";
import PresentedHandout from "@/components/moments/presented/PresentedHandout.vue";
import { usePresentedMoment } from "@/components/moments/presented/usePresentedMoment";
import { IconClose } from "@/lib/icons";
import { linkLabel } from "@/lib/moments/arrivalCopy";
// #1138: only needed while a board is presented.
const PlayerNoticeBoard = defineAsyncComponent(() => import("@/components/player/noticeBoard/PlayerNoticeBoard.vue"));

const emit = defineEmits<{ active: [value: boolean] }>();

const route = useRoute();
const { held, open, close } = usePresentedMoment();

const covered = computed(
  () => held.value?.thing.kind === "noticeBoard" && route.name === "play-notice-board" && route.params.id === held.value.thing.id,
);
const shown = computed(() => open.value && !covered.value);
// "???" is how the portal shows a name the DM keeps back; nobody is read about by it.
const readLabel = computed(() => {
  const thing = held.value?.thing;
  if (!thing || (thing.kind !== "npc" && thing.kind !== "location")) return "";
  return linkLabel(thing.kind, thing.face.name === "???" ? null : thing.face.name);
});
const wide = computed(() => held.value?.thing.kind === "handout" || held.value?.thing.kind === "noticeBoard");
const eyebrow = computed(() => (held.value?.ended ? "Your DM has moved on" : "Your DM shows you"));
const title = computed(() => {
  const thing = held.value?.thing;
  if (!thing) return "";
  return thing.kind === "npc" || thing.kind === "location" ? thing.face.name : thing.name;
});

watch(shown, (value) => emit("active", value), { immediate: true });
</script>
