import { ref, type Ref } from "vue";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StartSessionOffer from "./StartSessionOffer.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import SessionStartDialog from "@/components/layout/SessionStartDialog.vue";

const mocks = vi.hoisted(() => ({
  loaded: undefined as unknown as Ref<boolean>,
  isRunning: undefined as unknown as Ref<boolean>,
  pending: undefined as unknown as Ref<boolean>,
  startSession: vi.fn(),
}));

vi.mock("@/composables/sessions/useSessionActions", () => ({
  useSessionActions: () => ({
    loaded: mocks.loaded,
    isRunning: mocks.isRunning,
    pending: mocks.pending,
    startSession: mocks.startSession,
  }),
}));

const mountOffer = () => mount(StartSessionOffer, { global: { stubs: { SessionStartDialog: true } } });

describe("StartSessionOffer", () => {
  beforeEach(() => {
    mocks.loaded = ref(true);
    mocks.isRunning = ref(false);
    mocks.pending = ref(false);
    mocks.startSession.mockReset().mockResolvedValue(true);
  });

  // Bug caught: "No session is running" shown during an evening, or flashed before the session was read.
  it("shows only once it is known that no session is running", async () => {
    mocks.loaded.value = false;
    const wrapper = mountOffer();
    expect(wrapper.text()).toBe("");

    mocks.loaded.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain("No session is running");

    mocks.isRunning.value = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe("");
  });

  // Bug caught: the button starts a session straight away, or the dialog's number and title are dropped.
  it("asks first, then starts with the chosen options", async () => {
    const wrapper = mountOffer();
    const dialog = () => wrapper.findComponent(SessionStartDialog);
    expect(dialog().props("open")).toBe(false);

    await wrapper.findComponent(AppButton).trigger("click");
    expect(dialog().props("open")).toBe(true);
    expect(mocks.startSession).not.toHaveBeenCalled();

    dialog().vm.$emit("confirm", { number: 15, title: "The Sunken Mill" });
    await wrapper.vm.$nextTick();
    expect(mocks.startSession).toHaveBeenCalledExactlyOnceWith({ number: 15, title: "The Sunken Mill" });
    expect(dialog().props("open")).toBe(false);
  });
});
