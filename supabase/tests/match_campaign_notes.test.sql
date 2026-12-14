begin;

create extension if not exists pgtap with schema extensions;
select plan(2);

-- match_campaign_notes(p_session_notes_only) (#1437): the Chronicler's "what came before" is the recaps. A note merely
-- written during a session is the DM's own material and must not take one of the matches.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('98900000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'notes-match@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name) values
  ('98900000-0000-4000-8000-000000000010', '98900000-0000-4000-8000-000000000001', 'Matched');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('98900000-0000-4000-8000-000000000010', '98900000-0000-4000-8000-000000000001', 'dm', 'DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.campaign_sessions (id, campaign_id, user_id, number) values
  ('98900000-0000-4000-8000-000000000020', '98900000-0000-4000-8000-000000000010', '98900000-0000-4000-8000-000000000001', 4);
insert into public.notes (id, user_id, campaign_id, title, session_id) values
  ('98900000-0000-4000-8000-000000000030', '98900000-0000-4000-8000-000000000001', '98900000-0000-4000-8000-000000000010', 'Recap', '98900000-0000-4000-8000-000000000020'),
  ('98900000-0000-4000-8000-000000000031', '98900000-0000-4000-8000-000000000001', '98900000-0000-4000-8000-000000000010', 'The twist', '98900000-0000-4000-8000-000000000020');
update public.campaign_sessions set recap_note_id = '98900000-0000-4000-8000-000000000030'
 where id = '98900000-0000-4000-8000-000000000020';
insert into public.note_embeddings (note_id, embedding, embedding_model, source_hash)
select id, array_fill(1::real, array[1536])::extensions.vector, 'test-model', 'h'
  from public.notes where campaign_id = '98900000-0000-4000-8000-000000000010';

select set_eq(
  $$ select title from public.match_campaign_notes(array_fill(1::real, array[1536])::extensions.vector,
       '98900000-0000-4000-8000-000000000010', '98900000-0000-4000-8000-000000000001', 'test-model', null, true, 6) $$,
  array['Recap'],
  'the Chronicler hears the recap, not the other note written that evening');
select set_eq(
  $$ select title from public.match_campaign_notes(array_fill(1::real, array[1536])::extensions.vector,
       '98900000-0000-4000-8000-000000000010', '98900000-0000-4000-8000-000000000001', 'test-model', null, false, 6) $$,
  array['Recap', 'The twist'],
  'the DM''s own search still hears both');

select * from finish();
rollback;
