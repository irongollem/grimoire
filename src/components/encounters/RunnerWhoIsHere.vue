<template>
  <!-- A test run, or no open session: no player can be in this fight, so there is nobody to list. -->
  <span v-if="summary.kind === 'alone'" class="text-caption text-muted-foreground whitespace-nowrap">{{ summary.label }}</span>
  <template v-else>
    <AppButton
      ref="button"
      variant="ghost"
      :size="compact ? 'md' : 'toolbar'"
      :icon="compact ? IconNavParty : undefined"
      :aria-label="`Who is here: ${summary.label}`"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    >
      <template v-if="compact">{{ summary.short }}</template>
      <span v-else class="flex items-center gap-2">
        <span v-if="rows.length" class="flex items-center gap-0.5" aria-hidden="true">
          <HeroFace
            v-for="row in rows"
            :key="row.partyMemberId"
            class="size-6"
            :name="row.name"
            :portrait-url="row.portraitUrl"
            :portrait-focal-point="row.portraitFocalPoint"
            :faded="row.faded"
            :unplayed="row.unplayed"
            :data-status="row.status"
          />
        </span>
        <span class="whitespace-nowrap">{{ summary.label }}</span>
      </span>
    </AppButton>
    <Teleport to="body">
      <div
        v-if="open"
        :ref="(el) => (floatingRef = el as HTMLElement | null)"
        data-slip
        role="dialog"
        aria-label="Who is here"
        class="z-300 flex max-h-[60dvh] w-72 flex-col gap-2 overflow-y-auto rounded-md border border-border bg-popover p-3 text-foreground shadow-lg"
        :style="floatingStyle"
      >
        <p class="text-label-lg">{{ summary.label }}</p>
        <WhoIsHereList :rows="rows" />
      </div>
    </Teleport>
  </template>
</template>

<script setup lang="ts">
import { ref, watch, watchEffect } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import HeroFace from "@/components/party/HeroFace.vue";
import WhoIsHereList from "@/components/party/WhoIsHereList.vue";
import { useWhoIsHereRows, type WhoIsHereHero } from "@/composables/party/useWhoIsHereRows";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { IconNavParty } from "@/lib/icons";

/**
 * Who is at the table, in the fight runner's header (#1437): the heroes' faces,
 * full when their player is connected and faded when not, and a list behind a
 * tap. Presence changes are not animated; they happen mid-turn.
 */
const { heroes, testRun, compact = false } = defineProps<{
  heroes: WhoIsHereHero[];
  testRun: boolean;
  /** The phone header: the count only, without faces. */
  compact?: boolean;
}>();

const { summary, rows } = useWhoIsHereRows(
  () => heroes,
  () => testRun,
);

const open = ref(false);
const button = ref<InstanceType<typeof AppButton> | null>(null);
const trigger = ref<Element | null>(null);
const { floatingRef, floatingStyle } = useAnchoredPopover(trigger, open, () => (open.value = false));
// AppButton is a component, so its root element is what the popover anchors to.
watchEffect(() => {
  const root: unknown = button.value?.$el;
  trigger.value = root instanceof Element ? root : null;
});
watch(
  () => summary.value.kind,
  (kind) => {
    if (kind === "alone") open.value = false;
  },
);
</script>
