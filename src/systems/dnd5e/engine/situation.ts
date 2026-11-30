import type { RollMode } from "../dice/rollMode.ts";
import type { D20Test, SourceKind, Sourced } from "./effects.types.ts";

/**
 * A fact of one roll as an effect (#911 wave 4): what is not on either creature but still gives advantage or
 * disadvantage on this roll (Dodging, long range, a hostile beside a ranged attacker, the DM's own mode) is a `d20_mode`
 * effect handed to the resolver as `ctx.situation`, so the composition decides once over every source. `test` is the
 * filter the roll is matched against (default: any d20 Test); `kind` says where it came from for the reason shown.
 */
export function situational(id: string, label: string, mode: "advantage" | "disadvantage", test: D20Test = { roll: "any" }, kind: SourceKind = "rule"): Sourced {
  return { effect: { kind: "d20_mode", test, mode }, source: { kind, id, label } };
}

/** The DM's mode and the player's pick for this roll, each its own source ("normal" or absent adds nothing). */
export function pickedModes(picks: { dm?: RollMode; player?: RollMode }): Sourced[] {
  const out: Sourced[] = [];
  if (picks.dm === "advantage" || picks.dm === "disadvantage") out.push(situational("dm-mode", `DM sets ${picks.dm}`, picks.dm, { roll: "any" }, "dm"));
  if (picks.player === "advantage" || picks.player === "disadvantage") out.push(situational("player-mode", `Player picks ${picks.player}`, picks.player, { roll: "any" }, "rule"));
  return out;
}
