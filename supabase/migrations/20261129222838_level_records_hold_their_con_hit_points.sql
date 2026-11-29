-- A level's record holds the hit points a CON increase gave every earlier level (#1309, review of #1312).
--
-- `level_choices[n].hp_gained` is the level's whole change to max HP, and a de-level subtracts exactly that. Levels
-- recorded before #1309 held the roll alone: the client added the retroactive hit points of a CON modifier increase
-- (the modifier's change times the character's level) on top when the level was taken, and worked them out again from
-- the scores of the day when it was taken back. That recomputation is gone, so an old level that raised the CON
-- modifier would leave those hit points on the sheet when taken back. This folds them into the old records once.
--
-- The CON a level ended on is today's CON less what every later level's record added; that is the estimate the old
-- de-level made from the scores of the day, so no character's undo moves from what it would have been. A level whose
-- record raised no CON is left alone, as is anything not shaped like a level record.
--
-- One Fact, One Place: no table or column; this completes the records the level-up writes.
with entries as (
  select pm.id, e.key::integer as lvl, e.value as entry,
         pm.con - coalesce(sum(coalesce((e.value -> 'record' -> 'abilityIncreases' ->> 'con')::integer, 0)) over (
           partition by pm.id order by e.key::integer desc rows between unbounded preceding and 1 preceding), 0) as con_after,
         coalesce((e.value -> 'record' -> 'abilityIncreases' ->> 'con')::integer, 0) as con_raise
    from public.party_members pm, jsonb_each(pm.level_choices) e
   where pm.con is not null and e.key ~ '^[0-9]+$' and jsonb_typeof(e.value) = 'object'
),
retro as (
  select id, lvl, entry,
         (floor((con_after - 10) / 2.0) - floor((con_after - con_raise - 10) / 2.0))::integer * lvl as hp
    from entries
   where con_raise > 0
),
patched as (
  select id, jsonb_object_agg(lvl::text,
           jsonb_set(entry, '{hp_gained}', to_jsonb(coalesce((entry ->> 'hp_gained')::integer, 0) + hp))) as levels
    from retro
   where hp <> 0
   group by id
)
update public.party_members pm
   set level_choices = pm.level_choices || p.levels
  from patched p
 where pm.id = p.id;
