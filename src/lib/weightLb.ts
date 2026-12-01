/**
 * Parse a D&D weight string like "3 lb.", "1/4 lb.", "0.5 lbs." into pounds. Its own module, apart from `utils.ts` (which pulls in
 * the class-name merger), so the pack's weight, which an Edge Function adds up too, imports nothing a function cannot load.
 */
export function parseWeightLb(weight: number | string | null | undefined): number {
  if (weight === null || weight === undefined) return 0;
  if (typeof weight === "number") return weight;
  const s = weight.toLowerCase().replace(/lbs?\.?/g, "").trim();
  if (s.includes("/")) {
    const [num, den] = s.split("/").map(Number);
    return den ? num / den : 0;
  }
  return parseFloat(s) || 0;
}
