<template>
  <div class="rounded-lg border bg-card" :class="member.current_hp <= 0 ? 'border-destructive/50' : 'border-border'">
    <!-- Below lg (a phone, or a tablet beside the sidebar) it wraps to two lines: name, AC, PP, HP / controls,
         conditions. From lg it is one grid row. -->
    <div
      class="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-2 lg:grid lg:gap-x-3 lg:px-3 lg:grid-cols-[9rem_7rem_16rem_3rem_4rem_minmax(0,1fr)]"
    >
      <span class="order-1 flex min-w-0 flex-1 items-center gap-2 lg:order-0">
        <AppCheckbox
          v-if="selectable"
          :model-value="selected"
          :aria-label="`Select ${member.name}`"
          @update:model-value="emit('toggle-select')"
        />
        <RouterLink
          :to="`/party/${member.id}`"
          class="min-w-0 flex-1 truncate text-heading-sm font-bold text-foreground underline-offset-2 hover:text-primary hover:underline transition-colors"
        >
          {{ member.name }}
        </RouterLink>
      </span>
      <HeroHpReadout :member="member" density="compact" class="order-4 w-20 lg:order-0 lg:w-auto" />
      <HeroHpControls :member="member" density="compact" class="order-6 lg:order-0" />
      <span class="order-2 whitespace-nowrap text-label text-muted-foreground lg:order-0" :title="acTitle">
        AC <span data-ac class="text-sm font-bold text-foreground">{{ ac }}</span>
      </span>
      <span class="order-3 flex items-center gap-1 whitespace-nowrap text-label text-muted-foreground lg:order-0" title="Passive Perception">
        PP <span data-passive-perception class="text-sm font-bold text-foreground">{{ passivePerception }}</span>
        <AwarenessRollButton
          v-if="awarenessOn"
          :member="member"
          :jack="jack"
          :roll="awarenessRolls?.get(member.id)"
          :pending="spend.isPending.value"
          @use="spend.mutate([member.id])"
        />
      </span>
      <span class="order-5 basis-full lg:hidden" aria-hidden="true" />
      <div class="order-7 min-w-[5.25rem] flex-1 lg:order-0 lg:min-w-0">
        <PartyConditionsPanel :member="member" />
      </div>
    </div>

    <div v-if="member.current_hp <= 0" class="px-3 pb-2">
      <PartyDeathSaves :member="member" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { useAwarenessRolls, useUseAwarenessRolls } from "@/composables/party/useAwarenessRolls";
import { useHeroAc } from "@/composables/party/useHeroAc";
import { useCampaignJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { passiveScore } from "@/rules/skillCheck";
import type { PartyMember } from "@/types/party.types";
import AwarenessRollButton from "./AwarenessRollButton.vue";
import HeroHpControls from "./HeroHpControls.vue";
import HeroHpReadout from "./HeroHpReadout.vue";
import PartyConditionsPanel from "./PartyConditionsPanel.vue";
import PartyDeathSaves from "./PartyDeathSaves.vue";

const { member, selectable = false, selected = false } = defineProps<{
  member: PartyMember;
  /** The list is picking heroes for a group action: show this one's box. */
  selectable?: boolean;
  selected?: boolean;
}>();
const emit = defineEmits<{ "toggle-select": [] }>();

// One row per member: conditions and anything else below resolve per character.
provideCharacterRuleset(() => member);

const { ac, acTitle } = useHeroAc(() => member);
const { jackFor } = useCampaignJackOfAllTrades();
const jack = computed(() => jackFor(member));
// The scores in effect (gear and features over the stored ones): a passive score reads these.
const { scoresOf } = useMemberScores();
const passivePerception = computed(() => passiveScore(member, "perception", jack.value, scoresOf(member)));

const { enabled: awarenessOn, rolls: awarenessRolls } = useAwarenessRolls();
const spend = useUseAwarenessRolls();
</script>
