-- #1323 step three: hit dice are spent and returned per class, by the edition's rule.
begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('13233000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hit-dice@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('13233000-0000-4000-8000-0000000000e1', '13233000-0000-4000-8000-000000000001', '13233000-0000-4000-8000-000000000001', null, 'Old', '2014'),
  ('13233000-0000-4000-8000-0000000000e2', '13233000-0000-4000-8000-000000000001', '13233000-0000-4000-8000-000000000001', null, 'New', '2024');
-- The Wizard row comes first, so "the first class" and "the largest die" are told apart.
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind)
select x.id, x.pm, x.cls, x.lv, x.cls = 'Wizard', x.ord, sc.id, 'system'
  from (values ('13233000-0000-4000-8000-0000000000a1'::uuid, '13233000-0000-4000-8000-0000000000e1'::uuid, 'Wizard', 3, 0, '2014'),
               ('13233000-0000-4000-8000-0000000000a2', '13233000-0000-4000-8000-0000000000e1', 'Fighter', 3, 1, '2014'),
               ('13233000-0000-4000-8000-0000000000a3', '13233000-0000-4000-8000-0000000000e2', 'Wizard', 3, 0, '2024'),
               ('13233000-0000-4000-8000-0000000000a4', '13233000-0000-4000-8000-0000000000e2', 'Fighter', 3, 1, '2024')) x(id, pm, cls, lv, ord, ruleset)
  join public.system_classes sc on sc.class_name = x.cls and sc.ruleset = x.ruleset;
create function pg_temp.spent(p_member uuid) returns text language sql security definer as $$
  select string_agg(class_name || ' ' || hit_dice_used, ', ' order by sort_order) from public.character_classes where party_member_id = p_member
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"13233000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- ── A short rest spends the dice rolled ─────────────────────────────────────
select lives_ok($$ select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'short',
  '{"13233000-0000-4000-8000-0000000000a1": 1, "13233000-0000-4000-8000-0000000000a2": 3}') $$, 'a short rest takes the dice rolled');
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e1'), 'Wizard 1, Fighter 3', 'each from its own class');
-- Bug caught: two devices resting at once spending a die twice.
select throws_ok($$ select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'short', '{"13233000-0000-4000-8000-0000000000a2": 1}') $$,
  '22023', 'Not that many hit dice left', 'a die that is gone is refused');
select throws_ok($$ select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'short', '{"13233000-0000-4000-8000-0000000000a1": -1}') $$,
  '22023', 'Not that many hit dice left', 'a short rest gives none back');
select throws_ok($$ select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'short', '{"13233000-0000-4000-8000-0000000000a3": 1}') $$,
  '22023', 'Not that many hit dice left', 'another character''s class is refused');
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e1') || ' / ' || pg_temp.spent('13233000-0000-4000-8000-0000000000e2'),
  'Wizard 1, Fighter 3 / Wizard 0, Fighter 0', 'and the refusals changed nothing');
select lives_ok($$ select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'short') $$, 'a short rest with no dice rolled runs');
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e1'), 'Wizard 1, Fighter 3', 'and spends none');

-- ── A long rest gives them back ─────────────────────────────────────────────
select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'long');
-- Bug caught: half of each class instead of half of the whole, or the first class's dice before the larger ones.
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e1'), 'Wizard 1, Fighter 0', '2014: half of six dice is three, the largest first');
select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e1', 'long');
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e1'), 'Wizard 0, Fighter 0', 'and never more than were spent');

reset role;
update public.character_classes set hit_dice_used = 3 where party_member_id = '13233000-0000-4000-8000-0000000000e2';
set local role authenticated;
select public.take_spellcasting_rest('13233000-0000-4000-8000-0000000000e2', 'long');
-- Bug caught: the 2014 half applied to a 2024 character.
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e2'), 'Wizard 0, Fighter 0', '2024: every die comes back');

-- ── Taking a level back ─────────────────────────────────────────────────────
reset role;
update public.character_classes set hit_dice_used = levels where id = '13233000-0000-4000-8000-0000000000a4';
insert into public.level_grants (party_member_id, source, level, record)
values ('13233000-0000-4000-8000-0000000000e2', 'start', 6, jsonb_build_object('class_name', 'Fighter', 'is_new_class', false, 'hp_gained', 5,
  'class_definition_id', (select class_definition_id::text from public.character_classes where id = '13233000-0000-4000-8000-0000000000a4')));
select ok(private.undo_top_level('13233000-0000-4000-8000-0000000000e2'), 'a level is taken back');
-- Bug caught: more dice spent than the class has left, which a short rest would read as a negative number.
select is(pg_temp.spent('13233000-0000-4000-8000-0000000000e2'), 'Wizard 0, Fighter 2', 'and a spent die goes with it when none are left');

select * from finish();
rollback;
