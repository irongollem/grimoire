<template>
  <div
    class="rounded-lg border bg-card transition-colors"
    :class="member.current_hp <= 0 ? 'border-destructive/50' : 'border-border'"
  >
    <div class="flex flex-col md:flex-row">
      <!-- Left: identity -->
      <div class="flex flex-col md:w-44 md:border-r md:border-border shrink-0 overflow-hidden">
        <!-- The portrait opens the character, like the name beside it: the
             biggest thing in the row is what a DM reaches for, and the eye
             button's player preview was the only obvious target left. -->
        <RouterLink
          v-if="!lowArt"
          :to="`/party/${member.id}`"
          :aria-label="`Open ${member.name}`"
          class="card-plate card-plate-edge block h-31.25 bg-muted overflow-hidden"
        >
          <FocalImage
            :src="portrait.src"
            :alt="portrait.alt"
            format="landscape"
            :focal-point="portrait.focalPoint"
            :placeholder="placeholderUrl(portrait.shaped ? 'monster' : 'character')"
            ai-badge="right"
            record
          />
        </RouterLink>

        <div class="flex flex-col gap-0.5 px-3 py-2.5">
          <div class="flex items-center gap-1">
            <AppCheckbox
              v-if="selectable"
              :model-value="selected"
              :aria-label="`Select ${member.name}`"
              @update:model-value="emit('toggle-select')"
            />
            <RouterLink
              :to="`/party/${member.id}`"
              class="text-heading-sm font-bold text-foreground leading-tight underline-offset-2 hover:text-primary hover:underline transition-colors flex-1"
            >
              {{ member.name }}
            </RouterLink>
            <AppButton
              v-if="dmSharedJournal.length"
              variant="ghost"
              tone="caution"
              size="inline-xs"
              tooltip="View player journal entries shared with DM"
              :class="['relative shrink-0', unreadJournalCount > 0 ? 'text-tone-caution' : 'text-muted-foreground/50']"
              @click="showJournalModal = true"
            >
              <template #icon>
                <IconScrollText class="h-3.5 w-3.5" />
                <span
                  v-if="unreadJournalCount > 0"
                  class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-destructive text-2xs font-bold text-white flex items-center justify-center leading-none"
                />
              </template>
            </AppButton>
          </div>
          <p class="text-caption text-muted-foreground italic">
            {{
              [speciesName, classLabel, levelDisplay ? `Lv${levelDisplay}` : ""]
                .filter(Boolean)
                .join(" · ")
            }}
          </p>
          <DollAskNotice v-if="auth.isDM && member.doll_requested_at" :member="member" />
          <span
            v-if="isInDisguise(member)"
            class="inline-flex items-center gap-1 text-label text-ink-caution/80"
            title="Currently in disguise"
          >◈ disguised</span>
          <p v-if="member.player_name" class="text-caption text-muted-foreground">
            {{ member.player_name }}
          </p>
          <div v-if="caretakerName">
            <AppButton
              as="span"
              variant="tinted"
              size="xs"
              tone="info"
              :label="`with ${caretakerName}`"
            />
          </div>
          <AppButton
            v-if="effectiveLocationId"
            :variant="hasLocationOverride ? 'tinted' : 'ghost'"
            :tone="hasLocationOverride ? 'caution' : 'primary'"
            size="inline-xs"
            :to="placeRoute(effectiveLocationId)"
            :icon="IconLocation"
            :label="locationLabel"
          />
          <span
            v-else
            class="inline-flex items-center gap-0.5 text-caption-sm text-muted-foreground/40 italic"
          >
            <IconLocation class="h-2.5 w-2.5 shrink-0" />
            Location unknown
          </span>
        </div>
      </div>

      <!-- Middle: HP + stats -->
      <div class="flex-1 p-4 flex flex-col gap-3">
        <!-- HP section -->
        <div class="flex flex-col gap-2">
          <HeroHpReadout :member="member">
            <template #end>
              <AppButton
                :variant="member.inspiration ? 'tinted' : 'ghost'"
                tone="caution"
                size="icon-xs"
                shape="pill"
                :icon="IconGenerate"
                tooltip="Toggle inspiration"
                aria-label="Toggle inspiration"
                :aria-pressed="member.inspiration"
                @click="toggleInspiration"
              />
            </template>
          </HeroHpReadout>
          <HeroHpControls :member="member" />
        </div>

        <!-- Key stats grid -->
        <KeyStatGrid>
          <KeyStat label="AC" :value="ac" :title="acTitle" />
          <KeyStat label="Speed" :value="displaySpeed.text" :title="displaySpeed.tip" />
          <KeyStat label="Perception" :value="passivePerception">
            <AwarenessRollButton
              v-if="awarenessOn"
              :member="member"
              :jack="jack"
              :roll="awarenessRolls?.get(member.id)"
              :pending="spend.isPending.value"
              @use="spend.mutate([member.id])"
            />
          </KeyStat>
          <KeyStat label="Insight" :value="passiveInsight" />
          <KeyStat label="Investigation" :value="passiveInvestigation" />
          <KeyStat label="Arcana" :value="passiveArcana" />
          <KeyStat label="History" :value="passiveHistory" />
          <KeyStat label="Nature" :value="passiveNature" />
          <KeyStat label="Religion" :value="passiveReligion" />
        </KeyStatGrid>

        <!-- Saving throw proficiencies -->
        <div v-if="member.saving_throw_proficiencies.length" class="flex flex-wrap gap-1">
          <span class="text-label text-muted-foreground mr-1 self-center">SAVES:</span>
          <span
            v-for="save in member.saving_throw_proficiencies"
            :key="save"
            class="px-1.5 py-0.5 rounded bg-muted text-eyebrow text-foreground font-semibold"
          >{{ save }}</span>
        </div>

        <PartyConditionsPanel :member="member" />

        <PartyDeathSaves v-if="member.current_hp <= 0" :member="member" />
      </div>
    </div>

    <!-- Companions for this member -->
    <div v-if="companions.length" class="border-t border-border bg-muted/10 px-4 py-3 flex flex-col gap-2">
      <div class="flex items-center justify-between">
        <span class="text-eyebrow font-semibold text-muted-foreground">Companions</span>
        <AppButton
          variant="link"
          size="inline-xs"
          label="+ Add"
          @click="emit('open-companion-form', null, member.id)"
        />
      </div>
      <CompanionCard
        v-for="comp in companions"
        :key="comp.id"
        :companion="comp"
        :source-name="companionSourceName(comp)"
        :source-link="companionSourceLink(comp)"
        @edit="emit('open-companion-form', $event)"
        @delete="emit('delete-companion', $event)"
      />
    </div>
    <div v-else class="border-t border-border bg-muted/10 px-4 py-2 flex items-center justify-between">
      <span class="text-caption text-muted-foreground italic">No companions</span>
      <AppButton
        variant="ghost"
        tone="primary"
        size="inline-xs"
        label="+ Add Companion"
        @click="emit('open-companion-form', null, member.id)"
      />
    </div>
  </div>

  <PlayerJournalDmModal
    v-if="showJournalModal"
    :player-name="dmPlayerName || member.player_name || member.name"
    :entries="dmSharedJournal"
    @close="showJournalModal = false"
  />
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconGenerate, IconLocation, IconScrollText } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { provideCharacterRuleset, useTableRuleset } from "@/composables/rules/useRuleset";
import { useHeroAc } from "@/composables/party/useHeroAc";
import HeroHpControls from "./HeroHpControls.vue";
import HeroHpReadout from "./HeroHpReadout.vue";
import { useReadItems } from "@/composables/player/useReadItems";
import AwarenessRollButton from "./AwarenessRollButton.vue";
import { useAwarenessRolls, useUseAwarenessRolls } from "@/composables/party/useAwarenessRolls";
import PlayerJournalDmModal from "./PlayerJournalDmModal.vue";
import type { PlayerJournalEntry } from "@/composables/notes/usePlayerJournal";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { isInDisguise } from "@/lib/partyMemberDisplay";
import { effectiveLocationId as deriveEffectiveLocationId } from "@/lib/partyPosition";
import { placeRoute } from "@/lib/locations/placeRoute";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useLowArt } from "@/composables/useLowArt";
import { formPortrait } from "@/lib/wildshapePortrait";
import { characterSpeeds, speedLine } from "@/rules/fight/creatureSpeed";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";
import DollAskNotice from "./DollAskNotice.vue";
import CompanionCard from "./CompanionCard.vue";
import KeyStat from "./KeyStat.vue";
import KeyStatGrid from "./KeyStatGrid.vue";
import PartyConditionsPanel from "./PartyConditionsPanel.vue";
import PartyDeathSaves from "./PartyDeathSaves.vue";
import type { PartyMember } from "@/types/party.types";
import { passiveScore } from "@/rules/skillCheck";
import { useMemberScores } from "@/composables/party/useMemberScores";
import { useCampaignJackOfAllTrades } from "@/composables/party/useJackOfAllTrades";
import type { Companion } from "@/types/companion.types";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";

