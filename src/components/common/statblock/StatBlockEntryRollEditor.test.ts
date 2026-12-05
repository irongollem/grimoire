import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import StatBlockEntryRollEditor from "./StatBlockEntryRollEditor.vue";
import type { ActionStructure } from "@/types/statBlock.types";

// The editor's watchEffect runs during setup and, for an "options" entry holding no options, seeds two. The helper
// that builds an option was declared below the effect, so opening such an entry threw "Cannot access 'defaultOption'
// before initialization" and the editor never opened (found by the setup-order sweep after DUNGEON-GRIMOIRE-1D).
describe("StatBlockEntryRollEditor on an options entry with no options", () => {
  it("opens with two blank options to fill in", () => {
    const structure = { kind: "options", options: [] } as unknown as ActionStructure;
    const wrapper = mount(StatBlockEntryRollEditor, { props: { structure } });
    expect(wrapper.findAll('[aria-label^="Remove option"]')).toHaveLength(2);
  });
});
