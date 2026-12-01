-- #1292, first pass row 11: the admin "SRD Monster Art" and "SRD Spell Art" panels are gone, and this table was theirs alone.
--
-- It held pictures dropped in and not yet assigned to a monster or spell, the newest from 14 May 2026. Canonical art is made and
-- replaced with `npm run library:art`. The staged files themselves stay in storage, under the owner's own `staging/` folder; no row
-- elsewhere names one.

drop table public.library_art_staging;
