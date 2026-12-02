import type { FeatureChoice } from "./mechanics.types.ts";

/**
 * True when a choice is the Fighting Style: the 2014 shape picks from the `fighting_style` option set, the 2024 shape
 * picks a feat of the `fighting_style` category. Both are the Fighting Style feature, so a feat that needs one
 * (`fighting_style_feature`) must see either; asking only for the 2014 shape left every 2024 Fighter without it.
 */
export function isFightingStyleChoice(choice: Pick<FeatureChoice, "pick">): boolean {
  const { pick } = choice;
  if (pick.kind === "option") return pick.set === "fighting_style";
  if (pick.kind === "feat") return pick.categories?.includes("fighting_style") === true;
  return false;
}
