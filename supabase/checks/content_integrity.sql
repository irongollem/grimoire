-- Content referential integrity — dangling shared-content references.
--
-- The shared library tables (library_monsters/library_spells/library_items/
-- library_species/library_backgrounds, since #1060 library_traps, since #1062 library_dressing) are referenced from user data by TEXT ids with no FK (slugs
-- can't FK a uuid column, and species refs deliberately hold either shape).
-- Twice now an id transition remapped most-but-not-all referrers and shipped
-- silently:
--   * #553 (20260722000002) missed discovered_monsters.library_monster_id (then
--     named srd_slug) → every discovered shared creature rendered "Unknown
--     creature" (fixed 20260724000004)
--   * the same transition's art remap needed its own follow-up (20260722000004)
--
-- This file returns ONE ROW PER VIOLATED CHECK (empty result = healthy). It is
-- executed against PRODUCTION by the supabase-migrations deploy workflow right
-- after `supabase db push` — a migration that strands references fails its own
-- deploy instead of waiting for a player report. pgTAP can't cover this class:
-- CI's local DB has no seeded/user data, so only a prod-data check is
-- non-vacuous.
--
-- Manual run: paste into the SQL editor, or
--   psql "$PROD_DB_URL" -f supabase/checks/content_integrity.sql
-- Adding a new text-id reference to shared content? Add its check here in the
-- same migration.
--
-- COVERAGE NOTE (#583). The referrer list below was derived by scanning every
-- text/jsonb column in `public` for values carrying a shared id, NOT by reading
-- the code. That scan found eight live referrers this file had always missed:
-- all five jsonb ones, entity_notes.entity_id, and the granted_spells
-- columns. Re-run the scan before any future id transition — it is the only way
-- to find references the compiler cannot see:
--
--   do $$ declare r record; n bigint; begin
--     create temp table if not exists _hits(tbl text, col text, n bigint);
--     for r in select c.table_name, c.column_name from information_schema.columns c
--       join information_schema.tables t
--         on t.table_schema = c.table_schema and t.table_name = c.table_name
--       where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
--         and c.data_type in ('text','character varying','jsonb','json','ARRAY')
--     loop
--       begin execute format('select count(*) from public.%I where %I::text like %L',
--         r.table_name, r.column_name, '%srd\_%') into n;
--       exception when others then n := -1; end;
--       if coalesce(n, 0) <> 0 then insert into _hits values (r.table_name, r.column_name, n); end if;
--     end loop;
--   end $$;
--   select * from _hits order by n desc;
--
-- (Shared ids still carry the legacy `srd_` prefix — #583 renamed the tables but
-- deliberately left row ids alone, so that pattern is still the right probe.)
--
-- One referrer is deliberately NOT checked: notes.content holds ids inside
-- user-written prose. A migration cannot safely rewrite it, so a check on it
-- could only ever report a violation nobody is able to act on.
--
-- Own-row uuid references are out of scope here, and that is on purpose (#999
-- 3.4.10): `items.spell_ids`, `loot_tables.monster_ids`,
-- `campaigns.excluded_monster_ids` and the uuid half of `encounters.item_ids`
-- point at the DM's own rows, not at shared content, so no id transition of the
-- library can strand them. An array element cannot be a foreign key, so deleting
-- a DM's spell, monster or item leaves a dangling element there; every reader
-- skips an id it cannot resolve, and an ordinary deletion must not fail a deploy.

select check_name, cnt from (
  -- ---- monsters -----------------------------------------------------------
  select 'discovered_monsters.library_monster_id -> library_monsters' as check_name,
    (select count(*) from discovered_monsters d where d.library_monster_id is not null
       and not exists (select 1 from library_monsters s where s.id = d.library_monster_id)) as cnt
  union all select 'campaign_peoples.library_monster_id -> library_monsters',
    (select count(*) from campaign_peoples p where p.library_monster_id is not null
       and not exists (select 1 from library_monsters s where s.id = p.library_monster_id))
  union all select 'campaign_species_forms.library_monster_id -> library_monsters',
    (select count(*) from campaign_species_forms f where f.library_monster_id is not null
       and not exists (select 1 from library_monsters s where s.id = f.library_monster_id))
  union all select 'campaign_species_yields.library_item_id -> library_items',
    (select count(*) from campaign_species_yields y where y.library_item_id is not null
       and not exists (select 1 from library_items s where s.id = y.library_item_id))
  union all select 'campaign_peoples.library_species_id -> library_species',
    (select count(*) from campaign_peoples p where p.library_species_id is not null
       and not exists (select 1 from library_species s where s.id = p.library_species_id))
  union all select 'pinned_forms.library_monster_id -> library_monsters',
    (select count(*) from pinned_forms p where p.library_monster_id is not null
       and not exists (select 1 from library_monsters s where s.id = p.library_monster_id))
  union all select 'companions.source_monster_id (slug) -> library_monsters',
    (select count(*) from companions c where c.source_monster_id is not null
       and c.source_monster_id !~ '^[0-9a-f]{8}-'
       and not exists (select 1 from library_monsters s where s.id = c.source_monster_id))
  union all select 'library_art_overrides.entry_id (monster) -> library_monsters',
    (select count(*) from library_art_overrides a
       where a.kind = 'monster' and not exists (select 1 from library_monsters s where s.id = a.entry_id))

  -- ---- spells -------------------------------------------------------------
  union all select 'library_art_overrides.entry_id (spell) -> library_spells',
    (select count(*) from library_art_overrides a
       where a.kind = 'spell' and not exists (select 1 from library_spells s where s.id = a.entry_id))
  union all select 'character_spells.spell_id (slug) -> library_spells',
    (select count(*) from character_spells cs where cs.spell_id !~ '^[0-9a-f]{8}-'
       and not exists (select 1 from library_spells s where s.id = cs.spell_id))
  union all select 'spell_cast_records.spell_id (slug) -> library_spells',
    (select count(*) from spell_cast_records r where r.spell_id !~ '^[0-9a-f]{8}-'
       and not exists (select 1 from library_spells s where s.id = r.spell_id))

  -- ---- species ------------------------------------------------------------
  union all select 'party_members.species_id (slug) -> library_species',
    (select count(*) from party_members pm where pm.species_id is not null and pm.species_id !~ '^[0-9a-f]{8}-'
       and not exists (select 1 from library_species s where s.id = pm.species_id))
  union all select 'party_members.species_id (uuid) -> species',
    (select count(*) from party_members pm where pm.species_id ~ '^[0-9a-f]{8}-'
       and not exists (select 1 from species s where s.id::text = pm.species_id))
  union all select 'party_members.disguise_species_id (any) -> species/library',
    (select count(*) from party_members pm where pm.disguise_species_id is not null
       and not exists (select 1 from species s where s.id::text = pm.disguise_species_id)
       and not exists (select 1 from library_species ls where ls.id = pm.disguise_species_id))
  union all select 'campaigns.disabled_species_ids (elements) -> species/library',
    (select count(*) from campaigns c, unnest(c.disabled_species_ids) as el
       where not exists (select 1 from species s where s.id::text = el)
         and not exists (select 1 from library_species ls where ls.id = el))

  -- ---- backgrounds --------------------------------------------------------
  -- Same split as species: a slug is a library row, a uuid is a custom row (the
  -- FK that used to guard it went with the move to text ids, #973).
  union all select 'party_members.background_id (slug) -> library_backgrounds',
    (select count(*) from party_members pm where pm.background_id is not null and pm.background_id !~ '^[0-9a-f]{8}-'
       and not exists (select 1 from library_backgrounds b where b.id = pm.background_id))
  union all select 'party_members.background_id (uuid) -> backgrounds',
    (select count(*) from party_members pm where pm.background_id ~ '^[0-9a-f]{8}-'
       and not exists (select 1 from backgrounds b where b.id::text = pm.background_id))

  -- ---- items --------------------------------------------------------------
  -- An encounter's loot holds a library item by its text id or one of the DM's
  -- own items by uuid (#999 3.4.10). Only the library half is shared content;
  -- an own item the DM deleted leaves a uuid behind that readers skip, and an
  -- ordinary deletion must never fail a deploy. Anything not shaped like a uuid,
  -- in either case, is a library id.
  -- An element may be a held item, `entry@base` (#1359): the entry half is judged as an id was before, and the base half is
  -- always a library item.
  union all select 'encounters.item_ids (library elements) -> library_items',
    (select count(*) from encounters e, unnest(e.item_ids) as el
       where split_part(el, '@', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         and not exists (select 1 from library_items li where li.id = split_part(el, '@', 1)))
  union all select 'encounters.item_ids (base of entry@base) -> library_items',
    (select count(*) from encounters e, unnest(e.item_ids) as el
       where position('@' in el) > 0
         and not exists (select 1 from library_items li where li.id = split_part(el, '@', 2)))
  -- #1060: library traps sit in their own array beside trap_ids, so every
  -- element is a library id. A trigger checks them on write; this catches a
  -- library trap deleted or re-keyed afterwards, which no array can refuse.
  union all select 'encounters.library_trap_ids -> library_traps',
    (select count(*) from encounters e, unnest(e.library_trap_ids) as el
       where not exists (select 1 from library_traps lt where lt.id = el))

  -- ---- jsonb referrers ----------------------------------------------------
  -- These carry shared ids inside documents rather than columns, so no schema
  -- introspection reveals them and no FK can guard them. Every one was already
  -- populated in production and unchecked here until #583.
  -- #1062: a Cartographer map's dressing layer is a record of placement uuid ->
  -- { prop_id, ... }. A missing prop still draws (a 1x1 placeholder) but at
  -- the wrong size, so a re-keyed or deleted library prop is caught here.
  union all select 'dungeon_maps.layers.dressing{}.prop_id -> library_dressing',
    (select count(*) from dungeon_maps dm
       cross join lateral jsonb_each(
         case when jsonb_typeof(dm.layers -> 'dressing') = 'object' then dm.layers -> 'dressing' else '{}'::jsonb end) as pl
       where not exists (select 1 from library_dressing d where d.id = pl.value->>'prop_id'))
  union all select 'party_members.wildshape_state.monster_id -> library/monsters',
    (select count(*) from party_members pm
       where pm.wildshape_state is not null and pm.wildshape_state->>'monster_id' is not null
         and not exists (select 1 from library_monsters s where s.id = pm.wildshape_state->>'monster_id')
         and not exists (select 1 from monsters m where m.id::text = pm.wildshape_state->>'monster_id'))
  union all select 'party_members.class_choices.wild_shape_known_forms[] -> library/monsters',
    (select count(*) from party_members pm
       cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(pm.class_choices -> 'wild_shape_known_forms') = 'array'
              then pm.class_choices -> 'wild_shape_known_forms' else '[]'::jsonb end) as el
       where not exists (select 1 from library_monsters s where s.id = el)
         and not exists (select 1 from monsters m where m.id::text = el))
  union all select 'encounters.combatants[].monster_id -> library_monsters',
    (select count(*) from encounters e
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(e.combatants) = 'array' then e.combatants else '[]'::jsonb end) as c
       where c->>'monster_id' is not null
         and c->>'monster_id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_monsters s where s.id = c->>'monster_id'))
  union all select 'encounter_state.combatants_live[].monster_id -> library_monsters',
    (select count(*) from encounter_state es
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(es.combatants_live) = 'array' then es.combatants_live else '[]'::jsonb end) as c
       where c->>'monster_id' is not null
         and c->>'monster_id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_monsters s where s.id = c->>'monster_id'))
  -- A `spawn_combatants` round trigger: three levels down, and it summons the
  -- monster mid-fight, so a stranded id here is a broken encounter, not a
  -- cosmetic one.
  union all select 'encounters.events[].actions[].spawns[].monster_id -> library_monsters',
    (select count(*) from encounters e
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(e.events) = 'array' then e.events else '[]'::jsonb end) as ev
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(ev->'actions') = 'array' then ev->'actions' else '[]'::jsonb end) as act
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(act->'spawns') = 'array' then act->'spawns' else '[]'::jsonb end) as sp
       where sp->>'monster_id' is not null
         and sp->>'monster_id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_monsters s where s.id = sp->>'monster_id'))
  union all select 'spell_cast_records.concentration_state.spell_id -> library_spells',
    (select count(*) from spell_cast_records r
       where r.concentration_state->>'spell_id' is not null
         and r.concentration_state->>'spell_id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_spells s where s.id = r.concentration_state->>'spell_id'))
  union all select 'party_members.concentration.spell_id -> library_spells',
    (select count(*) from party_members pm
       where pm.concentration->>'spell_id' is not null
         and pm.concentration->>'spell_id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_spells s where s.id = pm.concentration->>'spell_id'))

  -- granted_spells is a jsonb array of {spell_id, ...} objects on three
  -- separate tables, all three feeding the level-up spell picker. The string
  -- fallback covers any legacy element stored as a bare id.
  -- #1296: an official alternative class feature names the feature it replaces by conceptual_key; a key no official
  -- row of that edition has means the option is never offered.
  union all select 'class_features.mechanics.replaces (official) -> class_features.conceptual_key',
    (select count(*) from class_features o
       where o.user_id is null and o.mechanics ? 'replaces'
         and not exists (select 1 from class_features f
                          where f.user_id is null and f.kind = 'feature' and f.ruleset is not distinct from o.ruleset
                            and f.conceptual_key = o.mechanics->>'replaces' and not (f.mechanics ? 'replaces')))
  union all select 'class_features.mechanics.grants.spells[].spell_id -> library_spells',
    (select count(*) from class_features f
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(f.mechanics #> '{grants,spells}') = 'array' then f.mechanics #> '{grants,spells}' else '[]'::jsonb end) as g
       where g->>'spell_id' is not null and g->>'spell_id' !~ '^[0-9a-f]{8}-'
         -- Migrations alone create the official rows (20261214230015, #1438) before any SRD spell is imported, as with
         -- the backgrounds below: check an official row's grants once the SRD spells are installed. Own rows always.
         and (f.user_id is not null
              or exists (select 1 from library_spells where source_document_key in ('srd-2014', 'srd-2024')))
         and not exists (select 1 from library_spells s where s.id = g->>'spell_id'))
  union all select 'custom_subclasses.granted_spells[].spell_id -> library_spells',
    (select count(*) from custom_subclasses cs
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(cs.granted_spells) = 'array' then cs.granted_spells else '[]'::jsonb end) as g
       cross join lateral (select coalesce(g->>'spell_id',
         case when jsonb_typeof(g) = 'string' then g#>>'{}' end) as sid) x
       where x.sid is not null and x.sid !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_spells s where s.id = x.sid))

  -- ---- notes --------------------------------------------------------------
  -- entity_notes.entity_id is polymorphic: a uuid for user-owned entities, a
  -- shared library id when the note hangs off shared content. `entity_type` on
  -- the same row says which, and it MUST be honoured here. Shared ids are text
  -- slugs across every library table (`srd_longsword`, `srd_elf` — stableSrdId
  -- mints them for items and species too, and #553 re-keyed monsters only), so
  -- a check that resolved every non-uuid id against library_monsters/spells
  -- alone would count a perfectly good note on a shared item as dangling and
  -- fail the production deploy of whatever migration happened to be in flight.
  -- Only `monster` is shared-library-backed today (PlayerBestiaryView and
  -- EncounterCombatantLightbox); the `spell` clause is there so the guard
  -- already covers that surface if notes are ever added to it.
  union all select 'entity_notes.entity_id (monster slug) -> library_monsters',
    (select count(*) from entity_notes en
       where en.entity_type = 'monster'
         and en.entity_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_monsters s where s.id = en.entity_id))
  union all select 'entity_notes.entity_id (spell slug) -> library_spells',
    (select count(*) from entity_notes en
       where en.entity_type = 'spell'
         and en.entity_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_spells s where s.id = en.entity_id))
  -- ---- roll tables (#1212) -------------------------------------------------
  -- An entry may name the creature or item it is ({kind, id}), so a question
  -- sent from the table shows its picture and a picked creature can become a pet.
  -- A library id that strands here loses the picture and the pet's source.
  -- A table inside an entry's text (#1449) is `{{table:<id>}}`: a campaign table's uuid or a library table's text id.
  union all select 'roll_tables.entries[].label {{table:…}} -> library_roll_tables',
    (select count(*) from roll_tables rt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(rt.entries) = 'array' then rt.entries else '[]'::jsonb end) as e
       cross join lateral regexp_matches(e->>'label', '\{\{table:([A-Za-z0-9_-]+)\}\}', 'g') as m
       where m[1] !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = m[1]))
  union all select 'library_roll_tables.entries[].label {{table:…}} -> library_roll_tables',
    (select count(*) from library_roll_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       cross join lateral regexp_matches(e->>'label', '\{\{table:([A-Za-z0-9_-]+)\}\}', 'g') as m
       where not exists (select 1 from library_roll_tables s where s.id = m[1]))
  -- A roll table entry's creature link (`ref`, #1212; the Grimoire Tables wilderness entries carry one, #1449) is a campaign
  -- monster's uuid or a library monster's text id. A library table's ref is always a library id (the campaign copies are
  -- checked below, `roll_tables.entries[].ref (monster)`). A text id that stops resolving loses the entry's picture and stat
  -- block without a sound.
  union all select 'library_roll_tables.entries[].ref (monster) -> library_monsters',
    (select count(*) from library_roll_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       where e->'ref'->>'kind' = 'monster'
         -- Migrations alone create the Grimoire Tables (20261216095333) before any book of monsters is imported, as with the
         -- official spell grants above: a migrations-only database (CI) would count every link as dangling. Check them once
         -- the SRD 2024 monsters, which most links name, are installed; production always has them.
         and exists (select 1 from library_monsters where source_document_key = 'srd-2024')
         and not exists (select 1 from library_monsters s where s.id = e->'ref'->>'id'))
  -- A shop kind's entry stocks real items by `stock` (#1449 round 4b): the `library_items.conceptual_key`s its draft marked. The
  -- key is a concept every edition and book shares, so it resolves in any enabled book; a key that stops existing leaves a
  -- rolled shop with fewer wares and no sound.
  union all select 'library_roll_tables.entries[].stock -> library_items.conceptual_key',
    (select count(*) from library_roll_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(e->'stock') = 'array' then e->'stock' else '[]'::jsonb end) as k(key)
       -- Most stock keys are Grimoire's own bundled goods, which no migration installs: checked once that book is there,
       -- for the same reason as the creature links above.
       where exists (select 1 from library_items where source_document_key = 'grimoire-bundled')
         and not exists (select 1 from library_items i where i.conceptual_key = k.key))
  -- ---- name cultures (#1449) ----------------------------------------------
  -- A place, faction or species pins a culture by `name_culture_id`: a uuid is a campaign roll table, anything else a
  -- library table's text id. No FK can hold the mixed kinds, so a pin that stops resolving falls to the default
  -- culture silently; this is the only thing that notices.
  union all select 'locations.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from locations x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'locations.name_culture_id (uuid) -> roll_tables',
    (select count(*) from locations x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'factions.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from factions x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'factions.name_culture_id (uuid) -> roll_tables',
    (select count(*) from factions x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'species.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from species x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'species.name_culture_id (uuid) -> roll_tables',
    (select count(*) from species x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'library_species.name_culture_id -> library_roll_tables',
    (select count(*) from library_species x
       where x.name_culture_id is not null
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  -- A culture's every entry names its slot and its concept; the engine draws parts by slot.
  union all select 'library_roll_tables (name culture) entries without slot or concept',
    (select count(*) from library_roll_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       where lt.name_patterns is not null
         and (e->>'slot' is distinct from 'start' and e->>'slot' is distinct from 'end'
              or coalesce(e->>'concept', '') = ''))
  union all select 'roll_tables.entries[].ref (monster) -> library_monsters',
    (select count(*) from roll_tables rt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(rt.entries) = 'array' then rt.entries else '[]'::jsonb end) as e
       where e->'ref'->>'kind' = 'monster'
         and e->'ref'->>'id' !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_monsters s where s.id = e->'ref'->>'id'))
  union all select 'roll_tables.entries[].ref (item) -> library_items',
    (select count(*) from roll_tables rt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(rt.entries) = 'array' then rt.entries else '[]'::jsonb end) as e
       where e->'ref'->>'kind' = 'item'
         and split_part(e->'ref'->>'id', '@', 1) !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_items s where s.id = split_part(e->'ref'->>'id', '@', 1)))
  union all select 'roll_tables.entries[].ref (base of entry@base) -> library_items',
    (select count(*) from roll_tables rt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(rt.entries) = 'array' then rt.entries else '[]'::jsonb end) as e
       where e->'ref'->>'kind' = 'item'
         and position('@' in e->'ref'->>'id') > 0
         and not exists (select 1 from library_items s where s.id = split_part(e->'ref'->>'id', '@', 2)))

  -- ---- items on bases (#1359) -----------------------------------------------
  -- Every base an entry lists is a library item. A trigger judges the list on write (private.validate_item_bases); this
  -- catches a base deleted or re-keyed afterwards, which a jsonb list cannot refuse.
  union all select 'items.bases[].item -> library_items',
    (select count(*) from items i
       cross join lateral jsonb_array_elements(i.bases -> 'items') as b
       where i.bases is not null
         and not exists (select 1 from library_items li where li.id = b->>'item'))
  union all select 'library_items.bases[].item -> library_items',
    (select count(*) from library_items l
       cross join lateral jsonb_array_elements(l.bases -> 'items') as b
       where l.bases is not null
         and not exists (select 1 from library_items li where li.id = b->>'item'))
  -- A base chosen on a row (`base_library_item_id` on party_inventory, npc_inventory, store_items, loot_placements,
  -- crafting_recipe_outputs, crafting_recipe_ingredients and campaign_species_yields) is a foreign key to library_items,
  -- so it needs no check here.
  --
  -- Id lists in jsonb hold the same `entry@base` string as the arrays above. These three were never checked for the library
  -- half of an entry, so only a held reference (one with a base) is judged: both halves must exist.
  union all select 'loot_tables.entries[].item_id (entry@base) -> library_items',
    (select count(*) from loot_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       where position('@' in coalesce(e->>'item_id', '')) > 0
         and ((split_part(e->>'item_id', '@', 1) !~ '^[0-9a-f]{8}-'
               and not exists (select 1 from library_items li where li.id = split_part(e->>'item_id', '@', 1)))
              or not exists (select 1 from library_items li where li.id = split_part(e->>'item_id', '@', 2))))
  union all select 'downtime_outcomes.reward_id (item entry@base) -> library_items',
    (select count(*) from downtime_outcomes o
       where o.reward_type = 'item' and position('@' in o.reward_id) > 0
         and ((split_part(o.reward_id, '@', 1) !~ '^[0-9a-f]{8}-'
               and not exists (select 1 from library_items li where li.id = split_part(o.reward_id, '@', 1)))
              or not exists (select 1 from library_items li where li.id = split_part(o.reward_id, '@', 2))))
  union all select 'downtime_deck_backs.reward_id (item entry@base) -> library_items',
    (select count(*) from downtime_deck_backs d
       where d.reward_type = 'item' and position('@' in d.reward_id) > 0
         and ((split_part(d.reward_id, '@', 1) !~ '^[0-9a-f]{8}-'
               and not exists (select 1 from library_items li where li.id = split_part(d.reward_id, '@', 1)))
              or not exists (select 1 from library_items li where li.id = split_part(d.reward_id, '@', 2))))
  union all select 'table_questions.options[].ref (item entry@base) -> library_items',
    (select count(*) from table_questions q
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(q.options) = 'array' then q.options else '[]'::jsonb end) as o
       where o->'ref'->>'kind' = 'item' and position('@' in o->'ref'->>'id') > 0
         and ((split_part(o->'ref'->>'id', '@', 1) !~ '^[0-9a-f]{8}-'
               and not exists (select 1 from library_items li where li.id = split_part(o->'ref'->>'id', '@', 1)))
              or not exists (select 1 from library_items li where li.id = split_part(o->'ref'->>'id', '@', 2))))
  union all select 'background equipment, pending grants and pack contents -> library_items',
    (select count(*) from (
       select equipment_grants #> '{a,items}' as entries from backgrounds
       union all select equipment_grants #> '{b,items}' from backgrounds
       -- Migrations alone create Grimoire backgrounds before any items have been seeded.
       -- Check their grants once the bundled catalogue is installed.
       union all select choice->'items' from library_backgrounds b
         cross join lateral (values (b.equipment_grants->'a'), (b.equipment_grants->'b')) as loadouts(choice)
         where exists (select 1 from library_items where source_document_key = 'grimoire-bundled')
       union all select class_choices #> '{starting_grants,background_items}' from party_members
       union all select bundle_items from library_items
       union all select bundle_items from items
     ) as grants
     cross join lateral jsonb_array_elements(case when jsonb_typeof(entries) = 'array' then entries else '[]' end) e
     where not exists (select 1 from library_items li where li.id = e->>'library_item_id'))
) checks
where cnt > 0
order by cnt desc;
