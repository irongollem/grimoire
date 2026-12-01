import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import type { PartyMember } from "@/types/party.types";
import type { ResourcePool } from "@/rules/features/characterFeatures";

// Plain functions rather than vi.fn: vitest tracks the promise a spy returns and
// reports a rejected one as unhandled even when the code under test catches it.
const mocks = vi.hoisted(() => ({
  fail: false,
  updateMember: (_arg?: unknown): Promise<void> => (mocks.fail ? Promise.reject(new Error("offline")) : Promise.resolve()),
  resourceCalls: [] as unknown[],
  useResource: (arg?: unknown): Promise<void> => {
    mocks.resourceCalls.push(arg);
    return mocks.fail ? Promise.reject(new Error("offline")) : Promise.resolve();
  },
}));

vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({
    mutateAsync: (arg?: unknown) => mocks.updateMember(arg),
    isPending: { value: false },
    error: { value: null },
  }),
  useResource: () => ({ mutateAsync: (arg?: unknown) => mocks.useResource(arg), isPending: { value: false } }),
}));

const wild = vi.hoisted(() => ({ rules: { value: { maxUses: 2, shortRestRegain: 1 } as { maxUses: number | null; shortRestRegain: "all" | 1 } } }));
vi.mock("@/composables/player/useWildshapeDruid", () => ({ useWildshapeDruid: () => ({ rules: wild.rules }) }));

import { useFeatureUses } from "./useFeatureUses";

const rage: ResourcePool = {
  key: "rage", label: "Rage", max: 3, recharge: "long", shortRestRegain: null, pool: false, sources: ["Rage"],
};

function setup() {
  const member = ref({
    id: "pm-1",
    class_choices: {},
    resources_used: {},
  } as unknown as PartyMember);
  const uses = useFeatureUses(member, ref([rage]));
  return Object.assign(uses, { member });
}

describe("useFeatureUses write failure", () => {
  beforeEach(() => { mocks.fail = false; mocks.resourceCalls.length = 0; });

  it("keeps a spend while the write succeeds", async () => {
    mocks.fail = false;
    const uses = setup();
    await uses.spend({ key: "rage", amount: 1 });
    expect(uses.remaining("rage")).toBe(2);
  });

  it("two quick taps spend two uses, not the same one twice", async () => {
    const uses = setup();
    await Promise.all([uses.spend({ key: "rage", amount: 1 }), uses.spend({ key: "rage", amount: 1 })]);
    expect(uses.remaining("rage")).toBe(1);
  });

  it("follows the character when it refetches with different uses, e.g. spent on another device", async () => {
    const uses = setup();
    uses.member.value = { ...uses.member.value, resources_used: { rage: { used: 2, rest: "long" } } } as unknown as PartyMember;
    await Promise.resolve();
    expect(uses.remaining("rage")).toBe(1);
  });

  it("a cost-free action is always payable", () => {
    expect(setup().payable(null)).toBe(true);
  });

  it("restores the pool and rethrows when the write fails", async () => {
    mocks.fail = true;
    const uses = setup();
    await expect(uses.spend({ key: "rage", amount: 1 })).rejects.toThrow("offline");
    expect(uses.remaining("rage")).toBe(3);
  });

  // Bug caught: each tap sent "one fewer than the last answer", so two quick taps wrote the same count; the server must be told to ADD one each time.
  it("two quick taps send two single spends the server adds up, with the pool's maximum and how it returns", async () => {
    const uses = setup();
    await Promise.all([uses.spend({ key: "rage", amount: 1 }), uses.spend({ key: "rage", amount: 1 })]);
    expect(mocks.resourceCalls).toEqual([
      { partyMemberId: "pm-1", key: "rage", by: 1, max: 3, rest: "long" },
      { partyMemberId: "pm-1", key: "rage", by: 1, max: 3, rest: "long" },
    ]);
  });

  // Bug caught: a spend the server refused stayed on the sheet.
  it("a refused spend is shown as not spent again", async () => {
    const uses = setup();
    await uses.spend({ key: "rage", amount: 1 });
    mocks.fail = true;
    await expect(uses.spend({ key: "rage", amount: 1 })).rejects.toThrow("offline");
    expect(uses.remaining("rage")).toBe(2);
  });

  // Bug caught: a short-rest regain pool lost its regain when written, so a short rest gave back nothing.
  it("sends the pool's short-rest regain along with the spend", async () => {
    const uses = setup();
    const channel: ResourcePool = { ...rage, key: "channel", recharge: "long", shortRestRegain: 1 };
    const member = ref({ id: "pm-1", class_choices: {}, resources_used: {} } as unknown as PartyMember);
    await useFeatureUses(member, ref([channel])).spend({ key: "channel", amount: 1 });
    expect(mocks.resourceCalls).toEqual([{ partyMemberId: "pm-1", key: "channel", by: 1, max: 3, rest: "long", shortRestRegain: 1 }]);
    expect(uses.remaining("rage")).toBe(3);
  });

  // Bug caught: restoring a use that was never spent still called the server.
  it("giving back a use nothing was spent from calls nothing; giving one back sends a negative change", async () => {
    const uses = setup();
    await uses.restore("rage");
    expect(mocks.resourceCalls).toEqual([]);
    await uses.spend({ key: "rage", amount: 2 });
    await uses.restore("rage", 1);
    expect(mocks.resourceCalls[1]).toMatchObject({ key: "rage", by: -1 });
    expect(uses.remaining("rage")).toBe(2);
  });

  // Bug caught: an unlimited pool (2014 Rage at 20) wrote a count nothing ever reads back.
  it("an unlimited pool is paid without a call", async () => {
    const member = ref({ id: "pm-1", class_choices: {}, resources_used: {} } as unknown as PartyMember);
    const unlimited: ResourcePool = { ...rage, max: "unlimited" };
    await useFeatureUses(member, ref([unlimited])).spend({ key: "rage", amount: 1 });
    expect(mocks.resourceCalls).toEqual([]);
  });

  it("restores the toggle and the pool together when the combined write fails", async () => {
    mocks.fail = true;
    const uses = setup();
    await expect(uses.setToggle("rage", true, { key: "rage", amount: 1 })).rejects.toThrow("offline");
    expect(uses.isOn("rage")).toBe(false);
    expect(uses.remaining("rage")).toBe(3);
  });
});

