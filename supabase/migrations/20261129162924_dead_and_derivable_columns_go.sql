-- Three columns nothing needs, and two snapshots said to be snapshots (#1292, first PR).
--
-- One Fact, One Place (CLAUDE.md): "a table nothing reads is deleted, not kept in case. The same holds for a column."
--   * campaigns.optional_rules: no function reads it and the app only declares it in its types. The optional rules
--     a campaign plays are `campaign_rules` rows.
--   * notes.is_player_visible: no filter uses it. Who sees a note is `player_visible_to` (get_player_visible_notes
--     filters on that alone), so a second, unenforced visibility flag beside it could only mislead.
--   * puzzle_rooms.is_shared: "the player list is not empty", stored beside the list and written in step with it by
--     the client (PuzzleRevealControl). Derivable, so it goes; a player only ever receives a puzzle shared with them.
-- The two player read functions return `setof` their table, so they are restated without the dropped column.

alter table public.campaigns drop column optional_rules;
alter table public.notes drop column is_player_visible;
alter table public.puzzle_rooms drop column is_shared;

CREATE OR REPLACE FUNCTION public.get_player_visible_notes(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF notes
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select
    n.id,
    n.user_id,
    n.title,
    private.withhold_secret_blocks(n.content),
    n.tags,
    n.is_pinned,
    n.created_at,
    n.updated_at,
    n.campaign_id,
    n.player_visible_to,
    n.session_start_year,
    n.session_start_month,
    n.session_start_day,
    n.session_end_year,
    n.session_end_month,
    n.session_end_day,
    n.session_real_date,
    n.linked_calendar_event_id,
    n.sort_order,
    n.ai_provenance,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    n.session_id,
    -- The reading (below): a player hears a note they may read, so they are told it has one.
    n.reading_hash,
    n.reading_voice,
    n.reading_chars,
    n.reading_at,
    n.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from notes n
  where n.campaign_id = p_campaign_id
    and (
      exists (
        select 1 from campaign_members cm
         where cm.campaign_id = n.campaign_id
           and cm.user_id = (select auth.uid())
           and cm.party_member_id = any (n.player_visible_to)
      )
      or (
        private.is_campaign_dm(n.campaign_id)
        and case
          when p_preview_member_id is not null then p_preview_member_id = any (n.player_visible_to)
          else array_length(n.player_visible_to, 1) is not null
        end
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_puzzles(p_campaign_id uuid DEFAULT NULL::uuid, p_puzzle_id uuid DEFAULT NULL::uuid, p_preview_party_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF puzzle_rooms
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_preview_party_member_id is not null and not exists (
    select 1
    from public.party_members pm
    where pm.id = p_preview_party_member_id
      and (p_campaign_id is null or pm.campaign_id = p_campaign_id)
      and coalesce(private.is_campaign_dm(pm.campaign_id), false)
  ) then
    raise exception 'Preview audience is not available to this DM';
  end if;

  return query select
    p.id,
    p.user_id,
    p.name,
    p.puzzle_type,
    p.difficulty,
    private.withhold_secret_blocks(p.description),   -- player-facing "The Room" setup
    null::text,                          -- solution (DM-only)
    -- hints: keep only the entries the DM has revealed via shared_hints
    coalesce((
      select jsonb_agg(h order by (h->>'order')::int)
      from jsonb_array_elements(coalesce(p.hints, '[]'::jsonb)) h
      where (h->>'order')::int = any (coalesce(p.shared_hints, array[]::int[]))
    ), '[]'::jsonb),
    p.skill_checks,                      -- skill + DC are shown to players
    null::text,                          -- success_outcome (DM-only)
    null::text,                          -- failure_consequence (DM-only)
    p.image_url,
    p.image_focal_point,
    p.tags,
    null::text,                          -- notes (DM-only)
    p.created_at,
    p.updated_at,
    p.campaign_id,
    p.shared_hints,
    private.withhold_secret_blocks(p.read_aloud),
    null::uuid,                          -- location_id (DM-only anchor)
    null::uuid,                          -- dungeon_feature_id (DM-only anchor)
    p.ai_provenance,
    p.player_visible_to,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    null::text,                           -- library_dungeon_feature_id (#1060): DM-only anchor
    p.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from puzzle_rooms p
  where p.campaign_id is not null
    and (p_campaign_id is null or p.campaign_id = p_campaign_id)
    and (p_puzzle_id   is null or p.id = p_puzzle_id)
    and case
      when p_preview_party_member_id is null then private.is_puzzle_player_visible(p.id)
      else p_preview_party_member_id = any (p.player_visible_to)
        and coalesce(private.is_campaign_dm(p.campaign_id), false)
    end;
end;
$function$;

-- Snapshots, frozen on purpose: a log row keeps what was cast, and a memorial keeps the hero as they fell, whatever
-- happens to the spell or species row later. Said here so nobody turns them into joins.
comment on column public.spell_cast_records.spell_name is
  'Snapshot: the spell''s name when it was cast. The spell link is set null on delete; this outlives it.';
comment on column public.character_memorials.species_name is
  'Snapshot: the character''s species when it was set down. Never joined back to species.';
