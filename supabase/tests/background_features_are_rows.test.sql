-- #911 wave 3b: a background's feature is a feature row, and its origin feat is found by id; `feature_name`,
-- `feature_description`, `feat_grant_name` and `feat_grant_description` are gone (migration 20261130162336).
--
-- The migration's data step (a row per feature, the origin feat's name resolved to a feat row's id once, an unresolvable
-- one cleared and recorded) ran once against whatever the database held. It was exercised on homebrew fixtures in a
-- rolled-back transaction (an official and a homebrew feat resolved, a free-text "Name (Variant)" split, an unknown feat
-- cleared and recorded, the migration never raising) and cannot be re-run after the columns it read are dropped. What
-- can be held to account for good is what it leaves behind (the library's rows, the shape the table now enforces) and
-- every function that adopts, lists or deletes a background: each must carry the rows its `features` map and its
-- `origin_feat` point at. A background belongs to its owner, not to a campaign, so the demo copy and a campaign move
-- never carry one: there is no id of a background's to remap there.

begin;

create extension if not exists pgtap with schema extensions;
select plan(33);

-- ── The shape ───────────────────────────────────────────────────────────────

select hasnt_column('public', 'library_backgrounds', 'feature_name', 'library_backgrounds no longer holds the feature as prose');
select hasnt_column('public', 'library_backgrounds', 'feature_description', 'library_backgrounds no longer holds the feature text');
select hasnt_column('public', 'library_backgrounds', 'feat_grant_name', 'library_backgrounds no longer holds the feat as a name');
select hasnt_column('public', 'library_backgrounds', 'feat_grant_description', 'library_backgrounds no longer holds the feat text');
select hasnt_column('public', 'backgrounds', 'feature_name', 'backgrounds no longer holds the feature as prose');
select hasnt_column('public', 'backgrounds', 'feature_description', 'backgrounds no longer holds the feature text');
select hasnt_column('public', 'backgrounds', 'feat_grant_name', 'backgrounds no longer holds the feat as a name');
select hasnt_column('public', 'backgrounds', 'feat_grant_description', 'backgrounds no longer holds the feat text');
select has_column('public', 'library_backgrounds', 'features', 'library_backgrounds lists its feature row in a features map');
select has_column('public', 'backgrounds', 'features', 'backgrounds lists its feature row in a features map');
select has_column('public', 'backgrounds', 'origin_feat_unresolved', 'a background can record the origin feat it lost');

-- ── What the migration left in the library ──────────────────────────────────

select is(
  (select count(*)::int from public.library_backgrounds lb
    where lb.features <> '{}'::jsonb
      and not exists (
        select 1 from jsonb_array_elements_text(lb.features -> '1') as m(feature_id)
          join public.class_features cf on cf.id::text = m.feature_id
         where cf.kind = 'background_feature' and cf.user_id is null
           and cf.source_document_key = lb.source_document_key
           and cf.source_record_key = lb.source_record_key || '_feature' and cf.ruleset = lb.ruleset)),
  0, 'every library background''s feature is an official row of kind background_feature, identified by its record key and _feature'
);
select is(
  (select count(*)::int from public.class_features cf
    where cf.kind = 'background_feature' and cf.user_id is null
      and not exists (
        select 1 from public.library_backgrounds lb
          cross join lateral jsonb_array_elements_text(lb.features -> '1') as m(feature_id)
         where m.feature_id = cf.id::text)),
  0, 'every official background feature row is listed by a library background (nothing orphaned)'
);
select is(
  (select count(*)::int from public.library_backgrounds lb
    where lb.origin_feat is not null
      and not exists (select 1 from public.class_features f where f.id::text = lb.origin_feat ->> 'feature_id' and f.kind = 'feat')),
  0, 'a library background''s origin feat is the id of a feat row, never a name no row answers to'
);
select is(
  (select count(*)::int from public.library_backgrounds where origin_feat is not null and origin_feat_unresolved is not null),
  0, 'a grant that was resolved carries no notice that it was lost'
);

-- ── The table holds the reference to an id, and the notice apart from a pick ─

select set_config('grimoire.bypass_quota', 'on', true);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('98000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bg-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bg-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bg-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('98000000-0000-4000-8000-000000000010', '98000000-0000-4000-8000-000000000001', 'Hermitage', 'dnd5e-2024');

select throws_ok(
  $$ insert into public.backgrounds (user_id, name, origin_feat) values ('98000000-0000-4000-8000-000000000003', 'Spelled', '{"name":"Alert","variant":null}') $$,
  '23514', null, 'an origin feat held as a name is refused: it must be the id of a feat row'
);
select throws_ok(
  $$ insert into public.backgrounds (user_id, name, origin_feat, origin_feat_unresolved)
     values ('98000000-0000-4000-8000-000000000003', 'Both', '{"feature_id":"98000000-0000-4000-8000-0000000000f1","variant":null}', 'Alert') $$,
  '23514', null, 'a background cannot hold a feat and the notice that its feat was lost: a pick clears it'
);
select lives_ok(
  $$ insert into public.backgrounds (user_id, name, origin_feat_unresolved) values ('98000000-0000-4000-8000-000000000003', 'Lost', 'Magic Initiate (Cleric)') $$,
  'a cleared grant keeps the old wording in the notice'
);

-- ── Fixtures: the player's background, its feature row and its origin feat ──

insert into public.class_features (id, user_id, name, kind, feat_category, ruleset, mechanics) values
  ('98000000-0000-4000-8000-000000000031', '98000000-0000-4000-8000-000000000003', 'Hedge-Witch''s Primer', 'feat', 'origin', '2024', '{}'),
  ('98000000-0000-4000-8000-000000000036', '98000000-0000-4000-8000-000000000004', 'Someone Else''s Boon', 'feat', 'origin', '2024', '{}'),
  ('98000000-0000-4000-8000-000000000037', null, 'Official Alert', 'feat', 'origin', '2024', '{}');
insert into public.class_features (id, user_id, name, kind, ruleset, mechanics) values
  ('98000000-0000-4000-8000-000000000032', '98000000-0000-4000-8000-000000000003', 'Lamplit Eyes', 'background_feature', '2024',
   '{"passive":[{"kind":"sense","sense":"darkvision","feet":30}]}');
insert into public.backgrounds (id, user_id, name, ruleset, features, origin_feat) values
  ('98000000-0000-4000-8000-000000000030', '98000000-0000-4000-8000-000000000003', 'Hermit of the Lamp', '2024',
   '{"1":["98000000-0000-4000-8000-000000000032"]}',
   '{"feature_id":"98000000-0000-4000-8000-000000000031","variant":"Cleric"}'),
  ('98000000-0000-4000-8000-000000000033', '98000000-0000-4000-8000-000000000003', 'Official Grant', '2024', '{}',
   '{"feature_id":"98000000-0000-4000-8000-000000000037","variant":null}'),
  ('98000000-0000-4000-8000-000000000034', '98000000-0000-4000-8000-000000000003', 'Foreign Grant', '2024', '{}',
   '{"feature_id":"98000000-0000-4000-8000-000000000036","variant":null}');

-- ── What a background's review lists, and locks, is its feature row and the feat it grants ──

select is(
  (select count(*)::int from private.content_nested_refs('background', '98000000-0000-4000-8000-000000000030') where kind = 'feat' and lvl = '1'),
  2, 'a background''s feature row and its origin feat are what its review lists as nested features'
);
select is(
  (select count(*)::int from private.content_nested_refs('background', '98000000-0000-4000-8000-000000000030')
    where id in ('98000000-0000-4000-8000-000000000032', '98000000-0000-4000-8000-000000000031')),
  2, 'and they are the rows the background''s map and its reference name'
);
select lives_ok(
  $$ select private.lock_content('background', '98000000-0000-4000-8000-000000000030', '98000000-0000-4000-8000-000000000003') $$,
  'locking a background reads its nested rows'
);

-- ── Adopting a player's background brings its feature and its feat on the table's terms ──

create temp table adopted as
  select private.adopt_content('background', '98000000-0000-4000-8000-000000000030', '98000000-0000-4000-8000-000000000010', '98000000-0000-4000-8000-000000000003') as background_id;

select is(
  (select count(*)::int
     from public.backgrounds b join adopted a on a.background_id = b.id
     cross join lateral jsonb_array_elements_text(b.features -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where cf.user_id = '98000000-0000-4000-8000-000000000001' and cf.campaign_id = '98000000-0000-4000-8000-000000000010'
      and cf.kind = 'background_feature' and cf.name = 'Lamplit Eyes' and cf.mechanics -> 'passive' @> '[{"kind":"sense"}]'
      and cf.provenance ->> 'adopted_from' = '98000000-0000-4000-8000-000000000032'),
  1, 'the adopted background lists the table''s own copy of its feature, with its effect (bug: the copy listing the player''s row)'
);
select is(
  (select cf.name
     from public.backgrounds b join adopted a on a.background_id = b.id
     join public.class_features cf on cf.id::text = b.origin_feat ->> 'feature_id'
    where cf.user_id = '98000000-0000-4000-8000-000000000001' and cf.provenance ->> 'adopted_from' = '98000000-0000-4000-8000-000000000031'),
  'Hedge-Witch''s Primer', 'its origin feat is the table''s own copy of the player''s feat, found by id whatever it is called'
);
select is(
  (select b.origin_feat ->> 'variant' from public.backgrounds b join adopted a on a.background_id = b.id),
  'Cleric', 'the variant baked into the grant travels with it'
);
select is(
  (select b.origin_feat_unresolved from public.backgrounds b join adopted a on a.background_id = b.id),
  null, 'a grant that came across carries no notice'
);

create temp table adopted_official as
  select private.adopt_content('background', '98000000-0000-4000-8000-000000000033', '98000000-0000-4000-8000-000000000010', '98000000-0000-4000-8000-000000000003') as background_id;
select is(
  (select b.origin_feat ->> 'feature_id' from public.backgrounds b join adopted_official a on a.background_id = b.id),
  '98000000-0000-4000-8000-000000000037', 'an official feat is nobody''s to copy: the adopted background points at the same row'
);

-- A feat the player cannot hand over is not carried; the grant is cleared and its name kept for the DM, and nothing raises.
create temp table adopted_foreign as
  select private.adopt_content('background', '98000000-0000-4000-8000-000000000034', '98000000-0000-4000-8000-000000000010', '98000000-0000-4000-8000-000000000003') as background_id;
select is(
  (select b.origin_feat is null and b.origin_feat_unresolved = 'Someone Else''s Boon'
     from public.backgrounds b join adopted_foreign a on a.background_id = b.id),
  true, 'a feat that is another account''s is cleared and recorded by name, never carried over (bug: a reference to a row the table cannot read)'
);
select is(
  (select count(*)::int from public.class_features where id = '98000000-0000-4000-8000-000000000036' and user_id = '98000000-0000-4000-8000-000000000004'),
  1, 'and the other account''s feat is untouched'
);

-- ── Deleting a background deletes its own feature row, and only that ────────

delete from public.backgrounds where id = (select background_id from adopted);

select is(
  (select count(*)::int from public.class_features
    where user_id = '98000000-0000-4000-8000-000000000001' and kind = 'background_feature'),
  0, 'a deleted background takes its own feature row with it'
);
select is(
  (select count(*)::int from public.class_features where id in ('98000000-0000-4000-8000-000000000032', '98000000-0000-4000-8000-000000000031')),
  2, 'the player''s own rows, which the adopted copy only copied, stay'
);
select is(
  (select count(*)::int from public.class_features
    where user_id = '98000000-0000-4000-8000-000000000001' and kind = 'feat'),
  1, 'the feat the deleted background granted is a feat of the table, not the background''s: it stays'
);

-- A feature row two backgrounds list (adopt_content can share one) outlives the first to be deleted.
insert into public.class_features (id, user_id, name, kind, ruleset, mechanics) values
  ('98000000-0000-4000-8000-00000000003a', '98000000-0000-4000-8000-000000000003', 'Shared Lamp', 'background_feature', '2024', '{}');
insert into public.backgrounds (id, user_id, name, ruleset, features) values
  ('98000000-0000-4000-8000-00000000003b', '98000000-0000-4000-8000-000000000003', 'Sharer One', '2024', '{"1":["98000000-0000-4000-8000-00000000003a"]}'),
  ('98000000-0000-4000-8000-00000000003c', '98000000-0000-4000-8000-000000000003', 'Sharer Two', '2024', '{"1":["98000000-0000-4000-8000-00000000003a"]}');
delete from public.backgrounds where id = '98000000-0000-4000-8000-00000000003b';
select is(
  (select count(*)::int from public.class_features where id = '98000000-0000-4000-8000-00000000003a'),
  1, 'a feature row another background still lists stays (bug: the first delete removed it from under the second)'
);
delete from public.backgrounds where id = '98000000-0000-4000-8000-00000000003c';
select is(
  (select count(*)::int from public.class_features where id = '98000000-0000-4000-8000-00000000003a'),
  0, 'and goes with the last background that listed it'
);

select * from finish();
rollback;
