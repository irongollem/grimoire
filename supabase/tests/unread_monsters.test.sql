begin;

create extension if not exists pgtap with schema extensions;
select plan(5);

-- #1292 PR 4d: a monster the party discovered is new to a character it reached, until read.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('12950000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'unread4d-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 3) n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('12950000-0000-4000-8000-000000000010', '12950000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12950000-0000-4000-8000-000000000020', '12950000-0000-4000-8000-000000000002', '12950000-0000-4000-8000-000000000002',
   '12950000-0000-4000-8000-000000000010', 'Tansy', '2014'),
  ('12950000-0000-4000-8000-000000000021', '12950000-0000-4000-8000-000000000003', '12950000-0000-4000-8000-000000000003',
   '12950000-0000-4000-8000-000000000010', 'Bram', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12950000-0000-4000-8000-000000000010', '12950000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12950000-0000-4000-8000-000000000010', '12950000-0000-4000-8000-000000000002', 'player', 'Lotte', '12950000-0000-4000-8000-000000000020'),
  ('12950000-0000-4000-8000-000000000010', '12950000-0000-4000-8000-000000000003', 'player', 'Bram', '12950000-0000-4000-8000-000000000021')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- An owlbear the whole party saw, and a wraith only Tansy saw.
insert into public.discovered_monsters (id, campaign_id, library_monster_id, audience, audience_members) values
  ('12950000-0000-4000-8000-000000000030', '12950000-0000-4000-8000-000000000010', 'srd_owlbear', 'party', '{}'),
  ('12950000-0000-4000-8000-000000000031', '12950000-0000-4000-8000-000000000010', 'srd_wraith',
   'members', array['12950000-0000-4000-8000-000000000020']::uuid[]);
-- Bug caught: a discovery reaching the wrong characters, or none.
select is((select count(*)::int from public.reveals where campaign_id = '12950000-0000-4000-8000-000000000010'), 3,
  'the owlbear reaches both characters, the wraith only Tansy');
update public.reveals set revealed_at = '2026-11-01T10:00:00Z' where campaign_id = '12950000-0000-4000-8000-000000000010';

create function pg_temp.unread() returns integer language sql as $$
  select count(*)::int from public.get_my_unread('12950000-0000-4000-8000-000000000010') where kind = 'discovery';
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12950000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(pg_temp.unread(), 2, 'both are new to Tansy');
insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id) values
  ('12950000-0000-4000-8000-000000000002', '12950000-0000-4000-8000-000000000010', 'discovery', '12950000-0000-4000-8000-000000000030');
select is(pg_temp.unread(), 1, 'reading the owlbear leaves the wraith');
select set_config('request.jwt.claims', '{"sub":"12950000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is(pg_temp.unread(), 1, 'Bram has only the owlbear');

reset role;
update public.discovered_monsters set audience = 'members', audience_members = array['12950000-0000-4000-8000-000000000020']::uuid[]
 where id = '12950000-0000-4000-8000-000000000030';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12950000-0000-4000-8000-000000000003","role":"authenticated"}', true);
-- Bug caught: a dot for a creature the player can no longer look up.
select is(pg_temp.unread(), 0, 'a discovery no longer shared with Bram is not news to him');

select * from finish();
rollback;
