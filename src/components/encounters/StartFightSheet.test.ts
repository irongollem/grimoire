import { mount, DOMWrapper, enableAutoUnmount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, reactive, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StartFightSheet from "./StartFightSheet.vue";
import { useCampaignStore } from "@/stores/campaign";

const isRunning = ref(false);
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ isRunning }) }));
const target = reactive({ ready: true, number: null as number | null, title: null as string | null });
vi.mock("@/composables/sessions/useSessionStartTarget", () => ({ useSessionStartTarget: () => target }));

enableAutoUnmount(afterEach);

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "camp-a";
  isRunning.value = false;
  Object.assign(target, { ready: true, number: 4, title: "The Heist" });
});

function sheet() {
  return mount(StartFightSheet, {
    props: { open: true, encounterName: "Ambush", pref: { heroes: "players" } },
    attachTo: document.body,
  });
}
const body = () => new DOMWrapper(document.body);
const box = () => body().find<HTMLInputElement>("input[type=checkbox]");
const button = (label: string) => body().findAll("button").find((b) => b.text() === label)!;
const press = (label: string) => button(label).trigger("click");

describe("StartFightSheet", () => {
  it.each([
    { ready: true, number: 4, title: "The Heist", line: "This also starts your session: The Heist (Session 4)" },
    { ready: true, number: 4, title: null, line: "This also starts your session: Session 4" },
    { ready: true, number: null, title: "The Heist", line: "This also starts your session: The Heist" },
    { ready: true, number: null, title: null, line: "This also starts your session: a new session" },
    { ready: false, number: null, title: null, line: "This also starts your session." },
  ])("says which session starting the fight starts: $line", ({ line, ...read }) => {
    Object.assign(target, read);
    sheet();
    expect(body().findAll("p").map((p) => p.text())).toContain(line);
  });

  it("has the DM roll a test run and says no session starts", async () => {
    const wrapper = sheet();
    await box().setValue(true);
    await press("Players roll");
    await press("Start round 1");
    expect(button("Players roll").attributes("disabled")).toBeDefined();
    expect(body().text()).not.toContain("This also starts your session");
    expect(body().text()).toContain("No session starts. Only you see this fight.");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "dm", testRun: true }]]);
  });

  it("offers no test run while a session runs", () => {
    isRunning.value = true;
    sheet();
    expect(box().exists()).toBe(false);
    expect(body().text()).toContain("Your players see this fight.");
    expect(body().text()).not.toContain("starts your session");
  });

  it("drops a ticked test run when a session starts while the sheet is open", async () => {
    const wrapper = sheet();
    await box().setValue(true);
    isRunning.value = true;
    await nextTick();
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players" }]]);
  });

  it("forgets a test run and a surprise when reopened", async () => {
    const wrapper = sheet();
    await box().setValue(true);
    await press("Enemies");
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toStrictEqual([[{ heroes: "players" }]]);
  });

  it("takes a side back off on a second press", async () => {
    const wrapper = sheet();
    await press("Party");
    await press("Enemies");
    await press("Party");
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players", surprised: ["enemies"] }]]);
  });

  it("asks nothing about players or sessions without a campaign", async () => {
    useCampaignStore().activeCampaignId = null;
    const wrapper = sheet();
    expect(box().exists()).toBe(false);
    expect(body().text()).not.toContain("session");
    expect(body().text()).not.toContain("players see");
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "dm" }]]);
  });
});
