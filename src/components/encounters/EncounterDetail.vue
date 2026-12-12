<template>
  <div>
    <AppButton to="/encounters" variant="ghost" size="inline" :icon="IconChevronLeft" label="All Encounters" />

    <header class="mt-2 mb-6 flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-48 flex-1">
        <p class="text-eyebrow text-muted-foreground">{{ props.encounter ? "Encounter" : "New encounter" }}</p>
        <h1>
          <AppInput
            v-model="form.name"
            tone="underline"
            size="heading"
            aria-label="Encounter name"
            placeholder="Name your encounter…"
          />
        </h1>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="thisIsUnderway"
          class="inline-flex items-center gap-1.5 rounded-md border border-tone-success/30 bg-tone-success/15 px-2.5 py-1.5 text-label-lg font-semibold text-ink-success animate-pulse"
        >
          ● In Progress
        </span>

        <template v-if="autosave">
          <AutosaveStatus
            :status="autosave.status.value"
            :error="autosave.saveError.value"
            paused-label="Name the encounter to save"
          />
          <AppButton size="md" variant="subtle" label="Done" @click="onDone" />
        </template>
        <AppButton
          v-else
          size="md"
          variant="outline"
          :loading="isCreating"
          label="Create encounter"
          @click="handleCreate"
        />

        <template v-if="thisIsUnderway">
          <AppButton size="md" variant="outline" :icon="IconReset" label="Restart" @click="handleRestart" />
          <AppButton size="md" variant="destructive" :icon="IconStop" label="Stop" @click="handleStop" />
          <AppButton variant="primary" size="md" :icon="IconPlay" label="Resume" @click="handleResume" />
        </template>
        <StartFightButton
          v-else-if="!props.encounter?.is_finished"
          :encounter-id="props.encounter?.id ?? ''"
          :encounter-name="form.name"
          size="md"
          :prepare="save"
        />

        <OverflowMenu
          v-if="props.encounter"
          label="More encounter actions"
          :items="menuItems"
          @select="onMenu"
        />
      </div>
    </header>

    <DraftConflictNotice class="mb-4" :fields="conflictLabels" :on-discard="reset" />

    <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21.25rem]">
      <EncounterCombatants
        v-model:combatants="form.combatants"
        :factions="form.factions"
        :monsters="monsters"
        :pickable-monsters="pickableMonsters"
        :npcs="npcs ?? []"
        :excluded-monster-ids="excludedMonsterIds"
        :difficulty="difficulty"
        @hide-monster="toggleHideMonster"
      >
        <template #party>
          <EncounterPartyLine
            :party="party"
            :party-loading="partyLoading"
            :companions="fieldableCompanions"
            :party-member-ids="form.party_member_ids"
            :companion-ids="form.companion_ids"
            :party-member-factions="form.party_member_factions"
            :factions="form.factions"
            @toggle-party-member="togglePartyMember"
            @toggle-companion="toggleCompanion"
            @set-member-faction="setMemberFaction"
          />
        </template>
      </EncounterCombatants>

      <aside class="flex flex-col gap-3">
        <EncounterFold title="Details" :summary="detailsSummary">
          <EncounterMetadata
            :description="form.description"
            :location-id="form.location_id"
            :all-locations="allLocations ?? []"
            @update:description="form.description = $event"
            @update:location-id="form.location_id = $event"
          />
          <EncounterLinkedQuests :quests="linkedQuests ?? []" />
          <EntityCalendarSection
            entity-type="encounter"
            :entity-id="props.encounter?.id ?? null"
            :entity-name="form.name || 'Untitled Encounter'"
            compact
          />
        </EncounterFold>

        <EncounterFold title="Difficulty" :summary="form.combatants.length ? difficulty.label : null">
          <EncounterDifficulty
            bare
            :difficulty="difficulty"
            :threshold-tiers="thresholdTiers"
            :enemy-entries="enemyEntries"
          />
        </EncounterFold>

        <EncounterFold title="Battlefield" :summary="battlefieldSummary">
          <EncounterBattlefieldSetup
            :location-id="form.location_id"
            :combatants="form.combatants"
            :factions="form.factions"
            :monsters="monsters"
            :npcs="npcs ?? []"
            @update:combatants="form.combatants = $event"
          />
        </EncounterFold>

        <EncounterFold title="Events" :summary="countSummary(form.events.length)">
          <EncounterEvents
            v-model:events="form.events"
            :combatants="form.combatants"
            :monsters="monsters"
            :pickable-monsters="pickableMonsters ?? []"
            :npcs="npcs ?? []"
            :factions="form.factions"
          />
        </EncounterFold>

        <EncounterFold title="Traps" :summary="countSummary(form.trapRefs.length)">
          <EncounterTraps
            :trap-ids="form.trapRefs"
            :all-traps="allTraps"
            :pickable-traps="pickableTraps ?? []"
            @update:trap-ids="form.trapRefs = $event"
          />
        </EncounterFold>

        <EncounterFold title="Loot" :summary="countSummary(form.item_ids.length + form.reward_currency_pools.length)">
          <EncounterLoot
            :item-ids="form.item_ids"
            :all-items="allItems ?? []"
            :stored-items="storedItems"
            :currency-pools="form.reward_currency_pools"
            @update:item-ids="form.item_ids = $event"
            @update:currency-pools="form.reward_currency_pools = $event"
            @drop-pool="handleDropLootPool($event)"
            @drop-item="handleDropLootItem($event.item, $event.qty)"
          />
        </EncounterFold>

        <EncounterFold title="Battle music" :summary="form.audio_theme || null">
          <div class="flex flex-col gap-1.5">
            <ThemeInput v-model="form.audio_theme" :suggestions="audioThemeOptions" placeholder="battle, boss…" />
            <p class="text-caption text-muted-foreground italic">
              Starting combat asks the soundboard for a music playlist tagged with this theme.
              Tag several and each fight picks one at random. Nothing matching means the audio is left alone.
            </p>
          </div>
        </EncounterFold>

        <EncounterFold title="Lair and legendary" :summary="form.lair_enabled ? 'Lair actions' : null">
          <EncounterBossMechanics
            :lair-enabled="form.lair_enabled"
            :lair-owner-def-id="form.lair_owner_def_id"
            :lair-owner-options="lairOwnerOptions"
            @update:lair-enabled="form.lair_enabled = $event"
            @update:lair-owner-def-id="form.lair_owner_def_id = $event"
          />
        </EncounterFold>

        <EncounterFold title="Factions" :summary="factionsSummary">
          <EncounterFactions v-model:factions="form.factions" />
        </EncounterFold>
      </aside>
    </div>
  </div>

  <PaywallModal v-model="showPaywall" resource="encounters" />
