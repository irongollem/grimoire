begin;

create extension if not exists pgtap with schema extensions;
select plan(9);

-- #1259 (migration 20261125222311): a share with the whole party reaches a character who joins later, and an explicit
-- audience stays explicit. Notes, recipes and the other table tables hold the party as itself since #1292 6c
-- (`audience = 'party'`), so a joiner reads it with no write and no stamp; canon entries and lore passages still hold
-- the latch (`shared_with_party`) until 6d, and the passage assertion below is theirs.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('12590000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dm1259@example.invalid',      '', '{}'::jsonb, '{}'::jsonb),
  ('12590000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'newcomer1259@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system)
values ('12590000-0000-4000-8000-000000000010', '12590000-0000-4000-8000-000000000001', 'Party campaign', 'dnd5e-2014');

-- Ash, Birch and Cedar at the table.
insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('12590000-0000-4000-8000-0000000000a1', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'Ash',   '2014'),
  ('12590000-0000-4000-8000-0000000000b1', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'Birch', '2014'),
  ('12590000-0000-4000-8000-0000000000c1', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'Cedar', '2014');

insert into public.notes (id, user_id, campaign_id, title, audience, audience_members, updated_at) values
  ('12590000-0000-4000-8000-000000000101', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010',
   'Told to everyone', 'party', '{}'::uuid[], '2026-01-01T00:00:00Z'),
  ('12590000-0000-4000-8000-000000000102', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010',
   'Kept from Cedar', 'members', array['12590000-0000-4000-8000-0000000000a1', '12590000-0000-4000-8000-0000000000b1']::uuid[],
   '2026-01-01T00:00:00Z');

-- A recipe, whose updated_at moves on any edit (a note's does not move when only its audience changes).
insert into public.crafting_recipes (id, user_id, campaign_id, audience, audience_members, updated_at)
values ('12590000-0000-4000-8000-000000000301', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010',
        'party', '{}'::uuid[], '2026-01-01T00:00:00Z');

select is(
  (select audience from public.notes where id = '12590000-0000-4000-8000-000000000101'),
  'party'::public.audience,
  'a share with the whole party is stored as the party, not as the characters who were at the table'
);

-- The old latch could be claimed by a client; there is no flag to claim now.
select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public' and table_name in ('notes', 'crafting_recipes') and column_name in ('shared_with_party', 'player_visible_to')),
  0,
  '#1292 6c: notes and recipes carry no latch and no id list a client could write to widen an audience'
);

-- A lore passage a player told to the party, so the widening runs past `guard_player_passage`.
insert into public.canon_entries (id, user_id, campaign_id, part, title)
values ('12590000-0000-4000-8000-000000000201', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'lore', 'The flood');
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, body, player_visible_to)
values ('12590000-0000-4000-8000-000000000202', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', '12590000-0000-4000-8000-000000000201',
        'The river rose in a night.',
        array['12590000-0000-4000-8000-0000000000a1', '12590000-0000-4000-8000-0000000000b1', '12590000-0000-4000-8000-0000000000c1']::uuid[]);

-- Dove joins, in the newcomer's own session: a signed-in player who is not the DM.
select set_config('request.jwt.claims', '{"sub":"12590000-0000-4000-8000-000000000002","role":"authenticated"}', true);
insert into public.party_members (id, user_id, campaign_id, name, ruleset)
values ('12590000-0000-4000-8000-0000000000d1', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'Dove', '2014');
select set_config('request.jwt.claims', '', true);

select is(
  (select array[(audience = 'party')::text, (audience_members = '{}')::text, (updated_at = '2026-01-01T00:00:00Z'::timestamptz)::text]
     from public.notes where id = '12590000-0000-4000-8000-000000000101'),
  array['true', 'true', 'true'],
  'a character who joins later changes nothing in what the whole party was told: no write, no new updated_at'
);

select is(
  (select array[(audience = 'members')::text, private.in_audience(audience, audience_members, '12590000-0000-4000-8000-0000000000d1')::text]
     from public.notes where id = '12590000-0000-4000-8000-000000000102'),
  array['true', 'false'],
  'but what was kept from someone stays explicit, and Dove is not in it'
);

select is(
  (select array[(updated_at = '2026-01-01T00:00:00Z'::timestamptz)::text,
                private.in_audience(audience, audience_members, '12590000-0000-4000-8000-0000000000d1')::text]
     from public.crafting_recipes where id = '12590000-0000-4000-8000-000000000301'),
  array['true', 'true'],
  'the party changing is not an edit: the recipe reaches Dove and its updated_at stays'
);

select ok(
  exists (select 1 from public.canon_lore_passages where id = '12590000-0000-4000-8000-000000000202' and '12590000-0000-4000-8000-0000000000d1'::uuid = any (player_visible_to)),
  'a player''s passage told to the party reaches the newcomer, inside that player''s own transaction (canon keeps the latch until 6d)'
);

-- Cedar falls. Nothing is rewritten: "Kept from Cedar" stays explicit, and the party's note stays the party's.
insert into public.character_memorials (party_member_id, campaign_id, kind, character_name, campaign_name)
values ('12590000-0000-4000-8000-0000000000c1', '12590000-0000-4000-8000-000000000010', 'fallen', 'Cedar', 'Party campaign');

select is(
  (select array_agg(audience::text order by title) from public.notes where campaign_id = '12590000-0000-4000-8000-000000000010'),
  array['members', 'party'],
  'a character falling rewrites no audience'
);

-- ...and Elm, Cedar's replacement, reads the party's note through the player projection but not the kept one.
insert into public.party_members (id, user_id, campaign_id, name, ruleset)
values ('12590000-0000-4000-8000-0000000000e1', '12590000-0000-4000-8000-000000000001', '12590000-0000-4000-8000-000000000010', 'Elm', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id)
values ('12590000-0000-4000-8000-000000000010', '12590000-0000-4000-8000-000000000002', 'player', 'Newcomer', '12590000-0000-4000-8000-0000000000e1')
on conflict (campaign_id, user_id) do update set party_member_id = excluded.party_member_id, role = excluded.role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12590000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  (select array_agg(title order by title) from public.get_player_visible_notes('12590000-0000-4000-8000-000000000010')),
  array['Told to everyone'],
  'a replacement character reads every note the whole party was told, and not one kept from the one they replace (decision 1)'
);

select is(
  (select array[audience::text, cardinality(audience_members)::text] from public.get_player_visible_notes('12590000-0000-4000-8000-000000000010')),
  array['party', '0'],
  'the projection returns the audience and no member ids'
);

select * from finish();
rollback;
