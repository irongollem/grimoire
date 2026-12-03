begin;

create extension if not exists pgtap with schema extensions;
select plan(8);

-- A character's summary of what it remembers (20261203191612, #1021): one row of kind `summary` per character, with
-- the mark of how far it has folded the ledger in. It folds in memories the DM never shared, so it is never shown to
-- a player, never a keystone and never a secret's line; it alone may run to 2000 characters.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('10210000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'summary-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name) values ('10210000-0000-4000-8000-000000000010', '10210000-0000-4000-8000-000000000001', 'Summaries');
insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('10210000-0000-4000-8000-000000000020', '10210000-0000-4000-8000-000000000001', '10210000-0000-4000-8000-000000000010', 'Wren', '2024');
insert into public.npcs (id, user_id, campaign_id, name) values
  ('10210000-0000-4000-8000-000000000030', '10210000-0000-4000-8000-000000000001', '10210000-0000-4000-8000-000000000010', 'Honeycomb');

select lives_ok($$
  insert into public.npc_memories (npc_id, campaign_id, kind, body, covers_until)
  values ('10210000-0000-4000-8000-000000000030', '10210000-0000-4000-8000-000000000010', 'summary', repeat('I remember. ', 150), now())
$$, 'a summary is written, longer than one memory may be');

select throws_ok($$
  insert into public.npc_memories (npc_id, campaign_id, kind, body, covers_until)
  values ('10210000-0000-4000-8000-000000000030', '10210000-0000-4000-8000-000000000010', 'summary', 'A second account.', now())
$$, '23505', null, 'a character has one summary');

select throws_ok($$
  update public.npc_memories set audience = 'party' where kind = 'summary'
$$, '23514', null, 'a summary is never shown to the players');

select throws_ok($$
  update public.npc_memories set keystone = true where kind = 'summary'
$$, '23514', null, 'a summary is never a keystone');

select throws_ok($$
  update public.npc_memories set covers_until = null where kind = 'summary'
$$, '23514', null, 'a summary always says how far it covers');

select throws_ok($$
  insert into public.npc_memories (npc_id, campaign_id, kind, body, covers_until)
  values ('10210000-0000-4000-8000-000000000030', '10210000-0000-4000-8000-000000000010', 'event', 'A plain memory.', now())
$$, '23514', null, 'only a summary carries a mark');

select throws_ok($$
  insert into public.npc_memories (npc_id, campaign_id, kind, body)
  values ('10210000-0000-4000-8000-000000000030', '10210000-0000-4000-8000-000000000010', 'event', repeat('x', 1001))
$$, '23514', null, 'one memory stays within 1000 characters');

select throws_ok($$
  insert into public.party_member_memories (party_member_id, campaign_id, user_id, kind, body, covers_until, keystone)
  values ('10210000-0000-4000-8000-000000000020', '10210000-0000-4000-8000-000000000010', '10210000-0000-4000-8000-000000000001', 'summary', 'Mine.', now(), true)
$$, '23514', null, 'a party member''s summary is never a keystone either');

select * from finish();
rollback;
