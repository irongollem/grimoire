<template>
  <!--
    The reveal control for a row that stores its audience as a value (`audience` + `audience_members`, #1292): NPCs,
    places, factions and their memberships, deities, pantheons, world links, notes, puzzles, recipes, handouts and NPC
    memories. `AudienceRevealControl` is the same control over a `player_visible_to[]` column, which the two canon
    tables keep until PR 6d.

    Whether a change persists is decided by the call site, as it is there:

      read surfaces  @change="(next) => update({ id, patch: next })"
      editors        @change="(next) => Object.assign(form, next)"
  -->
  <RevealControl :adapter="adapter" :entity-name="name" :form="form" :book-entry="bookEntry">
    <template v-if="$slots.identity" #identity>
      <slot name="identity" />
    </template>
    <template v-if="$slots.what" #what>
      <slot name="what" />
    </template>
  </RevealControl>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import RevealControl from "@/components/common/reveal/RevealControl.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import type { BookEntryRef } from "@/composables/openBook/useBookReveal";
import { audienceRevealAdapter } from "@/lib/reveal";
import type { RevealForm } from "@/lib/reveal";
import type { Audience, AudienceValue } from "@/types/audience.types";

const { audience, audienceMembers, form = "button", bookEntry } = defineProps<{
  audience: Audience;
  audienceMembers: string[];
  /** Names the entity in the control's title and the sheet's heading. */
  name?: string;
  form?: RevealForm;
  /** Pass for kinds that can go in the Open Book (NPCs, places, factions, deities, pantheons); see `RevealControl`. */
  bookEntry?: BookEntryRef;
}>();

const emit = defineEmits<{ change: [AudienceValue] }>();

const { data: partyData } = useActiveParty();

// Local optimistic state, so a toggle lands instantly rather than waiting for a refetch.
const draft = ref<AudienceValue>({ audience, audience_members: [...audienceMembers] });
watch(
  () => [audience, audienceMembers] as const,
  ([nextAudience, nextMembers]) => {
    draft.value = { audience: nextAudience, audience_members: [...nextMembers] };
  },
);

const adapter = audienceRevealAdapter(
  draft,
  () => (partyData.value ?? []).map((m) => m.id),
  (next) => emit("change", next),
);
</script>
