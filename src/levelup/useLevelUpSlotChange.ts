import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";
import type { Json } from "@/types/database.generated";
import type { SpellSlotEntry } from "@/types/party.types";
import type { LevelUpSpellRequirementArgs } from "./useLevelUpSpellRequirements";

/** Root key, so a rejected level-up can refresh every read of it. */
export const LEVEL_UP_SPELL_SLOTS_KEY = "levelUpSpellSlots";

export interface LevelUpSlotChange {
  before: SpellSlotEntry[];
  after: SpellSlotEntry[];
}

const POOLS: readonly string[] = ["spellcasting", "pact", "temporary"];
const RECOVERIES: readonly string[] = ["short", "long", "none"];

function isRecord(value: Json | undefined): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function entriesOf(value: Json | undefined, which: string): SpellSlotEntry[] {
  if (!Array.isArray(value)) throw new Error(`level_up_spell_slots.${which} is not a list`);
  return value.map((raw) => {
    if (
      !isRecord(raw)
      || typeof raw.level !== "number" || typeof raw.max !== "number" || typeof raw.used !== "number"
      || typeof raw.pool !== "string" || !POOLS.includes(raw.pool)
      || typeof raw.recovery !== "string" || !RECOVERIES.includes(raw.recovery)
    ) {
      throw new Error(`level_up_spell_slots.${which} holds an entry that is not a spell slot`);
    }
    return {
      level: raw.level,
      max: raw.max,
      used: raw.used,
      pool: raw.pool as SpellSlotEntry["pool"],
      recovery: raw.recovery as SpellSlotEntry["recovery"],
    };
  });
}

async function fetchSlotChange(args: LevelUpSpellRequirementArgs): Promise<LevelUpSlotChange> {
  if (!args.memberId || args.newClassLevel === null || !args.definitionKind || !args.definitionId) {
    throw new Error("level_up_spell_slots needs a character, a class level and a class definition; enabled guarantees them");
  }
  const { data, error } = await supabase.rpc("level_up_spell_slots", {
    p_member_id: args.memberId,
    p_new_class_level: args.newClassLevel,
    p_definition_kind: args.definitionKind,
    p_definition_id: args.definitionId,
    p_subclass_definition_id: args.subclassDefinitionId ?? undefined,
  });
  if (error) throw error;
  if (!isRecord(data)) throw new Error("level_up_spell_slots returned no answer");
  return { before: entriesOf(data.before, "before"), after: entriesOf(data.after, "after") };
}

const POOL_LABEL: Record<SpellSlotEntry["pool"], string> = {
  spellcasting: "",
  pact: "pact ",
  temporary: "temporary ",
};

/**
 * What a level-up adds to the slots, per pool AND level (a Warlock's pact slot and a Wizard's spellcasting slot can
 * share a level, and a gain in one is not a gain in the other). Null when nothing grows.
 */
export function slotChangeSummary(change: LevelUpSlotChange): string | null {
  const gains: string[] = [];
  for (const slot of change.after) {
    const old = change.before.find((s) => s.pool === slot.pool && s.level === slot.level);
    const label = `${POOL_LABEL[slot.pool]}level-${slot.level}`;
    if (!old) gains.push(`${slot.max}× ${label}`);
    else if (slot.max > old.max) gains.push(`+${slot.max - old.max} ${label}`);
  }
  if (gains.length === 0) return null;
  return `Spell slots: ${gains.join(", ")}`;
}

/**
 * The slots before and after this level-up, read from the function that derives a character's slots (#1323), so a
 * multiclass sum, Pact Magic and a subclass's table are the database's answer and never a copy of it. Never cached:
 * the class tables behind it can change under an open tab. It is information only, so nothing waits on it.
 */
export function useLevelUpSlotChange(args: MaybeRefOrGetter<LevelUpSpellRequirementArgs>) {
  const query = useQuery({
    queryKey: computed(() => {
      const a = toValue(args);
      return [
        LEVEL_UP_SPELL_SLOTS_KEY,
        a.memberId, a.newClassLevel, a.definitionKind, a.definitionId, a.subclassDefinitionId,
      ] as const;
    }),
    queryFn: () => fetchSlotChange(toValue(args)),
    enabled: () => {
      const a = toValue(args);
      return !!a.memberId && a.newClassLevel !== null && !!a.definitionKind && !!a.definitionId;
    },
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return {
    change: computed(() => query.data.value ?? null),
    error: computed(() => query.error.value),
  };
}
