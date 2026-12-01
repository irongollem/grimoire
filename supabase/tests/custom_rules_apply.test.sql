-- #911 wave 7: a custom rule's tracker changes the character's numbers, and a rest ticks it.
begin;

create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('91170000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'rules-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb from generate_series(1, 3) n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('91170000-0000-4000-8000-0000000000c1', '91170000-0000-4000-8000-000000000001', 'Here', 'dnd5e-2014'),
  ('91170000-0000-4000-8000-0000000000c2', '91170000-0000-4000-8000-000000000003', 'Elsewhere', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('91170000-0000-4000-8000-0000000000c1', '91170000-0000-4000-8000-000000000001', 'dm', 'Dana'),
  ('91170000-0000-4000-8000-0000000000c1', '91170000-0000-4000-8000-000000000002', 'player', 'Pia'),
  ('91170000-0000-4000-8000-0000000000c2', '91170000-0000-4000-8000-000000000003', 'dm', 'Sam')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, con) values
  ('91170000-0000-4000-8000-0000000000e1', '91170000-0000-4000-8000-000000000002', '91170000-0000-4000-8000-000000000002', '91170000-0000-4000-8000-0000000000c1', 'Ash', '2014', 16);

create function pg_temp.cold(p_extra jsonb default '{}') returns jsonb language sql as $$
  select '{"label": "Cold", "type": "level", "min": 0, "max": 6, "levels": [
    {"value": 0, "label": "Warm"},
    {"value": 1, "label": "Chilled", "effects": [{"kind": "note", "text": "shivers"}]},
    {"value": "CON", "label": "Frozen", "effects": [{"kind": "d20_mode", "mode": "disadvantage", "test": {"roll": "check", "abilities": ["dex"]}}]}]}'::jsonb || p_extra
$$;
insert into public.rules (id, user_id, campaign_id, title, category, is_player_visible, tracker) values
  ('91170000-0000-4000-8000-0000000000a1', '91170000-0000-4000-8000-000000000001', '91170000-0000-4000-8000-0000000000c1', 'Cold', 'Environment', true, pg_temp.cold('{"triggers": {"onLongRest": -2, "onShortRest": -1}}')),
  ('91170000-0000-4000-8000-0000000000a2', '91170000-0000-4000-8000-000000000001', '91170000-0000-4000-8000-0000000000c1', 'Secret dread', 'Other', false,
   pg_temp.cold('{"start": 1, "triggers": {"onLongRest": 4}}') || '{"levels": [{"value": 1, "label": "Dread", "effects": [{"kind": "note", "text": "it watches"}, {"kind": "speed", "mode": "all", "op": "add", "value": [{"kind": "flat", "value": -5}]},
     {"kind": "prompt_save", "trigger": "long_rest", "ability": "con", "dc": [{"kind": "flat", "value": 10}], "on_fail": [{"kind": "note", "text": "it takes hold"}, {"kind": "condition", "name": "Poisoned"}]}]}]}'::jsonb),
  ('91170000-0000-4000-8000-0000000000a3', '91170000-0000-4000-8000-000000000003', '91170000-0000-4000-8000-0000000000c2', 'Other table', 'Other', true, pg_temp.cold('{"start": 6}')),
  ('91170000-0000-4000-8000-0000000000a4', '91170000-0000-4000-8000-000000000001', '91170000-0000-4000-8000-0000000000c1', 'Words only', 'Other', true, null);

create function pg_temp.now_at(p_rule text) returns text language sql as $$
  select coalesce(e ->> 'value', '?') || ' ' || coalesce(e ->> 'label', '(hidden)') || ' ' || (e -> 'effects' -> 0 ->> 'kind')
    from public.party_members pm, jsonb_array_elements(public.rule_effects(pm)) e
   where pm.id = '91170000-0000-4000-8000-0000000000e1' and e ->> 'rule_id' = '91170000-0000-4000-8000-0000000000' || p_rule
$$;
create function pg_temp.put(p_rule text, p_value int) returns void language sql security definer as $$
  insert into public.party_member_tracker_state (party_member_id, campaign_id, rule_id, value)
  values ('91170000-0000-4000-8000-0000000000e1', '91170000-0000-4000-8000-0000000000c1', ('91170000-0000-4000-8000-0000000000' || p_rule)::uuid, p_value)
  on conflict (party_member_id, rule_id) do update set value = excluded.value
$$;
create function pg_temp.value(p_rule text) returns int language sql security definer as $$
  select value from public.party_member_tracker_state where rule_id = ('91170000-0000-4000-8000-0000000000' || p_rule)::uuid
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91170000-0000-4000-8000-000000000002","role":"authenticated"}', true);

