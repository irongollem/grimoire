import type { Campaign } from "@/types/campaign.types";

/**
 * What the DM is showing the table right now (#1299). The campaign row holds one entry for every kind: one column
 * per kind, so a deleted thing takes its presentation with it, and `presented_at`, which the server stamps whenever
 * the entry changes. A moment is the same fact seen from a screen; nothing here is stored twice.
 */
export const PRESENTED_KINDS = ["npc", "location", "handout", "noticeBoard"] as const;
export type PresentedKind = (typeof PRESENTED_KINDS)[number];

export interface PresentedTarget {
  kind: PresentedKind;
  id: string;
}

/** A target together with the moment the server stamped it: presenting the same thing again is a new `at`. */
export interface PresentationRef extends PresentedTarget {
  at: string;
}

export type PresentedColumns = Pick<
  Campaign,
  "presented_npc_id" | "presented_location_id" | "presented_document_id" | "presented_notice_board_id"
>;

const COLUMN_OF = {
  npc: "presented_npc_id",
  location: "presented_location_id",
  handout: "presented_document_id",
  noticeBoard: "presented_notice_board_id",
} as const satisfies Record<PresentedKind, keyof PresentedColumns>;

/** The presentation a campaign row holds, or null when nothing is being shown (the column pair is never half set). */
export function presentationOf(
  campaign: (PresentedColumns & Pick<Campaign, "presented_at">) | null | undefined,
): PresentationRef | null {
  if (!campaign?.presented_at) return null;
  for (const kind of PRESENTED_KINDS) {
    const id = campaign[COLUMN_OF[kind]];
    if (id) return { kind, id, at: campaign.presented_at };
  }
  return null;
}

/**
 * The four columns for a target, the other three cleared: the row holds one entry, and a check constraint refuses
 * two. `null` clears all of them, which is what stopping writes.
 */
export function presentationColumns(target: PresentedTarget | null): PresentedColumns {
  const columns: PresentedColumns = {
    presented_npc_id: null,
    presented_location_id: null,
    presented_document_id: null,
    presented_notice_board_id: null,
  };
  if (target) columns[COLUMN_OF[target.kind]] = target.id;
  return columns;
}

export function isSameThing(a: PresentedTarget | null, b: PresentedTarget | null): boolean {
  return !!a && !!b && a.kind === b.kind && a.id === b.id;
}

/** The one-line sentence beside a thing nobody has yet ("Brakka has not met Mira."). */
export function lacksPhrase(kind: PresentedKind, name: string): string {
  switch (kind) {
    case "npc":
      return `has not met ${name}`;
    case "location":
      return `has not been told of ${name}`;
    case "handout":
      return "does not have it";
    case "noticeBoard":
      return "cannot see it";
  }
}

/** "Nessa", "Nessa and Orin", "Nessa, Orin and 2 more": names in a sentence, never a wall of them. */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/**
 * Who sees what the DM presents and who does not: "Nessa and Orin. Brakka has not met Mira." Everyone holding it
 * reads "The whole party." and says nothing more.
 */
export function presentedAudienceLine(kind: PresentedKind, name: string, holders: readonly string[], lacking: readonly string[]): string {
  if (lacking.length === 0) return "The whole party.";
  const sees = `${joinNames(holders)}.`;
  const misses = `${joinNames(lacking)} ${lacking.length === 1 ? lacksPhrase(kind, name) : lacksPhrasePlural(kind, name)}.`;
  return `${sees} ${misses}`;
}

function lacksPhrasePlural(kind: PresentedKind, name: string): string {
  switch (kind) {
    case "npc":
      return `have not met ${name}`;
    case "location":
      return `have not been told of ${name}`;
    case "handout":
      return "do not have it";
    case "noticeBoard":
      return "cannot see it";
  }
}
