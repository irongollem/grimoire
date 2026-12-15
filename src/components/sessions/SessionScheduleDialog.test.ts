// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { VueDatePicker } from "@vuepic/vue-datepicker";
import SessionScheduleDialog from "./SessionScheduleDialog.vue";

const m = vi.hoisted(() => ({ schedule: vi.fn(), announce: vi.fn(), notify: vi.fn(), toastError: vi.fn() }));
const pending = vi.hoisted(() => ({ value: false }));

vi.mock("@/composables/sessions/useCampaignSessions", () => ({
  useScheduleSession: () => ({ mutateAsync: m.schedule, isPending: pending }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({ data: ref([{ id: "m1", user_id: "bram", role: "player", display_name: "Bram" }]) }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/composables/campaign/useCampaignBroadcast", () => ({ sendCampaignAnnouncement: m.announce }));
vi.mock("@/composables/campaign/useEmailNotify", () => ({ notifySessionScheduled: m.notify }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: m.toastError, fromError: (e: unknown) => String(e) }),
}));

function mountDialog() {
  return mount(SessionScheduleDialog, {
    props: { open: true },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true, VueDatePicker: true } },
  });
}

function schedule(w: ReturnType<typeof mountDialog>) {
  const b = w.findAll("button").find((x) => x.text() === "Schedule");
  if (!b) throw new Error("no Schedule button");
  return b;
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  pending.value = false;
  m.schedule.mockResolvedValue({ id: "new1", title: "The Mere", number: null });
});

describe("SessionScheduleDialog", () => {
  // Fails if the button writes a plan with no day.
  it("cannot be saved until a day is picked", async () => {
    const w = mountDialog();
    expect(schedule(w).attributes("disabled")).toBeDefined();
    await schedule(w).trigger("click");
    expect(m.schedule).not.toHaveBeenCalled();
  });

  // Fails if a second press while the first save is in flight writes the plan twice.
  it("cannot be pressed again while the plan is being saved", async () => {
    pending.value = true;
    const w = mountDialog();
    w.findComponent(VueDatePicker).vm.$emit("update:modelValue", new Date(2026, 11, 17, 19, 30));
    await flushPromises();
    expect(schedule(w).attributes("disabled")).toBeDefined();
    await schedule(w).trigger("click");
    expect(m.schedule).not.toHaveBeenCalled();
  });

  it("saves a proposed session, announces it and emails the table with the new id", async () => {
    const w = mountDialog();
    w.findComponent(VueDatePicker).vm.$emit("update:modelValue", new Date(2026, 11, 17, 19, 30));
    await w.get("#plan-title").setValue(" The Mere ");
    await w.get("#plan-number").setValue("12");
    await flushPromises();
    await schedule(w).trigger("click");
    await flushPromises();
    expect(m.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ scheduled_on: "2026-12-17", scheduled_time: "19:30", schedule_status: "proposed", title: "The Mere", number: 12 }),
    );
    expect(m.announce).toHaveBeenCalledWith("c1", expect.stringContaining("Session date proposed: The Mere"));
    expect(m.notify).toHaveBeenCalledWith("new1");
    expect(w.emitted("update:open")?.at(-1)).toEqual([false]);
  });

  // Fails if a failed save still announces to the chat and emails the party.
  it("tells nobody and stays open when the save fails", async () => {
    m.schedule.mockRejectedValue(new Error("nope"));
    const w = mountDialog();
    w.findComponent(VueDatePicker).vm.$emit("update:modelValue", new Date(2026, 11, 17, 19, 30));
    await flushPromises();
    await schedule(w).trigger("click");
    await flushPromises();
    expect(m.announce).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.toastError).toHaveBeenCalled();
    expect(w.emitted("update:open")).toBeUndefined();
  });
});
