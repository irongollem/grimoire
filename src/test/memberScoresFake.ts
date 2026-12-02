import type { AbilityScores } from "@/types/multiclass.types";

/**
 * A stand-in for `useMemberScores` in a component test that does not load the inventory or the class rows: nothing worn or held
 * raises a score, so the scores in effect are the stored ones. `vi.mock("@/composables/party/useMemberScores", async () => (await import("@/test/memberScoresFake")).memberScoresFake())`.
 */
export function memberScoresFake() {
  const scoresOf = (m: AbilityScores): AbilityScores => ({ str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha });
  return { useMemberScores: () => ({ scoresOf, castingOf: <T extends AbilityScores>(m: T | null | undefined) => (m === null || m === undefined ? null : { ...m, ...scoresOf(m) }) }) };
}
