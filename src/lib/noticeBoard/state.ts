/**
 * The two states a board shows the table, named once so the DM's card, its list row and the player's board all say
 * the same thing. A board is hidden, shown (players can open it) or presenting (it is open on every screen and a
 * notice can be taken); presenting implies shown, the database takes a board off the table when it is hidden. Whether it is presenting is the campaign's (#1299).
 */
export type NoticeBoardState = "shown" | "presenting";

export const NOTICE_BOARD_STATE_LABELS: Record<NoticeBoardState, string> = {
  shown: "Shown to players",
  presenting: "Presenting",
};

export function noticeBoardState(board: { is_revealed: boolean }, presenting: boolean): NoticeBoardState | null {
  if (presenting) return "presenting";
  return board.is_revealed ? "shown" : null;
}
