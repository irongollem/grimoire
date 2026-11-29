// Spellcasting over MCP (#1285). An outside agent knows a monster's spells by name, never by the row ids the stored
// `SpellcastingBlock` holds, so the server resolves names on write: `monster`'s `prepareWrite` runs after
// `validateFields`, on create and update alike, and swaps `spellcasting.entries[].spells` for `spell_ids`. It cannot
// live in the field's sync `transform`, which has no database access.

import {
  normaliseSpellName,
  resolveAiSpellcasting,
  unmatchedSpellsAbility,
  type SpellNameIndexEntry,
} from "../../../../src/rules/statBlock/spellcastingByName.ts";
import { structureStatBlock, type ProseStatBlockFields } from "../../../../src/rules/statBlock/structureStatBlock.ts";
import { gameSystemEdition } from "../gameSystem.ts";
import type { ToolContext } from "./tools.ts";

/** Names per `or()` filter: keeps each request line short however many spells a stat block lists. */
const NAMES_PER_QUERY = 25;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * An `ilike` pattern for a name, built from the same normalisation the match uses. Names are untrusted and PostgREST
 * reads `,` `(` `)` `"` `\` `*` `%` in a filter, so nothing but letters, digits and spaces is passed on: every other
 * character becomes `_` (one-character wildcard), which also lets a curly apostrophe find a straight one. The pattern
 * can therefore widen the candidates but never the query's structure, and the code-side `normaliseSpellName` match
 * decides what is a hit.
 */
export function spellNamePattern(name: string): string | null {
  const base = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (normaliseSpellName(base) === "") return null;
  return base.replace(/[^\p{L}\p{N} ]/gu, "_").replace(/ +/g, " ");
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function orIlike(patterns: readonly string[]): string {
  return patterns.map((p) => `name.ilike."${p}"`).join(",");
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T | null {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

interface Scope {
  campaignId: string | null;
  ruleset: string | null;
}

/** The campaign and ruleset a monster's spells are read for; the stored row fills what the write leaves out. */
async function scopeOf(
  ctx: ToolContext,
  fields: Record<string, unknown>,
  existing: { id: string } | null,
): Promise<Scope> {
  let campaignId = typeof fields.campaign_id === "string" ? fields.campaign_id : null;
  let ruleset: string | null = null;
  if (existing) {
    const row = check(
      await ctx.supabase.from("monsters").select("campaign_id, ruleset").eq("id", existing.id).maybeSingle(),
    ) as { campaign_id: string | null; ruleset: string | null } | null;
    // Not found: the update path reports it.
    if (row) {
      campaignId ??= row.campaign_id;
      ruleset = row.ruleset;
    }
  }
  if (ruleset === null && campaignId) {
    const campaign = check(
      await ctx.supabase.from("campaigns").select("game_system").eq("id", campaignId).maybeSingle(),
    ) as { game_system: string | null } | null;
    ruleset = gameSystemEdition(campaign?.game_system) ?? null;
  }
  return { campaignId, ruleset };
}

/** The caller's own spells and the campaign's enabled library spells that could carry these names. */
async function spellIndex(ctx: ToolContext, names: readonly string[], scope: Scope): Promise<SpellNameIndexEntry[]> {
  const patterns = [...new Set(names.map(spellNamePattern).filter((p): p is string => p !== null))];
  if (patterns.length === 0) return [];
  const index: SpellNameIndexEntry[] = [];

  let slugs: string[] | null = null; // null: no campaign, any book
  if (scope.campaignId) {
    const rows = check(
      await ctx.supabase.from("campaign_enabled_sources").select("source_slug").eq("campaign_id", scope.campaignId),
    ) as { source_slug: string }[] | null;
    slugs = (rows ?? []).map((r) => r.source_slug);
  }

  for (const group of chunks(patterns, NAMES_PER_QUERY)) {
    let own = ctx.supabase.from("spells").select("id, name").eq("open5e_import", false).or(orIlike(group));
    own = scope.campaignId ? own.or(`campaign_id.is.null,campaign_id.eq.${scope.campaignId}`) : own.is("campaign_id", null);
    if (scope.ruleset) own = own.or(`ruleset.is.null,ruleset.eq.${scope.ruleset}`);
    for (const row of (check(await own) as { id: string; name: string }[] | null) ?? []) {
      index.push({ id: row.id, name: row.name, is_shared: false });
    }

    if (slugs !== null && slugs.length === 0) continue; // a campaign with no book enabled has no library spells
    let library = ctx.supabase.from("library_spells").select("id, name").or(orIlike(group));
    if (slugs !== null) library = library.in("source", slugs);
    if (scope.ruleset) library = library.eq("ruleset", scope.ruleset);
    for (const row of (check(await library) as { id: string; name: string }[] | null) ?? []) {
      index.push({ id: row.id, name: row.name, is_shared: true });
    }
  }
  return index;
}

/**
 * Resolves a by-name `stat_block.spellcasting` to the stored shape. A stat block without spellcasting, or a write
 * without a stat block, is returned untouched. A name no spell answers to never fails the write: it is listed in a
 * "Spells not in your library" special ability for the DM. Any failed read throws; it is never "no such spell".
 */
export async function resolveMonsterSpellcasting(
  ctx: ToolContext,
  fields: Record<string, unknown>,
  existing: { id: string } | null,
): Promise<Record<string, unknown>> {
  const block = fields.stat_block;
  if (!isRecord(block) || !isRecord(block.spellcasting)) return fields;
  const entries = Array.isArray(block.spellcasting.entries) ? block.spellcasting.entries : [];
  const names = entries.flatMap((e) => (isRecord(e) && Array.isArray(e.spells) ? e.spells : [])).filter(
    (n): n is string => typeof n === "string",
  );

  const index = names.length > 0 ? await spellIndex(ctx, names, await scopeOf(ctx, fields, existing)) : [];
  const { spellcasting, unmatched } = resolveAiSpellcasting(block.spellcasting, index, { keepStoredIds: true });

  const rest = { ...block };
  delete rest.spellcasting;
  const next: Record<string, unknown> = spellcasting ? { ...rest, spellcasting } : rest;
  const left = unmatchedSpellsAbility(unmatched);
  if (!left) return { ...fields, stat_block: next };

  // The block was structured on its way in (`transform`); the new entry is prose, so structure it the same way. The
  // pass keeps every entry's existing `structured`, so nothing already stored is re-parsed.
  const special = Array.isArray(next.special_abilities) ? next.special_abilities : [];
  const withLeft = { ...next, special_abilities: [...special, left] };
  return { ...fields, stat_block: structureStatBlock(withLeft as ProseStatBlockFields) };
}
