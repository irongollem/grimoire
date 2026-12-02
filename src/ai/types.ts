import type { NpcStatus, NpcRelationship, SpellcastingAbility, SpellcastingBlock } from "@/types/npc.types";
import type { MonsterType, MonsterSize, MonsterStatBlock } from "@/types/monster.types";
import type { ProseStatBlockFields } from "@/rules/statBlock/structureStatBlock";
import type { ItemType, ItemRarity } from "@/types/item.types";
import type { ItemRecharge } from "@/types/itemRules.types";import type { SpellSchool } from "@/types/spell.types";
import type { DamageRoll } from "@/systems/dnd5e/dice/damageExpression";
import type { TrapType, TrapTrigger, TrapResetType, TrapSaveType, DamageEntry } from "@/types/trap.types";
import type { AiProvenance } from "@/ai/provenance";
import type { ItemArmor, WeaponMagic } from "@/types/itemRules.types";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

export interface NpcAiResult {
  name: string;
  race: string;
  alignment: string;
  age: string;
  occupation: string;
  /** Plain text — convert to Tiptap JSON before writing to form */
  appearance: string;
  personality: string;
  /** Plain speech cues for the DM, kept as text rather than rich text. */
  voice: string;
  backstory: string;
  notes: string;
  status: NpcStatus;
  relationship: NpcRelationship;
  tags: string[];
  /** Single-subject portrait description for image generation */
  true_portrait_prompt: string;
  /** Populated when alter ego was requested — edit instructions for the disguise portrait */
  disguise_image_prompt?: string;
  /** AI-suggested name for the NPC's disguise */
  disguise_name?: string;
  /** Present when the server attached provenance to the draft. */
  ai_provenance?: AiProvenance;
}

export interface NpcAiGenerated extends NpcAiResult {
  portrait_url: string | null;
  /** Populated when alter ego generation was requested */
  disguise_portrait_url?: string | null;
}

/**
 * A generated stat block, as the model writes it: prose. The four damage and
 * condition modifier lines are strings and each action is `{ name, description }`.
 * Callers store it through `structureStatBlock` (#1017); the model is never asked
 * for the structured payload.
 */
export type AiMonsterStatBlock = Omit<MonsterStatBlock, keyof ProseStatBlockFields | "spellcasting"> &
  ProseStatBlockFields & { spellcasting?: AiSpellcasting };

/**
 * Spellcasting as the model writes it (#1285): spell NAMES. The stored `SpellcastingBlock` holds spell row ids,
 * which the model would invent, so the client resolves these names against the spell index
 * (`resolveAiSpellcasting`) before anything is stored. Untrusted until then.
 */
export interface AiSpellcasting {
  ability?: SpellcastingAbility;
  save_dc?: number;
  attack_bonus?: number;
  entries: { frequency: string; spells: string[] }[];
}

export interface MonsterAiResult {
  name: string;
  monster_type: MonsterType;
  size: MonsterSize;
  alignment: string;
  habitat: string | null;
  tags: string[];
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  /** Plain text — convert to Tiptap JSON before writing to form */
  notes: string;
  stat_block: AiMonsterStatBlock;
  /** Subject description for image generation */
  image_prompt: string;
  /** Built by `generate-entity-text`. */
  ai_provenance?: AiProvenance;
}

/** What `generate()` returns: the stat block carries the stored spellcasting shape, spell names already resolved. */
export interface MonsterAiGenerated extends Omit<MonsterAiResult, "stat_block"> {
  stat_block: Omit<AiMonsterStatBlock, "spellcasting"> & { spellcasting?: SpellcastingBlock };
  image_url: string | null;
}

