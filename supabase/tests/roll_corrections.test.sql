-- #1437 t11: the DM corrects a roll card and takes the correction back. Only the DM of the card's campaign, only a roll
-- with its dice kept, never a damage roll, every thrown die stays thrown, and Undo puts the card back as it was.
--
--   1 DM of c1   2 player in c1   3 DM of c2 (a DM of another table)
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('14380000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'correction-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 3) as n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000001', 'Corrections c1', 'dnd5e-2024'),
  ('14380000-0000-4000-8000-0000000000c2', '14380000-0000-4000-8000-000000000003', 'Corrections c2', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000001', 'dm', 'DM one'),
  ('14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', 'player', 'Player two'),
  ('14380000-0000-4000-8000-0000000000c2', '14380000-0000-4000-8000-000000000003', 'dm', 'DM two')
on conflict (campaign_id, user_id) do update set role = excluded.role;

-- a: a public roll (a 14 thrown, a crit that still has to hit); b: a whispered one; s: rolled by the server;
-- d: damage; n: thrown not kept; t: chat
insert into public.campaign_messages (id, campaign_id, user_id, recipient_user_id, sender_name, message, type, server_rolled, metadata) values
  ('14380000-0000-4000-8000-0000000000a1', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled Stealth = 14', 'roll', false,
    '{"label":"Stealth","total":14,"modifier":0,"breakdown":[{"sides":20,"result":14}],"isCrit":false,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[14]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a2', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', '14380000-0000-4000-8000-000000000001', 'Two', 'rolled Attack = 19', 'dm_roll', false,
    '{"label":"Attack","total":19,"breakdown":[{"sides":20,"result":19}],"isCrit":true,"critNeedsHit":true,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[19]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a3', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled Save = 5', 'roll', true,
    '{"label":"Save","total":5,"breakdown":[{"sides":20,"result":5}],"isCrit":false,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[5]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a4', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled Hit = 6', 'roll', false,
    '{"label":"Hit","total":6,"breakdown":[],"isCrit":false,"isFumble":false,"isDamage":true,"thrown":{"counts":{"6":1},"faces":{"6":[6]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a5', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled Old = 9', 'roll', false,
    '{"label":"Old","total":9,"breakdown":[{"sides":20,"result":9}],"isCrit":false,"isFumble":false}'),
  ('14380000-0000-4000-8000-0000000000a7', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled', 'roll', false,
    '{"breakdown":[],"isCrit":false,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[3]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a8', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000001', null, 'One', 'a drop', 'item_drop', false,
    '{"item_name":"Rope","correction":{"applies":"normal","was":{"label":"x","total":1,"breakdown":[],"isCrit":false,"isFumble":false,"item_id":"14380000-0000-4000-8000-0000000000ee","message":"changed"}}}'),
  ('14380000-0000-4000-8000-0000000000a9', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'rolled Fake = 7', 'roll', false,
    '{"label":"Fake","total":7,"breakdown":[],"isCrit":false,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[7]},"modes":[]},"correction":{"applies":"normal","was":{"label":"Fake","total":2,"breakdown":[],"isCrit":false,"isFumble":false,"item_id":"14380000-0000-4000-8000-0000000000ee","message":"rolled Fake = 2"}}}'),
  ('14380000-0000-4000-8000-0000000000aa', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'Stealth, quietly', 'roll', false,
    '{"label":"Stealth","total":8,"breakdown":[],"isCrit":false,"isFumble":false,"thrown":{"counts":{"20":1},"faces":{"20":[8]},"modes":[]}}'),
  ('14380000-0000-4000-8000-0000000000a6', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', null, 'Two', 'hello', 'chat', false, '{"thrown":{"faces":{"20":[1]}}}');

create function pg_temp.act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"14380000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
-- the rescored roll the client sends
create function pg_temp.roll(p_total integer, p_faces jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('label', 'Stealth', 'total', p_total, 'breakdown', '[]'::jsonb, 'isCrit', false, 'isFumble', false,
                            'thrown', jsonb_build_object('counts', '{"20":2}'::jsonb, 'faces', p_faces, 'modes', '[]'::jsonb)) || p_extra;
$$;
create function pg_temp.meta(p_id text) returns jsonb language sql security definer as $$
  select metadata from public.campaign_messages where id = p_id::uuid;
$$;
create function pg_temp.msg(p_id text) returns text language sql security definer as $$
  select message from public.campaign_messages where id = p_id::uuid;
$$;
grant execute on function pg_temp.act(integer), pg_temp.roll(integer, jsonb, jsonb), pg_temp.meta(text), pg_temp.msg(text) to authenticated;

set local role authenticated;
select pg_temp.act(2);
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}')) $$,
  '42501', 'Access denied', 'a player cannot correct a roll, not even their own');
select throws_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1') $$,
  '42501', 'Access denied', 'nor take a correction back');
