// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h, ref, shallowRef } from "vue";
import type { LookupCommand } from "@/lib/search/lookupCommands";
import type { SearchGroup } from "@/lib/search/mergeSearchHits";

const push = vi.fn();
const { count } = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/usage/usageBuffer", () => ({ count }));
const canAsk = ref(true);
const canOpenFamiliar = ref(true);
const canLookUp = ref(true);
const phone = ref(false);
const groups = shallowRef<SearchGroup[]>([]);
const fetching = ref(false);
const pages = shallowRef<LookupCommand[]>([]);
const actions = shallowRef<LookupCommand[]>([]);
const confirm = vi.fn(async () => true);
const reshuffleInitiative = vi.fn();
const endSession = vi.fn();

vi.mock("vue-router", async () => ({ useRouter: () => ({ push }), RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub }));
vi.mock("@/composables/layout/useCanLookUp", () => ({ useCanLookUp: () => canLookUp }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanAskInWords: () => canAsk, useCanOpenFamiliar: () => canOpenFamiliar, useCanOpenPlayerFamiliar: () => ({ value: false }) }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => {
  const { computed } = await import("vue");
  return { ...(await importOriginal<object>()), useIsMobile: () => phone, useAbove: () => computed(() => !phone.value) };
});
vi.mock("@vueuse/core", async (importOriginal) => ({ ...(await importOriginal<object>()), useMediaQuery: () => ref(false) }));
vi.mock("@/lib/motion", () => ({ railTransition: () => ({}) }));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/useGlobalSearch", () => ({
  failedGroupsMessage: () => "",
  useGlobalSearch: () => ({
    data: { get value() { return { groups: groups.value, failedGroups: [] }; } },
    isFetching: fetching,
    isError: ref(false),
    isSemanticPending: ref(false),
    showProUpsell: ref(false),
    dismissProUpsell: vi.fn(),
    thumbnails: ref({}),
  }),
}));
vi.mock("@/composables/search/useLookupCommands", () => ({ useLookupCommands: () => ({ pages, actions }) }));
vi.mock("@/composables/sessions/useSessionActions", () => ({
  useSessionActions: () => ({ pending: ref(false), startSession: vi.fn(), endSession }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm }) }));
vi.mock("@/stores/encounterRun", () => ({ useEncounterRunStore: () => ({ reshuffleInitiative, encounterName: "Ambush" }) }));
vi.mock("@/components/layout/SessionStartDialog.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/components/lookup/LookupDetail.vue", () => ({
  __esModule: true,
  default: { props: ["subject"], template: '<p data-testid="detail">{{ subject.name }}|{{ subject.detail }}</p>' },
}));

import LookupPanel from "./LookupPanel.vue";
import SideDock from "@/components/layout/SideDock.vue";
import { useAppUiStore } from "@/stores/ui/app";
import { useAskUiStore } from "@/stores/ui/ask";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import type { AiLevel } from "@edge-shared/aiLevels.ts";
import { useLookupUiStore } from "@/stores/ui/lookup";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

const hit = (id: string, name: string, route: string, detail?: string) => ({ id, name, route, detail, matchedBy: "name" as const });
const HOLD: SearchGroup[] = [
  { type: "location", label: "Locations", items: [hit("l1", "Holdfast Mill", "/locations?at=l1", "A mill")] },
  { type: "spell", label: "Spells", items: [hit("s1", "Hold Person", "/spells/s1")] },
];

const Host = defineComponent({ render: () => [h(SideDock), h(LookupPanel)] });
const body = () => new DOMWrapper(document.body);
const box = () => body().get<HTMLInputElement>('[data-testid="lookup-box"]');
const askRow = () => body().find('[data-testid="ask-search-row"]');
const rowNamed = (name: string) => body().findAll("button").find((b) => b.text().includes(name))!;
let wrapper: VueWrapper;

async function opened(query = "") {
  wrapper = mount(Host, { attachTo: document.body, global: { stubs: { Transition: false, SearchDrillIn: true } } });
  useLookupUiStore().openPanel();
  await flushPromises();
  if (query) {
    await box().setValue(query);
    await flushPromises();
  }
}

