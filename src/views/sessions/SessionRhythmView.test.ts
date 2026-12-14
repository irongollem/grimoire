// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import SessionRhythmView from "./SessionRhythmView.vue";
import CadenceEditor from "@/components/sessions/schedule/CadenceEditor.vue";

const m = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn(), push: vi.fn(), toastError: vi.fn() }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: m.push }) }));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({
  useSessionCadence: () => ({ data: ref({ id: "cad1" }), error: ref(null) }),
  useSaveCadence: () => ({ mutateAsync: m.save, isPending: ref(false) }),
  useDeleteCadence: () => ({ mutateAsync: m.remove, isPending: ref(false) }),
}));
vi.mock("@/composables/sessions/useCampaignSessions", () => ({ useAllCampaignSessions: () => ({ data: ref([]) }) }));
vi.mock("@/composables/calendar/useLocalToday", () => ({ useLocalToday: () => ref("2026-12-12") }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: m.toastError, fromError: (_e: unknown, fallback: string) => fallback }),
}));

const mountView = () => shallowMount(SessionRhythmView, { global: { stubs: { PageHeader: { template: "<div><slot /></div>" } } } });

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
});

describe("SessionRhythmView", () => {
  // Fails if saving the rhythm leaves the DM on the editor instead of the timeline its evenings land on.
  it("goes back to the Sessions timeline once the rhythm is saved", async () => {
    m.save.mockResolvedValue(undefined);
    const w = mountView();
    w.findComponent(CadenceEditor).vm.$emit("save", { weekday: 4 });
    await flushPromises();
    expect(m.save).toHaveBeenCalledWith({ campaignId: "c1", existingId: "cad1", input: { weekday: 4 } });
    expect(m.push).toHaveBeenCalledWith("/sessions");
  });

  // Fails if a failed save navigates away as if it had worked, losing the DM's input.
  it("stays on the editor and says so when the save fails", async () => {
    m.save.mockRejectedValue(new Error("nope"));
    const w = mountView();
    w.findComponent(CadenceEditor).vm.$emit("save", { weekday: 4 });
    await flushPromises();
    expect(m.push).not.toHaveBeenCalled();
    expect(m.toastError).toHaveBeenCalledWith("The rhythm could not be saved");
  });

  // Fails if removing the rhythm strands the DM on an empty editor.
  it("goes back to the timeline once the rhythm is removed", async () => {
    m.remove.mockResolvedValue(undefined);
    const w = mountView();
    w.findComponent(CadenceEditor).vm.$emit("remove");
    await flushPromises();
    expect(m.remove).toHaveBeenCalledWith("cad1");
    expect(m.push).toHaveBeenCalledWith("/sessions");
  });
});