-- ── What applies ────────────────────────────────────────────────────────────
select is(pg_temp.now_at('a1'), null, 'a level with no effects does nothing');
-- Bug caught: a hidden rule's name, value or notes on the player's screen, or a hidden rule that does not act because the player
-- cannot read it.
select is(pg_temp.now_at('a2'), '? (hidden) speed', 'a hidden rule acts from where its tracker starts, with nothing said about it');
-- Bug caught: the words about a hidden rule's failed save shown to the player who rolls it.
select is((select e -> 'effects' -> 1 -> 'on_fail' from public.party_members pm, jsonb_array_elements(public.rule_effects(pm)) e
            where pm.id = '91170000-0000-4000-8000-0000000000e1' and e ->> 'rule_id' = '91170000-0000-4000-8000-0000000000a2'),
  '[{"kind": "condition", "name": "Poisoned"}]'::jsonb, 'nor about what its failed save does, which still does it');
select is(pg_temp.now_at('a3'), null, 'another table''s rule does not');
select pg_temp.put('a1', 2);
select is(pg_temp.now_at('a1'), '2 Cold: Chilled note', 'the highest level the value reaches');
select pg_temp.put('a1', 3);
-- Bug caught: an ability threshold read as text, so the level was never reached.
select is(pg_temp.now_at('a1'), '3 Cold: Frozen d20_mode', 'a threshold of CON is its modifier (+3)');

-- ── Who may ask ─────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"91170000-0000-4000-8000-000000000003","role":"authenticated"}', true);
-- Bug caught: a made-up row handed to the computed field to read another table's hidden rules.
select is(public.rule_effects(jsonb_populate_record(null::public.party_members, '{"id":"91170000-0000-4000-8000-0000000000e1"}')), null::jsonb,
  'a character the caller cannot read answers nothing');

-- ── A rest ticks ────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"91170000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select lives_ok($$ select public.take_spellcasting_rest('91170000-0000-4000-8000-0000000000e1', 'short') $$, 'a short rest');
select is(pg_temp.value('a1'), 2, 'ticks a tracker by its own amount');
select is(pg_temp.value('a2'), null, 'and leaves one that says nothing about it');
select lives_ok($$ select public.take_spellcasting_rest('91170000-0000-4000-8000-0000000000e1', 'long') $$, 'a long rest');
select is(pg_temp.value('a1'), 0, 'by the long rest''s amount');
-- Bug caught: a tracker with no saved value ticked from 0 instead of where it starts.
select is(pg_temp.value('a2'), 5, 'a tracker never touched ticks from where it starts (1 + 4)');
select lives_ok($$ select public.take_spellcasting_rest('91170000-0000-4000-8000-0000000000e1', 'long') $$, 'and another');
select is(array[pg_temp.value('a1'), pg_temp.value('a2')], array[0, 6], 'never past its ends');
reset role;

-- Bug caught: a rest wiping the saved value of a tracker it does not tick (its rule's tracker switched off), or one with no top.
insert into public.rules (id, user_id, campaign_id, title, category, is_player_visible, tracker) values
  ('91170000-0000-4000-8000-0000000000a5', '91170000-0000-4000-8000-000000000001', '91170000-0000-4000-8000-0000000000c1', 'No top', 'Other', true,
   '{"type": "level", "levels": [], "min": 0, "triggers": {"onLongRest": 2}}');
select pg_temp.put('a4', 7), pg_temp.put('a5', 7);
select lives_ok($$ select private.tick_trackers('91170000-0000-4000-8000-0000000000e1', 'long') $$, 'a rest with a tracker switched off and one with no top');
select is(array[pg_temp.value('a4'), pg_temp.value('a5')], array[7, 9], 'leaves the first alone and ticks the second by its amount');

-- ── The shape ───────────────────────────────────────────────────────────────
-- Bug caught: one malformed tracker failing every read of the party.
update public.rules set tracker = '{"type": "level", "levels": "none", "min": "x", "triggers": {"onLongRest": 1}}' where id = '91170000-0000-4000-8000-0000000000a1';
select is((select public.rule_effects(pm) -> 0 ->> 'rule_id' from public.party_members pm where pm.id = '91170000-0000-4000-8000-0000000000e1'),
  '91170000-0000-4000-8000-0000000000a2', 'a tracker whose levels are not a list does nothing, and the others still do');
select lives_ok($$ select private.tick_trackers('91170000-0000-4000-8000-0000000000e1', 'long') $$, 'nor does it stop a rest');
select hasnt_column('public', 'party_member_tracker_state', 'rule_key', 'a tracker belongs to a rule');

select * from finish();
rollback;
