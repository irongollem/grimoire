begin;

create extension if not exists pgtap with schema extensions;
select plan(3);

-- #911 wave 6c (20261130231442): a character's rules raise its hit point maximum above the stored one, so its current hit points may stand above
-- the stored maximum too. Taking a level back takes what that level gave and leaves that part.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91106d00-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'hpmax-1@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
create function pg_temp.hero(p_id uuid, p_current integer) returns integer language plpgsql as $$
begin
  insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp) values
    (p_id, '91106d00-0000-4000-8000-000000000001', '91106d00-0000-4000-8000-000000000001', null, 'Hero', '2024', 20, p_current);
  insert into public.level_grants (party_member_id, source, level, record) values
    (p_id, 'start', 2, jsonb_build_object('class_name', 'Fighter',
       'class_definition_id', (select id::text from public.system_classes where ruleset = '2024' and class_name = 'Fighter'),
       'is_new_class', false, 'hp_gained', 8,
       'record', '{"choices":{},"abilityIncreases":{},"feats":[],"swaps":{}}'::jsonb, 'skills', '{}'::jsonb,
       'masteries', '{"added":[],"removed":[]}'::jsonb));
  insert into public.character_classes (party_member_id, class_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind)
  values (p_id, 'Fighter', 2, true, 0, (select id from public.system_classes where ruleset = '2024' and class_name = 'Fighter'), 'system');
  perform private.undo_top_level(p_id);
  return (select current_hp from public.party_members where id = p_id);
end;
$$;

-- Bug caught: a full-health dwarf (two levels, +2) dropping to the stored maximum.
select is(pg_temp.hero('91106d00-0000-4000-8000-0000000000e1', 22), 14, 'what the rules give above the stored maximum stays');
-- Bug caught: the undone level's hit points kept.
select is(pg_temp.hero('91106d00-0000-4000-8000-0000000000e2', 20), 12, 'what the level gave goes');
-- Bug caught: a wounded character losing hit points it did not have above the new maximum.
select is(pg_temp.hero('91106d00-0000-4000-8000-0000000000e3', 5), 5, 'a wounded character keeps its hit points');

select * from finish();
rollback;
