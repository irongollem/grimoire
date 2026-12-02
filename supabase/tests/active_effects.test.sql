-- #911 wave 10: what lasts on a character comes from a cast, acts while it lasts, and ends with its caster's concentration, a
-- rest that outlasts it, or somebody's word; and a disguise lasts as long as what gives it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91120000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lasting-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('91120000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lasting-caster@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('91120000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lasting-target@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('91120000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lasting-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91120000-0000-4000-8000-000000000010', '91120000-0000-4000-8000-000000000001', 'Lasting', 'dnd5e-2024'),
  ('91120000-0000-4000-8000-000000000011', '91120000-0000-4000-8000-000000000004', 'Other', 'dnd5e-2024');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, player_name, ruleset, active_effects) values
  ('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000002', '91120000-0000-4000-8000-000000000010', 'Cas', 'x', '2024',
   '[{"id":"91120000-0000-4000-8000-0000000000aa","label":"Old","ends":"dismissed","effects":[]}]'),
  ('91120000-0000-4000-8000-000000000052', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000003', '91120000-0000-4000-8000-000000000010', 'Tar', 'x', '2024', '[]'),
  ('91120000-0000-4000-8000-000000000053', '91120000-0000-4000-8000-000000000004', null, '91120000-0000-4000-8000-000000000011', 'Far', 'x', '2024', '[]');
insert into public.campaign_members (campaign_id, user_id, role, party_member_id) values
  ('91120000-0000-4000-8000-000000000010', '91120000-0000-4000-8000-000000000002', 'player', '91120000-0000-4000-8000-000000000051'),
  ('91120000-0000-4000-8000-000000000010', '91120000-0000-4000-8000-000000000003', 'player', '91120000-0000-4000-8000-000000000052');
insert into public.spells (id, user_id, campaign_id, name, level, casting_time, range, duration, concentration, description, classes, while_active) values
  ('91120000-0000-4000-8000-000000000021', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Quick Feet', 1, 'Action', 'Touch', '1 Hour', false, 'x', array['Wizard'],
   '[{"kind":"speed","mode":"walk","op":"add","value":[{"kind":"flat","value":10}]}]'),
  ('91120000-0000-4000-8000-000000000022', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Other Face', 2, 'Action', 'Self', 'Concentration, up to 1 hour', true, 'x', array['Wizard'],
   '[{"kind":"unlocks","system":"disguise"}]'),
  ('91120000-0000-4000-8000-000000000023', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Long Eyes', 2, 'Action', 'Touch', '8 Hours', false, 'x', array['Wizard'],
   '[{"kind":"sense","sense":"darkvision","feet":60}]'),
  ('91120000-0000-4000-8000-000000000024', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Plain', 1, 'Action', 'Touch', '1 Hour', false, 'x', array['Wizard'], '[]'),
  ('91120000-0000-4000-8000-000000000025', '91120000-0000-4000-8000-000000000004', null, 'Not theirs', 1, 'Action', 'Touch', '1 Hour', false, 'x', array['Wizard'],
   '[{"kind":"note","text":"secret"}]');
insert into public.species (id, user_id, campaign_id, name) values
  ('91120000-0000-4000-8000-000000000041', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Mask');

create function pg_temp.act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"91120000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
create function pg_temp.held(p_member uuid) returns text language sql security definer as $$
  select string_agg(e ->> 'label' || ':' || (e ->> 'ends'), ', ' order by e ->> 'label') from public.party_members pm, jsonb_array_elements(pm.active_effects) e where pm.id = p_member;
$$;
grant execute on function pg_temp.held(uuid), pg_temp.act(integer) to authenticated;

select is((select jsonb_array_length(active_effects) from public.party_members where id = '91120000-0000-4000-8000-000000000051'), 0, 'a character that has just been made has nothing on it');

set local role authenticated;
select pg_temp.act(4);
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000021', '91120000-0000-4000-8000-000000000052') $$,
  '42501', 'Access denied', 'nobody casts for a character they do not play');
select pg_temp.act(2);
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000021', '91120000-0000-4000-8000-000000000053') $$,
  '42501', 'That character is not at this table', 'nor on a character of another table');
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000024', '91120000-0000-4000-8000-000000000052') $$,
  '22023', null, 'a spell that puts nothing on anybody is refused');
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000025', '91120000-0000-4000-8000-000000000052') $$,
  '22023', null, 'and so is somebody else''s private spell');
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000022', '91120000-0000-4000-8000-000000000051') $$,
  '22023', 'This spell lasts while its caster concentrates on it', 'a concentration spell needs the concentration');
