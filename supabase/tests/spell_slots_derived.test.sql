-- #1323: a character's spell slots are worked out from its class rows, and the row keeps only what is spent.
begin;

create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('13230000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'slots-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb from generate_series(1, 2) n;
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('13230000-0000-4000-8000-0000000000e1', '13230000-0000-4000-8000-000000000001', '13230000-0000-4000-8000-000000000001', null, 'Ash', '2014');

insert into public.custom_classes (id, user_id, campaign_id, class_name, caster_type, slot_recovery, spell_slots)
select '13230000-0000-4000-8000-0000000000c1', '13230000-0000-4000-8000-000000000001', null, 'Zzk Bookwright', 'prepared', 'long', spell_slots
  from public.system_classes where class_name = 'Wizard' and ruleset = '2014';
insert into public.custom_classes (id, user_id, campaign_id, class_name, caster_type, slot_recovery, spell_slots) values
  ('13230000-0000-4000-8000-0000000000c2', '13230000-0000-4000-8000-000000000001', null, 'Zzk Broken', 'prepared', 'long', '{"not":"a list"}'),
  ('13230000-0000-4000-8000-0000000000c3', '13230000-0000-4000-8000-000000000001', null, 'Zzk Broken Row', 'prepared', 'long', '[7, ["x", 2], null]');
insert into public.custom_subclasses (id, user_id, campaign_id, class_name, subclass_name, ruleset, spellcasting) values
  ('13230000-0000-4000-8000-0000000000d1', '13230000-0000-4000-8000-000000000001', null, 'Fighter', 'Zzk Knight', '2014',
   jsonb_build_object('ability', 'int', 'list', 'Wizard', 'caster_type', 'known',
    'spell_slots', '[[],[],[2],[3],[3],[3],[4,2],[4,2],[4,2],[4,3],[4,3],[4,3],[4,3,2],[4,3,2],[4,3,2],[4,3,3],[4,3,3],[4,3,3],[4,3,3,1],[4,3,3,1]]'::jsonb,
    'spells_known', to_jsonb(array(select 0 from generate_series(1, 20))), 'cantrips_known', to_jsonb(array(select 0 from generate_series(1, 20)))));

-- A class row by "Name level", an edition's system class unless the name is one of the fixtures above.
create function pg_temp.r(p_class text, p_levels int, p_ruleset text default '2014', p_sub uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('class_definition_kind', d.kind, 'class_definition_id', d.id, 'subclass_definition_id', p_sub, 'levels', p_levels)
    from (select 'system' kind, id from public.system_classes where class_name = p_class and ruleset = p_ruleset
          union all select 'custom', id from public.custom_classes where class_name = p_class) d
$$;
create function pg_temp.slots(variadic p_rows jsonb[]) returns text language sql as $$
  select coalesce(string_agg(m.pool || ' ' || m.level || 'x' || m.max, ', ' order by m.pool desc, m.level), 'none')
    from private.spell_slot_maxima(to_jsonb(p_rows)) m
$$;

-- ── One class ───────────────────────────────────────────────────────────────
select is(pg_temp.slots(pg_temp.r('Wizard', 5)), 'spellcasting 1x4, spellcasting 2x3, spellcasting 3x2', 'one class casts with its own table');
-- Bug caught: an index off by one, giving the level before's or after's slots.
select is(pg_temp.slots(pg_temp.r('Wizard', 1)), 'spellcasting 1x2', 'from its first level');
select is(pg_temp.slots(pg_temp.r('Fighter', 5)), 'none', 'a class that does not cast has none');
-- Bug caught: Pact Magic in the Spellcasting pool, where a short rest does not return it (a Warlock in production).
select is(pg_temp.slots(pg_temp.r('Warlock', 3)), 'pact 2x2', 'a Warlock''s slots are Pact Magic');
select is(pg_temp.slots(pg_temp.r('Fighter', 7, '2014', '13230000-0000-4000-8000-0000000000d1')), 'spellcasting 1x4, spellcasting 2x2',
  'a class that casts nothing casts from its subclass');
-- Bug caught: a casting class taking a subclass's table instead of its own.
select is(pg_temp.slots(pg_temp.r('Wizard', 3, '2014', '13230000-0000-4000-8000-0000000000d1')), 'spellcasting 1x4, spellcasting 2x2',
  'and a class that casts keeps its own table');

-- ── Several classes ─────────────────────────────────────────────────────────
-- Bug caught: the multiclass table for a character only one of whose classes casts (it gave this one 3 first-level slots).
select is(pg_temp.slots(pg_temp.r('Paladin', 5), pg_temp.r('Fighter', 2)), 'spellcasting 1x4, spellcasting 2x2',
  'one casting class among several keeps its own table');
-- Bug caught: a class that has no slots yet counted as casting (2014 Paladin 1), so the Ranger beside it lost its table.
select is(pg_temp.slots(pg_temp.r('Paladin', 1), pg_temp.r('Ranger', 3)), 'spellcasting 1x3', 'a class with no slots yet does not cast');
select is(pg_temp.slots(pg_temp.r('Paladin', 5), pg_temp.r('Ranger', 3)), 'spellcasting 1x4, spellcasting 2x2',
  '2014 half casters round down (2 + 1 is 3)');
select is(pg_temp.slots(pg_temp.r('Paladin', 5, '2024'), pg_temp.r('Ranger', 3, '2024')), 'spellcasting 1x4, spellcasting 2x3, spellcasting 3x2',
  '2024 half casters round up (3 + 2 is 5)');
select is(pg_temp.slots(pg_temp.r('Artificer', 3), pg_temp.r('Wizard', 1)), 'spellcasting 1x4, spellcasting 2x2',
  'a 2014 Artificer rounds up (2 + 1 is 3)');
select is(pg_temp.slots(pg_temp.r('Fighter', 7, '2014', '13230000-0000-4000-8000-0000000000d1'), pg_temp.r('Wizard', 2)),
  'spellcasting 1x4, spellcasting 2x3', 'a third caster adds a third, rounded down (2 + 2 is 4)');
select is(pg_temp.slots(pg_temp.r('Warlock', 3), pg_temp.r('Sorcerer', 3)), 'spellcasting 1x4, spellcasting 2x2, pact 2x2',
  'Pact Magic stays its own pool and adds nothing to the table');
-- Bug caught: a homebrew class recognised by name, so a multiclass character with one had no slots at all.
select is(pg_temp.slots(pg_temp.r('Zzk Bookwright', 3), pg_temp.r('Cleric', 2)), 'spellcasting 1x4, spellcasting 2x3, spellcasting 3x2',
  'a homebrew class counts by its own table');
select is(pg_temp.slots(pg_temp.r('Wizard', 18), pg_temp.r('Cleric', 18)), (select pg_temp.slots(pg_temp.r('Wizard', 20))),
  'the combined level stops at 20');
-- Bug caught: a wrong number anywhere in the multiclass table, which is the full caster's own.
select is((select string_agg(pg_temp.slots(pg_temp.r('Wizard', l - 1), pg_temp.r('Cleric', 1)), '|' order by l) from generate_series(2, 20) l),
  (select string_agg(pg_temp.slots(pg_temp.r('Wizard', l)), '|' order by l) from generate_series(2, 20) l),
  'two full casters have what one has at their combined level, at every level');

-- ── Homebrew that is not a table ────────────────────────────────────────────
-- Bug caught: one malformed class failing every read of the campaign's party.
select is(pg_temp.slots(pg_temp.r('Zzk Broken', 3)), 'none', 'a table that is not a list gives none');
select is(pg_temp.slots(pg_temp.r('Zzk Broken Row', 2)), 'spellcasting 2x2', 'an entry that is not a number gives none');

-- ── The character's own row ─────────────────────────────────────────────────
insert into public.character_classes (party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
select '13230000-0000-4000-8000-0000000000e1', 'Sorcerer', 3, true, id, 'system' from public.system_classes where class_name = 'Sorcerer' and ruleset = '2014';
update public.party_members set spell_slots_used = '{"spellcasting:1": 9, "spellcasting:2": "x"}', temporary_spell_slots = '{"1": 1, "oops": 2}'
 where id = '13230000-0000-4000-8000-0000000000e1';
create function pg_temp.seen() returns jsonb language sql as $$
  select public.spell_slots(pm) from public.party_members pm where pm.id = '13230000-0000-4000-8000-0000000000e1'
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"13230000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(pg_temp.seen(), '[
  {"level":1,"max":4,"used":4,"pool":"spellcasting","recovery":"long"},
  {"level":2,"max":2,"used":0,"pool":"spellcasting","recovery":"long"},
  {"level":1,"max":1,"used":0,"pool":"temporary","recovery":"none"}]'::jsonb,
  'a slot''s spent count is never more than it has, and a value nobody could count is none');

-- Bug caught: a pip marking the slot of another pool at the same level.
select is(public.set_spell_slot_used('13230000-0000-4000-8000-0000000000e1', 'temporary', 1, 1) -> 2 ->> 'used', '1', 'the owner marks a slot');
select is((select spell_slots_used ->> 'spellcasting:1' from public.party_members where id = '13230000-0000-4000-8000-0000000000e1'), '9',
  'and the other pool at that level is as it was');
select is((select public.set_spell_slot_used('13230000-0000-4000-8000-0000000000e1', 'spellcasting', 2, 5) -> 1 ->> 'used'), '2', 'never more than there are');
-- Bug caught: the number sent stored as it came, so the next class level's slot would arrive spent.
select is((select spell_slots_used ->> 'spellcasting:2' from public.party_members where id = '13230000-0000-4000-8000-0000000000e1'), '2',
  'and what is stored is what there is');
select throws_ok($$ select public.set_spell_slot_used('13230000-0000-4000-8000-0000000000e1', 'pact', 1, 1) $$,
  '22023', 'No level-1 spell slot pool exists', 'a pool the character does not have is refused');
-- Bug caught: the wizard's summary adding the levelled class beside its own row instead of replacing it.
select is((select (l -> 'before' -> 1 ->> 'max') || '>' || (l -> 'after' -> 1 ->> 'max') || ' of ' || jsonb_array_length(l -> 'after')
   from (select public.level_up_spell_slots('13230000-0000-4000-8000-0000000000e1', 4, 'system',
     (select id from public.system_classes where class_name = 'Sorcerer' and ruleset = '2014')) l) x),
  '2>3 of 2', 'a level-up shows the slots before and after it');

select set_config('request.jwt.claims', '{"sub":"13230000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.set_spell_slot_used('13230000-0000-4000-8000-0000000000e1', 'spellcasting', 2, 0) $$,
  '42501', 'Not authorized', 'a stranger cannot mark a character''s slots');
-- Bug caught: a made-up row handed to the computed field to learn another character's classes.
select is(public.spell_slots(jsonb_populate_record(null::public.party_members,
   '{"id":"13230000-0000-4000-8000-0000000000e1","spell_slots_used":{},"temporary_spell_slots":{}}')), '[]'::jsonb,
  'a row made up with another character''s id shows none of its slots');
select is(public.level_up_spell_slots('13230000-0000-4000-8000-0000000000e1', 1, 'system',
  (select id from public.system_classes where class_name = 'Wizard' and ruleset = '2014')) -> 'before', '[]'::jsonb,
  'nor does the level-up summary');
reset role;

select * from finish();
rollback;
