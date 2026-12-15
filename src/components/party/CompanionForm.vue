<template>
  <AppModal :open="true" size="xl" align="sheet" panel-class="h-[92dvh] sm:h-auto sm:max-h-[calc(100dvh-2rem)]" @close="$emit('cancel')">
    <ModalHeader :title="isEdit ? 'Edit Companion' : 'Add Companion'" closeable @close="$emit('cancel')" />
    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">

      <!-- Source type tabs -->
      <SegmentedControl v-model="sourceType" :options="SOURCE_TABS" size="sm" block />

      <!-- Monster source picker -->
      <div v-if="sourceType === 'monster'" class="flex flex-col gap-1.5">
        <label class="text-label-lg font-semibold text-muted-foreground">Monster</label>
        <EntityCombobox
          :model-value="selectedMonsterId"
          :options="monsterOptions"
          placeholder="Search monsters…"
          @update:model-value="selectedMonsterId = $event; onMonsterSelected()"
        />
      </div>

      <!-- NPC source picker -->
      <div v-if="sourceType === 'npc'" class="flex flex-col gap-1.5">
        <label class="text-label-lg font-semibold text-muted-foreground">NPC</label>
        <EntityCombobox
          :model-value="selectedNpcId"
          :options="npcOptions"
          placeholder="Search NPCs…"
          @update:model-value="selectedNpcId = $event; onNpcSelected()"
        />
      </div>

      <!-- Portrait upload -->
      <div class="flex gap-4 items-start">
        <!-- Thumbnail click-to-upload -->
        <div
          class="relative w-24 h-24 rounded-full overflow-hidden border border-border bg-muted shrink-0 cursor-pointer group"
          @click="fileInput?.click()"
        >
          <FocalImage
            v-if="portraitUrl"
            :src="portraitUrl"
            format="token"
            :focal-point="focalPoint"
          />
          <div v-else class="w-full h-full flex items-center justify-center text-muted-foreground">
            <IconAddImage class="h-6 w-6" />
          </div>
          <div class="absolute inset-0 bg-black/50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-full">
            <span class="text-caption text-white italic">{{ portraitUrl ? 'Change' : 'Upload' }}</span>
          </div>
          <div v-if="isUploading" class="absolute inset-0 bg-black/60 flex items-center justify-center rounded-full">
            <BannerLoader class="h-8" />
          </div>
        </div>

        <!-- Focal point picker — only when portrait exists -->
        <div class="flex-1 min-w-0">
          <FocalPointPicker
            v-if="portraitUrl"
            :src="portraitUrl"
            :model-value="focalPoint"
            @update:model-value="focalPoint = $event"
          />
          <p v-else class="text-caption text-muted-foreground italic mt-1">
            Upload a portrait or select a source above to auto-fill artwork.
          </p>
        </div>
      </div>
      <input ref="fileInput" type="file" accept="image/*" class="sr-only" @change="onFileSelected" />

      <!-- Stats form -->
      <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <div class="col-span-full flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Name</label>
          <AppInput
            v-model="name"
            tone="card"
            size="body"
            placeholder="Companion name…"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Type</label>
          <AppSelect v-model="companionType" size="body">
            <option v-for="t in COMPANION_TYPES" :key="t" :value="t">{{ COMPANION_TYPE_LABELS[t] }}</option>
          </AppSelect>
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">
            Owner{{ isOwnerLocked ? '' : ' (optional)' }}
          </label>
          <AppSelect
            v-if="!isOwnerLocked"
            v-model="ownerMemberId"
            size="body"
          >
            <option value="">Party</option>
            <option v-for="m in partyMembers" :key="m.id" :value="m.id">{{ m.name }}</option>
          </AppSelect>
          <p
            v-else
            class="w-full bg-muted border border-border rounded-md px-3 py-2 text-body text-foreground"
          >{{ lockedOwnerName }}</p>
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Max HP</label>
          <AppInput v-model.number="maxHp" type="number" min="1" tone="card" size="body" />
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Current HP</label>
          <AppInput v-model.number="currentHp" type="number" min="0" tone="card" size="body" />
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">AC</label>
          <AppInput v-model.number="ac" type="number" min="0" tone="card" size="body" />
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Speed (ft)</label>
          <AppInput v-model.number="speed" type="number" min="0" tone="card" size="body" />
        </div>

        <div class="flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Size</label>
          <AppSelect v-model="size" size="body" class="capitalize">
            <option v-for="s in MONSTER_SIZES" :key="s" :value="s">{{ s }}</option>
          </AppSelect>
        </div>

        <div v-if="takesPartInCombat({ companion_type: companionType })" class="col-span-2 flex flex-col gap-1.5">
          <label class="text-label-lg font-semibold text-muted-foreground">Status</label>
          <SegmentedControl v-model="statusValue" :options="STATUS_OPTIONS" size="sm" />
        </div>
      </div>

      <!-- Stat block toggle -->
      <div class="border-t border-border pt-3">
        <AppCheckbox v-model="hasStatBlock" label-role="label-lg" label="INCLUDE STAT BLOCK" />
      </div>

      <template v-if="hasStatBlock">
        <!-- Load from bestiary -->
        <div class="flex flex-col gap-1">
          <label class="text-label-lg font-semibold text-muted-foreground">Load from bestiary</label>
          <EntityCombobox
            model-value=""
            :options="pickableMonsters ?? []"
            placeholder="Search monsters…"
            @update:model-value="onLoadFromBestiary($event)"
          />
        </div>

        <!-- Core combat stats -->
        <div class="grid grid-cols-3 gap-2">
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">CR</label>
            <input v-model="sb.challenge_rating" placeholder="1/4" class="sb-input" />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">HP</label>
            <DiceExprInput
              :model-value="extractDice(sb.hit_points) || null"
              placeholder="2d8+2"
              @update:model-value="sb.hit_points = $event ?? ''"
            />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">Speed</label>
            <input v-model="sb.speed" placeholder="30 ft." class="sb-input" />
          </div>
        </div>

        <!-- Ability scores -->
        <div>
          <p class="text-eyebrow font-semibold text-muted-foreground mb-1.5">ABILITY SCORES</p>
          <div class="grid grid-cols-6 gap-1">
            <div v-for="ab in ABILITIES" :key="ab.key" class="text-center">
              <p class="text-label font-bold text-muted-foreground mb-0.5">{{ ab.label }}</p>
              <input
                v-model.number="(sb as Record<string, unknown>)[ab.key]"
                type="number" min="1" max="30"
                class="sb-input text-center px-0.5 text-xs"
              />
              <p class="text-caption-sm text-muted-foreground mt-0.5">{{ modifier((sb as Record<string, unknown>)[ab.key] as number) }}</p>
            </div>
          </div>
        </div>

        <!-- Extras -->
        <div class="grid grid-cols-2 gap-2">
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">Skills</label>
            <input v-model="sb.skills" placeholder="Perception +3" class="sb-input" />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">Senses</label>
            <input v-model="sb.senses" placeholder="Darkvision 60 ft." class="sb-input" />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-label-lg font-semibold text-muted-foreground">Languages</label>
            <input v-model="sb.languages" placeholder="Common" class="sb-input" />
          </div>
          <StatBlockDefenseFields v-model="sb.defenses" />
        </div>

        <!-- Special abilities -->
        <StatBlockEntrySection v-model="sb.special_abilities" label="Special Abilities" list="special_abilities" :siblings="siblings" />
        <StatBlockEntrySection v-model="sb.actions" label="Actions" list="actions" :siblings="siblings" />
        <StatBlockEntrySection v-model="sb.reactions" label="Reactions" list="reactions" :siblings="siblings" />

        <!-- How it fights (#1203): a companion's turn can be played for the table like any creature's -->
        <StatBlockTacticsFields
          v-if="builtStatBlock && takesPartInCombat({ companion_type: companionType })"
          v-model:tactics="sb.tactics"
          :sb="builtStatBlock"
          :creature-type="null"
        />
      </template>

      <!-- The DM's note saves on its own, so it needs a saved companion to hang
           off; players keep theirs in the party lightbox's PlayerNotesWidget. -->
      <DmNoteBox v-if="viewerIsDm && companion" type="companion" :id="companion.id" :label="companion.name" />

      <DraftConflictNotice :fields="conflictLabels" :on-discard="reset" />

      <!-- Error -->
    </div>

      <!-- Actions -->
      <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6">
        <p v-if="saveError" role="alert" class="mr-auto min-w-0 basis-full text-body text-destructive sm:order-first">{{ saveError }}</p>
        <AppButton
          v-if="isEdit"
          variant="subtle"
          size="md"
          label="Delete companion"
          tone="danger"
          :loading="deleting"
          :disabled="saving || deleting"
          @click="deleteCompanion"
        />
        <div class="ml-auto flex flex-wrap justify-end gap-2">
          <AppButton variant="subtle" size="lg" label="Cancel" @click="$emit('cancel')" />
          <AppButton
            variant="primary"
            size="md"
            :disabled="!name.trim() || saving || deleting"
            @click="save"
          >
            {{ saving ? "Saving…" : isEdit ? "Save" : "Add Companion" }}
          </AppButton>
        </div>
      </div>
  </AppModal>
</template>

<script setup lang="ts">
import BannerLoader from "@/components/brand/BannerLoader.vue";
import { ref, computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { IconAddImage } from '@/lib/icons';
import { useCreateCompanion, useUpdateCompanion, useDeleteCompanion } from "@/composables/encounters/useCompanions";
import { fetchResolvedMonster } from "@/composables/monsters/useMonsters";
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useToast } from "@/composables/useToast";
import { useConfirm } from "@/composables/useConfirm";
import { useNpcs, useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { getNpcDisplayName } from "@/lib/npcDisplay";
import { useImageUpload } from "@/composables/useImageUpload";
import { hitPointsToMax } from "@/lib/dice/dice";
import {
  COMPANION_TYPES,
  COMPANION_TYPE_LABELS,
} from "@/types/companion.types";
import { cloneDraftValue, useRecordDraft } from "@/composables/useRecordDraft";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import type { Companion, CompanionInsert, CompanionType, CompanionSourceType } from "@/types/companion.types";
import { MONSTER_SIZES, type Monster, type MonsterSize, type MonsterStatBlock, type MonsterTactics } from "@/types/monster.types";
import type { StatBlock } from "@/types/npc.types";
import type { PartyMember } from "@/types/party.types";
import type { AppliedCondition } from "@/types/condition.types";
import FocalImage from "@/components/common/media/FocalImage.vue";
import FocalPointPicker from "@/components/common/media/FocalPointPicker.vue";
import StatBlockDefenseFields from "@/components/common/statblock/StatBlockDefenseFields.vue";
import StatBlockEntrySection from "@/components/common/statblock/StatBlockEntrySection.vue";
import StatBlockTacticsFields from "@/components/common/statblock/StatBlockTacticsFields.vue";
import { type Defenses, type StatBlockEntry, emptyDefenses } from "@/types/statBlock.types";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import DiceExprInput from "@/components/common/dice/DiceExprInput.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { STAT_BLOCK_ABILITIES, abilityModifier, skillsToString, skillsToRecord } from "@/lib/utils";

function extractDice(val: string): string {
  const m = val.match(/\(([^)]+)\)/);
  return m ? m[1].trim() : val;
}

const ABILITIES = STAT_BLOCK_ABILITIES;
const modifier = abilityModifier;

const SOURCE_TABS: Array<{ value: CompanionSourceType; label: string }> = [
  { value: "monster", label: "From Monster" },
  { value: "npc",     label: "From NPC" },
  { value: "custom",  label: "Custom" },
];

const STATUS_OPTIONS = [
  { value: "party",     label: "With the party" },
  { value: "elsewhere", label: "Elsewhere" },
] as const;

const props = defineProps<{
  companion?: Companion;
  partyMembers: PartyMember[];
  /** When set, the companion's owner is fixed (player editing their own roster) — the
   * owner select is replaced with a read-only display. */
  lockedOwnerId?: string | null;
  /** Who a new companion starts out belonging to (added from that hero's card); an existing one keeps its own. */
  defaultOwnerId?: string | null;
}>();

const emit = defineEmits<{
  saved: [];
  cancel: [];
}>();

const isEdit = !!props.companion;

// Picker vs. resolver, the #597 split. The picker is the slim index, scoped to
// general + the active campaign: what belongs in this campaign to attach next.
// `companions.source_monster_id` is an already-stored reference that outlives
// any later re-scoping, so it resolves by id, unscoped: resolving it against the
// scoped list blanks the field for a companion whose source monster now lives
// in another campaign. A pick that copies a stat block fetches that one row.
const { data: pickableMonsters } = useMonsterIndex();
const { data: storedMonsters }   = useMonstersByIds(() => [props.companion?.source_monster_id]);
const toast = useToast();
const { confirm } = useConfirm();

// NPC source — role-gated. DMs browse the raw `npcs` table (full stat blocks,
// true identities); players get the player-visible projection only, so a
// disguised NPC's real name/stat block never reaches the client (#569).
// A DM playing a character at the AI table counts as a player; captured at setup — the role can't
// change while the form is open.
const auth = useAuthStore();
const viewerIsDm = !useTableUiStore().playingAs && auth.isDM;
const dmNpcsQuery     = viewerIsDm ? useNpcs() : null;
const sharedNpcsQuery = viewerIsDm ? null : useSharedNpcs();

interface NpcOption { id: string; name: string; portrait_url: string | null; portrait_focal_point?: { x: number; y: number } | null; stat_block: StatBlock | null; size?: MonsterSize }

const npcOptions = computed<NpcOption[]>(() => {
  if (viewerIsDm) {
    return (dmNpcsQuery?.data.value ?? []).map((n) => ({
      id: n.id, name: n.name, portrait_url: n.portrait_url, portrait_focal_point: n.portrait_focal_point, stat_block: n.stat_block, size: n.size,
    }));
  }
  return (sharedNpcsQuery?.data.value ?? []).map((n) => ({
    id: n.id, name: getNpcDisplayName(n) ?? "???", portrait_url: n.portrait_url, portrait_focal_point: n.portrait_focal_point, stat_block: n.stat_block,
  }));
});

const isOwnerLocked = computed(() => !!props.lockedOwnerId);
const lockedOwnerName = computed(() =>
  props.partyMembers.find((m) => m.id === props.lockedOwnerId)?.name ?? "You"
);

const { mutateAsync: create } = useCreateCompanion();
const { mutateAsync: update } = useUpdateCompanion();
const { mutateAsync: deleteCompanionMutation } = useDeleteCompanion();
const { isUploading, upload } = useImageUpload("npc-portraits");

// Form state. One draft holds every field, including the stat block and its
// toggle, so the row builder below is a pure function of it and an edit saves
// only the columns the user changed. Without that, a companion opened from a
// stale cache wrote its old HP and conditions back over a live session (#946).
interface CompanionDraft {
  sourceType: CompanionSourceType;
  selectedMonsterId: string;
  selectedNpcId: string;
  name: string;
  companionType: CompanionType;
  ownerMemberId: string;
  combatReady: boolean;
  maxHp: number;
  currentHp: number;
  ac: number;
  speed: number;
  size: MonsterSize;
  portraitUrl: string | null;
  focalPoint: { x: number; y: number } | null;
  // Not on this form, but the payload carries them, so the draft must too.
  conditions: AppliedCondition[];
  sortOrder: number;
  hasStatBlock: boolean;
  sb: {
    challenge_rating: string;
    hit_points: string;
    speed: string;
    str: number; dex: number; con: number; int: number; wis: number; cha: number;
    skills: string;
    senses: string;
    languages: string;
    defenses: Defenses;
    special_abilities: StatBlockEntry[];
    actions: StatBlockEntry[];
    reactions: StatBlockEntry[];
    /** How it fights when the app plays its turn; undefined when nothing is authored. */
    tactics: MonsterTactics | undefined;
  };
}

function toCompanionDraft(c: Companion | null): CompanionDraft {
  const stat = c?.stat_block;
  return {
    sourceType: c?.source_type ?? "custom",
    selectedMonsterId: c?.source_monster_id ?? "",
    selectedNpcId: c?.source_npc_id ?? "",
    name: c?.name ?? "",
    companionType: c?.companion_type ?? "ally",
    ownerMemberId: props.lockedOwnerId ?? (c ? c.owner_party_member_id : props.defaultOwnerId) ?? "",
    combatReady: c?.combat_ready ?? true,
    maxHp: c?.max_hp ?? 1,
    currentHp: c?.current_hp ?? 1,
    ac: c?.ac ?? 10,
    speed: c?.speed ?? 30,
    size: c?.size ?? "medium",
    portraitUrl: c?.portrait_url ?? null,
    focalPoint: c?.portrait_focal_point ? { ...c.portrait_focal_point } : null,
    conditions: [...(c?.conditions ?? [])],
    sortOrder: c?.sort_order ?? 0,
    hasStatBlock: !!stat,
    sb: {
      challenge_rating: stat?.challenge_rating ?? "0",
      hit_points:       stat?.hit_points ?? "4 (1d8)",
      speed:            stat?.speed ?? "30 ft.",
      str: stat?.str ?? 10,
      dex: stat?.dex ?? 10,
      con: stat?.con ?? 10,
      int: stat?.int ?? 10,
      wis: stat?.wis ?? 10,
      cha: stat?.cha ?? 10,
      skills:             skillsToString(stat?.skills),
      senses:             stat?.senses ?? "",
      languages:          stat?.languages ?? "",
      defenses:           stat?.defenses ? cloneDraftValue(stat.defenses) : emptyDefenses(),
      special_abilities:  stat?.special_abilities ? stat.special_abilities.map((t) => ({ ...t })) : [],
      actions:            stat?.actions ? stat.actions.map((t) => ({ ...t })) : [],
      reactions:          stat?.reactions ? stat.reactions.map((t) => ({ ...t })) : [],
      tactics:            stat?.tactics ? cloneDraftValue(stat.tactics) : undefined,
    },
  };
}

const { draft, changes, commit, reset, conflicts } = useRecordDraft({
  source: () => props.companion,
  identity: (c: Companion) => c.id,
  toDraft: toCompanionDraft,
});

// Each form field keeps the ref the template and handlers were written against,
// as a two-way view onto the draft.
function field<K extends keyof CompanionDraft>(key: K) {
  return computed<CompanionDraft[K]>({
    get: () => draft[key] as CompanionDraft[K],
    set: (value) => { (draft as CompanionDraft)[key] = value; },
  });
}
const sourceType        = field("sourceType");
const selectedMonsterId = field("selectedMonsterId");
const selectedNpcId     = field("selectedNpcId");
const name              = field("name");
const companionType     = field("companionType");
const ownerMemberId     = field("ownerMemberId");
const combatReady       = field("combatReady");
const maxHp             = field("maxHp");
const currentHp         = field("currentHp");
const ac                = field("ac");
const speed             = field("speed");
const size              = field("size");
const portraitUrl       = field("portraitUrl");
const focalPoint        = field("focalPoint");
const hasStatBlock      = field("hasStatBlock");
// Computed, not a captured reference: a merge can replace draft.sb whole.
const sb                = computed(() => draft.sb);
const siblings          = computed(() =>
  [...draft.sb.special_abilities, ...draft.sb.actions, ...draft.sb.reactions].map((e) => e.name),
);

const conflictLabels = computed(() => {
  const labels: Partial<Record<keyof CompanionDraft, string>> = {
    sourceType: "Source", selectedMonsterId: "Monster", selectedNpcId: "NPC", name: "Name",
    companionType: "Type", ownerMemberId: "Owner", combatReady: "Status", maxHp: "Max HP",
    currentHp: "Current HP", ac: "AC", speed: "Speed (ft)", size: "Size", portraitUrl: "Portrait",
    focalPoint: "Portrait", hasStatBlock: "Stat block", sb: "Stat block",
  };
  return [...new Set(conflicts.value.map((k) => labels[k]).filter((l): l is string => !!l))];
});

const saving            = ref(false);
const deleting          = ref(false);
const saveError         = ref("");
const fileInput         = ref<HTMLInputElement | null>(null);
// SegmentedControl needs a string|number model; combatReady is the boolean
// the payload actually stores, so this is the two-way bridge between them.
const statusValue = computed<"party" | "elsewhere">({
  get: () => combatReady.value ? "party" : "elsewhere",
  set: (v) => { combatReady.value = v === "party"; },
});

// The source combobox both picks and displays, so it offers the scoped list plus
// whatever this companion already points at — otherwise EntityCombobox has no
// option to render the stored id against and the field renders blank.
const monsterOptions = computed<{ id: string; name: string }[]>(() => {
  const pickable = pickableMonsters.value ?? [];
  if (!selectedMonsterId.value || pickable.some((m) => m.id === selectedMonsterId.value)) return pickable;
  const stored = storedMonsters.value.get(selectedMonsterId.value);
  return stored ? [{ id: stored.id, name: stored.name }, ...pickable] : pickable;
});
async function onLoadFromBestiary(monsterId: string) {
  if (!monsterId) return;
  try {
    const { monster } = await fetchResolvedMonster(monsterId);
    applyStatBlockFromMonster(monster.stat_block);
  } catch (e) {
    toast.error(toast.fromError(e, "Could not load that monster."));
  }
}

function applyStatBlockFromMonster(statBlock: MonsterStatBlock) {
  hasStatBlock.value = true;
  Object.assign(sb.value, {
    challenge_rating:   statBlock.challenge_rating,
    hit_points:         statBlock.hit_points,
    speed:              statBlock.speed,
    str: statBlock.str, dex: statBlock.dex, con: statBlock.con,
    int: statBlock.int, wis: statBlock.wis, cha: statBlock.cha,
    skills:             skillsToString(statBlock.skills),
    senses:             statBlock.senses ?? "",
    languages:          statBlock.languages ?? "",
    defenses:           cloneDraftValue(statBlock.defenses),
    special_abilities:  statBlock.special_abilities ? [...statBlock.special_abilities] : [],
    actions:            statBlock.actions ? [...statBlock.actions] : [],
    reactions:          statBlock.reactions ? [...statBlock.reactions] : [],
    // The creature it was made from fights the way it always did, until the form says otherwise.
    tactics:            statBlock.tactics ? cloneDraftValue(statBlock.tactics) : undefined,
  });
}

function buildStatBlock(d: CompanionDraft): MonsterStatBlock | null {
  if (!d.hasStatBlock) return null;
  const sb = d.sb;
  const skillsRecord = skillsToRecord(sb.skills);
  return {
    armor_class:        d.ac,
    hit_points:         sb.hit_points,
    speed:              sb.speed,
    str: sb.str, dex: sb.dex, con: sb.con,
    int: sb.int, wis: sb.wis, cha: sb.cha,
    challenge_rating:   sb.challenge_rating,
    defenses:           sb.defenses,
    ...(Object.keys(skillsRecord).length ? { skills: skillsRecord } : {}),
    ...(sb.senses             ? { senses: sb.senses } : {}),
    ...(sb.languages          ? { languages: sb.languages } : {}),
    ...(sb.special_abilities?.length ? { special_abilities: sb.special_abilities } : {}),
    ...(sb.actions?.length    ? { actions: sb.actions } : {}),
    ...(sb.reactions?.length  ? { reactions: sb.reactions } : {}),
    ...(sb.tactics            ? { tactics: sb.tactics } : {}),
  };
}

/** The stat block as it would be saved now, which is what "Automatic" in the tactics fields is derived from. */
const builtStatBlock = computed(() => buildStatBlock(draft as CompanionDraft));

// The companion row for a draft. Pure: useRecordDraft runs it over the draft and
// over the server copy to find the columns the user changed.
function buildPayload(d: CompanionDraft): Omit<CompanionInsert, "campaign_id"> {
  return {
    name:                  d.name.trim(),
    companion_type:        d.companionType,
    source_type:           d.sourceType,
    source_monster_id:     d.sourceType === "monster" ? d.selectedMonsterId || null : null,
    source_npc_id:         d.sourceType === "npc" ? d.selectedNpcId || null : null,
    owner_party_member_id: d.ownerMemberId || null,
    // A pet never fights; the database refuses a ready pet (#1115).
    combat_ready:          takesPartInCombat({ companion_type: d.companionType }) ? d.combatReady : false,
    max_hp:                d.maxHp,
    current_hp:            d.currentHp,
    ac:                    d.ac,
    speed:                 d.speed,
    size:                  d.size,
    conditions:            d.conditions,
    sort_order:            d.sortOrder,
    portrait_url:          d.portraitUrl,
    portrait_focal_point:  d.focalPoint,
    stat_block:            buildStatBlock(d),
  };
}

function parseHpNum(hpStr: string): number {
  return hitPointsToMax(hpStr, 1);
}
function parseSpeedNum(speedStr: string): number {
  return parseInt(speedStr, 10) || 30;
}

async function onMonsterSelected() {
  if (!selectedMonsterId.value) return;
  let m: Monster;
  try {
    m = (await fetchResolvedMonster(selectedMonsterId.value)).monster;
  } catch (e) {
    toast.error(toast.fromError(e, "Could not load that monster."));
    return;
  }
  name.value      = m.name;
  maxHp.value     = parseHpNum(m.stat_block.hit_points);
  currentHp.value = maxHp.value;
  ac.value        = m.stat_block.armor_class;
  speed.value     = parseSpeedNum(m.stat_block.speed);
  size.value      = m.size;
  applyStatBlockFromMonster(m.stat_block);
  // Auto-fill portrait from monster image if none set yet
  if (!portraitUrl.value && m.image_url) portraitUrl.value = m.image_url;
}

function onNpcSelected() {
  const n = npcOptions.value.find((x) => x.id === selectedNpcId.value);
  if (!n) return;
  name.value = n.name;
  if (n.size) size.value = n.size;
  if (n.stat_block) {
    maxHp.value     = parseHpNum(n.stat_block.hit_points);
    currentHp.value = maxHp.value;
    ac.value        = n.stat_block.armor_class;
    speed.value     = parseSpeedNum(n.stat_block.speed);
  }
  // Auto-fill portrait from NPC portrait and copy focal point
  if (!portraitUrl.value && n.portrait_url) {
    portraitUrl.value = n.portrait_url;
    focalPoint.value  = n.portrait_focal_point ?? null;
  }
}

async function onFileSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const url = await upload(file);
    if (url) {
      portraitUrl.value = url;
      focalPoint.value  = null;
    }
  } finally {
    if (fileInput.value) fileInput.value.value = "";
  }
}

