/**
 * The player's shelf (#1449 round 6, design frame 10): what a player can make. Every row is free and asks no model, and
 * what it rolls is copied or written into the player's own character: it makes no record. The DM's sources are not read
 * here, so a row added for the DM can never turn up for a player.
 */
import { IconGem, IconNavNpcs, IconPen } from "@/lib/icons";
import type { ShelfRow } from "@/lib/familiarShelf/shelf";
import type { PlayerRollId } from "@/stores/ui/ask";

export interface PlayerShelfContext {
  openNames: () => void;
  openPlayerRoller: (id: PlayerRollId) => void;
}

export function playerShelfRows({ openNames, openPlayerRoller }: PlayerShelfContext): ShelfRow[] {
  return [
    { id: "names", group: "make", label: "Name", hint: "for your character, by culture", ai: false, icon: IconPen, open: openNames },
    { id: "trinket", group: "make", label: "Trinket", hint: "something from your pocket", ai: false, icon: IconGem, open: () => openPlayerRoller("trinket") },
    { id: "backstory", group: "make", label: "Backstory hook", hint: "a past, a debt, a secret; rolled", ai: false, icon: IconNavNpcs, open: () => openPlayerRoller("backstory") },
  ];
}
