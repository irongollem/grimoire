-- #1437 release 1: one fight is live per campaign.
-- The index refuses a second running row; the migration's fold keeps the row players were shown (newest started_at,
-- a null started_at last) and stops the others, so the index can be built on data that already holds two.
begin;

create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('14370000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'one-live@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000001', 'One live', 'dnd5e-2014');

insert into public.encounters (id, user_id, campaign_id, name)
select ('14370000-0000-4000-8000-0000000000d' || n)::uuid, '14370000-0000-4000-8000-000000000001',
       '14370000-0000-4000-8000-0000000000c1', 'Fight ' || n
from generate_series(1, 3) as n;

insert into public.encounter_state (id, encounter_id, campaign_id, user_id, is_running, current_round, started_at) values
  ('14370000-0000-4000-8000-0000000000f1', '14370000-0000-4000-8000-0000000000d1',
   '14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000001', true, 1, now());

select throws_ok(
  $$insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running, current_round, started_at)
    values ('14370000-0000-4000-8000-0000000000d2', '14370000-0000-4000-8000-0000000000c1',
            '14370000-0000-4000-8000-000000000001', true, 1, now())$$,
  '23505', null, 'a second running fight in the campaign is refused');

select lives_ok(
  $$insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running, current_round, started_at)
    values ('14370000-0000-4000-8000-0000000000d2', '14370000-0000-4000-8000-0000000000c1',
            '14370000-0000-4000-8000-000000000001', false, 1, now())$$,
  'a paused fight beside the live one is fine (positive control)');

-- The fold, on data that already holds three running rows: the newest started_at wins, a null started_at loses.
drop index public.encounter_state_one_live;
delete from public.encounter_state;
insert into public.encounter_state (id, encounter_id, campaign_id, user_id, is_running, current_round, started_at) values
  ('14370000-0000-4000-8000-0000000000f1', '14370000-0000-4000-8000-0000000000d1', '14370000-0000-4000-8000-0000000000c1',
   '14370000-0000-4000-8000-000000000001', true, 1, now() - interval '3 hours'),
  ('14370000-0000-4000-8000-0000000000f2', '14370000-0000-4000-8000-0000000000d2', '14370000-0000-4000-8000-0000000000c1',
   '14370000-0000-4000-8000-000000000001', true, 1, now() - interval '1 hour'),
  ('14370000-0000-4000-8000-0000000000f3', '14370000-0000-4000-8000-0000000000d3', '14370000-0000-4000-8000-0000000000c1',
   '14370000-0000-4000-8000-000000000001', true, 1, null);

update public.encounter_state s
   set is_running = false
 where s.is_running
   and s.id <> (
     select o.id from public.encounter_state o
      where o.campaign_id = s.campaign_id and o.is_running
      order by o.started_at desc nulls last, o.updated_at desc, o.id
      limit 1
   );

select is((select count(*)::int from public.encounter_state where is_running), 1, 'the fold leaves one running row');
select is((select id from public.encounter_state where is_running), '14370000-0000-4000-8000-0000000000f2'::uuid,
          'and it is the newest started_at, the one get_player_encounter_state shows');

create unique index encounter_state_one_live on public.encounter_state (campaign_id) where is_running;
select pass('the index builds on the folded data');

select * from finish();
rollback;
