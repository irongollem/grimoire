/**
 * A character form's side of the player's Familiar (#1449 round 6): while its Name field or its backstory notes are on
 * screen, they are registered for the Familiar to write into. Only a press on the card writes; the form saves as it
 * always does.
 */
import { ref } from "vue";
import { useAskFormFill } from "@/ai/ask/useAskFormFill";
import { appendParagraph } from "@/lib/tiptap/appendParagraph";
import { CHARACTER_BACKSTORY_FORM, CHARACTER_NAME_FORM, type CharacterNameContext } from "@/stores/ui/askFormFill";

export function useCharacterNameField(f: { name: string; species_id: string | null }, active: () => boolean = () => true) {
  useAskFormFill<string, CharacterNameContext>(
    CHARACTER_NAME_FORM,
    { context: () => ({ speciesId: f.species_id }), apply: (name) => { f.name = name; } },
    active,
  );
}

export function useCharacterBackstoryField(f: { notes: string | null }, active: () => boolean = () => true) {
  /** The notes editor reads its value only when it is made, so it is keyed on this and made again after a write. */
  const notesRevision = ref(0);
  useAskFormFill<string>(
    CHARACTER_BACKSTORY_FORM,
    {
      context: () => undefined,
      apply: (hook) => {
        f.notes = appendParagraph(f.notes, hook);
        notesRevision.value += 1;
      },
    },
    active,
  );
  return { notesRevision };
}