select lives_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000021', '91120000-0000-4000-8000-000000000052') $$, 'a player casts on another character');
select lives_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000021', '91120000-0000-4000-8000-000000000052') $$, 'and again');
select lives_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000023', '91120000-0000-4000-8000-000000000052') $$, 'and another spell');
select is(pg_temp.held('91120000-0000-4000-8000-000000000052'), 'Long Eyes:long_rest, Quick Feet:short_rest', 'one of a spell at a time; an hour ends at any rest, eight at a long one');
select ok((select public.rule_effects(pm) @> '[{"label":"Quick Feet"}]' from public.party_members pm where id = '91120000-0000-4000-8000-000000000051') is not null, 'the caster still reads their own row');
reset role;
select is((select string_agg(r ->> 'label', ', ' order by r ->> 'label') from public.party_members pm, jsonb_array_elements(public.rule_effects(pm)) r
            where pm.id = '91120000-0000-4000-8000-000000000052'), 'Long Eyes, Quick Feet', 'every roll that reads the table''s rules reads what lasts');
set local role authenticated;
select pg_temp.act(3);
select lives_ok($$ select public.take_spellcasting_rest('91120000-0000-4000-8000-000000000052', 'short') $$, 'a short rest');
select is(pg_temp.held('91120000-0000-4000-8000-000000000052'), 'Long Eyes:long_rest', 'outlasts the hour and not the eight');
select pg_temp.act(4);
select throws_ok(format($$ select public.end_active_effect('91120000-0000-4000-8000-000000000052', %L) $$, '91120000-0000-4000-8000-0000000000bb'),
  '42501', 'Access denied', 'nobody else ends what is on a character');
reset role;
create temporary table the_one as select (active_effects -> 0 ->> 'id')::uuid as id from public.party_members where id = '91120000-0000-4000-8000-000000000052';
grant select on the_one to authenticated;
set local role authenticated;
select pg_temp.act(2);
select lives_ok($$ select public.end_active_effect('91120000-0000-4000-8000-000000000052', (select id from the_one)) $$, 'whoever cast it may end it');
select is(pg_temp.held('91120000-0000-4000-8000-000000000052'), null, 'and it is gone');

update public.party_members set concentration = '{"spellId":"91120000-0000-4000-8000-000000000022","spellName":"Other Face"}' where id = '91120000-0000-4000-8000-000000000051';
select throws_ok($$ select public.set_disguise('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000041') $$,
  '42501', 'This character has nothing that changes its appearance', 'no disguise before the spell');
select lives_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000022', '91120000-0000-4000-8000-000000000051') $$, 'concentrating, the spell takes');
select lives_ok($$ select public.set_disguise('91120000-0000-4000-8000-000000000051', '91120000-0000-4000-8000-000000000041') $$, 'and the disguise with it');
update public.party_members set concentration = null where id = '91120000-0000-4000-8000-000000000051';
select is((select coalesce(disguise_species_id, 'none') || '/' || jsonb_array_length(active_effects) from public.party_members where id = '91120000-0000-4000-8000-000000000051'),
  'none/0', 'concentration lost: the spell ends, and the disguise with it');
reset role;

-- Bug caught: two characters in no campaign counted as one table, so anybody could put a spell on another account's character.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, player_name, ruleset, active_effects) values
  ('91120000-0000-4000-8000-000000000054', '91120000-0000-4000-8000-000000000002', '91120000-0000-4000-8000-000000000002', null, 'Solo', 'x', '2024', '[]'),
  ('91120000-0000-4000-8000-000000000055', '91120000-0000-4000-8000-000000000003', '91120000-0000-4000-8000-000000000003', null, 'Stranger', 'x', '2024', '[]');
