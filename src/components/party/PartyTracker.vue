<template>
  <div>
    <!-- Error / Loading / Empty -->
    <!-- isError comes first: a session-layer failure must read as "could not load",
         never as an empty roster — that conflation was the original bug, an
         unauthenticated `200 []` rendering as a confident "no party members". -->
    <div v-if="isError" class="rounded-xl border border-destructive/40 p-4 text-center">
      <p class="text-body text-destructive">The party could not be loaded.</p>
      <AppButton class="mt-2" label="Retry" size="sm" variant="destructive" @click="refetch()" />
    </div>

    <ListSkeleton v-else-if="!party && layout === 'rows'" variant="stack" :count="6" />

    <div v-else-if="!party" role="status" class="flex flex-col gap-3">
      <span class="sr-only">Loading…</span>
      <div
        v-for="i in 3"
        :key="i"
        class="flex flex-col overflow-hidden rounded-lg border border-border bg-card md:flex-row"
      >
        <div class="flex shrink-0 flex-col md:w-44 md:border-r md:border-border">
          <SkeletonBlock class="h-31.25 w-full rounded-none" />
          <div class="flex flex-col gap-1.5 px-3 py-2.5">
            <SkeletonBlock class="h-4 w-2/3" />
            <SkeletonBlock class="h-3 w-1/2" />
          </div>
        </div>
        <div class="flex flex-1 flex-col justify-center gap-3 p-3">
          <SkeletonBlock class="h-4 w-1/3" />
          <SkeletonBlock class="h-3 w-full" />
          <SkeletonBlock class="h-3 w-4/5" />
        </div>
      </div>
    </div>

    <EmptyState
      v-else-if="party.length === 0"
      title="No heroes in your party"
      description="Add your players' characters to track their HP, initiative, and passive skills."
    >
      <template #icon><IconNavParty class="h-16 w-16" /></template>
      <template #action>
        <AppButton to="/party/new" variant="primary" size="lg" label="Add first hero" />
      </template>
    </EmptyState>

    <!-- The roster: compact rows or full cards -->
    <div v-else class="flex flex-col" :class="layout === 'rows' ? 'gap-2' : 'gap-3'">
      <!-- Rests and experience for the party, ticked from the picked heroes -->
      <PartyBar :selected-ids="selectedMembers.map((m) => m.id)" />
      <div class="flex flex-wrap items-center gap-2">
        <AppButton
          variant="subtle"
          size="sm"
          label="Select"
          :active="selection.selecting.value"
          :aria-pressed="selection.selecting.value"
          @click="toggleSelecting"
        />
        <AppButton
          v-if="selection.selecting.value"
          variant="ghost"
          size="sm"
          label="Select all"
          @click="selection.selectAll(sortedMembers.map((m) => m.id))"
        />
        <!-- DM awareness rolls (only when the rule is on): use every character's waiting roll at once -->
        <div v-if="awarenessOn" class="ml-auto">
          <UseAllAwarenessButton />
        </div>
      </div>
      <GroupActionBar
        v-if="selection.selecting.value"
        :targets="selectedMembers"
        :busy="group.busy.value"
        :disabled-reason="testRun.active() ? 'A test run is on. Nothing is written to sheets.' : undefined"
        @damage="group.damage(selectedMembers, $event)"
        @heal="group.heal(selectedMembers, $event)"
        @condition="group.condition(selectedMembers, $event)"
        @clear="selection.clear()"
        @stop="selection.stop()"
      />

      <template v-if="layout === 'rows'">
        <PartyCompactRow
          v-for="member in sortedMembers"
          :key="member.id"
          :member="member"
          :selectable="selection.selecting.value"
          :selected="selection.isSelected(member.id)"
          @toggle-select="selection.toggle(member.id)"
        />
      </template>
      <template v-else>
        <PartyTrackerRow
          v-for="member in sortedMembers"
          :key="member.id"
          :member="member"
          :location-name-map="locationNameMap"
          :species-name="speciesNameOf(member)"
          :class-label="memberClassLabel(member.id)"
          :level-display="member.level"
          :companions="companionsFor(member.id)"
          :dm-shared-journal="dmSharedEntriesFor(member.id)"
          :dm-player-name="dmPlayerNameFor(member.id)"
          :caretaker-name="caretakerNameOf(member.id)"
          :selectable="selection.selecting.value"
          :selected="selection.isSelected(member.id)"
          @toggle-select="selection.toggle(member.id)"
          @open-companion-form="openCompanionForm"
          @delete-companion="deleteCompanion"
        />
      </template>
    </div>

    <!-- Unowned companions section -->
    <div v-if="unownedCompanions.length" class="mt-4 rounded-lg border border-border bg-card overflow-hidden">
      <div class="flex items-center justify-between px-4 py-2 border-b border-border bg-muted/20">
        <span class="text-label-lg font-semibold text-muted-foreground">Unassigned Companions</span>
        <AppButton variant="link" size="inline-xs" label="+ Add" @click="openCompanionForm(null)" />
      </div>
      <div class="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <CompanionCard
          v-for="comp in unownedCompanions"
          :key="comp.id"
          :companion="comp"
          :source-name="companionSourceName(comp)"
          :source-link="companionSourceLink(comp)"
          @edit="openCompanionForm($event)"
          @delete="deleteCompanion($event)"
        />
      </div>
    </div>

    <PartyPacks :party="party ?? []" />

    <!-- Companion form modal -->
    <CompanionForm
      v-if="companionFormOpen"
      :companion="editingCompanion ?? undefined"
      :party-members="party ?? []"
      :default-owner-id="companionOwnerId"
      @saved="companionFormOpen = false"
      @cancel="companionFormOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
