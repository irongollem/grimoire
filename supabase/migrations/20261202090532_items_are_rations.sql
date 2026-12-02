-- #1305 wave 1: what feeds a traveller is a field of the item, not its name or a tag.
--
-- 1. Where does this fact live today? Setting out (#1102, src/lib/travel/provisions.ts) recognised a ration by the
--    inventory row's NAME ("Rations (1 day)", or anything starting "rations"). The library also tags its travel food
--    "ration" (Rations, Hardtack, Smoked Fish, Jerky, the cooked meals), a free-text tag nothing enforces.
-- 2. Why can no existing column hold it? `tags` is free text; `item_type = 'provision'` also holds drinks, condiments
--    and a banquet. The item's own row is the place: one column on `items`, one on `library_items`.
-- 3. What does it replace? The name match (gone from the client in this change) and the "ration" tag, removed below.
--
-- `is_ration`: one unit of the item is a day's food for one traveller (PHB "Rations (1 day)"). A yes or no, not a
-- count of days: every ration in the rules and in the library is one day, and setting out draws one unit per day.

alter table public.items add column is_ration boolean not null default false;
alter table public.library_items add column is_ration boolean not null default false;

comment on column public.items.is_ration is 'One unit is a day''s food for one traveller (setting out, #1102).';
comment on column public.library_items.is_ration is 'One unit is a day''s food for one traveller (setting out, #1102).';

-- The tag, or the name the old rule read ("Rations (1 day)", anything starting "rations"): a DM's own "Rations" item
-- that was never tagged counted on the road until now, and still does.
update public.library_items set is_ration = true where 'ration' = any(tags) or name ~* '^\s*rations\M';
update public.items set is_ration = true where 'ration' = any(tags) or name ~* '^\s*rations\M';

update public.library_items set tags = array_remove(tags, 'ration') where 'ration' = any(tags);
update public.items set tags = array_remove(tags, 'ration') where 'ration' = any(tags);
