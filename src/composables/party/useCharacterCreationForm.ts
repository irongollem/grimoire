import { ref, reactive, computed, watch, type InjectionKey } from "vue";
import { useAutosave } from "@/composables/useAutosave";
import { changedColumns, cloneDraftValue, draftValueEqual, mergeDraft } from "@/composables/useRecordDraft";
import { useRouter, useRoute } from "vue-router";
import { useQueryClient } from "@tanstack/vue-query";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { useParty, useCreatePartyMember, useUpdatePartyMember } from "@/composables/party/useParty";
import { useCharacterPool } from "@/composables/party/useCharacterPool";
import { benchedMessage, useBenchedAfterAttach } from "@/composables/party/useBenchedAfterAttach";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { classLabel, levelsSpent, orderedClasses } from "@/lib/party/classLabel";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useAttachCharacter } from "@/composables/party/useCharacterPool";
import { useCampaignSystemClasses, useCampaignCustomClasses } from "@/composables/rules/useCustomClasses";
import { useAllCustomSubclasses } from "@/composables/rules/useCustomSubclasses";
import { useCampaignSpecies } from "@/composables/rules/useSpecies";
import { useBackgrounds } from "@/composables/rules/useBackgrounds";
import { useRuleset } from "@/composables/rules/useRuleset";
import { useCharacterCreationEdition } from "@/composables/party/useCharacterCreationEdition";
import { isRulesetAdmissible, parseRulesetBounce, rulesetRules } from "@/composables/party/useCharacterRuleset";
import { gameSystemEdition, gameSystemLabel } from "@/systems/registry";
import { campaignToAttachAfterCreate } from "@/composables/party/characterCreationEdition";
import { DEFAULT_WALK_SPEED, effectiveLanguages, effectiveSpeed } from "@/rules/speciesStats";
import type { SpeciesStatsSource } from "@/rules/speciesStats";
import { deriveEffectiveSpellSlots } from "@/rules/spellSlots";
import { applySpeciesSpellGrants } from "@/composables/party/useCharacterSpells";
import type { PartyMember, SkillProfLevel, SaveKey, SpellSlotEntry } from "@/types/party.types";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/composables/useToast";
import { reportHandledError } from "@/lib/observability/sentry";
import { abilityBonusesForChoice, unresolvedOriginFeatMessage } from "@/rules/backgroundAsi";
import { useAllFeatures } from "@/composables/rules/useFeatures";
import { classlessStart, scoresAfterBonuses } from "@/composables/party/creationScores";
import { originFeatSpellInserts, originFeatWrites } from "@/composables/party/creationOriginFeat";
import { useCreationOriginFeat } from "@/composables/party/useCreationOriginFeat";
import { jackOfAllTrades, passiveScore, skillCheckBonus, type JackOfAllTrades, type JackOfAllTradesClassRow, type SkillCheckSource } from "@/rules/skillCheck";
import type { RulesetKey } from "@/types/ruleset.types";
import {
  ABILITY_STATS, POINT_BUY_COSTS, POINT_BUY_TOTAL, WIZARD_STEPS,
  type CharacterFormState, type AbilityKey, type AsiMode, type ScoreMode,
} from "@/rules/characterCreation";
import {
  useCharacterEquipmentSeeding, buildStartingEquipmentPlan, recordStartingGrants, replayStartingGrants, StartingEquipmentError,
} from "@/composables/party/useCharacterEquipmentSeeding";
import { useCharacterBackgroundSelection } from "@/composables/party/useCharacterBackgroundSelection";

/**
 * Where a newly-created character lands: as an unclaimed row on a campaign's
 * roster, or in its creator's personal pool.
 *
 * These are two decisions, not one. Deriving both from `isDmCreate` alone —
 * `campaign_id: isDmCreate ? activeCampaignId : null` beside
 * `owner_user_id: isDmCreate ? null : userId` — is correct on each line and
 * broken together: opening the DM create route with no campaign selected
 * (reachable since the #729 mode lens, and the default state for a fresh
 * signup) sets *both* to null, and no query in the app returns such a row.
 * useParty and useMyCharacters filter on campaign_id, useCharacterPool on
 * owner_user_id, so the character is fully created and invisible everywhere.
 * One user rebuilt a level-2 character from scratch because of it (#738).
 *
 * A DM roster row therefore requires an actual campaign to be a roster row;
 * without one the character belongs to whoever made it. Exported for testing.
 */
export function resolveCharacterPlacement(opts: {
  isDmCreate: boolean;
  activeCampaignId: string | null;
  creatorId: string;
}): { campaign_id: string | null; owner_user_id: string | null } {
  const dmRosterCreate = opts.isDmCreate && !!opts.activeCampaignId;
  return {
    campaign_id: dmRosterCreate ? opts.activeCampaignId : null,
    owner_user_id: dmRosterCreate ? null : opts.creatorId,
  };
}

/** The languages a subrace adds beyond its species' own. */
function subraceOwnLanguages(species: SpeciesStatsSource, subrace: string | null | undefined): string[] {
  const own = new Set(effectiveLanguages(species, ""));
  return effectiveLanguages(species, subrace).filter((lang) => !own.has(lang));
}

/**
 * The languages after a species' subrace changes: the old subrace's own
 * additions go and the new subrace's come in. The species' languages are not
 * touched either way, so one the player removed by hand stays removed.
 */
export function swapSubraceLanguages(
  languages: string[],
  species: SpeciesStatsSource,
  from: string | null | undefined,
  to: string | null | undefined,
): string[] {
  const dropped = new Set(subraceOwnLanguages(species, from));
  return [...new Set([...languages.filter((lang) => !dropped.has(lang)), ...subraceOwnLanguages(species, to)])];
}

/**
 * The languages after the species changes: everything the old species (and its
 * subrace) granted goes, everything the new species grants comes in. Anything
 * else the character knows, or has removed by hand, is left as it is.
 */
