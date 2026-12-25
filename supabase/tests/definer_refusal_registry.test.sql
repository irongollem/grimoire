begin;

create extension if not exists pgtap with schema extensions;
select plan(4);

-- Every SECURITY DEFINER function a signed-in user can call bypasses RLS, so
-- its own body is the only thing between a caller and every row (#936). The
-- security advisor counts these; it cannot tell a sound one from a broken one,
-- and it saw none of the real holes (is_app_admin() answering NULL,
-- get_admin_users, a DM seating anyone by writing member rows). This registry
-- replaces counting with proof. Each function is one of:
--
--   refuses  a test calls it as someone who must not be allowed and asserts it
--            raises (throws_ok) or answers nothing (is_empty).
--            src/lib/definerRefusalRegistry.test.ts reads this list and fails
--            unless supabase/tests/ holds that assertion.
--   self     it only ever acts on the caller. Proven here: it takes no uuid
--            argument, so there is no way to name anyone else.
--   public   deliberately open to any signed-in user; the reason is written
--            down. Anon reachability is pinned separately by
--            anon_rpc_surface.test.sql.
--
-- A new definer function fails this file until it is classified, and a
-- 'refuses' entry fails the vitest check until its refusal test exists. There
-- is no "unproven" kind, on purpose.

create temporary table definer_registry (
  name text primary key,
  kind text not null check (kind in ('refuses', 'self', 'public')),
  reason text,
  check (kind = 'refuses' or reason is not null)
) on commit drop;

insert into definer_registry (name, kind, reason) values
  ('accept_terms', 'self', 'records the caller''s own acceptance; keys only on auth.uid()'),
  ('acknowledge_ai_generation_job', 'refuses', null),
  ('acknowledge_ruleset_reviews', 'refuses', null),
  ('activate_innate_sorcery', 'refuses', null),
  ('admin_fulfil_dsr_request', 'refuses', null),
  ('admin_grant_credits', 'refuses', null),
  ('admin_log_dsr_request', 'refuses', null),
  ('admin_reopen_table', 'refuses', null),
  ('admin_set_user_plan', 'refuses', null),
  ('admin_set_user_suspended', 'refuses', null),
  ('answer_event_save', 'refuses', null),
  ('put_spell_effect', 'refuses', null),
  ('end_active_effect', 'refuses', null),
  ('grant_roll_ruling', 'refuses', null),
  ('take_next_roll_effects', 'refuses', null),
  ('correct_roll', 'refuses', null),
  ('undo_roll_correction', 'refuses', null),
  ('apply_de_level', 'refuses', null),
  ('apply_level_up', 'refuses', null),
  ('approve_character_content', 'refuses', null),
  ('archive_quest_beat', 'refuses', null),
  ('ask_for_line_or_veil', 'refuses', null),
  ('assert_quest_objective_status', 'refuses', null),
  ('assume_character', 'refuses', null),
  ('attach_party_member_to_campaign', 'refuses', null),
  ('cast_character_spell_v4', 'refuses', null),
  ('change_prepared_spell', 'refuses', null),
  ('check_all_quotas', 'self', 'the caller''s own quotas'),
  ('check_quota', 'self', 'the caller''s own quota for one resource'),
  ('choose_loot_roll', 'refuses', null),
  ('claim_currency_drop', 'refuses', null),
  ('claim_item_drop', 'refuses', null),
  ('claim_loot_chest_atom', 'refuses', null),
  ('claim_player_offer', 'refuses', null),
  ('claim_vendor_offer', 'refuses', null),
  ('clone_party_member', 'refuses', null),
  ('consume_app_invite', 'refuses', null),
  ('convert_party_member_copy', 'refuses', null),
  ('convert_party_member_ruleset', 'refuses', null),
  ('convert_sorcery_points', 'refuses', null),
  ('craft_experiment', 'refuses', null),
  ('craft_invention_context', 'refuses', null),
  ('decide_campaign_join_request', 'refuses', null),
  ('decide_crafting_invention', 'refuses', null),
  ('delete_campaign_with_homebrew', 'refuses', null),
  ('delete_character_spells', 'refuses', null),
  ('detach_party_member_from_campaign', 'refuses', null),
  ('dispatch_loot', 'refuses', null),
  ('edit_memorial_account', 'refuses', null),
  ('ensure_quest_main_thread', 'refuses', null),
  ('exchange_wild_shape', 'refuses', null),
  ('get_admin_users', 'refuses', null),
  ('get_character_content_item', 'refuses', null),
  ('get_campaign_live_quests', 'refuses', null),
  ('get_craftable_output_items', 'refuses', null),
  ('get_credit_calibration_hints', 'refuses', null),
  ('get_demo_status', 'self', 'whether the caller has a demo copy'),
  ('get_player_common_beliefs', 'refuses', null),
  ('get_player_slow_ground', 'refuses', null),
  ('get_player_songs', 'self', 'songs from playlists shared with players, in the caller''s own campaigns'),
  ('get_family_campaigns', 'self', 'the caller''s own children''s tables and the requests waiting on the caller'),
  ('get_image_provenance', 'refuses', null),
  ('get_loot_placements', 'refuses', null),
  ('get_player_handout', 'refuses', null),
  ('get_player_handouts', 'refuses', null),
  ('get_player_connections', 'refuses', null),
  ('get_player_encounter_state', 'refuses', null),
  ('get_player_npc_memories', 'refuses', null),
  ('get_my_unread', 'refuses', null),
  -- #1292 6e: the newcomer prompt; proof in newcomer_gaps.test.sql.
  ('get_newcomer_gaps', 'refuses', null),
  ('grant_level_to_party', 'refuses', null),
  ('grant_levels', 'refuses', null),
  ('restore_level_grants', 'refuses', null),
  ('share_with_newcomer', 'refuses', null),
  ('get_player_notice_boards', 'refuses', null),
  -- #1292 PR 2d: audience reads for a character; proof in player_audience_reads.test.sql.
  ('get_player_deities', 'refuses', null),
  ('get_player_discoveries', 'refuses', null),
  ('get_player_recipes', 'refuses', null),
  ('get_player_store_items', 'refuses', null),
  ('get_player_session_state', 'refuses', null),
  ('get_player_sessions', 'refuses', null),
  ('get_player_visible_factions', 'refuses', null),
  ('get_player_visible_kin', 'refuses', null),
  -- Open Book (#1085): owner only; proof in open_book.test.sql.
  ('preview_open_book', 'refuses', null),
  ('release_open_book', 'refuses', null),
  ('get_player_visible_items', 'refuses', null),
  ('get_player_visible_locations', 'refuses', null),
  -- Book Nook (#1142): the nook a visible place shows; proof in book_nook.test.sql.
  ('get_player_book_nook', 'refuses', null),
  ('get_player_visible_mini', 'refuses', null),
  ('get_player_visible_monsters', 'refuses', null),
  ('get_player_recap_note_ids', 'refuses', null),
  ('get_player_visible_notes', 'refuses', null),
  ('get_player_visible_npcs', 'refuses', null),
  ('get_player_visible_puzzles', 'refuses', null),
  ('get_player_visible_quest_beats', 'refuses', null),
  ('get_player_visible_quests', 'refuses', null),
  ('get_player_visible_site_state', 'refuses', null),
  ('get_player_world_ties', 'refuses', null),
  ('get_player_roads', 'refuses', null),
  ('get_player_canon', 'refuses', null),
  ('get_player_found_clues', 'refuses', null),
  ('get_player_lore_passages', 'refuses', null),
  ('open_backstory', 'refuses', null),
  ('get_prompt_screening_hints', 'refuses', null),
  ('get_quest_runtime_context', 'refuses', null),
  ('get_usage_counters', 'refuses', null),
  ('get_player_roll_tables', 'refuses', null),
  ('get_user_ledger', 'refuses', null),
  ('give_coins', 'refuses', null),
  ('give_inventory_item', 'refuses', null),
  ('give_item', 'refuses', null),
  ('give_coins_drop', 'refuses', null),
  ('split_coins', 'refuses', null),
  ('ack_coin_split', 'refuses', null),
  ('grab_item_drop', 'refuses', null),
  ('join_campaign_via_invite', 'refuses', null),
  ('level_up_spell_requirements', 'refuses', null),
  ('load_demo_campaign', 'self', 'copies the demo into a campaign the caller owns'),
  ('mark_quest_move', 'refuses', null),
  ('merge_campaign_sessions', 'refuses', null),
  ('open_quest_thread', 'refuses', null),
  ('open_spell_change_windows', 'refuses', null),
  ('perform_quest_consequence', 'refuses', null),
  ('publish_demo_version', 'refuses', null),
  ('record_usage', 'self', 'adds anonymous counts for the caller''s own flush; takes no uuid and stores no identity, only week, kind, name and lens (#1437 d1)'),
  ('remove_from_family_campaign', 'refuses', null),
  ('remove_missing_character_content', 'refuses', null),
  ('resolve_loot_roll', 'refuses', null),
  ('restore_character', 'refuses', null),
  ('restore_sorcery_points', 'refuses', null),
  ('set_character_down', 'refuses', null),
  ('set_character_spell_prepared', 'refuses', null),
  ('set_demo_offered', 'refuses', null),
  ('set_house_succession', 'refuses', null),
  ('spend_downtime_draw', 'refuses', null),
  ('spend_feature_spell_slot', 'refuses', null),
  ('submit_crafting_invention', 'refuses', null),
  ('take_back_level', 'refuses', null),
  ('take_notice_board_pin', 'refuses', null),
  ('take_spellcasting_rest', 'refuses', null),
  ('tell_party_canon_truth', 'refuses', null),
  ('tick_quest_clock', 'refuses', null),
  ('touch_account_activity', 'self', 'stamps the caller''s own last activity; keys only on auth.uid() and the time is always now()'),
  ('transfer_campaign_ownership', 'refuses', null),
  ('transition_quest_runtime', 'refuses', null),
  ('undo_quest_move', 'refuses', null),
  ('update_combatant_position', 'refuses', null),
  ('validate_app_invite', 'public', 'runs before login by definition; the token is the credential'),
  ('write_last_words', 'refuses', null);

create temporary view client_definers as
  select p.oid, p.proname::text as name, p.proargtypes
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('authenticated', p.oid, 'execute');

select set_eq(
  $$ select name from client_definers $$,
  $$ select name from definer_registry $$,
  'every client-callable SECURITY DEFINER function is classified, and nothing else is'
);

select is(
  (select count(*)::int from (select name from client_definers group by name having count(*) > 1) d),
  0,
  'no client-callable definer function is overloaded, so the registry names each one exactly'
);

select is_empty(
  $$ select d.name
       from client_definers d
       join definer_registry r on r.name = d.name
      where r.kind = 'self'
        and exists (select 1 from unnest(d.proargtypes) t where t in ('uuid'::regtype, 'uuid[]'::regtype)) $$,
  'a self function takes no uuid, so a caller cannot name anyone but themselves'
);

select is_empty(
  $$ select name from definer_registry where kind <> 'refuses' and coalesce(trim(reason), '') = '' $$,
  'every self and public function says why'
);

select * from finish();
rollback;
