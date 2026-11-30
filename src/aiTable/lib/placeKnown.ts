/** The few fields of a place this needs; the player projection's row has them all. */
export interface PlaceForScene {
  id: string;
  player_summary: string | null;
}

/**
 * What the scene column may say about the place: its player summary (the text the DM wrote for players). `places` is
 * what `get_player_visible_locations` returned for the character being played, so a place in it is a place that
 * character knows and one missing from it is not; nothing here tests who a place was shown to. Play shows a place to
 * the character when a turn there is kept, so the summary appears after the opening.
 */
export function placeSummaryFor(places: readonly PlaceForScene[] | undefined, placeId: string | null): string | null {
  if (placeId === null) return null;
  const summary = places?.find((p) => p.id === placeId)?.player_summary?.trim();
  return summary ? summary : null;
}