export interface ItemAiResult {
  name: string;
  item_type: ItemType;
  subtype: string | null;
  rarity: ItemRarity;
  requires_attunement: boolean;
  attunement_requirements: string | null;
  weight: string | null;
  cost: string | null;
  damage_rolls: DamageRoll[] | null;
  /** The mundane armour or shield, as data; vetted by `generate-entity-text`. A magic bonus is an effect. */
  armor: ItemArmor | null;
  /** What the item does while held: the passive effects that survived `vetGeneratedItemRules`. */
  effects: PassiveEffect[];
  /** A weapon's or ammunition's own magic, vetted by `generate-entity-text`; null for anything else. */
  weapon?: WeaponMagic | null;
  properties: string[];
  /** 2024 PHB Weapon Mastery property (weapons only) — normalized via normalizeAiItemMastery before use */
  mastery?: string | null;
  weapon_range: string | null;
  versatile_damage: string | null;
  charges: number | null;
  /** The recharge as data (#1403); the generator's answer is read with `parseItemRecharge`, so anything else is none. */
  recharge: ItemRecharge | null;
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  /** Physical appearance before magical identification — null for mundane items */
  mundane_description: string | null;
  /** Precise D&D 5e mechanical benefits — concatenated into description before use */
  game_benefits: string;
  /** DM-facing curse text — null for non-cursed items */
  curse_description: string | null;
  tags: string[];
  /** Subject description for image generation */
  image_prompt: string;
  /** Built by `generate-entity-text`. */
  ai_provenance?: AiProvenance;
}

export interface ItemAiGenerated extends ItemAiResult {
  image_url: string | null;
}

export interface PuzzleAiResult {
  name: string;
  puzzle_type: string;
  difficulty: string;
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  hints: Array<{ order: number; text: string }>;
  /** Plain text — convert to Tiptap JSON before writing to form */
  solution: string;
  skill_checks: Array<{ skill: string; dc: number }>;
  success_outcome: string;
  failure_consequence: string;
  tags: string[];
  /** Plain text — convert to Tiptap JSON before writing to form */
  notes: string;
  /** Room illustration description for image generation */
  image_prompt: string;
  /** Attached by buildAiProvenance(). */
  ai_provenance?: AiProvenance;
}

export interface PuzzleAiGenerated extends PuzzleAiResult {
  image_url: string | null;
}

export interface SpellAiResult {
  name: string;
  level: number;
  school: SpellSchool;
  /** From CASTING_TIME_OPTIONS or "Special" */
  casting_time: string;
  /** Trigger text for Reaction, or full text if Special. Null otherwise. */
  casting_time_custom: string | null;
  /** From RANGE_OPTIONS or "Special" */
  range: string;
  range_custom: string | null;
  /** Subset of ["V","S","M"] */
  components: string[];
  /** Material component description (no parens). Null when "M" not present. */
  material: string | null;
  /** From DURATION_OPTIONS or "Special" */
  duration: string;
  duration_custom: string | null;
  concentration: boolean;
  ritual: boolean;
  /** ranged_spell | melee_spell | save | automatic | none */
  attack_type: string | null;
  /** STR | DEX | CON | INT | WIS | CHA — only when attack_type === "save" */
  save_attribute: string | null;
  /** half | negates | special — only when attack_type === "save" */
  save_effect: string | null;
  /** Per-instance damage rolls; null when the spell deals no damage */
  damage_rolls: DamageRoll[] | null;
  healing_dice: string | null;
  target_description: string | null;
  /** sphere | cone | line | cylinder | cube | emanation */
  aoe_shape: string | null;
  aoe_size: string | null;
  /** What the spell does to a creature besides damage; unchecked until `spellInsertFromAi` vets it against the description. */
  condition_effect?: unknown;
  /** Plain text — populated directly into the description field */
  description: string;
  /** Plain text "At Higher Levels" paragraph; null for cantrips/non-scaling */
  higher_levels: string | null;
  classes: string[];
  tags: string[];
  /** Effect-in-flight description for image generation */
  image_prompt: string;
  /** Built by `generate-entity-text`. */
  ai_provenance?: AiProvenance;
}

export interface SpellAiGenerated extends SpellAiResult {
  image_url: string | null;
}

