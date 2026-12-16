/**
 * The shelf's Advise group (#1449 round 5, design frames 01 and 05): the advisor cards, each a form with a live answer.
 * None asks a model, so every stop of the AI slider shows them, with no AI mark. Each is 5e by nature and is drawn only
 * where the game system offers the feature it serves.
 */
import { ADVISORS, type AdvisorId } from "@/lib/ask/askAdvisor";
import { IconCoins, IconGem, IconNavBestiary, IconNavEncounters, IconNavSpellbook } from "@/lib/icons";
import type { ShelfSource } from "@/lib/familiarShelf/shelf";

const ICONS = { "spell-level": IconNavSpellbook, "monster-cr": IconNavBestiary, "encounter-difficulty": IconNavEncounters, "item-price": IconGem, "treasure-budget": IconCoins } satisfies Record<AdvisorId, unknown>;

export const advisorRows: ShelfSource = ({ offers, openAdvisor }) =>
  ADVISORS.filter((a) => offers(a.feature)).map((a) => ({ id: `advise-${a.id}`, group: "advise" as const, label: a.label, hint: a.hint, ai: false, icon: ICONS[a.id], open: () => openAdvisor(a.id) }));