export function swapSpeciesLanguages(
  languages: string[],
  from: { species: SpeciesStatsSource; subrace: string | null | undefined } | null,
  to: SpeciesStatsSource | null,
): string[] {
  const dropped = new Set(from ? effectiveLanguages(from.species, from.subrace) : []);
  const added = to ? effectiveLanguages(to, "") : [];
  return [...new Set([...languages.filter((lang) => !dropped.has(lang)), ...added])];
}

// ── Editing a saved character ─────────────────────────────────────────────────

/** Everything the edit form binds to, as one value the autosave can compare. */
export interface CharacterEditDraft {
  form: CharacterFormState;
  portraitUrl: string;
  focalPoint: { x: number; y: number } | null;
  slots: number[];
}

/**
 * The columns a character form writes. One builder for both flows, so the edit
 * autosave compares exactly what a create would send. `class` and `subclass`
 * stay out: they are the database's mirror of the primary class row, and a
 * written value is overwritten.
 */
export function buildCharacterPayload(input: {
  draft: CharacterEditDraft;
  existingSlots: SpellSlotEntry[] | null | undefined;
  playerNameFallback: string | null;
}) {
  const { draft, existingSlots, playerNameFallback } = input;
  const f = draft.form;
  // Persist the player's actual slot maxima rather than re-deriving the default
  // table (that lost multiclass/pact slots). `used` comes from the stored row so
  // an untouched slot level round-trips.
  const spellSlots: SpellSlotEntry[] = draft.slots
    .map((max, i) => {
      const existing = existingSlots?.find((e) => e.level === i + 1);
      return { level: i + 1, max, used: max > 0 ? (existing?.used ?? 0) : 0 };
    })
    .filter((s) => s.max > 0);
  const { class: _class, subclass: _subclass, ...formFields } = f;
  return {
    ...formFields,
    name:        f.name.trim(),
    player_name: f.player_name || playerNameFallback || null,
    subrace:     f.subrace || null,
    notes:       f.notes || null,
    alignment:            f.alignment || null,
    personality_traits:   f.personality_traits || null,
    ideals:               f.ideals || null,
    bonds:                f.bonds || null,
    flaws:                f.flaws || null,
    deity:                f.deity || null,
    deity_id:             f.deity_id || null,
    age:                  f.age || null,
    gender:               f.gender || null,
    pronouns:             f.pronouns || null,
    physical_description: f.physical_description || null,
    portrait_url:         draft.portraitUrl || null,
    portrait_focal_point: draft.focalPoint,
    spell_slots:          spellSlots,
  };
}

/**
 * What an edit autosave writes: only the columns the player changed against the
 * server copy. A character is edited by the DM and by combat at the same time
 * (current HP, used slots, conditions), so writing the whole form back would
 * revert whatever moved while the sheet was open (#946).
 */
export function changedEditColumns(
  draft: CharacterEditDraft,
  server: CharacterEditDraft,
  build: (d: CharacterEditDraft) => ReturnType<typeof buildCharacterPayload>,
) {
  const { campaign_id: _c, owner_user_id: _o, ...changed } = changedColumns(build(draft), build(server)) as
    Partial<ReturnType<typeof buildCharacterPayload>> & { campaign_id?: unknown; owner_user_id?: unknown };
  return changed;
}

// ── Composable ────────────────────────────────────────────────────────────────

export type CreateDestination =
  | { name: "play-home" }
  | { name: "play-champions" }
  | { path: string };

/**
 * Jack of All Trades for the form's scores. Editing reads the member's class
 * rows (null while they load: none until they land). A new character has no
 * class yet, so none.
 */
export function formJackOfAllTrades(existing: { ruleset: RulesetKey; rows: readonly JackOfAllTradesClassRow[] | null } | null): JackOfAllTrades {
  if (!existing || !existing.rows) return "none";
  return jackOfAllTrades(existing.rows, existing.ruleset);
}

/** Where a finished create lands. A benched character goes where its notice is. */
export function createDestination(input: {
  landedCampaignId: string | null;
  isDmCreate: boolean;
  levelUp: boolean;
  benched: boolean;
  characterId: string;
}): CreateDestination {
  if (!input.landedCampaignId) return { name: "play-home" };
  if (input.isDmCreate) return { path: "/party" };
  if (input.benched) return { name: "play-champions" };
  if (input.levelUp) return { path: `/play/character/levelup?targetLevel=2&memberId=${input.characterId}` };
  return { name: "play-champions" };
}