update public.campaign_messages set metadata = '{"total":20}' where id = '14380000-0000-4000-8000-0000000000a1';
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') ->> 'total', '14',
  'there is still no UPDATE policy: a player cannot rewrite their own card by hand');
select pg_temp.act(3);
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}')) $$,
  '42501', 'Access denied', 'the DM of another table cannot correct this table''s roll');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000ff', 'advantage', pg_temp.roll(14, '{"20":[14,7]}')) $$,
  '42501', 'Access denied', 'a message that does not exist answers the same');

select pg_temp.act(1);
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a6', 'advantage', pg_temp.roll(14, '{"20":[1,7]}')) $$,
  '22023', null, 'a chat message is not a roll');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a5', 'advantage', pg_temp.roll(14, '{"20":[9,7]}')) $$,
  '22023', null, 'a roll from before dice were kept is not corrected');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a4', 'advantage', pg_temp.roll(14, '{"6":[6]}')) $$,
  '22023', null, 'a damage roll is not corrected');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'sideways', pg_temp.roll(14, '{"20":[14,7]}')) $$,
  '22023', null, 'a correction applies advantage, disadvantage or normal');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', '{"label":"Stealth","total":14}'::jsonb) $$,
  '22023', null, 'an incomplete rescored roll is refused');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[13,7]}')) $$,
  '22023', null, 'a correction cannot change a die that was thrown');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"6":[3]}')) $$,
  '22023', null, 'nor drop the dice that were thrown');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a3', 'advantage', pg_temp.roll(5, '{"20":[5,19]}')) $$,
  '22023', null, 'the DM''s client cannot add a die to a roll the server rolled');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}', '{"total":"14"}')) $$,
  '22023', null, 'a total that is not a number is refused');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[]}')) $$,
  '22023', null, 'a correction that keeps fewer dice than were thrown is refused even when the ones it keeps match');
select lives_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a3', 'normal', pg_temp.roll(5, '{"20":[5]}')) $$,
  'but can correct how the server''s dice were scored');
select lives_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a3') $$, 'and undo it');

-- the correction of a public roll that needs a second die
select throws_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1') $$,
  '22023', null, 'a roll that was never corrected has nothing to take back');
select lives_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}')) $$,
  'the DM corrects a roll, adding the second die');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #>> '{correction,was,total}', '14', 'the card keeps what it was');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #>> '{correction,by}', '14380000-0000-4000-8000-000000000001', 'and who corrected it');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #> '{thrown,faces,20}', '[14,7]'::jsonb, 'the added die is kept');
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'disadvantage', pg_temp.roll(7, '{"20":[14,7]}')) $$,
  '22023', null, 'a corrected roll is undone before it is corrected again');
select lives_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1') $$, 'the DM takes it back');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') ->> 'correction', null, 'the correction is gone');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #> '{thrown,faces,20}', '[14,7]'::jsonb, 'the added die survives Undo');

-- a whispered attack whose crit still has to hit
select public.correct_roll('14380000-0000-4000-8000-0000000000a2', 'disadvantage', pg_temp.roll(6, '{"20":[19,6]}', '{"isCrit":false}'));
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a2') ? 'critNeedsHit', false, 'a corrected card that no longer crits does not still need a hit');
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a2');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a2') ->> 'critNeedsHit', 'true', 'Undo brings back what the correction took away');

-- a correction that makes a card need a hit, taken back, leaves a card that never needed one
select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(19, '{"20":[14,7]}', '{"isCrit":true,"critNeedsHit":true}'));
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') ->> 'critNeedsHit', 'true', 'the corrected card may need a hit');
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') ? 'critNeedsHit', false, 'and Undo does not leave that behind on a card that never had it');

