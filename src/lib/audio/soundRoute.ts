/**
 * Where a sound is shown: sounds have no page of their own, so the soundboard opens its library on the row
 * (`?sound=<id>`, read by `SoundboardView`). Used by everything that hands the DM a sound it just made.
 */
export const SOUND_QUERY = "sound";

export function soundInLibraryRoute(soundId: string): string {
  return `/soundboard?${SOUND_QUERY}=${encodeURIComponent(soundId)}`;
}