export function useCharacterCreationForm() {
  const router = useRouter();
  const route  = useRoute();
  const auth   = useAuthStore();
  const campaign = useCampaignStore();
  const queryClient = useQueryClient();

  // Read straight after the attach, to learn whether the table benched the character.
  const { waitingAfterAttach } = useBenchedAfterAttach();

  const isEditMode = computed(() => route.name === "play-character-edit");
  const isDmCreate = computed(() => route.name === "party-member-new");
  const { data: partyMembers }    = useParty();
  const { data: myCharacters }    = useCharacterPool();
  const { data: campaignMembers } = useCampaignMembers();

  const editMemberId = computed(() =>
    (route.query.memberId as string | undefined) ?? auth.linkedPartyMemberId ?? null,
  );
  // partyMembers (useParty) is the active campaign's roster — a DM managing a
  // member via ?memberId= resolves there. A standalone character (#729/#730,
  // no campaign) never appears in that campaign-scoped list, so an owner
  // editing their own unattached character falls back to myCharacters
  // (useCharacterPool), which RLS already scopes to rows the caller owns.
  //
  // Only the edit route has an existing member. `editMemberId` falls back to the
  // account's linked party member, so without this guard a player who already has
  // a character would open "Create Your Character" seeded from it (its level,
  // scores and spell slots) instead of from a blank sheet.
  const existingMember = computed(() => {
    if (!isEditMode.value || !editMemberId.value) return null;
    return partyMembers.value?.find((m) => m.id === editMemberId.value)
      ?? myCharacters.value?.find((m) => m.id === editMemberId.value)
      ?? null;
  });
  // ── Edition scope ─────────────────────────────────────────────────────────────
  // A character carries its own edition (#943) and every list below (species,
  // backgrounds, classes) is filtered by it, so the scope is provided BEFORE any
  // of them is called, and everything its getters read is declared above this
  // line (reading something declared later is a temporal-dead-zone error).
  // Creating: the edition the player picks on the first step, null until then
  // (the lists fall back to the campaign's). Editing: the character's own.
  const { landingCampaign, chosenRuleset, chooseRuleset, onEditionChange } = useCharacterCreationEdition({
    isEditMode,
    isDmCreate,
    existingMember,
    isMemberOfActiveCampaign: () => (campaignMembers.value ?? []).some((cm) => cm.user_id === auth.user?.id),
  });

  // Pickers offer only what the campaign permits (`campaignSpecies` /
  // `campaignSystemClasses`); resolution of what a character already has runs
  // against the ungated lists, so a species/class disabled after the fact still
  // renders on the sheet (#566).
  const { data: campaignSpecies, all: allSpecies } = useCampaignSpecies();
  const { data: allBackgrounds } = useBackgrounds();
  const { is2024, ruleset } = useRuleset();

  /** The species the wizard may offer — gated. Full rows, not {id,name}: the
   *  picker cards render art, size and traits. */
  const speciesChoices    = campaignSpecies;
  const backgroundOptions = computed(() => (allBackgrounds.value ?? []).map(b => ({ id: b.id, name: b.name })));
  const selectedSpecies   = computed(() => (allSpecies.value ?? []).find(s => s.id === f.species_id) ?? null);
  const subraceOptions    = computed(() => selectedSpecies.value?.subraces?.map(sr => sr.name) ?? []);

  // `all` resolves the classes a character already has (a class the campaign has
  // since disabled still defines its rows). A new character has none: its class
  // is taken through the level-up wizard once it is saved.
  const { all: allSystemClasses } = useCampaignSystemClasses();
  const { all: allCustomClasses } = useCampaignCustomClasses();
  const { data: allSubclasses } = useAllCustomSubclasses();

  /** The new character once it is saved (at the end of Background), a classless level 1 until a class is taken. */
  const savedMember = ref<PartyMember | null>(null);
  const { data: memberClassRows } = useCharacterClasses(
    computed(() => (isEditMode.value ? editMemberId.value : savedMember.value?.id ?? null)),
  );
  /** What a new character is, read from its class row once it has one. Equipment follows it. */
  const savedClassName = computed(() => orderedClasses(memberClassRows.value ?? [])[0]?.class_name ?? "");
  const savedClassLabel = computed(() => classLabel(memberClassRows.value, { subclass: true }));

  // ── ASI mode (new chars only) ─────────────────────────────────────────────────
  const asiMode   = ref<AsiMode>("bonus");
  const customAsi = reactive<Record<AbilityKey, number>>({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 });
  const customAsiTotal = computed(() => (Object.values(customAsi) as number[]).reduce((s, v) => s + v, 0));

  function adjustCustomAsi(key: AbilityKey, delta: 1 | -1) {
    const next = (customAsi[key] ?? 0) + delta;
    if (next < 0 || next > 2) return;
    if (delta === 1 && customAsiTotal.value >= 3) return;
    customAsi[key] = next;
  }

  // ── Selected subrace (for speed / ASI derivation) ─────────────────────────────
  const selectedBg      = computed(() => (allBackgrounds.value ?? []).find(b => b.id === f.background_id) ?? null);
  const selectedSubrace = computed(() =>
    (f.subrace && selectedSpecies.value?.subraces)
      ? (selectedSpecies.value.subraces.find(sr => sr.name === f.subrace) ?? null)
      : null,
  );

  // The species' walking speed, saved with a new character.
  const derivedSpeed    = computed(() =>
    (selectedSpecies.value ? effectiveSpeed(selectedSpecies.value, f.subrace)?.walk : undefined) ?? DEFAULT_WALK_SPEED);

  // Whether the loadout will wait: the character is not going to a table that
  // takes its edition. Mirrors the attach decision in save().
  const startingEquipmentDeferred = computed(() => {
    if (isEditMode.value) return false;
    if (isDmCreate.value && campaign.activeCampaignId) return false;
    if (!campaignToAttachAfterCreate(landingCampaign.value, isDmCreate.value)) return true;
    const table = campaign.activeCampaign;
    const ruleset = chosenRuleset.value;
    return !!table && !!ruleset && !isRulesetAdmissible({ ruleset }, table);
  });
  const { mutateAsync: create }               = useCreatePartyMember();
  const { mutateAsync: update }               = useUpdatePartyMember();
  const { mutateAsync: attachCharacter } = useAttachCharacter();

  // A memberId query param means either "DM managing a campaign member" (the
  // established affordance — /party is a DM route) or "owner editing their own
  // unattached character" (#729/#730); only the DM case belongs on /party.
  const backRoute = isDmCreate.value || (auth.isDM && !!(route.query.memberId as string | undefined)) ? "/party" : "/play/character";

  const tabParam = route.query.tab as string | undefined;
  const activeTab  = ref<"identity" | "stats" | "profs">(
    tabParam === "profs" || tabParam === "stats" ? tabParam : "identity",
  );
  const wizardStep = ref(0);
  const saving     = ref(false);
  // True once a new character is fully created, so leaving the wizard stops
  // asking whether to throw the progress away (there is none left to lose).
  const finished   = ref(false);
  const scoreMode  = ref<ScoreMode>("pointbuy");

  const portraitUrl = ref(existingMember.value?.portrait_url ?? "");
  const focalPoint  = ref<{ x: number; y: number } | null>(existingMember.value?.portrait_focal_point ?? null);

  /**
   * The level the form's maths runs at: a new character is built at level 1; a saved one follows the levels it has spent
   * in its class rows (proficiency, hit dice and species grants follow those, not the unspent ones). The level is derived
   * by the database, so the form never holds or writes one.
   */
  const formLevel = computed(() => (isEditMode.value ? levelsSpent(memberClassRows.value) : 1));
  /** The level shown for the character: the database's derived level (spent plus unspent), 1 while creating. */
  const displayLevel = computed(() => (isEditMode.value ? existingMember.value?.level ?? null : 1));

  // In edit mode the form's class fields show the primary `character_classes` row; a new character picks its own, and a
  // character with no rows has none. They are display state: `buildCharacterPayload` leaves them out of the member's columns.
  const primaryClassOf = (m: PartyMember | null | undefined) =>
    m ? orderedClasses(memberClassRows.value ?? [])[0] : undefined;
  const buildFormState = (
    m: PartyMember | null | undefined,
  ): CharacterFormState => ({
    campaign_id:   m?.campaign_id ?? null,
    name:          m?.name ?? "",
    player_name:   m?.player_name ?? auth.membership?.display_name ?? "",
    class:         primaryClassOf(m)?.class_name ?? "",
    subclass:      primaryClassOf(m)?.subclass_name ?? "",
    subrace:       m?.subrace ?? "",
    species_id:         m?.species_id ?? null,
    disguise_species_id: null,
    disguise_subrace:    null,
    background_id: m?.background_id ?? null,
    max_hp:        m?.max_hp ?? 10,
    current_hp:    m?.current_hp ?? 10,
    temp_hp:       m?.temp_hp ?? 0,
    ac_formula:    (m?.ac_formula ?? null) as string | null,
    speed:         m?.speed ?? DEFAULT_WALK_SPEED,
    senses:        (m?.senses ?? null) as string | null,
    initiative_bonus:   m?.initiative_bonus ?? 0,
    current_initiative: m?.current_initiative ?? null,
    str: m?.str ?? 8,
    dex: m?.dex ?? 8,
    con: m?.con ?? 8,
    int: m?.int ?? 8,
    wis: m?.wis ?? 8,
    cha: m?.cha ?? 8,
    proficiency_bonus:          m?.proficiency_bonus ?? 2,
    skill_proficiencies:        { ...m?.skill_proficiencies },
    saving_throw_proficiencies: [...(m?.saving_throw_proficiencies ?? [])],
    conditions:  [...(m?.conditions ?? [])],
    inspiration: m?.inspiration ?? false,
    death_save_successes: m?.death_save_successes ?? 0,
    death_save_failures:  m?.death_save_failures ?? 0,
    notes:       m?.notes ?? "",
    sort_order:  m?.sort_order ?? 0,
    curses:      [...(m?.curses ?? [])],
    coins: { ...m?.coins },
    tool_proficiencies:  [...(m?.tool_proficiencies ?? [])],
    languages:           [...(m?.languages ?? [])],
    weapon_masteries:    [...(m?.weapon_masteries ?? [])],
    // #786: an override, not the member's location — null means "with the
    // party". Carried through unmodified; nothing in this form edits it.
    current_location_id: m?.current_location_id ?? null,
    carry_capacity_override: m?.carry_capacity_override ?? null,
    class_resources:  m?.class_resources ?? {},
    class_choices:    m?.class_choices ?? {},
    active_infusions: m?.active_infusions ?? [],
    custom_attacks: m?.custom_attacks ?? [],
    alignment:          m?.alignment ?? "",
    personality_traits: m?.personality_traits ?? "",
    ideals:             m?.ideals ?? "",
    bonds:              m?.bonds ?? "",
    flaws:              m?.flaws ?? "",
    deity:              m?.deity ?? "",
    deity_id:           m?.deity_id ?? null,
    experience_points:  m?.experience_points ?? 0,
    age:                  m?.age ?? "",
    born_year:            m?.born_year ?? null,
    born_month:           m?.born_month ?? null,
    born_day:             m?.born_day ?? null,
    gender:               m?.gender ?? "",
    pronouns:             m?.pronouns ?? "",
    physical_description: m?.physical_description ?? "",
  });

  const f = reactive(buildFormState(existingMember.value));

  const {
    importBackgroundEquipment,
    classEquipmentChoice, importClassEquipment, classEquipmentPack,
  } = useCharacterEquipmentSeeding(() => (isEditMode.value ? f.class : savedClassName.value));

  const { data: allFeatures } = useAllFeatures();
  const {
    bgSkillChoices, bgChosenSkills, bgChoiceLimit, bgFreeSkills,
    onBackgroundSelect, toggleBgSkillChoice, originFeat, originFeatUnresolved,
    backgroundAsiChoice, backgroundAsiIncomplete,
  } = useCharacterBackgroundSelection(f, { allBackgrounds, selectedBg, is2024, ruleset, features: allFeatures, isEditMode });
  /** Why a new character cannot go on: its background grants a feat this table's books lack. */
  const originFeatMessage = computed(() =>
    !isEditMode.value && originFeatUnresolved.value && originFeat.value
      ? unresolvedOriginFeatMessage(originFeat.value.originFeat.name)
      : null);

  // ── Point buy ────────────────────────────────────────────────────────────────

  const totalSpent      = computed(() => ABILITY_STATS.reduce((sum, stat) => sum + (POINT_BUY_COSTS[f[stat.key]] ?? 0), 0));
  const pointsRemaining = computed(() => POINT_BUY_TOTAL - totalSpent.value);

  // ── Spell slots ───────────────────────────────────────────────────────────────

  // Slot tables differ by edition (a level-1 2024 Paladin has two slots), so the
  // character's own edition is passed, never assumed. Before the player has
  // chosen one there is no class to give slots to either.
  //
  // Editing derives from the member's class rows, each resolved through the
  // definition it is pinned to (multiclass-aware); the form's own class field
  // never builds slots. Creating has no rows yet, so the one
  // class the player picked stands in as a single row, resolved through its
  // definition too.
  function defaultSlots(): SpellSlotEntry[] {
    const em = existingMember.value;
    // A new character has no class yet; its slots arrive with the class level it takes.
    if (!em) return [];
    const ruleset = em.ruleset;
    const rows = memberClassRows.value;
    const system = allSystemClasses.value;
    const custom = allCustomClasses.value;
    const subclasses = allSubclasses.value;
    if (!rows || !system || !custom || !subclasses) return []; // still loading: the watch below seeds once they land
    return deriveEffectiveSpellSlots({ spell_slots: null }, rows, ruleset, (row) =>
      (row.class_definition_kind === "custom" ? custom : system).find((c) => c.id === row.class_definition_id),
      (row) => subclasses.find((s) => s.id === row.subclass_definition_id));
  }

  function buildSlotMaxes(em: PartyMember | null | undefined = existingMember.value): number[] {
    if (em?.spell_slots?.length) {
      return Array.from({ length: 9 }, (_, i) => em.spell_slots!.find((s) => s.level === i + 1)?.max ?? 0);
    }
    const defaults = defaultSlots();
    return Array.from({ length: 9 }, (_, i) => defaults.find((s) => s.level === i + 1)?.max ?? 0);
  }
  const spellSlotMaxes = reactive<number[]>(buildSlotMaxes());

  // The scores a new character ends with, worked out once: the Done card, the
  // level-1 choices (a pool scaling with Charisma wants the final score) and the
  // save all read this.
  const finalScores = computed(() => scoresAfterBonuses({
    scores: { str: f.str, dex: f.dex, con: f.con, int: f.int, wis: f.wis, cha: f.cha },
    asiMode: asiMode.value,
    customAsi,
    structured: [selectedSpecies.value?.ability_score_increases, selectedSubrace.value?.ability_score_increases],
    background: selectedBg.value?.asi_ability_trio
      ? abilityBonusesForChoice(backgroundAsiChoice.value, selectedBg.value.asi_ability_trio)
      : {},
  }));

  // The origin feat's own choices, asked on the Background step and written by the classless save.
  const originFeatChoices = useCreationOriginFeat({ f, finalScores });

  /** A background's origin feat resolves only once the feats have loaded; saving before then would make the character without it. */
  const originFeatPending = computed(() => originFeat.value !== null && allFeatures.value === undefined);
  /** The origin feat's choices are still loading or unanswered: a character cannot be saved without them. */
  const blockedByOriginFeatChoices = computed(() =>
    !isEditMode.value && originFeat.value !== null
      && (originFeatChoices.isLoading.value || !originFeatChoices.complete.value));
  let serverDraft: CharacterEditDraft | null = null;

  function resetSlotsToDefault() {
    const defaults = defaultSlots();
    Array.from({ length: 9 }, (_, i) => { spellSlotMaxes[i] = defaults.find((s) => s.level === i + 1)?.max ?? 0; });
  }
  // The class rows and their definitions arrive after the form is built, so an
  // edit with no stored slots is seeded when they land, unless the player has
  // already typed maxima of their own.
  watch(
    () => [memberClassRows.value, allSystemClasses.value, allCustomClasses.value, allSubclasses.value] as const,
    () => {
      if (existingMember.value && !spellSlotMaxes.some((v) => v !== 0)) {
        const seeded = buildSlotMaxes();
        seeded.forEach((max, i) => { spellSlotMaxes[i] = max; });
        // Seeded from the member's own class rows, so it is the server's value,
        // not an edit: the autosave must not write it back.
        if (serverDraft && !serverDraft.slots.some((v) => v !== 0)) serverDraft.slots = [...seeded];
      }
    },
  );
  watch(() => f.class, () => { if (spellSlotMaxes.every((v) => v === 0)) resetSlotsToDefault(); });

  // ── Editing: the form saves itself ────────────────────────────────────────────
  // `serverDraft` is the character as the server last reported it, in the shape
  // the form binds to. The autosave writes only what differs from it, and fresh
  // server data reaches each field the player has not touched (useRecordDraft's
  // rules, #946, over a form that is shared with the create wizard).
  function draftOf(member: PartyMember): CharacterEditDraft {
    return {
      form: buildFormState(member),
      portraitUrl: member.portrait_url ?? "",
      focalPoint: member.portrait_focal_point ?? null,
      slots: buildSlotMaxes(member),
    };
  }
  const liveDraft = reactive({ form: f, portraitUrl, focalPoint, slots: spellSlotMaxes }) as unknown as CharacterEditDraft;
  serverDraft = existingMember.value ? cloneDraftValue(draftOf(existingMember.value)) : null;

  // On a cold load (PWA restart / hard refresh) the party query hasn't resolved
  // when the form is first built, so `f` seeds to level-1 defaults: the first
  // time the member resolves the form takes it whole. After that a change to the
  // row (the DM, combat, our own echo) only reaches fields the player has not
  // edited, so in-progress edits are never clobbered.
  watch([existingMember, memberClassRows], ([member]) => {
    if (!member || !isEditMode.value) return;
    const incoming = draftOf(member);
    if (!serverDraft) {
      Object.assign(f, incoming.form);
      portraitUrl.value = incoming.portraitUrl;
      focalPoint.value = incoming.focalPoint;
      incoming.slots.forEach((max, i) => { spellSlotMaxes[i] = max; });
    } else {
      mergeDraft(f, serverDraft.form, incoming.form);
      if (draftValueEqual(portraitUrl.value, serverDraft.portraitUrl)) portraitUrl.value = incoming.portraitUrl;
      if (draftValueEqual(focalPoint.value, serverDraft.focalPoint)) focalPoint.value = incoming.focalPoint;
      if (draftValueEqual(spellSlotMaxes, serverDraft.slots)) {
        incoming.slots.forEach((max, i) => { spellSlotMaxes[i] = max; });
      }
    }
    serverDraft = cloneDraftValue(incoming);
  });
  function editColumnsOf(d: CharacterEditDraft) {
    return buildCharacterPayload({
      draft: d,
      existingSlots: existingMember.value?.spell_slots,
      playerNameFallback: auth.membership?.display_name ?? null,
    });
  }

  async function saveEdit(snapshot: CharacterEditDraft) {
    const member = existingMember.value;
    if (!member || !serverDraft) return;
    const columns = changedEditColumns(snapshot, serverDraft, editColumnsOf);
    if (Object.keys(columns).length === 0) return;
    await update({ id: member.id, update: columns });
    // What was sent is now the server copy; edits made during the request stay
    // unsaved until the refetch confirms it.
    serverDraft = cloneDraftValue(snapshot);
    // Species spells that unlock with the character's level or subrace (an
    // idempotent upsert); the ones that need a pick are offered inline.
    if (selectedSpecies.value) {
      await applySpeciesSpellGrants(
        member.id, selectedSpecies.value, formLevel.value,
        snapshot.form.subrace || member.subrace || null,
      );
    }
  }

  const autosave = isEditMode.value
    ? useAutosave<CharacterEditDraft>({
      draft: liveDraft,
      initial: () => cloneDraftValue(liveDraft),
      equal: draftValueEqual,
      save: saveEdit,
      canSave: () => !!existingMember.value && !!serverDraft && !!f.name.trim(),
      errorMessage: "Couldn't save the character",
    })
    : null;

  /** Species spells the character may choose for itself and has not been offered a place for yet. */
  const freeSpeciesPicks = computed(() => (selectedSpecies.value?.granted_spells ?? []).filter(
    (g) => g.spell_id === null && g.min_level <= formLevel.value && (g.subrace === null || g.subrace === (f.subrace || null)),
  ));

  /** Done: write what is pending, then go back to where the player came from. */
  async function finishEditing() {
    await autosave?.saveNow();
    if (autosave?.saveError.value) return; // the status line says what failed; stay so the edit is not lost
    const cameFrom = (router.options.history.state as { back?: string | null }).back;
    if (cameFrom) router.back(); else void router.push(backRoute);
  }

  // ── Species selection ─────────────────────────────────────────────────────────

  /** Drop the languages the current species and subrace grant (used before they change). */
  function dropGrantedLanguages() {
    const current = selectedSpecies.value;
    if (!current) return;
    for (const lang of effectiveLanguages(current, f.subrace)) {
      const idx = f.languages.indexOf(lang);
      if (idx >= 0) f.languages.splice(idx, 1);
    }
  }

  function onSpeciesSelect(id: string) {
    const sp = (allSpecies.value ?? []).find(s => s.id === id);
    const old = selectedSpecies.value;
    f.languages = swapSpeciesLanguages(f.languages, old ? { species: old, subrace: f.subrace } : null, sp ?? null);
    f.species_id = id || null;
    f.subrace = "";
    // A species that leaves its walk to the subrace has none until one is chosen: the default, not the last species'.
    if (sp) f.speed = derivedSpeed.value;
  }

  /** Pick (or clear, with "") a subrace: its speed replaces the walk, its languages swap in. */
  function onSubraceSelect(name: string) {
    const sp = selectedSpecies.value;
    if (!sp) return;
    f.languages = swapSubraceLanguages(f.languages, sp, f.subrace, name);
    f.subrace = name;
    f.speed = derivedSpeed.value;
  }

  // ── Changing the edition ──────────────────────────────────────────────────────
  // The reset for a different edition (see `useCharacterCreationEdition`): it
  // needs the form fields and handlers declared above, hence registered here.
  onEditionChange(() => {
    dropGrantedLanguages();
    if (selectedSpecies.value) f.speed = DEFAULT_WALK_SPEED;
    onSpeciesSelect("");
    onBackgroundSelect("");
  });

  // ── Helpers ───────────────────────────────────────────────────────────────────

  function mod(score: number) { return Math.floor((score - 10) / 2); }

  const profBonus = computed(() => {
    const l = formLevel.value;
    if (l >= 17) return 6; if (l >= 13) return 5; if (l >= 9) return 4; if (l >= 5) return 3; return 2;
  });

  function setSkillProf(key: keyof typeof f.skill_proficiencies, val: SkillProfLevel) {
    f.skill_proficiencies[key] = val;
  }
  function skillBonus(key: keyof typeof f.skill_proficiencies): string {
    const bonus = skillCheckBonus(skillSource.value, key, jack.value);
    return (bonus >= 0 ? "+" : "") + bonus;
  }
  function toggleSave(key: SaveKey) {
    const idx = f.saving_throw_proficiencies.indexOf(key);
    if (idx >= 0) f.saving_throw_proficiencies.splice(idx, 1); else f.saving_throw_proficiencies.push(key);
  }
  function saveBonus(key: SaveKey): string {
    const base  = mod(f[key]);
    const bonus = f.saving_throw_proficiencies.includes(key) ? base + profBonus.value : base;
    return (bonus >= 0 ? "+" : "") + bonus;
  }

  const jack = computed(() => formJackOfAllTrades(
    existingMember.value ? { ruleset: existingMember.value.ruleset, rows: memberClassRows.value ?? null } : null,
  ));

  // The form scores like a member: same rules module as the sheet and the DM's tracker.
  const skillSource = computed<SkillCheckSource>(() => ({
    str: f.str, dex: f.dex, con: f.con, int: f.int, wis: f.wis, cha: f.cha,
    proficiency_bonus: profBonus.value,
    skill_proficiencies: f.skill_proficiencies,
  }));
  const passivePerception    = computed(() => passiveScore(skillSource.value, "perception", jack.value));
  const passiveInsight       = computed(() => passiveScore(skillSource.value, "insight", jack.value));
  const passiveInvestigation = computed(() => passiveScore(skillSource.value, "investigation", jack.value));

  // ── Save ──────────────────────────────────────────────────────────────────────
  // Creating is two acts. Leaving Background saves the character as a classless level 1: its species,
  // background and scores, 8 hit points and its one level unspent, which is a valid character on its own.
  // The class is then taken through the level-up wizard, the same recorder every later level goes through,
  // and `finish` adds the class's own equipment. The table and the background's equipment come with the first save.

  /** The class has been taken (through the level-up wizard), so the Class step is not offered again. */
  const classApplied = ref(false);
  /** The first step still open: a saved character's earlier steps are done, and a class already taken is not asked twice. */
  const firstOpenStep = computed(() => {
    const stepOf = (id: string) => WIZARD_STEPS.findIndex((step) => step.id === id);
    if (classApplied.value) return stepOf("equipment");
    return savedMember.value ? stepOf("class") : 0;
  });
  const landedCampaignId = ref<string | null>(null);
  let attachSettled = false;
  let startingGrantsWritten = false;

  /** Saves the new character, classless, at level 1. Returns whether it is saved. */
  async function createCharacter(): Promise<boolean> {
    if (isEditMode.value || saving.value) return false;
    if (savedMember.value) return true;
    if (blockedByOriginFeatChoices.value) return false;
    if (!f.name.trim()) {
      // Never a silent refusal: the button that asked for this has to hear why nothing happened.
      useToast().error("Give your character a name on the Basics step before creating it.");
      return false;
    }
    saving.value = true;

    try {
      const creatorId = auth.user?.id;
      // An unowned character is not a degraded success: no list view in the app returns one (#738).
      if (!creatorId) throw new Error("You must be signed in to create a character.");
      // The edition step cannot be left without a choice; this is the last line against a character that has none.
      const ruleset = chosenRuleset.value;
      if (!ruleset) throw new Error("Choose an edition before creating the character.");

      // The origin feat comes with the character: its answers and grants are applied here, never by a level.
      const origin = originFeatWrites({
        classChoices: f.class_choices,
        skills: f.skill_proficiencies,
        masteries: f.weapon_masteries,
        tools: f.tool_proficiencies,
        languages: f.languages,
        scores: finalScores.value,
        picks: originFeatChoices.resolved.value,
        featureGrants: originFeatChoices.featureGrants.value,
        featureSpells: originFeatChoices.featureSpells.value,
        classResources: originFeatChoices.classResources.value,
      });
      const { unspent_levels, ...start } = classlessStart({ scores: origin.scores, speed: derivedSpeed.value });

      const basePayload = buildCharacterPayload({
        // The form keeps the scores as typed: the species and background bonuses are in `start`, and added to the form
        // they would be counted a second time by everything that still reads it.
        draft: { form: { ...f, ...start }, portraitUrl: portraitUrl.value, focalPoint: focalPoint.value, slots: spellSlotMaxes },
        existingSlots: null,
        playerNameFallback: auth.membership?.display_name ?? null,
      });
      const created = await create({
        ...basePayload,
        // The feat's effects are columns of the character, never a level's record: the form itself stays as typed.
        class_choices: origin.class_choices,
        skill_proficiencies: origin.skill_proficiencies,
        tool_proficiencies: origin.tool_proficiencies,
        languages: origin.languages,
        weapon_masteries: origin.weapon_masteries,
        class_resources: origin.class_resources,
        unspent_levels,
        ruleset,
        ...resolveCharacterPlacement({
          isDmCreate: isDmCreate.value,
          activeCampaignId: campaign.activeCampaignId,
          creatorId,
        }),
      });
      try {
        if (origin.spellRows.length > 0) {
          const { error: spellError } = await supabase
            .from("character_spells")
            .insert(originFeatSpellInserts(created.id, origin.spellRows), { defaultToNull: false });
          if (spellError) throw spellError;
        }
        if (selectedSpecies.value) {
          await applySpeciesSpellGrants(created.id, selectedSpecies.value, 1, f.subrace || null);
        }
        // The background's equipment is a creation grant of the background, so it is saved with the character
        // and not with whatever class comes later. The class's own bundle is added when the class is known.
        const backgroundEquipment = buildStartingEquipmentPlan({
          className: "",
          classChoice: "a",
          importClass: false,
          backgroundText: selectedBg.value?.equipment ?? null,
          importBackground: importBackgroundEquipment.value,
        });
        if (backgroundEquipment) await recordStartingGrants(created.id, backgroundEquipment);
      } catch (seedErr) {
        // The character is not offered anywhere yet, and a retry would make a second one.
        await supabase.from("party_members").delete().eq("id", created.id);
        throw seedErr;
      }
      savedMember.value = created;
      landedCampaignId.value = created.campaign_id;
      // Seated now, so a character saved at Background is whole: at its table, with its background's equipment.
      // A failure here leaves the saved character as it is and is tried again when creation is finished.
      try {
        await seatAtTable(created);
        await grantStartingEquipment();
      } catch (seatErr) {
        reportHandledError(seatErr, "createCharacter.seat", { characterId: created.id });
        const toast = useToast();
        toast.error(toast.fromError(seatErr, `${f.name.trim()} is saved, but couldn't join the table yet. It is tried again when you finish.`));
      }
      return true;
    } catch (e) {
      // Reported too: a toast alone left a player's five refused saves out of Sentry.
      reportHandledError(e, "createCharacter.save", { ruleset: chosenRuleset.value });
      const toast = useToast();
      toast.error(toast.fromError(e, "Couldn't save the character. Please try again."));
      return false;
    } finally {
      saving.value = false;
    }
  }

  /** Reads the saved character back as it is now (its class, its table). */
  async function readSavedMember() {
    const id = savedMember.value?.id;
    if (!id) return;
    try {
      const { data, error } = await supabase.from("party_members").select("*, level").eq("id", id).single().overrideTypes<PartyMember, { merge: false }>();
      if (error) throw error;
      savedMember.value = data;
    } catch (e) {
      reportHandledError(e, "createCharacter.readBack", { characterId: id });
      const toast = useToast();
      toast.error(toast.fromError(e, "Couldn't read the character back."));
    }
  }

  /** The class was taken through the level-up wizard: read the character back as it is now. */
  async function classTaken() {
    classApplied.value = true;
    await readSavedMember();
  }

  /** What seating the character at its table left to say once creation is finished. */
  let attachedNow = false;
  let equipmentError: unknown = null;

  /**
   * Brings the saved character to the table it was made for, once. A table that does not take its edition leaves
   * it in the pool, and so does a bounce on the attach itself (the DM may have changed the setting since the step
   * was shown). Anything else failing is a real error: nothing is settled, and it is tried again.
   * A failed starting-equipment replay does not fail the seating: the character is there.
   */
  async function seatAtTable(created: PartyMember) {
    const ruleset = chosenRuleset.value;
    if (!ruleset) throw new Error("Choose an edition before creating the character.");
    const joinCampaignId = campaignToAttachAfterCreate(landingCampaign.value, isDmCreate.value);
    if (!joinCampaignId || attachSettled) return;
    const table = campaign.activeCampaign;
    let restsInPool = !!table && !isRulesetAdmissible({ ruleset }, table);
    if (!restsInPool) {
      try {
        await attachCharacter({ partyMemberId: created.id, campaignId: joinCampaignId });
        landedCampaignId.value = joinCampaignId;
        attachedNow = true;
      } catch (attachErr) {
        if (attachErr instanceof StartingEquipmentError) {
          landedCampaignId.value = joinCampaignId;
          attachedNow = true;
          equipmentError = attachErr;
        } else if (parseRulesetBounce(attachErr)) {
          restsInPool = true;
        } else {
          throw attachErr;
        }
      }
    }
    attachSettled = true;
    if (attachedNow) await readSavedMember();
    if (restsInPool) {
      const tableName = table?.name ?? "That table";
      const tableEdition = table ? gameSystemEdition(table.game_system) : undefined;
      const tableRules = table
        ? `plays ${tableEdition ? `the ${rulesetRules(tableEdition)}` : gameSystemLabel(table.game_system)}`
        : "does not take this edition";
      useToast().info(`${f.name.trim()} rests in your pool: ${tableName} ${tableRules}.`);
    }
  }

  /**
   * Grants whatever starting equipment rides on a character already at its table (a DM's roster character is seated
   * from the start; a player's once attached). A character still in the pool keeps it until it first joins a table.
   * A failure is kept for `finish` to report, because the marker is back on the character and the next call retries.
   */
  async function grantStartingEquipment() {
    const created = savedMember.value;
    if (!created?.campaign_id) return;
    try {
      await replayStartingGrants(created.id, created.campaign_id, queryClient);
      equipmentError = null;
    } catch (replayErr) {
      equipmentError = replayErr;
    }
  }

  /** Done: the class's starting equipment joins the background's, the character is seated if it is not yet, and the player goes on. */
  async function finish(levelUp = false) {
    if (!savedMember.value || saving.value) return;
    saving.value = true;
    try {
      // Only the class's bundle is left: it depends on the class taken after the save. It rides on the character
      // beside the background's, which the save already recorded or granted.
      if (!startingGrantsWritten) {
        const classEquipment = buildStartingEquipmentPlan({
          className: savedClassName.value,
          classChoice: classEquipmentChoice.value,
          importClass: importClassEquipment.value,
          backgroundText: null,
          importBackground: false,
        });
        if (classEquipment) await recordStartingGrants(savedMember.value.id, classEquipment);
        startingGrantsWritten = true;
      }

      await seatAtTable(savedMember.value);
      await grantStartingEquipment();
      const created = savedMember.value;

      if (equipmentError) {
        reportHandledError(equipmentError, "createCharacter.startingEquipment", { characterId: created.id });
        useToast().error(`${f.name.trim()} is made, but its starting equipment couldn't be added.`);
      }

      // The review ran inside the attach: a character the table did not approve is seated but benched.
      let benchedChoices = 0;
      if (attachedNow) {
        try {
          benchedChoices = await waitingAfterAttach(created.id);
        } catch (readErr) {
          const toast = useToast();
          toast.error(toast.fromError(readErr));
        }
      }

      await auth.refreshMembership();
      // Campaign-less first: a DM create with no campaign selected lands in the pool, not on a roster (#738).
      void queryClient.invalidateQueries({ queryKey: ["character-pool"] });
      if (benchedChoices > 0) {
        useToast().info(benchedMessage(f.name.trim(), campaign.activeCampaign?.name ?? null, benchedChoices));
      }
      finished.value = true;
      void router.push(createDestination({
        landedCampaignId: landedCampaignId.value, isDmCreate: isDmCreate.value, levelUp,
        benched: benchedChoices > 0, characterId: created.id,
      }));
    } catch (e) {
      reportHandledError(e, "createCharacter.finish", { ruleset: chosenRuleset.value });
      const toast = useToast();
      toast.error(toast.fromError(e, "Couldn't finish the character. Please try again."));
    } finally {
      saving.value = false;
    }
  }

  return {
    // router
    router,
    // auth
    auth,
    // form state
    f, activeTab, wizardStep, saving, finished, scoreMode,
    // edition (new characters): chosen on the first step, never written after create
    chosenRuleset, chooseRuleset, landingCampaign,
    portraitUrl, focalPoint, spellSlotMaxes,
    importBackgroundEquipment,
    classEquipmentChoice, importClassEquipment, classEquipmentPack, startingEquipmentDeferred,
    // the saved character: classless until the level-up wizard gives it a class
    savedMember, classApplied, firstOpenStep, savedClassName, savedClassLabel,
    // ASI (new chars)
    asiMode, customAsi, customAsiTotal, adjustCustomAsi,
    // computed
    isEditMode, isDmCreate, existingMember, memberClassRows, backRoute,
    allBackgrounds,
    speciesChoices, backgroundOptions, selectedSpecies, subraceOptions, onSubraceSelect,
    selectedBg, selectedSubrace,
    pointsRemaining, profBonus,
    derivedSpeed,
    passivePerception, passiveInsight, passiveInvestigation,
    // background skill grants/choices
    bgSkillChoices, bgChosenSkills, bgChoiceLimit, bgFreeSkills,
    // background 2024 ASI choice
    backgroundAsiChoice, backgroundAsiIncomplete,
    // the background's origin feat: null message when it resolves
    originFeat, originFeatMessage,
    // the background's origin feat has not loaded yet: the character cannot be saved
    originFeatPending, finalScores,
    // the origin feat's own choices (Skilled's skills, Magic Initiate's spells), asked on the Background step
    originFeatChoices, blockedByOriginFeatChoices,
    // methods
    formLevel, displayLevel,
    mod, setSkillProf, skillBonus, toggleSave, saveBonus,
    resetSlotsToDefault, onSpeciesSelect, onBackgroundSelect,
    toggleBgSkillChoice,
    createCharacter, classTaken, finish,
    // editing: the form saves itself (null while creating)
    autosave, finishEditing, freeSpeciesPicks,
  };
}

export type CharacterCreationForm = ReturnType<typeof useCharacterCreationForm>;
export const CHARACTER_FORM_KEY: InjectionKey<CharacterCreationForm> = Symbol("characterCreationForm");
