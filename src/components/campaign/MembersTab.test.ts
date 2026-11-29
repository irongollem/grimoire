import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MembersTab from "./MembersTab.vue";

/** Seating a character nobody owns hands it to the player, so it asks first (#943). */
const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  confirm: vi.fn<() => Promise<boolean>>(),
  setRole: vi.fn(),
  isOwner: { value: true },
  me: { value: "owner" },
  rows: { value: [] as unknown[] },
  active: { value: [] as unknown[] },
  endHandOver: vi.fn(),
  isDM: { value: true },
  deleteCharacter: vi.fn(),
  detach: vi.fn(),
  classes: [] as { party_member_id: string; class_name: string; levels: number; is_primary: boolean; sort_order: number }[],
}));

const member = { id: "m1", user_id: "u1", role: "player", display_name: "Robin", party_member_id: null };
const ownerRow = { id: "m0", user_id: "owner", role: "dm", display_name: "Ola", party_member_id: null };
const coDmRow = { id: "m2", user_id: "u2", role: "dm", display_name: "Cass", party_member_id: "p2" };
const party = [
  { id: "p1", name: "Orphan", level: null, owner_user_id: null, is_dm_managed: false },
  { id: "p2", name: "Mine", level: null, owner_user_id: "u1", is_dm_managed: false },
];

vi.mock("@/composables/useRowsByIds", async (orig) => ({
  ...(await orig<typeof import("@/composables/useRowsByIds")>()),
  useRowsByIds: (await import("@/test/classRowsByIds")).classRowsByIds(() => mocks.classes),
}));
vi.mock("@/composables/party/useCharacterClasses", async (orig) => ({
  ...(await orig<object>()),
  useAllCampaignCharacterClasses: (await import("@/test/classRowsByIds")).campaignClassRows(() => mocks.classes),
}));
vi.mock("@/composables/memorials/useMemorials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/memorials/useMemorials")>()),
  useCampaignMemorials: () => ({ data: { value: [] } }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({ data: mocks.rows, isPending: { value: false } }),
  useUpdateCampaignMember: () => ({ mutate: mocks.mutate }),
  useSetMemberRole: () => ({ isPending: { value: false }, mutate: mocks.setRole }),
  useRemoveCampaignMember: () => ({ isPending: { value: false }, mutate: vi.fn() }),
}));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({
    get isOwner() { return mocks.isOwner.value; },
    activeCampaign: { user_id: "owner" },
    activeCampaignId: "c1",
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    user: { get id() { return mocks.me.value; } },
    get isDM() { return mocks.isDM.value; },
  }),
}));
vi.mock("@/composables/party/useCharacterCaretakers", () => ({
  useCharacterCaretakers: () => ({ active: mocks.active }),
  useEndHandOver: () => ({ isPending: { value: false }, mutate: mocks.endHandOver }),
}));
vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: { value: party }, isPending: { value: false } }),
  useDeletePartyMember: () => ({ isPending: { value: false }, mutateAsync: mocks.deleteCharacter }),
}));
vi.mock("@/composables/party/useCharacterPool", () => ({
  useDetachCharacter: () => ({ isPending: { value: false }, mutateAsync: mocks.detach }),
}));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({
  useCampaignPresence: () => ({ isOnline: () => false }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: vi.fn(), fromError: () => "failed" }),
}));

const EntityComboboxStub = {
  props: ["modelValue", "options"],
  emits: ["update:modelValue"],
  template: "<div />",
};

function mountTab() {
  return mount(MembersTab, { global: { stubs: { EntityCombobox: EntityComboboxStub, CharacterApprovalQueue: true, HandOverDialog: true } } });
}

beforeEach(() => {
  mocks.mutate.mockReset();
  mocks.confirm.mockReset();
  mocks.setRole.mockReset();
  mocks.isOwner.value = true;
  mocks.me.value = "owner";
  mocks.rows.value = [member];
  mocks.active.value = [];
  mocks.endHandOver.mockReset();
  mocks.isDM.value = true;
  mocks.deleteCharacter.mockReset();
  mocks.detach.mockReset();
  mocks.classes = [];
  party.splice(2);
});

function labels(wrapper: ReturnType<typeof mountTab>) {
  return wrapper.findAll("button").map((b) => b.text());
}