async function save() {
  if (!name.value.trim()) return;
  saving.value    = true;
  saveError.value = "";
  try {
    if (isEdit && props.companion) {
      const changed = changes(buildPayload);
      if (Object.keys(changed).length > 0) {
        await update({ id: props.companion.id, update: changed });
      }
      commit();
    } else {
      await create(buildPayload(draft));
    }
    emit("saved");
  } catch (e: unknown) {
    const msg = e instanceof Error
      ? e.message
      : (e as { message?: string })?.message ?? JSON.stringify(e);
    saveError.value = msg || "Failed to save companion";
  } finally {
    saving.value = false;
  }
}

async function deleteCompanion() {
  if (!props.companion || !(await confirm(`Delete ${props.companion.name}? This cannot be undone.`, {
    title: "Delete companion",
    confirmLabel: "Delete",
    danger: true,
  }))) return;
  deleting.value = true;
  saveError.value = "";
  try {
    await deleteCompanionMutation(props.companion);
    emit("saved");
  } catch (e: unknown) {
    saveError.value = e instanceof Error ? e.message : "Failed to delete companion";
  } finally {
    deleting.value = false;
  }
}
</script>

<style scoped>
@reference "@/assets/main.css";
.sb-input {
  @apply w-full bg-card border border-border rounded px-2 py-1 text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring;
}
</style>
