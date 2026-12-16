// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AiNoticeDialog from "./AiNoticeDialog.vue";
import { AI_PRO_REOFFER_NOTICE_VERSION, AI_USE_NOTICE_VERSION } from "@/lib/legal";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";

const acknowledge = vi.fn();
vi.mock("@/composables/ai/useAiAcknowledgements", () => ({
  useAiAcknowledgements: () => ({ acknowledge }),
}));

// The modal's own close (Escape, backdrop) and the header's cross, each as a button to press.
const stubs = {
  AppModal: {
    props: ["open"],
    emits: ["close"],
    template: "<div v-if='open'><button class='modal-close' @click=\"$emit('close')\" /><slot /></div>",
  },
  ModalHeader: { emits: ["close"], template: "<button class='header-close' @click=\"$emit('close')\" />" },
  RouterLink: { template: "<a><slot /></a>" },
};

function render(mode: "notice" | "first-use" | "choose") {
  return mount(AiNoticeDialog, {
    props: { modelValue: true, kind: "ai_use", mode },
    global: { stubs },
  });
}

function button(wrapper: ReturnType<typeof render>, label: string) {
  const found = wrapper.findAll("button").find((b) => b.text() === label);
  if (!found) throw new Error(`no button "${label}"`);
  return found;
}

beforeEach(() => {
  useHideAiArt().setHideAiArt(false);
  localStorage.removeItem("grimoire_hide_ai_art");
  acknowledge.mockReset();
  acknowledge.mockResolvedValue(undefined);
});

describe("AiNoticeDialog chooser: the three stops (#1449)", () => {
  const range = (wrapper: ReturnType<typeof render>) => wrapper.find('input[type="range"]');

  it.each(["modal-close", "header-close"])("closing it untouched (%s) records the notice and chooses everything", async (cls) => {
    const wrapper = render("choose");
    await wrapper.find(`.${cls}`).trigger("click");
    await flushPromises();
    expect(acknowledge).toHaveBeenCalledWith("ai_use", AI_USE_NOTICE_VERSION);
    expect(wrapper.emitted("confirm")).toEqual([["everything"]]);
    expect(wrapper.emitted("cancel")).toBeUndefined();
  });

  // Bugs: the slider moved but "everything" stored; a DM who declined generation recorded as having accepted its notice.
  it.each([
    [0, "none"],
    [1, "search"],
  ])("stop %i is stored as %s, without recording the notice about generated content", async (position, level) => {
    const wrapper = render("choose");
    await range(wrapper).setValue(position);
    await button(wrapper, "Use this").trigger("click");
    await flushPromises();
    expect(acknowledge).not.toHaveBeenCalled();
    expect(wrapper.emitted("confirm")).toEqual([[level]]);
  });

  // Bug: the re-ask comes back on every visit because turning it down left no record.
  it("records the Pro re-ask whichever stop answers it", async () => {
    const wrapper = mount(AiNoticeDialog, {
      props: { modelValue: true, kind: "ai_pro_reoffer", mode: "choose", proReoffer: true },
      global: { stubs },
    });
    await wrapper.find('input[type="range"]').setValue(1);
    await button(wrapper, "Use this").trigger("click");
    await flushPromises();
    expect(acknowledge).toHaveBeenCalledWith("ai_pro_reoffer", AI_PRO_REOFFER_NOTICE_VERSION);
  });

  // Bug (#1449): a free owner on smart search upgrades, closes the Pro re-offer unread, and generation is switched on.
  it("on the Pro re-offer starts on the campaign's smart search, and a close keeps it even with the slider moved", async () => {
    const wrapper = mount(AiNoticeDialog, {
      props: { modelValue: true, kind: "ai_pro_reoffer", mode: "choose", proReoffer: true },
      global: { stubs },
    });
    const range = wrapper.find<HTMLInputElement>('input[type="range"]');
    expect(range.element.value).toBe("1");
    await range.setValue(2);
    await wrapper.find(".modal-close").trigger("click");
    await flushPromises();
    expect(wrapper.emitted("confirm")).toEqual([["search"]]);
    expect(acknowledge).toHaveBeenCalledWith("ai_pro_reoffer", AI_PRO_REOFFER_NOTICE_VERSION);
  });

  // Bugs (#1449): the second ask opening on Everything, or a close turning generation on for a DM who had said no.
  it("on the second ask starts on smart search, and a close keeps it even with the slider moved", async () => {
    const wrapper = mount(AiNoticeDialog, {
      props: { modelValue: true, kind: "ai_use", mode: "choose", reask: true },
      global: { stubs },
    });
    const range = wrapper.find<HTMLInputElement>('input[type="range"]');
    expect(range.element.value).toBe("1");
    await range.setValue(2);
    await wrapper.find(".modal-close").trigger("click");
    await flushPromises();
    expect(wrapper.emitted("confirm")).toEqual([["search"]]);
    expect(acknowledge).not.toHaveBeenCalled();
  });

  // Bug: offline, every close retries the save, so the dialog can never be left.
  it("closes without choosing once a save has failed", async () => {
    acknowledge.mockRejectedValue(new Error("offline"));
    const wrapper = render("choose");
    await button(wrapper, "Use this").trigger("click");
    await flushPromises();
    await wrapper.find(".modal-close").trigger("click");
    await flushPromises();
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted("confirm")).toBeUndefined();
    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });
});

describe("AiNoticeDialog plain notice", () => {
  it("closing it is a cancel, not an acknowledgement", async () => {
    const wrapper = render("notice");
    await wrapper.find(".modal-close").trigger("click");
    await flushPromises();
    expect(acknowledge).not.toHaveBeenCalled();
    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });
});

describe("AiNoticeDialog before the first AI request (#1437 l5)", () => {
  // The toggle's copy told a DM whose campaign already used AI that it was "about to start using AI".
  it("speaks to a campaign that already uses AI, not one about to turn it on", () => {
    const text = render("first-use").text();
    expect(text).toContain("AI is switched on for this campaign");
    expect(text).not.toContain("about to start using AI");
  });

  it("Continue records the notice and lets the request go ahead; Not now records nothing", async () => {
    const yes = render("first-use");
    await button(yes, "Continue").trigger("click");
    await flushPromises();
    expect(acknowledge).toHaveBeenCalledWith("ai_use", AI_USE_NOTICE_VERSION);
    expect(yes.emitted("confirm")).toHaveLength(1);

    acknowledge.mockClear();
    const no = render("first-use");
    await button(no, "Not now").trigger("click");
    expect(acknowledge).not.toHaveBeenCalled();
    expect(no.emitted("cancel")).toHaveLength(1);
  });
});

describe("AiNoticeDialog chooser: Hide AI art (#1178)", () => {
  const toggle = (wrapper: ReturnType<typeof render>) => wrapper.find('[aria-label="Hide AI art on my screen"]');

  // Bug: the chooser opens with AI pictures already hidden for a viewer who never asked for it.
  it("offers the switch off by default", () => {
    const wrapper = render("choose");
    expect(toggle(wrapper).attributes("aria-checked")).toBe("false");
  });

  // Bug: the toggle is shown but changes nothing, or only a copy of the setting.
  it("turns the viewer's own switch on, whichever way they answer for the campaign", async () => {
    const wrapper = render("choose");
    await toggle(wrapper).trigger("click");
    await button(wrapper, "Use this").trigger("click");
    expect(useHideAiArt().hideAiArt.value).toBe(true);
  });
});
