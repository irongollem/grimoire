/**
 * The forms open on the page that an Ask card can fill (#1270): an editor's own Generate (a new NPC, monster or spell)
 * and the calendar's Draft with AI do not make a record, they write into the form the DM is looking at. The page
 * registers a filler while its form is open (`useAskFormFill`) and gets an instance token for that one form; the card
 * it opens carries the token, and the card's adapter finds the filler by it and hands it the generated values. Not a
 * filter and not persisted.
 *
 * The token is the point. A result applies to the form instance that opened the card, or to a later form of the SAME
 * record, and to no other: a form of the same kind for another record (an existing NPC's, after a cancelled new-NPC
 * run) is not the one the DM asked.
 *
 * A form of an existing record says which record (`record`). When that form closes before the run ends (the DM went on
 * with the session), the result waits here for that record and fills its form the next time it opens, or at once if it
 * is already open again; the DM still reviews and saves it there. A form of a record not yet made has no record to
 * wait for, so a result for it is shown on the card instead (`landInForm`), never handed to the next new form.
 * Memory only: a reload drops a waiting result, and the card's copy of the values is the backstop.
 */
import { defineStore } from "pinia";
import { shallowRef } from "vue";

/** What a page gives the card for one generator: what the form knows (`context`) and how it takes a result (`apply`). */
export interface FormFiller<R, C = undefined> {
  context: () => C;
  apply: (result: R) => void;
}

/** Every token starts with this, so a card's `target.id` is recognisably a form instance and never a record id. */
export const FORM_INSTANCE_PREFIX = "form:";

/** Where a finished result went: into an open form, waiting for its record's form, or nowhere it can go. */
export type Delivery = "filled" | "held" | "lost";

interface Registered {
  generatorId: string;
  record: string | null;
  filler: FormFiller<unknown, unknown>;
}

/** A character form's Name field, open on screen: the player's Name card writes into it. */
export const CHARACTER_NAME_FORM = "character-name";
/** A character form's backstory notes, open on screen: a rolled Backstory hook is added to them. */
export const CHARACTER_BACKSTORY_FORM = "character-backstory";

/** What the Name card reads off the open character: the species chosen so far. */
export interface CharacterNameContext {
  speciesId: string | null;
}

const heldKey = (generatorId: string, record: string | null) => `${generatorId}|${record}`;

export const useAskFormFillStore = defineStore("ui:askFormFill", () => {
  // Replaced, never mutated, so a quote reading `fillerFor` re-runs when a form opens or closes.
  const forms = shallowRef<Readonly<Record<string, Registered>>>({});
  /** The record each instance was for, kept after it closes so a late result still knows where it belongs. */
  const recordOf = new Map<string, { generatorId: string; record: string | null }>();
  /** Results whose form closed, by generator and record, until that record's form opens. */
  const held = new Map<string, unknown>();
  let sequence = 0;

  /**
   * The id pairs a generator with its form, so the types on both sides are the one `R` and `C` that generator's
   * adapter and its page agree on; the store holds them as `unknown` and each side narrows with the same pair.
   * `record` is the id of the record the form edits, or null for a form of a record not yet made.
   * Returns the form's instance token.
   */
  function register<R, C>(generatorId: string, filler: FormFiller<R, C>, record: string | null = null): string {
    sequence += 1;
    const instance = `${FORM_INSTANCE_PREFIX}${sequence}`;
    recordOf.set(instance, { generatorId, record });
    forms.value = {
      ...forms.value,
      [instance]: { generatorId, record, filler: { context: filler.context, apply: (result) => filler.apply(result as R) } },
    };
    return instance;
  }

  function unregister(instance: string): void {
    if (!(instance in forms.value)) return;
    const { [instance]: _gone, ...rest } = forms.value;
    forms.value = rest;
  }

  /** The filler of exactly this form instance, or null when it is gone, was never one, or is another generator's. */
  function fillerFor<R, C>(generatorId: string, instance: string | null): FormFiller<R, C> | null {
    if (instance === null) return null;
    const found = forms.value[instance];
    if (!found || found.generatorId !== generatorId) return null;
    const { filler } = found;
    return { context: () => filler.context() as C, apply: (result) => filler.apply(result) };
  }

  /** The form of this generator that opened last and is still open, or null: for a card no page asked for. */
  function newest<R, C>(generatorId: string): (FormFiller<R, C> & { instance: string }) | null {
    // The tokens are not integers, so the keys keep the order the forms registered in.
    const instance = Object.keys(forms.value).filter((key) => forms.value[key]?.generatorId === generatorId).at(-1);
    if (instance === undefined) return null;
    const filler = fillerFor<R, C>(generatorId, instance);
    return filler === null ? null : { ...filler, instance };
  }

  /**
   * Hands a finished result to the form it was for: that instance if open, else an open form of the same record,
   * else it waits for that record's form. "lost" when the instance was another generator's, unknown, or for a record
   * not yet made, so the caller shows the values instead.
   */
  function deliver(generatorId: string, instance: string | null, result: unknown): Delivery {
    const open = fillerFor<unknown, unknown>(generatorId, instance);
    if (open !== null) {
      open.apply(result);
      return "filled";
    }
    const was = instance === null ? undefined : recordOf.get(instance);
    if (!was || was.generatorId !== generatorId || was.record === null) return "lost";
    const reopened = Object.values(forms.value).find((f) => f.generatorId === generatorId && f.record === was.record);
    if (reopened) {
      reopened.filler.apply(result);
      return "filled";
    }
    held.set(heldKey(generatorId, was.record), result);
    return "held";
  }

  /** The result waiting for this record's form, taken (it fills one form once), or undefined. */
  function takeHeld(generatorId: string, record: string | null): unknown {
    // Nothing is held for a record not yet made (`deliver` refuses), so null finds nothing.
    const key = heldKey(generatorId, record);
    const result = held.get(key);
    held.delete(key);
    return result;
  }

  return { forms, register, unregister, fillerFor, newest, deliver, takeHeld };
});
