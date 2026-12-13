import { toTiptapJson } from "@/lib/tiptap/markdownToTiptap";
import { LANGUAGE_GROUPS, TOOL_PROFICIENCY_GROUPS, type ProficiencyGroup } from "@/lib/proficiency-lists";
import { originFeatByName, parseOriginFeatText } from "@/lib/library/originFeatByName";
import type { ClassFeature } from "@/types/feature.types";
import {
  ABILITY_SCORE_KEYS,
  type AbilityScoreKey,
  type BackgroundGrants,
  type BackgroundInsert,
  type GearGrant,
} from "@/types/background.types";
import type { ItemIndexEntry } from "@/types/item.types";
import { SKILLS } from "@/types/party.types";
import type { AiProvenance } from "@/ai/provenance";
import type { RulesetKey } from "@/types/ruleset.types";

/** What `generate-entity-text` returns for the `background` generator (untrusted). */
export interface BackgroundAiResult {
  name?: unknown;
  description?: unknown;
  skill_proficiencies?: unknown;
  tool_proficiencies?: unknown;
  languages?: unknown;
  equipment?: unknown;
  /** `[{ name, quantity }]` in standard item names, asked for by `BACKGROUND_EQUIPMENT_PROMPT`. */
  equipment_items?: unknown;
  /** "10 gp", or null. */
  equipment_coins?: unknown;
  feature_name?: unknown;
  feature_description?: unknown;
  feat_grant_name?: unknown;
  asi_ability_trio?: unknown;
  suggested_characteristics?: unknown;
  tags?: unknown;
  ai_provenance?: AiProvenance;
}

const MAX_SKILLS = 2;
const MAX_TAGS = 6;

function flatten(groups: readonly ProficiencyGroup[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of groups) for (const item of g.items) map.set(item.toLowerCase(), item);
  return map;
}
const TOOL_NAMES = flatten(TOOL_PROFICIENCY_GROUPS);
const LANGUAGE_NAMES = flatten(LANGUAGE_GROUPS);
const SKILL_BY_LOWER = new Map(SKILLS.flatMap((s) => [
  [s.label.toLowerCase(), s.label] as const,
  [s.key, s.label] as const,
]));

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function richOrNull(v: unknown): string | null {
  const t = text(v);
  return t ? toTiptapJson(t) : null;
}

function pick(raw: unknown, names: Map<string, string>, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (out.length >= max) break;
    const canonical = names.get(text(item).toLowerCase());
    if (canonical && !out.includes(canonical)) out.push(canonical);
  }
  return out;
}

/** Real skill labels only ("Sleight of Hand"), distinct, at most two. */
export function sanitizeSkills(raw: unknown): string[] {
  return pick(raw, SKILL_BY_LOWER, MAX_SKILLS);
}

/** Exactly three distinct abilities (full lowercase names), else null. */
export function sanitizeAbilityTrio(raw: unknown): AbilityScoreKey[] | null {
  if (!Array.isArray(raw)) return null;
  const out: AbilityScoreKey[] = [];
  for (const item of raw) {
    const key = ABILITY_SCORE_KEYS.find((k) => k === text(item).toLowerCase());
    if (key && !out.includes(key)) out.push(key);
  }
  return out.length === 3 ? out : null;
}

function tags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const t = text(item).toLowerCase();
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** A library row the gear names resolve against: the table's edition, from the enabled books. */
export type GearIndexEntry = Pick<ItemIndexEntry, "id" | "name" | "source_document_key">;

const MAX_GEAR_QUANTITY = 99;
const COIN_RE = /^(\d{1,4})\s*(cp|sp|ep|gp|pp)$/i;
/** The 2024 rules give every background the same second choice: 50 GP instead of the gear. */
const GOLD_INSTEAD_2024 = "50 GP";

/**
 * The model's gear names, resolved to library rows once, here, where the row is built (#1443). An exact name only,
 * case-insensitive, preferring the core books when several books carry the name. A name no row has is left out of
 * the grant: it is still in the equipment prose, and the DM can add it in the editor. Null when nothing resolves.
 */
