-- Files a row lets go of are released by the server, once nothing still uses them (#1422).
--
-- Until now each client path decided for itself whether a replaced or removed file was deleted. About a dozen never did
-- (AI art and cutouts over an existing picture, Illuminate, group portraits, map exports, library art edits, faction,
-- deity and pantheon deletes, Gallery deletes, rich text outside Notes, Items and the Journal, every script), and the one
-- that did, the picture field, deleted at pick time and without a reference check: Cancel after a replace left the row
-- pointing at a deleted file. On 8 Dec 2026 R2 held about 2,400 images (1.6 GB) that no row referenced.
--
-- Now a trigger on every table that can hold a file's URL queues each file URL that the old row held and the new row does
-- not (replaced, cut from rich text, or the row deleted, cascades included), whoever wrote it: the app, the MCP server,
-- a script. The `storage-release` edge function drains the queue nightly: after a grace period it deletes a file only
-- when `storage_stems_in_use` finds it nowhere in the database. That check scans every text and JSON column in
-- `public`, so a table missing from the trigger registry can only leak a file, never lose one that is in use.
--
-- One Fact, One Place:
-- 1. Where does this fact live today? Nowhere. `stored_objects.released_at` is a different fact (an object already
--    deleted, still inside its upload-signature window), and `stored_objects` only knows account-owned files, never
--    the shared `srd/` art.
-- 2. Why can no existing table hold it? A different lifetime: a row lives from the moment a file is let go of until the
--    nightly drain has deleted or kept it.
-- 3. What does it replace? The client-side deletes (`deleteUnreferencedByPublicUrl`, the picture field's pick-time
--    delete, `cleanupRemovedRichTextImages`, the Scriptorium sweep), removed in the same epic.

-- The queue. A stem is a file's path without its size suffix and extension, so an original and its `_wNNN` variants are
-- one entry. `updated_at` is the last time a row let go of it; the grace period runs from there.
create table private.storage_release_queue (
  bucket text not null,
  stem text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (bucket, stem)
);

create trigger storage_release_queue_updated_at
  before update on private.storage_release_queue
  for each row execute procedure update_updated_at();

-- Read and written only by the definer functions below; deny-all for everyone else.
alter table private.storage_release_queue enable row level security;
revoke all on private.storage_release_queue from public, anon, authenticated;

-- Every stored file a piece of text names by URL: CDN URLs (`https://cdn.<host>/<bucket>/<path>`) and Supabase Storage
-- public URLs. The bucket is not checked here; the drain drops any bucket the registry does not know.
create function private.stored_file_stems(p_doc text)
returns table (bucket text, stem text)
language sql
immutable
set search_path = ''
as $$
  select distinct m[2], regexp_replace(m[3], '(_w[0-9]+)?\.[A-Za-z0-9]+$', '')
    from regexp_matches(
      p_doc,
      'https?://(cdn\.[^/"\s\\]+|[^/"\s\\]+/storage/v1/object/public)/([a-z][a-z0-9-]*)/([^"\s?#\\<>'')]+\.[A-Za-z0-9]+)',
      'g'
    ) as m;
$$;

revoke execute on function private.stored_file_stems(text) from public, anon, authenticated;

-- The trigger. Definer, because the writer cannot touch the private queue. Rows that name no URL at all, and updates that
-- change nothing, return before any regex runs.
create function private.queue_released_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text := to_jsonb(OLD)::text;
  v_new text := '';
begin
  if strpos(v_old, '://') = 0 then
    return null;
  end if;
  if TG_OP = 'UPDATE' then
    v_new := to_jsonb(NEW)::text;
    if v_new = v_old then
      return null;
    end if;
  end if;

  insert into private.storage_release_queue (bucket, stem)
  select o.bucket, o.stem from private.stored_file_stems(v_old) as o
  except
  select n.bucket, n.stem from private.stored_file_stems(v_new) as n
  on conflict (bucket, stem) do update set updated_at = now();

  return null;
end;
$$;

revoke execute on function private.queue_released_files() from public, anon, authenticated;

-- The registry: every table with a text, JSON or array column releases, because any of them can carry a file's URL
-- (a picture column, rich text, a jsonb snapshot). A list of "picture tables" was tried first and missed rich text at
-- once (`item_entries.content`). The trigger only runs on update and delete, and returns before any regex for a row
-- naming no URL, so the cost on tables that never hold files is a serialisation per write. Exempt, each for a reason,
-- and still counted as references by `storage_stems_in_use`:
--   stored_objects      storage bookkeeping: the drain deletes these rows, which must not queue the files again
--   image_provenance    storage bookkeeping, keyed by stem
--   rate_limit_events   purged hourly by cron, never names a file
--   *_embeddings        derived search rows, rebuilt in bulk; they copy text, they own nothing
-- Two tables release on delete only: `encounter_state` (written on every combat action) and `agent_turns` (a
-- transcript). They hold copies of pictures other rows own, so an update there never lets go of a file anyone owns,
-- but the in-use check counts their copies: without a delete trigger, a file kept alive only by a fight or a turn
-- would never be queued again once that row went.
-- `supabase/tests/storage_release_registry.test.sql` holds every such table to "has the trigger, or is on this list".
-- A new table gets the trigger in the migration that creates it:
--   create trigger <table>_release_files after update or delete on public.<table>
--     for each row execute procedure private.queue_released_files();
do $$
declare
  t text;
begin
  for t in
    select distinct c.table_name
      from information_schema.columns as c
      join information_schema.tables as tb using (table_schema, table_name)
     where c.table_schema = 'public'
       and tb.table_type = 'BASE TABLE'
       and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
       and c.table_name not in ('encounter_state', 'agent_turns', 'stored_objects', 'image_provenance', 'rate_limit_events')
       and c.table_name not like '%\_embeddings'
  loop
    execute format(
      'create trigger %I after update or delete on public.%I for each row execute procedure private.queue_released_files()',
      t || '_release_files', t
    );
  end loop;
end;
$$;

create trigger encounter_state_release_files after delete on public.encounter_state
  for each row execute procedure private.queue_released_files();
create trigger agent_turns_release_files after delete on public.agent_turns
  for each row execute procedure private.queue_released_files();

-- Which of these stems does any row still name? Scans every text, JSON and array column in `public` except the storage
-- bookkeeping (`stored_objects`, `image_provenance`), so the answer never depends on the trigger registry. A stem is
-- matched as a literal anywhere in a value, with or without host or bucket, so a bare path counts as a use too. Stems
-- with characters outside [A-Za-z0-9/_.-] are reported as in use: they cannot be matched safely, and keeping is the
-- side doubt resolves toward.
create function public.storage_stems_in_use(p_stems text[])
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_left text[];
  v_found text[];
  v_re text;
begin
  return query select s from unnest(p_stems) as s where s !~ '^[A-Za-z0-9/_.-]+$';
  v_left := array(select s from unnest(p_stems) as s where s ~ '^[A-Za-z0-9/_.-]+$');

  for r in
    select c.table_name, c.column_name
      from information_schema.columns as c
      join information_schema.tables as t using (table_schema, table_name)
     where c.table_schema = 'public'
       and t.table_type = 'BASE TABLE'
       and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
       and c.table_name not in ('stored_objects', 'image_provenance')
  loop
    exit when cardinality(v_left) = 0;
    v_re := '(' || array_to_string(array(select replace(s, '.', '\.') from unnest(v_left) as s), '|') || ')';
    execute format(
      'select coalesce(array_agg(distinct m[1]), ''{}'') from public.%I as t, regexp_matches(t.%I::text, $1, ''g'') as m',
      r.table_name, r.column_name
    ) into v_found using v_re;
    if cardinality(v_found) > 0 then
      return query select unnest(v_found);
      v_left := array(select unnest(v_left) except select unnest(v_found));
    end if;
  end loop;
end;
$$;

revoke execute on function public.storage_stems_in_use(text[]) from public, anon, authenticated;
grant execute on function public.storage_stems_in_use(text[]) to service_role;

-- The queue entries whose grace period has passed, oldest first. An entry whose file was signed for upload again after
-- it was let go of (the same bytes uploaded again under a content-addressed name, perhaps into an unsaved draft) waits
-- for the next drain instead.
create function public.due_storage_releases(p_grace interval, p_limit integer)
returns table (bucket text, stem text)
language sql
stable
security definer
set search_path = ''
as $$
  select q.bucket, q.stem
    from private.storage_release_queue as q
   where q.updated_at < now() - p_grace
     and not exists (
       select 1 from public.stored_objects as so
        where so.bucket = q.bucket and starts_with(so.path, q.stem) and so.signed_at > q.updated_at
     )
   order by q.updated_at
   limit p_limit;
$$;

revoke execute on function public.due_storage_releases(interval, integer) from public, anon, authenticated;
grant execute on function public.due_storage_releases(interval, integer) to service_role;

-- Settle entries the drain has handled, deleted or kept. Only entries not let go of again since `p_before` are removed,
-- so a release that lands while the drain runs is not lost.
create function public.settle_storage_releases(p_bucket text, p_stems text[], p_before timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.storage_release_queue as q
   where q.bucket = p_bucket and q.stem = any (p_stems) and q.updated_at <= p_before;
$$;

revoke execute on function public.settle_storage_releases(text, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.settle_storage_releases(text, text[], timestamptz) to service_role;

-- Queue files by hand, or put them back at the end of the queue. The drain calls it for a file whose delete failed, so
-- one that keeps failing waits out another grace period instead of heading every read and starving the rest. A
-- signed-in release calls it for a file uploaded inside the grace period, which an unsaved form may still be holding.
create function public.queue_storage_releases(p_bucket text, p_stems text[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.storage_release_queue (bucket, stem)
  select p_bucket, s from unnest(p_stems) as s
  on conflict (bucket, stem) do update set updated_at = now();
$$;

revoke execute on function public.queue_storage_releases(text, text[]) from public, anon, authenticated;
grant execute on function public.queue_storage_releases(text, text[]) to service_role;

-- Which of these stems were signed for upload after `p_since`? Asked between the in-use scan and the delete: an upload
-- signed in that window may be about to be saved into a row, so its file is not deleted now.
create function public.storage_stems_signed_since(p_bucket text, p_stems text[], p_since timestamptz)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select distinct s
    from unnest(p_stems) as s
    join public.stored_objects as so
      on so.bucket = p_bucket and starts_with(so.path, s) and so.signed_at > p_since;
$$;

revoke execute on function public.storage_stems_signed_since(text, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.storage_stems_signed_since(text, text[], timestamptz) to service_role;

-- Nightly drain. No queue, no call and no Vault read. The URL and bearer token are Vault secrets
-- (`storage_release_url`, `storage_release_token`), the token also the function's STORAGE_RELEASE_TOKEN secret; until
-- both are set the queue simply waits, which loses nothing.
select cron.schedule($cron$drain-storage-releases$cron$, $cron$25 3 * * *$cron$, $cron$
  do $drain$
  declare
    hook_url text;
    hook_token text;
    waiting integer;
  begin
    select count(*) into waiting from private.storage_release_queue;
    if waiting = 0 then
      return;
    end if;

    select decrypted_secret into hook_url from vault.decrypted_secrets where name = 'storage_release_url' limit 1;
    select decrypted_secret into hook_token from vault.decrypted_secrets where name = 'storage_release_token' limit 1;

    if hook_url is null then
      raise warning 'drain-storage-releases: vault secret storage_release_url is not set; % file(s) are waiting', waiting;
    end if;
    if hook_token is null then
      raise warning 'drain-storage-releases: vault secret storage_release_token is not set; % file(s) are waiting', waiting;
    end if;
    if hook_url is null or hook_token is null then
      return;
    end if;

    perform net.http_post(
      url     := hook_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || hook_token),
      body    := '{}'::jsonb,
      -- pg_net gives up after 5 seconds by default; the drain works for up to 100.
      timeout_milliseconds := 150000
    );
  end
  $drain$;
$cron$);

-- The two reference checks the client used before deleting are replaced by `storage_stems_in_use`, which the server
-- asks; nothing calls them any more.
drop function public.scriptorium_pictures_in_use(text[]);
drop function public.open_book_images_in_use(text[]);
