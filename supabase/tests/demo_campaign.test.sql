-- The demo campaign (#912, migration 20260925002215).
--
-- Two halves. The structural half pins the table classification against the
-- live catalogue: a campaign-scoped table the demo list does not mention, or a
-- new foreign-key cycle nobody deferred, fails here rather than in every new
-- user's first minute. The behavioural half publishes a small template with each
-- awkward shape in it -- a room inside a site, the locations <-> npcs and notes
-- <-> calendar_events cycles, a quest whose entry beat points back at it, an
-- attachment whose reference is a text column no foreign key describes -- and
-- checks that a Free user's copy is complete, correctly rewired, quota-free,
-- tamper-proof, resettable and removable without leaving anything behind. The
-- pre-made character is a caster on purpose: a class spell is the row whose
-- triggers object when its class is purged from under it (20261002081834).

begin;

create extension if not exists pgtap with schema extensions;
select plan(76);

-- ── Structure ───────────────────────────────────────────────────────────────

select is_empty(
  $$
    select c.table_name::text
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'campaign_id'
    except
    select table_name from private.demo_campaign_tables where tier = 1
  $$,
  'every campaign-scoped table is classified for the demo copy -- add a new one to private.demo_campaign_tables'
);

select is_empty(
  $$
    select d.table_name
      from private.demo_campaign_tables d
     where not exists (select 1 from information_schema.tables t
                        where t.table_schema = 'public' and t.table_name = d.table_name and t.table_type = 'BASE TABLE')
        or (d.tier = 1 and not exists (select 1 from information_schema.columns c
                                        where c.table_schema = 'public' and c.table_name = d.table_name
                                          and c.column_name = 'campaign_id'))
  $$,
  'every classified table exists, and every tier-1 table has a campaign_id'
);

-- A table without campaign_id that points at a copied row is part of the
-- campaign too: copy it through its parent, or say why not.
select is_empty(
  $$
    select distinct src.relname::text
      from pg_constraint con
      join pg_class src on src.oid = con.conrelid and src.relnamespace = 'public'::regnamespace and src.relkind = 'r'
      join pg_class dst on dst.oid = con.confrelid
     where con.contype = 'f'
       and dst.relname in (select table_name from private.demo_campaign_tables where copy)
       and dst.relnamespace = 'public'::regnamespace
       and src.relname <> 'campaigns'
       and not exists (select 1 from information_schema.columns c
                        where c.table_schema = 'public' and c.table_name = src.relname and c.column_name = 'campaign_id')
    except
    select table_name from private.demo_campaign_tables where tier = 2
  $$,
  'every table hanging off a copied table is classified as tier 2'
);

select is_empty(
  $$
    select d.table_name
      from private.demo_campaign_tables d
     where d.tier = 2
       and not exists (
         select 1
           from pg_constraint con
           join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
          where con.contype = 'f'
            and con.conrelid = format('public.%I', d.table_name)::regclass
            and con.confrelid = format('public.%I', d.parent_table)::regclass
            and a.attname = d.parent_column
       )
  $$,
  'each tier-2 parent_column is a real foreign key to its parent_table'
);

select is_empty(
  $$
    select d.table_name
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy
       and d.parent_table not in (select table_name from private.demo_campaign_tables where tier = 1 and copy)
  $$,
  'a copied tier-2 table hangs off a copied tier-1 table'
);

select is_empty(
  $$
    select d.table_name || '.' || col
      from private.demo_campaign_tables d, unnest(d.defer_columns) col
     where not exists (select 1 from information_schema.columns c
                        where c.table_schema = 'public' and c.table_name = d.table_name
                          and c.column_name = col and c.is_nullable = 'YES')
  $$,
  'every deferred column exists and is nullable, since it goes in null'
);

-- The copy inserts in passes, so any foreign-key cycle among copied tables that
-- is not broken by a deferred column would stall it.
select is_empty(
  $$
    with recursive
    copied as (
      select table_name, defer_columns from private.demo_campaign_tables where copy
    ),
    edges as (
      select distinct src.relname::text as src, dst.relname::text as dst
        from pg_constraint con
        join pg_class src on src.oid = con.conrelid and src.relnamespace = 'public'::regnamespace
        join pg_class dst on dst.oid = con.confrelid and dst.relnamespace = 'public'::regnamespace
        join copied cs on cs.table_name = src.relname
        join copied cd on cd.table_name = dst.relname
       where con.contype = 'f'
         and src.oid <> dst.oid
         and not exists (select 1 from pg_attribute a
                          where a.attrelid = src.oid and a.attnum = any (con.conkey)
                            and a.attname = any (cs.defer_columns))
    ),
    reach (src, dst) as (
      select src, dst from edges
      union
      select r.src, e.dst from reach r join edges e on e.src = r.dst
    )
    select src from reach where src = dst
  $$,
  'the foreign keys among copied tables, minus deferred columns, have no cycle'
);

select is_empty(
  $$
    select p.proname::text
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('load_demo_campaign', 'get_demo_status', 'publish_demo_version')
       and has_function_privilege('anon', p.oid, 'EXECUTE')
  $$,
  'anon cannot reach any demo RPC'
);

select is_empty(
  $$
    select p.proname::text
      from pg_proc p
     where p.pronamespace = 'private'::regnamespace
       and p.proname in ('copy_demo_template', 'purge_demo_campaign')
       and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  $$,
  'authenticated cannot call the private copy or purge directly'
);

-- ── Fixture: an author (admin), a newcomer on Free, and a would-be player ───

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91200000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'demo-author@example.invalid', '', '{"role":"admin"}'::jsonb, '{}'::jsonb),
  ('91200000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'demo-newcomer@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('91200000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'demo-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

-- A developer's stack may hold a published template (the seed is a production
-- dump); this test publishes its own. Unpublished here, restored by rollback.
update public.campaigns set demo_template = false, demo_version = null where demo_template;

insert into public.campaigns (id, user_id, name, game_system)
values ('91200000-0000-4000-8000-000000000010', '91200000-0000-4000-8000-000000000001', 'Sugarwell', 'dnd5e-2014');

insert into public.locations (id, user_id, campaign_id, name, location_type) values
  ('91200000-0000-4000-8000-000000000020', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'The Understage', 'dungeon');
insert into public.locations (id, user_id, campaign_id, parent_id, name, location_type) values
  ('91200000-0000-4000-8000-000000000021', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', '91200000-0000-4000-8000-000000000020', 'The Well', 'room');

insert into public.npcs (id, user_id, campaign_id, name, location_id, portrait_url) values
  ('91200000-0000-4000-8000-000000000030', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Fondant', '91200000-0000-4000-8000-000000000021',
   'https://cdn.example.invalid/npc-portraits/91200000-0000-4000-8000-000000000001/fondant.webp');
update public.locations set npc_owner_id = '91200000-0000-4000-8000-000000000030'
 where id = '91200000-0000-4000-8000-000000000020';
insert into public.npc_embeddings (npc_id, embedding, embedding_model, source_hash)
values ('91200000-0000-4000-8000-000000000030', array_fill(0.01::real, array[1536])::extensions.vector,
        'text-embedding-3-small', 'fondant-hash');

insert into public.quests (id, user_id, campaign_id, title) values
  ('91200000-0000-4000-8000-000000000040', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'The Locked Workshop');
insert into public.quest_beats (id, quest_id, campaign_id, title) values
  ('91200000-0000-4000-8000-000000000041', '91200000-0000-4000-8000-000000000040', '91200000-0000-4000-8000-000000000010', 'A door that hums'),
  ('91200000-0000-4000-8000-000000000042', '91200000-0000-4000-8000-000000000040', '91200000-0000-4000-8000-000000000010', 'Inside');
insert into public.quest_beat_edges (id, quest_id, campaign_id, source_beat_id, target_beat_id) values
  ('91200000-0000-4000-8000-000000000043', '91200000-0000-4000-8000-000000000040', '91200000-0000-4000-8000-000000000010',
   '91200000-0000-4000-8000-000000000041', '91200000-0000-4000-8000-000000000042');
insert into public.quest_objectives (id, quest_id, description, status) values
  ('91200000-0000-4000-8000-000000000044', '91200000-0000-4000-8000-000000000040', 'Open the workshop', 'pending');
insert into public.quest_beat_attachments (beat_id, quest_id, campaign_id, attachment_type, ref_id) values
  ('91200000-0000-4000-8000-000000000041', '91200000-0000-4000-8000-000000000040', '91200000-0000-4000-8000-000000000010',
   'npc', '91200000-0000-4000-8000-000000000030');
update public.quests set entry_beat_id = '91200000-0000-4000-8000-000000000041'
 where id = '91200000-0000-4000-8000-000000000040';

insert into public.notes (id, user_id, campaign_id, title) values
  ('91200000-0000-4000-8000-000000000050', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Sugarwell at a glance');
insert into public.calendar_events (id, user_id, campaign_id, title, year, linked_note_id) values
  ('91200000-0000-4000-8000-000000000051', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'The Gathering', 1495, '91200000-0000-4000-8000-000000000050');
update public.notes set linked_calendar_event_id = '91200000-0000-4000-8000-000000000051'
 where id = '91200000-0000-4000-8000-000000000050';

insert into public.factions (id, user_id, campaign_id, name) values
  ('91200000-0000-4000-8000-000000000060', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'The Crew');
insert into public.faction_npcs (user_id, faction_id, npc_id) values
  ('91200000-0000-4000-8000-000000000001', '91200000-0000-4000-8000-000000000060', '91200000-0000-4000-8000-000000000030');
-- A world link (#1084): its generated end columns once made every copy fail (20261026232619).
insert into public.world_links (user_id, campaign_id, from_kind, from_faction_id, to_kind, to_location_id, type) values
  ('91200000-0000-4000-8000-000000000001', '91200000-0000-4000-8000-000000000010', 'faction',
   '91200000-0000-4000-8000-000000000060', 'location', '91200000-0000-4000-8000-000000000020', 'controls');

insert into public.soundboard_pages (id, user_id, campaign_id, name) values
  ('91200000-0000-4000-8000-000000000070', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Sugarwell');
insert into public.sounds (id, user_id, campaign_id, name, file_url) values
  ('91200000-0000-4000-8000-000000000071', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'The Crew Round', 'https://cdn.example.invalid/sound-files/demo/crew-round.mp3');
-- A generated track: the music generator names the file after the sound's own
-- row id, under the author's folder.
insert into public.sounds (id, user_id, campaign_id, name, file_url, storage_path) values
  ('91200000-0000-4000-8000-000000000073', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Floss''s Inn',
   'https://cdn.example.invalid/sounds/91200000-0000-4000-8000-000000000001/ai/91200000-0000-4000-8000-000000000073.mp3',
   '91200000-0000-4000-8000-000000000001/ai/91200000-0000-4000-8000-000000000073.mp3');
insert into public.soundboard_playlists (id, user_id, campaign_id, name, playlist_type) values
  ('91200000-0000-4000-8000-000000000072', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Understage', 'music');
insert into public.soundboard_playlist_tracks (playlist_id, sound_id) values
  ('91200000-0000-4000-8000-000000000072', '91200000-0000-4000-8000-000000000071');
-- The deck (#1136): a sound pad playing The Crew Round, and a playlist pad.
insert into public.soundboard_pads (id, user_id, campaign_id, page_id, lane, grid_row, playlist_id) values
  ('91200000-0000-4000-8000-000000000074', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', '91200000-0000-4000-8000-000000000070', 3, 0, null),
  ('91200000-0000-4000-8000-000000000075', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', '91200000-0000-4000-8000-000000000070', 0, 0,
   '91200000-0000-4000-8000-000000000072');
insert into public.soundboard_pad_takes (pad_id, sound_id) values
  ('91200000-0000-4000-8000-000000000074', '91200000-0000-4000-8000-000000000071');

insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('91200000-0000-4000-8000-000000000080', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Pregen Pip', '2014');

-- A spell learned through a class. character_spells.source_class_id is ON
-- DELETE SET NULL and the spell's triggers validate every update, so purging
-- the class before the spell fires them with no class to read.
insert into public.spells (id, user_id, campaign_id, name, level, classes) values
  ('91200000-0000-4000-8000-000000000081', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Sugar Ditty', 1, '{Bard}');
-- Its subclass is a definition of the template's own (campaign-scoped), which is
-- what lets the copy carry it: a class row is pinned (#943), and a pin to one of
-- the author's general definitions would name a row the loader cannot use.
-- The subclass grants a spell, so inserting the template's class row has the
-- server write a granted_by_subclass row. A copy that let that sync run again
-- collided with the template's own granted row on the way in.
insert into public.spells (id, user_id, campaign_id, name, level, classes) values
  ('91200000-0000-4000-8000-000000000084', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Candied Ward', 1, '{Bard}');
insert into public.custom_subclasses (id, user_id, campaign_id, class_name, subclass_name, granted_spells) values
  ('91200000-0000-4000-8000-000000000083', '91200000-0000-4000-8000-000000000001',
   '91200000-0000-4000-8000-000000000010', 'Bard', 'College of Sugar',
   '{"3": ["91200000-0000-4000-8000-000000000084"]}'::jsonb);
insert into public.character_classes (id, party_member_id, class_name, subclass_name, levels, is_primary,
                                      class_definition_id, class_definition_kind, subclass_definition_id) values
  ('91200000-0000-4000-8000-000000000082', '91200000-0000-4000-8000-000000000080', 'Bard', 'College of Sugar', 3, true,
   (select id from public.system_classes where ruleset = '2014' and class_name = 'Bard'), 'system',
   '91200000-0000-4000-8000-000000000083');
insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id) values
  ('91200000-0000-4000-8000-000000000080', '91200000-0000-4000-8000-000000000081', 'class',
   '91200000-0000-4000-8000-000000000082');

-- The template's Open Book (#1085): open, released, with two per-entry choices and one about a row the template
-- does not hold. The copy must carry the settings and the choices, never the release or the address.
update public.npcs set audience = 'party', audience_members = '{}'::uuid[], player_visible_fields = array['name']
 where id = '91200000-0000-4000-8000-000000000030';
insert into public.open_book_releases (id, campaign_id, created_by, number, snapshot) values
  ('91200000-0000-4000-8000-0000000000b1', '91200000-0000-4000-8000-000000000010',
   '91200000-0000-4000-8000-000000000001', 1, '{}'::jsonb);
insert into public.open_books (campaign_id, slug, title, leather, is_open, live_release_id) values
  ('91200000-0000-4000-8000-000000000010', 'sugarwell-demo-test', 'The Sugarwell Book', 'sea', true,
   '91200000-0000-4000-8000-0000000000b1');
insert into public.open_book_entries (campaign_id, entity_type, entity_id, included) values
  ('91200000-0000-4000-8000-000000000010', 'npc', '91200000-0000-4000-8000-000000000030', true),
  ('91200000-0000-4000-8000-000000000010', 'note', '91200000-0000-4000-8000-000000000050', false),
  ('91200000-0000-4000-8000-000000000010', 'npc', '91200000-0000-4000-8000-0000000000b9', false);

-- The template's session log (#1437 n4): one evening played, one played after being planned, and one still
-- only a plan. A plan is scheduling with real players, so it must not reach a newcomer's copy.
insert into public.campaign_sessions (id, campaign_id, user_id, title, played_on, scheduled_on, schedule_status) values
  ('91200000-0000-4000-8000-0000000000c1', '91200000-0000-4000-8000-000000000010',
   '91200000-0000-4000-8000-000000000001', 'Played evening', current_date - 7, null, null),
  ('91200000-0000-4000-8000-0000000000c2', '91200000-0000-4000-8000-000000000010',
   '91200000-0000-4000-8000-000000000001', 'Planned then played', current_date - 14, current_date - 14, 'confirmed'),
  ('91200000-0000-4000-8000-0000000000c3', '91200000-0000-4000-8000-000000000010',
   '91200000-0000-4000-8000-000000000001', 'Still a plan', null, current_date + 7, 'proposed');

update public.campaigns set current_location_id = '91200000-0000-4000-8000-000000000020', ai_level = 'everything', ai_level_reask = true
 where id = '91200000-0000-4000-8000-000000000010';

-- ── Publishing ──────────────────────────────────────────────────────────────

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.publish_demo_version('91200000-0000-4000-8000-000000000010') $$,
  'Not authorized',
  'a non-admin cannot publish the demo'
);

select is(
  (public.get_demo_status() ->> 'published')::boolean, false,
  'before publishing, the app is told there is no demo to offer'
);

set local request.jwt.claims to
  '{"sub":"91200000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"role":"admin"}}';

select lives_ok(
  $$ select public.publish_demo_version('91200000-0000-4000-8000-000000000010') $$,
  'the author publishes their campaign as the demo'
);

reset role;

select is(
  (select count(*)::int from public.campaigns where demo_source is null and name = 'Sugarwell'
     and user_id = '91200000-0000-4000-8000-000000000001'),
  1,
  'the publish dry run left no copy behind'
);

-- A client cannot flip the flag itself, admin or not.
set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';
insert into public.campaigns (id, user_id, name, demo_template, demo_version, demo_source, demo_offered, game_system)
values ('91200000-0000-4000-8000-0000000000e1', '91200000-0000-4000-8000-000000000002', 'Hijack', true, 'x', 'x', true, 'dnd5e-2014');
reset role;

select is(
  (select row(demo_template, demo_version, demo_source, demo_offered)::text from public.campaigns
    where id = '91200000-0000-4000-8000-0000000000e1'),
  row(false, null::text, null::text, false)::text,
  'a client insert cannot mark a campaign as the template, as offered, or as a demo copy'
);
delete from public.campaigns where id = '91200000-0000-4000-8000-0000000000e1';

-- ── Published is not yet offered (20260925054923) ───────────────────────────
--
-- A fresh template is a work in progress: the author can load it, nobody else
-- is told it exists.

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  public.get_demo_status() - 'demo_campaign_id' - 'loaded_version',
  '{"published": false, "version": null, "offered": false, "template_name": null}'::jsonb,
  'a published but unoffered demo is invisible to a newcomer, name and version included'
);

select throws_ok(
  $$ select public.load_demo_campaign() $$,
  'No demo campaign has been published',
  'and a newcomer cannot load it, with the same answer as when there is none'
);

select throws_ok(
  $$ select public.set_demo_offered(true) $$,
  'Not authorized',
  'a non-admin cannot offer it'
);

set local request.jwt.claims to
  '{"sub":"91200000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"role":"admin"}}';

select is(
  public.get_demo_status() ->> 'template_name',
  'Sugarwell',
  'the admin sees which campaign is the demo'
);

select is(
  (public.get_demo_status() ->> 'published')::boolean and not (public.get_demo_status() ->> 'offered')::boolean,
  true,
  'and sees it as loadable while it is not yet offered'
);

select lives_ok($$ select public.set_demo_offered(true) $$, 'the admin offers it to new users');

set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (public.get_demo_status() ->> 'published')::boolean and (public.get_demo_status() ->> 'template_name') is null,
  true,
  'once offered the newcomer sees it, still without the template''s name'
);

reset role;

-- ── Loading, as a Free newcomer ─────────────────────────────────────────────

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select lives_ok($$ select public.load_demo_campaign() $$, 'a Free newcomer loads the demo');

select is(
  (select count(*)::int from public.world_links l join public.campaigns c on c.id = l.campaign_id
    where c.user_id = '91200000-0000-4000-8000-000000000002' and l.type = 'controls'
      and l.from_faction_id <> '91200000-0000-4000-8000-000000000060'),
  1,
  'the demo''s world links come along, pointing at the copies'
);

select is(
  (select count(*)::int from public.campaigns where user_id = '91200000-0000-4000-8000-000000000002' and demo_source is not null),
  1,
  'the newcomer owns exactly one demo campaign, visible through their own RLS'
);

select is(
  public.get_demo_status() ->> 'loaded_version',
  public.get_demo_status() ->> 'version',
  'the status reports the copy as current'
);

-- The Open Book comes along closed (20261023230211).
select is(
  (select row(b.title, b.leather, b.is_open, b.live_release_id, b.indexable, b.slug like 'demo-%')::text
     from public.open_books b join public.campaigns c on c.id = b.campaign_id
    where c.user_id = '91200000-0000-4000-8000-000000000002' and c.demo_source is not null),
  row('The Sugarwell Book', 'sea', false, null::uuid, false, true)::text,
  'the demo copy carries the book''s settings, closed, unreleased and unindexed under an address of its own'
);

select is(
  (select count(*)::int from public.open_book_releases r join public.campaigns c on c.id = r.campaign_id
    where c.user_id = '91200000-0000-4000-8000-000000000002'),
  0,
  'and none of the author''s releases'
);

select set_eq(
  $$ select e.entity_type, e.included, coalesce(n.name, t.title)
       from public.open_book_entries e
       join public.campaigns c on c.id = e.campaign_id
       left join public.npcs n on n.id = e.entity_id
       left join public.notes t on t.id = e.entity_id
      where c.user_id = '91200000-0000-4000-8000-000000000002' $$,
  $$ values ('npc', true, 'Fondant'), ('note', false, 'Sugarwell at a glance') $$,
  'the author''s entry choices point at the copy''s own rows, and a choice about a row it lacks is dropped'
);

select is(
  (select jsonb_array_length(public.preview_open_book(c.id) -> 'folk')
     from public.campaigns c
    where c.user_id = '91200000-0000-4000-8000-000000000002' and c.demo_source is not null),
  1,
  'a Free newcomer can preview the demo''s book, with the pre-made party''s view carried over'
);

reset role;

create temp table demo_ids as
select
  (select id from public.campaigns where user_id = '91200000-0000-4000-8000-000000000002' and demo_source is not null) as campaign,
  (select id from public.locations l where l.user_id = '91200000-0000-4000-8000-000000000002' and l.location_type = 'dungeon') as site,
  (select id from public.locations l where l.user_id = '91200000-0000-4000-8000-000000000002' and l.location_type = 'room') as room,
  (select id from public.npcs n where n.user_id = '91200000-0000-4000-8000-000000000002') as npc,
  (select id from public.quests q where q.user_id = '91200000-0000-4000-8000-000000000002') as quest,
  (select id from public.notes n where n.user_id = '91200000-0000-4000-8000-000000000002') as note;
grant select on demo_ids to authenticated;

select isnt((select campaign from demo_ids), '91200000-0000-4000-8000-000000000010'::uuid, 'the copy is a new campaign');

select is(
  (select array_agg(title order by title) from public.campaign_sessions where campaign_id = (select campaign from demo_ids)),
  array['Planned then played', 'Played evening'],
  'the copy keeps the evenings that were played and leaves the one that is only a plan'
);

select is(
  (select ical_token from public.campaigns where id = (select campaign from demo_ids))
    = (select ical_token from public.campaigns where id = '91200000-0000-4000-8000-000000000010'),
  false,
  'the copy has its own iCal token, not the author''s feed'
);

select is(
  (select ai_level from public.campaigns where id = (select campaign from demo_ids)),
  null,
  'the author turned AI on, but the copy asks its new owner: AI Act consent is not inherited'
);

select is(
  (select ai_level_reask from public.campaigns where id = (select campaign from demo_ids)),
  false,
  'and nor is a second ask the author still owes'
);

select is(
  (select current_location_id from public.campaigns where id = (select campaign from demo_ids)),
  (select site from demo_ids),
  'the party position points at the copied site'
);

select is(
  (select count(*)::int from public.campaign_members
    where campaign_id = (select campaign from demo_ids) and user_id = '91200000-0000-4000-8000-000000000002' and role = 'dm'),
  1,
  'the newcomer is the DM of the copy'
);

select is(
  (select count(*)::int from public.campaign_enabled_sources where campaign_id = (select campaign from demo_ids)),
  (select count(*)::int from public.campaign_enabled_sources where campaign_id = '91200000-0000-4000-8000-000000000010'),
  'the content sources match the template''s, without duplicates from the insert trigger'
);

select is(
  (select parent_id from public.locations where id = (select room from demo_ids)),
  (select site from demo_ids),
  'the room sits inside the copied site'
);

select is(
  (select npc_owner_id from public.locations where id = (select site from demo_ids)),
  (select npc from demo_ids),
  'the deferred site owner was restored to the copied NPC'
);

select is(
  (select location_id from public.npcs where id = (select npc from demo_ids)),
  (select room from demo_ids),
  'the NPC stands in the copied room'
);

-- The author's id is rewritten where it is an owner, and left alone where it is
-- the folder a file lives in -- otherwise every copied portrait would 404.
select is(
  (select row(user_id, portrait_url)::text from public.npcs where id = (select npc from demo_ids)),
  row('91200000-0000-4000-8000-000000000002'::uuid,
      'https://cdn.example.invalid/npc-portraits/91200000-0000-4000-8000-000000000001/fondant.webp')::text,
  'the copy belongs to the newcomer but still shows the author''s uploaded portrait'
);

select is(
  (select b.title from public.quests q join public.quest_beats b on b.id = q.entry_beat_id where q.id = (select quest from demo_ids)),
  'A door that hums',
  'the quest''s entry beat is the copied first beat'
);

select is(
  (select count(*)::int from public.quest_beats where quest_id = (select quest from demo_ids)),
  2,
  'both beats were copied'
);

select is(
  (select count(*)::int from public.quest_beat_edges e
     join public.quest_beats s on s.id = e.source_beat_id
     join public.quest_beats t on t.id = e.target_beat_id
    where e.quest_id = (select quest from demo_ids) and s.quest_id = e.quest_id and t.quest_id = e.quest_id),
  1,
  'the route between them joins the copied beats'
);

select is(
  (select count(*)::int from public.quest_threads where quest_id = (select quest from demo_ids)),
  1,
  'the quest has one Main thread -- the template''s, not a second from the insert trigger'
);

select is(
  (select count(*)::int from public.quest_objectives where quest_id = (select quest from demo_ids)),
  1,
  'the objective came along through its quest'
);

select is(
  (select ref_id from public.quest_beat_attachments where quest_id = (select quest from demo_ids)),
  (select npc from demo_ids)::text,
  'an attachment''s text reference, which no foreign key describes, points at the copied NPC'
);

select is(
  (select count(*)::int from public.quest_refs where quest_id = (select quest from demo_ids)),
  (select count(*)::int from public.quest_refs where quest_id = '91200000-0000-4000-8000-000000000040'),
  'quest refs match the template''s, without duplicates from the attachment trigger'
);

select is(
  (select c.linked_note_id from public.notes n join public.calendar_events c on c.id = n.linked_calendar_event_id
    where n.id = (select note from demo_ids)),
  (select note from demo_ids),
  'the note <-> calendar event cycle is rebuilt between the copies'
);

select is(
  (select fn.npc_id from public.faction_npcs fn join public.factions f on f.id = fn.faction_id
    where f.campaign_id = (select campaign from demo_ids)),
  (select npc from demo_ids),
  'the faction membership links the copied faction to the copied NPC'
);

select is(
  (select s.file_url from public.soundboard_playlist_tracks t
     join public.soundboard_playlists p on p.id = t.playlist_id
     join public.sounds s on s.id = t.sound_id
    where p.campaign_id = (select campaign from demo_ids) and s.campaign_id = p.campaign_id),
  'https://cdn.example.invalid/sound-files/demo/crew-round.mp3',
  'the playlist track joins the copied playlist to the copied sound, which still plays the shared file'
);

-- Fails if the deck's pads were left out of the copy, or kept pointing at the
-- template's page, playlist or sounds: the copy's deck must be its own.
select is(
  (select string_agg(p.lane || ':' || coalesce(s.name, pl.name), ',' order by p.lane)
     from public.soundboard_pads p
     join public.soundboard_pages pg on pg.id = p.page_id and pg.campaign_id = p.campaign_id
     left join public.soundboard_pad_takes t on t.pad_id = p.id
     left join public.sounds s on s.id = t.sound_id and s.campaign_id = p.campaign_id
     left join public.soundboard_playlists pl on pl.id = p.playlist_id and pl.campaign_id = p.campaign_id
    where p.campaign_id = (select campaign from demo_ids)),
  '0:Understage,3:The Crew Round',
  'the copy''s deck has its own pads, on its own page, playing its own sounds and playlist'
);

-- A file named after its own row is still the author's file. The copy's sound
-- has a new id, and rewriting that id inside the path sent every generated
-- track in every copy to a file that does not exist (20261002112422).
select is(
  (select row(s.id <> '91200000-0000-4000-8000-000000000073', s.file_url, s.storage_path)::text
     from public.sounds s
    where s.campaign_id = (select campaign from demo_ids) and s.name = 'Floss''s Inn'),
  row(true,
      'https://cdn.example.invalid/sounds/91200000-0000-4000-8000-000000000001/ai/91200000-0000-4000-8000-000000000073.mp3',
      '91200000-0000-4000-8000-000000000001/ai/91200000-0000-4000-8000-000000000073.mp3')::text,
  'a generated track keeps its file path, although the file is named after the row the copy renumbered'
);

select is(
  (select source_hash from public.npc_embeddings where npc_id = (select npc from demo_ids)),
  'fondant-hash',
  'the NPC''s embedding came with it, so the demo is searchable by the AI tools from the start'
);

select is(
  (select count(*)::int from public.party_members where campaign_id = (select campaign from demo_ids)),
  1,
  'the pre-made party came along'
);

select is(
  (select count(*)::int from public.npcs where campaign_id = '91200000-0000-4000-8000-000000000010'),
  1,
  'the template itself is untouched'
);

-- ── Quotas ──────────────────────────────────────────────────────────────────

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select is((public.check_quota('campaigns') ->> 'current')::int, 0, 'the demo does not occupy the Free campaign slot');
select is((public.check_quota('npcs') ->> 'current')::int, 0, 'demo NPCs do not count');
select is(((public.check_all_quotas() -> 'locations') ->> 'current')::int, 0, 'check_all_quotas agrees for locations');

select lives_ok(
  $$ insert into public.campaigns (id, user_id, name, game_system)
     values ('91200000-0000-4000-8000-0000000000c2', '91200000-0000-4000-8000-000000000002', 'My own table', 'dnd5e-2014') $$,
  'with the demo loaded, a Free user can still create their own first campaign'
);

insert into public.npcs (id, user_id, campaign_id, name, demo_source) values
  ('91200000-0000-4000-8000-0000000000a1', '91200000-0000-4000-8000-000000000002',
   (select campaign from demo_ids), 'My own addition', 'forged');
select is((public.check_quota('npcs') ->> 'current')::int, 1, 'an NPC the user adds inside the demo counts, forged marker or not');

update public.npcs set demo_source = null where id = (select npc from demo_ids);
select isnt(
  (select demo_source from public.npcs where id = (select npc from demo_ids)), null,
  'a client cannot clear the marker to launder a row'
);

update public.campaigns set demo_template = true where id = (select campaign from demo_ids);
select is(
  (select demo_template from public.campaigns where id = (select campaign from demo_ids)), false,
  'a client cannot promote its copy to the template'
);

select throws_ok(
  $$ select public.load_demo_campaign() $$,
  '23505', null,
  'a second load without reset is refused'
);

-- ── Reset and removal ───────────────────────────────────────────────────────

reset role;

select is(
  (select count(*)::int
     from public.character_spells cs
     join public.party_members pm on pm.id = cs.party_member_id
     join public.character_classes cc on cc.id = cs.source_class_id and cc.party_member_id = pm.id
    where pm.user_id = '91200000-0000-4000-8000-000000000002'
      and not cs.granted_by_subclass),
  1,
  'the copy''s pre-made caster kept a class spell, tied to the copy''s own class: the shape a purge must survive'
);

select is(
  (select array_agg(s.name)
     from public.character_spells cs
     join public.party_members pm on pm.id = cs.party_member_id
     join public.character_classes cc on cc.id = cs.source_class_id and cc.party_member_id = pm.id
     join public.spells s on s.id::text = cs.spell_id and s.campaign_id = pm.campaign_id
    where pm.user_id = '91200000-0000-4000-8000-000000000002'
      and cs.granted_by_subclass and cs.always_prepared),
  array['Candied Ward']::text[],
  'the copy''s subclass grant arrives once, the template''s own row on the copy''s class and spell'
);

select is(
  (select jsonb_build_object(
            'class', cc.class_name, 'subclass', cc.subclass_name,
            'pinned_to_the_official_class', cc.class_definition_id = (select id from public.system_classes where ruleset = '2014' and class_name = 'Bard'),
            'subclass_is_the_copys_own', d.campaign_id = pm.campaign_id and d.user_id = pm.user_id,
            'not_the_templates', d.id <> '91200000-0000-4000-8000-000000000083')
     from public.party_members pm
     join public.character_classes cc on cc.party_member_id = pm.id
     join public.custom_subclasses d on d.id = cc.subclass_definition_id
    where pm.user_id = '91200000-0000-4000-8000-000000000002'),
  '{"class": "Bard", "subclass": "College of Sugar", "pinned_to_the_official_class": true, "subclass_is_the_copys_own": true, "not_the_templates": true}'::jsonb,
  'the copy''s character keeps its class and subclass, pinned to the official class and to the copy''s own subclass'
);

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select lives_ok($$ select public.load_demo_campaign(true) $$, 'reset replaces the demo');

reset role;

select isnt(
  (select id from public.campaigns where user_id = '91200000-0000-4000-8000-000000000002' and demo_source is not null),
  (select campaign from demo_ids),
  'the reset demo is a fresh campaign'
);

select is(
  (select count(*)::int from public.npcs where user_id = '91200000-0000-4000-8000-000000000002'),
  1,
  'reset left no orphans: only the fresh copy''s NPC remains, and the user''s addition went with the old demo'
);

select is(
  (select count(*)::int from public.notes where user_id = '91200000-0000-4000-8000-000000000002' and campaign_id is null),
  0,
  'no demo note fell back into general scope'
);

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ select public.delete_campaign_with_homebrew(
       (select id from public.campaigns where user_id = '91200000-0000-4000-8000-000000000002' and demo_source is not null),
       'promote') $$,
  'Danger Zone deletes the demo'
);

reset role;

select is(
  (select count(*)::int from public.npcs where user_id = '91200000-0000-4000-8000-000000000002')
  + (select count(*)::int from public.locations where user_id = '91200000-0000-4000-8000-000000000002')
  + (select count(*)::int from public.notes where user_id = '91200000-0000-4000-8000-000000000002')
  + (select count(*)::int from public.sounds where user_id = '91200000-0000-4000-8000-000000000002'),
  0,
  'deleting the demo removes its content instead of promoting it into the account'
);

select is(
  (select count(*)::int from public.campaigns where user_id = '91200000-0000-4000-8000-000000000002'),
  1,
  'the user''s own campaign survives'
);

-- ── A template that would leak is refused ───────────────────────────────────

update public.party_members set owner_user_id = '91200000-0000-4000-8000-000000000003'
 where id = '91200000-0000-4000-8000-000000000080';

set local role authenticated;
set local request.jwt.claims to '{"sub":"91200000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.load_demo_campaign() $$,
  'The demo template references another account; remove its players and invites first',
  'a template carrying a player''s account is never copied'
);

set local request.jwt.claims to
  '{"sub":"91200000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"role":"admin"}}';

select throws_ok(
  $$ select public.publish_demo_version('91200000-0000-4000-8000-000000000010') $$,
  'The demo template references another account; remove its players and invites first',
  'and publishing it is refused, with the reason'
);

reset role;

select * from finish();
rollback;
