-- A pad remembers what it sounds like: the soundboard redesign (one deck, no modes).
--
-- The quick editor's "Sounds like" (As recorded, Through a door, In the sewers…) and the mixer's Keep write the
-- effect preset a pad plays through. Null is "as recorded" (the engine's `none`), so every existing pad keeps
-- sounding as it does.
--
-- One Fact, One Place:
-- 1. Where does this fact live today? Nowhere that lasts. The preset a sound plays through exists only in memory,
--    in the soundboard store (`soundEffects`, `busEffects`, `masterEffect`), and is lost on reload; no table has it.
-- 2. Why can no existing table hold it? It is a setting of the pad, the same kind as `volume` and `launch_mode`
--    beside it: one value per pad, read and written with the pad, under the pad's own RLS. So it is a column on
--    `soundboard_pads`, not a table. Not on `sounds`: one sound sits on several pads (a door slam heard through a
--    door on one page and in a cave on another), and a scene or playlist pad has no single sound.
-- 3. What does it replace? Nothing stored. The in-memory per-sound effect stays as the live state of what is
--    playing now; this column is what a pad starts with when pressed.
--
-- The table already rings the campaign doorbell, is covered by its four policies and the explicit grants, and the
-- demo copy, campaign hand-over and bundles copy whole rows, so a new nullable column needs nothing else.

alter table public.soundboard_pads
  add column effect text
    constraint soundboard_pads_effect_check
    check (effect is null or effect in (
      'through_door', 'through_wall', 'distant', 'underwater', 'cave', 'sewer', 'kettle'
    ));

comment on column public.soundboard_pads.effect is
  'The effect preset the pad plays through (AudioEffectPreset without none); null is as recorded.';

-- A scene or playlist pad's volume now applies too (a playlist's level carried across its tracks, a scene's level
-- over its layers). Until now nothing read it for those pads, so every one of them holds the column default of 0.8
-- that nobody chose; left there, every scene and playlist on every deck would drop to 80% the day this ships. Set
-- to 1 they sound as they always have.
update public.soundboard_pads set volume = 1 where playlist_id is not null and volume <> 1;
