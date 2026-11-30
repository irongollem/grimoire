-- A class row carries the feature maps of its definition and subclass, as computed fields (#911 wave 2b).
--
-- What a character's classes grant (Jack of All Trades, Wild Shape) is read from the feature map of each class row's
-- definition and subclass. The client used to read every system class, custom class and custom subclass of the
-- edition to find those maps: three whole-table reads on every screen that shows the party, the dashboard and the
-- player's Hearth among them, which broke the performance budgets (+3 requests per cold start). Each class row now
-- answers with its own two maps, read in the same request as the row (`select("*, class_feature_map,
-- subclass_feature_map")`), exactly as `party_members` answers with `level` and `proficiency_bonus`.
--
-- One Fact, One Place: no table and no column. The maps live on their definitions (`system_classes.features`,
-- `custom_classes.features`, `custom_subclasses.features`) and are only read through here, never copied. The functions
-- run as the caller, so a definition the caller may not read answers null, as an unloaded definition did before.

create function public.class_feature_map(p_row public.character_classes)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case p_row.class_definition_kind
    when 'custom' then (select c.features from public.custom_classes c where c.id = p_row.class_definition_id)
    else (select s.features from public.system_classes s where s.id = p_row.class_definition_id)
  end
$$;

create function public.subclass_feature_map(p_row public.character_classes)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select cs.features from public.custom_subclasses cs where cs.id = p_row.subclass_definition_id
$$;

revoke execute on function public.class_feature_map(public.character_classes) from public, anon;
revoke execute on function public.subclass_feature_map(public.character_classes) from public, anon;
grant execute on function public.class_feature_map(public.character_classes) to authenticated, service_role;
grant execute on function public.subclass_feature_map(public.character_classes) to authenticated, service_role;
