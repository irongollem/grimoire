<template>
  <!-- One card for one arrival, one for several (frames Main and Several). Not a dialog: it takes no focus and blocks
       nothing; touching it anywhere but its link closes it, and what it announced stays unread. -->
  <Transition :css="false" @enter="onEnter" @leave="onLeave">
    <section
      v-if="items.length === 1 && single"
      :key="single.key"
      data-slip
      data-testid="arrival-card"
      class="pointer-events-auto relative cursor-pointer overflow-hidden rounded-lg border border-border bg-card shadow-xl"
      :aria-label="`${single.eyebrow} ${single.name}`"
      @click="dismissAll"
    >
      <div class="flex gap-3 p-3 pr-10">
        <div v-if="showPicture && single.imageUrl" class="h-16 w-16 shrink-0 overflow-hidden rounded-md border border-border">
          <FocalImage :src="single.imageUrl" :alt="single.name" format="square" :focal-point="single.focalPoint" record />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-eyebrow text-muted-foreground">{{ single.eyebrow }}</p>
          <h2 class="text-heading-sm font-bold text-foreground">{{ single.name }}</h2>
          <p v-if="single.line" class="text-caption text-muted-foreground">{{ single.line }}</p>
          <AppButton
            variant="link"
            size="inline"
            class="mt-1.5"
            :to="single.to"
            :label="single.linkLabel"
            data-testid="arrival-link"
            @click.stop="open(single)"
          />
        </div>
      </div>
      <AppButton
        variant="ghost"
        size="icon-xs"
        :icon="IconClose"
        class="absolute right-1.5 top-1.5"
        aria-label="Close"
        data-testid="arrival-close"
        @click.stop="dismissAll"
      />
    </section>

    <section
      v-else-if="items.length > 1"
      key="several"
      data-slip
      data-testid="arrival-several"
      class="pointer-events-auto relative cursor-pointer overflow-hidden rounded-lg border border-border bg-card shadow-xl"
      aria-label="New to you"
      @click="dismissAll"
    >
      <header class="p-3 pr-10">
        <p class="text-eyebrow text-muted-foreground">New to you</p>
        <h2 class="text-heading-sm font-bold text-foreground">{{ arrivalSummary(items.map((i) => i.kind)) }}</h2>
      </header>
      <ul class="max-h-[40dvh] divide-y divide-border/60 overflow-y-auto border-t border-border/60">
        <li v-for="item in items" :key="item.key">
          <RouterLink
            :to="item.to"
            class="flex min-h-11 items-center gap-3 px-3 py-2 hover:bg-accent/40"
            data-testid="arrival-row"
            @click.stop="open(item)"
          >
            <span v-if="showPicture && item.imageUrl" class="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-border">
              <FocalImage :src="item.imageUrl" :alt="item.name" format="square" :focal-point="item.focalPoint" record />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-body font-semibold text-foreground">{{ item.name }}</span>
              <span class="block text-caption capitalize text-muted-foreground">{{ ARRIVAL_NOUN[item.kind].one }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
      <AppButton
        variant="ghost"
        size="icon-xs"
        :icon="IconClose"
        class="absolute right-1.5 top-1.5"
        aria-label="Close"
        data-testid="arrival-close"
        @click.stop="dismissAll"
      />
    </section>
  </Transition>
</template>

<script setup lang="ts">
/**
 * The quiet cards (#1299, frames Main, Several, Desktop). Positioning belongs to the host; this is the paper.
 * `record` on the pictures puts them under the viewer's low-art switch with every other record picture.
 */
import { computed } from "vue";
import { RouterLink } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import type { ArrivalCardItem } from "@/composables/player/useArrivalCards";
import { ARRIVAL_NOUN, arrivalSummary } from "@/lib/moments/arrivalCopy";
import { IconClose } from "@/lib/icons";
import { canAnimate, REST_TRANSFORM, whenSettled } from "@/lib/motion";

const { items } = defineProps<{ items: readonly ArrivalCardItem[] }>();
const emit = defineEmits<{
  /** The player touched it: close the whole card. */
  dismiss: [];
  /** The player went to read one of them: mark that one read (the card closes with it). */
  open: [item: ArrivalCardItem];
}>();

const { lowArt } = useLowArt();
const showPicture = computed(() => !lowArt.value);
const single = computed(() => (items.length === 1 ? (items[0] ?? null) : null));

function open(item: ArrivalCardItem) {
  emit("open", item);
  emit("dismiss");
}
function dismissAll() {
  emit("dismiss");
}

const HIDDEN = { opacity: 0, transform: "translateY(0.75rem)" };
const SHOWN = { opacity: 1, transform: REST_TRANSFORM };
// A rise and a fade; with reduced motion the card is simply there (canAnimate says so).
function onEnter(el: Element, done: () => void) {
  if (!canAnimate(el)) return done();
  whenSettled(el.animate([HIDDEN, SHOWN], { duration: 260, easing: "ease-out" }), done);
}
function onLeave(el: Element, done: () => void) {
  if (!canAnimate(el)) return done();
  whenSettled(el.animate([SHOWN, HIDDEN], { duration: 180, easing: "ease-in" }), done);
}
</script>
