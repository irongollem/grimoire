-- A trait that makes a character carry as one size larger says so in data (#1288).
--
-- One Fact, One Place (CLAUDE.md): the fact already lives in the trait, as prose. Carrying capacity found it by
-- matching the SPECIES NAME against five hard-coded names (`POWERFUL_BUILD_RACES` in src/lib/utils.ts), so the
-- library's own Loxodon ("Heavy Frame") never doubled, nor did any homebrew or renamed species, whatever its trait
-- said. No new table and no new column: the flag is a key on the trait object that already holds the sentence,
-- inside `traits` jsonb (and a subrace's `traits`), `carries_as_larger: true`. The name list goes with this change.
--
-- Set here for every existing trait, library and homebrew, that says it: the trait is named "Powerful Build", or its
-- text says the character counts as one size larger for its carrying capacity (both phrases, so a trait that only
-- makes a creature larger, or only mentions carrying something, is not flagged). New and edited traits set it in the species editor.

create function pg_temp.flag_carrying_traits(p_traits jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when p_traits is null or jsonb_typeof(p_traits) <> 'array' then p_traits
    else (
      select coalesce(jsonb_agg(
        case
          when jsonb_typeof(t) = 'object'
               and (btrim(lower(t->>'name')) = 'powerful build'
                    or (t->>'description' ~* 'one size larger' and t->>'description' ~* 'carrying capacity'))
            then t || jsonb_build_object('carries_as_larger', true)
          else t
        end order by ord), '[]'::jsonb)
        from jsonb_array_elements(p_traits) with ordinality as e(t, ord))
  end;
$$;

create function pg_temp.flag_carrying_subraces(p_subraces jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when p_subraces is null or jsonb_typeof(p_subraces) <> 'array' then p_subraces
    else (
      select coalesce(jsonb_agg(
        case
          when jsonb_typeof(s) = 'object' and s ? 'traits'
            then s || jsonb_build_object('traits', pg_temp.flag_carrying_traits(s->'traits'))
          else s
        end order by ord), '[]'::jsonb)
        from jsonb_array_elements(p_subraces) with ordinality as e(s, ord))
  end;
$$;

update public.library_species
   set traits = pg_temp.flag_carrying_traits(traits),
       subraces = pg_temp.flag_carrying_subraces(subraces)
 where traits::text ~* 'powerful build|one size larger'
    or subraces::text ~* 'powerful build|one size larger';

update public.species
   set traits = pg_temp.flag_carrying_traits(traits),
       subraces = pg_temp.flag_carrying_subraces(subraces)
 where traits::text ~* 'powerful build|one size larger'
    or subraces::text ~* 'powerful build|one size larger';
