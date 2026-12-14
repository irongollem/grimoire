import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getConditionDescription } from "@/rules/conditions";
import { useLookupUiStore } from "@/stores/ui/lookup";
import type { AppliedCondition } from "@/types/condition.types";
import ConditionEditor from "./ConditionEditor.vue";

vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2024") }) }));

const mountEditor = (condition: AppliedCondition | null) =>
  mount(ConditionEditor, {
    props: { open: true, anchor: null, condition, others: [], concentrationOf: () => null },
    global: { stubs: { teleport: true } },
  });

beforeEach(() => setActivePinia(createPinia()));

describe("ConditionEditor rule text (#1437)", () => {
  // Bug caught: the rule living only in the chip's hover tooltip, which a tablet cannot show, or read from the wrong edition.
  it("shows the open condition's rule in the table's edition", () => {
    expect(getConditionDescription("Stunned", "2024")).not.toBe(getConditionDescription("Stunned", "2014"));
    const shown = mountEditor({ name: "Stunned" }).find("[data-testid=condition-rule]").element.textContent;
    expect(shown).toBe(getConditionDescription("Stunned", "2024"));
  });

  // Bug caught: the link reading the wrong condition or level, or the popover staying over the panel it opened.
  it("opens that condition in Look up and closes itself", async () => {
    const editor = mountEditor({ name: "Exhaustion", level: 3 });
    await editor.find("[data-testid=lookup-name]").trigger("click");
    expect(useLookupUiStore().subject).toEqual({ kind: "condition", name: "Exhaustion", level: 3 });
    expect(editor.emitted("close")).toHaveLength(1);
  });

  // Bug caught: a made-up condition showing its own name as a rule, with a link that finds nothing.
  it("offers no rule and no link for a name the rules do not know", () => {
    const editor = mountEditor({ name: "Burning" });
    expect(editor.find("[data-testid=condition-rule]").exists()).toBe(false);
    expect(editor.find("[data-testid=lookup-name]").exists()).toBe(false);
  });
});
