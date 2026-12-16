-- Roll tables can be weighted (#1449, frame 06 of the analog generators board).
--
-- One Fact, One Place:
--   1. Where does "how is this table rolled" live today? In `dice`: the die a table is rolled on.
--   2. Why can no existing column hold it? It does: a weighted table has no die, so `dice` is null. A `weighted`
--      flag beside a die that means nothing would be the same fact twice. What an entry weighs, "roll twice" and a
--      table inside an entry's text are per-entry facts and live where the entries do, in `entries` (jsonb):
--      `weight` (a whole number), `roll_twice` (true) and `{{table:<id>}}` in `label`.
--   3. What does it replace? Nothing: no old column is superseded.

alter table public.roll_tables alter column dice drop not null;
alter table public.library_roll_tables alter column dice drop not null;

comment on column public.roll_tables.dice is
  'The die a ranged table is rolled on. Null: rolled by the entries'' weights (entries[].weight), with no die.';
comment on column public.library_roll_tables.dice is
  'The die a ranged table is rolled on. Null: rolled by the entries'' weights (entries[].weight), with no die.';

-- A weighted table sent to the table as a "roll" question is rolled by the same guard as any other: each option
-- holds its share of 1..total weight as min/max, and the die is that total. So a question may name any die up to
-- 9999 faces, not only the physical ones a table is ranged over.
alter table public.table_questions drop constraint table_questions_dice_check;
alter table public.table_questions
  add constraint table_questions_dice_check check (dice ~ '^1d[1-9][0-9]{0,3}$');
