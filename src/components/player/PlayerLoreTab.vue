<template>
  <div class="space-y-3">

    <!-- About (player-authored description) -->
    <div
      v-if="isOwner || member.player_description"
      class="rounded-lg border border-border bg-card overflow-hidden"
    >
      <div class="px-4 py-2.5 border-b border-border">
        <span class="text-label-lg font-semibold text-muted-foreground uppercase">About</span>
      </div>
      <div class="p-3">
        <TapToEditRichText
          v-if="isOwner"
          label="about"
          :model-value="member.player_description ?? null"
          placeholder="Describe yourself to your party…"
          @update:model-value="saveDescription"
        />
        <RichTextViewer
          v-else-if="member.player_description"
          :content="member.player_description"
        />
      </div>
    </div>

    <DraftConflictNotice v-if="isOwner" :fields="conflictLabels" :on-discard="reset" />

    <!-- Identity -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border">
        <span class="text-label-lg font-semibold text-muted-foreground uppercase">Identity</span>
      </div>
      <div v-if="isOwner" class="p-4 space-y-3">
        <div>
          <label class="field-label">Born</label>
          <CalendarDateInput
            label="Birth"
            :model-value="{ year: form.born_year, month: form.born_month, day: form.born_day }"
            @update:model-value="Object.assign(form, { born_year: $event.year, born_month: $event.month, born_day: $event.day }); scheduleAutoSave()"
          />
          <p class="mt-1 text-label text-muted-foreground">A birth date replaces the age description on the sheet.</p>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div>
            <label class="field-label">Age (description)</label>
            <AppInput v-model="form.age" tone="default" size="body" block placeholder="ancient, young…" @update:model-value="scheduleAutoSave" />
          </div>
          <div>
            <label class="field-label">Gender</label>
            <AppInput v-model="form.gender" tone="default" size="body" block @update:model-value="scheduleAutoSave" />
          </div>
          <div>
            <label class="field-label">Pronouns</label>
            <AppInput v-model="form.pronouns" tone="default" size="body" block placeholder="she/her" @update:model-value="scheduleAutoSave" />
          </div>
        </div>
        <div>
          <label class="field-label">Physical Description</label>
          <TapToEditRichText
            label="physical description"
            :model-value="form.physical_description"
            placeholder="Height, build, hair, eyes, distinguishing marks…"
            @update:model-value="form.physical_description = $event; scheduleAutoSave()"
          />
        </div>
      </div>
      <div v-else-if="hasIdentity" class="p-4 space-y-2.5">
        <div class="flex flex-wrap gap-1.5">
          <span v-if="shownAge"        class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground" :title="birthTitle ? `Born ${birthTitle}` : undefined">Age {{ shownAge }}</span>
          <span v-if="member.gender"   class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ member.gender }}</span>
          <span v-if="member.pronouns" class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ member.pronouns }}</span>
        </div>
        <RichTextViewer
          v-if="member.physical_description"
          :content="member.physical_description"
          class="text-body text-foreground"
        />
      </div>
      <div v-else class="px-4 py-3">
        <p class="text-body text-muted-foreground italic">No identity details recorded.</p>
      </div>
    </div>

    <!-- Personality -->
    <div class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border">
        <span class="text-label-lg font-semibold text-muted-foreground uppercase">Personality</span>
      </div>
      <div v-if="isOwner" class="p-4 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="field-label">Alignment</label>
            <AppSelect v-model="form.alignment" tone="default" size="body" weight="normal" block @update:model-value="scheduleAutoSave">
              <option value="">—</option>
              <option v-for="a in ALIGNMENT_OPTIONS" :key="a" :value="a">{{ a }}</option>
            </AppSelect>
          </div>
          <!-- Deity: free-text + optional campaign deity suggestions -->
          <div class="relative">
            <label class="field-label">Deity</label>
            <AppInput
              v-model="form.deity"
              tone="default"
              size="body"
              block
              placeholder="Tyr, Mielikki…"
              autocomplete="off"
              @update:model-value="form.deity_id = null; scheduleAutoSave()"
              @focus="showDeityDropdown = true"
              @blur="hideDeityDropdown"
            />
            <ul
              v-if="showDeityDropdown && deityHints.length"
              data-slip class="absolute z-50 top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg max-h-48 overflow-y-auto"
            >
              <li
                v-for="d in deityHints"
                :key="d.id"
                class="flex items-baseline gap-1.5 px-3 py-2 text-body text-foreground hover:bg-muted cursor-pointer"
                @mousedown.prevent="selectDeity(d.id, d.name)"
              >
                <span>{{ d.name }}</span>
                <span v-if="d.titles" class="text-muted-foreground text-xs truncate">· {{ d.titles }}</span>
              </li>
            </ul>
          </div>
        </div>
        <div>
          <label class="field-label">Personality Traits</label>
          <TapToEditRichText
            label="personality traits"
            :model-value="form.personality_traits"
            placeholder="I always have a plan…"
            @update:model-value="form.personality_traits = $event; scheduleAutoSave()"
          />
        </div>
        <div>
          <label class="field-label">Ideals</label>
          <TapToEditRichText
            label="ideals"
            :model-value="form.ideals"
            placeholder="What drives you…"
            @update:model-value="form.ideals = $event; scheduleAutoSave()"
          />
        </div>
        <div>
          <label class="field-label">Bonds</label>
          <TapToEditRichText
            label="bonds"
            :model-value="form.bonds"
            placeholder="Who or what do you protect…"
            @update:model-value="form.bonds = $event; scheduleAutoSave()"
          />
        </div>
        <div>
          <label class="field-label">Flaws</label>
          <TapToEditRichText
            label="flaws"
            :model-value="form.flaws"
            placeholder="Your weakness or vice…"
            @update:model-value="form.flaws = $event; scheduleAutoSave()"
          />
        </div>
      </div>
      <div v-else-if="hasPersonality" class="p-4 space-y-3">
        <div v-if="member.alignment || member.deity" class="flex flex-wrap gap-1.5">
          <span v-if="member.alignment" class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ member.alignment }}</span>
          <span v-if="member.deity"     class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">✦ {{ member.deity }}</span>
        </div>
        <div v-if="member.personality_traits" class="space-y-0.5">
          <p class="text-label text-muted-foreground">TRAITS</p>
          <RichTextViewer :content="member.personality_traits" class="text-body text-foreground" />
        </div>
        <div v-if="member.ideals" class="space-y-0.5">
          <p class="text-label text-muted-foreground">IDEALS</p>
          <RichTextViewer :content="member.ideals" class="text-body text-foreground" />
        </div>
        <div v-if="member.bonds" class="space-y-0.5">
          <p class="text-label text-muted-foreground">BONDS</p>
          <RichTextViewer :content="member.bonds" class="text-body text-foreground" />
        </div>
        <div v-if="member.flaws" class="space-y-0.5">
          <p class="text-label text-muted-foreground">FLAWS</p>
          <RichTextViewer :content="member.flaws" class="text-body text-foreground" />
        </div>
      </div>
      <div v-else class="px-4 py-3">
        <p class="text-body text-muted-foreground italic">No personality details recorded.</p>
      </div>
    </div>

    <!-- Notes: the owner taps to edit (the full editor offers the same field), everyone else reads -->
    <div v-if="isOwner || member.notes" class="rounded-lg border border-border bg-card p-4">
      <p class="text-label-lg font-semibold text-muted-foreground uppercase mb-2">Notes</p>
      <TapToEditRichText
        v-if="isOwner"
        label="notes"
        :model-value="form.notes"
        placeholder="Tap to add notes…"
        @update:model-value="form.notes = $event; scheduleAutoSave()"
      />
      <RichTextViewer v-else :content="member.notes" class="text-body text-foreground" />
    </div>

    <!-- Played by the AI while I am away (#1021 row 26): my word that it may speak for my character, and what they lived through. -->
    <CharacterAiPlay :member="member" :can-set="isOwner && tableOpen" own />

    <!-- Background -->
    <div v-if="background" class="rounded-lg border border-border bg-card overflow-hidden">
      <div class="px-4 py-2.5 border-b border-border">
        <span class="text-label-lg font-semibold text-muted-foreground uppercase">Background</span>
      </div>
      <div class="p-4 space-y-3">
        <!-- Name + image -->
        <div class="flex gap-3 items-start">
          <div v-if="background.image_url && !lowArt" class="shrink-0 h-16 w-16 rounded-md overflow-hidden bg-muted">
            <FocalImage
              :src="background.image_url"
              :alt="background.name"
              format="portrait"
              :focal-point="background.focal_point ?? null"
              class="w-full h-full"
              record
            />
          </div>
          <div>
            <p class="text-heading-sm font-bold text-foreground">{{ background.name }}</p>
            <p v-if="bgSourceLabel" class="text-label text-muted-foreground mt-0.5">
              {{ bgSourceLabel }}
            </p>
          </div>
        </div>

        <!-- Description -->
        <RichTextViewer v-if="background.description" :content="background.description" />

        <!-- Feature -->
        <div v-if="backgroundFeature" class="border-t border-border pt-3 space-y-1">
          <p class="text-heading-xs font-semibold text-foreground">{{ backgroundFeature.name }}</p>
          <RichTextViewer v-if="backgroundFeature.description" :content="backgroundFeature.description" />
        </div>

        <!-- Proficiencies -->
        <div
          v-if="background.skill_proficiencies.length || background.tool_proficiencies.length || background.languages.length"
          class="border-t border-border pt-3 flex flex-col gap-2"
        >
          <div v-if="background.skill_proficiencies.length">
            <p class="text-eyebrow text-muted-foreground mb-1">SKILLS</p>
            <div class="flex flex-wrap gap-1">
              <span v-for="s in background.skill_proficiencies" :key="s" class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ s }}</span>
            </div>
          </div>
          <div v-if="background.tool_proficiencies.length">
            <p class="text-eyebrow text-muted-foreground mb-1">TOOLS</p>
            <div class="flex flex-wrap gap-1">
              <span v-for="t in background.tool_proficiencies" :key="t" class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ t }}</span>
            </div>
          </div>
          <div v-if="background.languages.length">
            <p class="text-eyebrow text-muted-foreground mb-1">LANGUAGES</p>
            <div class="flex flex-wrap gap-1">
              <template v-for="l in background.languages" :key="l">
                <RouterLink
                  v-if="isOwner && isChoicePlaceholder(l)"
                  to="/play/character/edit?tab=profs"
                  class="px-2 py-0.5 rounded bg-primary/8 border border-primary/30 border-dashed text-label text-primary/70 hover:text-primary hover:bg-primary/15 transition-colors"
                  :title="'Tap to choose a language'"
                >{{ l }}</RouterLink>
                <span v-else class="px-2 py-0.5 rounded bg-muted border border-border text-label text-foreground">{{ l }}</span>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Empty state (non-owner only) -->
    <div
      v-if="!isOwner && !member.player_description && !hasIdentity && !hasPersonality && !member.notes && !background"
      class="rounded-lg border border-border bg-card p-6 text-center"
    >
      <p class="text-body text-muted-foreground italic">No lore recorded yet.</p>
    </div>

  </div>
