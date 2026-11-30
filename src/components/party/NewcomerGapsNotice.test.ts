import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import NewcomerGapsNotice from "./NewcomerGapsNotice.vue";
import { usePartyUiStore } from "@/stores/ui/party";
import type { NewcomerGap } from "@/lib/party/newcomerGaps";

const state = vi.hoisted(() => ({ isDM: true }));
const mocks = vi.hoisted(() => ({
  share: vi.fn<(input: { partyMemberId: string; items: { kind: string; id: string }[] }) => Promise<number>>(),
  success: vi.fn(),
  error: vi.fn(),
}));
const gapsData = vi.hoisted(() => ({ value: null as unknown as { value: Map<string, NewcomerGap[]> }, isError: { value: false } }));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: state.isDM }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp-1" }) }));
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref([{ id: "p1", name: "Brakka" }, { id: "p2", name: "Ilsa" }]) }),
}));
vi.mock("@/composables/party/useNewcomerGaps", () => ({
  useNewcomerGaps: () => ({ data: gapsData.value, isError: gapsData.isError }),
  useShareWithNewcomer: () => ({ mutateAsync: mocks.share }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: mocks.success, error: mocks.error, fromError: () => "failed" }),
}));

const gap = (id: string, over: Partial<NewcomerGap> = {}): NewcomerGap => ({
  kind: "notes",
  id,
  label: `Note ${id}`,
  parent_kind: null,
  parent_id: null,
  ...over,
});

function setGaps(entries: [string, NewcomerGap[]][]) {
  gapsData.value = ref(new Map(entries));
}

function mountNotice() {
  return mount(NewcomerGapsNotice, { global: { stubs: { RouterLink: { props: ["to"], template: "<a :href='to'><slot /></a>" } } } });
}

const button = (wrapper: ReturnType<typeof mountNotice>, label: string, scope: ReturnType<typeof mountNotice> | null = null) =>
  (scope ?? wrapper).findAll("button").find((b) => b.text() === label)!;

beforeEach(() => {
  setActivePinia(createPinia());
  usePartyUiStore().newcomerKept = {};
  state.isDM = true;
  mocks.share.mockReset().mockResolvedValue(1);
  mocks.success.mockReset();
  mocks.error.mockReset();
  gapsData.isError.value = false;
  setGaps([]);
});

