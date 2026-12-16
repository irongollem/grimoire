begin;

create extension if not exists pgtap with schema extensions;
select plan(11);

-- Weighted roll tables (20261216095328, #1449): a table with no die is rolled by its entries' weights, and a
-- question made from one rolls 1..total weight. Each test names the bug it fails on.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('14490000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rtw-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Weights', 'dnd5e-2014');

select lives_ok($$
  insert into public.roll_tables (user_id, campaign_id, name, dice, entries)
  values ('14490000-0000-4000-8000-000000000001', '14490000-0000-4000-8000-000000000010', 'Weighted', null,
          '[{"id":"a","label":"Fog","weight":3}]')
$$, 'a weighted table has no die: dice must be nullable');

select lives_ok($$
  insert into public.library_roll_tables (id, name, dice, entries)
  values ('rtw_test_table', 'Weighted library table', null, '[{"label":"Fog","weight":2}]')
$$, 'a library table can be weighted too');

select throws_ok($$
  insert into public.roll_tables (user_id, name, dice) values ('14490000-0000-4000-8000-000000000001', 'Bad', '2d6')
$$, '23514', null, 'a ranged table still takes only the physical dice');

select lives_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Weather?', 'roll', '1d8',
     '[{"id":"a","label":"Fog","min":1,"max":6},{"id":"b","label":"Rain","min":7,"max":8}]')
$$, 'a weighted table sends a roll whose die is its total weight');

select lives_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Big?', 'roll', '1d9999',
     '[{"id":"a","label":"A","min":1,"max":9999}]')
$$, 'the largest die a question takes is 9999');

select throws_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Zero?', 'roll', '1d0', '[{"id":"a","label":"A"}]')
$$, '23514', null, 'a die with no faces cannot be rolled');

select throws_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Huge?', 'roll', '1d10000', '[{"id":"a","label":"A"}]')
$$, '23514', null, 'a die past 9999 would not fit the rolled smallint');

select throws_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Pool?', 'roll', '2d6', '[{"id":"a","label":"A"}]')
$$, '23514', null, 'a question rolls one die');

select throws_ok($$
  insert into public.table_questions (campaign_id, user_id, prompt, mode, dice, options) values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Words?', 'roll', '1d8; drop', '[{"id":"a","label":"A"}]')
$$, '23514', null, 'the pattern is anchored at both ends');

-- The guard draws the face itself, so the seed is fixed to draw one above 100 every run.
insert into public.table_questions (id, campaign_id, user_id, prompt, mode, dice, options) values
  ('14490000-0000-4000-8000-000000000020', '14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Far?', 'roll', '1d9999',
   '[{"id":"a","label":"A","min":1,"max":9999}]');
select setseed(0.5);
insert into public.table_question_answers (question_id, user_id)
values ('14490000-0000-4000-8000-000000000020', '14490000-0000-4000-8000-000000000001');
select ok((select rolled > 100 and option_id = 'a' from public.table_question_answers
  where question_id = '14490000-0000-4000-8000-000000000020'), 'a face above 100 is stored and finds its entry');

alter table public.table_question_answers disable trigger table_question_answers_guard;
select throws_ok($$
  update public.table_question_answers set rolled = 10000 where question_id = '14490000-0000-4000-8000-000000000020'
$$, '23514', null, 'no die has more than 9999 faces');

select * from finish();
rollback;
