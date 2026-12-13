import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import RunnerToolsContent from "./RunnerToolsContent.vue";
import { useRunnerAutopilot } from "@/composables/encounters/useRunnerAutopilot";
import { useLookupUiStore } from "@/stores/ui/lookup";

const stubs = { RunnerBossMechanics: true, RunnerDmTools: true, RunnerSpawnPanel: true, DmNoteBox: true };

beforeEach(() => {
  setActivePinia(createPinia());
  useRunnerAutopilot().value = false;
});

// #1021 row 5a: on the phone and the Play screen this is the only Autopilot switch there is.
describe("RunnerToolsContent", () => {
  it("its Autopilot switch turns on the flag the runner's turn loop reads", async () => {
    const wrapper = mount(RunnerToolsContent, { props: { encounterId: "e1", selectedTrapId: null }, global: { stubs } });
    await wrapper.find('[data-testid="runner-autopilot"] input, input[data-testid="runner-autopilot"]').setValue(true);
    expect(useRunnerAutopilot().value).toBe(true);
  });

  // Bug caught: the phone's runner, which covers the top bar, having no way into Look up mid-fight.
  it("its Look up entry opens the Look up tab", async () => {
    const wrapper = mount(RunnerToolsContent, { props: { encounterId: "e1", selectedTrapId: null }, global: { stubs } });
    await wrapper.find('[data-testid="runner-lookup"]').trigger("click");
    expect(useLookupUiStore().open).toBe(true);
  });
});