export interface TrapAiResult {
  name: string;
  trap_type: TrapType;
  trigger_type: TrapTrigger;
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  effect_description: string;
  detection_dc: number | null;
  disarm_dc: number | null;
  attack_bonus: number | null;
  save_type: TrapSaveType | null;
  save_dc: number | null;
  damage_entries: DamageEntry[];
  reset_type: TrapResetType;
  cr: string | null;
  trap_hp: number | null;
  trap_ac: number | null;
  tags: string[];
  /** Plain text — convert to Tiptap JSON before writing to form */
  notes: string;
  /** Subject description for image generation */
  image_prompt: string;
  /** Present when the server attached provenance to the draft. */
  ai_provenance?: AiProvenance;
}

export interface TrapAiGenerated extends TrapAiResult {
  image_url: string | null;
}

export interface FactionAiResult {
  name: string;
  faction_type: string;
  alignment: string;
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  tags: string[];
  /** Square emblem description for image generation */
  image_prompt: string;
  /** Built by `generate-entity-text`. */
  ai_provenance?: AiProvenance;
}

export interface FactionAiGenerated extends FactionAiResult {
  image_url: string | null;
}

export interface LocationAiResult {
  name: string;
  /** Plain text — convert to Tiptap JSON before writing to form */
  description: string;
  /** Short player-facing summary — plain text */
  player_summary: string;
  tags: string[];
  /** Plain text DM notes */
  notes: string;
  /** Atmospheric illustration description for image generation */
  image_prompt: string;
  /** Top-down spatial description for map generation */
  map_prompt: string;
  /** Present when the server attached provenance to the draft. */
  ai_provenance?: AiProvenance;
}

export interface LocationAiGenerated extends LocationAiResult {
  image_url: string | null;
  map_url: string | null;
}

/**
 * One beat in a generated hook's story spine (#822). The generator's own
 * system prompt (`ai_system_prompts`, generator_type="quest") asks for this
 * directly now — this is not an addition layered on top of an older shape.
 * `key` is a model-invented local identifier used only to join `routes` and
 * each objective's `raised_by` to this beat — it never reaches the database.
 * `kind` is unvalidated model output: anything other than one of
 * `QUEST_BEAT_KINDS` is normalized to "neutral" before it is written (see
 * src/lib/quests/spine.ts).
 */
export interface QuestSpineBeatResult {
  key: string;
  title: string;
  /** Plain text — convert to Tiptap JSON via toTiptapJson() before storing */
  dm_content: string;
  /**
   * The passage a DM reads out at the table, plain text, distinct from the
   * `dm_content` guidance around it. Optional because the three producers differ
   * in what they can honestly supply, not because there are two shapes:
   *
   * - The **whole-quest generator** leaves it empty. Invented prose has no
   *   boxed text, and asking a model to write some produces read-aloud copy
   *   for a scene the DM has not yet agreed to.
   * - The **importer** (#829) fills it, because a published adventure marks its
   *   boxed text explicitly — D&D Beyond emits `<aside class="read-aloud-text">`
   *   — so this is transcription rather than invention.
   * - The **per-beat fill** (`quest_beat`, "Fill with AI" on the beat page)
   *   writes it. The generator's reasoning does not carry over: that was about
   *   whole-quest generation inventing scenes nobody asked for, and a fill is
   *   one scene the DM has explicitly asked the model to write, grounded in
   *   the beats on either side of it.
   *
   * Adding it here rather than to an importer-only beat type is deliberate:
   * `quest_beats.read_aloud` is one column with one meaning, and a second beat
   * shape for the second producer is exactly the fork epic #780 exists to undo.
   */
  read_aloud?: string;
  /**
   * The two lines a player is shown for this beat, plain text on the wire: `rumor_text`
   * while it is rumoured (what the party hears before the scene happens),
   * `reveal_text` once it is revealed (what they know after it has). Written
   * to the `quest_beats` columns of the same names, which hold Tiptap JSON:
   * `writeQuestSpine` converts them.
   *
   * Unlike `read_aloud`, **every** producer writes both. They are the only
   * thing a player ever sees of a beat: `playerThreads.ts` drops a revealed
   * beat with no reveal copy outright, so a spine that arrives without them is
   * a quest the DM cannot show anyone until every beat has been retyped by
   * hand. They are always the model's own words, never a passage lifted from
   * a source: transcribed prose has exactly one home, `read_aloud`, which no
   * player-facing read returns.
   *
   * Optional only because a response is untrusted. An omitted or blank value
   * lands as `null`, which the beat's prep gaps then name.
   */
  rumor_text?: string;
  reveal_text?: string;
  kind: string;
}