describe("LookupPanel", () => {
  beforeEach(() => {
    canLookUp.value = true;
    setActivePinia(createPinia());
    canAsk.value = true;
    canOpenFamiliar.value = true;
    phone.value = false;
    groups.value = HOLD;
    fetching.value = false;
    pages.value = [];
    actions.value = [];
    push.mockClear();
    count.mockClear();
    confirm.mockClear().mockResolvedValue(true);
    reshuffleInitiative.mockClear();
    endSession.mockClear();
  });
  afterEach(() => {
    wrapper.unmount();
    document.body.innerHTML = "";
  });

  // Bug caught: the hotkey opening the dock with the caret still on the page, so the typing lands on page shortcuts.
  // Bugs (#1449): a DM with no AI not told why meaning search finds nothing, or told so when it is running.
  it.each([
    ["none", true],
    ["search", false],
  ] as [AiLevel, boolean][])("a campaign set to %s says it matches words only: %s", async (level, said) => {
    useAuthStore().membership = { role: "dm" } as never;
    const campaign = useCampaignStore();
    campaign.activeCampaignId = "c1";
    campaign.activeCampaign = { id: "c1", ai_level: level } as never;
    await opened();
    expect(body().find('[data-testid="lookup-words-only"]').exists()).toBe(said);
  });

  it("puts the caret in the box when asked to open", async () => {
    await opened();
    expect(document.activeElement).toBe(box().element);
  });

  // Bug caught: a name opened from the fight pulling focus out of what the DM was typing into.
  it("leaves focus alone when a subject is only shown", async () => {
    wrapper = mount(Host, { attachTo: document.body, global: { stubs: { Transition: false, SearchDrillIn: true } } });
    useLookupUiStore().show({ kind: "spell", id: "s1", name: "Hold Person" });
    await flushPromises();
    expect(document.activeElement).not.toBe(box().element);
  });

  // Bug caught: a result still navigating away from the running fight, or read with the wrong kind or no title line.
  it("reads a picked result in place instead of going to its page", async () => {
    await opened("hold");
    await rowNamed("Holdfast Mill").trigger("click");
    await flushPromises();
    expect(useLookupUiStore().subject).toEqual({ kind: "location", id: "l1", name: "Holdfast Mill", detail: "A mill" });
    expect(body().get('[data-testid="detail"]').text()).toBe("Holdfast Mill|A mill");
    expect(push).not.toHaveBeenCalled();
  });

  // Bug caught: a picked result, a page and an action all counted as one thing (or not at all), so the audit cannot tell search use apart.
  it("counts a picked result as search_pick and nothing else", async () => {
    await opened("hold");
    await rowNamed("Holdfast Mill").trigger("click");
    await flushPromises();
    expect(count).toHaveBeenCalledExactlyOnceWith("action", "search_pick");
  });

  it.each([
    ["a page", { id: "page:/x", kind: "page", label: "Holds page", detail: null, to: "/x" }, "Holds page"],
    ["an action", { id: "run:end-session", kind: "action", label: "End session", detail: null, run: "end-session" }, "End session"],
  ] as const)("counts %s as search_command and not search_pick", async (_n, command, label) => {
    if (command.kind === "page") pages.value = [command];
    else actions.value = [command];
    groups.value = [];
    await opened("e");
    await rowNamed(label).trigger("click");
    await flushPromises();
    expect(count).toHaveBeenCalledExactlyOnceWith("action", "search_command");
  });

  it("counts nothing for typing and looking", async () => {
    await opened("hold");
    expect(count).not.toHaveBeenCalled();
  });

  // Bug caught: rules and the campaign's own records mixed under one heading.
  it("puts a spell under Rules and a place under In this campaign", async () => {
    await opened("hold");
    const text = body().get('[data-testid="lookup-panel"]').text();
    expect(text.indexOf("Rules")).toBeLessThan(text.indexOf("Hold Person"));
    expect(text.indexOf("Hold Person")).toBeLessThan(text.indexOf("In this campaign"));
    expect(text.indexOf("In this campaign")).toBeLessThan(text.indexOf("Holdfast Mill"));
  });

  // Bug caught: the arrow keys counting a block from the wrong offset, so Enter opens another row than the lit one.
  it("walks every block as one list and Enter takes the row it stopped on", async () => {
    pages.value = [{ id: "page:/x", kind: "page", label: "Holds page", detail: null, to: "/x" }];
    await opened("hold");
    for (let i = 0; i < 3; i++) await box().trigger("keydown", { key: "ArrowDown" });
    await box().trigger("keydown", { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/x");
  });

  // Bug caught: Enter with nothing aimed at doing nothing, or taking a row other than the top one.
  it("takes the first row on a bare Enter", async () => {
    await opened("hold");
    await box().trigger("keydown", { key: "Enter" });
    expect(useLookupUiStore().subject).toMatchObject({ kind: "spell", id: "s1" });
  });

  // Bug caught: a quick Enter before the records arrive running a page or action that only happens to be there first.
  it("takes nothing on a bare Enter while records are still being searched", async () => {
    fetching.value = true;
    actions.value = [{ id: "run:end-session", kind: "action", label: "End session", detail: null, run: "end-session" }];
    await opened("end");
    await box().trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(endSession).not.toHaveBeenCalled();
  });

  // Bug caught: a bare Enter on a search that found nothing sending the words to the Familiar, which can cost credits.
  it("never asks the Familiar on a bare Enter", async () => {
    groups.value = [];
    await opened("who is Mara");
    await box().trigger("keydown", { key: "Enter" });
    expect(useAskUiStore().open).toBe(false);
  });

  // Bug caught: Ask offered to a campaign with AI off, or for a single letter.
  it.each([
    { allowed: false, query: "Mara" },
    { allowed: false, query: "" },
  ])("offers no Ask row with AI $allowed and the words '$query'", async ({ allowed, query }) => {
    canAsk.value = allowed;
    canOpenFamiliar.value = false;
    await opened(query);
    expect(askRow().exists()).toBe(false);
    await box().trigger("keydown", { key: "Enter", ctrlKey: true });
    expect(useAskUiStore().open).toBe(false);
  });

  // Bug caught: Ask folded into search but hidden until typing, or a bare Enter on an empty box asking.
  it("offers Ask at rest, opens it empty, and Enter on an empty box does not ask", async () => {
    await opened();
    expect(askRow().exists()).toBe(true);
    expect(askRow().text()).toContain("Ask the Familiar");
    await box().trigger("keydown", { key: "Enter" });
    expect(useAskUiStore().open).toBe(false);
    await askRow().trigger("click");
    const ask = useAskUiStore();
    expect(ask.open).toBe(true);
    expect(ask.pendingQuery).toBeFalsy();
  });

  // Bug caught (#1449 with #1437): at No AI the phone's only way into the Familiar's shelf is this row, and the row
  // must not put the typed words to it, which would ask a model.
  it("at No AI offers the row as an opener that carries no words", async () => {
    canAsk.value = false;
    await opened("who is Mara");
    expect(askRow().exists()).toBe(true);
    expect(askRow().text()).not.toContain("who is Mara");
    await askRow().trigger("click");
    const ask = useAskUiStore();
    expect(ask.open).toBe(true);
    expect(ask.pendingQuery).toBeFalsy();
  });

  it("at No AI asks nothing on mod+Enter", async () => {
    canAsk.value = false;
    await opened("who is Mara");
    await box().trigger("keydown", { key: "Enter", ctrlKey: true });
    expect(useAskUiStore().open).toBe(false);
  });

  // Bug caught: the words lost on the way to the Familiar, or left in the box to be searched again.
  it.each(["row", "mod+Enter"])("carries the words to the Familiar by %s and clears the box", async (way) => {
    await opened("who is Mara");
    if (way === "row") await askRow().trigger("click");
    else await box().trigger("keydown", { key: "Enter", ctrlKey: true });
    await flushPromises();
    const ask = useAskUiStore();
    expect(ask.open).toBe(true);
    expect(ask.pendingQuery).toBe("who is Mara");
    expect(useLookupUiStore().open).toBe(false);
    expect(box().element.value).toBe("");
  });

  // Bug caught: typing on the Chat tab searching into a panel nobody can see, or behind the record still on screen.
  it("comes forward and drops the record being read when something is typed", async () => {
    await opened();
    useLookupUiStore().show({ kind: "spell", id: "s1", name: "Hold Person" });
    useAppUiStore().chatOpen = true;
    await flushPromises();
    await box().setValue("hold");
    await flushPromises();
    expect(useLookupUiStore().open).toBe(true);
    expect(useLookupUiStore().subject).toBeNull();
    expect(useAppUiStore().chatOpen).toBe(false);
  });

  // Bug caught: Escape shutting the dock from a record instead of stepping back to the results.
  it("steps back from a record on Escape, then closes", async () => {
    await opened("hold");
    useLookupUiStore().show({ kind: "spell", id: "s1", name: "Hold Person" });
    await box().trigger("keydown", { key: "Escape" });
    expect(useLookupUiStore().subject).toBeNull();
    expect(useLookupUiStore().open).toBe(true);
    await box().trigger("keydown", { key: "Escape" });
    expect(useLookupUiStore().open).toBe(false);
  });

  // Bug caught: rolling initiative over everyone's numbers from a search box with no question asked.
  it.each([
    { sure: false, calls: 0 },
    { sure: true, calls: 1 },
  ])("rolls initiative only after a yes (answer $sure)", async ({ sure, calls }) => {
    confirm.mockResolvedValue(sure);
    actions.value = [{ id: "run:reroll-initiative", kind: "action", label: "Roll initiative", detail: null, run: "reroll-initiative" }];
    await opened("roll");
    await rowNamed("Roll initiative").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);
    // Look up asks from any page, so the question has to say which fight it means.
    expect(confirm).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ title: "Roll initiative again for Ambush?" }));
    expect(reshuffleInitiative).toHaveBeenCalledTimes(calls);
  });

  // Bug caught: "Quick create" falling through to the initiative question, or opening nothing.
  it("opens the quick-create sheet and asks nothing about initiative", async () => {
    useQuickCreate().close();
    actions.value = [{ id: "run:quick-create", kind: "action", label: "Quick create", detail: null, run: "quick-create" }];
    await opened("quick");
    await rowNamed("Quick create").trigger("click");
    await flushPromises();
    expect(useQuickCreate().request.value).not.toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  // Bug caught: the phone given the desktop's dock (which renders nothing there), so nothing appears at all.
  it("opens as a sheet with no aside on a phone", async () => {
    phone.value = true;
    await opened("hold");
    expect(body().find('[data-testid="lookup-sheet"]').exists()).toBe(true);
    expect(body().find("aside").exists()).toBe(false);
  });

  // Bug caught: the sheet left over the page it was asked to open.
  it("closes the phone's sheet after going to a page", async () => {
    phone.value = true;
    pages.value = [{ id: "page:/x", kind: "page", label: "Holds page", detail: null, to: "/x" }];
    await opened("hold");
    await rowNamed("Holds page").trigger("click");
    expect(push).toHaveBeenCalledWith("/x");
    expect(body().find('[data-testid="lookup-sheet"]').exists()).toBe(false);
  });

  // Bug caught: Enter on another tab runs a row nobody can see (type "end session", read the chat, press Enter).
  it("only comes forward on Enter while another tab shows", async () => {
    actions.value = [{ id: "run:end-session", kind: "action", label: "End session", detail: null, run: "end-session" }];
    groups.value = [];
    await opened("end session");
    useAppUiStore().chatOpen = false;
    await flushPromises();
    useAppUiStore().chatOpen = true;
    await flushPromises();
    expect(useLookupUiStore().open).toBe(false);
    await box().trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(endSession).not.toHaveBeenCalled();
    expect(useLookupUiStore().open).toBe(true);
  });

  // Bug caught: the words stay after an action, so a second Enter runs the opposite one.
  it("clears the box when an action runs", async () => {
    actions.value = [{ id: "run:end-session", kind: "action", label: "End session", detail: null, run: "end-session" }];
    groups.value = [];
    await opened("session");
    await rowNamed("End session").trigger("click");
    await flushPromises();
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(box().element.value).toBe("");
  });

  // Bug caught: Up from no focus skipping the last row (it landed on the one before it).
  it("goes to the last row on Up from the box", async () => {
    pages.value = [
      { id: "page:/a", kind: "page", label: "Alpha", detail: null, to: "/a" },
      { id: "page:/b", kind: "page", label: "Beta", detail: null, to: "/b" },
    ];
    canAsk.value = false;
    canOpenFamiliar.value = false;
    await opened("al");
    await box().trigger("keydown", { key: "ArrowUp" });
    await box().trigger("keydown", { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/b");
  });

  // Bug caught: a player who reaches the DM layout getting the DM's search box.
  it("shows a player no box", async () => {
    canLookUp.value = false;
    await opened();
    expect(body().find('[data-testid="lookup-box"]').exists()).toBe(false);
    expect(body().find('[data-testid="side-dock-tab-lookup"]').exists()).toBe(false);
  });
});
