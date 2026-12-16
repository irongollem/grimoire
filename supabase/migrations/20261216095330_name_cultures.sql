-- Name cultures (#1449, frame 12 of the analog generators board): a culture is a roll table, and a place, faction or
-- species points at one.
--
-- One Fact, One Place:
--   1. Where does this fact live today? Nowhere. The NPC card's names come from the AI; no table, column or file says
--      "this is how a Highcairn name is built" or "this place speaks Coastal". The parts of a name (a start such as
--      `gull`, an end such as `wick`, each with the concept it means) are exactly what a roll table's entries already
--      are: a label, a weight, an owner, a campaign, a library twin, copy-on-use, backup, sharing.
--   2. Why can no existing table hold it? One can, so no table is added. A culture IS a roll table: it is marked by
--      `name_patterns` (which name shapes it builds) beside the entries, and its entries carry `slot` ('start' | 'end')
--      and `concept` in the same jsonb as `label` and `weight`. Which culture a place or faction pins, or a species
--      uses, is one fact about the row it describes, so it is one column on that row (`name_culture_id`), not a join
--      table: each of the four has at most one.
--   3. What does it replace? Nothing. The NPC card's AI route for names is a different route and stays.
--
-- `name_culture_id` is text because the two kinds of table it can name have different id types: a uuid names the
-- campaign's own `roll_tables` row, anything else names a `library_roll_tables` id (the same convention as a
-- `{{table:<id>}}` token). No FK is possible across the two; `supabase/checks/content_integrity.sql` holds the
-- reference instead, and a campaign copy remaps a uuid pin to the cloned table.
--
-- No policy, grant or trigger changes. No new table, so there is nothing to grant; the columns sit on rows that
-- already have their policies, and none of those is column-aware: `locations`, `factions` and `species` let a DM
-- (or the row's owner) update the row, `library_species` and `library_roll_tables` only an admin, so a DM can set
-- the pin on a place, a faction and their own species, and only an admin can set one on a library species.
-- `updated_at` triggers already exist on all six tables.

-- ── The culture marker ───────────────────────────────────────────────────────────────────────────────────────────
alter table public.roll_tables add column name_patterns text[];
alter table public.library_roll_tables add column name_patterns text[];

-- A culture is rolled by weights and its parts are drawn by slot, never by a die; so it has none.
alter table public.roll_tables add constraint roll_tables_name_patterns_check check (
  name_patterns is null
  or (
    cardinality(name_patterns) >= 1
    and name_patterns <@ array['family', 'given_short', 'given_compound', 'given_family',
                               'compound_given_family', 'compound_given_house']::text[]
    and dice is null
  )
);
alter table public.library_roll_tables add constraint library_roll_tables_name_patterns_check check (
  name_patterns is null
  or (
    cardinality(name_patterns) >= 1
    and name_patterns <@ array['family', 'given_short', 'given_compound', 'given_family',
                               'compound_given_family', 'compound_given_house']::text[]
    and dice is null
  )
);

comment on column public.roll_tables.name_patterns is
  'Null: an ordinary table. Non-null: a name culture, listing the name shapes it builds (family, given_short, given_compound, given_family, compound_given_family, compound_given_house). A culture has no die; its entries carry slot (start or end) and concept beside label and weight, and a part in both lists is two entries.';
comment on column public.library_roll_tables.name_patterns is
  'Null: an ordinary table. Non-null: a name culture, listing the name shapes it builds (family, given_short, given_compound, given_family, compound_given_family, compound_given_house). A culture has no die; its entries carry slot (start or end) and concept beside label and weight, and a part in both lists is two entries.';

-- ── The pins ─────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.locations add column name_culture_id text;
alter table public.factions add column name_culture_id text;
alter table public.species add column name_culture_id text;
alter table public.library_species add column name_culture_id text;

comment on column public.locations.name_culture_id is
  'The name culture this place pins, for the names of the people and places made here (a place without one inherits its parent''s). A uuid is a roll_tables row of the campaign, anything else a library_roll_tables id.';
comment on column public.factions.name_culture_id is
  'The name culture this faction pins, for the names of its people. A uuid is a roll_tables row of the campaign, anything else a library_roll_tables id.';
comment on column public.species.name_culture_id is
  'The name culture a member of this species is named from. A uuid is a roll_tables row of the campaign, anything else a library_roll_tables id.';
comment on column public.library_species.name_culture_id is
  'The name culture a member of this species is named from, a library_roll_tables id.';

-- ── The book the library cultures live in ────────────────────────────────────────────────────────────────────────
-- Opt-in per campaign through campaign_enabled_sources like the other Grimoire books, so it is not added to
-- enable_default_sources(). The Dungeon Craft books picker lists every source with a library_roll_tables row.
insert into public.content_sources (key, title, publisher, license_keys, copyright_notice, is_redistributable, is_metadata_curated, sort_order)
values (
  'grimoire-names',
  'Grimoire Names',
  'Dungeon Grimoire',
  '{}',
  'Original writing for Dungeon Grimoire, drafted with AI help and revised by hand over time. No names are taken from another generator, book or setting.',
  true,
  true,
  111
)
on conflict (key) do nothing;

-- ── The player projections ─────────────────────────────────────────────────────────────────────────────────────
-- `get_player_visible_locations` and `get_player_visible_factions` return `setof` their table and name every column by
-- position, so a column added to the table fails them ("structure of query does not match function result type")
-- until they list it. The pin is a DM setting for naming people, nothing a player reads: it goes out as null, like
-- `audio_theme` and `notes`. Bodies are the ones in force (supabase/schema), with that one line added.

create or replace function public.get_player_visible_locations(p_campaign_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.locations
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$


declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM plays one character, in that character's campaign; reader_of refuses a non-DM that names one, and a character
  -- of another campaign. Anyone else reads as their own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
  select
    l.id,
    l.user_id,
    l.campaign_id,
    l.parent_id,
    l.name,
    l.location_type,
    case when l.is_description_shared then private.withhold_secret_blocks(l.description) else null::text end,
    null::text,                                                               -- notes (DM-only)
    l.tags,
    l.image_url,
    l.created_at,
    l.updated_at,
    case when l.is_map_shared then l.map_url else null::text end,
    coalesce((
      select jsonb_agg(pin)
      from jsonb_array_elements(coalesce(l.map_pins, '[]'::jsonb)) pin
      where coalesce((pin->>'visible_to_players')::boolean, false)
    ), '[]'::jsonb),
    l.is_map_shared,
    l.player_summary,
    l.is_description_shared,
    l.is_npcs_shared,
    l.is_inventory_shared,
    l.npc_owner_id,
    l.related_location_ids,
    l.source_map_id,
    l.grid_calibration,
    l.is_battle_map,
    l.era_start,
    l.era_end,
    null::text,                                                               -- audio_theme (DM-only)
    l.ai_provenance,
    l.setting_source,
    l.sort_order,
    null::integer,                                                            -- map_published_rev (DM tooling)
    case when l.is_map_shared then l.map_layer_url else null::text end,
    case when l.is_map_shared then l.map_layer_calibration else null::jsonb end,
    case when l.is_map_shared then l.plan_size else null::jsonb end,
    null::text,                                                               -- demo_source (#912): a quota marker, nothing for players
    l.is_level,                                                               -- which nested sites are floors: structure, like parent_id
    case when l.is_map_shared then l.map_scale else null::jsonb end,          -- map_scale (#932): travels with the map
    case when l.is_map_shared then l.map_live else null::jsonb end,           -- map_live (#1073): the live layer's snapshot, likewise
    case when l.is_map_shared then l.map_layer_stand_url else null::text end,      -- map_layer_stand_url (#1073): the Drawing's standing layer
    case when l.is_map_shared then l.map_layer_stand_live_url else null::text end, -- map_layer_stand_live_url (#1073): the same, less what sways
    l.climate,                                                                -- climate (#1086): the weather a player sees comes from it
    l.terrain,                                                                -- terrain (#1086): which weather hazards apply there
    null::jsonb,                                                              -- map_motion (#1125): a moving map plays only on the DM's own device
    l.book_nook_id,                                                            -- book_nook_id (#1142): the picture a visible place shows
    l.audience,                                           -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[],                                         -- audience_members: the other characters' ids are not the reader's to see
    null::text                                            -- name_culture_id (#1449): a DM setting for naming people
  from locations l
  where l.campaign_id is not null
    and (p_campaign_id is null or l.campaign_id = p_campaign_id)
    and (p_location_id is null or l.id = p_location_id)
    and (v_play_campaign is null or l.campaign_id = v_play_campaign)
    and exists (
      select 1 from campaign_members cm
      where cm.user_id = (select auth.uid())
        and cm.campaign_id = l.campaign_id
    )
    and (
      private.in_audience(l.audience, l.audience_members, coalesce(v_play_as, private.reader_of(l.campaign_id)))
      -- A battle map the audience does not list is readable by id only while a fight (or the party exploring it on the
      -- Table screen) is on that place, never on the map flag alone.
      or (p_location_id is not null and l.is_map_shared = true and private.place_is_live(l.id))
    );
end;
$$;

create or replace function public.get_player_visible_factions(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.factions
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$
declare
  v_reader uuid := private.reader_of(p_campaign_id, p_play_as_member_id);
begin
  return query
  select
    f.id,
    f.user_id,
    f.name,
    f.faction_type,
    private.withhold_secret_blocks(f.description),
    f.emblem_url,
    f.alignment,
    f.tags,
    f.created_at,
    f.updated_at,
    f.campaign_id,
    f.ai_provenance,
    f.setting_source,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    f.party_standing,
    f.descent,                           -- #1083: how the house reckons its own
    ''::text,                            -- succession_note (#1083): the DM's
    case                                 -- seat_location_id: only a seat the reader can already see
      when exists (
        select 1 from locations l
         where l.id = f.seat_location_id
           and private.in_audience(l.audience, l.audience_members, v_reader)
      ) then f.seat_location_id
      else null::uuid
    end,
    f.audience,                                           -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[],                                         -- audience_members: the other characters' ids are not the reader's to see
    null::text                                            -- name_culture_id (#1449): a DM setting for naming people
  from factions f
  where f.campaign_id = p_campaign_id
    and private.faction_shown_to(f.id, v_reader);
end;
$$;