const {
  member,
  speciesName,
  locationNameMap,
  classLabel,
  levelDisplay,
  companions,
  dmSharedJournal = [],
  dmPlayerName = "",
  selectable = false,
  selected = false,
} = defineProps<{
  member: PartyMember;
  speciesName: string | null;
  locationNameMap: Map<string, string>;
  classLabel: string;
  levelDisplay: number;
  companions: Companion[];
  dmSharedJournal?: PlayerJournalEntry[];
  dmPlayerName?: string;
  /** Who is playing this character for its owner right now (#1059). */
  caretakerName?: string | null;
  /** The list is picking heroes for a group action: show this one's box. */
  selectable?: boolean;
  selected?: boolean;
}>();

// One row per member: conditions and anything else below resolve per character.
provideCharacterRuleset(() => member);

const emit = defineEmits<{
  'open-companion-form': [companion: Companion | null, ownerId?: string];
  'delete-companion': [companion: Companion];
  'toggle-select': [];
}>();

const { lowArt } = useLowArt();
const campaign = useCampaignStore();
const auth = useAuthStore();
const { mutateAsync: updateMember } = useUpdatePartyMember();

// #786: current_location_id on a member is an override — null means "with
// the party". The effective position is derived here rather than read off
// the raw column, so a follower shows the party's location instead of
// "Location unknown".
const hasLocationOverride = computed(() => member.current_location_id !== null);
const effectiveLocationId = computed(() =>
  deriveEffectiveLocationId(member, campaign.activeCampaign?.current_location_id ?? null),
);
const locationLabel = computed(() => {
  const id = effectiveLocationId.value;
  if (!id) return "…";
  const name = locationNameMap.get(id) ?? "…";
  return hasLocationOverride.value ? `${name} (away)` : name;
});