const { confirm } = useConfirm();
import { ref, computed, watch } from "vue";
import { useBulkSelection } from "@/composables/useBulkSelection";
import { usePartyGroupActions } from "@/composables/party/usePartyGroupActions";
import { useTestRun } from "@/composables/encounters/useTestRun";
import GroupActionBar from "./GroupActionBar.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useCompanions, useDeleteCompanion } from "@/composables/encounters/useCompanions";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useSpeaker } from "@/composables/party/useSpeaker";
import { useDmAllSharedJournalEntries } from "@/composables/notes/usePlayerJournal";
import type { PlayerJournalEntry } from "@/composables/notes/usePlayerJournal";
import { useMemberClassLabels } from "@/composables/party/useMemberClassLabels";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { useNpcs } from "@/composables/npcs/useNpcs";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconNavParty } from "@/lib/icons";
import CompanionCard from "./CompanionCard.vue";
import CompanionForm from "./CompanionForm.vue";
import PartyTrackerRow from "./PartyTrackerRow.vue";
import PartyCompactRow from "./PartyCompactRow.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import type { ListLayout } from "@/composables/useListLayout";
import PartyPacks from "./PartyPacks.vue";
import { useAwarenessRolls } from "@/composables/party/useAwarenessRolls";
import UseAllAwarenessButton from "./UseAllAwarenessButton.vue";
import PartyBar from "./PartyBar.vue";
import { useSpeciesNames } from "@/composables/rules/useSpecies";
import type { Companion } from "@/types/companion.types";
// "rows" is the compact one-line-per-hero view, "grid" the full cards.
const { layout = "grid" } = defineProps<{ layout?: ListLayout }>();
const { data: party, isError, refetch } = useActiveParty();
// Who is playing a character handed over for the session (#1059).
const { caretakerNameOf } = useSpeaker();
const { enabled: awarenessOn } = useAwarenessRolls();
const { data: allLocations } = useAllLocations();
const locationNameMap = computed(() => {
  const m = new Map<string, string>();
  for (const l of allLocations.value ?? []) m.set(l.id, l.name);
  return m;
});

// A character with no class rows is classless: no label, and its own level.
const { labelOf: memberClassLabel } = useMemberClassLabels(() => party.value ?? []);

