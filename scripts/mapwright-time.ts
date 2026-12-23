/**
 * Times the town generator and prints a digest of what it made, so a speed change shows both numbers and proof
 * that not one line of a map moved. `npm run heavy -- 'npx tsx scripts/mapwright-time.ts'`.
 */
import { createHash } from "node:crypto";
import { generateTown } from "../src/mapwright/lib/town/generate";
import type { TownRecipe } from "../src/mapwright/public/town";

const RUNS = 3;

for (const seed of [7, 11, 42]) {
  const recipe: TownRecipe = {
    seed, strokes: [], pins: [], population: 50_000, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [],
  };
  const times: number[] = [];
  let json = "";
  for (let run = 0; run < RUNS; run += 1) {
    const from = performance.now();
    const model = generateTown(recipe);
    times.push(performance.now() - from);
    json = JSON.stringify(model);
  }
  const digest = createHash("sha256").update(json).digest("hex").slice(0, 16);
  const median = [...times].sort((a, b) => a - b)[Math.floor(RUNS / 2)];
  console.log(`seed ${seed}: first ${Math.round(times[0])} ms, median ${Math.round(median)} ms, ${(json.length / 1e6).toFixed(1)} MB, ${digest}`);
}
