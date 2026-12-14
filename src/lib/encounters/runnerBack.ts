import type { FightSite } from "@/lib/locations/explore";
import { exploreRoute } from "@/lib/locations/placeRoute";

export interface RunnerBack {
  to: string;
  label: string;
}

/** The builder (`/encounters/:id`), the new-encounter form and the run routes: places a running fight is never "back" to. */
const FIGHT_ROUTE = /^\/encounters\/[^/]+(\/run)?$/;

const NAMED: Record<string, string> = {
  "/": "Dashboard",
  "/dashboard": "Dashboard",
  "/encounters": "Encounters",
};

function pathOf(route: string): string {
  return route.split(/[?#]/)[0] ?? route;
}

/**
 * Where "back" goes from a running fight (#1437). The page the DM came from wins, unless it is the builder or the run
 * itself, which would leave them one press short of leaving the fight; then the site it is fought in, else the list.
 */
export function runnerBackTarget(back: string | null | undefined, site: FightSite | null): RunnerBack {
  if (back && back.startsWith("/") && !FIGHT_ROUTE.test(pathOf(back))) {
    if (site && pathOf(back) === exploreRoute(site.id)) return { to: back, label: site.name };
    return { to: back, label: NAMED[pathOf(back)] ?? "Back" };
  }
  if (site) return { to: exploreRoute(site.id), label: site.name };
  return { to: "/encounters", label: "Encounters" };
}

/** The Previous turn button's explanation while it is disabled on the first turn of the fight. */
export const FIRST_TURN_NOTE = "This is the first turn of the fight, so there is no turn before it";
