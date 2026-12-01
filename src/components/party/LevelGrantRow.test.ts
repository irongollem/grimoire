// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import LevelGrantRow from "./LevelGrantRow.vue";
import type { PartyMember } from "@/types/party.types";

const mocks = vi.hoisted(() => ({
  grant: vi.fn(),
  takeBack: vi.fn(),
  confirm: true,
  partyLevel: 5 as number | null,
  earned: null as string | null,
  error: vi.fn(),
}));

vi.mock("@/composables/party/useLevelGrants", () => ({
  useGrantLevels: () => ({ mutateAsync: mocks.grant, isPending: ref(false) }),
  useTakeBackLevel: () => ({ mutateAsync: mocks.takeBack, isPending: ref(false) }),
}));
vi.mock("@/composables/party/useLevelUp", () => ({ useLevelUp: () => ({ earned: ref(mocks.earned) }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: () => Promise.resolve(mocks.confirm) }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: mocks.error, fromError: (_e: unknown, fallback: string) => fallback }),
}));
vi.mock("@/composables/useLowArt", () => ({ useLowArt: () => ({ lowArt: ref(false) }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: { id: "c1", party_level: mocks.partyLevel } }) }));

const member = (over: Partial<PartyMember> = {}) =>
  ({ id: "m1", name: "Mira", level: 3, unspent_levels: 0, portrait_url: null, portrait_focal_point: null, ...over }) as PartyMember;

const mountRow = (m: PartyMember) =>
  mount(LevelGrantRow, { props: { member: m, classLabel: "Wizard 3" }, global: { stubs: { FocalImage: true } } });
const button = (w: ReturnType<typeof mountRow>, label: string) => w.findAll("button").find((b) => b.text() === label);

describe("LevelGrantRow", () => {
  beforeEach(() => {
    mocks.grant.mockReset().mockResolvedValue(undefined);
    mocks.takeBack.mockReset().mockResolvedValue(undefined);
    mocks.error.mockReset();
    mocks.confirm = true;
    mocks.partyLevel = 5;
    mocks.earned = null;
  });

  it("shows the class line and level, and a character below the party level", () => {
    const text = mountRow(member()).text();
    expect(text).toContain("Wizard 3 · Level 3");
    expect(text).toContain("Below the party's level 5");
  });

  it("gives one level", async () => {
    await button(mountRow(member()), "Give a level")?.trigger("click");
    expect(mocks.grant).toHaveBeenCalledWith({ memberId: "m1", count: 1 });
  });

  // Bug: bringing a character up to the party gave one level, leaving a DM to click the rest by hand.
  it("brings a character two levels behind up to the party level in one grant", async () => {
    const w = mountRow(member({ level: 3 }));
    await button(w, "Bring to level 5")?.trigger("click");
    expect(mocks.grant).toHaveBeenCalledWith({ memberId: "m1", count: 2 });
  });

  it("offers no bring-up when only one level behind (Give a level is the same thing)", () => {
    expect(button(mountRow(member({ level: 4 })), "Bring to level 5")).toBeUndefined();
  });

  // Bug: a character already at level 20 could be offered another level.
  it("offers no level to a character at the cap", () => {
    const w = mountRow(member({ level: 20, unspent_levels: 0 }));
    expect(button(w, "Give a level")).toBeUndefined();
  });

  // Bug: Take back shown for a level already spent, which the database refuses.
  it("shows Take back only while a level is held", () => {
    expect(button(mountRow(member()), "Take back")).toBeUndefined();
    const w = mountRow(member({ level: 4, unspent_levels: 1 }));
    expect(button(w, "Take back")).toBeDefined();
    expect(w.text()).toContain("1 level to spend");
  });

  // Bug: a cancelled confirm still took the level back.
  it("takes nothing back when the confirm is cancelled, and takes it back when confirmed", async () => {
    const m = member({ level: 4, unspent_levels: 1 });
    mocks.confirm = false;
    await button(mountRow(m), "Take back")?.trigger("click");
    await flushPromises();
    expect(mocks.takeBack).not.toHaveBeenCalled();
    mocks.confirm = true;
    await button(mountRow(m), "Take back")?.trigger("click");
    await flushPromises();
    expect(mocks.takeBack).toHaveBeenCalledWith("m1");
  });

  it("says a refused grant instead of swallowing it", async () => {
    mocks.grant.mockRejectedValue(new Error("refused"));
    await button(mountRow(member()), "Give a level")?.trigger("click");
    await flushPromises();
    expect(mocks.error).toHaveBeenCalledWith("Could not give the level.");
  });
});
