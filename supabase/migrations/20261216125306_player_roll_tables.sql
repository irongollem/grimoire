-- #1449 round 6: the DM shares a roll table with the players.
--
-- One Fact, One Place:
--   1. Where does this fact live today? Nowhere. roll_tables has no notion of an audience:
--      players cannot read it at all (table questions snapshot entries for that reason).
--   2. Why can no existing table hold it? A column on the table it describes does. No new table.
--   3. What does it replace? Nothing.
--
-- The read path is a definer RPC, not a wider roll_tables_select: RLS is per row, and the row
-- holds what only the DM may read (notes, description, tags, each entry's notes and links to
-- encounters, creatures, items and people). get_player_roll_tables returns an allowlist of
-- fields. A table named inside an entry ({{table:<id>}}) that players cannot roll is replaced
-- by "(ask your DM)", so neither its entries nor its id reach a player. A library table's id
-- is left alone: every account can read the library.

alter table public.roll_tables
  add column players_can_roll boolean not null default false;

comment on column public.roll_tables.players_can_roll is
  'The DM shares this table: members of the campaign (or, for a General table, of the campaigns its author runs) may roll it, read through get_player_roll_tables.';

create function public.get_player_roll_tables(p_campaign_id uuid)
returns table (id uuid, name text, dice text, entries jsonb, name_patterns text[])
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_shared uuid[];
begin
  if not private.is_campaign_member(p_campaign_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select coalesce(array_agg(t.id), '{}') into v_shared
  from public.roll_tables t
  where t.players_can_roll
    and (t.campaign_id = p_campaign_id
      or (t.campaign_id is null and t.user_id in (
        select m.user_id from public.campaign_members m
        where m.campaign_id = p_campaign_id and m.role = 'dm')));

  return query
  select t.id, t.name, t.dice,
    coalesce((
      select jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'id', e.value -> 'id',
          'min', e.value -> 'min',
          'max', e.value -> 'max',
          'label', (
            -- Every table token that is not itself shared loses its id.
            select coalesce(string_agg(
              case
                when part.token is null then part.piece
                when part.token::uuid = any (v_shared) then part.piece
                else '(ask your DM)'
              end, '' order by part.n), '')
            from (
              select s.n, s.piece,
                (regexp_match(s.piece, '^\{\{table:([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})\}\}$'))[1] as token
              from (
                select m.n, m.match[1] as piece
                from regexp_matches(coalesce(e.value ->> 'label', ''), '(\{\{table:[A-Za-z0-9_-]+\}\}|[^{]+|\{)', 'g')
                  with ordinality as m(match, n)
              ) s
            ) part
          ),
          'weight', e.value -> 'weight',
          'roll_twice', e.value -> 'roll_twice',
          'slot', e.value -> 'slot',
          'concept', e.value -> 'concept'))
        order by e.ordinality)
      from jsonb_array_elements(t.entries) with ordinality as e(value, ordinality)
    ), '[]'::jsonb),
    t.name_patterns
  from public.roll_tables t
  where t.id = any (v_shared)
  order by t.name;
end;
$$;

revoke execute on function public.get_player_roll_tables(uuid) from public, anon;
grant execute on function public.get_player_roll_tables(uuid) to authenticated, service_role;
