-- A stat block's typed `defenses` has one shape, and the write guard now holds every writer to it (#1407).
--
-- Sentry DUNGEON-GRIMOIRE-1C: a script writing over PostgREST with the service role stored
-- `condition_immunities` as `[{"types": [...]}]` (the damage-defense shape) on 8 homebrew plants, and the
-- monster editor crashed lower-casing an object. The MCP server refuses that shape (`defensesProblem` in
-- supabase/functions/_shared/mcp/statBlockShape.ts), but a direct REST or SQL write skipped it.
--
-- `private.guard_stat_block_shape` already runs before every write of a stat block on all five tables that hold
-- one (monsters, library_monsters, npcs, companions, hall_of_heroes), service role included, and already fills a
-- missing `defenses` (#1017). It now also refuses a `defenses` that breaks the contract `Defenses` declares in
-- src/types/statBlock.types.ts: three arrays of {types: string[]}, condition_immunities an array of strings, notes
-- text. Every row on those five tables conformed in production on 3 Dec 2026, so no stored row is refused on its
-- next unrelated save.
--
-- The function below is the current definition with that step added; nothing else in it changes.
--
-- The editor is not taught to tolerate the bad shape: once the guard refuses it, no stored row can carry it, and a
-- reader defending against an impossible row is the "safe fallback" CLAUDE.md rules out.

create or replace function private.guard_stat_block_shape() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  b jsonb := new.stat_block;
  k text;
  l text;
  bad text;
begin
  if b is null or jsonb_typeof(b) <> 'object' then
    return new;
  end if;

  foreach k in array array['damage_resistances', 'damage_immunities', 'damage_vulnerabilities', 'condition_immunities'] loop
    if jsonb_typeof(b -> k) = 'string' and lower(btrim(b ->> k)) not in ('', 'false', '[]') then
      raise exception 'This stat block was saved in an older format. Reload the app and save it again.'
        using errcode = 'check_violation',
              detail = format('%s still holds prose; stat blocks now keep defenses in a typed `defenses` object (#1017).', k);
    end if;
    b := b - k;
  end loop;

  if jsonb_typeof(b -> 'defenses') is distinct from 'object' then
    b := b || jsonb_build_object('defenses', jsonb_build_object(
      'resistances', '[]'::jsonb, 'immunities', '[]'::jsonb, 'vulnerabilities', '[]'::jsonb, 'condition_immunities', '[]'::jsonb
    ));
  end if;

  -- #1407: the typed defenses have one shape, whoever writes them. Each list is checked for being an array
  -- before its elements are read, in separate steps: SQL does not promise to short-circuit an OR, and
  -- jsonb_array_elements raises on a non-array.
  foreach k in array array['resistances', 'immunities', 'vulnerabilities', 'condition_immunities'] loop
    if jsonb_typeof(b -> 'defenses' -> k) is distinct from 'array' then
      bad := k;
    elsif k = 'condition_immunities' then
      if exists (select 1 from jsonb_array_elements(b -> 'defenses' -> k) c where jsonb_typeof(c) <> 'string') then
        bad := k;
      end if;
    elsif exists (
      select 1 from jsonb_array_elements(b -> 'defenses' -> k) e
       where case
               when jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'types') is distinct from 'array' then true
               else exists (select 1 from jsonb_array_elements(e -> 'types') t where jsonb_typeof(t) <> 'string')
             end
    ) then
      bad := k;
    end if;
    if bad is not null then
      raise exception 'This stat block''s defenses are malformed.'
        using errcode = 'check_violation',
              detail = case bad
                when 'condition_immunities' then 'defenses.condition_immunities must be an array of condition names, such as ["Blinded", "Charmed"] (#1407).'
                else format('defenses.%s must be an array of {"types": [damage type, ...]} objects (#1407).', bad)
              end;
    end if;
  end loop;
  if b -> 'defenses' ? 'notes' and jsonb_typeof(b -> 'defenses' -> 'notes') <> 'string' then
    raise exception 'This stat block''s defenses are malformed.'
      using errcode = 'check_violation', detail = 'defenses.notes must be text (#1407).';
  end if;

  foreach l in array array['special_abilities', 'actions', 'bonus_actions', 'reactions', 'legendary_actions', 'lair_actions'] loop
    if jsonb_typeof(b -> l) = 'array' then
      b := jsonb_set(b, array[l], (
        select coalesce(jsonb_agg(
                 case
                   when jsonb_typeof(x.entry) = 'object' and jsonb_typeof(x.entry -> 'structured') is distinct from 'object'
                   then x.entry || jsonb_build_object('structured', jsonb_build_object('kind', 'other', 'source', 'parsed'))
                   when jsonb_typeof(x.entry) = 'object'
                   then x.entry || jsonb_build_object('structured', private.structured_with_condition_ends(x.entry -> 'structured'))
                   else x.entry
                 end
                 order by x.ord
               ), '[]'::jsonb)
          from jsonb_array_elements(b -> l) with ordinality as x(entry, ord)
      ));
    end if;
  end loop;

  new.stat_block := b;
  return new;
end
$$;

