import type { Coins } from "./currency";

/**
 * An even split of a pile among heroes, coin by coin: each denomination is
 * floored on its own (no change is made), and what does not divide stays with
 * the DM. This is the arithmetic `split_coins` applies on the server; the
 * dialog uses it to say what will happen before the DM presses the button.
 */
export function splitEvenly(coins: Coins, heroes: number): { each: Coins; left: Coins } {
  if (!Number.isInteger(heroes) || heroes < 1) throw new Error("A split needs at least one hero");
  const each: Coins = {};
  const left: Coins = {};
  for (const [key, count] of Object.entries(coins)) {
    const whole = Math.max(0, Math.floor(count));
    const share = Math.floor(whole / heroes);
    const rest = whole - share * heroes;
    if (share > 0) each[key] = share;
    if (rest > 0) left[key] = rest;
  }
  return { each, left };
}
