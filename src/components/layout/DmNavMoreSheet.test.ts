// @vitest-environment happy-dom
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const app = await vi.hoisted(async () => (await import("vue")).reactive({ dmMode: "prep" }));
const campaign = await vi.hoisted(async () =>
  (await import("vue")).reactive<{ activeCampaignId: string | null; activeCampaign: null; switchToCampaign: () => void }>({
    activeCampaignId: "c",
    activeCampaign: null,
    switchToCampaign: () => undefined,
  }),
);
const route = await vi.hoisted(async () => (await import("vue")).reactive({ path: "/" }));
vi.mock("vue-router", async () => {
  const { h } = await import("vue");
  return {
    useRoute: () => route,
    useRouter: () => ({ push: vi.fn() }),
    // Renders its target as an href so a test can read where a link goes.
    RouterLink: { props: ["to"], setup: (props: { to: unknown }) => () => h("a", { href: JSON.stringify(props.to) }) },
  };
});
const deckPads = await vi.hoisted(async () => (await import("vue")).reactive<{ data: unknown[] | undefined }>({ data: [] }));
const soundboardUi = await vi.hoisted(async () => (await import("vue")).reactive({ deckSize: "row" }));
vi.mock("@/composables/soundboard/useDeckPads", async () => {
  const { toRef } = await import("vue");
  return { useDeckPads: () => ({ data: toRef(deckPads, "data") }) };
});
vi.mock("@/stores/ui/soundboard", () => ({ useSoundboardUiStore: () => soundboardUi }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => app }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: false, isAppAdmin: false, user: null }) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: () => ({ onlineUsers: { value: [] } }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({
  useDmCampaigns: () => ({ data: { value: [] }, isLoading: { value: false } }),
  useDmArchivedCampaigns: () => ({ data: { value: [] } }),
  useClaimOrphanedData: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
  useRestoreCampaign: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: { value: true } }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));
