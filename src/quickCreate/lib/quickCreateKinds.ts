/** What each type of quick create is called, where it files and which free-plan cap it counts against. */
import type { QuotaResource } from "@/types/subscription.types";
import type { QuickCreateType } from "../public/useQuickCreate";

export interface QuickCreateKind {
  label: string;
  resource: QuotaResource;
  /** Where the toast says the record went. */
  section: string;
  /** The type's list route: `/new` under it is the blank editor, `/<id>` a record's own. */
  route: string;
  linePlaceholder: string;
}

export const QUICK_CREATE_KINDS: Record<QuickCreateType, QuickCreateKind> = {
  npc: { label: "NPC", resource: "npcs", section: "NPCs", route: "/npcs", linePlaceholder: "What do you need to remember?" },
  quest: { label: "Quest", resource: "quests", section: "Quests", route: "/quests", linePlaceholder: "What is it about?" },
  note: { label: "Note", resource: "notes", section: "Notes", route: "/notes", linePlaceholder: "What happened?" },
  encounter: { label: "Encounter", resource: "encounters", section: "Encounters", route: "/encounters", linePlaceholder: "Who is waiting there?" },
  location: { label: "Location", resource: "locations", section: "the Atlas", route: "/locations", linePlaceholder: "What is it like?" },
};