const showJournalModal = ref(false);
const { isNew: isJournalNew } = useReadItems("player_journal");
const unreadJournalCount = computed(() =>
  dmSharedJournal.filter((e) => isJournalNew(e.id)).length,
);
// Resolves a companion's stored source_monster_id (same reason as PartyTracker)
// and the wild shape beast, both stored ids, by id and unscoped.
// With the art tables merged, so the beast's face below is the picture the
// bestiary shows, not the bare library row's (often empty) `image_url`.
const { data: storedMonsters } = useMonstersByIds(
  () => [member.wildshape_state?.monster_id, ...companions.map((c) => c.source_monster_id)],
  { withArt: true },
);
const { data: allNpcs } = useNpcs();

// A wild-shaped character shows the beast's face.
const portrait = computed(() => {
  const form = member.wildshape_state;
  return formPortrait(member, form, form ? storedMonsters.value.get(form.monster_id)?.image_url : null);
});
// How fast the member is: the rules' answer, with features, worn gear and conditions in it; a wild-shaped member moves at the beast's
// speeds, with its gear left out, as the sheet does.
const speedGrants = useCampaignGrants();
const speedGear = useWornGear();
const { burdenOfGranted } = useCarryBurden();
const { ruleset: speedRuleset } = useTableRuleset();
const displaySpeed = computed(() => {
  const form = member.wildshape_state;
  const block = form ? storedMonsters.value.get(form.monster_id)?.stat_block : undefined;
  const extras = speedGrants.ready.value
    ? memberD20Extras(member, speedGrants.grantedFor(member), block ?? null, { worn: speedGear.wornGearFor(member.id), ready: speedGear.isReady.value, burden: burdenOfGranted(member, speedGrants.grantedFor(member)) })
    : {};
  return speedLine(
    characterSpeeds({
      member,
      form: form ? { speed: block?.speed } : null,
      creature: { conditions: member.conditions, ...extras },
      ruleset: speedRuleset.value,
    }),
  );
});
async function toggleInspiration() {
  await updateMember({ id: member.id, update: { inspiration: !member.inspiration } });
}

const { ac, acTitle } = useHeroAc(() => member);

const { enabled: awarenessOn, rolls: awarenessRolls } = useAwarenessRolls();
const spend = useUseAwarenessRolls();
const { jackFor } = useCampaignJackOfAllTrades();
const jack = computed(() => jackFor(member));
// The scores in effect (gear and features over the stored ones): a passive score reads these.
const { scoresOf } = useMemberScores();
const scores = computed(() => scoresOf(member));
const passivePerception = computed(() => passiveScore(member, "perception", jack.value, scores.value));
const passiveInsight = computed(() => passiveScore(member, "insight", jack.value, scores.value));
const passiveInvestigation = computed(() => passiveScore(member, "investigation", jack.value, scores.value));
const passiveArcana = computed(() => passiveScore(member, "arcana", jack.value, scores.value));
const passiveHistory = computed(() => passiveScore(member, "history", jack.value, scores.value));
const passiveNature = computed(() => passiveScore(member, "nature", jack.value, scores.value));
const passiveReligion = computed(() => passiveScore(member, "religion", jack.value, scores.value));

function companionSourceName(c: Companion): string {
  if (c.source_type === "monster" && c.source_monster_id) {
    return storedMonsters.value.get(c.source_monster_id)?.name ?? "";
  }
  if (c.source_type === "npc" && c.source_npc_id) {
    return (allNpcs.value ?? []).find((n) => n.id === c.source_npc_id)?.name ?? "";
  }
  return "";
}

function companionSourceLink(c: Companion): string {
  if (c.source_type === "monster" && c.source_monster_id) return `/bestiary/${c.source_monster_id}`;
  if (c.source_type === "npc" && c.source_npc_id) return `/npcs/${c.source_npc_id}`;
  return "";
}
</script>
