/*
 * What this device keeps of an account, dropped when nobody is signed in: main.ts calls it from the one auth
 * listener that sees every way a session ends, including one that expired while the app was closed.
 *
 * The picture store is imported on demand: it is Mapwright's, and the boot payload has a budget that every
 * first visit pays for (vite.config.ts, bootBudgetPlugin).
 */
export async function forgetAccount(queries: { clear(): Promise<void> }): Promise<void> {
  void queries.clear();
  const { forgetKeptPictures } = await import("@/mapwright/public/forgetPictures");
  await forgetKeptPictures();
}
