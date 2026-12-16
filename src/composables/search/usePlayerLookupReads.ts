import { computed, type Ref } from "vue";
import { refDebounced } from "@vueuse/core";
import { useCharacterFeatures } from "@/composables/features/useCharacterFeatures";
import {
  useMyJournalEntries,
  useSharedJournalEntries,
  withoutFallenCharacterNotes,
  JOURNAL_CATEGORIES,
} from "@/composables/notes/usePlayerJournal";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePartyInventory } from "@/composables/items/usePartyInventory";
import { useCharacterSpellsWithDetails } from "@/composables/party/useCharacterSpells";
import { useCampaignMemorials } from "@/composables/memorials/useMemorials";
import { useSeatMember } from "@/composables/player/usePlayerNavPrefs";
import { usePlayerDiscoveries } from "@/composables/encounters/useDiscoveredMonsters";
import { usePlayerMonstersByIds } from "@/composables/monsters/usePlayerMonstersByIds";
import { usePlayerVisibleQuests } from "@/composables/quests/useQuests";
import { useBackgrounds } from "@/composables/rules/useBackgrounds";
import { useAllSystemClasses, useCampaignCustomClasses } from "@/composables/rules/useCustomClasses";
import { usePlayerDeities } from "@/composables/deities/useDeities";
import { useAllFeats } from "@/composables/rules/useFeatures";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useLibraryRuleSearch, usePlayerVisibleRules } from "@/composables/rules/useRules";
import { useAllSpecies } from "@/composables/rules/useSpecies";
import { usePlayerRecapNoteIds } from "@/composables/sessions/useRecapNote";
import { usePlayerSessions } from "@/composables/sessions/usePlayerSessions";
import { allowedCampaignScoped } from "@/lib/campaignContentGating";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import { useCampaignStore } from "@/stores/campaign";
import type { PlayerRow } from "@/lib/search/playerSearch";
import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import { usePlayerHandouts } from "@/scriptorium/public/composables/usePlayerHandouts";

/** How long typing must pause before the Compendium, the one read that carries the word, is asked. */
export const COMPENDIUM_DEBOUNCE_MS = 250;

export interface PlayerRecords {
  rows: PlayerRow[];
  loading: boolean;
  /** The parts that could not be read, as the player would name them. */
  failed: string[];
  /** Nothing at all could be read. */
  allFailed: boolean;
}

/**
 * Everything a player's Search looks through, read with their own access: what their character holds, their journal,
 * and the rules and creatures their table shows them. Never the spells, items, monsters or notes tables as a whole:
 * their policies let a member read more of a DM's than any player screen shows (#1437).
 *
 * Mounted only while there is something to search (`PlayerLookupReads`), so nothing is read before that.
 */
