// The rations the played character eats on the road, read and written with the service role (#1222, story 8).
//
// Like `handsIo.ts`: the handler has checked the caller runs this campaign's table, and every query carries the
// campaign itself, so a row of another campaign is never read or written. The decision is `_shared/agent/rations.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid } from "../../../src/lib/library/contentIdentity.ts";
import { rationItemIds } from "../../../src/lib/travel/provisions.ts";
import type { RulesetKey } from "../../../src/types/ruleset.types.ts";
import type { AppliedCondition } from "../../../src/types/condition.types.ts";
import { mealsLine, planMeals, type PackRow } from "../_shared/agent/rations.ts";
import { foodEdition } from "./travelRows.ts";

/**
 * Whether this campaign switched on the optional rule "Rations on the Road" (the caller checks its game system has
 * the rule written for it). The same reading the travel map makes (`travelMapFrom`).
 */
async function countsFood(admin: SupabaseClient, campaignId: string): Promise<boolean> {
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

/** A meal is planned again this many times when what it read moved before it was taken; then it is given up. */
const MEAL_ATTEMPTS = 3;

/**
 * The character eats a ration a day for `days` days on the road: from their own pack, then the party stash, and a day
 * with nothing adds to their run without food and costs Exhaustion by the campaign's edition (hunger is a table rule,
 * `useRuleset.ts`). Returns the line the player reads, or null when the campaign does not count food or there was
 * nothing to say. Throws when it could not be written.
 *
 * The meal is taken by `take_rations` in one transaction, against the rows as they stand: one that moved since it was
 * read (a ration handed over meanwhile) refuses it, and the meal is read and planned again.
 */
export async function eatOnTheRoad(
  admin: SupabaseClient,
  input: { campaignId: string; memberId: string; gameSystem: string | null; days: number },
): Promise<string | null> {
  const { campaignId, memberId } = input;
  const edition = foodEdition(input.gameSystem);
  if (edition === null || !(await countsFood(admin, campaignId))) return null;
  for (let attempt = 1; ; attempt++) {
    const line = await tryMeal(admin, { campaignId, memberId, edition, days: input.days });
    if (line !== MOVED) return line;
    if (attempt >= MEAL_ATTEMPTS) throw new Error("the rations kept moving while the meal was taken");
  }
}

const MOVED = Symbol("moved");

async function tryMeal(
  admin: SupabaseClient,
  input: { campaignId: string; memberId: string; edition: RulesetKey; days: number },
): Promise<string | null | typeof MOVED> {
  const { campaignId, memberId } = input;
  const [member, pack] = await Promise.all([
    admin.from("party_members").select("name, con, conditions, days_without_food").eq("id", memberId).eq("campaign_id", campaignId).maybeSingle(),
    admin.from("party_inventory").select("id, quantity, quality, item_id, library_item_id, carried_by").eq("campaign_id", campaignId).or(`carried_by.eq.${memberId},carried_by.is.null`).gt("quantity", 0),
  ]);
  if (member.error) throw member.error;
  if (pack.error) throw pack.error;
  if (member.data === null) throw new Error("the played character is not of this campaign");
  if (!Array.isArray(member.data.conditions)) throw new Error("the character's conditions are not a list");

  const rows = (pack.data ?? []) as PackRow[];
  const conditions = member.data.conditions as AppliedCondition[];
  const run = member.data.days_without_food as number;
  const plan = planMeals({
    days: input.days,
    eater: { id: memberId, name: member.data.name as string, con: member.data.con as number, ruleset: input.edition, conditions, daysWithoutFood: run },
    rows,
    rationIds: await rationsAmong(admin, rows),
  });

  const seen = new Map(rows.map((r) => [r.id, r.quantity]));
  const takes = plan.rows.flatMap(({ id, newQuantity }) => {
    const had = seen.get(id);
    return had === undefined || had === newQuantity ? [] : [{ id, taken: had - newQuantity, seen: had }];
  });
  if (takes.length > 0 || plan.member !== null) {
    const { error } = await admin.rpc("take_rations", {
      p_campaign_id: campaignId,
      p_takes: takes,
      p_member_id: memberId,
      p_seen_run: run,
      p_seen_conditions: conditions,
      p_run: plan.member === null ? run : plan.member.days_without_food,
      p_conditions: plan.member === null ? conditions : plan.member.conditions,
    });
    if (error && error.code === "40001") return MOVED;
    if (error) throw error;
  }
  return mealsLine(member.data.name as string, plan);
}