</template>

<script setup lang="ts">
import { useConfirm } from "@/composables/useConfirm";
const { confirm } = useConfirm();
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconChevronLeft, IconPlay, IconReset, IconStop } from '@/lib/icons';
import { useMonsterIndex } from "@/composables/monsters/useMonsterIndex";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { encounterMonsterIds } from "@/lib/encounters/monsterIds";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useEncounterDifficulty } from "@/composables/encounters/useEncounterDifficulty";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { useTrapIndex, useTrapResolver } from "@/composables/dungeon-features/useTraps";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useSounds } from "@/composables/soundboard/useSounds";
import { usePlaylists } from "@/composables/soundboard/useSoundboardPlaylists";
import { collectThemes } from "@/lib/audio/audioThemes";
import { useDeleteEncounter } from "@/composables/encounters/useEncounters";
import { useEncounterEditor } from "@/composables/encounters/useEncounterEditor";
import { useEntityCalendarEvents } from "@/composables/calendar/useCalendarEvents";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useQuestsForEncounter } from "@/composables/quests/useQuests";
import { useUpdateCampaign } from "@/composables/campaign/useCampaigns";
import { useCampaignStore } from "@/stores/campaign";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useDropItem } from "@/composables/campaign/useLootDropChoice";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { abandonFight } from "@/composables/encounters/abandonFight";
import { useToast } from "@/composables/useToast";
import { failureLine } from "@/lib/encounters/fightWire";
import type { Encounter } from "@/types/encounter.types";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import DraftConflictNotice from "@/components/common/feedback/DraftConflictNotice.vue";
import type { RewardCurrencyPool } from "@/types/quest.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AutosaveStatus from "@/components/common/feedback/AutosaveStatus.vue";
import OverflowMenu, { type OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import EncounterFold from "@/components/encounters/EncounterFold.vue";
import EncounterPartyLine from "@/components/encounters/EncounterPartyLine.vue";
import EntityCalendarSection from "@/components/calendar/EntityCalendarSection.vue";
import EncounterMetadata from "@/components/encounters/EncounterMetadata.vue";
import EncounterCombatants from "@/components/encounters/EncounterCombatants.vue";
import EncounterBattlefieldSetup from "@/components/encounters/EncounterBattlefieldSetup.vue";
import EncounterDifficulty from "@/components/encounters/EncounterDifficulty.vue";
import EncounterEvents from "@/components/encounters/EncounterEvents.vue";
import EncounterFactions from "@/components/encounters/EncounterFactions.vue";
import EncounterLoot from "@/components/encounters/EncounterLoot.vue";
import EncounterTraps from "@/components/encounters/EncounterTraps.vue";
import EncounterBossMechanics from "@/components/encounters/EncounterBossMechanics.vue";
import ThemeInput from "@/components/common/controls/ThemeInput.vue";
import EncounterLinkedQuests from "@/components/encounters/EncounterLinkedQuests.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";

const deleting = ref(false);

const props = defineProps<{
  encounter: Encounter | null;
}>();

const router = useRouter();
const route  = useRoute();

const campaign = useCampaignStore();
// Two reads per entity, deliberately not one: `monsters`/`allTraps` resolve
// combatants and trap refs the encounter already stores, which must survive
// even after the DM rescopes them to another campaign (#597) — so those are
// read by id with no scope filter. `pickableMonsters`/`pickableTraps` back the
// "add new" search panels, which should only ever offer this campaign's own
// creatures, and are the slim index.
const { data: pickableMonsters } = useMonsterIndex();

const { data: party, isLoading: partyLoading } = useActiveParty();
const { data: companions } = useCompanions();
// A pet is never offered for an encounter: it ignores combat (#1115).
// Undefined until the companions have loaded, so the auto-select below waits for them.
const fieldableCompanions = computed(() => companions.value?.filter(takesPartInCombat));
const { data: npcs } = useNpcs();
const { data: allItems } = useItemIndex();
const { data: pickableTraps } = useTrapIndex();
const { sendCurrencyDrop } = useCampaignMessages();
const { dropItem } = useDropItem();
const { reportChatFailure } = useChatSendFailure();
const { data: allLocations } = useAllLocations();
const { data: linkedQuests } = useQuestsForEncounter(
  computed(() => props.encounter?.id ?? ""),
);
const { mutateAsync: updateCampaign } = useUpdateCampaign();

const excludedMonsterIds = computed(
  () => new Set(campaign.activeCampaign?.excluded_monster_ids ?? []),
);

async function toggleHideMonster(monsterId: string) {
  const cid = campaign.activeCampaignId;
  if (!cid || !campaign.activeCampaign) return;
  const current = campaign.activeCampaign.excluded_monster_ids ?? [];
  const next = current.includes(monsterId)
    ? current.filter((id) => id !== monsterId)
    : [...current, monsterId];
  await updateCampaign({ id: cid, update: { excluded_monster_ids: next } });
  campaign.activeCampaign = {
    ...campaign.activeCampaign,
    excluded_monster_ids: next,
  };
}

const deleteEncounter = useDeleteEncounter();

const { isEncounterUnderway } = useRunningEncounters();
const toast = useToast();

const thisIsUnderway = computed(
  () => !!props.encounter && isEncounterUnderway(props.encounter.id),
);
// The draft, and how it is saved: existing encounters save themselves.
const { form, conflictLabels, reset, autosave, save, isCreating, showPaywall, updateMutation } =
  useEncounterEditor(() => props.encounter);

// The monsters this encounter stores (combatants, and companions' source
// monsters for difficulty), read by id. Art is merged for the battlefield tokens.
const { data: monsterMap } = useMonstersByIds(
  () =>
    encounterMonsterIds(
      form.combatants,
      (companions.value ?? []).filter((c) => form.companion_ids.includes(c.id)),
    ),
  { withArt: true },
);
const monsters = computed(() => [...monsterMap.value.values()]);

// Loot ids may be library ids from a book the campaign has since disabled; the
// picker (allItems) respects enablement, the stored references must not.
const { items: storedItems } = useStoredItemRefs(() => form.item_ids);

/** Combatants eligible as lair owners — any monster/NPC slot in this encounter.
 *  Shows an indicator next to entries whose stat block already has lair_actions. */
const lairOwnerOptions = computed(() => {
  return form.combatants.map((c) => {
    const monster = c.monster_id ? monsters.value.find((m) => m.id === c.monster_id) : null;
    const npc = c.npc_id ? (npcs.value ?? []).find((n) => n.id === c.npc_id) : null;
    const hasLairActions = !!(monster?.stat_block?.lair_actions?.length);
    const baseName = c.custom_name ?? monster?.name ?? npc?.name ?? "Combatant";
    return {
      id: c.id,
      name: hasLairActions ? `★ ${baseName}` : baseName,
    };
  });
});

// Theme suggestions come from what the DM has already labelled, but the field
// stays free text: labelling the encounter before building the playlist is a
// perfectly reasonable order to work in.
const { data: themePlaylists } = usePlaylists();
const { data: themeSounds } = useSounds();
const audioThemeOptions = computed(() =>
  collectThemes(
    themePlaylists.value === undefined ? [] : themePlaylists.value,
    themeSounds.value === undefined ? [] : themeSounds.value,
  ),
);

// For new encounters, auto-select all party members once the party data loads
if (!props.encounter) {
  // Fills only from a resolved roster (party AND memorials loaded): an unresolved
  // one is undefined, so the fallen can never be seeded in the loading window.
  let partyFilled = false;
  watch(
    party,
    (members) => {
      if (!members || partyFilled) return;
      partyFilled = true;
      if (members.length && !form.party_member_ids.length) {
        form.party_member_ids = members.map((m) => m.id);
      }
    },
    { immediate: true },
  );

  // Same auto-select for companions: a new encounter starts with the whole
  // party (companions included) and the DM benches anyone that shouldn't join.
  // Like the party above it fills once, from loaded data: `once` would spend
  // itself on the immediate call while the companions were still loading.
  let companionsFilled = false;
  watch(
    fieldableCompanions,
    (comps) => {
      if (!comps || companionsFilled) return;
      companionsFilled = true;
      if (comps.length && !form.companion_ids.length) {
        form.companion_ids = comps.map((c) => c.id);
      }
    },
    { immediate: true },
  );
}

// Party member selection
function togglePartyMember(memberId: string) {
  const idx = form.party_member_ids.indexOf(memberId);
  if (idx >= 0) form.party_member_ids.splice(idx, 1);
  else form.party_member_ids.push(memberId);
}

function setMemberFaction(memberId: string, factionId: string) {
  form.party_member_factions[memberId] = factionId;
}

function toggleCompanion(companionId: string) {
  const idx = form.companion_ids.indexOf(companionId);
  if (idx >= 0) form.companion_ids.splice(idx, 1);
  else form.companion_ids.push(companionId);
}

// Resolves the traps the form holds (a stored one or one just picked), library and
// own alike; only those library rows are read. After `form`, which its ids come from.
const { byId: trapsById } = useTrapResolver(
  () => ({ includeAllScopes: true }),
  () => form.trapRefs,
);
const allTraps = computed(() => [...trapsById.value.values()]);

// Difficulty calculation (delegated to composable)
const { difficulty, thresholdTiers, enemyEntries } = useEncounterDifficulty({
  combatants: computed(() => form.combatants),
  factions: computed(() => form.factions),
  partyMemberIds: computed(() => form.party_member_ids),
  companionIds: computed(() => form.companion_ids),
  trapIds: computed(() => form.trapRefs),
  monsters,
  npcs: computed(() => npcs.value ?? []),
  party,
  companions,
  allTraps,
});

// What each folded section says while closed.
const countSummary = (n: number) => (n > 0 ? String(n) : null);
const { data: calendarPins } = useEntityCalendarEvents(
  computed(() => "encounter" as const),
  computed(() => props.encounter?.id ?? null),
);
const detailsSummary = computed(() => {
  const parts = [
    allLocations.value?.find((l) => l.id === form.location_id)?.name,
    form.description ? "described" : null,
    linkedQuests.value?.length ? `${linkedQuests.value.length} quest${linkedQuests.value.length === 1 ? "" : "s"}` : null,
    calendarPins.value?.length ? `${calendarPins.value.length} date${calendarPins.value.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
});
const battlefieldSummary = computed(() => {
  const placed = form.combatants.reduce(
    (sum, c) => sum + (c.starting_positions?.slice(0, c.count).filter(Boolean).length ?? 0),
    0,
  );
  return placed > 0 ? `${placed} placed` : null;
});
const factionsSummary = computed(() => {
  const custom = form.factions.filter((f) => !DEFAULT_FACTIONS.some((d) => d.id === f.id)).length;
  return custom > 0 ? `${custom} custom` : null;
});

// Actions
const menuItems = computed<OverflowMenuEntry[]>(() => [
  {
    key: "finished",
    label: props.encounter?.is_finished ? "Reopen" : "Mark Done",
    disabled: updateMutation.isPending.value,
  },
  { key: "delete", label: "Delete", danger: true, disabled: deleting.value },
]);

function onMenu(key: string) {
  if (key === "finished") void toggleFinished();
  else if (key === "delete") void handleDelete();
}

/** The first save of a new encounter lands on the list; Start fight takes its own way to the runner. */
async function handleCreate() {
  if (await save()) router.push("/encounters");
}

/** Back to the sheet once every edit has been written. */
async function onDone() {
  if (autosave && !(await save())) {
    const reason = autosave.status.value === "paused"
      ? "An encounter needs a name before its edits can be saved."
      : "The last save failed.";
    const leave = await confirm(`${reason} Leave anyway and lose your unsaved edits?`, {
      title: "Unsaved edits",
      confirmLabel: "Leave",
    });
    if (!leave) return;
    await autosave.hold();
  }
  const { edit: _edit, ...rest } = route.query;
  router.push({ query: rest });
}

// Running another encounter needs nothing of its own: the campaign shows one fight to its players, and sharing the
// new one stops the other (the server does it), so the old one is not touched from here.
async function handleResume() {
  const id = await save();
  if (id) router.push(`/encounters/${id}/run`);
}

async function handleStop() {
  if (!(await confirm("Stop this encounter? Party stats will NOT be updated.")))
    return;
  if (!props.encounter) return;
  try {
    await abandonFight(props.encounter.id);
  } catch (error) {
    toast.error(failureLine("Couldn't stop the encounter.", error));
  }
}

async function handleRestart() {
  if (!props.encounter) return;
  if (!(await confirm("Restart this encounter from scratch?"))) return;
  if (!(await save())) return;
  try {
    await abandonFight(props.encounter.id);
  } catch (error) {
    toast.error(failureLine("Couldn't restart the encounter.", error));
    return;
  }
  router.push(`/encounters/${props.encounter.id}/run`);
}

async function toggleFinished() {
  if (!props.encounter) return;
  await updateMutation.mutateAsync({
    id: props.encounter.id,
    update: { is_finished: !props.encounter.is_finished },
  });
}

async function handleDropLootPool(pool: RewardCurrencyPool) {
  try {
    await sendCurrencyDrop(pool.coins, pool.label || undefined);
  } catch (e) {
    reportChatFailure(e, "drop the coins to the chat");
  }
}

async function handleDropLootItem(
  item: import("@/types/item.types").Item,
  qty: number,
) {
  // Post first, remove after: a failed post must not drop the item from the encounter's loot.
  try {
    // False: the DM cancelled the Need or Greed prompt; the item stays in the loot.
    if (!(await dropItem(item.name, item.id, qty, item.rarity ?? null))) return;
  } catch (e) {
    reportChatFailure(e, "drop the item to the chat");
    return;
  }
  removeAllOfItem(item.id);
  // At once, not on the debounce: the item is already in the chat. A new encounter has no row to write yet.
  if (autosave) await save();
}

function removeAllOfItem(id: string) {
  form.item_ids = form.item_ids.filter((i) => i !== id);
}

async function handleDelete() {
  if (!props.encounter) return;
  if (deleting.value) return;
  if (
    !(await confirm(
      `Delete encounter "${props.encounter.name}"? This cannot be undone.`,
    ))
  )
    return;
  deleting.value = true;
  // Nothing pending may land on a row being deleted.
  await autosave?.hold();
  try {
    await deleteEncounter.mutateAsync(props.encounter.id);
    router.push("/encounters");
  } catch {
    autosave?.release();
    // failure is surfaced to the user by the mutation's onError toast
  } finally {
    deleting.value = false;
  }
}
</script>
