import { atTheirMaximum } from "@/rules/hpMax";
import type { LookupReaderKind } from "@/lib/search/lookupSubject";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";
import type { RunningEncounterState, RunCombatant } from "@/types/encounter.types";
import { sortCombatantsByInitiative } from "@/rules/combatantSort";
import { nextTurnIndex } from "@/rules/turnOrder";

/**
 * HP-state bucket for a mini-tracker row.
 *
 * Three buckets rather than a raw percentage: the widget is a glance, not the
 * runner, so the DM should read "this one is in trouble" without doing
 * arithmetic on two numbers mid-fight. `downed` is drawn at exactly the same
 * `hp <= 0` boundary `findFirstActiveIndex`/`nextTurnIndex` use to decide who
 * still gets a turn (`src/rules/turnOrder.ts`) — a second HP
 * threshold here that disagreed with the one the turn engine already applies
 * would make "downed" mean two different things on the same card.
 */
export type CombatantHpState = "healthy" | "bloodied" | "downed";

type HeroSheet = Pick<PartyMember, "id" | "current_hp"> & {
  wildshape_state?: Pick<NonNullable<PartyMember["wildshape_state"]>, "beast_hp" | "beast_max_hp"> | null;
};

export interface InitiativeMiniRow {
  instanceId: string;
  name: string;
  /** The record behind the name; null for a companion or a creature made up mid-fight, which have none to read. */
  subject: { kind: LookupReaderKind; id: string } | null;
  type: RunCombatant["type"];
  /** `null` = not yet rolled. Displayed, never coerced — see `RunnerInitiativeField`. */
  initiative: number | null;
  hp: number;
  maxHp: number;
  hpState: CombatantHpState;
  /** This is `active_combatant_index`'s combatant — whose turn it is right now. */
  isActive: boolean;
  /** Who `nextTurn()` would land on. Never true on the active row itself. */
  isNext: boolean;
}

export interface InitiativeMiniState {
  round: number;
  encounterId: string;
  rows: InitiativeMiniRow[];
}

function recordOf({ party_member_id, npc_id, monster_id }: RunCombatant): InitiativeMiniRow["subject"] {
  if (party_member_id) return { kind: "party_member", id: party_member_id };
  if (npc_id) return { kind: "npc", id: npc_id };
  return monster_id ? { kind: "monster", id: monster_id } : null;
}

function deriveHpState(hp: number, maxHp: number): CombatantHpState {
  if (hp <= 0) return "downed";
  // A not-yet-populated `maxHp` (<= 0) would make the ratio below meaningless
  // (and, at exactly 0, a division by zero) rather than merely inaccurate —
  // read that as "healthy" instead of letting a malformed row poison the
  // bucket for a combatant who isn't actually in danger.
  if (maxHp > 0 && hp <= maxHp / 2) return "bloodied";
  return "healthy";
}

/**
 * Turns one `EncounterState` row into the mini-tracker's rows, or `null` when
 * there is nothing worth showing. `null` is the widget's entire self-hiding
 * contract (see `InitiativeMiniWidget.vue`): every early return here is a
 * dashboard that renders no card at all, never an empty one.
 *
 * Ordering and turn math are both delegated rather than re-derived: `sorted`
 * comes from `sortCombatantsByInitiative` (`src/rules/combatantSort.ts`) —
 * the exact comparator the runner, the player stats panel and the player
 * battle map all use, which is what makes `active_combatant_index` mean the
 * same row everywhere — and "who's next" comes from the runner's own
 * `nextTurnIndex` (`src/rules/turnOrder.ts`), wrapping
 * included. Re-implementing either here would risk this card quietly
 * disagreeing with the runner about whose turn it visibly is, which is worse
 * than not showing a mini-tracker at all.
 */
export function deriveInitiativeMiniState(
  state: RunningEncounterState | null,
  ruleset: RulesetKey,
  sheets: readonly HeroSheet[] = [],
): InitiativeMiniState | null {
  if (!state || !state.is_running) return null;
  const live = state.combatants_live;
  if (!live || live.length === 0) return null;
  // A hero's hit points are the sheet's, as in the runner: a change made while the runner is closed never reaches the fight's copy.
  const sheetOf = new Map(sheets.map((s) => [s.id, s]));
  const heroSheet = (c: RunCombatant) => (c.type === "player" ? sheetOf.get(c.party_member_id ?? "") : undefined);
  const current = live.map((c) => {
    const sheet = heroSheet(c);
    return sheet ? { ...c, hp: sheet.current_hp } : c;
  });
  // Hit points are read against each maximum with its own conditions on it (2014 Exhaustion 4 halves it); a beast
  // form has its own pool.
  const combatants = atTheirMaximum(current, ruleset).map((c) => {
    const form = c.type === "player" ? heroSheet(c)?.wildshape_state : c.wildshape;
    return form?.beast_hp != null ? { ...c, hp: form.beast_hp, max_hp: form.beast_max_hp ?? c.max_hp } : c;
  });

  const sorted = sortCombatantsByInitiative(combatants);

  // Defensive clamp, not a `?? 0`: `active_combatant_index` is always in
  // range on the runner's own screen, but this card reads a realtime copy of
  // the row on a *different* screen, and a push racing a `removeCombatant`
  // splice could momentarily hand this widget an index one past the end of a
  // now-shorter list. Clamping keeps the highlight on a real row instead of
  // indexing undefined and crashing the dashboard over a one-tick race.
  const activeIndex = Math.min(Math.max(state.active_combatant_index, 0), sorted.length - 1);

  // `nextTurnIndex` is the runner's own rule, "who can still act and has not this round":
  // alive monsters, or any player (a downed player still gets a turn to roll
  // death saves). It is also where the wrap happens — with nobody left this
  // round it returns the top of the order.
  const step = nextTurnIndex(sorted, activeIndex, state.current_round);
  const nextInstanceId = step ? sorted[step.sortedIndex]?.instance_id : null;

  const rows: InitiativeMiniRow[] = sorted.map((c, index) => ({
    instanceId: c.instance_id,
    name: c.name,
    subject: recordOf(c),
    type: c.type,
    initiative: c.initiative,
    hp: c.hp,
    maxHp: c.max_hp,
    hpState: deriveHpState(c.hp, c.max_hp),
    isActive: index === activeIndex,
    // Excludes the active row itself: with exactly one combatant left able to
    // act, `nextTurnIndex` returns that same index (nowhere else to
    // go), and a single row cannot be both "now" and "next" at once.
    isNext: index !== activeIndex && c.instance_id === nextInstanceId,
  }));

  return { round: state.current_round, encounterId: state.encounter_id, rows };
}
