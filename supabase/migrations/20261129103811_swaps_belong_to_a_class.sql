-- A Tasha's swap belongs to one class (#1286).
--
-- The same conceptual key exists on several classes (`fighting_style` on the Fighter, the Paladin and the
-- Ranger), so an optional feature that said only which key it replaces was offered to every class holding it,
-- and a swap stored under the bare key replaced that feature in all of a character's classes. An optional
-- feature now names its class in `mechanics.replaces_class`, and `class_choices.feature_swaps` is keyed
-- `<class>:<conceptual key>` (`swapKey` in src/rules/features/characterFeatures.ts).
--
-- One Fact, One Place (CLAUDE.md): no table and no column. Both facts sit in the jsonb that already held the
-- swap. The class is not a copy of anything: until now it was written nowhere but a lowercase tag.
--
-- This moves the existing data into that shape, and nothing reads the old one afterwards.

-- 1. Every optional feature names its class. 20261005181020 tagged each with its class name in lower case; the
--    class's own spelling is taken from the official class of that name, else a custom class its owner can reach.
--    A feature whose tag matches no class keeps no class: the editor shows its key, and the DM picks the class.
update public.class_features f
   set mechanics = f.mechanics || jsonb_build_object('replaces_class', c.class_name)
  from (
    select f2.id,
           coalesce(
             (select sc.class_name from public.system_classes sc
               where lower(sc.class_name) = f2.tags[1]
                 and (f2.ruleset is null or sc.ruleset = f2.ruleset)
               order by sc.class_name limit 1),
             (select cc.class_name from public.custom_classes cc
               where lower(cc.class_name) = f2.tags[1]
                 and (cc.campaign_id = f2.campaign_id or cc.user_id = f2.user_id)
               order by cc.created_at, cc.id limit 1)
           ) as class_name
      from public.class_features f2
     where f2.mechanics ? 'replaces'
       and not f2.mechanics ? 'replaces_class'
  ) c
 where c.id = f.id
   and c.class_name is not null;

-- 2. Every swap a character took is keyed by its class: the class the replacement feature names. A swap whose
--    replacement names no class keeps its bare key; the sheet still lists it, so the player can undo it.
update public.party_members pm
   set class_choices = jsonb_set(
         pm.class_choices, '{feature_swaps}',
         (select jsonb_object_agg(
                   case when e.key like '%:%' or f.mechanics ->> 'replaces_class' is null then e.key
                        else (f.mechanics ->> 'replaces_class') || ':' || e.key end,
                   e.value)
            from jsonb_each(pm.class_choices -> 'feature_swaps') e
            left join public.class_features f
              on jsonb_typeof(e.value) = 'string'
             and f.id::text = e.value #>> '{}'))
 where jsonb_typeof(pm.class_choices -> 'feature_swaps') = 'object'
   and pm.class_choices -> 'feature_swaps' <> '{}'::jsonb
   and exists (select 1 from jsonb_object_keys(pm.class_choices -> 'feature_swaps') k where k not like '%:%');
