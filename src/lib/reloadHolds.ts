/**
 * What a full page load onto a new build would cut off (#1307): a module that plays or holds something only memory has
 * says so here, and `isBusy` in main.ts asks. The waiting build is then taken at a later navigation. One list, so the
 * entry file does not have to know every player of sound, and a second reload rule never grows.
 */
const holds = new Set<() => boolean>();

/** Holds a reload back while `isLive()` answers true. Returns the release, for when the owner goes away. */
export function holdReloadWhile(isLive: () => boolean): () => void {
  holds.add(isLive);
  return () => holds.delete(isLive);
}

export function reloadIsHeld(): boolean {
  for (const isLive of holds) if (isLive()) return true;
  return false;
}
