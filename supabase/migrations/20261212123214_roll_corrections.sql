-- #1437 t11: the DM corrects a roll card ("that should have been advantage") and can take the correction back.
--
-- One Fact, One Place:
--   1. Where does this fact live today? Nowhere. A roll card is `campaign_messages` with the roll in `metadata`; a
--      correction is a fact about that card.
--   2. Why can no existing table hold it? It lives in the metadata of the message it describes
--      (`metadata.correction = {applies, by, at, was}`), the same place the loot claims live. No table, no column.
--   3. What does it replace? Nothing.
--
-- `correction.was` is a SNAPSHOT of the card as it was thrown, not a copy to keep in step: Undo puts it back exactly,
-- so it must not follow the corrected fields. Do not "fix" it into a derivation.
--
-- campaign_messages has no UPDATE policy and keeps none: the DM changes a roll only through these two definers, which
-- touch only the score fields and never the type, the author or the recipient (a whispered card stays whispered).
-- The campaign's doorbell already rings on a message update, so no registry change.

create or replace function public.correct_roll(p_message_id uuid, p_applies text, p_roll jsonb)
  returns jsonb
  language plpgsql security definer
  set search_path = ''
as $$
declare
  v_campaign uuid;
  v_msg public.campaign_messages%rowtype;
  v_meta jsonb;
  v_old_faces jsonb;
  v_new_faces jsonb;
  v_was jsonb;
  v_label text;
  v_next jsonb;
