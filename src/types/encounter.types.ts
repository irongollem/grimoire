import type { AppliedCondition } from "./condition.types.ts";
import type { AbilityKey, PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import type { RewardCurrencyPool } from "./quest.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { MonsterSize, MonsterStatBlock } from "./monster.types.ts";
import type { Database, Tables, TablesInsert } from "./database.generated.ts";
export type { RewardCurrencyPool };

// Faction definition — who fights whom
export type FactionDef = {
  id: string;       // "players" | "enemy" | "ally" | "neutral" | custom UUID
  name: string;
  color: string;    // hex color for UI borders/highlights
  hostile_to: string[]; // array of faction ids this faction will attack
};

/** What a token ring needs of a faction. */
export type FactionColor = Pick<FactionDef, "id" | "color">;

export const DEFAULT_FACTIONS: FactionDef[] = [
  { id: "players", name: "Players",  color: "#1C2A4A", hostile_to: ["enemy"] },
  { id: "enemy",   name: "Enemy",    color: "#6B1C1C", hostile_to: ["players", "ally"] },
  { id: "ally",    name: "Ally",     color: "#1A4A1A", hostile_to: ["enemy"] },
  { id: "neutral", name: "Neutral",  color: "#3D3D3D", hostile_to: [] },
];

// A blueprint combatant entry in the encounter (stored in DB as JSONB)
// Either monster_id or npc_id is set, not both.
export type CombatantDef = {
  id: string;           // local UUID for this slot
  monster_id: string | null;
  npc_id: string | null;
  count: number;        // how many of this combatant
  faction_id: string;
  custom_name: string | null;
  /**
   * Optional pre-encounter token positions on the battlefield map. Length
   * matches `count`; null entries spawn at the map origin in the runner.
   * Pure plan data — not consumed until the runner hydrates a fresh
   * encounter state.
   */
  starting_positions?: Array<{ x: number; y: number } | null>;
};

/**
 * An encounter, as `encounters` holds it. Column notes:
 *
 * - `party_member_factions`: memberId/companionId to factionId.
 * - `party_member_ids`, `combatants`, `factions`: nullable columns that every
 *   writer fills (the column defaults are empty), so the domain reads them
 *   as always present.
 * - `library_trap_ids`: library traps (#1060), by slug id. A separate column
 *   beside `trap_ids` because that one is uuid[] with ownership-transfer
 *   rewrites; a library id never needs rewriting. Read both through
 *   `encounterTrapRefs`.
 * - `events`: optional because the list read leaves it out (see
 *   `EncounterListRow`).
 * - `lair_owner_def_id`: references a `CombatantDef.id` in `combatants[]`.
 *   Null means no owner chosen yet.
 * - `audio_theme`: theme label requested from the soundboard when this
 *   fight is on the runner, matched against music playlists tagged with it. Null
 *   leaves audio alone.
 *
 * What the columns mean beyond their type:
 * - `party_member_factions`: memberId/companionId → factionId.
 */
export type Encounter = Omit<
  Tables<"encounters">,
  | "party_member_ids"
  | "party_member_factions"
  | "combatants"
  | "factions"
  | "reward_currency_pools"
  | "events"
  | "ai_provenance"
  | "demo_source"
> & {
  party_member_ids: string[];
  party_member_factions: Record<string, string>;
  combatants: CombatantDef[];
  factions: FactionDef[];
  reward_currency_pools: RewardCurrencyPool[];
  events?: EncounterEvent[];
  ai_provenance?: AiProvenance | null;
};

/**
 * What the campaign encounter list carries (#999). The scripted events and the
 * reward pools are read only when one encounter is opened, so
 * `useEncounters` leaves them out and the sheet, the runner and the editor read
 * the record by id (`useEncounter`). The description, combatant definitions and
 * factions stay: the cards show the description, and the list's difficulty badge, the quest and site attachment pickers and the
 * "used by" lookups all read them for every row.
 */
export type EncounterListRow = Omit<Encounter, "events">;

export const ENCOUNTER_LIST_COLUMNS = [
  "id", "user_id", "campaign_id", "name", "description", "party_member_ids", "companion_ids",
  "party_member_factions", "combatants", "factions", "item_ids", "trap_ids", "library_trap_ids", "reward_currency_pools", "location_id",
  "is_finished", "lair_enabled", "lair_owner_def_id", "audio_theme", "ai_provenance",
  "created_at", "updated_at",
] as const satisfies readonly (keyof EncounterListRow)[];

/** Omitted columns take their defaults: `library_trap_ids` `{}` (#1060), `audio_theme` null (no audio requested). */
export type EncounterInsert = Omit<
  TablesInsert<"encounters">,
  | "id"
  | "user_id"
  | "created_at"
  | "updated_at"
  | "demo_source"
  | "party_member_ids"
  | "party_member_factions"
  | "combatants"
  | "factions"
  | "reward_currency_pools"
  | "events"
  | "ai_provenance"
> & {
  party_member_ids?: string[];
  party_member_factions?: Record<string, string>;
  combatants?: CombatantDef[];
  factions?: FactionDef[];
  reward_currency_pools?: RewardCurrencyPool[];
  events?: EncounterEvent[];
  ai_provenance?: AiProvenance | null;
};
export type EncounterUpdate = Partial<EncounterInsert>;

// How much health info players see for non-PC combatants
export type HealthVisibility = "strategic" | "immersive" | "unknown";

// How much a monster is revealed to players in the initiative tracker
export type RevealState = "hidden" | "unseen" | "revealed";

// Spawn definition for event actions
export type SpawnDef = {
  /** The bestiary monster, or — when `kind` is "npc" — the NPC to bring in.
   *  Named `monster_id` rather than `entity_id` because every pre-#604 row in
   *  `encounters.events` already uses that key and these live in JSONB: a
   *  rename would need a data migration over every encounter ever saved, to
   *  buy nothing. */
  monster_id: string;
  /** Which roster the id points at. ABSENT MEANS "monster" — every event
   *  authored before #604 predates this field, and the runner reads it with
   *  that default, so old rows keep working untouched. The runner could
   *  always bring in an NPC mid-fight (`addNpc`); only the event action had
   *  no way to say so. */
  kind?: "monster" | "npc";
  count: number;
  faction_id: string;
  custom_name?: string;
};

export type EventTrigger =
  | { type: "round_start"; round: number }
  | { type: "combatant_hp_pct"; combatant_def_id: string; pct: number }
  | { type: "combatant_dies"; combatant_def_id: string }
  | { type: "manual" };

export type EventAction =
  | { type: "spawn_combatants"; spawns: SpawnDef[] }
  | { type: "broadcast_message"; message: string }
  /**
   * A hazard or terrain change that stays in play once fired (#604) — a
   * collapsing floor, rising water, choking smoke. It only says so: firing it
   * posts the description and pins a hazard entry in the runner for the rest
   * of the fight. What a hazard DOES is an `effect` action, which a DM writes
   * and confirms; the complication generator writes only this one, so an AI
   * button never applies anything to a combatant.
   */
  | { type: "environment_effect"; label: string; description: string }
  /**
   * Rules an event puts on creatures (#911 wave 7). Firing it changes nothing: it waits in the fight's `pending_events` until the DM
   * applies or skips it. With a `save`, the players roll their own and the DM rolls for the rest, and it lands on those who failed;
   * without one it lands on everyone left in.
   */
  | { type: "effect"; targets: EventTargets; save: EventSave | null; effects: PassiveEffect[] };

export type EventTargets = "everyone" | "party" | "enemies";
// A type alias, not an interface: it is stored inside `encounters.events` (jsonb), and only an alias is assignable to `Json`.
export type EventSave = { ability: AbilityKey; dc: number };

/** An event that came up and waits for the DM (`encounter_state.pending_events`). */
export interface PendingEvent {
  /** This coming-up's own id: an event that fires twice waits twice. */
  id: string;
  event_id: string;
  label: string;
  /** Whether the players may read its name (the event's `is_player_visible`). */
  shown: boolean;
  instance_ids: string[];
  save: EventSave | null;
  effects: PassiveEffect[];
  /** The DM has asked for the saves: the players can roll theirs. */
  asked: boolean;
  /** What was rolled, by instance id: `total` null when the DM only said passed or failed. */
  results: Record<string, { total: number | null; passed: boolean }>;
}

/** A save the DM asked a player's character for, as the player-safe fight row carries it: never the DC, never a verdict. */
export interface PendingSave {
  /** The `PendingEvent` id the save belongs to. */
  id: string;
  /** The event's name when its players may read it, else null. */
  label: string | null;
  ability: AbilityKey;
  instance_id: string;
  name: string;
  party_member_id: string | null;
  /** What the player already sent; null while they have not. */
  total: number | null;
}

/** What an applied event does to a combatant, until the DM ends it or the fight does. Kept on the combatant, never on a sheet. */
export interface FightEffectOnCombatant {
  /** The `PendingEvent` id it came from: ending it ends it everywhere. */
  id: string;
  label: string;
  shown: boolean;
  effects: PassiveEffect[];
}

/** A fired, player-visible scripted beat as the player-safe projection carries it: no trigger, no other actions. */
export type FiredPlayerEvent = {
  id: string;
  name: string | null;
  /** The beat's broadcast message, or null when it broadcasts none. */
  message: string | null;
};

export type EncounterEvent = {
  id: string;
  name: string;
  trigger: EventTrigger;
  actions: EventAction[];
  fire_once: boolean;
  is_player_visible?: boolean;
};

// Wildshape overlay — tracks beast form HP independently; player's real stats are NEVER modified
export type WildshapeState = {
  monster_id: string;
  beast_name: string;
  beast_image_url: string | null;
  /** Current HP in beast form. null = a 2024 form: the character keeps their own HP (plus temp HP). */
  beast_hp: number | null;
  /** Max HP of the beast. null in a 2024 form, same as `beast_hp`. */
  beast_max_hp: number | null;
  beast_ac: string;      // AC of the beast
  /** The beast's size, which sets the druid's token on the battle grid for the form's duration (#1125). Absent on a form taken before sizes were stored. */
  beast_size?: MonsterSize;
  /** The beast's DEX score, which replaces the character's for initiative and DEX checks (#1149). */
  beast_dex: number;
};

/**
 * How often one limited ability (a stat-block entry with a recharge or a
 * per-day count) has been used this fight. Keyed on the combatant by the entry's
 * printed name. DM-only: players never see which of a monster's abilities are
 * spent.
 */
export type ActionUse = {
  /** Times used since it last recharged (or since the fight began). */
  used: number;
  /** "Recharge 5-6": a spent ability rolls a d6 at the start of its owner's turn. */
  recharge?: { min: number; max: number };
  /** "3/Day": exhausted once `used` reaches this. Never resets during combat. */
  per_day?: number;
};

// Live combatant during a run (ephemeral — not stored in DB)
/** What a fight has seen a creature do (`RunCombatant.shown_deeds`). */
export type ShownDeeds = {
  /** Damage it has dealt to others, after their defenses, summed. */
  dealt: number;
  /** Its own turns that have started. */
  turns: number;
  /** Spells it has been seen to cast. */
  cast: number;
  /** Attacks it has been seen to make at range. */
  ranged: number;
  /** Attacks it has been seen to make in melee. */
  melee: number;
};

export type RunCombatant = {
  instance_id: string;      // unique: "m-{defId}-{index}" or "p-{memberId}"
  type: "player" | "monster";
  name: string;
  faction_id: string;
  initiative: number | null;
  hp: number;
  max_hp: number;
  ac: string;
  conditions: AppliedCondition[];
  curses: string[];
  /**
   * What the fight has shown this creature to resist, be immune to or be vulnerable to, keyed by damage type in the
   * lower-case form damage parts use ("fire"), with the damage's bypass properties after a colon when it had any
   * ("slashing:magical"), so a mundane blow glancing off teaches nothing about a magic one. Learned only when a
   * defense changed damage that landed on it, never read from a stat block, and never cleared during a fight.
   * APP CONVENTION: knowledge of the whole fight, not of one side. A blow shrugged off in the open is seen by
   * everyone there, and a creature's own side knows it anyway. A creature run by the game weighs a target's defense
   * in its choosing only through this. DM-only: left out of the players' projection.
   */
  shown_defenses?: Partial<Record<string, "resistant" | "immune" | "vulnerable">>;
  /**
   * What the fight has shown of what this creature DOES (#1021): the damage it has dealt (after defenses), how many of
   * its own turns have started, how many spells it has been seen to cast and how many attacks of each delivery.
   * Written only by the `show_deed` command as each fact happens, never read from a stat block. APP CONVENTION:
   * knowledge of the whole fight, like `shown_defenses`. A creature run by the game weighs what a condition on this
   * creature is worth only through this. DM-only: left out of the players' projection.
   */
  shown_deeds?: ShownDeeds;
  /** What the fight's applied events do to it (#911 wave 7). */
  fight_effects?: FightEffectOnCombatant[];
  death_saves: { successes: number; failures: number };
  // back-references
  monster_id?: string;
  npc_id?: string;
  def_id?: string;
  party_member_id?: string;
  companion_id?: string;
  /**
   * The stat block of a creature the DM made up mid-fight (#1437), which has no `monster_id`, `npc_id` or
   * `companion_id` to read one from. Set only then. DM-only: left out of the players' projection.
   */
  stat_block?: MonsterStatBlock;
  /** The creature's own DEX modifier (a Wild Shape form's is read from `wildshape.beast_dex`). */
  dex_mod: number;
  /**
   * Monsters and NPCs only: a 2024 stat block's printed initiative, which is the
   * whole modifier and replaces `dex_mod`. See `initiativeModifier` in `@/rules/initiative`.
   */
  initiative_bonus?: number | null;
  /**
   * Characters only: what they add to DEX for initiative, `party_members.initiative_bonus`
   * (Alert and similar) plus Jack of All Trades, set when they join the fight (#1149).
   */
  initiative_extra?: number;
  // Set when the monster or NPC had no hit points to read when it joined (an NPC
  // with no stat block): its HP and AC are stand-ins, replaced by the real ones
  // once the DM writes the stat block (`adoptStatBlock` in rules/encounterCombatLogic).
  placeholder_stats?: true;
  portrait_url?: string | null;
  portrait_focal_point?: { x: number; y: number } | null;
  // reveal state — only meaningful for monsters; players are always "revealed"
  reveal_state?: RevealState;
  /**
   * A recorded character who is in the room but not in the fight (the AI table, #1021): a token on the map that
   * never takes a turn, is never attacked or targeted, does not count towards the fight's end, and is listed
   * apart from the turn order.
   */
  bystander?: true;
  // wildshape — only set for player combatants currently wildshaped
  wildshape?: WildshapeState;
  // temp HP — absorbs damage first, doesn't stack with healing
  temp_hp?: number;
  /**
   * Players only: the hit points this fight last read from the character's own row. A row that still says this has not
   * been changed by its player since, so the fight's own `hp` stands (a hit dealt here has not reached the row yet);
   * a different value is the player's change and is adopted. DM-only: left out of the players' projection, which is an allow-list.
   */
  sheet_hp?: number;
  /** Players only: the same memory for `temp_hp` (a hit that spent temporary hit points reaches the row after the fight saves it). */
  sheet_temp_hp?: number;
  /**
   * Players only, with the same reasoning as `sheet_hp`, for each other value the fight both reads from the character's
   * row and writes back to it: the death save tally, the conditions, the beast form and the initiative. A row that still
   * says what the fight last read is not news, so the fight's own value stands until the row really changes. DM-only.
   * `sheet_initiative` is null when the row held none; undefined on every field means never read.
   */
  sheet_death_saves?: { successes: number; failures: number };
  sheet_conditions?: AppliedCondition[];
  sheet_wildshape?: WildshapeState | null;
  sheet_initiative?: number | null;
  // concentration — set when this combatant is concentrating on a spell.
  // Mirrors ConcentrationState on party_members; cleared on short rest / encounter end for monsters.
  concentration?: {
    spellId: string | null;
    spellName: string;
    castAtLevel: number;
    startedRound: number | null;
    appliedEffectIds: string[];
  } | null;
  // Surprise — true on round 1 if the DM flagged this combatant as surprised
  // at combat start. Cleared automatically when they finish their first turn.
  surprised?: boolean;
  // Legendary actions — populated for combatants whose monster stat block has
  // a `legendary_actions` array. Max pool resets at the start of this
  // combatant's turn; other combatants' turns can spend actions from here.
  legendary_action_cap?: number;
  legendary_actions_remaining?: number;
  // Reaction — one per round; cleared when this combatant's own turn starts.
  reactionUsed?: boolean;
  // The turn's own tallies (#1125 decision 10), all cleared when this combatant's turn starts: the feet moved,
  // and whether the action and the bonus action are spent. The Play turn card reads and marks them.
  movement_used?: number;
  action_used?: boolean;
  bonus_used?: boolean;
  /** The last round this combatant had a turn: the next turn goes to the highest in the order without one this round (`nextTurnIndex`). */
  acted_round?: number;
  // VTT battle map — anchor cell (top-left of footprint) on the encounter's
  // location map. Null/undefined = unplaced; the runner stages unplaced
  // combatants near the map origin so the DM can drag them in.
  position?: { x: number; y: number } | null;
  // Cells the token occupies on the grid (0.5 = Tiny, 1 = Small/Medium, 2 = Large,
  // 3 = Huge, 4 = Gargantuan). Baked at spawn time, with `size`, from the source
  // creature so players, who don't have access to the monsters table, render the
  // token at the right footprint. Read it through `combatantFootprint`, which
  // also honours `size_override` and a beast form.
  footprint?: number;
  /** The creature's size, baked at spawn beside `footprint` (#1125 decision 13). */
  size?: MonsterSize;
  /** The DM's Enlarge/Reduce for this fight; wins over `size` and a beast form. */
  size_override?: MonsterSize | null;
  // Limited abilities (recharge, N/day) used so far, keyed by the entry's printed name.
  action_uses?: Record<string, ActionUse>;
};

// ── XP / CR tables (D&D 5e) ──────────────────────────────────────────────────

// About 290 library monsters store a fractional CR as a decimal ("0.25"), the
// rest as the book writes it ("1/4").
export const FRACTION_FOR_DECIMAL: Record<string, string> = { "0.125": "1/8", "0.25": "1/4", "0.5": "1/2" };

export const CR_XP: Record<string, number> = {
  "0": 10, "1/8": 25, "1/4": 50, "1/2": 100,
  "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
  "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900,
  "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000,
  "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
  "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000,
  "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000,
};

export const XP_THRESHOLDS: Record<number, { easy: number; medium: number; hard: number; deadly: number }> = {
  1:  { easy: 25,   medium: 50,   hard: 75,   deadly: 100 },
  2:  { easy: 50,   medium: 100,  hard: 150,  deadly: 200 },
  3:  { easy: 75,   medium: 150,  hard: 225,  deadly: 400 },
  4:  { easy: 125,  medium: 250,  hard: 375,  deadly: 500 },
  5:  { easy: 250,  medium: 500,  hard: 750,  deadly: 1100 },
  6:  { easy: 300,  medium: 600,  hard: 900,  deadly: 1400 },
  7:  { easy: 350,  medium: 750,  hard: 1100, deadly: 1700 },
  8:  { easy: 450,  medium: 900,  hard: 1400, deadly: 2100 },
  9:  { easy: 550,  medium: 1100, hard: 1600, deadly: 2400 },
  10: { easy: 600,  medium: 1200, hard: 1900, deadly: 2800 },
  11: { easy: 800,  medium: 1600, hard: 2400, deadly: 3600 },
  12: { easy: 1000, medium: 2000, hard: 3000, deadly: 4500 },
  13: { easy: 1100, medium: 2200, hard: 3400, deadly: 5100 },
  14: { easy: 1250, medium: 2500, hard: 3800, deadly: 5700 },
  15: { easy: 1400, medium: 2800, hard: 4300, deadly: 6400 },
  16: { easy: 1600, medium: 3200, hard: 4800, deadly: 7200 },
  17: { easy: 2000, medium: 3900, hard: 5900, deadly: 8800 },
  18: { easy: 2100, medium: 4200, hard: 6300, deadly: 9500 },
  19: { easy: 2400, medium: 4900, hard: 7300, deadly: 10900 },
  20: { easy: 2800, medium: 5700, hard: 8500, deadly: 12700 },
};

export function crToXp(cr: string | null | undefined): number {
  if (!cr) return 0;
  const key = String(cr);
  return CR_XP[FRACTION_FOR_DECIMAL[key] ?? key] ?? 0;
}

export function monsterMultiplier(count: number): number {
  if (count === 1) return 1;
  if (count === 2) return 1.5;
  if (count <= 6) return 2;
  if (count <= 10) return 2.5;
  if (count <= 14) return 3;
  return 4;
}

export type DifficultyLabel = "Trivial" | "Easy" | "Medium" | "Hard" | "Deadly" | "Legendary";

export const DIFFICULTY_COLORS: Record<DifficultyLabel, string> = {
  Trivial:    "#6B7280",
  Easy:       "#16A34A",
  Medium:     "#CA8A04",
  Hard:       "#EA580C",
  Deadly:     "#DC2626",
  Legendary:  "#7C3AED",
};

export type DifficultyResult = {
  rawXp: number;
  adjustedXp: number;
  hazardXp: number;
  allyAdjustedXp: number;
  netXp: number;
  multiplier: number;
  allyMultiplier: number;
  enemyCount: number;
  allyCount: number;
  partyThresholds: { easy: number; medium: number; hard: number; deadly: number };
  label: DifficultyLabel;
};

export function calculateDifficulty(
  enemyEntries: { cr: string | null | undefined; count: number }[],
  partyLevels: number[],
  allyEntries: { cr: string | null | undefined; count: number }[] = [],
  hazardXp = 0,
): DifficultyResult {
  // Enemy side
  const enemyCount = enemyEntries.reduce((s, e) => s + e.count, 0);
  const rawXp = enemyEntries.reduce((s, e) => s + crToXp(e.cr) * e.count, 0);
  const multiplier = monsterMultiplier(enemyCount);

  // Adjust enemy multiplier by party size
  let adjustedMultiplier = multiplier;
  if (partyLevels.length < 3) adjustedMultiplier = nextMultiplierTier(multiplier, +1);
  else if (partyLevels.length > 5) adjustedMultiplier = nextMultiplierTier(multiplier, -1);

  const adjustedXp = Math.round(rawXp * adjustedMultiplier);

  // Ally side — apply same count multiplier to reflect action economy value
  const allyCount = allyEntries.reduce((s, e) => s + e.count, 0);
  const allyRawXp = allyEntries.reduce((s, e) => s + crToXp(e.cr) * e.count, 0);
  const allyMultiplier = monsterMultiplier(allyCount);
  const allyAdjustedXp = Math.round(allyRawXp * allyMultiplier);

  // Net XP is what we compare against thresholds
  // Trap/hazard XP is added flat (no count multiplier — static hazards fire once)
  const netXp = Math.max(0, adjustedXp + hazardXp - allyAdjustedXp);

  // Party thresholds = sum of each member's threshold for their level
  const partyThresholds = { easy: 0, medium: 0, hard: 0, deadly: 0 };
  for (const level of partyLevels) {
    const t = XP_THRESHOLDS[Math.min(Math.max(level, 1), 20)] ?? XP_THRESHOLDS[1];
    partyThresholds.easy   += t.easy;
    partyThresholds.medium += t.medium;
    partyThresholds.hard   += t.hard;
    partyThresholds.deadly += t.deadly;
  }

  let label: DifficultyLabel;
  if (netXp === 0)                               label = "Trivial";
  else if (netXp < partyThresholds.easy)         label = "Trivial";
  else if (netXp < partyThresholds.medium)       label = "Easy";
  else if (netXp < partyThresholds.hard)         label = "Medium";
  else if (netXp < partyThresholds.deadly)       label = "Hard";
  else if (netXp < partyThresholds.deadly * 2)   label = "Deadly";
  else                                            label = "Legendary";

  return {
    rawXp, adjustedXp, hazardXp, allyAdjustedXp, netXp,
    multiplier: adjustedMultiplier, allyMultiplier,
    enemyCount, allyCount, partyThresholds, label,
  };
}

function nextMultiplierTier(m: number, dir: 1 | -1): number {
  const TIERS = [1, 1.5, 2, 2.5, 3, 4];
  const idx = TIERS.indexOf(m);
  return TIERS[Math.min(Math.max(idx + dir, 0), TIERS.length - 1)] ?? m;
}

// Live encounter state persisted for real-time player sync
/** The columns of a running `encounter_state` row that the running-list surfaces
 *  read (banner, session rail, encounter lists, initiative widget). */
export type RunningEncounterState = Pick<
  EncounterState,
  "encounter_id" | "is_running" | "current_round" | "active_combatant_index" | "combatants_live" | "started_at" | "session_id"
>;

/** A sphere of magical darkness the DM placed (story 10 of #1073): centre in battle-map image cells (fractional, the
 *  space of the fog and tokens), radius in feet. No light lifts it and darkvision cannot see into it. */
export type MagicalDarknessZone = {
  id: string;
  x: number;
  y: number;
  radius: number;
};

type EncounterStateRow = Tables<"encounter_state">;
type PlayerEncounterStateRow = Database["public"]["Functions"]["get_player_encounter_state"]["Returns"][number];

/**
 * The live state of a fight. One shape for the DM's own `encounter_state` row
 * and for the player-safe projection (`get_player_encounter_state`), so what
 * only one of them carries is optional. The row's server bookkeeping
 * (`owed_writes`, `pending_reaction`, `xp_awarded_at`) is not read here.
 *
 * - `session_id`: the session this combat ran inside (#758). Null for a test
 *   run (`rules/fight/testRun.ts`), the AI table's fights and older rows.
 * - `active_combatant_instance_id`: player-safe projection only. Null when the
 *   active combatant is hidden.
 * - `location_id`: player-safe projection only: the battle location, since
 *   players cannot read the encounter row.
 * - `location_type`, `location_parent_id`: player-safe projection only: the structure of the battle place and
 *   nothing else, so the map can be found on a room's site when the room itself is not listed for the player (#1383).
 * - `fired_player_events`: player-safe projection only: the scripted beats
 *   marked player-visible that have fired.
 * - `faction_colors`: player-safe projection only: each faction's ring colour,
 *   without its name or hostilities.
 * - `magical_darkness`: on the battle map; reaches players through the
 *   player-safe projection.
 * - `version`, `ended_at`, `applied_command_ids`, `lair_fired_rounds`: the
 *   DM's own read of the row only. `version` rises on every update, and a
 *   batch is saved only against the one it loaded (#1201). `ended_at` is when
 *   End combat or Abandon closed the fight; null while it is being set up or
 *   played. `applied_command_ids` are the newest batch ids the server has
 *   applied, so a read can tell which pending batch it already holds.
 */
export type EncounterState = Pick<
  EncounterStateRow,
  | "id"
  | "encounter_id"
  | "campaign_id"
  | "user_id"
  | "is_running"
  | "current_round"
  | "active_combatant_index"
  | "started_at"
  | "updated_at"
> &
  Partial<
    Pick<EncounterStateRow, "session_id" | "ended_at" | "version" | "applied_command_ids" | "lair_fired_rounds">
  > & {
    active_combatant_instance_id?: PlayerEncounterStateRow["active_combatant_instance_id"] | null;
    location_id?: PlayerEncounterStateRow["location_id"] | null;
    location_type?: PlayerEncounterStateRow["location_type"] | null;
    location_parent_id?: PlayerEncounterStateRow["location_parent_id"] | null;
    fired_player_events?: FiredPlayerEvent[];
    /** The saves the DM asked for that a player may answer (`get_player_encounter_state`); the DM's own row has none. */
    pending_saves?: PendingSave[];
    faction_colors?: FactionColor[];
    combatants_live: RunCombatant[];
    events_fired?: string[];
    /** The DM's own read of the row only: the events that came up and wait for the DM (#911 wave 7). */
    pending_events?: PendingEvent[];
    magical_darkness: MagicalDarknessZone[];
  };
