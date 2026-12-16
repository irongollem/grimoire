// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pin = vi.hoisted(() => ({
  boards: [] as { id: string; name: string }[],
  pinRumour: vi.fn(async (_board: string, _text: string): Promise<{ label: string; ok: boolean; credits: number; error?: string }> => ({ label: "Pin", ok: true, credits: 0 })),
}));
vi.mock("@/ai/ask/rollers/useRumourPin", () => ({ useRumourPin: () => ({ loadBoards: async () => pin.boards, pinRumour: pin.pinRumour }) }));
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => ref(false), useIsTouch: () => ref(false) }));

import AskRumourPin from "./AskRumourPin.vue";

const mounted = async (text = "Fog rolls in") => {
  const w = mount(AskRumourPin, { props: { text } });
  await flushPromises();
  return w;
};

describe("AskRumourPin", () => {
  beforeEach(() => {
    pin.boards = [{ id: "b1", name: "The Drowned Lantern" }, { id: "b2", name: "Round Chapel" }];
    vi.clearAllMocks();
  });

  // Bug caught: a chooser drawn for zero or one board (the roller's own Pin button covers one), doubling the control.
  it.each([[[]], [[{ id: "b1", name: "Only" }]]])("is not drawn for %j boards", async (boards) => {
    pin.boards = boards;
    expect((await mounted()).find('[data-testid="ask-rumour-pin"]').exists()).toBe(false);
  });

  // Bug caught: the rumour pinned to the first board whatever the DM picked, or the typed-over text lost.
  it("pins the rumour as it stands to the board picked", async () => {
    const w = await mounted("The bell tolls at low tide");
    await w.get('[data-testid="ask-rumour-board"]').setValue("b2");
    await w.get('[data-testid="ask-rumour-pin-button"]').trigger("click");
    await flushPromises();
    expect(pin.pinRumour).toHaveBeenCalledExactlyOnceWith("b2", "The bell tolls at low tide");
    expect(w.get('[data-testid="ask-rumour-pin-button"]').text()).toBe("Pinned");
  });

  // Bug caught: a failed pin reading as pinned, or leaving the button dead.
  it("says why a pin failed and may be pressed again", async () => {
    pin.pinRumour.mockResolvedValueOnce({ label: "Pin", ok: false, credits: 0, error: "No board." });
    const w = await mounted();
    await w.get('[data-testid="ask-rumour-pin-button"]').trigger("click");
    await flushPromises();
    expect(w.get('[data-testid="ask-rumour-pin-error"]').text()).toBe("No board.");
    await w.get('[data-testid="ask-rumour-pin-button"]').trigger("click");
    await flushPromises();
    expect(pin.pinRumour).toHaveBeenCalledTimes(2);
  });

  // Bug caught: a new rumour (rolled again) still reading "Pinned", so it can never go up.
  it("may pin a new rumour once the text changes", async () => {
    const w = await mounted();
    await w.get('[data-testid="ask-rumour-pin-button"]').trigger("click");
    await flushPromises();
    await w.setProps({ text: "Another rumour" });
    expect(w.get('[data-testid="ask-rumour-pin-button"]').text()).toBe("Pin to a notice board");
  });

  // Bug caught: an empty rumour pinned as a blank note.
  it("will not pin nothing", async () => {
    expect((await mounted("  ")).get('[data-testid="ask-rumour-pin-button"]').attributes("disabled")).toBeDefined();
  });
});
