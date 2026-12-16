// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NoticeBoardNewView from "./NoticeBoardNewView.vue";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), place: vi.fn(), toastError: vi.fn(), at: undefined as string | undefined, campaignId: "camp-1" as string | null }));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: mocks.push }),
  useRoute: () => ({ query: mocks.at ? { at: mocks.at } : {} }),
}));
vi.mock("@/composables/locations/useLocationPlacements", () => ({ useCreateLocationPlacement: () => ({ mutateAsync: mocks.place }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toastError, fromError: (_e: unknown, m: string) => m }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: ref(mocks.campaignId) }) }));
vi.mock("@/composables/noticeBoards/useNoticeBoards", () => ({
  useCreateNoticeBoard: () => ({ mutateAsync: mocks.create }),
}));

const stubs = { PageHeader: { template: "<div><slot name='actions' /><slot /></div>" } };
const mountView = () => mount(NoticeBoardNewView, { global: { plugins: [createPinia()], stubs, directives: { "no-pwm": {} } } });
const find = (w: ReturnType<typeof mountView>, text: string) => w.findAll("button").find((b) => b.text() === text);

describe("NoticeBoardNewView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.campaignId = "camp-1";
    mocks.at = undefined;
    mocks.create.mockResolvedValue({ id: "board-1" });
  });

  it("cannot create a board with no name", () => {
    expect(find(mountView(), "Create")?.attributes("disabled")).toBeDefined();
  });

  it("creates the board on the chosen surface and returns to the list", async () => {
    const w = mountView();
    await w.get("input").setValue("The Notice Board at The Pulled Sugar Inn");
    await w.get('[data-surface="planks"]').trigger("click");
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledWith({
      campaign_id: "camp-1",
      name: "The Notice Board at The Pulled Sugar Inn",
      surface: "planks",
    });
    expect(mocks.push).toHaveBeenCalledWith("/locations?tab=notice-boards");
  });

  // Bug: "+ New notice board here" makes a board that hangs nowhere, or lands on the list instead of the place.
  it("with ?at= hangs the new board at that place and returns to it", async () => {
    mocks.at = "inn-1";
    const w = mountView();
    await w.get("input").setValue("The Gilded Wall");
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(mocks.place).toHaveBeenCalledWith({ location_id: "inn-1", notice_board_id: "board-1" });
    expect(mocks.push).toHaveBeenCalledWith("/locations?at=inn-1");
  });

  // Bug: a failed placement swallowing the board that was made, leaving it unreachable.
  it("when the placement fails the board still exists: toast and open it", async () => {
    mocks.at = "inn-1";
    mocks.place.mockRejectedValueOnce(new Error("nope"));
    const w = mountView();
    await w.get("input").setValue("The Gilded Wall");
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(mocks.toastError).toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith("/notice-boards/board-1");
  });

  it("Cancel from a place goes back to that place", async () => {
    mocks.at = "inn-1";
    await find(mountView(), "Cancel")?.trigger("click");
    expect(mocks.push).toHaveBeenCalledWith("/locations?at=inn-1");
  });

  it("starts on cork, the tavern board", async () => {
    const w = mountView();
    expect(w.get('[data-surface="cork"]').attributes("aria-checked")).toBe("true");
  });

  it("shows why it cannot create when no campaign is active", () => {
    mocks.campaignId = null;
    const w = mountView();
    expect(w.text()).toContain("Pick a campaign first");
    expect(find(w, "Create")?.attributes("disabled")).toBeDefined();
  });

  it("surfaces a failed create and stays put", async () => {
    mocks.create.mockRejectedValueOnce(new Error("quota"));
    const w = mountView();
    await w.get("input").setValue("A board");
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toBe("quota");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("Enter on a blank name creates nothing", async () => {
    const w = mountView();
    await w.get("input").setValue("   ");
    await w.get("input").trigger("keydown.enter");
    await flushPromises();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("Enter with no active campaign creates nothing", async () => {
    mocks.campaignId = null;
    const w = mountView();
    await w.get("input").setValue("A board");
    await w.get("input").trigger("keydown.enter");
    await flushPromises();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("the name is saved trimmed, and a second Enter while the first is saving creates only one", async () => {
    let finish: (v: { id: string }) => void = () => {};
    mocks.create.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const w = mountView();
    await w.get("input").setValue("  The Gilded Board  ");
    await w.get("input").trigger("keydown.enter");
    await w.get("input").trigger("keydown.enter");
    finish({ id: "board-1" });
    await flushPromises();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: "The Gilded Board" }));
  });

  it("a failed create without a message says so plainly, can be retried, and the retry clears it", async () => {
    mocks.create.mockRejectedValueOnce("nope");
    const w = mountView();
    await w.get("input").setValue("A board");
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(w.get('[role="alert"]').text()).toBe("The board could not be created.");
    expect(find(w, "Create")?.attributes("disabled")).toBeUndefined();
    await find(w, "Create")?.trigger("click");
    await flushPromises();
    expect(w.find('[role="alert"]').exists()).toBe(false);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });
});
