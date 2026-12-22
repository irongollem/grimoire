/*
 * Grown towns kept on this device (#1456): growing a large one takes seconds, reading it back a tenth of one. Run by
 * the ink worker. A cache like pictureStore.ts, never the record: keyed by build, capped, nothing kept in a
 * development build, and a device that will not store or read only costs the growing.
 */
import type { TownModel } from "@/mapwright/public/town";

const CACHE = "grimoire-mapwright-towns";
/*
 * How many sign-outs this device has seen. Kept in storage, not in a variable: the page signs out and the worker
 * stores, and a message between them can arrive after the worker's next put. A read before and after it cannot.
 */
const SIGNOUTS = "grimoire-mapwright-signouts";
const SIGNOUTS_AT = "/mapwright-signouts";
/** A large town is a few megabytes compressed at most; a phone holds these without noticing. */
export const KEPT_TOWNS = 6;

async function signOuts(): Promise<number> {
  const held = await (await caches.open(SIGNOUTS)).match(SIGNOUTS_AT);
  return held ? Number(await held.text()) : 0;
}

async function address(key: string): Promise<string | null> {
  if (__BUILD_ID__ === "dev" || typeof caches === "undefined" || typeof CompressionStream === "undefined") return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${__BUILD_ID__}\n${key}`));
  return `/mapwright-town/${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Taken before a town is read or grown and handed to keepTown with it; null where the device will not say. */
export async function townTicket(): Promise<number | null> {
  try {
    return typeof caches === "undefined" ? null : await signOuts();
  } catch {
    return null;
  }
}

export async function readTown(key: string): Promise<TownModel | null> {
  try {
    const at = await address(key);
    if (!at) return null;
    const cache = await caches.open(CACHE);
    const hit = await cache.match(at);
    if (!hit) return null;
    try {
      const body = (await hit.blob()).stream().pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(body).text()) as TownModel;
    } catch {
      await cache.delete(at);
      return null;
    }
  } catch {
    return null;
  }
}

/** Keeps nothing if anyone signed out since `ticket`: a DM's town must not wait here for the next account. */
export async function keepTown(key: string, model: TownModel, ticket: number | null): Promise<void> {
  if (ticket === null) return;
  try {
    const at = await address(key);
    if (!at || (await signOuts()) !== ticket) return;
    const packed = new Blob([JSON.stringify(model)]).stream().pipeThrough(new CompressionStream("gzip"));
    const body = await new Response(packed).blob();
    const cache = await caches.open(CACHE);
    if ((await signOuts()) !== ticket) return;
    await cache.put(at, new Response(body));
    // Signed out while it was being written, perhaps after the clear.
    if ((await signOuts()) !== ticket) {
      await caches.delete(CACHE);
      return;
    }
    const held = await cache.keys();
    for (const oldest of held.slice(0, Math.max(0, held.length - KEPT_TOWNS))) await cache.delete(oldest);
  } catch {
    // Not kept.
  }
}

export async function forgetKeptTowns(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    // Counted before the delete: a put that lands after the delete must already see the new count.
    const next = (await signOuts()) + 1;
    await (await caches.open(SIGNOUTS)).put(SIGNOUTS_AT, new Response(String(next)));
  } catch {
    // A device too full to count still gets the delete below.
  }
  try {
    await caches.delete(CACHE);
  } catch {
    // A device that refuses storage kept nothing to drop.
  }
}
