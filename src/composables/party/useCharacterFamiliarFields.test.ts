import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { effectScope, nextTick, reactive, ref } from "vue";
import { CHARACTER_BACKSTORY_FORM, CHARACTER_NAME_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";
import { useCharacterBackstoryField, useCharacterNameField } from "./useCharacterFamiliarFields";

describe("a character form's fields for the Familiar", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bugs caught: the name written nowhere, the species not told to the card, or a field off screen still written to.
  it("takes a name and tells the species while the field is on screen, and not after", async () => {
    const f = reactive({ name: "", species_id: "elf" as string | null });
    const shown = ref(true);
    const scope = effectScope();
    scope.run(() => useCharacterNameField(f, () => shown.value));
    const forms = useAskFormFillStore();
    const form = forms.newest<string, { speciesId: string | null }>(CHARACTER_NAME_FORM)!;
    expect(form.context()).toEqual({ speciesId: "elf" });
    form.apply("Thal");
    expect(f.name).toBe("Thal");
    shown.value = false;
    await nextTick();
    expect(forms.newest(CHARACTER_NAME_FORM)).toBeNull();
    scope.stop();
  });

  // Bug caught: the notes written but the editor not made again, so it keeps showing the old text and saves over the hook.
  it("appends to the notes and asks for the editor again", () => {
    const f = reactive({ notes: "Born at sea." });
    const scope = effectScope();
    const field = scope.run(() => useCharacterBackstoryField(f))!;
    useAskFormFillStore().newest<string, undefined>(CHARACTER_BACKSTORY_FORM)!.apply("A hook");
    expect(f.notes).toContain("Born at sea.");
    expect(f.notes).toContain("A hook");
    expect(field.notesRevision.value).toBe(1);
    scope.stop();
  });
});
