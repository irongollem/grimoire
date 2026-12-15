begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

-- #1449. `campaigns.ai_level` replaced the `ai_enabled` boolean: three stops, null until chosen, and only the owner
-- may set it (private.guard_campaign_owner_columns; the co-DM refusal is in co_dm_boundary.test.sql).

select col_type_is('public', 'campaigns', 'ai_level', 'text', 'the choice is one text column');
select col_is_null('public', 'campaigns', 'ai_level', 'and null means not chosen yet');
select hasnt_column('public', 'campaigns', 'ai_enabled', 'the switch it replaced is gone');

select col_type_is('public', 'campaigns', 'ai_level_reask', 'boolean', 'the pending second ask is a flag on the campaign');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('14490000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'level-owner@example.invalid', '', '{}', '{}');
insert into public.campaigns (id, user_id, name) values
  ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Three stops');

select is((select ai_level from public.campaigns where id = '14490000-0000-4000-8000-000000000010'), null,
  'a new campaign starts unchosen');
select is((select ai_level_reask from public.campaigns where id = '14490000-0000-4000-8000-000000000010'), false,
  'and is never asked a second time');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"14490000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select lives_ok($$update public.campaigns set ai_level = 'none' where id = '14490000-0000-4000-8000-000000000010'$$,
  'the owner may choose No AI');
select lives_ok($$update public.campaigns set ai_level = 'search' where id = '14490000-0000-4000-8000-000000000010'$$,
  'and Smart search only');
select lives_ok($$update public.campaigns set ai_level = 'everything' where id = '14490000-0000-4000-8000-000000000010'$$,
  'and Everything');
select throws_ok($$update public.campaigns set ai_level = 'generative' where id = '14490000-0000-4000-8000-000000000010'$$,
  '23514', null, 'and nothing else');

select * from finish();
rollback;
