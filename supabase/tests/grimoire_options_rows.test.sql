-- #1296: Grimoire Options rows point at things that exist.
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

-- Bug caught: an alternative feature naming a feature key no official 2014 class has, so it is never offered.
select is_empty($$
  select o.source_record_key
    from public.class_features o
   where o.source_document_key = 'grimoire-options' and o.user_id is null and o.mechanics ? 'replaces'
     and not exists (select 1 from public.class_features f
                      where f.user_id is null and f.ruleset = '2014' and f.kind = 'feature'
                        and f.conceptual_key = o.mechanics->>'replaces'
                        and coalesce(f.source_document_key, '') <> 'grimoire-options')
$$, 'every alternative replaces a feature an official 2014 row has');

-- Bug caught: a feat or feature granting a misspelt spell id, which the sheet then shows as nothing.
select is_empty($$
  select o.source_record_key, g->>'spell_id'
    from public.class_features o, jsonb_array_elements(coalesce(o.mechanics->'grants'->'spells', '[]')) g
   where o.source_document_key = 'grimoire-options' and o.user_id is null
     and not exists (select 1 from public.library_spells s where s.id = g->>'spell_id')
$$, 'every spell a Grimoire Options row grants is a library spell');

select * from finish();
rollback;
