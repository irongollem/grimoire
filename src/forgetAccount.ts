/*
 * What this device keeps of an account, dropped when nobody is signed in: main.ts calls it from the one auth
 * listener that sees every way a session ends, including one that expired while the app was closed.
 */
import { forgetKeptPictures } from "@/mapwright/public/forgetPictures";

export function forgetAccount(queries: { clear(): Promise<void> }): void {
  void queries.clear();
  void forgetKeptPictures();
}
