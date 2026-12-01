-- #911 wave 9: a rule belongs to whoever holds the feature. Not to a class of a certain name, and not to a class of that
-- name that lacks the feature.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91190000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'held-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91190000-0000-4000-8000-000000000010', '91190000-0000-4000-8000-000000000001', 'Held', 'dnd5e-2024');
insert into public.class_features (id, user_id, name, kind, mechanics) values
  ('91190000-0000-4000-8000-000000000031', '91190000-0000-4000-8000-000000000001', 'Salt Well', 'feature',
   '{"uses":{"key":"sorcery_points","pool":true,"label":"Salt","amount":{"kind":"class_level","multiplier":1},"recharge":"long"}}'),
  ('91190000-0000-4000-8000-000000000032', '91190000-0000-4000-8000-000000000001', 'Ledger', 'feature',
   '{"passive":[{"kind":"unlocks","system":"spellbook"}]}'),
  ('91190000-0000-4000-8000-000000000033', '91190000-0000-4000-8000-000000000001', 'Tide Skin', 'feature',
   '{"passive":[{"kind":"unlocks","system":"wild_shape"}]}'),
  ('91190000-0000-4000-8000-000000000034', '91190000-0000-4000-8000-000000000001', 'Salted Feat', 'feat',
   '{"uses":{"key":"sorcery_points","pool":true,"label":"Salt","amount":{"kind":"fixed","value":2},"recharge":"long"}}'),
  ('91190000-0000-4000-8000-000000000035', '91190000-0000-4000-8000-000000000001', 'Other Mask', 'feature',
   '{"passive":[{"kind":"unlocks","system":"disguise"}]}');
insert into public.custom_classes (id, user_id, campaign_id, class_name, hit_die, features) values
  ('91190000-0000-4000-8000-000000000041', '91190000-0000-4000-8000-000000000001', '91190000-0000-4000-8000-000000000010', 'Saltwife', 8,
   '{"1":["91190000-0000-4000-8000-000000000032"],"2":["91190000-0000-4000-8000-000000000031"],"3":["91190000-0000-4000-8000-000000000033"]}'),
  ('91190000-0000-4000-8000-000000000042', '91190000-0000-4000-8000-000000000001', '91190000-0000-4000-8000-000000000010', 'Druid of Nothing', 8, '{}');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset, class_choices) values
  ('91190000-0000-4000-8000-000000000051', '91190000-0000-4000-8000-000000000001', '91190000-0000-4000-8000-000000000010', 'Sal', 'x', '2024', '{}'),
  ('91190000-0000-4000-8000-000000000052', '91190000-0000-4000-8000-000000000001', '91190000-0000-4000-8000-000000000010', 'Nel', 'x', '2024',
   '{"feats":["91190000-0000-4000-8000-000000000034"],"granted_features":["91190000-0000-4000-8000-000000000035"]}');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91190000-0000-4000-8000-000000000061', '91190000-0000-4000-8000-000000000051', 'Saltwife', 2, true, '91190000-0000-4000-8000-000000000041', 'custom'),
  ('91190000-0000-4000-8000-000000000062', '91190000-0000-4000-8000-000000000052', 'Druid of Nothing', 5, true, '91190000-0000-4000-8000-000000000042', 'custom');

select is((select public.sorcerer_level(pm) from public.party_members pm where pm.id = '91190000-0000-4000-8000-000000000051'), 2,
  'a class that grants the sorcery points counts for sorcery, whatever it is called');
select is((select public.sorcerer_level(pm) from public.party_members pm where pm.id = '91190000-0000-4000-8000-000000000052'), 0,
  'a feat with a few points makes nobody a sorcerer of their whole level');
select is(private.holds_unlock('91190000-0000-4000-8000-000000000051', 'wild_shape'), false, 'a feature of a later level is not held yet');
update public.character_classes set levels = 3 where id = '91190000-0000-4000-8000-000000000061';
select is(private.holds_unlock('91190000-0000-4000-8000-000000000051', 'wild_shape'), true, 'and is held at its level');
select is(private.holds_unlock('91190000-0000-4000-8000-000000000052', 'disguise'), true, 'what a DM gave one character is held');
select is(private.holds_unlock('91190000-0000-4000-8000-0000000000ff', 'disguise'), false, 'nobody holds nothing: false, never null');

-- A swapped feature is not held, what replaced it is.
update public.class_features set conceptual_key = 'salt_well' where id = '91190000-0000-4000-8000-000000000031';
update public.party_members set class_choices = '{"feature_swaps":{"Saltwife:salt_well":"91190000-0000-4000-8000-000000000035"}}'
 where id = '91190000-0000-4000-8000-000000000051';
select is((select public.sorcerer_level(pm) from public.party_members pm where pm.id = '91190000-0000-4000-8000-000000000051'), 0, 'a swapped feature is gone');
select is(private.holds_unlock('91190000-0000-4000-8000-000000000051', 'disguise'), true, 'and its replacement is held');

select is((select spell_count from public.required_level_up_spell_choices('91190000-0000-4000-8000-000000000051', 'Saltwife', 1, 'custom',
  '91190000-0000-4000-8000-000000000041')), 6, 'a class with a spellbook writes six spells in it at level 1');
select is((select spell_count from public.required_level_up_spell_choices('91190000-0000-4000-8000-000000000052', 'Druid of Nothing', 1, 'custom',
  '91190000-0000-4000-8000-000000000042')), 0, 'one without writes none');
select is((select spell_count from public.required_level_up_spell_choices('91190000-0000-4000-8000-000000000051', 'Wizard', 2, 'system',
  (select id from public.system_classes where class_name = 'Wizard' and ruleset = '2024'))), 2, 'the Wizard still gets two a level');

select throws_ok($$ select set_config('request.jwt.claims', '{"sub":"91190000-0000-4000-8000-000000000001","role":"authenticated"}', true),
                    public.exchange_wild_shape('91190000-0000-4000-8000-000000000052', 'use_for_slot', null) $$,
  'P0001', 'This character cannot Wild Shape', 'a class with druid in its name and no Wild Shape is refused');
select throws_ok($$ select public.activate_innate_sorcery('91190000-0000-4000-8000-000000000052') $$,
  'P0001', 'This character has no Innate Sorcery', 'sorcery points alone bring no Innate Sorcery');
select hasnt_column('public', 'species', 'is_shapeshifter', 'the species flag is gone');

select * from finish();
rollback;