export function gearGrantsFromAi(
  ai: Pick<BackgroundAiResult, "equipment_items" | "equipment_coins">,
  items: readonly GearIndexEntry[],
  ruleset: RulesetKey,
): BackgroundGrants | null {
  const core = new Set(["grimoire-bundled", `srd-${ruleset}`]);
  const byName = new Map<string, GearIndexEntry>();
  for (const item of items) {
    const key = item.name.trim().toLowerCase();
    const held = byName.get(key);
    if (!held || (!core.has(held.source_document_key ?? "") && core.has(item.source_document_key ?? ""))) byName.set(key, item);
  }

  const grants: GearGrant[] = [];
  for (const entry of Array.isArray(ai.equipment_items) ? ai.equipment_items : []) {
    if (!entry || typeof entry !== "object") continue;
    const { name, quantity } = entry as { name?: unknown; quantity?: unknown };
    const row = byName.get(text(name).toLowerCase());
    if (!row) continue;
    const count = typeof quantity === "number" && Number.isInteger(quantity) ? Math.min(Math.max(quantity, 1), MAX_GEAR_QUANTITY) : 1;
    const held = grants.find((g) => g.library_item_id === row.id);
    if (held) held.quantity = Math.min(held.quantity + count, MAX_GEAR_QUANTITY);
    else grants.push({ library_item_id: row.id, quantity: count });
  }
  const coin = text(ai.equipment_coins).match(COIN_RE);
  const coins = coin && Number(coin[1]) > 0 ? [`${Number(coin[1])} ${coin[2].toUpperCase()}`] : [];
  if (grants.length === 0 && coins.length === 0) return null;
  return { a: { items: grants, coins }, b: ruleset === "2024" ? { items: [], coins: [GOLD_INSTEAD_2024] } : null };
}

/**
 * Turn the model's background JSON into a row the backgrounds table accepts,
 * shaped for the table's edition. 2014: two skills, two tools or
 * languages between them, a feature, no feat and no ability trio. 2024: two skills, one
 * tool, an origin feat and a three-ability trio, no feature.
 */
export function backgroundInsertFromAi(
  ai: BackgroundAiResult,
  ctx: {
    ruleset: RulesetKey;
    /** The feats the origin feat is resolved against, at this boundary: the row's id is stored, never the model's spelling. */
    feats: readonly ClassFeature[];
    /** The library items the gear names are resolved against, at this boundary, like the feat. */
    items: readonly GearIndexEntry[];
  },
): BackgroundInsert {
  const is2024 = ctx.ruleset === "2024";
  // 2014: two proficiencies beyond the skills, from tools and languages combined
  // (a tool and a language, two languages, two tools). 2024: exactly one tool and
  // no languages, which the 2024 rules choose separately at character creation.
  const tools = pick(ai.tool_proficiencies, TOOL_NAMES, is2024 ? 1 : 2);
  const languages = is2024 ? [] : pick(ai.languages, LANGUAGE_NAMES, 2 - tools.length);
  const featName = is2024 ? text(ai.feat_grant_name) || null : null;
  const featureName = is2024 ? null : text(ai.feature_name) || null;
  const named = parseOriginFeatText(featName);
  const originFeat = originFeatByName(named, ctx.feats, ctx.ruleset);

  return {
    name: text(ai.name),
    description: richOrNull(ai.description),
    skill_proficiencies: sanitizeSkills(ai.skill_proficiencies),
    tool_proficiencies: tools,
    languages,
    equipment: richOrNull(ai.equipment),
    equipment_grants: gearGrantsFromAi(ai, ctx.items, ctx.ruleset),
    // The model's feature is words only: its rules are the DM's to set in the editor.
    feature: featureName ? { name: featureName, description: richOrNull(ai.feature_description) ?? "", mechanics: {} } : null,
    asi_ability_trio: is2024 ? sanitizeAbilityTrio(ai.asi_ability_trio) : null,
    origin_feat: originFeat,
    // A feat the books do not have is not stored as a name: the grant is left empty and the DM is told to pick again.
    origin_feat_unresolved: named && !originFeat ? featName : null,
    suggested_characteristics: richOrNull(ai.suggested_characteristics),
    tags: tags(ai.tags),
    source: "Grimoire:AI",
    image_url: null,
    focal_point: null,
    ruleset: ctx.ruleset,
    ai_provenance: ai.ai_provenance ?? null,
  };
}
