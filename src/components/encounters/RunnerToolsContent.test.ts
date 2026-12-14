import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import RunnerToolsContent from "./RunnerToolsContent.vue";
import { useLookupUiStore } from "@/stores/ui/lookup";

const stubs = { RunnerDmTools: true, RunnerSpawnPanel: true, DmNoteBox: true };

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("RunnerToolsContent", () => {
  // Decision 6: Autopilot lives in More with a marker by Next turn; a second switch here is a second truth.
  it("has no Autopilot switch of its own", () => {
    const wrapper = mount(RunnerToolsContent, { props: { encounterId: "e1", selectedTrapId: null }, global: { stubs } });
    expect(wrapper.find('[data-testid="runner-autopilot"]').exists()).toBe(false);
    expect(wrapper.text()).not.toMatch(/autopilot/i);
  });

  // Bug caught: the phone's runner, which covers the top bar, having no way into Look up mid-fight.
  it("its Look up entry opens the Look up tab", async () => {
    const wrapper = mount(RunnerToolsContent, { props: { encounterId: "e1", selectedTrapId: null }, global: { stubs } });
    await wrapper.find('[data-testid="runner-lookup"]').trigger("click");
    expect(useLookupUiStore().open).toBe(true);
  });
});
