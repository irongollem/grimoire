-- #1305 wave 1: where an item is worn is a field of the item, not a tag or a word in its name.
--
-- 1. Where does this fact live today? Nowhere as a fact. src/lib/inventory/wornSlot.ts works it out on every read:
--    a free-text tag equal to a slot id ("feet"), else a slot word in a tag or the subtype ("boots"), else a word in
--    the name for wondrous items and gear ("Boots of Speed"). A tag is easy to miss or misspell, and the name match
--    misses any item not named after its slot (a "Winged Sandal" homebrew, a "Stormcrown" with no "crown" word).
-- 2. Why can no existing column hold it? `tags` is free text with no constraint; `party_inventory.slot` is where a
--    carried copy is equipped right now, a different fact with a different lifetime. The item's own row is the
--    right place: one column on `items` and one on `library_items`, the rows that describe the item.
-- 3. What does it replace? The slot-id tags, removed below in the same change, and the runtime name and word
--    matching. The words are read once more, here, to fill the column; from now on an import sets the column from
--    the name once (`deriveWornSlot`, src/lib/inventory/wornSlot.ts) and the item editor sets it with a select.
--
-- Body armour and rings keep going by `item_type` (armor, ring): those are already data.
-- An item matching more than one slot takes the first in the doll's order, so a "Winter Cloak" also tagged as
-- clothing is worn on the shoulders (one library row and five homebrew rows in production, 2 Dec 2026).

alter table public.items add column worn_slot public.inventory_slot
  constraint items_worn_slot_is_worn check (worn_slot in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes'));
alter table public.library_items add column worn_slot public.inventory_slot
  constraint library_items_worn_slot_is_worn check (worn_slot in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes'));

comment on column public.items.worn_slot is 'The paper-doll slot the item is worn in (head, neck, shoulders, hands, waist, feet, clothes); null when it is not worn there. Armour and rings go by item_type.';
comment on column public.library_items.worn_slot is 'The paper-doll slot the item is worn in (head, neck, shoulders, hands, waist, feet, clothes); null when it is not worn there. Armour and rings go by item_type.';

-- The rule wornSlot.ts applied on every read, applied once. Its word lists (NAME_TERMS and EXTRA_WORDS) as of this change.
create or replace function pg_temp.worn_slot_of(p_name text, p_item_type text, p_subtype text, p_tags text[]) returns public.inventory_slot
language sql immutable as $$
  select terms.slot::public.inventory_slot
    from (values
      ('head', 1, 'helms?|hats?|circlets?|headbands?|crowns?|diadems?|goggles|eyes of|lenses|helmets?|hoods?'),
      ('neck', 2, 'amulets?|necklaces?|periapts?|medallions?|pendants?|talismans?|scarabs?|brooch(?:es)?'),
      ('shoulders', 3, 'cloaks?|capes?|mantles?|wings of flying|pauldrons'),
      ('hands', 4, 'gloves|gauntlets|bracers'),
      ('waist', 5, 'belts?|girdles?|sash(?:es)?'),
      ('feet', 6, 'boots|slippers?|shoes|sandals|footwear'),
      ('clothes', 7, 'robes?|vestments?|clothes|clothing')
    ) as terms(slot, ord, alt)
   where case
           -- A slot-id tag was the DM's word and won outright.
           when exists (select 1 from unnest(p_tags) t where t in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes'))
             then terms.slot = any(p_tags)
           else exists (select 1 from unnest(p_tags) t where btrim(t) ~* ('^(?:' || terms.alt || ')$'))
             or coalesce(p_subtype, '') ~* ('\m(?:' || terms.alt || ')\M')
             or (p_item_type in ('wondrous_item', 'gear') and p_name ~* ('\m(?:' || terms.alt || ')\M'))
         end
   order by terms.ord
   limit 1;
$$;

update public.library_items set worn_slot = pg_temp.worn_slot_of(name, item_type, subtype, tags)
 where pg_temp.worn_slot_of(name, item_type, subtype, tags) is not null;
update public.items set worn_slot = pg_temp.worn_slot_of(name, item_type, subtype, tags)
 where pg_temp.worn_slot_of(name, item_type, subtype, tags) is not null;

-- The slot-id tags said what the column now says.
update public.library_items
   set tags = array(select t from unnest(tags) with ordinality u(t, n)
                     where t not in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes') order by n)
 where tags && array['head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes'];
update public.items
   set tags = array(select t from unnest(tags) with ordinality u(t, n)
                     where t not in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes') order by n)
 where tags && array['head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes'];