begin
  select m.campaign_id into v_campaign from public.campaign_messages m where m.id = p_message_id;
  -- Not found and not the DM answer alike.
  if not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  select * into v_msg from public.campaign_messages m where m.id = p_message_id for update;
  if v_msg.type not in ('roll', 'dm_roll') then
    raise exception 'Only a roll can be corrected' using errcode = '22023';
  end if;
  if p_applies is null or p_applies not in ('advantage', 'disadvantage', 'normal') then
    raise exception 'A correction applies advantage, disadvantage or a normal roll' using errcode = '22023';
  end if;
  v_meta := coalesce(v_msg.metadata, '{}'::jsonb);
  if jsonb_typeof(v_meta -> 'thrown') is distinct from 'object' then
    raise exception 'This roll did not keep what was thrown' using errcode = '22023';
  end if;
  if coalesce((v_meta ->> 'isDamage')::boolean, false) then
    raise exception 'A damage roll is not corrected' using errcode = '22023';
  end if;
  if v_meta ->> 'label' is null or v_meta ->> 'total' is null then
    raise exception 'This roll has no label or total to correct' using errcode = '22023';
  end if;
  if v_meta ? 'correction' then
    raise exception 'This roll is already corrected' using errcode = '22023';
  end if;
  -- A roll is a few hundred bytes; the cap keeps a correction from being a way to park a large blob on a card.
  if pg_column_size(p_roll) > 16384 then
    raise exception 'The corrected roll is too large' using errcode = '22023';
  end if;
  if jsonb_typeof(p_roll) is distinct from 'object'
     or jsonb_typeof(p_roll -> 'label') is distinct from 'string'
     or jsonb_typeof(p_roll -> 'total') is distinct from 'number'
     or jsonb_typeof(p_roll -> 'breakdown') is distinct from 'array'
     or jsonb_typeof(p_roll -> 'isCrit') is distinct from 'boolean'
     or jsonb_typeof(p_roll -> 'isFumble') is distinct from 'boolean'
     or jsonb_typeof(p_roll #> '{thrown,faces}') is distinct from 'object' then
    raise exception 'The corrected roll is incomplete' using errcode = '22023';
  end if;

  -- What was thrown stays thrown: every stored face is still there, in order. A roll the server rolled gets no extra die.
  v_old_faces := case when jsonb_typeof(v_meta #> '{thrown,faces}') = 'object' then v_meta #> '{thrown,faces}' else '{}'::jsonb end;
  v_new_faces := p_roll #> '{thrown,faces}';
  if v_msg.server_rolled then
    if v_new_faces is distinct from v_old_faces then
      raise exception 'The dice the server rolled cannot change' using errcode = '22023';
    end if;
  elsif exists (
    select 1 from jsonb_each(v_old_faces) o
     where jsonb_typeof(o.value) <> 'array'
        or exists (select 1 from jsonb_array_elements(o.value) with ordinality a(face, n)
                    where (v_new_faces -> o.key) -> (a.n::int - 1) is distinct from a.face)) then
    raise exception 'A correction keeps the dice that were thrown' using errcode = '22023';
  end if;

  -- `message` is snapshotted too (not rebuilt on undo): it is NOT NULL and its wording is the card's own.
  v_was := jsonb_build_object('message', v_msg.message, 'label', v_meta -> 'label', 'total', v_meta -> 'total', 'breakdown', v_meta -> 'breakdown',
                              'isCrit', v_meta -> 'isCrit', 'isFumble', v_meta -> 'isFumble',
                              -- The sources the roll was made with: undo puts them back, or the card would read as thrown
                              -- yet keep the corrected sources, and offer no correction again.
                              'modes', coalesce(v_meta #> '{thrown,modes}', '[]'::jsonb))
        || case when v_meta ? 'critNeedsHit' then jsonb_build_object('critNeedsHit', v_meta -> 'critNeedsHit') else '{}'::jsonb end;
  v_label := p_roll ->> 'label';
  v_next := (v_meta - 'critNeedsHit')
         || jsonb_build_object('label', p_roll -> 'label', 'total', p_roll -> 'total', 'breakdown', p_roll -> 'breakdown',
                               'isCrit', p_roll -> 'isCrit', 'isFumble', p_roll -> 'isFumble', 'thrown', p_roll -> 'thrown')
         || case when p_roll ? 'critNeedsHit' then jsonb_build_object('critNeedsHit', p_roll -> 'critNeedsHit') else '{}'::jsonb end
         || jsonb_build_object('correction', jsonb_build_object(
              'applies', p_applies, 'by', auth.uid(), 'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'was', v_was));

  update public.campaign_messages
     set metadata = v_next, message = 'rolled ' || v_label || ' = ' || (p_roll ->> 'total')
   where id = p_message_id;
  return v_next;
end;
$$;

-- Puts the card back as it was thrown. `thrown` keeps any die the correction added, so correcting again reuses it,
-- and gets back the sources the roll was made with.
create or replace function public.undo_roll_correction(p_message_id uuid)
  returns jsonb
  language plpgsql security definer
  set search_path = ''
as $$
declare
  v_campaign uuid;
  v_type text;
  v_meta jsonb;
  v_was jsonb;
  v_next jsonb;
begin
  select m.campaign_id into v_campaign from public.campaign_messages m where m.id = p_message_id;
  if not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  select m.type, coalesce(m.metadata, '{}'::jsonb) into v_type, v_meta from public.campaign_messages m where m.id = p_message_id for update;
  if v_type not in ('roll', 'dm_roll') then
    raise exception 'Only a roll can be corrected' using errcode = '22023';
  end if;
  v_was := v_meta #> '{correction,was}';
  if jsonb_typeof(v_was) is distinct from 'object' then
    raise exception 'This roll is not corrected' using errcode = '22023';
  end if;
  -- Only the fixed score keys come back from `was`, never the whole object: whatever else it carries stays out of the
  -- card. The old card may have had no critNeedsHit at all, so the corrected one's goes first.
  v_next := (v_meta - 'correction' - 'critNeedsHit')
         || jsonb_build_object('label', v_was -> 'label', 'total', v_was -> 'total', 'breakdown', v_was -> 'breakdown',
                               'isCrit', v_was -> 'isCrit', 'isFumble', v_was -> 'isFumble')
         || case when v_was ? 'critNeedsHit' then jsonb_build_object('critNeedsHit', v_was -> 'critNeedsHit') else '{}'::jsonb end;
  -- The faces stay (an added die is still thrown); the sources go back to the ones the roll was made with.
  if jsonb_typeof(v_next -> 'thrown') = 'object' and jsonb_typeof(v_was -> 'modes') = 'array' then
    v_next := jsonb_set(v_next, '{thrown,modes}', v_was -> 'modes');
  end if;
  update public.campaign_messages
     set metadata = v_next, message = coalesce(v_was ->> 'message', message)
   where id = p_message_id;
  return v_next;
end;
$$;

-- Only correct_roll writes `metadata.correction`: a signed-in role's insert has it stripped, as guard_server_rolled does
-- for server_rolled. Not security definer, so current_user is the caller's role.
create or replace function private.guard_roll_correction() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and jsonb_typeof(new.metadata) = 'object' then
    new.metadata := new.metadata - 'correction';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_roll_correction on public.campaign_messages;
create trigger guard_roll_correction
  before insert on public.campaign_messages
  for each row execute function private.guard_roll_correction();

revoke execute on function private.guard_roll_correction() from public, anon, authenticated;

revoke execute on function public.correct_roll(uuid, text, jsonb) from public, anon;
grant execute on function public.correct_roll(uuid, text, jsonb) to authenticated, service_role;
revoke execute on function public.undo_roll_correction(uuid) from public, anon;
grant execute on function public.undo_roll_correction(uuid) to authenticated, service_role;
