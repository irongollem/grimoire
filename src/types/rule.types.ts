import type { Json, Tables } from "./database.generated.ts";
import type { VersionedContentMetadata } from "./content.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";

// ── SRD rules (shared, read-only from client) ─────────────────────────────────

/** `content` is plain text from Open5e. */
export type LibraryRule = Omit<
  Tables<"library_rules">,
  "ruleset" | "conceptual_key" | "source_document_key" | "source_record_key" | "source_revision" | "source_license" | "provenance"
> &
  VersionedContentMetadata;

// ── Custom rules (per-user) ───────────────────────────────────────────────────

export const RULE_CATEGORIES = [
  "Combat",
  "Exploration",
  "Social",
  "Crafting",
  "Magic",
  "Environment",
  "Economy",
  "Other",
] as const;

export type RuleCategory = (typeof RULE_CATEGORIES)[number];

// ── Tracker bolt-on for custom rules ─────────────────────────────────────────

export type TrackerEffect = {
  type: "speed" | "disadvantage_checks" | "disadvantage_saves" | "exhaustion" | "note" | "save";
  value?: number;          // speed penalty value or exhaustion level
  scope?: string;          // ability check/save scope, e.g. "STR,DEX"
  label: string;           // human-readable label shown on player sheet
  // "save" type only
  ability?: string;        // ability used for the save: CON, DEX, STR, INT, WIS, CHA
  dcBase?: number;         // fixed DC component
  dcAddTracker?: boolean;  // if true, DC = dcBase + current tracker value
};

/** Ability code for ability-relative thresholds, e.g. "CON" = CON modifier. */
export type AbilityCode = "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA";

export type TrackerLevel = {
  value: number | AbilityCode;  // fixed number OR ability modifier used as threshold
  label: string;      // "Unaffected", "Chilled", "Frozen", "Hypothermic"
  color?: string;     // tailwind color name, e.g. "blue", "red"
  effects?: TrackerEffect[];
};

export type TrackerItemTag = {
  tag: string;        // item tag, e.g. "food", "cold_weather_gear"
  delta: number;      // amount to change tracker; negative = reduce
  mode: "on_consume" | "suppresses_rest_tick";
};

export type TrackerTriggers = {
  onLongRest?: number;
  onShortRest?: number;
  itemTags?: TrackerItemTag[];
};

export type DmButton = {
  label: string;           // "Add Exposure", "Warm Up", "Reset Sanity"
  mode?: "delta" | "set"; // "delta" = change by amount (default), "set" = snap to exact value
  delta: number;           // used when mode is "delta"
  setValue?: number;       // used when mode is "set"
  playerVisible?: boolean; // when true, button also appears in the player portal
};

export type TrackerDef = {
  label: string;                // "Cold Exposure", "Hunger Level"
  type: "level" | "points";
  min: number;
  max: number;
  /** Where a character with no saved state starts, e.g. Lucidity 0–10 starting
   *  at 8. Absent means the tracker starts at `min`, same as before this field
   *  existed. Clamped into [min, max] by `trackerInitialValue` — never trust
   *  it directly. */
  start?: number;
  levels?: TrackerLevel[];      // required when type = "level"
  triggers?: TrackerTriggers;
  dmButtons?: DmButton[];
};

type RuleRow = Tables<"rules">;

/** `content` is Tiptap JSON. */
export type Rule = Omit<
  RuleRow,
  "content" | "tracker" | "ai_provenance" | "ruleset" | "conceptual_key" | "source_document_key" | "source_record_key" | "source_revision" | "source_license" | "provenance"
> &
  VersionedContentMetadata & {
    content: object | null;
    tracker: TrackerDef | null;
    ai_provenance?: AiProvenance | null;
  };

export type RuleInsert = Omit<Rule, "id" | "user_id" | "campaign_id" | "created_at" | "updated_at" | "content"> & {
  /** Tiptap JSON. */
  content: Json | null;
};
export type RuleUpdate = Partial<RuleInsert>;

// ── Per-character tracker state ───────────────────────────────────────────────

/**
 * What the columns mean beyond their type:
 * - `rule_key`: set for built-in rules.
 */
export type TrackerState = Tables<"party_member_tracker_state">;

// ── Built-in optional rule toggle (campaign_rules table) ──────────────────────

/** Per-campaign config for a configurable optional rule, keyed by config field.
 *  All current fields are numeric (e.g. the turn timer's duration in seconds). */
export type RuleConfig = Record<string, number>;

export type CampaignRule = Omit<Tables<"campaign_rules">, "config"> & { config: RuleConfig | null };

// ── Built-in optional rule module definition (frontend registry only) ─────────

/** A single tunable parameter a rule exposes to the DM (rendered as a number
 *  input in Campaign Settings → Rules, stored in `campaign_rules.config`). */
export interface RuleConfigField {
  key: string;
  label: string;
  type: "number";
  default: number;
  min?: number;
  max?: number;
  unit?: string;   // e.g. "seconds" — shown next to the input
}

export interface OptionalRuleDef {
  key: string;
  name: string;
  summary: string;           // one-liner for the toggle list
  description: string;       // full text shown in Reliquary
  dmOnly: boolean;
  /** When true, treat the rule as enabled if no campaign_rules row exists (opt-out model). */
  defaultEnabled?: boolean;
  tracker?: Omit<TrackerDef, "dmButtons">;  // pre-configured tracker; dmButtons fixed per module
  /** Tunable parameters shown when the rule is enabled; persisted to `config`. */
  config?: RuleConfigField[];
}
