<template>
  <HearthSection title="New for you">
    <template v-if="items.length" #end>
      <span class="inline-flex items-center gap-1.5 text-caption font-semibold text-foreground">
        <EntityNewDot :is-new="true" size="sm" />{{ items.length }}
      </span>
    </template>

    <ul v-if="shown.length" class="-mx-3 divide-y divide-border/60">
      <li v-for="item in shown" :key="`${item.kind}-${item.id}`">
        <RouterLink :to="item.to" class="flex min-h-11 items-center gap-3 px-3 py-2.5 hover:bg-accent/40">
          <span v-if="thumbOf(item) && !lowArt" class="h-9 w-9 shrink-0 overflow-hidden rounded-md border border-border">
            <FocalImage :src="thumbOf(item)?.src" :alt="titleOf(item)" format="square" :focal-point="thumbOf(item)?.focal" record />
          </span>
          <component :is="KIND[item.kind].icon" v-else class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-body font-semibold">{{ titleOf(item) }}</span>
            <span class="block text-caption text-muted-foreground">
              {{ KIND[item.kind].label }}, {{ revealedWhen(item.updatedAt, now) }}
            </span>
          </span>
          <EntityNewDot :is-new="true" />
        </RouterLink>
      </li>
    </ul>
    <p v-else class="text-body italic text-muted-foreground">
      Nothing new since you last looked.
    </p>
  </HearthSection>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import EntityNewDot from "@/components/common/entity/EntityNewDot.vue";
import HearthSection from "@/components/player/hearth/HearthSection.vue";
import { usePlayerUnread, type UnreadItem } from "@/composables/player/usePlayerUnread";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useSharedLocations } from "@/composables/locations/useLocations";
import { IconBookUser, IconCalendarDays, IconLibrary, IconCompassRose, IconNote, IconPuzzle, IconQuest, IconScrollText, IconUser } from "@/lib/icons";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import { getNpcDisplayFocalPoint, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import { revealedWhen } from "@/lib/moments/arrivalCopy";

/**
 * What the Journal's nav dot is pointing at, spelled out. It reads
 * `usePlayerUnread().items`, the same list that decides the dot, so the two can
 * never disagree. Five rows at most; the count in the heading is the whole. Each row reads "Person, Thursday" (frame
 * Return, #1299): its kind and the day it was revealed, with a thumbnail where the person or place has a picture.
 */
const MAX_ROWS = 5;
const KIND = {
  quest: { label: "Quest", icon: IconQuest },
  puzzle: { label: "Puzzle", icon: IconPuzzle },
  handout: { label: "Handout", icon: IconScrollText },
  note: { label: "From your DM", icon: IconNote },
  lore: { label: "Lore", icon: IconLibrary },
  truth: { label: "The World", icon: IconLibrary },
  chronicle: { label: "Chronicle", icon: IconCalendarDays },
  story: { label: "Your story", icon: IconBookUser },
  npc: { label: "Person", icon: IconUser },
  location: { label: "Place", icon: IconCompassRose },
} satisfies Record<UnreadItem["kind"], { label: string; icon: unknown }>;

const { items } = usePlayerUnread();
const shown = computed(() => items.value.slice(0, MAX_ROWS));

// A new person or place is named from the lists the player may read (a disguised NPC under their cover name),
// and those lists are read only while such a row is on show, so a Hearth with nothing new costs no request.
const { data: npcs } = useSharedNpcs(() => shown.value.some((i) => i.kind === "npc"));
const { data: places } = useSharedLocations(() => shown.value.some((i) => i.kind === "location"));
const { lowArt } = useLowArt();
const now = new Date();
/** A picture for a person or place whose list has loaded; every other row keeps its kind's icon. */
function thumbOf(item: UnreadItem): { src: string; focal: { x: number; y: number } | null } | null {
  if (item.kind === "npc") {
    const npc = npcs.value?.find((n) => n.id === item.id);
    const src = npc?.player_visible_fields.includes("portrait") ? getNpcDisplayPortrait(npc) : null;
    return npc && src ? { src, focal: getNpcDisplayFocalPoint(npc) ?? null } : null;
  }
  if (item.kind === "location") {
    const src = places.value?.find((l) => l.id === item.id)?.image_url;
    return src ? { src, focal: null } : null;
  }
  return null;
}
function titleOf(item: UnreadItem): string {
  const name =
    item.kind === "npc"
      ? npcs.value?.find((n) => n.id === item.id)?.name
      : item.kind === "location"
        ? places.value?.find((l) => l.id === item.id)?.name
        : undefined;
  return name || item.title;
}
</script>
