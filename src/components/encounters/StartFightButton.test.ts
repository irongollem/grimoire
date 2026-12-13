import { mount, DOMWrapper, enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StartFightButton from "./StartFightButton.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useEncountersUiStore } from "@/stores/ui/encounters";
import type { StartFightPref } from "@/lib/encounters/startFight";

const push = vi.fn();
vi.mock("vue-router", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }));
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ isRunning: ref(false) }) }));
vi.mock("@/composables/sessions/useSessionStartTarget", () => ({
  useSessionStartTarget: () => ({ ready: true, number: 4, title: null }),
}));

enableAutoUnmount(afterEach);

beforeEach(() => {
  push.mockReset();
  localStorage.clear();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "camp-a";
});

function button(props: Partial<InstanceType<typeof StartFightButton>["$props"]> = {}) {
  return mount(StartFightButton, { props: { encounterId: "enc-1", encounterName: "Ambush", ...props }, attachTo: document.body });
}
const body = () => new DOMWrapper(document.body);
const find = (label: string) => body().findAll("button").find((b) => b.text() === label);
async function press(label: string, options: { shiftKey?: boolean; detail?: number } = {}) {
  await find(label)!.trigger("click", options);
  await flushPromises();
}
const sheetOpen = () => find("Start round 1") !== undefined;
const runner = (query: Record<string, string>) => ({ path: "/encounters/enc-1/run", query });

describe("StartFightButton", () => {
  it("asks before starting on a plain click", async () => {
    button();
    await press("Start fight");
    expect(sheetOpen()).toBe(true);
    expect(push).not.toHaveBeenCalled();
    await press("Start round 1");
    expect(push).toHaveBeenCalledExactlyOnceWith(runner({ start: "players" }));
  });

  // #1437: with no session running, Shift-click starts one. It is never a test run.
  it("skips the sheet on Shift-click, plans a session start and ignores a stored share key", async () => {
    useEncountersUiStore().startFightPrefFor("camp-a").value = { heroes: "players", share: false } as StartFightPref;
    button();
    await press("Start fight", { shiftKey: true });
    expect(sheetOpen()).toBe(false);
    expect(push).toHaveBeenCalledExactlyOnceWith(runner({ start: "players" }));
  });

  it("does not remember who was surprised, so neither the next sheet nor Shift-click repeats it", async () => {
    button();
    await press("Start fight");
    await press("Enemies");
    await press("Start round 1");
    expect(push).toHaveBeenLastCalledWith(runner({ start: "players", surprised: "enemies" }));
    await press("Start fight", { shiftKey: true });
    expect(push).toHaveBeenLastCalledWith(runner({ start: "players" }));
    expect(useEncountersUiStore().startFightPrefFor("camp-a").value).not.toHaveProperty("surprised");
  });

  it("starts nothing on Cancel", async () => {
    button();
    await press("Start fight");
    await press("Cancel");
    expect(sheetOpen()).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it("does not remember a test run, or the DM roll it forces", async () => {
    button();
    await press("Start fight");
    await body().find("input[type=checkbox]").setValue(true);
    await press("Start round 1");
    expect(push).toHaveBeenLastCalledWith(runner({ start: "dm", test: "1" }));
    await press("Start fight", { shiftKey: true });
    expect(push).toHaveBeenLastCalledWith(runner({ start: "players" }));
  });

  it("does not carry one campaign's choice into another", async () => {
    button();
    await press("Start fight");
    await press("I roll");
    await press("Start round 1");
    useCampaignStore().activeCampaignId = "camp-b";
    await press("Start fight", { shiftKey: true });
    expect(push).toHaveBeenLastCalledWith(runner({ start: "players" }));
    useCampaignStore().activeCampaignId = "camp-a";
    await press("Start fight", { shiftKey: true });
    expect(push).toHaveBeenLastCalledWith(runner({ start: "dm" }));
  });

  it("goes nowhere when preparing the fight is aborted", async () => {
    const onStart = vi.fn();
    button({ prepare: () => Promise.resolve(null), onStart });
    await press("Start fight", { shiftKey: true });
    expect(push).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("hands a listening parent the prepared fight instead of navigating", async () => {
    const onStart = vi.fn();
    button({ encounterId: "", prepare: () => Promise.resolve("enc-saved"), onStart });
    await press("Start fight", { shiftKey: true });
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ heroes: "players" }, "enc-saved");
    expect(push).not.toHaveBeenCalled();
  });

  it("does not prepare twice while the first start is still saving", async () => {
    const prepare = vi.fn(() => new Promise<string | null>(() => {}));
    button({ prepare });
    const element = find("Start fight")!.element;
    // Both arrive before the button has re-rendered as busy.
    element.dispatchEvent(new MouseEvent("click", { shiftKey: true }));
    element.dispatchEvent(new MouseEvent("click", { shiftKey: true }));
    await flushPromises();
    expect(prepare).toHaveBeenCalledOnce();
  });

  it("starts once on a Shift double click", async () => {
    button();
    await press("Start fight", { shiftKey: true, detail: 1 });
    await press("Start fight", { shiftKey: true, detail: 2 });
    expect(push).toHaveBeenCalledOnce();
  });

  it("starts once when Start round 1 is pressed twice as the sheet leaves", async () => {
    const onStart = vi.fn();
    const wrapper = button({ onStart });
    await press("Start fight");
    const sheet = wrapper.findComponent({ name: "StartFightSheet" });
    sheet.vm.$emit("confirm", { heroes: "dm" });
    await flushPromises();
    sheet.vm.$emit("confirm", { heroes: "dm" });
    await flushPromises();
    expect(onStart).toHaveBeenCalledOnce();
  });
});
