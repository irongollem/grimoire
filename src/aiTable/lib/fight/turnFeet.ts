/**
 * The feet the played character may walk this turn, from its composed walking speed (`characterSpeeds`: features, gear and conditions in
 * it). A Dash doubles what the turn may walk (SRD 5.1 "Dash": extra movement equal to your speed) and lasts the turn; what a Dash would
 * still add is that speed again, offered while the Action is unspent and no Dash was taken.
 */
export function turnFeet(input: { walkFeet: number; dashed: boolean; actionUsed: boolean }): { speedFeet: number; dashFeet: number } {
  const { walkFeet, dashed, actionUsed } = input;
  return { speedFeet: walkFeet * (dashed ? 2 : 1), dashFeet: !dashed && !actionUsed ? walkFeet : 0 };
}
