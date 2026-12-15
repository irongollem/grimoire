-- A question rolls a die of up to 9999 faces since 20261215032702 (#1449: a weighted table's die is its total
-- weight), but what a member rolled was still capped at 100, so an answer above it failed the check and every
-- entry past 100 could never come up. No new table or column: the bound on the existing one is widened to match.

alter table public.table_question_answers drop constraint table_question_answers_rolled_check;
alter table public.table_question_answers
  add constraint table_question_answers_rolled_check check (rolled >= 1 and rolled <= 9999);
