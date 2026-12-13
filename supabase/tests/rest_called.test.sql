-- #1437 t6: the rest the DM calls waits on the hero's row, and the one take_spellcasting_rest that answers it clears it.
-- A short rest does not answer a called long rest.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('14370000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rest-call-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('14370000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rest-call-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('14370000-0000-4000-8000-000000000010', '14370000-0000-4000-8000-000000000001', 'Called', 'dnd5e-2024');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('14370000-0000-4000-8000-000000000051', '14370000-0000-4000-8000-000000000001', '14370000-0000-4000-8000-000000000010', 'Sal', 'x', '2024');

insert into public.campaign_members (campaign_id, user_id, role) values
  ('14370000-0000-4000-8000-000000000010', '14370000-0000-4000-8000-000000000002', 'player');

create function pg_temp.called() returns text language sql security definer as $$
  select rest_called from public.party_members where id = '14370000-0000-4000-8000-000000000051' $$;
grant execute on function pg_temp.called() to authenticated;
select set_config('request.jwt.claims', '{"sub":"14370000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

update public.party_members set rest_called = 'short' where id = '14370000-0000-4000-8000-000000000051';
select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'short');
select is(pg_temp.called(), null, 'a short rest answers a short call');

update public.party_members set rest_called = 'long' where id = '14370000-0000-4000-8000-000000000051';
select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'short');
select is(pg_temp.called(), 'long', 'a short rest leaves a long call waiting');
select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'long');
select is(pg_temp.called(), null, 'a long rest answers a long call');

update public.party_members set rest_called = 'short' where id = '14370000-0000-4000-8000-000000000051';
select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'long');
select is(pg_temp.called(), null, 'a long rest answers a short call too');

-- The second of two answers to one call is refused; the sheet's own uncalled rest is not.
update public.party_members set rest_called = 'short' where id = '14370000-0000-4000-8000-000000000051';
select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'short', '{}'::jsonb, true);
select throws_ok($$ select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'short', '{}'::jsonb, true) $$,
  'P0001', 'That rest was already taken or cancelled', 'a second answer to one call is refused');
select lives_ok($$ select public.take_spellcasting_rest('14370000-0000-4000-8000-000000000051', 'short') $$, 'a rest nobody called is still the hero''s to take');

select throws_ok($$ update public.party_members set rest_called = 'nap' where id = '14370000-0000-4000-8000-000000000051' $$,
  '23514', null, 'only a short or a long rest can be called');

-- A player at the table who plays someone else cannot call a rest on this hero.
select set_config('request.jwt.claims', '{"sub":"14370000-0000-4000-8000-000000000002","role":"authenticated"}', true);
update public.party_members set rest_called = 'long' where id = '14370000-0000-4000-8000-000000000051';
select is(pg_temp.called(), null, 'another player cannot set a call on a hero that is not theirs');

select * from finish();
rollback;
