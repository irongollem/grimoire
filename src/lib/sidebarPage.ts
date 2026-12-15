// Which page a DM's sidebar fold choice belongs to, and how that page opens before they have chosen (#1437).
import { NAV_ITEMS } from "@/lib/nav";

/** The surfaces that want the width, so they open with the rail. */
const RAIL_ROUTES: ReadonlySet<string> = new Set(["encounter-run", "site-explore", "scriptorium-new", "scriptorium-editor"]);

export interface SidebarPage {
  key: string;
  startsFolded: boolean;
}

/**
 * A nav section is one page, so a list and its detail pages share a choice. A rail surface keeps its own:
 * folding it says nothing about the list it was opened from.
 */
export function sidebarPage(path: string, routeName: string): SidebarPage {
  // A new book becomes the book editor at its first save; the choice must not reset there.
  if (RAIL_ROUTES.has(routeName)) {
    return { key: routeName === "scriptorium-new" ? "scriptorium-editor" : routeName, startsFolded: true };
  }
  let section = "";
  for (const { to } of NAV_ITEMS) {
    if (to.length > section.length && (path === to || path.startsWith(`${to}/`))) section = to;
  }
  return { key: section || routeName, startsFolded: false };
}
