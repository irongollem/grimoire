begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

-- The opening of a backstory is private (#1290). It lived on party_members.player_description, a row every member of
-- the campaign reads whole, so any player could read every other player's opening. It is now a row of its own that
-- only the character's owner, the player seated at it and the DM read or write.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('12900000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bo-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12900000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bo-lotte@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12900000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bo-bram@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12900000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bo-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('12900000-0000-4000-8000-000000000010', '12900000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');

-- Tansy is Lotte's own character. Old Marn was made by the DM and Bram sits at it, so Bram reaches it by his seat alone.
insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('12900000-0000-4000-8000-000000000020', '12900000-0000-4000-8000-000000000002', '12900000-0000-4000-8000-000000000010', 'Tansy', '2014'),
  ('12900000-0000-4000-8000-000000000021', '12900000-0000-4000-8000-000000000001', '12900000-0000-4000-8000-000000000010', 'Old Marn', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12900000-0000-4000-8000-000000000010', '12900000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12900000-0000-4000-8000-000000000010', '12900000-0000-4000-8000-000000000002', 'player', 'Lotte', '12900000-0000-4000-8000-000000000020'),
  ('12900000-0000-4000-8000-000000000010', '12900000-0000-4000-8000-000000000003', 'player', 'Bram', '12900000-0000-4000-8000-000000000021')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

-- ── Lotte writes and reads her own ───────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12900000-0000-4000-8000-000000000002', true);
select lives_ok($$
  insert into public.party_member_backstories (party_member_id, opening)
  values ('12900000-0000-4000-8000-000000000020', 'She left the Mere owing a debt.')
$$, 'a player writes the opening of their own character''s backstory');
select is((select opening from public.party_member_backstories where party_member_id = '12900000-0000-4000-8000-000000000020'),
          'She left the Mere owing a debt.', 'and reads it back');

-- ── Bram, at the same table, does not ────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12900000-0000-4000-8000-000000000003', true);
select is((select count(*)::int from public.party_members where id = '12900000-0000-4000-8000-000000000020'), 1,
          'control: another player does read the character itself');
select is_empty($$ select 1 from public.party_member_backstories where party_member_id = '12900000-0000-4000-8000-000000000020' $$,
          'another player at the table cannot read the opening');
select throws_ok($$
  insert into public.party_member_backstories (party_member_id, opening)
  values ('12900000-0000-4000-8000-000000000021', 'x'), ('12900000-0000-4000-8000-000000000020', 'y')
$$, '42501', null, 'nor write one for someone else''s character');
select lives_ok($$
  update public.party_member_backstories set opening = 'Bram was here' where party_member_id = '12900000-0000-4000-8000-000000000020';
  delete from public.party_member_backstories where party_member_id = '12900000-0000-4000-8000-000000000020'
$$, 'an update or delete of someone else''s opening matches no row');
select lives_ok($$
  insert into public.party_member_backstories (party_member_id, opening)
  values ('12900000-0000-4000-8000-000000000021', 'Marn kept the ferry.')
$$, 'control: the player seated at a character the DM made writes its opening');

-- ── A stranger reads nothing ─────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12900000-0000-4000-8000-000000000004', true);
select is_empty($$ select 1 from public.party_member_backstories $$, 'an account outside the campaign reads no opening');

-- ── The DM reads and edits every one ─────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12900000-0000-4000-8000-000000000001', true);
select is((select opening from public.party_member_backstories where party_member_id = '12900000-0000-4000-8000-000000000020'),
          'She left the Mere owing a debt.', 'the DM reads a player''s opening, which Bram''s update did not change');
select is((select count(*)::int from public.party_member_backstories), 2, 'the DM reads every opening at the table');
select lives_ok($$
  update public.party_member_backstories set opening = 'She left the Mere owing two debts.'
   where party_member_id = '12900000-0000-4000-8000-000000000020'
$$, 'and edits it');

-- ── Signed out, nothing ──────────────────────────────────────────────────────
reset role;
set local role anon;
select throws_ok($$ select 1 from public.party_member_backstories $$, '42501', null, 'anon has no grant on the table');

-- ── A copied character keeps its opening ─────────────────────────────────────
reset role;
create temp table copied on commit drop as
  select private.copy_party_member('12900000-0000-4000-8000-000000000020', jsonb_build_object('name', 'Tansy again')) as id;
select is((select b.opening from public.party_member_backstories b join copied c on c.id = b.party_member_id),
          'She left the Mere owing two debts.', 'a copy of the character carries the opening');

select * from finish();
rollback;
