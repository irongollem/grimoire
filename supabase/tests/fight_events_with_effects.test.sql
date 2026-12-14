-- #911 wave 7: an event's effects, and the saves the players roll for it.
begin;

create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('91180000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'events-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb from generate_series(1, 4) n;
insert into public.campaigns (id, user_id, name, game_system) values ('91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000001', 'Here', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('91180000-0000-4000-8000-0000000000e2', '91180000-0000-4000-8000-000000000002', '91180000-0000-4000-8000-000000000002', '91180000-0000-4000-8000-0000000000c1', 'Nessa', '2014'),
  ('91180000-0000-4000-8000-0000000000e3', '91180000-0000-4000-8000-000000000003', '91180000-0000-4000-8000-000000000003', '91180000-0000-4000-8000-0000000000c1', 'Orin', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000001', 'dm', 'Dana', null),
  ('91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000002', 'player', 'Pia', '91180000-0000-4000-8000-0000000000e2'),
  ('91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000003', 'player', 'Otto', '91180000-0000-4000-8000-0000000000e3')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;
insert into public.encounters (id, user_id, campaign_id, name) values ('91180000-0000-4000-8000-0000000000a1', '91180000-0000-4000-8000-000000000001', '91180000-0000-4000-8000-0000000000c1', 'Cave');
-- Players are in a fight only while a session is open (#1437).
insert into public.campaign_sessions (campaign_id, user_id, started_at)
values ('91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000001', now());
insert into public.encounter_state (id, encounter_id, campaign_id, user_id, is_running, current_round, active_combatant_index, started_at, combatants_live, pending_events) values
  ('91180000-0000-4000-8000-0000000000f1', '91180000-0000-4000-8000-0000000000a1', '91180000-0000-4000-8000-0000000000c1', '91180000-0000-4000-8000-000000000001', true, 1, 0, now(),
   '[{"instance_id": "n", "type": "player", "name": "Nessa", "party_member_id": "91180000-0000-4000-8000-0000000000e2", "initiative": 12, "conditions": [],
       "fight_effects": [{"id": "x1", "label": "Choking dust", "shown": false, "effects": [{"kind": "note", "text": "coughs"}]}]},
     {"instance_id": "o", "type": "player", "name": "Orin", "party_member_id": "91180000-0000-4000-8000-0000000000e3", "initiative": 10, "conditions": [],
       "fight_effects": [{"id": "x2", "label": "Tremor", "shown": true, "effects": [{"kind": "note", "text": "sways"}]}]},
     {"instance_id": "g", "type": "monster", "name": "Goblin", "initiative": 8, "conditions": [], "reveal_state": "revealed"}]',
   '[{"id": "p1", "event_id": "e1", "label": "Cave-in", "shown": true, "asked": true, "instance_ids": ["n", "o", "g"], "save": {"ability": "dex", "dc": 13}, "effects": [], "results": {}},
     {"id": "p2", "event_id": "e2", "label": "Secret gas", "shown": false, "asked": true, "instance_ids": ["n"], "save": {"ability": "con", "dc": 11}, "effects": []},
     {"id": "p3", "event_id": "e3", "label": "Not yet", "shown": true, "asked": false, "instance_ids": ["n"], "save": {"ability": "con", "dc": 11}, "effects": []}]');

create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"91180000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
create function pg_temp.seen() returns public.encounter_state language sql security definer as $$ select * from public.encounter_state where id = '91180000-0000-4000-8000-0000000000f1' $$;
create function pg_temp.mine() returns jsonb language sql as $$ select pending_saves from public.get_player_encounter_state('91180000-0000-4000-8000-0000000000c1') $$;
create function pg_temp.fx(p_i int) returns jsonb language sql as $$ select combatants_live -> p_i -> 'fight_effects' from public.get_player_encounter_state('91180000-0000-4000-8000-0000000000c1') $$;

set local role authenticated;

-- ── What a player is sent ───────────────────────────────────────────────────
select pg_temp.as_user(2);
select is((select jsonb_agg(jsonb_build_array(s ->> 'id', s ->> 'label', s ->> 'ability', s ->> 'instance_id') order by s ->> 'id') from jsonb_array_elements(pg_temp.mine()) s),
  '[["p1", "Cave-in", "dex", "n"], ["p2", null, "con", "n"]]'::jsonb, 'a player is asked for the saves of their own character, and only those the DM has asked for');
-- Bug caught: the DC sent to the phone, or the name of an event the players were not to see.
select ok(pg_temp.mine()::text !~ 'Secret|"dc"|: 1[13][,}]', 'without the DC, and without a hidden event''s name');
select is(pg_temp.fx(0), '[{"id": "x1", "label": null, "effects": [{"kind": "note", "text": "coughs"}]}]'::jsonb, 'their own character''s effects come with their rules, a hidden one without its name');
select is(pg_temp.fx(1), '[{"id": "x2", "label": "Tremor"}]'::jsonb, 'another character''s come as a name');
select pg_temp.as_user(3);
select is(pg_temp.fx(0), '[]'::jsonb, 'and a hidden one on another character not at all');
select is(jsonb_array_length(pg_temp.mine()), 1, 'each player has their own');

-- ── Rolling it ──────────────────────────────────────────────────────────────
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 15) $$, '42501', 'Not authorized', 'another player''s character is refused');
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'g', 15) $$, '42501', 'Not authorized', 'and so is a monster');
select pg_temp.as_user(4);
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 15) $$, '42501', 'Not authorized', 'and a stranger');
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000ff', 'p1', 'n', 15) $$, '42501', 'Not authorized', 'and a fight that is not there');
select is((pg_temp.seen()).pending_events -> 0 -> 'results', '{}'::jsonb, 'none of which changed anything');

