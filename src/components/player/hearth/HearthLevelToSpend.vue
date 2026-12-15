<template>
  <!-- A level held and not spent (#1299, frame Return): the same news the level moment gave, for someone who was away. -->
  <HearthSection v-if="owed.length" title="A level to spend">
    <ul class="flex flex-col gap-3">
      <li v-for="c in owed" :key="c.id" class="flex items-center gap-3" data-testid="hearth-level">
        <p class="text-display leading-none text-primary" aria-hidden="true">{{ c.level }}</p>
        <p class="min-w-0 flex-1 text-body font-semibold text-foreground">{{ c.name }}, level {{ c.level }}</p>
        <AppButton
          variant="primary"
          size="sm"
          class="pointer-coarse:min-h-11"
          :to="{ name: 'play-character-levelup', query: { memberId: c.id } }"
          label="Choose what it brings"
        />
      </li>
    </ul>
  </HearthSection>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import HearthSection from "@/components/player/hearth/HearthSection.vue";
import { usePlayableCharacters } from "@/composables/party/usePlayableCharacters";

/** The player's own characters that hold a level they have not spent; nothing at all when none does. */
const { characters } = usePlayableCharacters();
const owed = computed(() =>
  characters.value
    .filter((c) => c.kind === "own" && c.member.unspent_levels > 0)
    .map((c) => ({ id: c.member.id, name: c.member.name, level: c.member.level })),
);
</script>