-- Undo puts back the sources the roll was made with, not the corrected ones: a card that reads as thrown but keeps the
-- correction's sources offers no correction again
select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}',
  jsonb_build_object('thrown', jsonb_build_object('counts', '{"20":1}'::jsonb, 'faces', '{"20":[14,7]}'::jsonb, 'modes', '["advantage"]'::jsonb))));
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #> '{thrown,modes}', '["advantage"]'::jsonb, 'the corrected card holds the corrected sources');
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #> '{thrown,modes}', '[]'::jsonb, 'Undo gives the card back the sources it was rolled with');

-- The reasons a roll was made with are the roll's record: a correction cannot rewrite them (the card derives its own
-- "DM's correction" line from `applies`). Bug caught: copying the client's rescored roll wholesale, so a DM's client could
-- put words on a player's card.
reset role;
update public.campaign_messages set metadata = metadata || '{"reasons":["Disadvantage: Mud"]}' where id = '14380000-0000-4000-8000-0000000000a1';
set local role authenticated;
select pg_temp.act(1);
select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}', '{"reasons":["Advantage: whatever I say"]}'));
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') -> 'reasons', '["Disadvantage: Mud"]'::jsonb, 'a correction keeps the reasons the roll was made with');
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') -> 'reasons', '["Disadvantage: Mud"]'::jsonb, 'and so does Undo');

-- who may do what to the card, and what a planted correction can do
select throws_ok($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a7', 'normal', pg_temp.roll(3, '{"20":[3]}')) $$,
  '22023', null, 'a card with no label or total is not corrected (its message would have nothing to say)');
select throws_ok(format($$ select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(14, '{"20":[14,7]}', jsonb_build_object('pad', %L))) $$, repeat('x', 17000)),
  '22023', null, 'a rescored roll the size of a blob is refused');
select throws_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a8') $$,
  '22023', null, 'undo only works on a roll: a forged correction on an item drop is no way to write its metadata');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a8') ->> 'item_id', null, 'and the drop is untouched');
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a9');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a9') ->> 'item_id', null, 'undo restores only the score keys, whatever else the snapshot carries');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a9') ->> 'total', '2', 'the score keys do come back');
select public.correct_roll('14380000-0000-4000-8000-0000000000a1', 'advantage', pg_temp.roll(20, '{"20":[14,7]}'));
select is(pg_temp.msg('14380000-0000-4000-8000-0000000000a1'), 'rolled Stealth = 20', 'a correction rewrites the card''s words');
select pg_temp.act(2);
select throws_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1') $$,
  '42501', 'Access denied', 'a player cannot take back a correction on a corrected card');
select pg_temp.act(3);
select throws_ok($$ select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1') $$,
  '42501', 'Access denied', 'nor the DM of another table');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000a1') #>> '{correction,applies}', 'advantage', 'the card is still corrected');
select pg_temp.act(1);
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000a1');
select is(pg_temp.msg('14380000-0000-4000-8000-0000000000a1'), 'rolled Stealth = 14', 'undo gives the card its own words back');
select public.correct_roll('14380000-0000-4000-8000-0000000000aa', 'advantage', pg_temp.roll(9, '{"20":[8,9]}'));
select public.undo_roll_correction('14380000-0000-4000-8000-0000000000aa');
select is(pg_temp.msg('14380000-0000-4000-8000-0000000000aa'), 'Stealth, quietly', 'undo restores the card''s own message, not one rebuilt from the score');
-- a client cannot plant a correction on a card it writes
select pg_temp.act(2);
insert into public.campaign_messages (id, campaign_id, user_id, sender_name, message, type, metadata)
values ('14380000-0000-4000-8000-0000000000b1', '14380000-0000-4000-8000-0000000000c1', '14380000-0000-4000-8000-000000000002', 'Two', 'rolled X = 1', 'roll',
  '{"label":"X","total":1,"correction":{"applies":"normal","was":{"item_id":"1"}}}');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000b1') ? 'correction', false, 'a correction in a card a player writes does not survive the insert');
select is(pg_temp.meta('14380000-0000-4000-8000-0000000000b1') ->> 'total', '1', 'the rest of the card does');

select * from finish();
rollback;
