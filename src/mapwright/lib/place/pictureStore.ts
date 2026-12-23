/*
 * Window pictures kept on this device (#1456). Drawing one generates the whole host town, a couple of seconds, so a
 * picture once drawn is read back after a reload. It is a cache, never the record: the recipe is. A key carries the
 * build, so a new build draws afresh (the service worker also drops this cache on a deploy), and a development
 * build, whose generator changes under one build name, keeps nothing.
 */
import { forgetKeptTowns } from "@/mapwright/lib/place/townStore";

const CACHE = "grimoire-mapwright-windows";
/** Pictures held; each is a few megabytes. The oldest goes first. */
export const KEPT_PICTURES = 24;
/** Counts sign-outs, so a picture whose drawing began under the last account is not kept after the clear. */
let account = 0;

/** Taken before a drawing starts and handed to keepPicture with its result. */
export function pictureTicket(): number {
  return account;
}

/** The address a drawing is kept under; null where this device keeps none. */
async function address(key: string): Promise<string | null> {
  if (__BUILD_ID__ === "dev" || typeof caches === "undefined") return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${__BUILD_ID__}\n${key}`));
  return `/mapwright-window/${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Null when it was never drawn here, and when the device will not say (storage blocked, not a secure page). */
export async function keptPicture(key: string): Promise<Blob | null> {
  try {
    const at = await address(key);
    if (!at) return null;
    const hit = await (await caches.open(CACHE)).match(at);
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

/** A full or blocked store costs the next reload a redraw and nothing else, so a failure here is not an error. */
export async function keepPicture(key: string, png: Blob, ticket: number): Promise<void> {
  if (ticket !== account) return;
  try {
    const at = await address(key);
    if (!at) return;
    const cache = await caches.open(CACHE);
    if (ticket !== account) return;
    await cache.put(at, new Response(png, { headers: { "Content-Type": "image/png" } }));
    const held = await cache.keys();
    for (const oldest of held.slice(0, Math.max(0, held.length - KEPT_PICTURES))) await cache.delete(oldest);
  } catch {
    // Not kept.
  }
}

/** Drops every picture and grown town on this device: a DM's unrevealed map must not wait here for the next account. */
export async function forgetKeptPictures(): Promise<void> {
  account += 1;
  try {
    if (typeof caches !== "undefined") await caches.delete(CACHE);
  } catch {
    // A device that refuses storage kept nothing to drop.
  }
  await forgetKeptTowns();
}
