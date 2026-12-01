import type { NoticeBoard } from "@/types/noticeBoard.types";
import { faceOfLocation, faceOfNpc, type LocationFace, type NpcFace, type PresentedFace } from "./presentedCard";
import type { PresentedKind } from "./presented";

/**
 * What the Table screen puts up for a presentation (#1299). The screen is a room, so it shows only what the whole
 * party may see: a thing only some characters have is not drawn, whoever is looking at it. What the card holds is
 * what a player's own projection would hold of it (`presentedCard.ts`), because the room reads it over a shoulder.
 */
export interface TableCard extends PresentedFace {
  kind: PresentedKind;
}

export type TableSource =
  | { kind: "npc"; row: NpcFace & { audience: string } }
  | { kind: "location"; row: LocationFace & { audience: string } }
  | { kind: "handout"; row: { audience: string; title: string } }
  | { kind: "noticeBoard"; row: Pick<NoticeBoard, "is_revealed" | "name"> };

const PLAIN = { portrait: null, focalPoint: null, description: null } as const;

export function tableCardFor(source: TableSource): TableCard | null {
  switch (source.kind) {
    case "npc":
      return source.row.audience === "party" ? { kind: "npc", ...faceOfNpc(source.row) } : null;
    case "location":
      return source.row.audience === "party" ? { kind: "location", ...faceOfLocation(source.row) } : null;
    case "handout":
      return source.row.audience === "party" ? { kind: "handout", name: source.row.title, line: "A handout", ...PLAIN } : null;
    case "noticeBoard":
      return source.row.is_revealed ? { kind: "noticeBoard", name: source.row.name, line: "A notice board", ...PLAIN } : null;
  }
}