describe("useFeatureUses toggles", () => {
  beforeEach(() => { mocks.fail = false; mocks.resourceCalls.length = 0; });

  // Bug caught: a toggle with a cost was two writes (spend, then switch), so a failure between them paid without switching.
  it("switching on a toggle that costs a use is one call that pays and switches", async () => {
    const uses = setup();
    await uses.setToggle("rage", true, { key: "rage", amount: 1 });
    expect(mocks.resourceCalls).toEqual([{ partyMemberId: "pm-1", key: "rage", by: 1, max: 3, rest: "long", toggle: "rage_active", on: true }]);
    expect(uses.isOn("rage")).toBe(true);
    expect(uses.remaining("rage")).toBe(2);
  });

  // Bug caught: a toggle with no cost went through the spending call and was refused for want of a pool.
  it("a toggle with no cost is only a class choices write", async () => {
    const uses = setup();
    const writes: unknown[] = [];
    mocks.updateMember = (arg?: unknown) => { writes.push(arg); return Promise.resolve(); };
    await uses.setToggle("rage", true, null);
    expect(mocks.resourceCalls).toEqual([]);
    expect(writes).toEqual([{ id: "pm-1", update: { class_choices: { rage_active: true } } }]);
  });

  it("does not charge a toggle's cost when switching it off", async () => {
    const uses = setup();
    await uses.setToggle("rage", false, { key: "rage", amount: 1 });
    expect(uses.remaining("rage")).toBe(3);
    expect(mocks.resourceCalls).toEqual([]);
  });
});

describe("useFeatureUses Wild Shape", () => {
  const calls: unknown[] = [];
  function setupWild(used: number) {
    calls.length = 0;
    mocks.updateMember = (arg?: unknown) => {
      if (mocks.fail) return Promise.reject(new Error("offline"));
      calls.push(arg);
      return Promise.resolve();
    };
    const member = ref({
      id: "pm-1", class_choices: {}, resources_used: {}, wildshapes_used: used,
    } as unknown as PartyMember);
    return useFeatureUses(member, ref([]));
  }
  const cost = { key: "wild_shape", amount: 1 };

  beforeEach(() => {
    mocks.fail = false;
    wild.rules.value = { maxUses: 2, shortRestRegain: 1 };
  });

  it("is a virtual pool of the maximum less the spent count", () => {
    const uses = setupWild(1);
    expect(uses.remaining("wild_shape")).toBe(1);
    expect(uses.pools.value.map(p => p.key)).toEqual(["wild_shape"]);
  });

  it("spends by raising wildshapes_used, the Wild Shape tab's own write", async () => {
    const uses = setupWild(0);
    await uses.spend(cost);
    expect(calls).toEqual([{ id: "pm-1", update: { wildshapes_used: 1 } }]);
    expect(uses.remaining("wild_shape")).toBe(1);
    await uses.spend(cost);
    expect(calls[1]).toEqual({ id: "pm-1", update: { wildshapes_used: 2 } });
  });

  it("refuses a spend with none left and writes nothing", async () => {
    const uses = setupWild(2);
    expect(uses.payable(cost)).toBe(false);
    await expect(uses.spend(cost)).rejects.toThrow("Wild Shape");
    expect(calls).toEqual([]);
  });

  it("is unusable, never free, for a character with no Wild Shape", async () => {
    wild.rules.value = { maxUses: 0, shortRestRegain: 1 };
    const uses = setupWild(0);
    expect(uses.remaining("wild_shape")).toBeNull();
    expect(uses.payable(cost)).toBe(false);
    await expect(uses.spend(cost)).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it("never runs out when unlimited and changes nothing", async () => {
    wild.rules.value = { maxUses: null, shortRestRegain: "all" };
    const uses = setupWild(0);
    expect(uses.payable(cost)).toBe(true);
    await uses.spend(cost);
    expect(calls).toEqual([{ id: "pm-1", update: { wildshapes_used: 0 } }]);
  });

  it("puts the spent count back when the write fails", async () => {
    mocks.fail = true;
    const uses = setupWild(0);
    await expect(uses.spend(cost)).rejects.toThrow("offline");
    expect(uses.remaining("wild_shape")).toBe(2);
  });

  it("pays a toggle's Wild Shape cost in the same write that switches it on", async () => {
    const uses = setupWild(0);
    await uses.setToggle("lunar", true, cost);
    expect(calls).toEqual([{ id: "pm-1", update: { class_choices: { lunar_active: true }, wildshapes_used: 1 } }]);
  });

  it("does not charge a toggle's Wild Shape cost when switching it off", async () => {
    const uses = setupWild(0);
    await uses.setToggle("lunar", false, cost);
    expect(uses.remaining("wild_shape")).toBe(2);
  });

  it("never restores Wild Shape below none spent", async () => {
    const uses = setupWild(0);
    await uses.restore("wild_shape");
    expect(uses.remaining("wild_shape")).toBe(2);
    expect(calls).toEqual([{ id: "pm-1", update: { wildshapes_used: 0 } }]);
  });
});
