-- AI in a campaign is one three-stop choice, not a switch (#1449).
--
-- 1. Where does this fact live today? `campaigns.ai_enabled` (boolean, null = not chosen).
-- 2. Why can no existing column hold it? The choice gained a third value, "Smart search only", which a boolean cannot
--    say. A new column on the same row, not a new table: one value per campaign, the same audience.
-- 3. What does it replace? `campaigns.ai_enabled`, dropped below in the same migration with every reader moved.
--
-- `ai_level_reask` is the second column. It marks the campaigns whose owner switched AI off while "off" was the only
-- alternative to everything, so that they are asked once more now there is a middle stop (maintainer, 15 Dec 2026).
-- Nothing holds that today: after the backfill their 'search' is indistinguishable from one chosen on the new slider,
-- and `ai_acknowledgements` is per account, so it cannot say which campaign was asked. It goes false when answered.
--
-- Existing data: true -> 'everything', false -> 'search' (embeddings and import matching already ran for those
-- campaigns whatever the switch said), null stays null (the chooser offers it; it behaves as 'search' until then).

alter table public.campaigns
  add column ai_level text,
  add constraint campaigns_ai_level_check check (ai_level in ('none', 'search', 'everything')),
  add column ai_level_reask boolean not null default false;

-- A backfill is not an edit: leave `updated_at` alone.
alter table public.campaigns disable trigger campaigns_updated_at;
update public.campaigns
   set ai_level = case when ai_enabled then 'everything' else 'search' end
 where ai_enabled is not null;
update public.campaigns set ai_level_reask = true where ai_enabled = false;
alter table public.campaigns enable trigger campaigns_updated_at;

comment on column public.campaigns.ai_level_reask is
  'True for a campaign whose AI was switched off before the three stops existed (#1449): its owner is shown the chooser once, on smart search, and answering or closing it sets this false. Only the owner may set it.';

comment on column public.campaigns.ai_level is
  'The campaign owner''s AI choice, EU AI Act Art 50 gateway (context/compliance/ai-act.md §4): ''none'', ''search'' (smart search only) or ''everything''; null = not chosen yet (all new campaigns start here) and behaves as ''search'' until chosen. Only the owner may set it. Which model calls each value allows is supabase/functions/_shared/aiCalls.ts.';

CREATE OR REPLACE FUNCTION private.guard_campaign_owner_columns() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.uid()) is null or old.user_id = (select auth.uid()) then
    return new;
  end if;
  -- spotify_client_id is not here: it is a public OAuth client id and travels
  -- with the campaign (#180).
  if new.user_id           is distinct from old.user_id
     or new.image_provider    is distinct from old.image_provider
     or new.ai_level          is distinct from old.ai_level
     or new.ai_level_reask    is distinct from old.ai_level_reask
     or new.ical_token        is distinct from old.ical_token
     or new.is_archived       is distinct from old.is_archived
     or new.opening_quest_id  is distinct from old.opening_quest_id then
    raise exception 'Only the campaign''s owner can change that'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_users() RETURNS TABLE(user_id uuid, email text, display_name text, created_at timestamp with time zone, plan_id text, status text, ai_credits bigint, suspended_at timestamp with time zone, banned boolean, last_active_at timestamp with time zone, campaigns_owned integer, campaigns_ai_on integer, campaigns_playing integer, is_child boolean, exempt_reason text, retention_state text, inactivity_notice_sent_at timestamp with time zone, product_news boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not private.is_app_admin() then
    raise exception 'Access denied';
  end if;

  return query
  select
    u.id                                          as user_id,
    u.email::text                                 as email,
    (u.raw_user_meta_data ->> 'display_name')     as display_name,
    u.created_at                                  as created_at,
    coalesce(s.plan_id, 'free')                   as plan_id,
    coalesce(s.status,  'active')                 as status,
    coalesce(b.balance, 0)::bigint                as ai_credits,
    s.suspended_at                                as suspended_at,
    (u.banned_until is not null and u.banned_until > now()) as banned,
    r.last_active_at                              as last_active_at,
    own.owned                                     as campaigns_owned,
    own.ai_on                                     as campaigns_ai_on,
    (select count(*)::integer from campaign_members m join campaigns c on c.id = m.campaign_id
      where m.user_id = u.id and c.user_id <> u.id)
                                                  as campaigns_playing,
    private.is_child_account(u.id)                as is_child,
    r.exempt_reason                               as exempt_reason,
    r.retention_state                             as retention_state,
    r.inactivity_notice_sent_at                   as inactivity_notice_sent_at,
    -- No row means no consent: unlike the transactional toggles, OFF by default.
    coalesce(np.email_product_news, false)        as product_news
  from auth.users u
  left join user_subscriptions s on s.user_id = u.id
  left join ai_credit_balance   b on b.user_id = u.id
  left join notification_preferences np on np.user_id = u.id
  join private.account_retention() r on r.user_id = u.id
  cross join lateral (
    select count(*)::integer                                    as owned,
           (count(*) filter (where c.ai_level = 'everything'))::integer as ai_on
      from campaigns c
     where c.user_id = u.id and c.demo_source is null and not coalesce(c.demo_template, false)
  ) own
  order by u.created_at desc;
end;
$$;

CREATE OR REPLACE FUNCTION private.copy_demo_template(p_template uuid, p_owner uuid, p_version text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $_$
declare
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_template_owner uuid;
  v_new_campaign   uuid := gen_random_uuid();
  v_campaign       jsonb;
  v_location       jsonb;
  v_bad            text;
  v_count          bigint;
  v_cols           text;
  v_ins            text;
  v_sel            text;
  v_progress       boolean;
  r                record;
  m                record;
begin
  select user_id into v_template_owner from public.campaigns where id = p_template;
  if v_template_owner is null then
    raise exception 'The demo template does not exist';
  end if;

  perform set_config('grimoire.bypass_quota', 'on', true);
  perform set_config('grimoire.copying_campaign', 'on', true);

  drop table if exists pg_temp.demo_rows;
  drop table if exists pg_temp.demo_map;
  create temp table demo_rows (
    seq      bigserial primary key,
    tbl      text not null,
    old_id   uuid,
    new_id   uuid,
    data     jsonb not null,
    deferred jsonb not null default '{}',
    done     boolean not null default false,
    err      text
  ) on commit drop;
  create temp table demo_map (old_id uuid primary key, new_id uuid not null) on commit drop;

  -- 1. Collect. Tier 1 by campaign, then tier 2 through its parent.
  for r in
    select d.table_name,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 1 and d.copy
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.campaign_id = $1',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name
    ) using p_template;
  end loop;

  -- A planned evening is scheduling with real players (#1437 n4): only the
  -- sessions that were played or run are part of the template.
  delete from pg_temp.demo_rows
   where tbl = 'campaign_sessions'
     and data ->> 'schedule_status' is not null
     and data ->> 'started_at' is null
     and data ->> 'played_on' is null;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null;

  for r in
    select d.table_name, d.parent_column,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and not private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.%I in (select old_id from pg_temp.demo_map)',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name, r.parent_column
    );
  end loop;

  -- A spell a feature gives is not copied: the copied characters' own features give it again at the end.
  delete from pg_temp.demo_rows where tbl = 'character_spells' and data ->> 'granted_by_feature' is not null;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null
  on conflict (old_id) do nothing;

  insert into pg_temp.demo_map (old_id, new_id) values (p_template, v_new_campaign), (v_template_owner, p_owner)
  on conflict (old_id) do nothing;

  select to_jsonb(c) into v_campaign from public.campaigns c where c.id = p_template;

  -- 2. Validate. The template becomes readable by every user who loads it, so
  --    it must not carry anyone else's identity or point into the author's
  --    other content. Both checks fail loudly, and publish_demo_version() runs
  --    this copy as a dry run, so a bad template is refused at publish time
  --    rather than discovered by the next new user.
  select count(*) into v_count
    from (select data from pg_temp.demo_rows union all select v_campaign) d
   cross join lateral regexp_matches(d.data::text, c_uuid, 'g') x
    join auth.users u on u.id = x[1]::uuid
   where not exists (select 1 from pg_temp.demo_map mm where mm.old_id = u.id);
  if v_count > 0 then
    raise exception 'The demo template references another account; remove its players and invites first';
  end if;

  -- A reference into a table the demo copies must be to a row the demo copies.
  select string_agg(distinct d.tbl || '.' || a.attname, ', ') into v_bad
    from pg_temp.demo_rows d
    join pg_class cl on cl.relname = d.tbl and cl.relnamespace = 'public'::regnamespace
    join pg_constraint con on con.conrelid = cl.oid and con.contype = 'f'
    join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
    join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
   where (ref.relname = 'campaigns'
          or ref.relname in (select table_name from private.demo_campaign_tables where copy))
     and d.data ->> a.attname is not null
     and not exists (select 1 from pg_temp.demo_map mm where mm.old_id = (d.data ->> a.attname)::uuid);
  if v_bad is not null then
    raise exception 'The demo template points at rows outside itself (%)', v_bad;
  end if;

  -- And a reference to a user-owned table the demo does not copy (a Scriptorium
  -- document, a tile pack) would hand the loader an id they cannot read.
  for r in
    select distinct cl.relname as tbl, a.attname as col, ref.relname as ref_tbl
      from pg_constraint con
      join pg_class cl on cl.oid = con.conrelid and cl.relnamespace = 'public'::regnamespace
      join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
      join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
     where con.contype = 'f'
       and cl.relname in (select table_name from private.demo_campaign_tables where copy)
       and ref.relname <> 'campaigns'
       and ref.relname not in (select table_name from private.demo_campaign_tables where copy)
       and exists (select 1 from pg_attribute ua
                    where ua.attrelid = ref.oid and ua.attname = 'user_id' and not ua.attisdropped)
  loop
    execute format(
      'select count(*) from pg_temp.demo_rows d join public.%I t on t.id = (d.data ->> %L)::uuid where d.tbl = %L and t.user_id is not null',
      r.ref_tbl, r.col, r.tbl
    ) into v_count;
    if v_count > 0 then
      raise exception 'The demo template points at its author''s own content outside the campaign (%.%)', r.tbl, r.col;
    end if;
  end loop;

  -- 3. Remap every copied row, and the campaign row, through the id map.
  update pg_temp.demo_rows d set new_id = mm.new_id
    from pg_temp.demo_map mm where mm.old_id = d.old_id;

  for r in select seq, data from pg_temp.demo_rows loop
    update pg_temp.demo_rows
       set data = private.remap_demo_ids(r.data::text, v_template_owner)::jsonb
     where seq = r.seq;
  end loop;

  v_campaign := private.remap_demo_ids(v_campaign::text, v_template_owner)::jsonb;
  v_location := v_campaign -> 'current_location_id';

  -- Stamp provenance, restart the clocks, and set the cycle-breaking columns
  -- aside to restore once every row exists.
  update pg_temp.demo_rows d
     set data = d.data
                || case when d.data ? 'demo_source' then jsonb_build_object('demo_source', p_version) else '{}'::jsonb end
                || case when d.data ? 'created_at' then jsonb_build_object('created_at', now()) else '{}'::jsonb end
                || case when d.data ? 'updated_at' then jsonb_build_object('updated_at', now()) else '{}'::jsonb end
   -- Every row, but a WHERE is still required: PostgREST sessions load
   -- pg_safeupdate, which rejects an UPDATE without one -- even on a temp table.
   where d.seq is not null;

  update pg_temp.demo_rows d
     set deferred = (select coalesce(jsonb_object_agg(col, d.data -> col), '{}'::jsonb)
                       from unnest(t.defer_columns) col
                      where d.data ->> col is not null),
         data = d.data || (select coalesce(jsonb_object_agg(col, null), '{}'::jsonb)
                             from unnest(t.defer_columns) col
                            where d.data ->> col is not null)
    from private.demo_campaign_tables t
   where t.table_name = d.tbl and cardinality(t.defer_columns) > 0;

  -- 4. The campaign row. Built from the template, minus everything that is the
  --    author's rather than the campaign's: the Spotify client, the
  --    iCal feed token (a capability URL), the template flags, and the AI
  --    choice. `ai_level` is the owner's consent under the AI Act (see
  --    context/compliance/ai-act.md §4) -- only the owner may give it, so the
  --    copy starts unchosen and asks its new owner, whatever the author picked.
  --    The picture provider choice goes with it. AI provenance on the content itself
  --    is copied verbatim: that marks what the content is, not who consented.
  v_campaign := v_campaign || jsonb_build_object(
    'id', v_new_campaign,
    'user_id', p_owner,
    'demo_template', false,
    'demo_version', null,
    'demo_source', p_version,
    'is_archived', false,
    'ical_token', gen_random_uuid(),
    'spotify_client_id', null,
    'ai_level', null,
    'ai_level_reask', false,
    'image_provider', null,
    'current_location_id', null,
    'created_at', now(),
    'updated_at', now()
  );
  insert into public.campaigns
  select * from jsonb_populate_record(null::public.campaigns, v_campaign);

  -- The campaigns insert trigger enables the default sources; the template's
  -- own set is copied below instead.
  delete from public.campaign_enabled_sources where campaign_id = v_new_campaign;

  -- 5. Insert in passes until every row lands.
  loop
    v_progress := false;
    for r in
      select d.tbl,
             exists (select 1 from pg_constraint con
                      where con.contype = 'f'
                        and con.conrelid = format('public.%I', d.tbl)::regclass
                        and con.confrelid = con.conrelid) as self_ref
        from pg_temp.demo_rows d
       where not d.done
       group by d.tbl
       order by d.tbl
    loop
      -- The columns a row may be written with: never a generated column (world_links' from_id/to_id) or an identity
      -- column the table generates itself. `select x.*` wrote them too, and Postgres refuses that.
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
             string_agg('x.' || quote_ident(a.attname), ', ' order by a.attnum)
        into v_ins, v_sel
        from pg_attribute a
       where a.attrelid = format('public.%I', r.tbl)::regclass and a.attnum > 0 and not a.attisdropped
         and a.attgenerated = '' and a.attidentity <> 'a';
      begin
        execute format(
          'insert into public.%I (%s) select %s from pg_temp.demo_rows d cross join lateral jsonb_populate_record(null::public.%I, d.data) x where d.tbl = %L and not d.done',
          r.tbl, v_ins, v_sel, r.tbl, r.tbl
        );
        update pg_temp.demo_rows set done = true, err = null where tbl = r.tbl and not done;
        v_progress := true;
      exception when others then
        update pg_temp.demo_rows set err = sqlerrm where tbl = r.tbl and not done;
        -- A table that references itself cannot go in one statement when a
        -- child precedes its parent; take it a row at a time.
        if r.self_ref then
          for m in select seq, data from pg_temp.demo_rows where tbl = r.tbl and not done order by seq loop
            begin
              execute format(
                'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) x',
                r.tbl, v_ins, v_sel, r.tbl
              ) using m.data;
              update pg_temp.demo_rows set done = true, err = null where seq = m.seq;
              v_progress := true;
            exception when others then
              update pg_temp.demo_rows set err = sqlerrm where seq = m.seq;
            end;
          end loop;
        end if;
      end;
    end loop;

    exit when not exists (select 1 from pg_temp.demo_rows where not done);

    if not v_progress then
      raise exception 'The demo template could not be copied: %',
        (select string_agg(distinct tbl || ': ' || err, '; ') from pg_temp.demo_rows where not done);
    end if;
  end loop;

  -- 6. Restore the deferred references.
  for r in select tbl, new_id, deferred from pg_temp.demo_rows where deferred <> '{}'::jsonb loop
    select string_agg(format('%I = src.%I', k, k), ', ') into v_cols
      from jsonb_object_keys(r.deferred) k;
    execute format(
      'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) src where t.id = $2',
      r.tbl, v_cols, r.tbl
    ) using r.deferred, r.new_id;
  end loop;

  -- 7. The embeddings, table to table. They hold nothing to remap but their
  --    parent's id, and routing 1,536-float vectors through jsonb and the text
  --    remap above was most of the copy's time: 7 to 14 seconds against the
  --    8-second statement timeout every logged-in request runs under (#917).
  for r in
    select d.table_name, d.parent_column
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into public.%1$I (%2$I, embedding, embedding_model, source_hash) '
      'select mm.new_id, e.embedding, e.embedding_model, e.source_hash '
      'from public.%1$I e join pg_temp.demo_map mm on mm.old_id = e.%2$I',
      r.table_name, r.parent_column
    );
  end loop;

  -- 8. The Open Book (#1085), when the template has one: its settings and the author's per-entry choices, so a
  --    new user can open a book that is already laid out. Never its releases, and never public: the copy starts
  --    closed, with no release, unindexed, under an address of its own (the template's is unique and is the
  --    author's). Releasing it is the new owner's act. An entry choice about a row the copy left out is dropped.
  insert into public.open_books (campaign_id, slug, title, subtitle, cover_art, cover_image_url, leather, chapters,
                                 include_shared, allow_pdf, indexable, is_open, live_release_id)
  select v_new_campaign,
         'demo-' || left(replace(v_new_campaign::text, '-', ''), 12),
         b.title, b.subtitle, b.cover_art, b.cover_image_url, b.leather, b.chapters,
         b.include_shared, b.allow_pdf, false, false, null
    from public.open_books b
   where b.campaign_id = p_template;

  insert into public.open_book_entries (campaign_id, entity_type, entity_id, included)
  select v_new_campaign, e.entity_type, mm.new_id, e.included
    from public.open_book_entries e
    join pg_temp.demo_map mm on mm.old_id = e.entity_id
   where e.campaign_id = p_template
     and exists (select 1 from public.open_books b where b.campaign_id = v_new_campaign);

  if v_location is not null and v_location <> 'null'::jsonb then
    update public.campaigns set current_location_id = (v_location #>> '{}')::uuid where id = v_new_campaign;
  end if;

  perform set_config('grimoire.copying_campaign', 'off', true);

  -- The characters are whole now, so what their features give them can be read.
  perform private.try_sync_feature_spells(pm.id) from public.party_members pm where pm.campaign_id = v_new_campaign;
  perform set_config('grimoire.bypass_quota', 'off', true);

  return v_new_campaign;
end;
$_$;

alter table public.campaigns drop column ai_enabled;
