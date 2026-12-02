/** What every Grimoire Options script shares (#1296): the source, how a description is stored, and SQL quoting. */
export const SOURCE_KEY = "grimoire-options";

export type Ruleset = "2014" | "2024";

/** The stored description: an opening paragraph, then the benefits as a list (TipTap JSON, as the Codex saves it). */
export function descriptionOf(intro: string, benefits: readonly string[]): string {
  return JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: intro }] },
      { type: "bulletList", content: benefits.map((b) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: b }] }] })) },
    ],
  });
}

export const recordKey = (key: string, ruleset: Ruleset): string => `${SOURCE_KEY}_${key}_${ruleset}`;

/** A 2014 library spell id from its slug, or the 2024 one. */
export const spellId = (slug: string, ruleset: Ruleset): string => (ruleset === "2014" ? `srd_srd_${slug}` : `srd_srd_2024_${slug}`);

export const q = (s: string): string => `'${s.replace(/'/g, "''")}'`;
export const qj = (v: unknown): string => (v === null ? "null" : `${q(JSON.stringify(v))}::jsonb`);

/** The provenance every row carries, as SQL. */
export const PROVENANCE_SQL = `jsonb_build_object('document', jsonb_build_object('key', '${SOURCE_KEY}', 'publisher', jsonb_build_object('name', 'Dungeon Grimoire')))`;

/** Skips a row the library already holds, so a rerun inserts nothing twice. */
export const NOT_YET_HELD_SQL = ` where not exists (select 1 from public.class_features f
                    where f.user_id is null and f.source_document_key = '${SOURCE_KEY}' and f.source_record_key = v.source_record_key);`;

/**
 * `pg_temp.known_spells(mechanics)`: the mechanics without any granted spell the library lacks. A database without the
 * library (a fresh replay, CI) has none of the ids, and a grant is left out rather than written dangling
 * (supabase/checks/content_integrity.sql); production has every one. `verb` is `create` in the feats migration as it
 * was applied, and `create or replace` after it, since a replay may run both in one session.
 */
export const knownSpellsFunctionSql = (verb: "create" | "create or replace"): string => `-- A spell a feat grants outright is named by its library id, which a database without the library (a fresh replay, CI) lacks:
-- such a grant is left out rather than written dangling (supabase/checks/content_integrity.sql). Production has every one.
${verb} function pg_temp.known_spells(m jsonb) returns jsonb language sql stable as $$
  select case
    when jsonb_typeof(m #> '{grants,spells}') is distinct from 'array' then m
    else coalesce(
      (select jsonb_set(m, '{grants,spells}', jsonb_agg(g.value order by g.ordinality))
         from jsonb_array_elements(m #> '{grants,spells}') with ordinality g
        where exists (select 1 from public.library_spells s where s.id = g.value ->> 'spell_id')
       having count(*) > 0),
      m #- '{grants,spells}')
  end
$$;
`;
