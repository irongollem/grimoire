-- `storage_stems_in_use` finds named files by path, not by a pattern of every stem (#1422).
--
-- The first version (20261208221812) matched one regular expression, an alternation of every stem asked about,
-- against every text column. On production, 9 Dec 2026, that cost about 1.6 s plus 135 ms a stem: real stems share
-- only their folder (`srd/`), which library rows name thousands of times, so the engine tried every branch at each
-- one. Fifty stems took 8.3 s, past the 8 s statement_timeout every API call gets, so the nightly drain, the art
-- picker's delete and the library sweep all failed. A `LIKE ANY` prefilter was slower still (34 s for 200).
--
-- Now each column is read once with a single fixed pattern that pulls out every path in it (segments of
-- [A-Za-z0-9_.-] joined by `/`). A path loses its size suffix and extension the way a stem does, and every tail of it
-- from a `/` on is a candidate, so `cdn.host/monster-images/srd/abc_w400.webp` offers `srd/abc` (and a bare `u5/eee`
-- in prose offers itself). Candidates are matched to the stems by equality. 52 stems took 2.1 s on production and the
-- cost barely depends on how many are asked about.
--
-- A stem now has to be named as a whole path: `u1/abc` is no longer "in use" because `u1/abcdef` is, which was an
-- over-match, never a reference. Stems with characters a path cannot hold are still reported in use, unread.
--
-- One Fact, One Place: no table or column; this replaces the body of an existing function.

create or replace function public.storage_stems_in_use(p_stems text[])
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_left text[];
  v_found text[];
begin
  return query select s from unnest(p_stems) as s where s !~ '^[A-Za-z0-9/_.-]+$';
  v_left := array(select distinct s from unnest(p_stems) as s where s ~ '^[A-Za-z0-9/_.-]+$');

  for r in
    select c.table_name, c.column_name
      from information_schema.columns as c
      join information_schema.tables as t using (table_schema, table_name)
     where c.table_schema = 'public'
       and t.table_type = 'BASE TABLE'
       and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
       and c.table_name not in ('stored_objects', 'image_provenance')
  loop
    exit when cardinality(v_left) = 0;
    execute format(
      $q$
        select coalesce(array_agg(distinct x.stem), '{}')
          from (select distinct regexp_replace(m[1], '(_w[0-9]+)?\.[A-Za-z0-9]+$', '') as path
                  from public.%I as t,
                       regexp_matches(t.%I::text, '([A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)+)', 'g') as m) as p
          cross join lateral (
            select array_to_string(sp.parts[i:], '/') as tail
              from (select string_to_array(p.path, '/') as parts) as sp, generate_subscripts(sp.parts, 1) as i
          ) as tails
          join unnest($1) as x(stem) on x.stem = tails.tail
      $q$,
      r.table_name, r.column_name
    ) into v_found using v_left;
    if cardinality(v_found) > 0 then
      return query select unnest(v_found);
      v_left := array(select unnest(v_left) except select unnest(v_found));
    end if;
  end loop;
end;
$$;

revoke execute on function public.storage_stems_in_use(text[]) from public, anon, authenticated;
grant execute on function public.storage_stems_in_use(text[]) to service_role;
