-- Present to the table (#1299, with #1298's moment): what the DM is showing the players right now.
--
-- One fact, one place. `notice_boards.presented_at` was a present-now for one kind, with a trigger to keep it to one
-- board per campaign; this is one entry per campaign for every kind, so "one at a time" is the shape rather than a
-- trigger.
--   Where does it live today: notice_boards.presented_at, for notice boards only.
--   Why no existing place: it is a fact about the campaign's table, so it goes on the campaign row, beside
--   table_shows and explore_party, which also have to reach a screen that joins late. One column per kind, as
--   `reveals` has, so a deleted thing takes its presentation with it.
--   What it replaces: notice_boards.presented_at, its check and its trigger, dropped here with their readers moved.
--
-- It decides nobody's access: each player reads the thing through their own projection, so a player the thing has
-- not been revealed to resolves nothing.

alter table public.campaigns
  add column presented_npc_id uuid references public.npcs(id) on delete set null,
  add column presented_location_id uuid references public.locations(id) on delete set null,
  add column presented_document_id uuid references public.scriptorium_documents(id) on delete set null,
  add column presented_notice_board_id uuid references public.notice_boards(id) on delete set null,
  add column presented_at timestamptz,
  add column presents_on_table_screen boolean not null default false,
  add constraint campaigns_presents_one check (
    num_nonnulls(presented_npc_id, presented_location_id, presented_document_id, presented_notice_board_id) <= 1);

comment on column public.campaigns.presented_at is
  'When the thing now presented was put in front of the table: stamped by the server, null while nothing is presented. Writing any new value to it presents the same thing again.';
comment on column public.campaigns.presents_on_table_screen is
  'Whether a presentation also shows on the Table screen. Off until the DM turns it on (#1299).';

create index campaigns_presented_npc_id_idx on public.campaigns (presented_npc_id) where presented_npc_id is not null;
create index campaigns_presented_location_id_idx on public.campaigns (presented_location_id) where presented_location_id is not null;
create index campaigns_presented_document_id_idx on public.campaigns (presented_document_id) where presented_document_id is not null;
create index campaigns_presented_notice_board_id_idx on public.campaigns (presented_notice_board_id) where presented_notice_board_id is not null;

create function private.stamp_campaign_presentation() returns trigger
  language plpgsql set search_path to '' as $$
begin
  -- A campaign that has just been made, copied or imported is showing nobody anything.
  if tg_op = 'INSERT' then
    new.presented_npc_id := null;
    new.presented_location_id := null;
    new.presented_document_id := null;
    new.presented_notice_board_id := null;
    new.presented_at := null;
    return new;
  end if;
  if num_nonnulls(new.presented_npc_id, new.presented_location_id, new.presented_document_id,
                  new.presented_notice_board_id) = 0 then
    new.presented_at := null;
    return new;
  end if;
  if (new.presented_npc_id, new.presented_location_id, new.presented_document_id, new.presented_notice_board_id, new.presented_at)
     is not distinct from
     (old.presented_npc_id, old.presented_location_id, old.presented_document_id, old.presented_notice_board_id, old.presented_at) then
    return new;
  end if;
  if not (exists (select 1 from public.npcs x where x.id = new.presented_npc_id and x.campaign_id = new.id)
       or exists (select 1 from public.locations x where x.id = new.presented_location_id and x.campaign_id = new.id)
       or exists (select 1 from public.scriptorium_documents x where x.id = new.presented_document_id and x.campaign_id = new.id)
       or exists (select 1 from public.notice_boards x
                   where x.id = new.presented_notice_board_id and x.campaign_id = new.id and x.is_revealed)) then
    raise exception 'Only something of this campaign that is not hidden can be presented' using errcode = '23514';
  end if;
  new.presented_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function private.stamp_campaign_presentation() from public;

create trigger campaigns_stamp_presentation
  before insert or update of presented_npc_id, presented_location_id, presented_document_id, presented_notice_board_id, presented_at
  on public.campaigns for each row execute procedure private.stamp_campaign_presentation();

-- What was on the players' screens when this deployed stays there.
update public.campaigns c set presented_notice_board_id = b.id
  from public.notice_boards b
 where b.campaign_id = c.id and b.presented_at is not null and b.is_revealed;

-- A board taken back out of the party's sight is no longer in front of them.
create function private.hidden_notice_board_leaves_the_table() returns trigger
  language plpgsql set search_path to '' as $$
begin
  update public.campaigns set presented_notice_board_id = null
   where id = new.campaign_id and presented_notice_board_id = new.id;
  return null;
end;
$$;
revoke all on function private.hidden_notice_board_leaves_the_table() from public;

create trigger notice_boards_hidden_leaves_the_table
  after update of is_revealed on public.notice_boards
  for each row when (old.is_revealed and not new.is_revealed)
  execute procedure private.hidden_notice_board_leaves_the_table();

drop trigger notice_boards_present_one on public.notice_boards;
drop function private.notice_board_present_one();

create or replace function public.get_player_notice_boards(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$

declare
  v_reader uuid;
begin
  if (select auth.uid()) is null or not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The seat, or the character a DM plays (a non-DM that names one is refused).
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id,
             'name', b.name,
             'surface', b.surface,
             'scatter', b.scatter,
             -- only the places the caller's character may see: an undiscovered place stays undiscovered
             'location_ids', coalesce((select jsonb_agg(lp.location_id)
                                         from public.location_placements lp
                                         join public.locations l on l.id = lp.location_id
                                        where lp.notice_board_id = b.id
                                          and private.in_audience(l.audience, l.audience_members, v_reader)), '[]'::jsonb),
             'pins', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'style', p.style,
                        'headline', p.headline,
                        'body', p.body,
                        'reward', p.reward,
                        'image_url', p.image_url,
                        'seal', p.seal,
                        'size', p.size,
                        'x', p.x,
                        'y', p.y,
                        'sort_order', p.sort_order,
                        'status', p.status,
                        'updated_at', p.updated_at,
                        -- that it offers something, never what, until it is taken
                        'offers', p.quest_id is not null or p.handout_id is not null,
                        'taken_by_name', pm.name,
                        'taken_at', p.taken_at,
                        'taken_session_number', p.taken_session_number,
                        'quest_id', case when p.status = 'taken' then p.quest_id end,
                        'handout_id', case when p.status = 'taken' then p.handout_id end
                      -- up notices in the DM's order, then the taken stubs: the order the DM's list arranges, and
                      -- inReadingOrder (src/lib/noticeBoard/readingOrder.ts) on the client
                      ) order by p.status = 'taken', p.sort_order, p.created_at)
                 from public.notice_board_pins p
                 left join public.party_members pm on pm.id = p.taken_by
                where p.board_id = b.id and p.status <> 'draft'), '[]'::jsonb)
           ) order by b.name)
      from public.notice_boards b
     where b.campaign_id = p_campaign_id and b.is_revealed), '[]'::jsonb);
