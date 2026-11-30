<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="member"
        class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        @click.self="$emit('close')"
      >
        <div class="relative bg-card rounded-xl border border-border w-full max-w-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
          <!-- Close -->
          <AppButton
            variant="ghost"
            size="icon-xs"
            shape="pill"
            :class="[CARD_OVERLAY_SCRIM, 'absolute top-2 right-2 z-10 text-white hover:text-white']"
            :icon="IconClose"
            icon-size="md"
            aria-label="Close"
            @click="$emit('close')"
          />

          <!-- Body: single scrollable area, two columns on sm+ -->
          <div class="overflow-y-auto">
            <div class="flex flex-col sm:flex-row">

              <!-- Left column: portrait + identity + stats -->
              <div class="sm:w-56 shrink-0 sm:border-r border-border">
                <div v-if="portrait?.src && !lowArt" class="relative w-full h-52 sm:h-auto sm:aspect-3/4 overflow-hidden">
                  <FocalImage
                    :src="portrait.src"
                    :alt="portrait.alt"
                    format="portrait"
                    :focal-point="portrait.focalPoint"
                    class="w-full h-full"
                    ai-badge="right"
                    record
                  />
                </div>
                <div class="p-3 space-y-2">
                  <!-- You badge + name + class/level -->
                  <div>
                    <span
                      v-if="member.id === auth.linkedPartyMemberId"
                      class="text-label px-1.5 py-0.5 rounded bg-primary text-primary-foreground mb-1 inline-block"
                    >You</span>
                    <h2 class="text-heading-sm font-bold text-foreground leading-tight">{{ member.name }}</h2>
                    <p class="text-body text-muted-foreground italic">
                      {{ [displaySpecies?.name, classText].filter(Boolean).join(' ') }}
                      <span v-if="member.level" class="font-cinzel not-italic text-primary ml-1">Lv{{ member.level }}</span>
                    </p>
                    <!-- Low art: the picture column is gone; the portrait waits behind a button (#1179). -->
                    <div v-if="lowArt && portrait?.src" class="mt-1.5">
                      <PortraitOnRequest :src="portrait.src" :alt="portrait.alt" />
                    </div>
                  </div>

                  <!-- HP -->
                  <div class="rounded-md bg-muted p-2.5">
                    <template v-if="showNumericHp">
                      <div class="flex items-center justify-between mb-1">
                        <span class="text-label text-muted-foreground">HP</span>
                        <span class="text-heading-sm font-bold" :class="hpColor">
                          {{ memberHp.current }} / {{ memberHp.max }}
                        </span>
                      </div>
                      <div class="h-1.5 rounded-full bg-muted/40 overflow-hidden">
                        <div class="h-full rounded-full transition-all" :class="hpBarColor"
                          :style="{ width: `${hpPct}%` }" />
                      </div>
                    </template>
                    <template v-else>
                      <div class="flex items-center justify-between">
                        <span class="text-label text-muted-foreground">HP</span>
                        <span class="text-body italic" :class="hpColor">{{ hpLabel }}</span>
                      </div>
                    </template>
                  </div>

                  <!-- AC -->
                  <div class="rounded-md bg-muted p-2.5 flex items-center justify-between">
                    <div class="flex items-center gap-2">
                      <IconShield class="h-4 w-4 text-muted-foreground shrink-0" />
                      <span class="text-label text-muted-foreground">AC</span>
                    </div>
                    <span class="text-heading-sm font-bold text-foreground">{{ displayAc }}</span>
                  </div>

                  <!-- Species chip — clickable -->
                  <div v-if="displaySpecies" class="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground hover:bg-primary/10 hover:border-primary/40 transition-colors"
                      @click="speciesModalOpen = true"
                    >{{ displaySpecies.name }}</button>
                    <span v-if="displaySize" class="px-2 py-0.5 rounded bg-muted border border-border text-label text-muted-foreground">
                      {{ displaySize }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- Right column: conditions + description + notes -->
              <div class="flex-1 p-4 space-y-4 border-t sm:border-t-0 border-border">
                <div v-if="member.conditions?.length" class="flex flex-wrap gap-1.5">
                  <span v-for="cond in member.conditions" :key="cond.name"
                    class="text-label px-1.5 py-0.5 rounded bg-destructive/10 text-destructive">{{ cond.name }}</span>
                </div>

                <div v-if="member.player_description">
                  <p class="text-eyebrow text-muted-foreground mb-1.5">About</p>
                  <RichTextViewer :content="member.player_description" />
                </div>

                <PartyMemberStory :member-id="member.id" />

                <PlayerNotesWidget entity-type="party_member" :entity-id="member.id" placeholder="Your thoughts on this party member…" />
              </div>

            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Species detail modal (nested) -->
    <Transition name="fade">
      <div
        v-if="speciesModalOpen && displaySpecies"
        class="fixed inset-0 z-60 bg-black/70 flex items-center justify-center p-4"
        @click.self="speciesModalOpen = false"
      >
        <div class="bg-card rounded-xl border border-border w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
          <div class="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
            <h3 class="text-heading-sm font-bold text-foreground">{{ displaySpecies.name }}</h3>
            <AppButton
              variant="ghost"
              size="icon-xs"
              :icon="IconClose"
              icon-size="md"
              aria-label="Close species details"
              @click="speciesModalOpen = false"
            />
          </div>
          <div class="overflow-y-auto p-4 space-y-4">
            <!-- Image + meta -->
            <div class="flex gap-3">
              <div v-if="displaySpecies.image_url && !lowArt" class="shrink-0 w-20 aspect-square rounded-md overflow-hidden bg-muted">
                <FocalImage
                  :src="displaySpecies.image_url"
                  :alt="displaySpecies.name"
                  format="portrait"
                  :focal-point="displaySpecies.focal_point ?? null"
                  class="w-full h-full"
                  record
                />
              </div>
              <div class="flex flex-col gap-1.5">
                <div class="flex flex-wrap gap-1">
                  <span v-if="displaySize" class="px-2 py-0.5 rounded bg-primary/10 text-primary text-label">{{ capitalize(displaySize) }}</span>
                  <SourceBadge :source="displaySpecies.source" />
                </div>
                <TagChips :tags="speedPills" />
                <p v-if="asiText" class="text-body text-muted-foreground">{{ asiText }}</p>
                <div v-if="displayLanguages.length" class="flex flex-wrap gap-1 items-center">
                  <span class="text-label text-muted-foreground">Lang:</span>
                  <TagChip v-for="lang in displayLanguages" :key="lang">{{ lang }}</TagChip>
                </div>
              </div>
            </div>

            <!-- Description -->
            <RichTextViewer v-if="displaySpecies.description" :content="displaySpecies.description" />

            <!-- Traits -->
            <div v-if="displayTraits.length" class="space-y-2">
              <p class="text-label font-semibold text-muted-foreground">RACIAL TRAITS</p>
              <div v-for="trait in displayTraits" :key="trait.id">
                <span class="inline-block text-label font-semibold bg-primary/10 text-primary rounded px-2 py-0.5 mb-1">{{ trait.name }}</span>
                <RichTextViewer :content="trait.description" />
              </div>
            </div>

            <!-- Subraces -->
            <div v-if="displaySpecies.subraces?.length" class="space-y-3">
              <p class="text-label font-semibold text-muted-foreground">SUBRACES</p>
              <div v-for="sub in displaySpecies.subraces" :key="sub.name" class="space-y-1">
                <h4 class="text-heading-sm font-bold text-foreground">{{ sub.name }}</h4>
                <RichTextViewer v-if="sub.description" :content="sub.description" />
                <div v-if="rowsOf(sub.features).length" class="pl-3 border-l border-border space-y-1.5 mt-1">
                  <div v-for="trait in rowsOf(sub.features)" :key="trait.id">
                    <span class="inline-block text-label font-semibold bg-muted/40 text-muted-foreground rounded px-2 py-0.5 mb-0.5">{{ trait.name }}</span>
                    <RichTextViewer :content="trait.description" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import PartyMemberStory from "@/components/player/PartyMemberStory.vue";
import TagChip from "@/components/common/TagChip.vue";
import TagChips from "@/components/common/TagChips.vue";
import SourceBadge from "@/components/common/entity/SourceBadge.vue";
import { ref, computed, defineAsyncComponent } from "vue";
import { useHpMax } from "@/composables/party/useHpMax";
import { healthWord } from "@/lib/encounters/healthWord";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { IconClose, IconShield } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import { CARD_OVERLAY_SCRIM } from "@/components/common/controls/appButtonVariants";
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useLowArt } from "@/composables/useLowArt";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import { useSpecies } from "@/composables/rules/useSpecies";
import { useOptionalMemberArmorClass } from "@/composables/party/useArmorClass";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { classLabel } from "@/lib/party/classLabel";
import { getDisplaySpeciesId, getDisplaySubrace } from "@/lib/partyMemberDisplay";
import type { PartyMember } from "@/types/party.types";
import { healthVisibilityOf } from "@/lib/healthVisibility";
import type { HealthVisibility } from "@/types/encounter.types";
import type { Species } from "@/types/species.types";
import { useSpeciesTraits } from "@/composables/features/useSpeciesGrants";
import { asiToString, effectiveLanguages, effectiveSize, effectiveSpeed } from "@/rules/speciesStats";

// The notes widget holds the rich text editor. This lightbox is reachable from the
// player layout (the encounter panel), so a static import kept the whole editor on
// every player page; it loads when a lightbox actually shows the notes (#999).
const PlayerNotesWidget = defineAsyncComponent(() => import("@/components/player/PlayerNotesWidget.vue"));

const props = defineProps<{ member: PartyMember | null }>();
const { lowArt } = useLowArt();
// A wild-shaped member wears the beast's face, as on their sheet.
const portraitOf = useFormPortraits(() => [props.member?.wildshape_state]);
const portrait = computed(() => (props.member ? portraitOf(props.member, props.member.wildshape_state) : null));
defineEmits<{ close: [] }>();
const { data: classRows } = useCharacterClasses(computed(() => props.member?.id));
const classText = computed(() => classLabel(classRows.value));

// One character shown: everything below reads its build rules in the character's own edition.
provideCharacterRuleset(() => props.member);
const auth = useAuthStore();
const tableUi = useTableUiStore();
const campaign = useCampaignStore();

const speciesModalOpen = ref(false);

const { ac: memberAc } = useOptionalMemberArmorClass(() => props.member);
const displayAc = computed(() => {
  if (!props.member || memberAc.value === null) return 0;
  return props.member.wildshape_state?.beast_ac ?? memberAc.value;
});

const healthVis = computed<HealthVisibility>(
  () => healthVisibilityOf(campaign.activeCampaign),
);
const isOwnMember = computed(() => props.member?.id === (viewerMemberId.value ?? auth.linkedPartyMemberId));
const showNumericHp = computed(() =>
  healthVis.value === "strategic" || isOwnMember.value,
);

const viewerMemberId = computed(() =>
  tableUi.playingAsMemberId ?? auth.linkedPartyMemberId ?? null,
);
const viewerIsDm = computed(() => !tableUi.playingAs && auth.isDM);

const displaySpeciesId = computed(() =>
  props.member ? (getDisplaySpeciesId(props.member, viewerMemberId.value, viewerIsDm.value) ?? "") : "",
);
const { data: displaySpecies } = useSpecies(displaySpeciesId);
const { rowsOf } = useSpeciesTraits(() => (displaySpecies.value ? [displaySpecies.value] : []));
const displayTraits = computed(() => rowsOf(displaySpecies.value?.features));
const displaySubrace = computed(() =>
  props.member ? getDisplaySubrace(props.member, viewerMemberId.value, viewerIsDm.value) : null,
);
// What this character is: the species with its subrace's changes applied.
const displaySize = computed(() =>
  displaySpecies.value ? effectiveSize(displaySpecies.value, displaySubrace.value) : null,
);
const displayLanguages = computed(() =>
  displaySpecies.value ? effectiveLanguages(displaySpecies.value, displaySubrace.value) : [],
);

// The maximum is what the member's rules make of the stored number; null while no one is open.
const { hpFor } = useHpMax();
const memberHp = computed(() => (props.member ? hpFor(props.member) : { current: 0, max: 0, tip: "", parts: [] }));
const hpPct = computed(() => {
  if (memberHp.value.max === 0) return 0;
  return Math.max(0, Math.min(100, (memberHp.value.current / memberHp.value.max) * 100));
});
const hpColor = computed(() => {
  const p = hpPct.value;
  if (p <= 0 || p < 33) return "text-destructive";
  if (p < 66) return "text-ink-caution";
  return "text-elven-green";
});
const hpBarColor = computed(() => {
  const p = hpPct.value;
  if (p <= 0) return "bg-muted-foreground/40";
  if (p < 33) return "bg-destructive";
  if (p < 66) return "bg-tone-caution";
  return "bg-elven-green";
});
// hpPct is a percentage (zero for a zero maximum), so it is read against a maximum of 100.
const hpLabel = computed(() => healthWord(hpPct.value, 100));

// ── Species modal helpers ────────────────────────────────────────────────────

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const speedPills = computed(() => {
  const s = displaySpecies.value ? effectiveSpeed(displaySpecies.value, displaySubrace.value) : null;
  if (!s) return [];
  const labels: Record<string, string> = {
    walk: "Walk", fly: "Fly", swim: "Swim", climb: "Climb", burrow: "Burrow",
  };
  return (Object.keys(s) as (keyof Species["speed"] & string)[])
    .filter((k) => s[k] !== null && s[k] !== undefined && (s[k] as number) > 0)
    .map((k) => `${labels[k] ?? capitalize(k)} ${s[k]}ft`);
});

const asiText = computed(() =>
  displaySpecies.value ? asiToString(displaySpecies.value.ability_score_increases) : "",
);
</script>
