-- #911 wave 2a: the proficiency bonus is derived from the levels spent on classes (20261130010359).
--
--   public.proficiency_bonus(pm)  2 + (spent - 1) / 4 on the sum of character_classes.levels; 2 with none spent;
--                                 unspent levels do not count; nothing stores it
--   apply_level_up / apply_de_level  change it with no write: the column is gone and neither names it
--
--   1 Ann owns e1 (Fighter 1), e2 (Fighter 4), e3 (Fighter 3 + Wizard 2), e4 (Fighter 9), e5 (Fighter 17),
--     e6 (classless, 12 unspent), e7 (Fighter 4: levelled up, then de-levelled)

begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91100000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'prof-1@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp) values
  ('91100000-0000-4000-8000-0000000000e1', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'One', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e2', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Four', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e3', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Multi', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e4', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Nine', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e5', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Seventeen', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e6', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Unspent', '2024', 10, 10),
  ('91100000-0000-4000-8000-0000000000e7', '91100000-0000-4000-8000-000000000001', '91100000-0000-4000-8000-000000000001', null, 'Walker', '2024', 10, 10);
-- Twelve levels the character holds and has not spent; the walker holds one, which the level-up below spends.
select private.add_levels('91100000-0000-4000-8000-0000000000e6', 12, 'start', null);
select private.add_levels('91100000-0000-4000-8000-0000000000e7', 1, 'start', null);
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
select v.id::uuid, v.pm::uuid, v.cls, v.lvl, v.cls = 'Fighter', sc.id, 'system'
  from (values ('91100000-0000-4000-8000-0000000000a1', '91100000-0000-4000-8000-0000000000e1', 'Fighter', 1),
               ('91100000-0000-4000-8000-0000000000a2', '91100000-0000-4000-8000-0000000000e2', 'Fighter', 4),
               ('91100000-0000-4000-8000-0000000000a3', '91100000-0000-4000-8000-0000000000e3', 'Fighter', 3),
               ('91100000-0000-4000-8000-0000000000b3', '91100000-0000-4000-8000-0000000000e3', 'Wizard', 2),
               ('91100000-0000-4000-8000-0000000000a4', '91100000-0000-4000-8000-0000000000e4', 'Fighter', 9),
               ('91100000-0000-4000-8000-0000000000a5', '91100000-0000-4000-8000-0000000000e5', 'Fighter', 17),
               ('91100000-0000-4000-8000-0000000000a7', '91100000-0000-4000-8000-0000000000e7', 'Fighter', 4)) as v(id, pm, cls, lvl)
  join public.system_classes sc on sc.ruleset = '2024' and sc.class_name = v.cls;

create function pg_temp.pb(p_suffix text) returns integer language sql security definer as $$
  select public.proficiency_bonus(pm) from public.party_members pm where pm.id = ('91100000-0000-4000-8000-0000000000' || p_suffix)::uuid;
$$;

select hasnt_column('public', 'party_members', 'proficiency_bonus', 'party_members.proficiency_bonus is gone: the bonus is stored nowhere');

-- Bug caught: an off-by-one at the table's edges (level 4 reading 3, level 5 still 2) from dividing the level, not level - 1.
select is(pg_temp.pb('e1'), 2, 'Fighter 1 has +2');
select is(pg_temp.pb('e2'), 2, 'Fighter 4 has +2');
-- Bug caught: the bonus read from one class row, so a multiclass character took its largest class instead of the total.
select is(pg_temp.pb('e3'), 3, 'Fighter 3 / Wizard 2 is five levels spent: +3');
select is(pg_temp.pb('e4'), 4, 'Fighter 9 has +4');
select is(pg_temp.pb('e5'), 6, 'Fighter 17 has +6');
-- Bug caught: counting unspent levels, so a character holding 12 levels it never gave to a class read +5.
select is(pg_temp.pb('e6'), 2, 'a classless character holding 12 unspent levels has +2, and with 0 spent levels the rule is 2');

-- ── Levelling and de-levelling change it with no write ────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
-- The payload no longer carries the bonus: a client that still sent it would be ignored, not stored.
select lives_ok($$
  select public.apply_level_up('91100000-0000-4000-8000-0000000000e7', '{"proficiency_bonus": 9}'::jsonb,
    jsonb_build_object('op', 'update', 'id', '91100000-0000-4000-8000-0000000000a7', 'levels', 5))
$$, 'a level-up with a stale proficiency_bonus key still applies');
-- Bug caught: apply_level_up still writing the column (it would fail now) or taking the client's 9.
select is(pg_temp.pb('e7'), 3, 'the fifth class level raises the bonus to +3 with nothing written');

reset role;
-- The level-up recorded no choices (it sent none); the record a de-level reads is put in.
update public.level_grants set record = jsonb_build_object(
  'class_name', 'Fighter', 'class_definition_id', (select id::text from public.system_classes where ruleset = '2024' and class_name = 'Fighter'),
  'is_new_class', false, 'hp_gained', 0, 'record', jsonb_build_object('choices', '{}'::jsonb, 'abilityIncreases', '{}'::jsonb, 'feats', '[]'::jsonb, 'swaps', '{}'::jsonb))
 where party_member_id = '91100000-0000-4000-8000-0000000000e7' and level = 5;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91100000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.apply_de_level('91100000-0000-4000-8000-0000000000e7', 5) $$, 'the fifth level is taken back');
-- Bug caught: undo_top_level leaving the bonus where it was (+3 on a level-4 character).
select is(pg_temp.pb('e7'), 2, 'taking the fifth level back lowers the bonus to +2, again with nothing written');

reset role;
-- Removing a class refunds its levels: the spent total falls, so the bonus does.
insert into public.level_grants (party_member_id, source, level, record) values ('91100000-0000-4000-8000-0000000000e1', 'start', 1, jsonb_build_object(
  'class_name', 'Fighter', 'class_definition_id', (select id::text from public.system_classes where ruleset = '2024' and class_name = 'Fighter'),
  'is_new_class', true, 'hp_gained', 0, 'record', jsonb_build_object('choices', '{}'::jsonb, 'abilityIncreases', '{}'::jsonb, 'feats', '[]'::jsonb, 'swaps', '{}'::jsonb)));
select ok((select private.undo_top_level('91100000-0000-4000-8000-0000000000e1')), 'the only level is undone with a refund');
select is(pg_temp.pb('e1'), 2, 'a character left with 0 spent levels has +2');

select * from finish();
rollback;
