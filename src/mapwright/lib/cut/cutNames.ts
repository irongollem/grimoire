/* The die on a cut's name (#1456 story 17): the same anchors and seed always give the same name. */
import { randInt, stage } from "@/mapwright/lib/hash";
import { rollPlaceName, type MadePlaceType } from "@/mapwright/lib/place/madePlace";

const NAME_STAGE = stage("cut-name");
const FORMS = ["{a}", "Corner of {a}", "Behind {a}", "Off {a}"] as const;

/** `type` names a cut with nothing to be called after. */
export function rollCutName(anchors: readonly string[], seed: number, type: MadePlaceType = "wilds"): string {
  if (anchors.length === 0) return rollPlaceName(type, seed);
  const anchor = anchors[randInt(seed, NAME_STAGE, 0, 0, anchors.length)];
  return FORMS[randInt(seed, NAME_STAGE, 1, 0, FORMS.length)].replace("{a}", () => anchor);
}
