-- A loot chest never carries the real picture of an item nobody has identified (#1437 t7).
--
-- A chest stores its items inside jsonb (`campaign_messages.metadata` once dropped,
-- `loot_placements.payload` while prepared), each with its own picture, and players read the chat row
-- as it is. Chests rolled before #1437 round 15 hold the real art. The rule `dispatch_loot` already
-- follows for a single item is now held on the rows themselves, so it covers every writer (an open tab
-- on the old code, the AI table's chest) and one backfill covers the chests already there.
--
-- No new table or column. Only an item atom that is not mundane and has a picture changes, and only its
-- picture: the mundane art of its entry, else of the base it is on, else none. Rarity stays, because
-- claiming reads it to file the item as unidentified and the chat already withholds it from players.

create or replace function private.mundane_chest_atoms(p_atoms jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    case
      when coalesce(a.atom ->> 'type', 'item') = 'item'
        and a.atom ->> 'item_image_url' is not null
        and a.atom ->> 'item_id' is not null
        and coalesce(a.atom ->> 'item_rarity', e.rarity) is distinct from 'mundane'
      then jsonb_set(a.atom, '{item_image_url}', coalesce(to_jsonb(coalesce(e.mundane_image_url, b.image_url)), 'null'::jsonb))
      else a.atom
    end
    order by a.n
  ), '[]'::jsonb)
  from jsonb_array_elements(p_atoms) with ordinality as a(atom, n)
  -- `item_id` is the item reference: an entry's id, or `entry@base` (src/lib/itemRef.ts).
  left join lateral (
    select i.rarity, i.mundane_image_url from public.items i
     where i.id::text = split_part(a.atom ->> 'item_id', '@', 1)
    union all
    select l.rarity, l.mundane_image_url from public.library_items l
     where l.id = split_part(a.atom ->> 'item_id', '@', 1)
  ) e on true
  left join public.library_items b on b.id = nullif(split_part(a.atom ->> 'item_id', '@', 2), '')
$$;

create or replace function private.mask_chest_message_art()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.metadata := jsonb_set(new.metadata, '{rolled_atoms}', private.mundane_chest_atoms(new.metadata -> 'rolled_atoms'));
  return new;
end;
$$;

create or replace function private.mask_chest_placement_art()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.payload := jsonb_set(new.payload, '{rolled_atoms}', private.mundane_chest_atoms(new.payload -> 'rolled_atoms'));
  return new;
end;
$$;

-- The helper is called from the trigger functions as whoever writes the row.
revoke execute on function private.mundane_chest_atoms(jsonb) from public, anon;
grant execute on function private.mundane_chest_atoms(jsonb) to authenticated, service_role;
revoke execute on function private.mask_chest_message_art() from public, anon, authenticated;
revoke execute on function private.mask_chest_placement_art() from public, anon, authenticated;

create or replace trigger chest_art_stays_mundane
  before insert or update of metadata on public.campaign_messages
  for each row
  when (new.type = 'loot_chest' and jsonb_typeof(new.metadata -> 'rolled_atoms') = 'array')
  execute procedure private.mask_chest_message_art();

-- A dispatched placement is immutable provenance and no player reads it; its chat row is covered above.
create or replace trigger chest_art_stays_mundane
  before insert or update of payload on public.loot_placements
  for each row
  when (new.kind = 'loot_chest' and new.dispatched_at is null and jsonb_typeof(new.payload -> 'rolled_atoms') = 'array')
  execute procedure private.mask_chest_placement_art();

-- The chests already stored. Only rows the rule changes are written.
update public.campaign_messages
   set metadata = metadata
 where type = 'loot_chest'
   and jsonb_typeof(metadata -> 'rolled_atoms') = 'array'
   and private.mundane_chest_atoms(metadata -> 'rolled_atoms') is distinct from metadata -> 'rolled_atoms';

update public.loot_placements
   set payload = payload
 where kind = 'loot_chest'
   and dispatched_at is null
   and jsonb_typeof(payload -> 'rolled_atoms') = 'array'
   and private.mundane_chest_atoms(payload -> 'rolled_atoms') is distinct from payload -> 'rolled_atoms';
