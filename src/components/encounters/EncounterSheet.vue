<template>
  <div class="flex flex-col gap-6">
    <!-- Top action bar -->
    <!-- @container/header: "narrow" is this bar's own width (a phone, or a laptop with the side dock open), not the screen's.
         On a narrow bar the rare actions fold into one menu instead of wrapping the row. -->
    <div class="@container/header flex flex-wrap items-center gap-2">
      <AppButton
        to="/encounters"
        variant="ghost"
        size="inline"
        :icon="IconChevronLeft"
        label="All Encounters"
      />

      <div class="ml-auto flex flex-wrap items-center gap-2">
        <span
          v-if="thisIsUnderway"
          class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-tone-success/15 border border-tone-success/30 text-label-lg font-semibold text-ink-success animate-pulse"
        >● In Progress</span>

        <!-- Difficulty badge -->
        <span
          class="inline-flex items-center px-2.5 py-1.5 rounded-md text-label-lg font-semibold text-white"
          :style="{ backgroundColor: difficultyColor }"
        >{{ difficulty.label }}</span>

        <div class="hidden items-center gap-2 @3xl/header:contents">
        <AppButton
          v-if="offers('encounters')"
          size="md"
          variant="outline"
          :icon="IconLightbulb"
          label="Advise on difficulty"
          data-testid="encounter-advise"
          @click="openAdvisor"
        />

        <AppButton
          size="md"
          :variant="encounter.is_finished ? 'subtle' : 'tinted'"
          :tone="encounter.is_finished ? undefined : 'primary'"
          :emphasis="encounter.is_finished ? undefined : 'outline'"
          :icon="IconCheckDouble"
          :label="encounter.is_finished ? 'Reopen' : 'Mark Done'"
          @click="toggleFinished"
        />

        <AppButton
          size="md"
          variant="destructive"
          :disabled="deleteEncounter.isPending.value"
          :icon="IconClose"
          label="Delete"
          @click="handleDelete"
        />

        </div>

        <AppButton
          variant="primary"
          size="md"
          :icon="IconEdit"
          label="Edit"
          collapse-label-on-mobile
          collapse-below="header"
          @click="router.push({ query: { ...route.query, edit: 'true' } })"
        />

        <!-- A fight under way -->
        <template v-if="thisIsUnderway">
          <div class="hidden @3xl/header:contents">
          <AppButton
            size="md"
            variant="outline"
            :icon="IconReset"
            label="Restart"
            @click="handleRestart"
          />
          </div>
          <AppButton
            size="md"
            variant="destructive"
            :icon="IconStop"
            label="Stop"
            collapse-label-on-mobile
            collapse-below="header"
            @click="handleStop"
          />
          <AppButton
            variant="primary"
            size="md"
            :icon="IconPlay"
            label="Resume"
            @click="openRunner"
          />
        </template>

        <StartFightButton
          v-else-if="!encounter.is_finished"
          :encounter-id="encounter.id"
          :encounter-name="encounter.name"
          size="md"
        />

        <div class="@3xl/header:hidden">
          <OverflowMenu
            label="More encounter actions"
            :items="menuItems"
            data-testid="encounter-sheet-menu"
            @select="onMenu"
          />
        </div>
      </div>
    </div>

    <!-- Header + description -->
    <div class="flex flex-col gap-2">
      <h1 class="text-title font-bold text-foreground leading-tight">{{ encounter.name }}</h1>
      <div v-if="encounterLocation" class="flex items-center gap-2">
        <IconLocation class="h-3.5 w-3.5 text-muted-foreground" />
        <RouterLink
          :to="placeRoute(encounterLocation.id)"
          class="text-body text-muted-foreground hover:text-foreground transition-colors"
        >{{ encounterLocation.name }}</RouterLink>
      </div>
      <div v-if="hasDescription" class="mt-2">
        <RichTextViewer :content="encounter.description" />
      </div>
    </div>

    <!-- Linked Quests -->
    <section v-if="linkedQuests?.length" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Part of Quest
        <span class="font-fell font-normal text-muted-foreground">({{ linkedQuests.length }})</span>
      </h2>
      <div class="flex flex-wrap gap-2">
        <RouterLink
          v-for="q in linkedQuests"
          :key="q.id"
          :to="`/quests/${q.id}`"
          class="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 hover:border-primary/50 transition-colors"
        >
          <IconScrollText class="h-3.5 w-3.5 text-muted-foreground" />
          <span class="text-caption text-foreground truncate max-w-64">{{ q.title }}</span>
        </RouterLink>
      </div>
    </section>

    <!-- Factions -->
    <section v-if="encounter.factions?.length" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Factions
        <span class="font-fell font-normal text-muted-foreground">({{ encounter.factions.length }})</span>
      </h2>
      <div class="flex flex-wrap gap-2">
        <span
          v-for="f in encounter.factions"
          :key="f.id"
          class="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5"
        >
          <span
            class="h-2 w-2 rounded-full shrink-0"
            :style="{ backgroundColor: f.color ?? '#64748b' }"
          />
          <span class="text-caption text-foreground">{{ f.name }}</span>
        </span>
      </div>
    </section>

    <!-- Party + companions -->
    <section v-if="partyRoster.length" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Party
        <span class="font-fell font-normal text-muted-foreground">({{ partyRoster.length }})</span>
      </h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <RouterLink
          v-for="m in partyRoster"
          :key="m.key"
          :to="m.route"
          class="group flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 hover:border-primary/50 transition-colors"
        >
          <IconUserRound class="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <div class="flex-1 min-w-0">
            <p class="text-caption font-semibold text-foreground truncate">{{ m.name }}</p>
            <p v-if="m.factionName" class="text-caption-sm text-muted-foreground italic truncate">
              {{ m.factionName }}
            </p>
          </div>
        </RouterLink>
      </div>
    </section>

    <!-- Combatants -->
    <section v-if="encounter.combatants?.length" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Combatants
        <span class="font-fell font-normal text-muted-foreground">({{ totalMonsters }})</span>
      </h2>
      <div class="flex flex-col gap-1">
        <RouterLink
          v-for="c in combatantRows"
          :key="c.id"
          :to="c.route ?? '/monsters'"
          class="group flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2 hover:border-primary/50 transition-colors"
        >
          <IconMonster class="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span class="text-heading-sm font-bold text-primary shrink-0 w-8 text-right">{{ c.count }}×</span>
          <span class="flex-1 text-body text-foreground truncate">{{ c.name }}</span>
          <span
            v-if="c.factionName"
            class="text-label text-muted-foreground"
          >{{ c.factionName }}</span>
          <TagChip v-if="c.cr">CR {{ c.cr }}</TagChip>
        </RouterLink>
      </div>
    </section>

    <!-- Difficulty Analysis -->
    <EncounterDifficulty
      :difficulty="difficulty"
      :threshold-tiers="thresholdTiers"
      :enemy-entries="enemyEntries"
    />

    <!-- Loot -->
    <section v-if="hasLoot" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">Loot</h2>
      <div v-if="coinSummary" class="text-body text-foreground">{{ coinSummary }}</div>
      <div v-if="lootItems.length" class="flex flex-wrap gap-2">
        <RouterLink
          v-for="it in lootItems"
          :key="it.id"
          :to="`/vault/${entryIdOf(it.id)}`"
          class="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 hover:border-primary/50 transition-colors"
        >
          <IconPackage class="h-3.5 w-3.5 text-muted-foreground" />
          <span class="text-caption text-foreground">{{ it.name }}</span>
        </RouterLink>
      </div>
    </section>

    <!-- Traps -->
    <section v-if="encounterTraps.length" class="flex flex-col gap-2">
      <h2 class="text-heading-sm font-bold text-foreground">
        Traps
        <span class="font-fell font-normal text-muted-foreground">({{ encounterTraps.length }})</span>
      </h2>
      <div class="flex flex-wrap gap-2">
        <RouterLink
          v-for="t in encounterTraps"
          :key="t.id"
          :to="`/traps/${t.id}`"
          class="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 hover:border-primary/50 transition-colors"
        >
          <IconTrap class="h-3.5 w-3.5 text-muted-foreground" />
          <span class="text-caption text-foreground">{{ t.name }}</span>
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { entryIdOf } from "@/lib/itemRef";
import TagChip from "@/components/common/TagChip.vue";
import { computed } from "vue";
import { useRoute, useRouter, RouterLink } from "vue-router";
import { IconCheckDouble, IconChevronLeft, IconClose, IconEdit, IconLightbulb, IconLocation, IconMonster, IconPackage, IconPlay, IconReset, IconScrollText, IconStop, IconTrap, IconUserRound } from '@/lib/icons';
import { useConfirm } from "@/composables/useConfirm";
import { abandonFight } from "@/composables/encounters/abandonFight";
import { failureLine } from "@/lib/encounters/fightWire";
import { useToast } from "@/composables/useToast";
import {
  useUpdateEncounter,
  useDeleteEncounter,
} from "@/composables/encounters/useEncounters";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useQuestsForEncounter } from "@/composables/quests/useQuests";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useParty } from "@/composables/party/useParty";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { takesPartInCombat } from "@/lib/encounters/companionCombat";
import { useMonstersByIds } from "@/composables/monsters/useMonstersByIds";
import { encounterMonsterIds } from "@/lib/encounters/monsterIds";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useStoredItemRefs } from "@/composables/items/useStoredItemRefs";
import { useTrapResolver } from "@/composables/dungeon-features/useTraps";
import { encounterTrapRefs } from "@/lib/dungeon-features/library";
import { useAllLocations } from "@/composables/locations/useLocations";
import { useEncounterDifficulty } from "@/composables/encounters/useEncounterDifficulty";
import { placeRoute } from "@/lib/locations/placeRoute";
import { addCoins, type Coins } from "@/lib/currency/currency";
import { useCurrency } from "@/composables/currency/useCurrency";
import { useAdvisorOpen } from "@/ai/ask/useAdvisorOpen";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { encounterAdviceContext, type EncounterAdviceContext } from "@/lib/ask/encounterAdvice";
import { DIFFICULTY_COLORS } from "@/types/encounter.types";
import type { Encounter } from "@/types/encounter.types";
import AppButton from "@/components/common/controls/AppButton.vue";
import OverflowMenu, { type OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";
import RichTextViewer from "@/components/common/richtext/RichTextViewer.vue";
import EncounterDifficulty from "@/components/encounters/EncounterDifficulty.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";

const props = defineProps<{ encounter: Encounter }>();
// "Advise on difficulty" opens the Familiar's difficulty card with this encounter's enemy creatures; read-only, like the editor's button.
const { offers } = useGameSystem();
const route  = useRoute();
const router = useRouter();
const { confirm } = useConfirm();

// ── Fight state ─────────────────────────────────────────────────────────────
const updateEncounter = useUpdateEncounter();
const deleteEncounter = useDeleteEncounter();
const { isEncounterUnderway } = useRunningEncounters();
const toast = useToast();

const { open: openAdvisor } = useAdvisorOpen<never, EncounterAdviceContext>(
  "encounter-difficulty",
  { context: () => encounterAdviceContext(props.encounter.combatants ?? [], props.encounter.factions ?? [], monsters.value) },
  { type: "encounter", name: () => props.encounter.name, record: () => props.encounter.id },
);

const thisIsUnderway = computed(() => isEncounterUnderway(props.encounter.id));

// ── Linked data ────────────────────────────────────────────────────────────
const { data: linkedQuests } = useQuestsForEncounter(props.encounter.id);
const { data: party }        = useActiveParty();
// Saved participants resolve against the whole party: a character who has since
// fallen still belongs on the roster of an encounter they fought in.
const { data: allMembers }   = useParty();
const { data: companions }   = useCompanions();
// Difficulty below resolves the encounter's stored combatant.monster_id and
// trap_ids, so neither may be scoped away from what was saved: monsters are read
// by id (no scope filter), companions' source monsters included.
const { data: monsterMap }   = useMonstersByIds(() =>
  encounterMonsterIds(
    props.encounter.combatants ?? [],
    (companions.value ?? []).filter((c) => (props.encounter.companion_ids ?? []).includes(c.id)),
  ),
);
const monsters               = computed(() => [...monsterMap.value.values()]);
const { data: npcs }         = useNpcs();
const { find: findStoredItem } = useStoredItemRefs(() => props.encounter.item_ids ?? []);
// byId resolves stored ids, library and own alike, never shadowed.
const { byId: trapsById }    = useTrapResolver(
  () => ({ includeAllScopes: true }),
  () => props.encounter.library_trap_ids,
);
const { data: allLocs }      = useAllLocations();

// ── Difficulty ─────────────────────────────────────────────────────────────
const { difficulty, thresholdTiers, enemyEntries } = useEncounterDifficulty({
  combatants:     computed(() => props.encounter.combatants ?? []),
  factions:       computed(() => props.encounter.factions ?? []),
  partyMemberIds: computed(() => props.encounter.party_member_ids ?? []),
  companionIds:   computed(() => props.encounter.companion_ids ?? []),
  trapIds:        computed(() => encounterTrapRefs(props.encounter)),
  monsters,
  npcs:           computed(() => npcs.value ?? []),
  party,
  companions,
  allTraps: computed(() => [...trapsById.value.values()]),
});

const difficultyColor = computed(
  () => DIFFICULTY_COLORS[difficulty.value.label] ?? "#6B7280",
);

const encounterLocation = computed(
  () => (allLocs.value ?? []).find((l) => l.id === props.encounter.location_id) ?? null,
);

// ── Party + companions, with faction badge ─────────────────────────────────
type Roster = { key: string; name: string; route: string; factionName: string | null };

function factionName(id: string | undefined): string | null {
  if (!id || id === "players") return null;
  const f = props.encounter.factions.find((x) => x.id === id);
  return f?.name ?? null;
}

const partyRoster = computed<Roster[]>(() => {
  const rows: Roster[] = [];
  for (const id of props.encounter.party_member_ids ?? []) {
    const member = (allMembers.value ?? []).find((m) => m.id === id);
    if (!member) continue;
    rows.push({
      key: `pm-${id}`,
      name: member.name,
      route: `/party/${member.id}`,
      factionName: factionName(props.encounter.party_member_factions?.[id]),
    });
  }
  for (const id of props.encounter.companion_ids ?? []) {
    const comp = (companions.value ?? []).find((c) => c.id === id);
    if (!comp || !takesPartInCombat(comp)) continue;
    rows.push({
      key: `c-${id}`,
      name: comp.name,
      route: `/companions/${comp.id}`,
      factionName: factionName(props.encounter.party_member_factions?.[id]),
    });
  }
  return rows;
});

// ── Combatants ──────────────────────────────────────────────────────────────
type Combatant = { id: string; name: string; count: number; cr: string | null; factionName: string | null; route: string | null };

const combatantRows = computed<Combatant[]>(() =>
  (props.encounter.combatants ?? []).map((c) => {
    const monster = c.monster_id ? monsters.value.find((m) => m.id === c.monster_id) : null;
    const npc     = c.npc_id ? (npcs.value ?? []).find((n) => n.id === c.npc_id) : null;
    const name = c.custom_name || monster?.name || npc?.name || "Unknown";
    const cr = monster?.stat_block?.challenge_rating ?? null;
    const route = monster ? `/monsters/${monster.id}` : npc ? `/npcs/${npc.id}` : null;
    return {
      id: c.id,
      name,
      count: c.count,
      cr,
      factionName: factionName(c.faction_id),
      route,
    };
  }),
);

const totalMonsters = computed(() =>
  (props.encounter.combatants ?? []).reduce((s, c) => s + c.count, 0),
);

// ── Loot ────────────────────────────────────────────────────────────────────
const lootItems = computed(() =>
  (props.encounter.item_ids ?? [])
    .map((id) => findStoredItem(id))
    .filter((it): it is NonNullable<typeof it> => !!it),
);

const { formatCoins } = useCurrency();

const coinSummary = computed(() => {
  const pools = props.encounter.reward_currency_pools ?? [];
  if (!pools.length) return "";
  return formatCoins(pools.reduce<Coins>((acc, p) => addCoins(acc, p.coins), {}));
});

const hasLoot = computed(
  () => lootItems.value.length > 0 || !!coinSummary.value,
);

// ── Traps ───────────────────────────────────────────────────────────────────
const encounterTraps = computed(() =>
  encounterTrapRefs(props.encounter)
    .map((id) => trapsById.value.get(id))
    .filter((t): t is NonNullable<typeof t> => !!t),
);

// ── Description guard ──────────────────────────────────────────────────────
const hasDescription = computed(() => {
  const d = props.encounter.description;
  if (!d) return false;
  try {
    const doc = JSON.parse(d);
    const texts: string[] = [];
    function walk(n: { text?: string; content?: unknown[] }) {
      if (n.text) texts.push(n.text);
      (n.content as typeof n[] | undefined)?.forEach(walk);
    }
    walk(doc);
    return texts.join("").trim().length > 0;
  } catch {
    return String(d).trim().length > 0;
  }
});

// ── Action handlers (mirrored from EncounterDetail) ─────────────────────────
/** The narrow header's menu: the actions the wide header shows as buttons, in the same states, Delete last. */
const menuItems = computed<OverflowMenuEntry[]>(() => [
  ...(offers("encounters") ? [{ key: "advise", label: "Advise on difficulty" }] : []),
  { key: "finished", label: props.encounter.is_finished ? "Reopen" : "Mark Done" },
  ...(thisIsUnderway.value ? [{ key: "restart", label: "Restart" }] : []),
  { key: "delete", label: "Delete", danger: true, disabled: deleteEncounter.isPending.value },
]);

function onMenu(key: string) {
  if (key === "advise") openAdvisor();
  else if (key === "finished") void toggleFinished();
  else if (key === "restart") void handleRestart();
  else if (key === "delete") void handleDelete();
}

async function toggleFinished() {
  await updateEncounter.mutateAsync({
    id: props.encounter.id,
    update: { is_finished: !props.encounter.is_finished },
  });
}

async function handleDelete() {
  if (!(await confirm(`Delete encounter "${props.encounter.name}"? This cannot be undone.`))) return;
  router.push("/encounters");
  try {
    await deleteEncounter.mutateAsync(props.encounter.id);
  } catch {
    // swallow — the route push already moved the DM off the deleted page
  }
}

function openRunner() {
  router.push(`/encounters/${props.encounter.id}/run`);
}

async function handleStop() {
  if (!(await confirm("Stop this encounter? Party stats will NOT be updated."))) return;
  try {
    await abandonFight(props.encounter.id);
  } catch (error) {
    toast.error(failureLine("Couldn't stop the encounter.", error));
  }
}

async function handleRestart() {
  if (!(await confirm("Restart this encounter from scratch?"))) return;
  try {
    await abandonFight(props.encounter.id);
  } catch (error) {
    toast.error(failureLine("Couldn't restart the encounter.", error));
    return;
  }
  openRunner();
}
</script>
