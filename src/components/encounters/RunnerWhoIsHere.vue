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
          <span
            v-for="row in rows"
            :key="row.partyMemberId"
            class="hero-face size-6"
            :class="{ 'is-faded': row.faded, 'is-unplayed': row.unplayed }"
            :data-status="row.status"
          >
            <span>{{ row.name.charAt(0) }}</span>
            <FocalImage v-if="row.portraitUrl" class="absolute inset-0" record :src="row.portraitUrl" :focal-point="row.portraitFocalPoint" format="token" />
          </span>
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
        <ul class="flex flex-col gap-2">
          <li v-for="row in rows" :key="row.partyMemberId" class="flex items-center gap-2">
            <span class="hero-face size-8" :class="{ 'is-faded': row.faded, 'is-unplayed': row.unplayed }" aria-hidden="true">
              <span>{{ row.name.charAt(0) }}</span>
              <FocalImage v-if="row.portraitUrl" class="absolute inset-0" record :src="row.portraitUrl" :focal-point="row.portraitFocalPoint" format="token" />
            </span>
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-body">{{ row.name }}</span>
              <span v-if="row.playerName" class="truncate text-caption text-muted-foreground">{{ row.playerName }}</span>
            </span>
            <span class="shrink-0 text-caption" :class="row.status === 'here' ? 'text-ink-success' : 'text-muted-foreground'">{{ row.word }}</span>
          </li>
        </ul>
      </div>
    </Teleport>
  </template>
</template>

<script setup lang="ts">
import { computed, ref, watch, watchEffect } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useCampaignSession } from "@/composables/campaign/useCampaignSession";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useHeroPresence } from "@/composables/party/useHeroPresence";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import { whoIsHere, type HeroStatus } from "@/lib/encounters/whoIsHere";
import { IconNavParty } from "@/lib/icons";

/**
 * Who is at the table, in the fight runner's header (#1437): the heroes' faces,
 * full when their player is connected and faded when not, and a list behind a
 * tap. Presence changes are not animated; they happen mid-turn.
 */
const { heroes, testRun, compact = false } = defineProps<{
  heroes: {
    partyMemberId: string;
    name: string;
    portraitUrl: string | null;
    portraitFocalPoint: { x: number; y: number } | null;
  }[];
  testRun: boolean;
  /** The phone header: the count only, without faces. */
  compact?: boolean;
}>();

const WORDS: Record<HeroStatus, string> = {
  here: "Here",
  away: "Away",
  unknown: "Checking",
  no_player: "No player",
  stand_in: "AI stand-in",
};

const presence = useHeroPresence();
const { data: party } = useActiveParty();
const { isRunning, loaded } = useCampaignSession();

const seats = computed(() => {
  const presenceOf = presence.value;
  return presenceOf && heroes.map((hero) => ({ hero, ...presenceOf(hero.partyMemberId) }));
});
const summary = computed(() =>
  whoIsHere(seats.value?.map((seat) => seat.status), { testRun, sessionOpen: loaded.value ? isRunning.value : undefined }),
);
const rows = computed(() =>
  heroes.map((hero, index) => {
    const seat = seats.value?.[index];
    const status: HeroStatus = seat?.status ?? "unknown";
    const unplayed = status === "no_player" || status === "stand_in";
    return {
      ...hero,
      status,
      unplayed,
      word: WORDS[status],
      // With no player connected the whole row dims, the unplayed heroes with it.
      faded: status === "away" || summary.value.kind === "waiting",
      playerName:
        status === "no_player"
          ? null
          : // The name the Dungeon Master gave the player, as the runner's rows say it; the account's where there is none.
          (party.value?.find((member) => member.id === hero.partyMemberId)?.player_name || seat?.accountName || null),
    };
  }),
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

<style scoped>
@reference "@/assets/main.css";

.hero-face {
  @apply relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-caption-sm text-muted-foreground;
}
/* Nobody to be here or away: the AI plays the hero, or no one has claimed it. */
.hero-face.is-unplayed {
  @apply border-dashed border-muted-foreground;
}
.hero-face.is-faded {
  @apply opacity-35 grayscale;
}
</style>