describe("MembersTab", () => {
  it("asks before giving away an unowned character, and assigns once confirmed", async () => {
    mocks.confirm.mockResolvedValue(true);
    const wrapper = mountTab();
    wrapper.findComponent(EntityComboboxStub).vm.$emit("update:modelValue", "p1");
    await flushPromises();
    expect(mocks.confirm).toHaveBeenCalledWith(
      "It becomes their character. They keep it if they leave the campaign, and only they can delete it.",
      expect.objectContaining({ title: "Give Orphan to Robin?", confirmLabel: "Give character" }),
    );
    expect(mocks.mutate).toHaveBeenCalledWith(
      { id: "m1", update: { party_member_id: "p1" } },
      expect.anything(),
    );
  });

  it("does nothing when the hand-over is cancelled", async () => {
    mocks.confirm.mockResolvedValue(false);
    const wrapper = mountTab();
    wrapper.findComponent(EntityComboboxStub).vm.$emit("update:modelValue", "p1");
    await flushPromises();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("does not ask for a character the player already owns, or when clearing a seat", async () => {
    const wrapper = mountTab();
    wrapper.findComponent(EntityComboboxStub).vm.$emit("update:modelValue", "p2");
    await flushPromises();
    wrapper.findComponent(EntityComboboxStub).vm.$emit("update:modelValue", "");
    await flushPromises();
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
  });

  describe("co-DM controls (#590)", () => {
    it("labels the owner, a co-DM and a player, and lets the owner promote or demote", () => {
      mocks.rows.value = [ownerRow, coDmRow, member];
      const wrapper = mountTab();
      const text = wrapper.text();
      expect(text).toContain("Owner");
      expect(text).toContain("Co-DM");
      expect(text).toContain("Player");
      expect(text).toContain("Character: Mine, sitting out");
      const buttons = labels(wrapper);
      expect(buttons.filter((l) => l === "Make co-DM")).toHaveLength(1);
      expect(buttons.filter((l) => l === "Back to player")).toHaveLength(1);
      expect(buttons).not.toContain("Hand back the chair");
    });

    it("promotes through the role mutation", async () => {
      mocks.rows.value = [ownerRow, member];
      const wrapper = mountTab();
      await wrapper.findAll("button").find((b) => b.text() === "Make co-DM")!.trigger("click");
      expect(mocks.setRole).toHaveBeenCalledWith({ id: "m1", role: "dm" }, expect.anything());
    });

    it("gives a co-DM only the hand-back control, once confirmed", async () => {
      mocks.isOwner.value = false;
      mocks.me.value = "u2";
      mocks.confirm.mockResolvedValue(true);
      mocks.rows.value = [ownerRow, coDmRow, member];
      const wrapper = mountTab();
      const buttons = labels(wrapper);
      expect(buttons).not.toContain("Make co-DM");
      expect(buttons).not.toContain("Back to player");
      await wrapper.findAll("button").find((b) => b.text() === "Hand back the chair")!.trigger("click");
      await flushPromises();
      expect(mocks.setRole).toHaveBeenCalledWith({ id: "m2", role: "player" }, expect.anything());
    });

    it("keeps the chair when handing it back is cancelled", async () => {
      mocks.isOwner.value = false;
      mocks.me.value = "u2";
      mocks.confirm.mockResolvedValue(false);
      mocks.rows.value = [ownerRow, coDmRow, member];
      const wrapper = mountTab();
      await wrapper.findAll("button").find((b) => b.text() === "Hand back the chair")!.trigger("click");
      await flushPromises();
      expect(mocks.setRole).not.toHaveBeenCalled();
    });

    it("shows a player no role controls", () => {
      mocks.isOwner.value = false;
      mocks.me.value = "u1";
      mocks.rows.value = [ownerRow, member];
      const buttons = labels(mountTab());
      expect(buttons).not.toContain("Make co-DM");
      expect(buttons).not.toContain("Hand back the chair");
    });
  });

  describe("hand-overs (#1059)", () => {
    const handOver = { id: "h1", campaign_id: "c1", party_member_id: "p2", caretaker_user_id: "u3" };
    const caretakerRow = { id: "m3", user_id: "u3", role: "player", display_name: "Tomas", party_member_id: "p2" };
    const ownerOfMine = { ...member, party_member_id: "p2" };

    beforeEach(() => {
      mocks.rows.value = [ownerRow, ownerOfMine, caretakerRow];
      mocks.active.value = [handOver];
    });

    it("says the character is with the caretaker, and who is looking after it", () => {
      const text = mountTab().text();
      expect(text).toContain("Mine is with Tomas");
      expect(text).toContain("Looking after Mine");
    });

    it("lets the DM take the character back", async () => {
      const wrapper = mountTab();
      await wrapper.findAll("button").find((b) => b.text() === "Take back")!.trigger("click");
      expect(mocks.endHandOver).toHaveBeenCalledWith(handOver, expect.anything());
    });

    it("offers the DM Hand to… on an owned character with no hand-over, and not while one is active", () => {
      mocks.active.value = [];
      expect(labels(mountTab())).toContain("Hand over…");
      mocks.active.value = [handOver];
      expect(labels(mountTab()).some((l) => l.startsWith("Hand "))).toBe(false);
    });

    it("hides Hand to… from a player", () => {
      mocks.active.value = [];
      mocks.isDM.value = false;
      expect(labels(mountTab()).some((l) => l.startsWith("Hand "))).toBe(false);
    });

    it("offers a player no take back", () => {
      mocks.isDM.value = false;
      expect(labels(mountTab())).not.toContain("Take back");
    });
  });
});

describe("which characters a seat can pick", () => {
  it("leaves out characters seated with another player but keeps this seat's own", () => {
    mocks.rows.value = [
      { ...member, party_member_id: "p2" },
      { id: "m3", user_id: "u3", role: "player", display_name: "Sam", party_member_id: "p1" },
    ];
    const wrapper = mountTab();
    const [mine, theirs] = wrapper.findAllComponents(EntityComboboxStub);
    expect(mine.props("options").map((o: { id: string }) => o.id)).toEqual(["p2"]);
    expect(theirs.props("options").map((o: { id: string }) => o.id)).toEqual(["p1"]);
  });
});

describe("a character's class on this screen (#1284)", () => {
  const twoClasses = (id: string) => [
    { party_member_id: id, class_name: "Fighter", levels: 4, is_primary: true, sort_order: 0 },
    { party_member_id: id, class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1 },
  ];

  it("names both classes of a multiclass character without a player, not just the primary", () => {
    mocks.classes = twoClasses("p1");
    expect(mountTab().text()).toContain("Fighter 4 / Wizard 3");
  });

  it("builds the seat picker option from the class rows", () => {
    mocks.classes = twoClasses("p1");
    const names = mountTab().findComponent(EntityComboboxStub).props("options").map((o: { name: string }) => o.name);
    expect(names).toContain("Orphan · Fighter 4 / Wizard 3");
  });
});

describe("characters without a player", () => {
  const rowOf = (name: string) => party.find((pm) => pm.name === name)!;
  const orphanNames = (wrapper: ReturnType<typeof mountTab>) =>
    wrapper.findAll("div.space-y-2.pt-2 p.text-heading-xs").map((p) => p.text());

  it("lists only characters nobody holds: not a DM's pool, not a seated one, not a present player's", () => {
    party.push(
      { id: "p3", name: "Pool", level: null, owner_user_id: null, is_dm_managed: true },
      { id: "p4", name: "Left", level: null, owner_user_id: "gone", is_dm_managed: false },
      { id: "p5", name: "Seated", level: null, owner_user_id: null, is_dm_managed: false },
    );
    mocks.rows.value = [{ ...member, party_member_id: "p5" }];
    expect(orphanNames(mountTab()).sort()).toEqual(["Left", "Orphan"]);
  });

  it("deletes an unclaimed character only after the DM confirms", async () => {
    mocks.confirm.mockResolvedValue(false);
    const wrapper = mountTab();
    await wrapper.get('button[aria-label="Remove character"]').trigger("click");
    await flushPromises();
    expect(mocks.deleteCharacter).not.toHaveBeenCalled();
    mocks.confirm.mockResolvedValue(true);
    await wrapper.get('button[aria-label="Remove character"]').trigger("click");
    await flushPromises();
    expect(mocks.deleteCharacter).toHaveBeenCalledWith(rowOf("Orphan"));
  });

  it("detaches a claimed character to its owner's pool, and never deletes it", async () => {
    party.push({ id: "p4", name: "Left", level: null, owner_user_id: "gone", is_dm_managed: false });
    mocks.rows.value = [member];
    mocks.confirm.mockResolvedValue(false);
    const wrapper = mountTab();
    const detach = wrapper.get("button[aria-label=\"Detach: return to owner's pool\"]");
    await detach.trigger("click");
    await flushPromises();
    expect(mocks.detach).not.toHaveBeenCalled();
    mocks.confirm.mockResolvedValue(true);
    await detach.trigger("click");
    await flushPromises();
    expect(mocks.detach).toHaveBeenCalledWith("p4");
    expect(mocks.deleteCharacter).not.toHaveBeenCalled();
  });
});
