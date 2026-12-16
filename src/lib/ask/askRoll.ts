/**
 * The roll route of a card (#1449 round 4a, design frames 02 and 03): how a generator that can be rolled and written has
 * one card with two routes. Roll asks no model and costs nothing; it lands a *rolled preview* the DM picks at before
 * anything is saved ("Rolled · not saved yet"), and Create saves it exactly as the AI route's result is saved.
 *
 * Beside `askAdapter.ts`, not inside it: the AI contract is quote → run/preview, priced and gated; this one has no price,
 * no gate and no quote. A rolled preview is a list of parts, each from one named table:
 *  - a die rerolls that part alone (a new seed for it); a pin keeps it; Roll again rerolls every unpinned part;
 *  - a part's value can be typed over, and a typed-over part is kept (it counts as pinned);
 *  - Create saves the parts as they stand (`create`), and the rolled record has `ai_provenance` null (ruling Q3);
 *  - the preview may offer `fleshOut`: the rows become the AI card's inputs, drawn only at Everything. A card whose own
 *    generator has no AI route (Tavern, Shop, Wilderness encounter) names the one that has (`generator`: location, encounter).
 *
 * Seeds are the conversation's: it hands `roll` one seed, and `reroll` a fresh one per part, so a part's value is a pure
 * function of (its table, its seed) and a re-render never rerolls it.
 */
import type { AskProposal } from "@edge-shared/agent/askContract";
import type { AskChoices, AskRunPart, AskRunResult } from "@/lib/ask/askAdapter";

/** One row of a rolled preview. */
export interface RolledPart {
  /** Stable within the draft ("name", "occupation", "quirk"): what pin, reroll and typing over name. */
  key: string;
  /** The row's label ("Occupation"). */
  label: string;
  /** What was rolled, or what the DM typed over it. */
  value: string;
  /** The table it came from, as small print under the row ("Grimoire Tables · Quirks"); null for a row with no table (typed by the DM). */
  source: string | null;
  /** A link under the row's small print to the record it names (a wilderness situation's creature); cleared when the DM types over the row. */
  link?: { label: string; to: string };
  /** Whether a die is drawn on the row: false for a part nothing can reroll (a species the DM picked on the card). */
  rollable: boolean;
  /**
   * A row derived from another one (a shop's stock follows its kind): the card calls `reroll` for it again, whatever seed,
   * whenever the row it follows is rerolled or typed over, unless the DM pinned or typed over this one. It has no die.
   */
  follows?: string;
  /** Create does not refuse on this row being empty (a tavern with no keeper). */
  optional?: true;
  /** The record the row stands for, when it stands for one (a hoard's item: its catalogue reference). Create reads it; absent on a row that is only text. */
  ref?: string;
}

/** A button on a rolled preview beyond Create / Roll again / Discard: Copy, "Pin to a notice board". Press once or many times as `repeatable` says. */
export interface RolledAction {
  label: string;
  /** What the button says once it has run ("Copied"). */
  doneLabel: string;
  /** Runs with the parts as they stand. A failed part leaves the button pressable again. */
  run(parts: readonly RolledPart[]): Promise<AskRunPart>;
}

/** A rolled preview held for the DM's yes. */
export interface RolledDraft {
  /** What Create says ("Create NPC", "Add as item"). Empty when the draft has no `create` (a rumour). */
  action: string;
  /** What it makes, for the discard line and the folded notes ("NPC", "trinket"). */
  noun: string;
  /** The headline: the part whose value names the thing ("name"), or null for a card whose rows are the whole of it. */
  titleKey: string | null;
  /**
   * A headline made of several rows ("The {name_first} {name_second}"), `{key}` standing for the row of that key, used when
   * `titleKey` is null. Rows it names are not optional; the card and Create both read it through `titleFromTemplate`.
   */
  titleTemplate?: string;
  parts: readonly RolledPart[];
  /** A fresh value for one part from a seed, given the other parts as they stand (a name that follows the species). Pure. */
  reroll(key: string, seed: number, parts: readonly RolledPart[]): RolledPart;
  /**
   * Saves the parts as they stand. Resolves with `record: null` and a failed part when nothing was saved; never throws for that.
   * Absent on a draft that makes no record (a rumour: it is copied or pinned): the card draws no Create then.
   */
  create?(parts: readonly RolledPart[]): Promise<AskRunResult>;
  /**
   * Whether Create is offered for the rows as they stand (a wilderness situation that names no creature can only be
   * copied). Asked again after every change; absent means always. `create` still refuses on its own: this only hides the button.
   */
  canCreate?(parts: readonly RolledPart[]): boolean;
  /** Extra buttons (Copy, Pin to a notice board). */
  actions?: readonly RolledAction[];
  /** The hand-off to the AI route: the proposal's concept and inputs the rows become. Absent where the generator has no AI route. */
  fleshOut?(parts: readonly RolledPart[]): { concept: string; inputs: Record<string, unknown>; generator?: string };
}

/** A book whose tables the roll needs and the campaign has not switched on. */
export interface RollNeedsBook {
  slug: string;
  title: string;
}

export type RollOutcome =
  | { ok: true; draft: RolledDraft }
  /** The tables are not here yet: the card says so with "Switch it on", and Roll works once they are. */
  | { ok: false; needsBook: RollNeedsBook }
  | { ok: false; result: AskRunResult };

/** The roll route of an `AskAdapter` for a generator that has one. */
export interface AskRoller {
  /** Rolls every part from `seed`, from the same inputs and yes or no lines the AI route reads. Spends nothing. */
  roll(proposal: AskProposal, choices: AskChoices | undefined, seed: number): Promise<RollOutcome>;
}

/** The generators that are only rolled (no AI route, no inputs): Trinket and Rumour open straight on a rolled preview. */
export type RollOnlyId = "trinket" | "rumour";

export interface RollOnlyGenerator {
  id: RollOnlyId;
  /** Rolls from `seed`. Spends nothing. */
  roll(seed: number): Promise<RollOutcome>;
}

/** The headline a `titleTemplate` makes from the rows as they stand; a row that is not there or is empty reads as nothing. */
export function titleFromTemplate(template: string, parts: readonly Pick<RolledPart, "key" | "value">[]): string {
  return template
    .replace(/\{(\w+)\}/g, (_match, key: string) => parts.find((p) => p.key === key)?.value.trim() ?? "")
    .replace(/\s+/g, " ")
    .trim();
}
