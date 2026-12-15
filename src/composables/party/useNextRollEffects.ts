import { ALL_DICE, type DieSize } from "@/lib/dice/dice";
import type { DiceRules, RolledFaces } from "@/lib/dice/diceRules";
import type { RollPlan } from "@/lib/dice/rollPlan";
import { supabase } from "@/lib/supabase";
import { reportHandledError } from "@/lib/observability/sentry";
import { toast } from "@/lib/toast";
import type { RollPromptArgs } from "@/rules/rollPrompt";

/**
 * Claims a DM's "next roll" rulings for the roll that is about to take them (#1437 t11). The server removes the named entries
 * under a row lock and returns the ids it actually removed, so two rolls (two tabs, a double click) can never both take one:
 * an id missing from the answer was claimed by someone else.
 *
 * A plain function, not a hook: `promptRoll` runs from places with no component around it, and there is no query client to
 * hold here. The party reads need no invalidation from us: the change rings `party_members` through the campaign doorbell and
 * every tab, this one included, refetches from that.
 */
export async function claimNextRollEffects(memberId: string, effectIds: readonly string[]): Promise<string[]> {
  const { data, error } = await supabase.rpc("take_next_roll_effects", { p_member_id: memberId, p_effect_ids: [...effectIds] });
  if (error) throw error;
  return data;
}

/**
 * Claims each ruling on the server, one call per character, and returns the ones this roll won. A failed claim (offline, refused)
 * returns none: the roll is made without the rulings, which stay waiting, and the player is told. Shared by every roll that takes
 * rulings (`promptRoll`, the AI table).
 */
export async function claimOneShots(oneShots: RollPromptArgs["oneShots"]): Promise<RollPromptArgs["oneShots"]> {
  const byMember = new Map<string, string[]>();
  for (const o of oneShots) byMember.set(o.claim.member, [...(byMember.get(o.claim.member) ?? []), o.claim.effect]);
  try {
    const won = new Set<string>();
    for (const [member, effects] of byMember) for (const id of await claimNextRollEffects(member, effects)) won.add(id);
    return oneShots.filter((o) => won.has(o.claim.effect));
  } catch (e) {
    reportHandledError(e instanceof Error ? e : new Error("Claiming a ruling for the next roll failed"), "promptRoll");
    toast.info("The roll was made without your DM's ruling; it is still waiting.");
    return [];
  }
}

/**
 * Makes typed faces fit the roll now decided: keeps the typed ones in order, drops any the roll no longer needs, and throws
 * the ones it now needs and the player never typed (a ruling shown in the prompt was lost, and the roll is still advantage by
 * a feature: the prompt asked for one die, the roll needs two). `rolled` is the size of the first die thrown for the player.
 * Here, beside the claim, because only a lost claim needs it: `promptRoll` loads both on demand.
 */
export function fitFaces(
  rules: Pick<DiceRules, "facesNeeded">,
  counts: Partial<Record<DieSize, number>>,
  plan: Pick<RollPlan, "mode">,
  faces: RolledFaces,
  throwDie: (sides: number) => number,
): { faces: RolledFaces; rolled: DieSize | null } {
  let rolled: DieSize | null = null;
  const fitted: RolledFaces = {};
  for (const sides of ALL_DICE) {
    const n = counts[sides] ?? 0;
    if (n <= 0) continue;
    const typed = faces[sides];
    const need = rules.facesNeeded(sides, n, plan.mode);
    const list = (typed ?? []).slice(0, need);
    while (list.length < need) {
      list.push(throwDie(sides));
      rolled ??= sides;
    }
    fitted[sides] = list;
  }
  return { faces: fitted, rolled };
}
