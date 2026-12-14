<template>
  <!-- At the table, in the order of a turn (#1437 y2): DOM order is the
       phone's. With room `.hearth-turn` places the four wrappers in three
       columns: [waiting / right now, note] [vitals] [what I can do]; in
       two, what I can do comes first and the rest beside it. -->
  <div class="hearth-board hearth-stack hearth-live">
    <HearthLiveBanner :started-at="startedAt" :member-id="member.id" :number="sessionNumber" :title="sessionTitle" />
    <!-- A character handed over (#1059): what the sheet says, with its button. -->
    <CharacterCaretakingNotice :member="member" class="hearth-wide torn hearth-paper" />
    <HearthTableQuestions :member="member" class="hearth-wide" />
    <HearthLevelToSpend class="hearth-wide" />
    <div class="hearth-turn">
      <div class="hearth-col hearth-turn-waiting">
        <!-- t7's claim cards join the rest card in this slot (#1437). -->
        <HearthWaiting :started-at="startedAt">
          <template #cards>
            <HearthRestCard v-if="restMounted" :member="member" />
          </template>
        </HearthWaiting>
      </div>
      <div class="hearth-col hearth-turn-self">
        <HearthWhileAway :member="member" active-only />
        <HearthVitals :member="member" :rolls="turn.rolls" @roll="onChildRoll" />
      </div>
      <div class="hearth-col hearth-turn-do">
        <HearthAttacks :member="member" :sheet="turn" :features="features" />
        <!-- A beast form uses none of the character's own features, as on the Combat tab. -->
        <HearthFeatures
          v-if="!turn.beastMonster.value"
          :member="member"
          :rolls="turn.rolls"
          :features="features"
          @roll="onChildRoll"
        />
        <HearthSpellcasting :member="member" />
        <HearthChecks :member="member" :sheet="turn" />
      </div>
      <div class="hearth-col hearth-turn-now">
        <HearthRightNow />
        <HearthQuickNote :started-at="startedAt" />
      </div>
    </div>
    <!-- One toast for the turn's rolls: attacks, features, checks and conditions. -->
    <RollToast :result="lastRoll" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import RollToast from "@/components/common/feedback/RollToast.vue";
import CharacterCaretakingNotice from "@/components/player/caretaking/CharacterCaretakingNotice.vue";
import HearthAttacks from "@/components/player/hearth/HearthAttacks.vue";
import HearthChecks from "@/components/player/hearth/HearthChecks.vue";
import HearthFeatures from "@/components/player/hearth/HearthFeatures.vue";
import HearthLevelToSpend from "@/components/player/hearth/HearthLevelToSpend.vue";
import HearthLiveBanner from "@/components/player/hearth/HearthLiveBanner.vue";
import HearthQuickNote from "@/components/player/hearth/HearthQuickNote.vue";
import HearthRightNow from "@/components/player/hearth/HearthRightNow.vue";
import HearthSpellcasting from "@/components/player/hearth/HearthSpellcasting.vue";
import HearthTableQuestions from "@/components/player/hearth/HearthTableQuestions.vue";
import HearthVitals from "@/components/player/hearth/HearthVitals.vue";
import HearthWaiting from "@/components/player/hearth/HearthWaiting.vue";
import HearthWhileAway from "@/components/player/hearth/HearthWhileAway.vue";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import { usePlayerItemProjection } from "@/composables/items/useItems";
import { useCharacterRolls } from "@/composables/party/useCharacterRolls";
import { useLazyMount } from "@/composables/useLazyMount";
import type { PartyMember } from "@/types/party.types";
import "./hearth-layout.css";

/**
 * The Hearth while a session runs (#1437 y2), loaded on demand by `PlayerHearthView`.
 *
 * Phones read one column in DOM order, the order of a turn, which puts "Right now" and the note last. With room the
 * sections are placed by grid (hearth-layout.css), while the tablet frame shows those two under "Waiting for you" in the
 * first column, so there the keyboard visits them after the other columns.
 */
const { member, startedAt, sessionNumber, sessionTitle } = defineProps<{
  member: PartyMember;
  startedAt: string | null;
  sessionNumber: number | null;
  sessionTitle: string | null;
}>();

// The rest card brings the whole rest dialog with it, so it loads with the first call and no sooner.
const HearthRestCard = defineAsyncComponent(() => import("@/components/player/hearth/HearthRestCard.vue"));
// Latched: the call clears as the rest is taken, and the saves and recharged items that follow are the card's to show.
const restMounted = useLazyMount(computed(() => !!member.rest_called));

// One set of d20 answers and one feature graph for the whole turn.
const turn = useCharacterRolls(computed(() => member));
const { lastRoll, onChildRoll } = turn;
const features = useCharacterFeatures(computed(() => member));
// The attack rows resolve their items here; a DM playing a character has not read it yet.
usePlayerItemProjection(() => ({ enabled: true }));
</script>