/** A directed route between two of a hook's `beats`, referenced by `key`. */
export interface QuestSpineRouteResult {
  from: string;
  to: string;
  kind?: "choice" | "parallel" | null;
  label?: string | null;
  note?: string | null;
}

/**
 * One concrete goal the party is pursuing — what epic #780 means by
 * "objective" (state), as distinct from a beat (an event). `raised_by` names
 * the `key` of the beat where the party learns of (or becomes able to
 * pursue) this goal: the one named by the hook's first/opening beat lands
 * `pending`; one named only by a later beat lands `dormant`, since the party
 * hasn't been sent down that branch yet; one left unwired (absent, blank, or
 * naming a beat the hook never declared) lands `pending` too — conservative,
 * so the DM never loses an objective the model forgot to wire in. See
 * deriveObjectiveStatuses in src/lib/quests/spine.ts.
 */
export interface QuestObjectiveResult {
  description: string;
  raised_by?: string | null;
}

export interface QuestHookResult {
  title: string;
  /** Player-facing, one sentence, plain text — mirrors the database's own
   *  `quests_summary_is_one_line` check (<=280 chars, no line breaks; see
   *  QUEST_SUMMARY_MAX in src/lib/quests/summary.ts). */
  summary: string;
  /**
   * 3-5 beats forming the hook's story spine (#822) — replacing the single
   * "Opening beat" + flat all-`pending`-objectives shape the generator used
   * to produce. Optional because a malformed or partial response can still
   * omit it; when that happens the quest and its objectives are still
   * created, with no beat manufactured to paper over the gap — see
   * useCreateQuestFromHook.
   */
  beats?: QuestSpineBeatResult[];
  /** Routes between `beats`, referenced by key. Optional for the same reason
   *  `beats` is. */
  routes?: QuestSpineRouteResult[];
  objectives: QuestObjectiveResult[];
  tags: string[];
  /**
   * Names of campaign NPCs/locations/factions the hook references, resolved
   * client-side (see resolveGeneratedEntities) against the DM's own campaign
   * data. Only the server (generate-quest) retrieval path populates these —
   * older responses lack them entirely, so all three
   * are optional and every consumer must tolerate absence.
   */
  npcs?: string[];
  locations?: string[];
  factions?: string[];
}

export interface QuestHooksAiResult {
  hooks: QuestHookResult[];
  /** One provenance record for the whole batch — every hook in `hooks` came from the same call. */
  ai_provenance?: AiProvenance;
}

/** One AI-generated roll-table entry — ranges are inclusive, no client `id` yet. */
export interface RollTableEntryAiResult {
  /** Inclusive range start (1..die max). */
  min: number;
  /** Inclusive range end (>= min, <= die max). */
  max: number;
  /** Short evocative result the DM reads at the table. */
  label: string;
  /** Optional DM-facing guidance (creatures, DCs, escalation). */
  notes?: string | null;
}

export interface RollTableAiResult {
  name: string;
  /** One-sentence description of when to roll on this table — plain text. */
  description: string;
  tags: string[];
  entries: RollTableEntryAiResult[];
  /**
   * Names of campaign NPCs/locations/factions the table references, resolved
   * client-side (see resolveGeneratedEntities) against the DM's own campaign
   * data. Only the server (generate-roll-table) retrieval path populates
   * these — older responses lack them entirely, so
   * all three are optional and every consumer must tolerate absence.
   */
  npcs?: string[];
  locations?: string[];
  factions?: string[];
  /** Present when the server attached provenance to the draft. */
  ai_provenance?: AiProvenance;
}