// One species lookup for the whole party; each row gets its resolved name.
const speciesNameOf = useSpeciesNames(() => party.value ?? []);

const sortedMembers = computed(() => {
  const members = party.value ?? [];
  const allHaveInit = members.length > 0 && members.every((m) => m.current_initiative !== null);
  if (allHaveInit) {
    return [...members].sort((a, b) => (b.current_initiative ?? 0) - (a.current_initiative ?? 0));
  }
  return [...members].sort((a, b) => a.sort_order - b.sort_order);
});

// Picking heroes for a group action. A hero who leaves the roster leaves the selection with them.
const selection = useBulkSelection();
const selectedMembers = computed(() => sortedMembers.value.filter((m) => selection.isSelected(m.id)));
watch(sortedMembers, (members) => selection.pruneTo(members.map((m) => m.id)));
const group = usePartyGroupActions();
const testRun = useTestRun();

function toggleSelecting() {
  if (selection.selecting.value) selection.stop();
  else selection.selecting.value = true;
}

// DM journal access
const { data: campaignMembers } = useCampaignMembers();
const { data: dmSharedJournal } = useDmAllSharedJournalEntries();

const partyMemberUserIdMap = computed(() => {
  const m = new Map<string, string>(); // party_member_id → user_id
  for (const cm of campaignMembers.value ?? []) {
    if (cm.party_member_id) m.set(cm.party_member_id, cm.user_id);
  }
  return m;
});

const journalByUserId = computed(() => {
  const m = new Map<string, PlayerJournalEntry[]>();
  for (const entry of dmSharedJournal.value ?? []) {
    const list = m.get(entry.user_id) ?? [];
    list.push(entry);
    m.set(entry.user_id, list);
  }
  return m;
});

function dmSharedEntriesFor(memberId: string): PlayerJournalEntry[] {
  const userId = partyMemberUserIdMap.value.get(memberId);
  return userId ? (journalByUserId.value.get(userId) ?? []) : [];
}

function dmPlayerNameFor(memberId: string): string {
  const userId = partyMemberUserIdMap.value.get(memberId);
  if (!userId) return "";
  return (campaignMembers.value ?? []).find((cm) => cm.user_id === userId)?.display_name ?? "";
}

// Companions
const { data: companions } = useCompanions();
// companionSourceName() resolves a companion's stored source_monster_id, so a
// monster later scoped to another campaign must still be found here: by id, unscoped.
const { data: companionMonsters } = useMonstersByIds(() =>
  (companions.value ?? []).map((c) => c.source_monster_id),
);
const { data: allNpcs } = useNpcs();
const { mutateAsync: deleteComp } = useDeleteCompanion();

const companionFormOpen = ref(false);
const editingCompanion = ref<Companion | null>(null);
const companionOwnerId = ref<string | null>(null);

function companionsFor(memberId: string): Companion[] {
  return (companions.value ?? []).filter((c) => c.owner_party_member_id === memberId);
}

// A companion whose owner has left the active roster (fallen, retired) keeps its
// stored owner but is shown here, so it never vanishes from the tracker.
const unownedCompanions = computed(() => {
  const owners = new Set((party.value ?? []).map((m) => m.id));
  return (companions.value ?? []).filter(
    (c) => !c.owner_party_member_id || (party.value !== undefined && !owners.has(c.owner_party_member_id)),
  );
});

function companionSourceName(c: Companion): string {
  if (c.source_type === "monster" && c.source_monster_id) {
    return companionMonsters.value.get(c.source_monster_id)?.name ?? "";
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

function openCompanionForm(companion: Companion | null, ownerId?: string) {
  editingCompanion.value = companion;
  companionOwnerId.value = ownerId ?? null;
  companionFormOpen.value = true;
}

async function deleteCompanion(companion: Companion) {
  if (!await confirm(`Remove "${companion.name || "this companion"}"?`)) return;
  await deleteComp(companion);
}

defineExpose({ openCompanionForm });
</script>
