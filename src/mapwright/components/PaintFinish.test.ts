import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref, type Ref } from "vue";
import PaintFinish from "@/mapwright/components/PaintFinish.vue";

const env = vi.hoisted(() => ({
  canGenerate: true,
  state: "none" as "none" | "current" | "stale",
  query: {} as Record<string, string>,
  confirm: vi.fn(async (_message: string) => false),
  paint: null as unknown as Record<string, unknown>,
}));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: env.query }) }));
vi.mock("@/ai/ask/screens/useAskPrefill", () => ({ useAskPrefill: vi.fn() }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ canGenerate: env.canGenerate }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => true }) }));
vi.mock("@/mapwright/public/painting", () => ({ paintingState: () => env.state }));
vi.mock("@/mapwright/public/placeRecipe", () => ({ parseMapRecipe: (raw: unknown) => raw }));
vi.mock("@/mapwright/composables/usePaintMap", () => ({ usePaintMap: () => env.paint }));

const place = { id: "p", map_url: "drawn.webp", map_pins: [], map_recipe: { maker: "town", keptView: {} } };

let wrapper: ReturnType<typeof build> | null = null;
function build(props: { unkept?: boolean }) {
  return mount(PaintFinish, {
    props: { place: place as never, maker: "town", unlettered: [], unkept: false, ready: true, leave: vi.fn(), ...props },
    global: { stubs: { GenerationCostBadge: true, AiGeneratedBadge: true } },
    attachTo: document.body,
  });
}
const mounted = async (props: { unkept?: boolean } = {}) => {
  wrapper = build(props);
  await flushPromises();
  return wrapper;
};
const button = (label: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label);

beforeEach(() => {
  env.canGenerate = true;
  env.state = "none";
  env.query = {};
  env.confirm.mockClear();
  env.paint = {
    phase: ref("idle"),
    resultUrl: ref<string | null>(null),
    drifted: ref(false),
    cost: ref(12),
    error: ref<string | null>(null),
    start: vi.fn(),
    retry: vi.fn(),
    accept: vi.fn(),
    discard: vi.fn(),
    backToDrawn: vi.fn(),
  };
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

const checking = () => {
  (env.paint.phase as Ref<string>).value = "checking";
  (env.paint.resultUrl as Ref<string>).value = "blob:painted";
};

describe("PaintFinish", () => {
  // Bug: a campaign with AI off was offered a paid painting, or lost its free way back to the drawn map.
  it("hides painting with AI off and keeps the way back", async () => {
    env.canGenerate = false;
    env.state = "stale";
    await mounted();
    expect(button("Paint again")).toBeUndefined();
    expect(button("Back to the drawn map")).toBeDefined();
  });

  // Bug: the screen's unkept map was on show while the kept one was painted, or thrown away going back.
  it("starts nothing while the screen holds unkept work", async () => {
    env.state = "stale";
    await mounted({ unkept: true });
    expect(button("Paint again")?.disabled).toBe(true);
    expect(button("Back to the drawn map")?.disabled).toBe(true);
  });

  // Bug: a current painting was called out of date.
  it("says the painting is older only when it is", async () => {
    env.state = "current";
    await mounted();
    expect(document.body.textContent).toContain("Painted from this map.");
    expect(document.body.textContent).not.toContain("older than the map's plan");
  });

  // Bug: a stray click or Escape threw away a painting that was paid for.
  it("keeps a paid painting through a backdrop click, and asks on Escape", async () => {
    const w = await mounted();
    checking();
    await flushPromises();
    document.querySelector("[data-modal-backdrop]")!.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await flushPromises();
    expect(env.confirm).not.toHaveBeenCalled();
    expect(env.paint.discard).not.toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(env.confirm.mock.calls[0]?.[0]).toBe("Leave this painting? It is already paid for, and painting again costs 12 credits.");
    expect(env.paint.discard).not.toHaveBeenCalled();
    expect((w.vm as unknown as { leaveQuestion: () => string | null }).leaveQuestion()).toContain("already paid for");
  });

  // Bug: Ask's link painted at once, or did not open the choice.
  it("opens the choice for ?paint=1 and paints nothing by itself", async () => {
    env.query = { paint: "1" };
    await mounted();
    expect(button("Paint")).toBeDefined();
    expect(env.paint.start).not.toHaveBeenCalled();
  });
});