select pg_temp.as_user(2);
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p3', 'n', 15) $$, '22023', 'No save is asked of this character', 'a save the DM has not asked for yet is refused');
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', null) $$, '22023', 'answer_event_save: a total is required', 'and a roll with no total');
-- #1437: the fight keeps its place between sessions, but nothing is rolled into it.
reset role;
update public.campaign_sessions set ended_at = now() where campaign_id = '91180000-0000-4000-8000-0000000000c1';
set local role authenticated;
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 13) $$, '22023', 'No save is asked of this character', 'outside a session no save is taken');
reset role;
update public.campaign_sessions set ended_at = null where campaign_id = '91180000-0000-4000-8000-0000000000c1';
set local role authenticated;
reset role;
update public.encounter_state set current_round = 0 where encounter_id = '91180000-0000-4000-8000-0000000000a1';
set local role authenticated;
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 13) $$, '22023', 'No save is asked of this character', 'a fight that has not begun takes no save');
reset role;
update public.encounter_state set current_round = 1 where encounter_id = '91180000-0000-4000-8000-0000000000a1';
set local role authenticated;
select lives_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 13) $$, 'the player rolls');
-- Bug caught: meeting the DC judged a failure.
select is((pg_temp.seen()).pending_events -> 0 -> 'results' -> 'n', '{"total": 13, "passed": true}'::jsonb, 'meeting the DC passes');
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'n', 20) $$, '22023', 'This save is already rolled', 'once');
select lives_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p2', 'n', 10) $$, 'an entry with no results yet takes the first');
select is((pg_temp.seen()).pending_events -> 1 -> 'results' -> 'n', '{"total": 10, "passed": false}'::jsonb, 'and below the DC fails');
select is((select s ->> 'total' from jsonb_array_elements(pg_temp.mine()) s where s ->> 'id' = 'p1'), '13', 'the player sees what they rolled');
reset role;
update public.encounter_state set is_running = false where id = '91180000-0000-4000-8000-0000000000f1';
set local role authenticated;
select pg_temp.as_user(3);
select throws_ok($$ select public.answer_event_save('91180000-0000-4000-8000-0000000000a1', 'p1', 'o', 15) $$, '22023', 'No save is asked of this character', 'a fight that is over asks for nothing');
reset role;
select throws_ok($$ update public.encounter_state set pending_events = '{}' where id = '91180000-0000-4000-8000-0000000000f1' $$, '23514', null, 'the column is a list');

select * from finish();
rollback;
