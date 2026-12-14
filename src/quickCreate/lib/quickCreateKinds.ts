/** What each type of quick create is called, where it files and which free-plan cap it counts against. */
import type { QuotaResource } from "@/types/subscription.types";
import type { QuickCreateType } from "../public/useQuickCreate";

export interface QuickCreateKind {
  label: string;
  resource: QuotaResource;
  /** Where the toast says the record went. */
  section: string;
  /** The type's own create form, for "Full form" when the page lent none. */
  newRoute: string;
  linePlaceholder: string;
}

export const QUICK_CREATE_KINDS: Record<QuickCreateType, QuickCreateKind> = {
  npc: { label: "NPC", resource: "npcs", section: "NPCs", newRoute: "/npcs/new", linePlaceholder: "What do you need to remember?" },
  quest: { label: "Quest", resource: "quests", section: "Quests", newRoute: "/quests/new", linePlaceholder: "What is it about?" },
  note: { label: "Note", resource: "notes", section: "Notes", newRoute: "/notes/new", linePlaceholder: "What happened?" },
  encounter: { label: "Encounter", resource: "encounters", section: "Encounters", newRoute: "/encounters/new", linePlaceholder: "Who is waiting there?" },
  location: { label: "Location", resource: "locations", section: "the Atlas", newRoute: "/locations/new", linePlaceholder: "What is it like?" },
};
