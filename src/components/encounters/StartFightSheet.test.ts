import { mount, DOMWrapper, enableAutoUnmount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StartFightSheet from "./StartFightSheet.vue";
import { useCampaignStore } from "@/stores/campaign";
import { useAppUiStore } from "@/stores/ui/app";

const session = ref<{ number: number | null; title: string | null } | null>(null);
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session }) }));

enableAutoUnmount(afterEach);

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "camp-a";
  useAppUiStore().sessionRunning = true;
  session.value = { number: 13, title: "The ford" };
});

function sheet(props: { alreadyLive?: boolean; share?: boolean } = {}) {
  return mount(StartFightSheet, {
    props: { open: true, encounterName: "Ambush", pref: { heroes: "players", share: props.share ?? true }, alreadyLive: props.alreadyLive },
    attachTo: document.body,
  });
}
const body = () => new DOMWrapper(document.body);
const box = () => body().find<HTMLInputElement>("input[type=checkbox]");
const press = (label: string) => body().findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("StartFightSheet", () => {
  it("does not offer player rolls once sharing is unticked", async () => {
    const wrapper = sheet();
    await box().setValue(false);
    await press("Players roll");
    await press("Start round 1");
    expect(body().findAll("button").find((b) => b.text() === "Players roll")!.attributes("disabled")).toBeDefined();
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players", share: false }]]);
  });

  it("does not start a session unasked: with none running the box starts clear", () => {
    useAppUiStore().sessionRunning = false;
    sheet();
    expect(box().element.checked).toBe(false);
    expect(box().element.disabled).toBe(false);
    expect(body().text()).toContain("No session running. Sharing starts one");
  });

  it("cannot unshare a fight that is already live", () => {
    sheet({ alreadyLive: true, share: false });
    expect(box().element.checked).toBe(true);
    expect(box().element.disabled).toBe(true);
  });

  it("names the running session", () => {
    sheet();
    expect(body().text()).toContain("On while Session 13 runs");
  });

  it("forgets an abandoned answer when reopened", async () => {
    const wrapper = sheet();
    await box().setValue(false);
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    expect(box().element.checked).toBe(true);
  });

  it("starts each opening with nobody surprised", async () => {
    const wrapper = sheet();
    await press("Enemies");
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players", share: true }]]);
  });

  it("takes a side back off on a second press", async () => {
    const wrapper = sheet();
    await press("Party");
    await press("Enemies");
    await press("Party");
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players", share: true, surprised: ["enemies"] }]]);
  });

  it("asks nothing about players without a campaign", async () => {
    useCampaignStore().activeCampaignId = null;
    const wrapper = sheet();
    expect(box().exists()).toBe(false);
    await press("Start round 1");
    expect(wrapper.emitted("confirm")).toEqual([[{ heroes: "players", share: false }]]);
  });
});
