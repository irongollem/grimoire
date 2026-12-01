// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import LevelGrantTool from "./LevelGrantTool.vue";

const mocks = vi.hoisted(() => ({
  party: undefined as { id: string; name: string; level: number }[] | undefined,
  grantParty: vi.fn(),
  confirm: vi.fn(),
  confirmResult: true,
  success: vi.fn(),
  recent: undefined as { id: string; memberName: string; grantedAt: string; takenBack: boolean }[] | undefined,
}));

vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref(mocks.party), isError: ref(false), refetch: vi.fn() }),
}));
vi.mock("@/composables/party/useMemberClassLabels", () => ({ useMemberClassLabels: () => ({ labelOf: () => "" }) }));
vi.mock("@/composables/party/useLevelGrants", () => ({
  useGrantLevelToParty: () => ({ mutateAsync: mocks.grantParty, isPending: ref(false) }),
  useCampaignLevelGrants: () => ({ data: ref(mocks.recent), isError: ref(false) }),
}));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm: (...args: unknown[]) => { mocks.confirm(...args); return Promise.resolve(mocks.confirmResult); } }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: mocks.success, error: vi.fn(), fromError: (_e: unknown, fallback: string) => fallback }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));

const mountTool = (props: { compact?: boolean } = {}) =>
  mount(LevelGrantTool, { props, global: { stubs: { LevelGrantRow: { props: ["member"], template: "<li>{{ member.name }}</li>" }, ListSkeleton: { template: "<div data-testid='skeleton' />" } } } });
const everyone = (w: ReturnType<typeof mountTool>) => w.findAll("button").find((b) => b.text() === "Level up everyone");

describe("LevelGrantTool", () => {
  beforeEach(() => {
    mocks.party = [{ id: "a", name: "Mira", level: 3 }, { id: "b", name: "Tor", level: 20 }];
    mocks.grantParty.mockReset().mockResolvedValue(1);
    mocks.confirm.mockReset();
    mocks.confirmResult = true;
    mocks.success.mockReset();
    mocks.recent = undefined;
  });

  it("lists every character, and shows a skeleton while the party loads", () => {
    expect(mountTool().text()).toContain("Mira");
    mocks.party = undefined;
    expect(mountTool().find("[data-testid=skeleton]").exists()).toBe(true);
  });

  it("says so in one sentence when there is no one to level", () => {
    mocks.party = [];
    expect(mountTool().text()).toContain("There are no characters in this campaign yet.");
  });

  // Bug: a cancelled confirm still levelled the whole party.
  it("gives nobody a level when the confirm is cancelled", async () => {
    mocks.confirmResult = false;
    await everyone(mountTool())?.trigger("click");
    await flushPromises();
    expect(mocks.grantParty).not.toHaveBeenCalled();
  });

  // Bug: the confirm counted a character at the level cap, promising one more level than would be given.
  it("names how many will get a level, leaving out the one at the cap, then says how many did", async () => {
    await everyone(mountTool())?.trigger("click");
    await flushPromises();
    expect(mocks.confirm.mock.calls[0]?.[0]).toBe("Give every character a level? 1 character will get one.");
    expect(mocks.grantParty).toHaveBeenCalledWith("c1");
    expect(mocks.success).toHaveBeenCalledWith("1 character was given a level.");
  });

  it("is disabled when everyone is at the cap", () => {
    mocks.party = [{ id: "b", name: "Tor", level: 20 }];
    expect(everyone(mountTool())?.attributes("disabled")).toBeDefined();
  });

  it("keeps Recent collapsed, shows taken-back grants struck through, and hides it in the compact form", async () => {
    mocks.recent = [{ id: "g1", memberName: "Mira", grantedAt: "2026-11-12T10:00:00Z", takenBack: true }];
    const w = mountTool();
    expect(w.text()).not.toContain("was given a level,");
    await w.findAll("button").find((b) => b.text() === "Recent")?.trigger("click");
    const line = w.find("li.line-through");
    expect(line.text()).toContain("Mira was given a level,");
    expect(line.text()).toContain("taken back");
    expect(mountTool({ compact: true }).text()).not.toContain("Recent");
  });
});
