/**
 * A page's side of "a card that fills the form open on the page" (#1270), the reverse of `useAskPrefill`: that one hands
 * a request to a screen, this one lets a card hand a generated result to a form. The form registers while it is open
 * (`active`, default: while the component is mounted) and is gone when it closes.
 *
 * Registering makes an instance token for this one form, and `bind` turns it into the `target` the page passes to its
 * Generate button (`openGenerator(id, { target: bind(...) })`). The card then fills this instance, or a later form of
 * the same record (`record`, the id of the record the form edits): a DM who closes the editor mid-run finds the result
 * filled in when they open that record's editor again. A form of another record is never filled by it, and a result
 * for a record not yet made is shown on the card (`landInForm`), not kept for the next new form.
 *
 * `apply` writes the values into the form's own state and nothing else: no record is saved and nothing navigates, the
 * DM reviews the form and saves it as always.
 */
import { nextTick, ref, watch } from "vue";
import type { AskRecordRef, AskRecordType } from "@edge-shared/agent/askContract";
import { useAskFormFillStore, type FormFiller } from "@/stores/ui/askFormFill";

export function useAskFormFill<R, C = undefined>(
  generatorId: string,
  filler: FormFiller<R, C>,
  active: () => boolean = () => true,
  /** The id of the record this form edits, or null while it is a record not yet made (or not yet loaded). */
  record: () => string | null = () => null,
): {
  /** The card's `target` for this form: `type` is the nearest record type (the card never reads it), `name` what the quote shows. */
  bind: (type: AskRecordType, name: string) => AskRecordRef | undefined;
} {
  const store = useAskFormFillStore();
  const instance = ref<string | null>(null);
  // A closed form is `undefined`; an open one is the record it edits, so a record that loads after the form mounts
  // (a phone's editor) registers again under its id.
  watch(
    () => (active() ? record() : undefined),
    (editing, _before, onCleanup) => {
      if (editing === undefined) return;
      const token = store.register(generatorId, filler, editing);
      instance.value = token;
      const waiting = store.takeHeld(generatorId, editing);
      // After setup, so a page that declares its form below this call has it by the time the result lands.
      if (waiting !== undefined) void nextTick(() => filler.apply(waiting as R));
      onCleanup(() => {
        store.unregister(token);
        if (instance.value === token) instance.value = null;
      });
    },
    { immediate: true },
  );
  return {
    bind: (type, name) => (instance.value === null ? undefined : { type, id: instance.value, name }),
  };
}
