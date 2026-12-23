begin;

create extension if not exists pgtap with schema extensions;
select plan(19);

-- Story #785 (epic #780). A door is a *room to room* connection inside one
-- site. The guard is the whole point: without it a "door" could join two rooms
-- in different dungeons, or a room to a continent, and every consumer would
-- have to re-derive what a valid connection is — the hole that
-- quest_beat_attachments.metadata.room_ids left by validating only existence.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('78500000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'doors-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name)
values ('78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000001', 'Doors');
insert into public.campaign_members (campaign_id, user_id, role, display_name)
values ('78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000001', 'dm', 'DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;

insert into public.locations (id, user_id, campaign_id, name, location_type) values
  ('78500000-0000-4000-8000-000000000020', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', 'The Sunken Vault', 'dungeon'),
  ('78500000-0000-4000-8000-000000000021', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', 'The Drowned Chapel', 'dungeon');
insert into public.locations (id, user_id, campaign_id, parent_id, name, location_type) values
  ('78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000020', 'Flooded Nave', 'room'),
  ('78500000-0000-4000-8000-000000000031', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000020', 'Reliquary', 'room'),
  ('78500000-0000-4000-8000-000000000032', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000021', 'Far Vestry', 'room');

select lives_ok(
  $$insert into public.location_doors (id, user_id, from_location_id, to_location_id, label)
    values ('78500000-0000-4000-8000-000000000040', '78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000031', 'stair down')$$,
  'two rooms in one site may be connected'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label)
    values ('78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000032', 'impossible')$$,
  '23514',
  null,
  'a door may not span two different sites'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label)
    values ('78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000020', 'up')$$,
  '23514',
  null,
  'a door may not connect a room to its own site'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label)
    values ('78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000030', 'ouroboros')$$,
  '23514',
  null,
  'a door may not connect a room to itself'
);

-- Two rooms can genuinely have two connections — a main door and a secret
-- passage — so the pair alone is not unique; the label separates them.
select lives_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label, is_secret)
    values ('78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000031', 'hidden crawlspace', true)$$,
  'a second, differently-labelled connection between the same rooms is allowed'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label)
    values ('78500000-0000-4000-8000-000000000001',
            '78500000-0000-4000-8000-000000000030', '78500000-0000-4000-8000-000000000031', 'stair down')$$,
  '23505',
  null,
  'the same labelled connection cannot be created twice'
);

-- Authored prep, not play state: the defaults must describe a plain open door,
-- so a DM who sets nothing gets nothing surprising.
select results_eq(
  $$select is_one_way, starts_locked, is_secret from public.location_doors
     where id = '78500000-0000-4000-8000-000000000040'$$,
  $$values (false, false, false)$$,
  'a door defaults to two-way, unlocked and not secret'
);

delete from public.locations where id = '78500000-0000-4000-8000-000000000031';
select is(
  (select count(*)::integer from public.location_doors
    where from_location_id = '78500000-0000-4000-8000-000000000030'),
  0,
  'removing a room removes the doors that led to it'
);

-- ── #1468: a way that leads out ─────────────────────────────────────────────

insert into public.locations (id, user_id, campaign_id, parent_id, name, location_type) values
  ('78500000-0000-4000-8000-000000000033', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000020', 'Bell Room', 'room'),
  ('78500000-0000-4000-8000-000000000034', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000020', 'Ossuary', 'room'),
  ('78500000-0000-4000-8000-000000000035', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000010', '78500000-0000-4000-8000-000000000020', 'Undercroft', 'room');

select lives_ok(
  $$insert into public.location_doors (id, user_id, from_location_id, leads_out) values
      ('78500000-0000-4000-8000-000000000050', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000033', true),
      ('78500000-0000-4000-8000-000000000051', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000033', true)$$,
  'a room may have a front and a back door out, both unnamed'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, to_location_id, label, leads_out)
    values ('78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000033',
            '78500000-0000-4000-8000-000000000034', 'both', true)$$,
  '23514', null,
  'a way cannot lead out and also have a far end'
);

select throws_ok(
  $$insert into public.location_doors (user_id, from_location_id, leads_out)
    values ('78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000020', true)$$,
  '23514', null,
  'a top-level place has nothing to lead out into'
);

insert into public.location_doors (id, user_id, from_location_id, to_location_id, label, is_secret) values
  ('78500000-0000-4000-8000-000000000052', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000033', '78500000-0000-4000-8000-000000000034', 'from the moved room', true),
  ('78500000-0000-4000-8000-000000000053', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000034', '78500000-0000-4000-8000-000000000033', 'into the moved room', false),
  ('78500000-0000-4000-8000-000000000054', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000034', '78500000-0000-4000-8000-000000000035', 'untouched', false);

select lives_ok(
  $$update public.locations set parent_id = '78500000-0000-4000-8000-000000000021'
     where id = '78500000-0000-4000-8000-000000000033'$$,
  'a room with ways can be moved to another place'
);

select results_eq(
  $$select id, to_location_id, leads_out, is_secret from public.location_doors
     where id between '78500000-0000-4000-8000-000000000050' and '78500000-0000-4000-8000-000000000054'
     order by id$$,
  $$values
    ('78500000-0000-4000-8000-000000000050'::uuid, null::uuid, true, false),
    ('78500000-0000-4000-8000-000000000051'::uuid, null::uuid, true, false),
    ('78500000-0000-4000-8000-000000000052'::uuid, null::uuid, false, true),
    ('78500000-0000-4000-8000-000000000053'::uuid, null::uuid, false, false),
    ('78500000-0000-4000-8000-000000000054'::uuid, '78500000-0000-4000-8000-000000000035'::uuid, false, false)$$,
  'ways to and from the old neighbours lose their far end and keep their secrecy; ways out and other ways stand'
);

select lives_ok(
  $$update public.locations set parent_id = null, location_type = 'dungeon'
     where id = '78500000-0000-4000-8000-000000000033'$$,
  'a space with ways can be moved to the top level'
);

select is(
  (select count(*)::integer from public.location_doors where from_location_id = '78500000-0000-4000-8000-000000000033'),
  0,
  'and its own ways go with it, having no place to lead from'
);

insert into public.location_doors (id, user_id, from_location_id, leads_out) values
  ('78500000-0000-4000-8000-000000000055', '78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000034', true);
insert into public.location_state_events (user_id, location_id, door_id, fact, value) values
  ('78500000-0000-4000-8000-000000000001', '78500000-0000-4000-8000-000000000020', '78500000-0000-4000-8000-000000000055', 'unlocked', true);
select is(
  (select count(*)::integer from public.location_state_events where door_id = '78500000-0000-4000-8000-000000000055'),
  1,
  'the way out has play state before its place goes'
);

select lives_ok(
  $$delete from public.locations where id = '78500000-0000-4000-8000-000000000020'$$,
  'the place with a way out leading into it can be deleted'
);

select is(
  (select count(*)::integer from public.location_doors where id = '78500000-0000-4000-8000-000000000055'),
  0,
  'deleting the place takes its rooms'' ways out'
);

select is(
  (select count(*)::integer from public.location_state_events where door_id = '78500000-0000-4000-8000-000000000055'),
  0,
  'and their state'
);

select * from finish();
rollback;
