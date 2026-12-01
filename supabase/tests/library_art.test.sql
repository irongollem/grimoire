-- Library pictures (#1292): the library's own is on the row (admin only to write, as every library row), and a person's own picture
-- over it is theirs alone (library_art_overrides). item-images/srd/ stays the admin's to write.
--
--   1 Ada (app admin)   2 Ben   3 Cas (a member of Ben's campaign)

begin;

create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('12920000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'library-art-' || n || '@example.invalid', '',
       case when n = 1 then '{"role":"admin"}'::jsonb else '{}'::jsonb end, '{}'::jsonb
from generate_series(1, 3) as n;
insert into public.campaigns (id, user_id, name, game_system) values ('12920000-0000-4000-8000-0000000000c1', '12920000-0000-4000-8000-000000000002', 'Ben''s table', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('12920000-0000-4000-8000-0000000000c1', '12920000-0000-4000-8000-000000000002', 'dm', 'Ben'),
  ('12920000-0000-4000-8000-0000000000c1', '12920000-0000-4000-8000-000000000003', 'player', 'Cas')
on conflict do nothing;

insert into public.library_monsters (id, name, monster_type, conceptual_key, source, source_document_key, source_record_key, ruleset, image_url, portrait_focal_point, stat_block) values
  ('zzgrim_wisp', 'Zzgrim Wisp', 'undead', 'zzgrim-wisp', 'zzgrim', 'zzgrim', 'wisp', '2014', 'https://example.invalid/wisp.webp', '{"x":10,"y":20}', '{}');
insert into public.library_spells (id, name, level, school, casting_time, range, duration, conceptual_key, ruleset, source, source_document_key, source_record_key, image_url) values
  ('zzgrim_wisp', 'Zzgrim Wisp', 1, 'evocation', '1 action', '60 feet', 'Instant', 'zzgrim-wisp', '2014', 'zzgrim', 'zzgrim', 'wisp', 'https://example.invalid/spell.webp');

create or replace function pg_temp.as_user(p_n integer, p_admin boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_admin
      then format('{"sub":"12920000-0000-4000-8000-00000000000%s","role":"authenticated","app_metadata":{"role":"admin"}}', p_n)
      else format('{"sub":"12920000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n) end, true);
end;
$$;
insert into storage.buckets (id, name, public) values ('item-images', 'item-images', true) on conflict (id) do nothing;

set local role authenticated;

-- ── A person's own picture ───────────────────────────────────────────────────
select pg_temp.as_user(2);
select lives_ok($$ insert into public.library_art_overrides (user_id, kind, entry_id, image_url)
  values ('12920000-0000-4000-8000-000000000002', 'monster', 'zzgrim_wisp', 'https://example.invalid/mine.webp') $$, 'Ben puts his own picture over a library monster');
select throws_ok($$ insert into public.library_art_overrides (user_id, kind, entry_id, image_url)
  values ('12920000-0000-4000-8000-000000000003', 'monster', 'zzgrim_wisp', 'https://example.invalid/x.webp') $$, '42501', null, 'and nobody else''s');
select is((select r ->> 'image_url' from jsonb_array_elements(public.browse_monsters(array['zzgrim'], '2014') -> 'rows') r), 'https://example.invalid/mine.webp', 'his list shows it');
select is((select r ->> 'portrait_focal_point' from jsonb_array_elements(public.browse_monsters(array['zzgrim'], '2014') -> 'rows') r), '{"x": 10, "y": 20}', 'and the library''s focal point, which he did not change');
select is((select r ->> 'image_url' from jsonb_array_elements(public.browse_spells(array['zzgrim'], '2014') -> 'rows') r), 'https://example.invalid/spell.webp', 'a spell of the same id keeps its own');
select lives_ok($$ insert into public.library_art_overrides (user_id, kind, entry_id, image_url)
  values ('12920000-0000-4000-8000-000000000002', 'spell', 'zzgrim_wisp', 'https://example.invalid/myspell.webp') $$, 'and may have one too');
select is((select r ->> 'image_url' from jsonb_array_elements(public.browse_spells(array['zzgrim'], '2014') -> 'rows') r), 'https://example.invalid/myspell.webp', 'which the spell list shows');

select pg_temp.as_user(3);
select is_empty($$ select 1 from public.library_art_overrides $$, 'a member of his campaign reads none of it');
select is((select r ->> 'image_url' from jsonb_array_elements(public.browse_monsters(array['zzgrim'], '2014') -> 'rows') r), 'https://example.invalid/wisp.webp', 'and sees the library''s picture');

-- ── The library's own files ──────────────────────────────────────────────────
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('item-images', 'srd/zzgrim.webp') $$, '42501', null, 'a non-admin cannot write under item-images/srd/');
select pg_temp.as_user(1, true);
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('item-images', 'srd/zzgrim.webp') $$, 'the admin can');

select * from finish();
rollback;