end;
$$;

create or replace function public.take_notice_board_pin(p_pin_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pin public.notice_board_pins;
  v_board public.notice_boards;
  v_member uuid;
  v_taker text;
  v_party uuid[];
  v_doc public.scriptorium_documents;
  v_added uuid[];
  v_what text;
  v_campaign uuid;
begin
  -- Authorize first, on the campaign alone, and only then lock: a caller outside the campaign learns nothing (a pin
  -- that does not exist is refused the same way) and holds no lock.
  select p.campaign_id into v_campaign from public.notice_board_pins p where p.id = p_pin_id;
  v_member := private.my_party_member_id(v_campaign);
  if (select auth.uid()) is null or v_campaign is null or v_member is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- Locked before anything else is read from it: two players tapping at once queue here, and the second finds it taken.
  select * into v_pin from public.notice_board_pins where id = p_pin_id for update;
  if not found or v_pin.status = 'draft' then
    raise exception 'Notice not found' using errcode = 'P0002';
  end if;
  select * into v_board from public.notice_boards where id = v_pin.board_id;
  if not v_board.is_revealed or not exists (
       select 1 from public.campaigns c where c.id = v_campaign and c.presented_notice_board_id = v_board.id) then
    raise exception 'The board is not in front of the party' using errcode = '42501';
  end if;
  if v_pin.quest_id is null and v_pin.handout_id is null then
    raise exception 'This notice offers nothing to take' using errcode = '22023';
  end if;
  if v_pin.status = 'taken' then
    return jsonb_build_object(
      'outcome', 'already_taken',
      'taken_by_name', (select pm.name from public.party_members pm where pm.id = v_pin.taken_by),
      'quest_id', v_pin.quest_id,
      'handout_id', v_pin.handout_id);
  end if;

  select pm.name into v_taker from public.party_members pm where pm.id = v_member;
  update public.notice_board_pins
     set status = 'taken',
         taken_by = v_member,
         taken_at = now(),
         taken_session_number = (select s.number from public.campaign_sessions s
                                  where s.campaign_id = v_pin.campaign_id
                                    and s.started_at is not null and s.ended_at is null)
   where id = v_pin.id;

  v_party := array(select pm.id from public.party_members pm where pm.campaign_id = v_pin.campaign_id);
  if v_pin.quest_id is not null then
    perform private.reveal_quest(v_pin.campaign_id, v_pin.quest_id, null);
  end if;
  if v_pin.handout_id is not null then
    -- give_handout's share: add who lacks it, and apply the handout's own entity reveals.
    select * into v_doc from public.scriptorium_documents d
     where d.id = v_pin.handout_id and d.campaign_id = v_pin.campaign_id;
    if found then
      v_added := array(select x from unnest(v_party) x where not private.in_audience(v_doc.audience, v_doc.audience_members, x));
      perform private.apply_handout_reveals(v_pin.campaign_id, private.book_body(v_doc.id)::text, v_party, false);
      if cardinality(v_added) > 0 then
        update public.scriptorium_documents
           set audience = private.audience_after_adding(v_doc.audience, v_doc.audience_members, v_added),
               audience_members = private.audience_members_after_adding(v_doc.audience, v_doc.audience_members, v_added)
         where id = v_doc.id;
      end if;
    end if;
  end if;

  -- Worded as the player's own toast words it (noticePhrase in src/lib/noticeBoard/faces.ts).
  v_what := case when nullif(btrim(v_pin.headline), '') is null then
                   case v_pin.style when 'poster' then 'a wanted poster' when 'letter' then 'a sealed letter'
                                    when 'image' then 'a picture' else 'a notice' end
                 when v_pin.style = 'poster' then 'the wanted poster for ' || btrim(v_pin.headline)
                 else '“' || btrim(v_pin.headline) || '”' end;
  insert into public.campaign_messages (campaign_id, user_id, sender_name, message, type)
  values (v_pin.campaign_id, v_board.user_id, 'Grimoire',
          '📌 ' || coalesce(v_taker, 'Someone') || ' took ' || v_what || ' from ' || v_board.name || '.', 'system');

  return jsonb_build_object('outcome', 'taken', 'taken_by_name', v_taker,
                            'quest_id', v_pin.quest_id, 'handout_id', v_pin.handout_id);
end;
$$;

alter table public.notice_boards
  drop constraint notice_boards_presented_is_revealed,
  drop column presented_at;
