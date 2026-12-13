<template>
  <div class="relative flex flex-col gap-6">
    <!-- Low art (#1179, frame 04): the picture column goes, what sat under it becomes a
         fact line, and the CR hangs from the sheet as it does from the card. -->
    <template v-if="lowArt">
      <BookmarkTab v-bind="crTabFor(monster.stat_block.challenge_rating)" />
      <SheetFactLine class="pr-10" :portrait="monster.image_url" :portrait-alt="monster.name">
        <TagChip v-for="tag in monster.tags" :key="tag">{{ tag }}</TagChip>
        <span v-if="monster.habitat" class="text-muted-foreground italic">Habitat: {{ monster.habitat }}</span>
        <span v-if="onTheRoad" class="text-muted-foreground italic" data-testid="monster-on-the-road">On the road: {{ onTheRoad }}</span>
        <RouterLink
          v-if="lairLocation"
          :to="placeRoute(lairLocation.id)"
          class="text-muted-foreground italic transition-colors hover:text-foreground hover:underline"
        >
          Lair: {{ lairLocation.name }}
        </RouterLink>
        <span v-if="sourceName" class="text-muted-foreground italic">Source: {{ sourceName }}</span>
      </SheetFactLine>
    </template>

    <!-- Top: portrait | stat block | lore (two tracks in low art) -->
    <div
      class="grid grid-cols-1 gap-6"
      :class="reader ? '' : lowArt ? 'lg:grid-cols-2' : 'lg:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)_minmax(0,1fr)]'"
    >
      <!-- Left: portrait, in its own 2:3 shape at every width (#1193).
           It used to be a 12.5rem column stretched to the stat block's height,
           which cut a 2:3 painting down to a strip: a laptop showed less of the
           monster than a phone did. Now the column is wider, the picture keeps
           the shape it was painted in, and the modal is `2xl` so the stat block
           and lore keep their measure beside it.
           `max-h-112` binds only below `lg`, where the portrait spans the full
           width of a modal and a full 2:3 would push the stat block off the
           bottom; it is a fixed cap rather than a `vh` for the same reason. -->
      <div v-if="!lowArt" class="flex flex-col gap-3 self-start">
        <!-- The width is the wrapper's: FocalImage is `w-full` itself. -->
        <div :class="reader ? 'w-32' : 'w-full'">
          <FocalImage
            :src="monster.image_url"
            :focal-point="monster.portrait_focal_point"
            format="portrait"
            :lightbox="true"
            :render-width="600"
            record
            :placeholder="placeholderUrl('monster')"
            class="rounded-lg overflow-hidden aspect-2/3"
              :class="reader ? '' : 'max-h-112 lg:max-h-none'"
            ai-badge="right"
          />
        </div>
        <TagChips :tags="monster.tags" />
        <p v-if="monster.habitat" class="text-caption text-muted-foreground italic">
          Habitat: {{ monster.habitat }}
        </p>
        <!-- What a mount or a draught animal is good for on the road (#1222): the bestiary's marking. -->
        <p v-if="onTheRoad" class="text-caption text-muted-foreground italic" data-testid="monster-on-the-road">
          On the road: {{ onTheRoad }}
        </p>
        <RouterLink
          v-if="lairLocation"
          :to="placeRoute(lairLocation.id)"
          class="text-caption text-muted-foreground italic hover:text-foreground hover:underline transition-colors"
        >
          Lair: {{ lairLocation.name }}
        </RouterLink>
        <p v-if="sourceName" class="text-caption text-muted-foreground italic">
          Source: {{ sourceName }}
        </p>
      </div>

      <!-- Stat block, and beside it what the creature is.
           No identity line here. Both hosts — the detail modal and the admin
           art preview — put it in their header, where it stays put instead of
           scrolling away from you halfway down a legendary action. `monsterIdentityLine`
           composes it so the two cannot word it differently. -->
      <StatBlockPanel :sb="monster.stat_block" :name="monster.name" class="self-start" />

      <!-- Lore sits beside the numbers, not under every action: it is the
           first thing a DM reads about a creature, and in a column it keeps a
           readable measure where full width would run past 100 characters.
           No "Description" label; prose beside a stat block needs none. -->
      <div class="flex flex-col gap-4 self-start">
        <RichTextViewer v-if="description" :content="description" class="lore" />
        <p v-if="!description" class="text-body italic text-muted-foreground">
          No lore recorded for this monster.
        </p>
        <!-- The DM's own note, filled by hosts that have one (the detail modal).
             The admin art preview shows a library row, which has none. -->
        <slot name="dm-note" />
      </div>
    </div>

    <!-- What it does, each kind of move in its own box. CSS columns pack the
         boxes so a vampire's six traits do not leave a hole beside two
         reactions; `break-inside-avoid` on each box keeps it whole, and the
         columns fill top to bottom, so reading order stays the book's. -->
    <div class="columns-1 gap-4 *:mb-4 -mb-4" :class="{ 'lg:columns-2': !reader }">
      <TraitList title="Special Abilities" :traits="monster.stat_block.special_abilities" />
      <SpellcastingList :spellcasting="(monster.stat_block as MonsterStatBlock).spellcasting" />
      <TraitList title="Actions" :traits="monster.stat_block.actions" />
      <TraitList
        title="Bonus Actions"
        :traits="(monster.stat_block as MonsterStatBlock).bonus_actions"
      />
      <TraitList
        title="Reactions"
        :traits="(monster.stat_block as MonsterStatBlock).reactions"
      />
      <TraitList title="Legendary Actions" :traits="monster.stat_block.legendary_actions" />
      <TraitList
        title="Lair Actions"
        :traits="(monster.stat_block as MonsterStatBlock).lair_actions"
      />
      <TraitList title="How it fights"><StatBlockTacticsSummary :sb="monster.stat_block" :creature-type="monster.monster_type" /></TraitList>
    </div>

    <!-- Featured in encounters -->
    <div v-if="!reader && featuredIn.length" class="flex flex-col gap-2">
      <h3 class="text-label-lg font-bold text-muted-foreground uppercase">
        Featured In
      </h3>
      <div class="flex flex-wrap gap-1.5">
        <TagChip
          v-for="enc in featuredIn"
          :key="enc.id"
          :to="`/encounters/${enc.id}`"
          :class="enc.is_finished ? 'opacity-50' : ''"
        >
          <IconEncounter class="h-2.5 w-2.5 shrink-0" />{{ enc.name }}
        </TagChip>
      </div>
    </div>

    <!-- Loot tables -->
    <div v-if="!reader && lootTables.length" class="flex flex-col gap-2">
      <h3 class="text-label-lg font-bold text-muted-foreground uppercase">
        Loot Tables
      </h3>
      <div class="flex flex-wrap gap-1.5">
        <TagChip
          v-for="lt in lootTables"
          :key="lt.id"
          :to="`/loot-tables/${lt.id}`"
        >
          <IconPackage class="h-2.5 w-2.5 shrink-0" />{{ lt.name }}
        </TagChip>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { creatureOnTheRoad } from "@/rules/travelSpeed";
import TagChip from "@/components/common/TagChip.vue";
import TagChips from "@/components/common/TagChips.vue";
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { IconEncounter, IconPackage } from '@/lib/icons';
import BookmarkTab from "@/components/common/entity/BookmarkTab.vue";
import SheetFactLine from "@/components/common/entity/SheetFactLine.vue";
import { useLowArt } from "@/composables/useLowArt";
import { crTabFor } from "@/lib/monsterDisplay";
import FocalImage from "@/components/common/media/FocalImage.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import StatBlockPanel from "@/components/common/statblock/StatBlockPanel.vue";
import StatBlockTacticsSummary from "@/components/common/statblock/StatBlockTacticsSummary.vue";
import TraitList from "@/components/common/statblock/TraitList.vue";
import SpellcastingList from "@/components/common/statblock/SpellcastingList.vue";
import { useEncountersByMonster } from "@/composables/encounters/useEncounters";
import { useMonsterDescription } from "@/composables/monsters/useMonsterDescription";
import { useMonsterLootTables } from "@/composables/dungeon-features/useLootTables";
import { useLocationTree } from "@/composables/locations/useLocations";
import { placeRoute } from "@/lib/locations/placeRoute";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import type { Monster, MonsterStatBlock } from "@/types/monster.types";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const props = defineProps<{
  monster: Monster;
  /** The one-column reading of a narrow panel (the Look up tab, #1437): no cross-references. */
  reader?: boolean;
}>();
/** The bestiary's word on a mount or a draught animal (#1222): "Can be ridden, pulls a load, at home on snow". */
const onTheRoad = computed(() => creatureOnTheRoad(props.monster));

const { lowArt } = useLowArt();
const { labelFor } = useSourceTitles();
const sourceName = computed(() => labelFor(props.monster.source, props.monster.source_title));

const description = useMonsterDescription(() => props.monster);

const featuredIn = useEncountersByMonster(computed(() => props.monster.id));
const lootTables = useMonsterLootTables(computed(() => props.monster.id));

// Lair link resolves against the active campaign's location tree; a lair set
// in another campaign simply doesn't render here.
const { locationOptions } = useLocationTree();
const lairLocation = computed(() =>
  props.monster.lair_location_id
    ? (locationOptions.value.find((l) => l.id === props.monster.lair_location_id) ?? null)
    : null,
);
</script>