</template>

<script setup lang="ts">
import { useTableAccess } from "@/composables/campaign/useTableAccess";
import CharacterAiPlay from "@/components/party/CharacterAiPlay.vue";
import { ref, computed } from "vue";
import { useLowArt } from "@/composables/useLowArt";
import { RouterLink } from "vue-router";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { backgroundSourceKey, useBackground, useBackgroundFeatures } from "@/composables/rules/useBackgrounds";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { usePlayerDeities } from "@/composables/deities/useDeities";
import { draftValueEqual, useRecordDraft } from "@/composables/useRecordDraft";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import TapToEditRichText from "@/components/common/richtext/TapToEditRichText.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import CalendarDateInput from "@/components/common/controls/CalendarDateInput.vue";
import { displayAge, displayBirth } from "@/lib/calendar/age";
import { useCalendarStore } from "@/stores/calendar";
import { useCampaignStore } from "@/stores/campaign";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import type { PartyMember } from "@/types/party.types";

// The AI table and what hangs off it is released to chosen accounts only (`useTableAccess`).
const { open: tableOpen } = useTableAccess();

const { member, isOwner } = defineProps<{ member: PartyMember; isOwner: boolean }>();
const { lowArt } = useLowArt();

function isChoicePlaceholder(s: string): boolean {
  return s.toLowerCase().includes("choice");
}

