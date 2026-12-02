-- #1404: the Ioun Stone (Fortitude) and the Ioun Stone (Absorption) are two library items, each with its own text and rule.
--
-- Open5e's 2014 record "Ioun Stone (Absorption)" carries the Fortitude stone's paragraph (+2 Constitution, to 20), and
-- Open5e has no Fortitude record, so the library had one row named Absorption that did what Fortitude does, and #1305
-- wave 6 read that text into a +2 Constitution rule on it. A DM handing out Absorption expected a stone that cancels
-- spells; the Fortitude stone could not be found by its name.
--
-- 1. Where does this fact live today? On `srd_srd_ioun_stone_absorption`, under the wrong name.
-- 2. Why no new column or table: a library item is a row of `library_items`; Fortitude is one more row of it.
-- 3. What does it replace? The Absorption row's wrong text and rule, corrected here. Nothing referred to the row (no
--    inventory row, no campaign copy, checked 2 Dec 2026), so its id stays as it is.
--
-- The Fortitude row is a copy of the Absorption row as it stands (the shared Ioun stone text, the Fortitude paragraph, its
-- rarity, attunement, picture and the +2 Constitution rule), under its own id, name and keys. The Absorption row gets SRD
-- 5.1's Absorption paragraph and loses the score rule: cancelling a spell is a reaction, not something it does while it
-- orbits. A re-import keeps both: src/lib/library/open5eErrata.ts corrects the upstream text before it is stored, and the
-- import never removes a row.

insert into public.library_items
select (jsonb_populate_record(null::public.library_items,
          to_jsonb(li) || jsonb_build_object(
            'id', 'srd_srd_ioun_stone_fortitude',
            'name', 'Ioun Stone (Fortitude)',
            'conceptual_key', 'ioun_stone_fortitude',
            'source_record_key', 'srd_ioun-stone-fortitude'))).*
  from public.library_items li
 where li.id = 'srd_srd_ioun_stone_absorption'
   and li.description like '%**\_Fortitude (Very Rare)\_**%'
on conflict (id) do nothing;

update public.library_items
   set description = replace(description,
         '**_Fortitude (Very Rare)_**. Your Constitution score increases by 2, to a maximum of 20, while this pink rhomboid orbits your head.',
         '**_Absorption (Very Rare)_**. While this pale lavender ellipsoid orbits your head, you can use your reaction to cancel a spell of 4th level or lower cast by a creature you can see and targeting only you.\n\nOnce the stone has canceled 20 levels of spells, it burns out and turns dull gray, losing its magic. If you are targeted by a spell whose level is higher than the number of spell levels the stone has left, the stone can''t cancel it.'),
       -- The score rule was read from the Fortitude text; whatever else the row carries stays.
       mechanics = case
         when jsonb_typeof(mechanics -> 'passive') = 'array' then jsonb_set(mechanics, '{passive}',
           coalesce((select jsonb_agg(e) from jsonb_array_elements(mechanics -> 'passive') e where e ->> 'kind' <> 'ability_score'), '[]'::jsonb))
         else mechanics end
 where id = 'srd_srd_ioun_stone_absorption'
   and description like '%**\_Fortitude (Very Rare)\_**%';
