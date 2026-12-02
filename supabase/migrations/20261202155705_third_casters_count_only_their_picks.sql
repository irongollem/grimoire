-- #1305: two library third casters count only the cantrips the player picks.
--
-- 1. Where does this fact live today? `custom_subclasses.spellcasting.cantrips_known`, the table of cantrips a third
--    caster picks; nothing else holds it.
-- 2. Why no new column or table: the value on that row is wrong, not missing.
-- 3. What does it replace? The imported table of these two rows, which counted the named cantrip among the three.
--
-- Eldritch Trickster and Underfoot say "you learn the <X> cantrip and two other cantrips of your choice". Since
-- 20261202123849 the named cantrip (Mage Hand, Shillelagh) is a grant on their Spellcasting / Cantrips feature, so the
-- table counts only the picks, as the app's own third-caster preset does (src/levelup/subclassSpellcasting.ts): 2 from
-- 3rd level, 3 from 10th. Left at 3, a new character picks three and is given a fourth. (This was meant to ship in that
-- migration and did not.) No character holds either subclass today, so nobody's picks change.
update public.custom_subclasses s
   set spellcasting = jsonb_set(s.spellcasting, '{cantrips_known}', '[0,0,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3]'::jsonb)
 where s.id in ('d869dd15-011b-4a8e-92d6-97494edc2409', -- Eldritch Trickster: Mage Hand
                '531f41b5-cc5d-4ae6-adf0-39306845a38f') -- Underfoot: Shillelagh
   and s.user_id is null
   and s.spellcasting -> 'cantrips_known' = '[0,0,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4]'::jsonb;