const ALIGNMENT_OPTIONS = [
  "Lawful Good",    "Neutral Good",    "Chaotic Good",
  "Lawful Neutral", "True Neutral",    "Chaotic Neutral",
  "Lawful Evil",    "Neutral Evil",    "Chaotic Evil",
  "Unaligned",
] as const;

const backgroundId = computed(() => member.background_id ?? "");
const { data: background } = useBackground(backgroundId);
const backgroundRows = useBackgroundFeatures(() => (background.value ? [background.value] : []));
const backgroundFeature = computed(() => backgroundRows.featureOf(background.value));
const { labelFor } = useSourceTitles();
const bgSourceLabel = computed(() =>
  background.value ? labelFor(backgroundSourceKey(background.value), background.value.source_title) : null,
);
const { mutateAsync: updateMember } = useUpdatePartyMember();

// ── About (player_description) ────────────────────────────────────────────────
let descTimer: ReturnType<typeof setTimeout> | null = null;
function saveDescription(value: string) {
  if (descTimer) clearTimeout(descTimer);
  descTimer = setTimeout(() => {
    void updateMember({ id: member.id, update: { player_description: value } });
  }, 600);
}

// ── Editable lore form (owner only) ──────────────────────────────────────────
interface LoreForm {
  age: string;
  born_year: number | null;
  born_month: number | null;
  born_day: number | null;
  gender: string;
  pronouns: string;
  physical_description: string;
  alignment: string;
  deity: string;
  deity_id: string | null;
  personality_traits: string;
  ideals: string;
  bonds: string;
  flaws: string;
  notes: string;
}

