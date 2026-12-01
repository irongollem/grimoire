import type { AbilityKey, PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

/**
 * A tracker level's effect in the plain words the rule generator writes and rules saved before #911 wave 7 held: a type, a
 * number, a scope. Not what is stored any more (levels hold the engine's `PassiveEffect`s); this is the one place the old
 * words become the new, for the generator's output and for a backup, bundle or copy written before. It mirrors the SQL
 * `pg_temp.effects` of migration `20261201181921_custom_rules_apply` exactly, which converted the stored rows.
 */
export interface DraftEffect {
  type: string;
  label?: string;
  value?: number;
  scope?: string;
  ability?: string;
  dcBase?: number;
  dcAddTracker?: boolean;
}

const ABILITY_KEYS: readonly AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

function abilityOf(value: unknown): AbilityKey | null {
  const lower = typeof value === "string" ? value.trim().toLowerCase() : "";
  return ABILITY_KEYS.find((key) => key === lower) ?? null;
}

function abilitiesOf(scope: string | undefined): { abilities?: AbilityKey[] } {
  const list = (scope === undefined ? "" : scope)
    .split(/[,;/ ]+/)
    .map((part) => abilityOf(part))
    .filter((key): key is AbilityKey => key !== null);
  return list.length > 0 ? { abilities: list } : {};
}

function effectOf(draft: DraftEffect): PassiveEffect | null {
  switch (draft.type) {
    case "speed":
      return typeof draft.value === "number" && draft.value !== 0
        ? { kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -Math.abs(draft.value) }] }
        : null;
    case "disadvantage_checks":
      return { kind: "d20_mode", mode: "disadvantage", test: { roll: "check", ...abilitiesOf(draft.scope) } };
    case "disadvantage_saves":
      return { kind: "d20_mode", mode: "disadvantage", test: { roll: "save", ...abilitiesOf(draft.scope) } };
    case "exhaustion":
      return typeof draft.value === "number" && draft.value >= 1 && draft.value <= 6 ? { kind: "condition", name: "Exhaustion", level: Math.round(draft.value) } : null;
    case "save": {
      const ability = abilityOf(draft.ability);
      if (ability === null) return null;
      // A save named no moment to roll it; a long rest is when a tracker of this kind is checked.
      return {
        kind: "prompt_save",
        trigger: "long_rest",
        ability,
        on_fail: [],
        dc: [{ kind: "flat", value: typeof draft.dcBase === "number" ? Math.round(draft.dcBase) : 10 }, ...(draft.dcAddTracker === true ? [{ kind: "tracker" as const }] : [])],
      };
    }
    case "note":
      return nonBlank(draft.label) ? { kind: "note", text: draft.label } : null;
    default:
      return null;
  }
}

function nonBlank(text: string | undefined): text is string {
  return text !== undefined && text.trim() !== "";
}

/**
 * The engine's effects for a level's draft effects, in the draft's order. An effect with no number of its own, or one whose words
 * said more than its kind, keeps the words as a note right after it. A draft the engine has no word for is left out.
 */
export function passiveEffectsFromDraft(list: readonly DraftEffect[]): PassiveEffect[] {
  const out: PassiveEffect[] = [];
  for (const draft of list) {
    const effect = effectOf(draft);
    if (effect !== null) out.push(effect);
    if (draft.type !== "note" && nonBlank(draft.label)) out.push({ kind: "note", text: draft.label });
  }
  return out;
}
