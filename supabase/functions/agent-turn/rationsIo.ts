// The rations the played character eats on the road, read and written with the service role (#1222, story 8).
//
// Like `handsIo.ts`: the handler has checked the caller runs this campaign's table, and every query carries the
// campaign itself, so a row of another campaign is never read or written. The decision is `_shared/agent/rations.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../../src/lib/library/contentIdentity.ts";
import { rationItemIds } from "../../../src/lib/travel/provisions.ts";
import { isRulesetKey } from "../../../src/types/ruleset.types.ts";
import type { AppliedCondition } from "../../../src/types/condition.types.ts";
import { mealsLine, planMeals, type PackRow } from "../_shared/agent/rations.ts";
import { foodEdition } from "./travelRows.ts";

/**
 * Whether this campaign counts food: the optional rule "Rations on the Road" is switched on and its game system has
 * the rule written for it. The same reading the travel map makes (`travelMapFrom`).
 */
async function countsFood(admin: SupabaseClient, campaignId: string, gameSystem: string | null): Promise<boolean> {
  if (foodEdition(gameSystem) === null) return false;
  const { data, error } = await admin.from("campaign_rules").select("enabled").eq("campaign_id", campaignId).eq("rule_key", "rations").maybeSingle();
  if (error) throw error;
  return data !== null && data.enabled === true;
}

/** Of the items these rows link to, the ones that are a day's ration (`is_ration`): never recognised by name. */
async function rationsAmong(admin: SupabaseClient, rows: readonly PackRow[]): Promise<Set<string>> {
  const ids = [...new Set(rows.flatMap((r) => [r.item_id, r.library_item_id]).filter((id): id is string => id !== null))];
  const own = ids.filter((id) => isUuid(id));
  const shared = ids.filter((id) => !isUuid(id));
  const [mine, library] = await Promise.all([
    own.length === 0 ? Promise.resolve({ data: [], error: null }) : admin.from("items").select("id, is_ration").in("id", own).eq("is_ration", true),
    shared.length === 0 ? Promise.resolve({ data: [], error: null }) : admin.from("library_items").select("id, is_ration").in("id", shared).eq("is_ration", true),
  ]);
  if (mine.error) throw mine.error;
  if (library.error) throw library.error;
  return rationItemIds([...(mine.data ?? []), ...(library.data ?? [])] as { id: string; is_ration: boolean }[]);
}

/**
 * The character eats a ration a day for `days` days on the road: from their own pack, then the party stash, and a day
 * with nothing adds to their run without food and costs Exhaustion by the edition. Returns the line the player reads,
 * or null when the campaign does not count food or there was nothing to say. Throws when it could not be written.
 */
export async function eatOnTheRoad(
  admin: SupabaseClient,
  input: { campaignId: string; memberId: string; gameSystem: string | null; days: number },
): Promise<string | null> {
  const { campaignId, memberId } = input;
  if (!(await countsFood(admin, campaignId, input.gameSystem))) return null;

  const [member, pack] = await Promise.all([
    admin.from("party_members").select("name, con, ruleset, conditions, days_without_food").eq("id", memberId).eq("campaign_id", campaignId).maybeSingle(),
    admin.from("party_inventory").select("id, quantity, quality, item_id, library_item_id, carried_by").eq("campaign_id", campaignId).or(`carried_by.eq.${memberId},carried_by.is.null`).gt("quantity", 0),
  ]);
  if (member.error) throw member.error;
  if (pack.error) throw pack.error;
  if (member.data === null) throw new Error("the played character is not of this campaign");
  if (!isRulesetKey(member.data.ruleset)) throw new Error(`the character plays by an unknown ruleset: ${member.data.ruleset}`);
  if (!Array.isArray(member.data.conditions)) throw new Error("the character's conditions are not a list");

  const rows = (pack.data ?? []) as PackRow[];
  const plan = planMeals({
    days: input.days,
    eater: {
      id: memberId,
      name: member.data.name as string,
      con: member.data.con as number,
      ruleset: member.data.ruleset,
      conditions: member.data.conditions as AppliedCondition[],
      daysWithoutFood: member.data.days_without_food as number,
    },
    rows,
    rationIds: await rationsAmong(admin, rows),
  });

  // The rows first: what was eaten is gone before hunger is charged for what was not.
  for (const { id, newQuantity } of plan.rows) {
    const write = newQuantity > 0
      ? await admin.from("party_inventory").update({ quantity: newQuantity }).eq("id", id).eq("campaign_id", campaignId)
      : await admin.from("party_inventory").delete().eq("id", id).eq("campaign_id", campaignId);
    if (write.error) throw write.error;
  }
  if (plan.member !== null) {
    const { error } = await admin.from("party_members").update(plan.member).eq("id", memberId).eq("campaign_id", campaignId);
    if (error) throw error;
  }
  return mealsLine(member.data.name as string, plan);
}