export function usePlayerLookupReads(query: Ref<string>) {
  const { offers } = useGameSystem();
  const { memberId, member } = useSeatMember();
  const term = refDebounced(computed(() => query.value.trim()), COMPENDIUM_DEBOUNCE_MS);

  const features = useCharacterFeatures(computed(() => (offers("party") ? member.value : null)));
  const spells = useCharacterSpellsWithDetails(computed(() => (offers("spellbook") ? memberId.value : null)));
  const inventory = usePartyInventory();
  const journal = useMyJournalEntries();
  const partyJournal = useSharedJournalEntries();
  const memorials = useCampaignMemorials();
  const deities = usePlayerDeities(() => offers("reliquary"));
  const feats = useAllFeats();
  const { ruleset } = useTableRuleset();
  const notes = usePlayerVisibleNotes();
  const sessions = usePlayerSessions();
  const recaps = usePlayerRecapNoteIds();
  const quests = usePlayerVisibleQuests();
  const handouts = usePlayerHandouts();
  const compendium = useLibraryRuleSearch(() => (offers("reliquary") ? term.value : ""));
  const houseRules = usePlayerVisibleRules();
  const species = useAllSpecies();
  const campaign = useCampaignStore();
  const backgrounds = useBackgrounds();
  const systemClasses = useAllSystemClasses(() => offers("reliquary"));
  const customClasses = useCampaignCustomClasses(() => offers("reliquary"));
  const discoveries = usePlayerDiscoveries();
  const monsters = usePlayerMonstersByIds(() =>
    offers("bestiary") ? (discoveries.data.value ?? []).map((d) => d.library_monster_id ?? d.monster_id) : [],
  );

  const yours = computed<PlayerRow[]>(() => {
    const out: PlayerRow[] = [];
    if (offers("party")) {
      const granted = new Map(features.granted.value.map((g) => [g.feature.id, g.feature]));
      for (const f of granted.values()) out.push({ kind: "feature", id: f.id, name: f.name, note: "your feature", body: f.description });
      // The party's inventory holds every pack; only this character's own is "yours".
      for (const row of inventory.data.value ?? []) {
        // Nobody's pack is the party stash; another hero's pack is not the player's to look through here.
        const note = row.carried_by === null ? "party stash" : row.carried_by === memberId.value ? "your inventory" : null;
        if (note) out.push({ kind: "item", id: row.id, name: `${row.name} ×${row.quantity}`, note });
      }
    }
    if (offers("spellbook")) {
      for (const entry of spells.data.value ?? []) {
        if (entry.spell) out.push({ kind: "spell", id: entry.spell_id, name: entry.spell.name, note: "your spell" });
      }
    }
    return out;
  });

  const written = computed<PlayerRow[]>(() => {
    const out: PlayerRow[] = [];
    // As the Journal page: a fallen character's notes have gone with them to the Hall.
    for (const tab of ["mine", "party"] as const) {
      const entries = (tab === "mine" ? journal : partyJournal).data.value ?? [];
      for (const e of withoutFallenCharacterNotes(entries, memorials.data.value)) {
        const title = e.title?.trim();
        out.push({
          kind: "journal",
          id: e.id,
          name: title ? title : "Untitled entry",
          note: tab === "mine" ? JOURNAL_CATEGORIES[e.category].label : "Party Journal",
          text: tiptapToPlainText(e.content),
          tab,
        });
      }
    }
    for (const n of notes.data.value ?? []) {
      const session = (sessions.data.value ?? []).find((s) => s.id === n.session_id);
      out.push({
        kind: "note",
        id: n.id,
        name: n.title,
        note: session ? sessionLabel(session) : "DM note",
        text: tiptapToPlainText(n.content),
        tab: recaps.recapIds.value?.has(n.id) ? "sessions" : "dm-notes",
      });
    }
    for (const q of quests.data.value ?? []) out.push({ kind: "quest", id: q.id, name: q.title, note: "Quest" });
    for (const h of handouts.data.value ?? []) out.push({ kind: "handout", id: h.id, name: h.title, note: "Handout" });
    return out;
  });

  const rules = computed<PlayerRow[]>(() => {
    const out: PlayerRow[] = [];
    if (offers("reliquary")) {
      for (const r of compendium.data.value ?? []) out.push({ kind: "compendium", id: r.id, name: r.name, note: "Compendium", body: r.content });
      for (const r of houseRules.data.value ?? []) out.push({ kind: "house_rule", id: r.id, name: r.title, note: "House rule", body: r.content });
      // As the Codex: homebrew marked for another campaign stays there.
      for (const s of allowedCampaignScoped(species.data.value, campaign.activeCampaignId)) out.push({ kind: "species", id: s.id, name: s.name, note: "Codex, species", body: s.description });
      for (const b of backgrounds.data.value ?? []) out.push({ kind: "background", id: b.id, name: b.name, note: "Codex, background", body: b.description });
      // As the Codex lists them: one row per class name, the system's before a homebrew one of the same name.
      const classes = new Map<string, string>();
      for (const c of [...(systemClasses.data.value ?? []), ...(customClasses.data.value ?? [])]) {
        if (!classes.has(c.class_name)) classes.set(c.class_name, c.id);
      }
      for (const [name, id] of classes) out.push({ kind: "class", id, name, note: "Codex, class" });
      for (const d of deities.data.value ?? []) out.push({ kind: "deity", id: d.id, name: d.name, note: "Codex, deity", body: d.description });
      // The table's edition, and never a feat written for another campaign.
      for (const f of allowedCampaignScoped(feats.data.value ?? [], campaign.activeCampaignId)) {
        if (f.ruleset && f.ruleset !== ruleset.value) continue;
        out.push({ kind: "feat", id: f.id, name: f.name, note: "Feat", body: f.description });
      }
    }
    if (offers("bestiary")) {
      for (const d of discoveries.data.value ?? []) {
        const id = d.library_monster_id ?? d.monster_id;
        const monster = id ? monsters.data.value.get(id) : undefined;
        if (!monster) continue;
        // Name, size and type are what a Bestiary card shows however much the DM has revealed; never the stat block.
        out.push({
          kind: "creature",
          id: monster.id,
          name: monster.name,
          note: "Bestiary",
          image: monster.image_url ? { src: monster.image_url, focalPoint: monster.portrait_focal_point ?? null } : undefined,
        });
      }
    }
    return out;
  });

  /** Each part with the name a failure is reported under. */
  const parts = [
    { label: "Features", failed: () => !!features.error.value },
    { label: "Spells", failed: () => spells.isError.value },
    { label: "Inventory", failed: () => inventory.isError.value },
    { label: "Journal", failed: () => journal.isError.value || partyJournal.isError.value || memorials.isError.value },
    { label: "DM notes", failed: () => notes.isError.value || sessions.isError.value || recaps.isError.value },
    { label: "Quests", failed: () => quests.isError.value },
    { label: "Handouts", failed: () => handouts.isError.value },
    { label: "Rules", failed: () => compendium.isError.value || houseRules.isError.value },
    {
      label: "Codex",
      failed: () => [species, backgrounds, systemClasses, customClasses, deities, feats].some((q) => q.isError.value),
    },
    { label: "Bestiary", failed: () => discoveries.isError.value || monsters.isError.value },
  ];

  const loading = computed(
    () =>
      // A character's features are a chain of reads; with no character there is nothing to wait for.
      (offers("party") && !!member.value && features.isPending.value && !features.error.value) ||
      [spells, inventory, journal, partyJournal, memorials, deities, feats, notes, quests, handouts, compendium, houseRules, species, backgrounds, systemClasses, customClasses, discoveries].some((q) => q.isLoading.value) ||
      monsters.isLoading.value,
  );

  return computed<PlayerRecords>(() => {
    const failed = parts.filter((p) => p.failed()).map((p) => p.label);
    return {
      rows: [...yours.value, ...written.value, ...rules.value],
      loading: loading.value,
      failed,
      allFailed: failed.length === parts.length,
    };
  });
}
