begin;

create extension if not exists pgtap with schema extensions;
select plan(17);

-- The server half of releasing stored files (#1422, 20261208182045). A row that lets go of a file's URL queues the file;
-- the nightly `storage-release` drain deletes it only when `storage_stems_in_use` finds it nowhere.
--
-- Registry: every table with a `*_url` / `*_urls` column releases. Exempt tables go in `storage_release_exempt` with a
-- reason; there are none yet (encounter_state and agent_turns are exempt from the trigger, but have no `*_url` column, so
-- they never enter this check). The rich-text tables have no `*_url` column and are held to it by name.

create temporary table storage_release_exempt (name text primary key, reason text not null) on commit drop;

create temporary table storage_release_rich_text (name text primary key) on commit drop;
insert into storage_release_rich_text (name) values
  ('entity_notes'), ('notes'), ('player_journal_entries'), ('scriptorium_chapters');

-- 1. A new table with a picture column that never joins the registry leaks every file it lets go of.
select is_empty(
  $$
    select distinct c.table_name::text
      from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
     where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
       and c.column_name ~ '_urls?$'
       and c.table_name not in (select name from storage_release_exempt)
    except
    select c.relname::text
      from pg_trigger g join pg_class c on c.oid = g.tgrelid
     where g.tgname = c.relname || '_release_files' and not g.tgisinternal
  $$,
  'every public table with a *_url column has a release trigger or a written exemption'
);

-- 2. Rich text that drops an image leaks it unless the table releases.
select is_empty(
  $$
    select name from storage_release_rich_text
    except
    select c.relname::text from pg_trigger g join pg_class c on c.oid = g.tgrelid
     where g.tgname = c.relname || '_release_files' and not g.tgisinternal
  $$,
  'the rich-text tables have release triggers'
);

-- Fixture: content_sources has a `*_url` column and three required fields.
insert into public.content_sources (key, title, publisher, product_url)
values ('t1422', 'Test', 'Test', 'https://cdn.example.test/monster-images/u1/aaa.webp');

-- 3. Replacing a file's URL queues the old file.
update public.content_sources set product_url = 'https://cdn.example.test/monster-images/u1/bbb.webp' where key = 't1422';
select results_eq(
  $$ select bucket, stem from private.storage_release_queue $$,
  $$ values ('monster-images'::text, 'u1/aaa'::text) $$,
  'a replaced URL queues the old file, keyed by bucket and stem'
);

-- 4. An update that keeps the URL must not queue it, or every edit of a record would delete its picture.
update public.content_sources set title = 'Renamed' where key = 't1422';
select is(
  (select count(*)::int from private.storage_release_queue where stem = 'u1/bbb'), 0,
  'an update that keeps the URL queues nothing'
);

-- 5. Deleting the row queues what it held.
delete from public.content_sources where key = 't1422';
select is(
  (select count(*)::int from private.storage_release_queue where stem = 'u1/bbb'), 1,
  'deleting the row queues its file'
);

-- 6. A variant URL is the same file as its original: queued as separate stems, the original would never go.
select results_eq(
  $$ select stem from private.stored_file_stems('x https://cdn.example.test/npc-portraits/u2/ccc_w400.webp y') $$,
  $$ values ('u2/ccc'::text) $$,
  'a size variant URL yields its original''s stem'
);

-- 7. Supabase Storage URLs (local stacks, the pre-CDN rows) are files too.
select results_eq(
  $$ select bucket, stem from private.stored_file_stems('http://127.0.0.1:54321/storage/v1/object/public/sounds/u3/ddd.mp3?t=1') $$,
  $$ values ('sounds'::text, 'u3/ddd'::text) $$,
  'a Supabase Storage URL yields bucket and stem, query string dropped'
);

-- 8. A URL inside escaped JSON (rich text in a jsonb column) ends at the escaped quote.
select results_eq(
  $$ select stem from private.stored_file_stems('{"doc":"<img src=\"https://cdn.example.test/asset-images/u4/rte-1.png\">"}') $$,
  $$ values ('u4/rte-1'::text) $$,
  'a URL in escaped rich text ends at the escaped quote'
);

-- 9. A row outside the registry still keeps its file: the check reads every column, not the trigger list.
insert into public.content_sources (key, title, publisher) values ('t1422b', 'Holds a bare path u5/eee in its title', 'Test');
select results_eq(
  $$ select * from public.storage_stems_in_use(array['u5/eee', 'u5/nobody']) $$,
  $$ values ('u5/eee'::text) $$,
  'a stem named anywhere, even as a bare path, is in use; an unnamed one is not'
);

-- 10. A stem that cannot be matched as a literal is kept, never deleted on a guess.
select results_eq(
  $$ select * from public.storage_stems_in_use(array['u6/odd name']) $$,
  $$ values ('u6/odd name'::text) $$,
  'a stem with unsafe characters is reported in use'
);

-- 11. The grace period: a file let go of a moment ago (an undo, a draft about to be saved) is not yet due.
select is_empty(
  $$ select * from public.due_storage_releases('1 hour', 100) $$,
  'nothing is due inside the grace period'
);
-- Backdate by hand: the queue's own updated_at trigger would stamp now() over it.
alter table private.storage_release_queue disable trigger storage_release_queue_updated_at;
update private.storage_release_queue set updated_at = now() - interval '2 hours';
select is(
  (select count(*)::int from public.due_storage_releases('1 hour', 100)), 2,
  'entries past the grace period are due'
);

-- 12. The same bytes signed for upload again after release (a content-addressed name) must not be deleted under a draft.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('14220000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'storage-release@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.stored_objects (bucket, path, user_id, bytes, signed_at)
values ('monster-images', 'u1/aaa.webp', '14220000-0000-4000-8000-000000000001', 10, now());
select is(
  (select count(*)::int from public.due_storage_releases('1 hour', 100) where stem = 'u1/aaa'), 0,
  'a file signed for upload after its release waits'
);

-- 13. Settling removes only entries not let go of again since the drain read them.
update private.storage_release_queue set updated_at = now() where stem = 'u1/bbb';
select public.settle_storage_releases('monster-images', array['u1/aaa', 'u1/bbb'], now() - interval '1 hour');
select results_eq(
  $$ select stem from private.storage_release_queue order by stem $$,
  $$ values ('u1/bbb'::text) $$,
  'settling keeps an entry released again during the drain'
);

-- 14-16. The drain's functions are the service role's alone: a client that could call them could delete any file.
select ok(
  not has_function_privilege('authenticated', 'public.storage_stems_in_use(text[])', 'execute')
  and not has_function_privilege('anon', 'public.storage_stems_in_use(text[])', 'execute'),
  'storage_stems_in_use is not client-callable'
);
select ok(
  not has_function_privilege('authenticated', 'public.due_storage_releases(interval, integer)', 'execute')
  and not has_function_privilege('anon', 'public.due_storage_releases(interval, integer)', 'execute'),
  'due_storage_releases is not client-callable'
);
select ok(
  not has_function_privilege('authenticated', 'public.settle_storage_releases(text, text[], timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.settle_storage_releases(text, text[], timestamptz)', 'execute'),
  'settle_storage_releases is not client-callable'
);

select * from finish();
rollback;
