import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref, type Ref } from "vue";
import PaintFinish from "@/mapwright/components/PaintFinish.vue";

const env = vi.hoisted(() => ({
  canGenerate: true,
  state: "none" as "none" | "current" | "stale",
  query: {} as Record<string, string>,
  confirm: vi.fn(async (_message: string) => false),
  credits: true,
  paint: null as unknown as Record<string, unknown>,
}));
vi.mock("vue-router", () => ({ useRoute: () => ({ query: env.query }) }));
vi.mock("@/ai/ask/screens/useAskPrefill", () => ({ useAskPrefill: vi.fn() }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ canGenerate: env.canGenerate }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => env.credits }) }));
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
  env.credits = true;
  env.paint = {
    phase: ref("idle"),
    resultUrl: ref<string | null>(null),
    drifted: ref(false),
    stranded: ref(false),
    saved: ref(false),
    takeLooks: ref(["painted"]),
    chosen: ref(0),
    drawnUrl: ref("blob:drawn"),
    saveFile: vi.fn(),
    cost: ref(12),
    error: ref<string | null>(null),
    start: vi.fn(),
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

  // Bug: saying no to the question still threw the paid painting away.
  it("keeps the painting when the way back is declined", async () => {
    env.state = "current";
    await mounted();
    button("Back to the drawn map")!.click();
    await flushPromises();
    expect(env.paint.backToDrawn).not.toHaveBeenCalled();
  });

  // Bug: the screen was left mid render without a word, losing a painting that may be charged.
  it("asks before leaving while a painting is being made", async () => {
    const w = await mounted();
    (env.paint.phase as Ref<string>).value = "painting";
    expect((w.vm as unknown as { leaveQuestion: () => string | null }).leaveQuestion()).toContain("still being made");
  });

  // Bug: a render was asked for with no credits to pay for it.
  it("asks for no painting without the credits", async () => {
    env.credits = false;
    env.query = { paint: "1" };
    await mounted();
    button("Paint")!.click();
    await flushPromises();
    expect(env.paint.start).not.toHaveBeenCalled();
  });

  // Bug: the painting was left, or paid for again, halfway through being saved or tried again.
  it.each(["saving", "painting"])("holds Leave it while %s", async (phase) => {
    await mounted();
    checking();
    (env.paint.phase as Ref<string>).value = phase;
    await flushPromises();
    expect(button("Leave it")?.disabled).toBe(true);
  });

  // Bug: a place that stopped taking a painting took the check screen, and the paid picture, with it.
  it("keeps the check screen with AI turned off, and offers only the file once stranded", async () => {
    env.canGenerate = false;
    await mounted();
    checking();
    (env.paint.stranded as Ref<boolean>).value = true;
    await flushPromises();
    expect(button("Use this painting")).toBeUndefined();
    button("Save the painting as a file")!.click();
    expect(env.paint.saveFile).toHaveBeenCalled();
  });

  // Bug: "Drawn" showed the place's own picture, which on a painted place is the old painting.
  it("shows the freshly drawn sheet behind Drawn", async () => {
    await mounted();
    checking();
    await flushPromises();
    button("Drawn")!.click();
    await flushPromises();
    expect(document.body.querySelector('img[alt="The drawn map"]')!.getAttribute("src")).toBe("blob:drawn");
  });

  // Bug: a new try repeated the first look and words, or the first painting was off screen while choosing.
  it("asks for the next look and words under the painting, and paints with them", async () => {
    await mounted();
    checking();
    await flushPromises();
    button("Try again · 12 credits")!.click();
    await flushPromises();
    expect(env.paint.start).not.toHaveBeenCalled();
    expect(document.body.querySelector('img[alt="The painted map"]')).not.toBeNull();
    button("Watercolour")!.click();
    const words = document.body.querySelector("textarea")!;
    words.value = "first frost";
    words.dispatchEvent(new Event("input"));
    button("Paint · 12 credits")!.click();
    await flushPromises();
    expect(env.paint.start).toHaveBeenCalledWith("watercolour", "first frost", true);
    (env.paint.phase as Ref<string>).value = "painting";
    await flushPromises();
    expect(document.body.querySelector("textarea")).toBeNull();
  });

  // Bug: the box unticked and the painting lettered with the streets all the same.
  it("paints without the street names once unticked", async () => {
    env.query = { paint: "1" };
    await mounted();
    const box = [...document.body.querySelectorAll("label")].find((l) => l.textContent?.trim() === "Street names")!.querySelector("input")!;
    expect(box.checked).toBe(true);
    box.click();
    button("Paint")!.click();
    await flushPromises();
    expect(env.paint.start).toHaveBeenCalledWith("painted", "", false);
  });

  // Bug: two paintings in different looks were told apart only by their order.
  it("names the looks of the paintings only when they differ", async () => {
    await mounted();
    checking();
    (env.paint.takeLooks as Ref<string[]>).value = ["painted", "painted"];
    await flushPromises();
    expect(button("Second")).toBeDefined();
    (env.paint.takeLooks as Ref<string[]>).value = ["painted", "chart"];
    await flushPromises();
    expect(button("Second · Old chart")).toBeDefined();
  });
});
