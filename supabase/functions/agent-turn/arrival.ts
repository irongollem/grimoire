// The party's arrival, made at the moment of the move (#1419): the campaign's place first, which is the one fact of
// where the party stands, then the rest of what the DM's own exploring screen does when the party enters a room. In this
// order (the arrival trigger first, so the room is explored before its squares are revealed and the party stands in it).
// Only the place write can refuse the move; a reveal or a seat that cannot be written is logged and costs that write,
// never the move or the writes after it.

import { safely } from "./turnSupport.ts";
import type { AgentTurnDeps } from "./turnTypes.ts";

export async function arriveParty(
  moveParty: AgentTurnDeps["moveParty"],
  campaignId: string,
  placeId: string,
  memberIds: readonly string[],
): Promise<boolean> {
  try {
    await moveParty.setPlace(campaignId, placeId);
  } catch (error) {
    console.error("agent-turn: moving the party failed:", error);
    return false;
  }
  await safely(() => moveParty.revealRoom(campaignId, placeId));
  await safely(() => moveParty.seatParty(campaignId, placeId, [...memberIds]));
  return true;
}