vi.mock("@/stores/scratchpad", () => ({ useScratchpadStore: () => ({ toggle: vi.fn() }) }));
vi.mock("@/composables/nav/useVisibleNav", () => ({ useVisibleNav: () => ({ groups: { value: [] } }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: { value: false } }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({ useDiscordInvite: () => ({ url: { value: "" }, visible: { value: false } }) }));
vi.mock("@/composables/usePwaInstall", () => ({ usePwaInstall: () => ({ canInstall: { value: false }, hasNativePrompt: { value: false }, install: vi.fn() }) }));
vi.mock("@/composables/useAppUpdate", () => ({ updateAvailable: { value: false }, reloadApp: vi.fn() }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/useBreakpoint", () => ({ useAbove: () => ({ value: false }), useIsTouch: () => ({ value: false }) }));
vi.mock("./SessionRail.vue", () => ({ default: { render: () => null } }));
vi.mock("./ModeToggle.vue", () => ({ default: { render: () => null } }));

import DmNavMoreSheet from "./DmNavMoreSheet.vue";
import type { BarCreateAction } from "@/composables/useBarCreate";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

const quickCreate = useQuickCreate();

enableAutoUnmount(afterEach);

const open = async (create: BarCreateAction | null = null) => {
  const wrapper = mount(DmNavMoreSheet, { props: { open: true, create }, attachTo: document.body, global: { directives: { prefetch: {} } } });
  await flushPromises();
  return wrapper;
};
const body = () => new DOMWrapper(document.body);

const quickButton = () => body().find('[data-test="quick-create"]');
const buttonNamed = (name: string) => body().findAll("button").find((b) => b.text() === name);

describe("DmNavMoreSheet", () => {
  beforeEach(() => {
    app.dmMode = "prep";
    campaign.activeCampaignId = "c";
    quickCreate.close();
    quickCreate.remember("npc");
    deckPads.data = [];
    soundboardUi.deckSize = "row";
    route.path = "/";
  });

  // Bug caught: with the phone's empty strip gone, a row that invites to an empty deck (or none at all once a deck plays).
  it("offers Sound deck only once the deck has pads", async () => {
    await open();
    expect(body().find('[data-test="sound-deck"]').exists()).toBe(false);
    deckPads.data = [{ id: "p" }];
    await flushPromises();
    expect(body().find('[data-test="sound-deck"]').exists()).toBe(true);
  });

  // Bug caught: the row closes More but leaves the deck tucked, or opens the deck under the sheet.
  it("opens the deck and closes More from the Sound deck row", async () => {
    deckPads.data = [{ id: "p" }];
    const wrapper = await open();
    await body().get('[data-test="sound-deck"]').trigger("click");
    expect(soundboardUi.deckSize).toBe("deck");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
  });

  // Bug caught: the row shrinking a deck the DM had open to full size.
  it("leaves a full deck full", async () => {
    deckPads.data = [{ id: "p" }];
    soundboardUi.deckSize = "full";
    const wrapper = await open();
    await body().get('[data-test="sound-deck"]').trigger("click");
    expect(soundboardUi.deckSize).toBe("full");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
  });

  // Bug caught: the row resizing the deck under the Soundboard page, where the deck is the page.
  it("only closes More on the Soundboard page", async () => {
    deckPads.data = [{ id: "p" }];
    route.path = "/soundboard";
    const wrapper = await open();
    await body().get('[data-test="sound-deck"]').trigger("click");
    expect(soundboardUi.deckSize).toBe("row");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
  });

  // Bug caught: play mode, whose centre button is the dice roller, left with no way to create.
  it("offers Quick create in play mode on a page with nothing of its own", async () => {
    app.dmMode = "play";
    const wrapper = await open();
    await quickButton().trigger("click");
    expect(quickCreate.request.value).toEqual({ type: "npc", fullForm: null });
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
  });

  // Bug caught: two buttons for one record on a quick page, or the sheet losing the page's own create.
  it("folds a quick page's New into Quick create", async () => {
    const run = vi.fn();
    await open({ label: "New Quest", run, quick: "quest" });
    expect(buttonNamed("New Quest")).toBeUndefined();
    await quickButton().trigger("click");
    expect(quickCreate.request.value?.type).toBe("quest");
    expect(quickCreate.request.value?.fullForm).toBe(run);
    expect(run).not.toHaveBeenCalled();
  });

  // Bug caught: a page the sheet does not cover losing its New, or its create posing as the sheet's full form.
  it("keeps the page's own New beside Quick create where the sheet does not cover it", async () => {
    const run = vi.fn();
    await open({ label: "New Set", run });
    await quickButton().trigger("click");
    expect(quickCreate.request.value?.fullForm).toBeNull();
    expect(run).not.toHaveBeenCalled();
    await buttonNamed("New Set")!.trigger("click");
    expect(run).toHaveBeenCalledTimes(1);
  });

  // Bug caught: Quick create offered with no campaign to file the record under.
  it("offers no Quick create without a campaign", async () => {
    campaign.activeCampaignId = null;
    await open({ label: "New Set", run: vi.fn() });
    expect(buttonNamed("New Set")).toBeDefined();
    expect(quickButton().exists()).toBe(false);
  });

  // Bug caught: Campaign settings unreachable on a phone once it left the page list for the gear, which the
  // switcher this sheet embeds must carry; and the gear navigating with no campaign to configure.
  it("has the campaign settings gear, locked without a campaign", async () => {
    await open();
    const gear = () => body().get('[data-testid="campaign-settings-gear"]');
    expect(gear().attributes("href")).toContain("campaign-settings");
    campaign.activeCampaignId = null;
    await flushPromises();
    expect(gear().attributes("disabled")).toBeDefined();
    expect(gear().attributes("href")).toBeUndefined();
  });

  // Bug caught: "Edit bar" leaves this sheet open under the editor.
  it("closes itself and asks for the bar editor", async () => {
    const wrapper = await open();
    await body().get('[data-test="edit-bar"]').trigger("click");
    expect(wrapper.emitted("update:open")).toEqual([[false]]);
    expect(wrapper.emitted("edit-bar")).toHaveLength(1);
  });

  // Bug caught: More opens nothing on a touch tablet, where the bar shows above md.
  it("stays visible wherever the bar is", async () => {
    await open();
    expect(body().get('[role="dialog"]').classes()).toContain("sidenav:hidden");
  });

  // Bug caught: the hint about the table bar shows while that bar is already up.
  it("says when the table bar shows, in prep only", async () => {
    app.dmMode = "prep";
    await open();
    expect(body().text()).toContain("The table bar shows while a session runs.");
    app.dmMode = "play";
    await flushPromises();
    expect(body().text()).not.toContain("The table bar shows while a session runs.");
  });
});