/**
 * One AI-generated loot-table entry (#602). Deliberately the AI-facing shape,
 * not `LootEntry`: the model returns an item NAME, which the client resolves
 * to a real `items` row before anything is persisted (see
 * resolveGeneratedLoot). Fields are optional per `type` — an item entry has no
 * coin amounts, a currency entry has no item_name — and the model is not
 * trusted to get that right, so every consumer validates rather than assumes.
 */
export interface LootEntryAiResult {
  type: "item" | "currency" | "random";
  /** type "item": the exact name of a vault item. Resolved by name, never an id. */
  item_name?: string;
  /** type "random": required rarity filter for the roll-time pick. */
  rarity?: string;
  /** type "random": optional item-type narrowing. */
  item_type_filter?: string | null;
  /** type "currency": optional label shown in chat (e.g. "Belt pouch"). */
  currency_label?: string | null;
  /** 1–100. Each entry is checked independently — this is not a d100 range. */
  drop_chance: number;
  /** Quantity dice ("2d4"); mutually exclusive with fixed_qty. */
  dice?: string | null;
  /** Fixed quantity; used when `dice` is absent. */
  fixed_qty?: number | null;
  notes?: string | null;
  /** type "currency": whole coins per denomination key of the campaign's currency. */
  coins?: Record<string, number>;
}

export interface LootTableAiResult {
  name: string;
  /** One-sentence description of whose hoard this is — plain text. */
  description: string;
  tags: string[];
  entries: LootEntryAiResult[];
  /** Echoed back by the server so the created table carries the tier the DM asked for. */
  cr_tier?: string;
  /**
   * False when retrieval was unavailable (no embedding vendor, backfill not
   * run, provider outage) and the model generated without the vault block.
   * The panel uses it to explain unresolved names as "not grounded" rather
   * than letting them read as a resolution bug.
   */
  grounded?: boolean;
  ai_provenance?: AiProvenance;
}

/**
 * A PROPOSED mid-fight complication (#604) — never an applied one. Everything
 * here is resolved and clamped by resolveGeneratedComplication before the DM
 * sees it, and nothing reaches the encounter until they approve the preview.
 *
 * `reinforcements` and `environment` are both optional and both routinely
 * absent: a complication can be pure narration. Consumers must tolerate
 * either being missing rather than treating the shape as guaranteed.
 */
export interface ComplicationAiResult {
  /** Event name for the runner's EVENTS list. */
  name: string;
  /** Read-aloud text. The one field the server insists on. */
  narration: string;
  reinforcements?: { name: string; count?: number; side?: string; role?: string | null }[];
  environment?: { label: string; description: string } | null;
  /** Echoed by the server so the panel knows which button produced this. */
  mode?: "complication" | "reinforcements";
  /**
   * False when bestiary retrieval was unavailable, so creature names are the
   * model guessing rather than a real roster. Lets the panel distinguish "your
   * campaign doesn't have that creature" from "the index isn't built yet".
   */
  grounded?: boolean;
  ai_provenance?: AiProvenance;
}

export interface EncounterCombatantAiResult {
  /** Monster name as the AI wrote it — resolved against the Bestiary by name. */
  name: string;
  count: number;
  /** Tactical role label, e.g. "Leader", "Archer". */
  role: string;
}

export interface EncounterAiResult {
  name: string;
  /** easy | medium | hard | deadly — the tier the AI actually built. */
  difficulty: string;
  environment: string;
  tactics: string;
  twist: string;
  combatants: EncounterCombatantAiResult[];
  /** Present when the server attached provenance to the draft. */
  ai_provenance?: AiProvenance;
}
