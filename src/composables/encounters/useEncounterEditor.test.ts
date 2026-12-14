import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { useEncounterEditor } from "./useEncounterEditor";
import type { Encounter } from "@/types/encounter.types";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useCreateEncounter: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  useUpdateEncounter: () => ({ mutateAsync: mocks.update, isPending: ref(false) }),
}));

const stored = { id: "e1", name: "Ambush", combatants: [], factions: [], trap_ids: [], library_trap_ids: [] } as unknown as Encounter;

describe("useEncounterEditor", () => {
  it("writes an edit taken back while the save was in flight, so the server does not keep it", async () => {
    let land = () => {};
    mocks.update.mockImplementationOnce(() => new Promise<void>((resolve) => { land = resolve; }));
    mocks.update.mockResolvedValue(undefined);
    let editor!: ReturnType<typeof useEncounterEditor>;
    const wrapper = mount(defineComponent({
      setup() {
        editor = useEncounterEditor(() => stored);
        return () => h("div");
      },
    }));

    editor.form.name = "Ambush at the ford";
    await flushPromises();
    const saving = editor.save();
    editor.form.name = "Ambush";
    await flushPromises();
    land();

    await expect(saving).resolves.toBe("e1");
    expect(mocks.update).toHaveBeenLastCalledWith({ id: "e1", update: expect.objectContaining({ name: "Ambush" }) });
    wrapper.unmount();
  });
});