insert into public.spells (id, user_id, campaign_id, name, level, casting_time, range, duration, duration_custom, concentration, description, classes, while_active) values
  ('91120000-0000-4000-8000-000000000026', '91120000-0000-4000-8000-000000000002', null, 'Hover', 3, 'Action', 'Touch', 'Concentration, up to 10 minutes', null, true, 'x', array['Wizard'],
   '[{"kind":"speed","mode":"fly","op":"set","value":[{"kind":"flat","value":60}]}]'),
  ('91120000-0000-4000-8000-000000000027', '91120000-0000-4000-8000-000000000002', null, 'Ward Day', 2, 'Action', 'Touch', 'Special', '24 hours', false, 'x', array['Wizard'],
   '[{"kind":"note","text":"warded"}]');
set local role authenticated;
select pg_temp.act(2);
select throws_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000054', '91120000-0000-4000-8000-000000000027', '91120000-0000-4000-8000-000000000055') $$,
  '42501', 'That character is not at this table', 'a character in no campaign casts on nobody else''s');
-- Bug caught: a spell's custom duration ("Special", "24 hours") read as its plain one, so it ended at the first short rest.
select lives_ok($$ select public.put_spell_effect('91120000-0000-4000-8000-000000000054', '91120000-0000-4000-8000-000000000027', '91120000-0000-4000-8000-000000000054') $$, 'on itself it does');
select is(pg_temp.held('91120000-0000-4000-8000-000000000054'), 'Ward Day:dismissed', 'and a day outlasts every rest, ended by somebody''s word');
-- Bug caught: on a character in no campaign the concentration's end found nobody, so the spell stayed on for good.
update public.party_members set concentration = '{"spellId":"91120000-0000-4000-8000-000000000026","spellName":"Hover","castAt":"1"}' where id = '91120000-0000-4000-8000-000000000054';
select public.put_spell_effect('91120000-0000-4000-8000-000000000054', '91120000-0000-4000-8000-000000000026', '91120000-0000-4000-8000-000000000054');
update public.party_members set concentration = '{"spellId":"91120000-0000-4000-8000-000000000026","spellName":"Hover","castAt":"2"}' where id = '91120000-0000-4000-8000-000000000054';
-- Bug caught: the same spell cast again kept the first cast on, so one concentration held it twice.
select is(pg_temp.held('91120000-0000-4000-8000-000000000054'), 'Ward Day:dismissed', 'casting it again ends what the last cast held');
select public.put_spell_effect('91120000-0000-4000-8000-000000000054', '91120000-0000-4000-8000-000000000026', '91120000-0000-4000-8000-000000000054');
-- Bug caught: a long rest left the caster concentrating, so a ten-minute spell outlasted a night's sleep.
select public.take_spellcasting_rest('91120000-0000-4000-8000-000000000054', 'long');
select is((select coalesce(concentration::text, 'none') from public.party_members where id = '91120000-0000-4000-8000-000000000054') || ' ' || pg_temp.held('91120000-0000-4000-8000-000000000054'),
  'none Ward Day:dismissed', 'a long rest ends concentration and what it held');
reset role;

-- An item gives it while worn (and attuned, where it asks).
insert into public.items (id, user_id, campaign_id, name, mechanics) values
  ('91120000-0000-4000-8000-000000000061', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000010', 'Mask Hat', '{"passive":[{"kind":"unlocks","system":"disguise","when":{"attuned":true}}]}');
insert into public.party_inventory (id, campaign_id, user_id, item_id, name, quantity, carried_by, location, slot, is_equipped) values
  ('91120000-0000-4000-8000-000000000062', '91120000-0000-4000-8000-000000000010', '91120000-0000-4000-8000-000000000001', '91120000-0000-4000-8000-000000000061', 'Mask Hat', 1,
   '91120000-0000-4000-8000-000000000052', 'equipped', 'head', true);
select is(private.holds_unlock('91120000-0000-4000-8000-000000000052', 'disguise'), false, 'worn but not attuned: not yet');
update public.party_inventory set is_attuned = true where id = '91120000-0000-4000-8000-000000000062';
select is(private.holds_unlock('91120000-0000-4000-8000-000000000052', 'disguise'), true, 'attuned: it gives the disguise');
update public.party_members set disguise_species_id = '91120000-0000-4000-8000-000000000041' where id = '91120000-0000-4000-8000-000000000052';
update public.party_inventory set is_equipped = false, slot = null, location = 'backpack' where id = '91120000-0000-4000-8000-000000000062';
select is((select disguise_species_id from public.party_members where id = '91120000-0000-4000-8000-000000000052'), null, 'taken off, the disguise goes');

select * from finish();
rollback;