function loreToForm(m: PartyMember | null): LoreForm {
  return {
    age:                  m?.age                  ?? "",
    born_year:            m?.born_year            ?? null,
    born_month:           m?.born_month           ?? null,
    born_day:             m?.born_day             ?? null,
    gender:               m?.gender               ?? "",
    pronouns:             m?.pronouns             ?? "",
    physical_description: m?.physical_description ?? "",
    alignment:            m?.alignment            ?? "",
    deity:                m?.deity                ?? "",
    deity_id:             m?.deity_id             ?? null,
    personality_traits:   m?.personality_traits   ?? "",
    ideals:               m?.ideals               ?? "",
    bonds:                m?.bonds                ?? "",
    flaws:                m?.flaws                ?? "",
    notes:                m?.notes                ?? "",
  };
}

// The sheet may have been edited elsewhere since this tab mounted; the draft
// takes fresh values for fields untouched here and saves only what changed (#946).
const { draft: form, changes, commit, reset, conflicts } = useRecordDraft({
  source: () => member,
  identity: (m: PartyMember) => m.id,
  toDraft: loreToForm,
});

const CONFLICT_LABELS: Record<keyof LoreForm, string> = {
  age: "Age",
  born_year: "Birth date",
  born_month: "Birth date",
  born_day: "Birth date",
  gender: "Gender",
  pronouns: "Pronouns",
  physical_description: "Physical description",
  alignment: "Alignment",
  deity: "Deity",
  deity_id: "Deity",
  personality_traits: "Personality traits",
  ideals: "Ideals",
  bonds: "Bonds",
  flaws: "Flaws",
  notes: "Notes",
};
const conflictLabels = computed(() => [...new Set(conflicts.value.map((key) => CONFLICT_LABELS[key]))]);

function loreRow(f: LoreForm) {
  return {
    age:                  f.age || null,
    born_year:            f.born_year,
    born_month:           f.born_month,
    born_day:             f.born_day,
    gender:               f.gender || null,
    pronouns:             f.pronouns || null,
    physical_description: f.physical_description || null,
    alignment:            f.alignment || null,
    deity:                f.deity || null,
    deity_id:             f.deity_id || null,
    personality_traits:   f.personality_traits || null,
    ideals:               f.ideals || null,
    bonds:                f.bonds || null,
    flaws:                f.flaws || null,
    notes:                f.notes || null,
  };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutoSave() {
  if (saveTimer) clearTimeout(saveTimer);
  const scheduledFor = member.id;
  saveTimer = setTimeout(() => {
    // The draft re-seeds when the tab moves to another character; what is in it
    // now is no longer the sheet this timer was set for.
    if (member.id !== scheduledFor) return;
    const update = changes(loreRow);
    if (Object.keys(update).length === 0) return;
    const sent = loreRow(form);
    void updateMember({ id: member.id, update }).then(() => {
      // Typing during the request is not part of what was sent: leave it as an
      // unsaved edit rather than baselining it.
      if (draftValueEqual(loreRow(form), sent)) commit();
    });
  }, 600);
}

// ── Deity suggestions ────────────────────────────────────────────────────────
const { data: allDeities } = usePlayerDeities(undefined, () => member.id);
const showDeityDropdown = ref(false);

const deityHints = computed(() => {
  const list = allDeities.value ?? [];
  if (!list.length) return [];
  const q = form.deity.toLowerCase().trim();
  const filtered = q
    ? list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.alternate_names?.some((n) => n.toLowerCase().includes(q)),
      )
    : list;
  return filtered.slice(0, 8);
});

function selectDeity(id: string, name: string) {
  form.deity    = name;
  form.deity_id = id;
  showDeityDropdown.value = false;
  scheduleAutoSave();
}

function hideDeityDropdown() {
  setTimeout(() => { showDeityDropdown.value = false; }, 150);
}

// ── Computed visibility ───────────────────────────────────────────────────────
const calendar = useCalendarStore();
const campaignStore = useCampaignStore();
const shownAge = computed(() =>
  displayAge(calendar.adapter, member, {
    year: campaignStore.todayYear, month: campaignStore.todayMonth, day: campaignStore.todayDay,
  }),
);
const birthTitle = computed(() => displayBirth(calendar.adapter, member));
const hasIdentity = computed(() =>
  !!(shownAge.value || member.gender || member.pronouns || member.physical_description),
);
const hasPersonality = computed(() =>
  !!(member.alignment || member.deity || member.personality_traits || member.ideals || member.bonds || member.flaws),
);
</script>

<style scoped>
@reference "@/assets/main.css";
.field-label {
  @apply block text-label-lg font-semibold text-muted-foreground mb-1;
}
</style>
