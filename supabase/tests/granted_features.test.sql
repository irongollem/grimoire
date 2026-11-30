begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

-- #911 wave 5a (20261130104029): a feature given to one character is listed in `class_choices.granted_features`. It is
-- content the character brings, so the table reviews it as it reviews a feat, and a repoint or a removal
-- reaches it. (A caretaker cannot change the list: `guard_caretaker_party_member_update` lets only `_active` keys through.) `party_members.ac_formula` is gone: armour class comes from features and conditions.

select hasnt_column('public', 'party_members', 'ac_formula', 'armour class has no hand-set formula');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('91105000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'granted-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 3) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('91105000-0000-4000-8000-0000000000c1', '91105000-0000-4000-8000-000000000001', 'Granting', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('91105000-0000-4000-8000-0000000000c1', '91105000-0000-4000-8000-000000000001', 'dm', 'Dana'),
  ('91105000-0000-4000-8000-0000000000c1', '91105000-0000-4000-8000-000000000002', 'player', 'Pia')
on conflict (campaign_id, user_id) do update set role = excluded.role;

-- 1: the DM's own row (the table's content). 2: the player's own, which the table has not approved.
insert into public.class_features (id, user_id, campaign_id, name, kind, ruleset, mechanics) values
  ('91105000-0000-4000-8000-0000000000f1', '91105000-0000-4000-8000-000000000001', '91105000-0000-4000-8000-0000000000c1', 'Blessed Hide', 'feature', '2024', '{}'),
  ('91105000-0000-4000-8000-0000000000f2', '91105000-0000-4000-8000-000000000002', null, 'Home-made Might', 'feature', '2024', '{}'),
  -- 3: an official species trait. 4: an official feat.
  ('91105000-0000-4000-8000-0000000000f3', null, null, 'Borrowed Shell', 'species_trait', '2024', '{}'),
  ('91105000-0000-4000-8000-0000000000f4', null, null, 'Plain Feat', 'feat', '2024', '{}');
update public.class_features set source = 'grimoire-system' where id in ('91105000-0000-4000-8000-0000000000f3', '91105000-0000-4000-8000-0000000000f4');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, max_hp, current_hp, ruleset, class_choices) values
  ('91105000-0000-4000-8000-0000000000a1', '91105000-0000-4000-8000-000000000002', '91105000-0000-4000-8000-000000000002',
   '91105000-0000-4000-8000-0000000000c1', 'Mira', 24, 24, '2024', '{}'::jsonb);

-- Bug caught: the reviewer reading `feats` alone, so a player's own feature joined the table unseen.
update public.party_members set class_choices = '{"feats": ["91105000-0000-4000-8000-0000000000f1", null], "granted_features": ["91105000-0000-4000-8000-0000000000f2", null]}'
 where id = '91105000-0000-4000-8000-0000000000a1';
select set_eq(
  $$ select kind, ref from private.party_member_content_refs('91105000-0000-4000-8000-0000000000a1') $$,
  $$ values ('feat', '91105000-0000-4000-8000-0000000000f1'), ('feat', '91105000-0000-4000-8000-0000000000f2') $$,
  'a feat and a granted feature are both content the character brings, and a null in either list is neither');

-- Bug caught: the trigger watching `feats` alone, so granting a feature later was never reviewed.
select is_empty(
  $$ select 1 from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f1' $$,
  'the DM''s own feature needs no approval at their table');
select isnt_empty(
  $$ select 1 from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f2' $$,
  'a player''s own granted feature goes to the DM for approval');
update public.party_members set class_choices = '{}' where id = '91105000-0000-4000-8000-0000000000a1';
select is_empty(
  $$ select 1 from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f2' $$,
  'taking it away withdraws the question');
update public.party_members set class_choices = '{"granted_features": ["91105000-0000-4000-8000-0000000000f2"]}'
 where id = '91105000-0000-4000-8000-0000000000a1';
select isnt_empty(
  $$ select 1 from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f2' $$,
  'granting alone, with no feat changing, is reviewed too');

-- Bug caught: a repoint or a removal leaving the old id behind in the granted list.
select is(private.class_choices_feat_mapped('{"granted_features": ["a", "b"], "feats": ["a"]}', 'a', 'z'),
  '{"granted_features": ["z", "b"], "feats": ["z"]}'::jsonb, 'a repointed feature moves in both lists');
select is(private.class_choices_feat_mapped('{"granted_features": ["a", "b"]}', 'a', null),
  '{"granted_features": ["b"]}'::jsonb, 'a removed feature leaves the granted list');

-- Bug caught: an official trait approved by its book alone, so a player gave their character a blocked species' shell.
update public.party_members set class_choices = '{"feats": ["91105000-0000-4000-8000-0000000000f4"], "granted_features": ["91105000-0000-4000-8000-0000000000f3"]}'
 where id = '91105000-0000-4000-8000-0000000000a1';
select is(
  (select reason || '/' || status from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f3'),
  'granted/pending', 'an official feature that is not a feat waits for the DM');
select is_empty(
  $$ select 1 from public.character_content_reviews where party_member_id = '91105000-0000-4000-8000-0000000000a1' and ref = '91105000-0000-4000-8000-0000000000f4' $$,
  'control: an official feat is taken as before');

select set_config('request.jwt.claims', '{"sub":"91105000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$ select public.approve_character_content((select id from public.character_content_reviews where ref = '91105000-0000-4000-8000-0000000000f3'), 'character', null) $$,
  '42501', null, 'its player cannot approve it');
select set_config('request.jwt.claims', '{"sub":"91105000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(
  public.approve_character_content((select id from public.character_content_reviews where ref = '91105000-0000-4000-8000-0000000000f3'), 'character', null),
  0, 'the DM approves it for this character');
select throws_ok(
  $$ select public.approve_character_content((select id from public.character_content_reviews where ref = '91105000-0000-4000-8000-0000000000f3'), 'nobody', null) $$,
  null, null, 'control: an unknown scope is refused');

select * from finish();
rollback;