describe("NewcomerGapsNotice", () => {
  // Bug caught: an empty section (a heading and a border) shown when nobody is missing anything.
  it("renders nothing when no character is missing anything", () => {
    expect(mountNotice().find("section").exists()).toBe(false);
  });

  // Bug caught: the DM's prompt (and the names of what the party knows) shown to a player.
  it("renders nothing for a player", () => {
    state.isDM = false;
    setGaps([["p1", [gap("n1")]]]);
    expect(mountNotice().find("section").exists()).toBe(false);
  });

  // Bug caught: one line for the whole party, or a count that includes the wrong character's gaps.
  it("says, per character, who does not know how many things", () => {
    setGaps([["p1", [gap("n1"), gap("n2"), gap("n3")]], ["p2", [gap("n4")]]]);
    const toggles = mountNotice().findAll("[data-testid=newcomer-toggle]").map((t) => t.text());
    expect(toggles).toEqual([
      "Brakka doesn't know 3 things the rest of the party does",
      "Ilsa doesn't know 1 thing the rest of the party does",
    ]);
  });

  // Bug caught: the list is always open (a long wall of rows) or can never be opened.
  it("opens the list of what is missing on the toggle", async () => {
    setGaps([["p1", [gap("n1")]]]);
    const wrapper = mountNotice();
    const list = () => wrapper.find("ul").element as HTMLElement;
    expect(list().style.display).toBe("none");
    await wrapper.find("[data-testid=newcomer-toggle]").trigger("click");
    expect(list().style.display).not.toBe("none");
    expect(wrapper.find("[data-testid=newcomer-gap]").text()).toContain("Note n1");
  });

  // Bug caught: a label that has a page is plain text, or a kind with no page links to a route that 404s.
  it("links a label to its page and leaves one with no page as plain text", () => {
    setGaps([["p1", [gap("n1"), gap("m1", { kind: "world_links", label: "A tie" }), gap("e1", { kind: "npc_memories", label: "A memory", parent_kind: "npcs", parent_id: "x9" })]]]);
    const rows = mountNotice().findAll("[data-testid=newcomer-gap]");
    expect(rows[0]!.find("a").attributes("href")).toBe("/notes/n1");
    expect(rows[1]!.find("a").exists()).toBe(false);
    expect(rows[2]!.find("a").attributes("href")).toBe("/npcs/x9");
  });

  // Bug caught: Keep remembered nothing (reappears at once), or hid the whole character for one kept item.
  it("Keep hides that item and the character goes when every item is kept", async () => {
    setGaps([["p1", [gap("n1"), gap("n2")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Keep", wrapper.findAll("[data-testid=newcomer-gap]")[0] as never).trigger("click");
    expect(wrapper.findAll("[data-testid=newcomer-gap]").map((r) => r.text())).toEqual([expect.stringContaining("Note n2")]);
    expect(wrapper.find("[data-testid=newcomer-toggle]").text()).toBe("Brakka doesn't know 1 thing the rest of the party does");
    await button(wrapper, "Keep").trigger("click");
    expect(wrapper.find("section").exists()).toBe(false);
  });

  // Bug caught: Keep was permanent for the character, so a thing the party learns later was never offered.
  it("brings the character back when a NEW gap appears after Keep all", async () => {
    setGaps([["p1", [gap("n1")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Keep all").trigger("click");
    expect(wrapper.find("section").exists()).toBe(false);
    setGaps([["p1", [gap("n1"), gap("n2")]]]);
    const again = mountNotice();
    expect(again.find("[data-testid=newcomer-toggle]").text()).toBe("Brakka doesn't know 1 thing the rest of the party does");
    expect(again.find("[data-testid=newcomer-gap]").text()).toContain("Note n2");
  });

  // Bug caught: Keep for one character hid the same item for another.
  it("keeps per character", async () => {
    setGaps([["p1", [gap("n1")]], ["p2", [gap("n1")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Keep all", wrapper.findAll("[data-testid=newcomer-group]")[0] as never).trigger("click");
    expect(wrapper.findAll("[data-testid=newcomer-group]")).toHaveLength(1);
    expect(wrapper.find("[data-testid=newcomer-toggle]").text()).toContain("Ilsa");
  });

  // Bug caught: Share all re-shared what the DM kept, or left something out.
  it("Share all sends every item not kept for that character, and nothing kept", async () => {
    setGaps([["p1", [gap("n1"), gap("n2", { kind: "npcs" }), gap("n3")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Keep", wrapper.findAll("[data-testid=newcomer-gap]")[2] as never).trigger("click");
    mocks.share.mockResolvedValue(2);
    await button(wrapper, "Share all").trigger("click");
    await flushPromises();
    expect(mocks.share).toHaveBeenCalledWith({
      partyMemberId: "p1",
      items: [{ kind: "notes", id: "n1" }, { kind: "npcs", id: "n2" }],
    });
    expect(mocks.success).toHaveBeenCalledWith(expect.stringContaining("2 things are now shared with Brakka"));
  });

  // Bug caught: Share on one row shared the whole list.
  it("Share sends just that one item", async () => {
    setGaps([["p1", [gap("n1"), gap("n2")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Share", wrapper.findAll("[data-testid=newcomer-gap]")[1] as never).trigger("click");
    await flushPromises();
    expect(mocks.share).toHaveBeenCalledWith({ partyMemberId: "p1", items: [{ kind: "notes", id: "n2" }] });
    expect(mocks.success).toHaveBeenCalledWith("Note n2 is now shared with Brakka and the rest of the party.");
  });

  // Bug caught: a refused share was swallowed, so the DM believed the party knew it.
  it("surfaces a refused share as an error toast, never a success", async () => {
    mocks.share.mockRejectedValue(new Error("42501"));
    setGaps([["p1", [gap("n1")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Share all").trigger("click");
    await flushPromises();
    expect(mocks.error).toHaveBeenCalledWith("failed");
    expect(mocks.success).not.toHaveBeenCalled();
  });

  // Bug caught: the toast counted the rows asked for, so a row shared or deleted meanwhile still read as shared.
  it("reports the count the server changed, not the count asked for", async () => {
    mocks.share.mockResolvedValue(1);
    setGaps([["p1", [gap("n1"), gap("n2")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Share all").trigger("click");
    await flushPromises();
    expect(mocks.success).toHaveBeenCalledWith("1 thing is now shared with Brakka and the rest of the party.");
  });

  it("says nothing was left when the server changed nothing", async () => {
    mocks.share.mockResolvedValue(0);
    setGaps([["p1", [gap("n1")]]]);
    const wrapper = mountNotice();
    await button(wrapper, "Share").trigger("click");
    await flushPromises();
    expect(mocks.success).toHaveBeenCalledWith("Nothing was left to share with Brakka.");
  });

  // Bug caught: a failed read looked exactly like "nobody is missing anything", so the notice just vanished.
  it("shows an error, not silence, when the gaps could not be read", () => {
    gapsData.isError.value = true;
    expect(mountNotice().find("[data-testid=newcomer-error]").exists()).toBe(true);
  });

  // Bug caught: kept keys were never forgotten, so the device's list grew for ever.
  it("forgets kept items that are no longer gaps, and keeps the ones still missing", () => {
    usePartyUiStore().newcomerKept = {
      "camp-1:p1": ["notes:n1", "notes:gone"],
      "camp-1:left": ["notes:x"],
      "camp-2:p1": ["notes:other"],
    };
    setGaps([["p1", [gap("n1")]]]);
    mountNotice();
    expect(usePartyUiStore().newcomerKept).toEqual({ "camp-1:p1": ["notes:n1"], "camp-2:p1": ["notes:other"] });
  });
});
