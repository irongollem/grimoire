begin;

create extension if not exists pgtap with schema extensions;
select plan(6);

-- #911 (20261130200537): a member's row answers with what its species, subrace and background grant. The client reads only this, so a
-- wrong route is a character without its traits, and a right one for a stranger would hand over homebrew.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('91106c00-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'origin-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 2) as n;
insert into public.species (id, user_id, name, features, speed, subraces) values
  ('91106c00-0000-4000-8000-0000000000a1', '91106c00-0000-4000-8000-000000000001', 'Mossfolk', '{"1":["t1"]}', '{"walk":30,"swim":20}',
   '[{"name":"Deep","features":{"1":["t2"]},"speed":{"burrow":10}},{"name":"Hill","features":{}}]');
insert into public.backgrounds (id, user_id, name, features) values
  ('91106c00-0000-4000-8000-0000000000b1', '91106c00-0000-4000-8000-000000000001', 'Lamplighter', '{"1":["b1"]}');
insert into public.party_members (id, user_id, name, ruleset, max_hp, current_hp, species_id, subrace, background_id) values
  ('91106c00-0000-4000-8000-0000000000e1', '91106c00-0000-4000-8000-000000000001', 'Own', '2014', 8, 8, '91106c00-0000-4000-8000-0000000000a1', 'Deep', '91106c00-0000-4000-8000-0000000000b1'),
  ('91106c00-0000-4000-8000-0000000000e2', '91106c00-0000-4000-8000-000000000001', 'Stale', '2014', 8, 8, 'grimoire_aasimar', 'Gone', null),
  ('91106c00-0000-4000-8000-0000000000e3', '91106c00-0000-4000-8000-000000000002', 'Forged', '2014', 8, 8, '91106c00-0000-4000-8000-0000000000a1', 'Deep', '91106c00-0000-4000-8000-0000000000b1');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91106c00-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select public.origin_grants(pm) -> 'species' from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e1'),
  '{"name":"Mossfolk","features":{"1":["t1"]},"speed":{"walk":30,"swim":20},"subrace":{"name":"Deep","features":{"1":["t2"]},"speed":{"burrow":10}}}'::jsonb, 'a homebrew species and the chosen subrace, and no other');
select is((select public.origin_grants(pm) -> 'background' from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e1'),
  '{"name":"Lamplighter","features":{"1":["b1"]}}'::jsonb, 'a homebrew background');
select is((select public.origin_grants(pm) #>> '{species,name}' from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e2'),
  'Aasimar', 'a library species by its text id');
select is((select public.origin_grants(pm) #> '{species,subrace}' from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e2'),
  'null'::jsonb, 'a subrace it does not list grants nothing');
select is((select public.origin_grants(pm) -> 'background' from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e2'),
  'null'::jsonb, 'no background grants nothing');
-- Bug caught: a definer function handing a stranger's homebrew to whoever names its id.
select set_config('request.jwt.claims', '{"sub":"91106c00-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select public.origin_grants(pm) from public.party_members pm where pm.id = '91106c00-0000-4000-8000-0000000000e3'),
  '{"species":null,"background":null}'::jsonb, 'another account''s homebrew grants nothing, as it cannot be read');

select * from finish();
rollback;
