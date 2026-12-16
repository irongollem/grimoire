import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CharacterPoolCard from "./CharacterPoolCard.vue";
import type { PartyMember } from "@/types/party.types";
import type { Campaign } from "@/types/campaign.types";

const attach = vi.fn();
const detach = vi.fn();
const remove = vi.fn();
const confirmMock = vi.fn();
const push = vi.fn();
const toastError = vi.fn();
const toastInfo = vi.fn();
const takeSeat = vi.fn();
const seat = { linkedPartyMemberId: null as string | null };
const refetchReviews = vi.fn();

vi.mock("@/composables/memorials/useMemorials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/memorials/useMemorials")>()),
  useWallMemorials: () => ({ data: { value: { memorials: [] } } }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: confirmMock }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: vi.fn(), info: toastInfo, error: toastError, fromError: (e: unknown) => String(e) }),
}));
vi.mock("@/composables/party/useCharacterContentReviews", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/composables/party/useCharacterContentReviews")>();
  return { ...actual, useCharacterContentReviews: () => ({ refetch: refetchReviews }) };
});
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ switchToCampaign: vi.fn() }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ refreshMembership: vi.fn(), get linkedPartyMemberId() { return seat.linkedPartyMemberId; } }),
}));
vi.mock("@/composables/party/useParty", () => ({ useSetActiveCharacter: () => ({ mutateAsync: takeSeat }) }));
vi.mock("@/composables/party/useCharacterPool", () => ({
  useAttachCharacter: () => ({ mutateAsync: attach, isPending: false }),
  useDetachCharacter: () => ({ mutateAsync: detach, isPending: false }),
  useCloneCharacter: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePoolCharacter: () => ({ mutateAsync: remove, isPending: false }),
}));

const character = { id: "pm1", name: "Mira", level: 3, ruleset: "2024", portrait_url: null } as unknown as PartyMember;
const strict = { id: "c14", name: "Old Keep", game_system: "dnd5e-2014", allows_mixed_rulesets: false } as Campaign;
const open = { id: "c24", name: "New Keep", game_system: "dnd5e-2024", allows_mixed_rulesets: false } as Campaign;

function mountCard(label = "Wizard") {
  return mount(CharacterPoolCard, {
    props: { character, classLabel: label, attachedCampaign: null, availableCampaigns: [strict, open], waitingCount: 0 },
    global: { stubs: { FocalImage: true, RulesetBounceDialog: true } },
  });
}

async function openPicker(wrapper: ReturnType<typeof mountCard>) {
  await wrapper.findAll("button").find((b) => b.text() === "Join a campaign")?.trigger("click");
}

function tableButton(wrapper: ReturnType<typeof mountCard>, name: string) {
  const found = wrapper.findAll("button").find((b) => b.text().includes(name));
  if (!found) throw new Error(`No table ${name}`);
  return found;
}

describe("CharacterPoolCard editions", () => {
  beforeEach(() => {
    attach.mockReset();
    toastError.mockReset();
    toastInfo.mockReset();
    refetchReviews.mockReset();
  });

  it("names every class of a multiclass character, not only the first (#1284)", () => {
    expect(mountCard("Fighter 4 / Wizard 3").text()).toContain("Fighter 4 / Wizard 3 · Level 3");
  });

  it("shows the character's edition and each table's", async () => {
    const wrapper = mountCard();
    expect(wrapper.text()).toContain("Level 3 · 2024");
    await openPicker(wrapper);
    expect(wrapper.text()).toContain("Old Keep · plays the 2014 rules");
    expect(wrapper.text()).toContain("New Keep · 2024");
  });

  it("opens the bounce dialog without attaching when the table will not take the character", async () => {
    const wrapper = mountCard();
    await openPicker(wrapper);
    await tableButton(wrapper, "Old Keep").trigger("click");
    expect(attach).not.toHaveBeenCalled();
    const dialog = wrapper.findComponent({ name: "RulesetBounceDialog" });
    expect(dialog.props("campaignGameSystem")).toBe("dnd5e-2014");
    expect(dialog.props("campaignName")).toBe("Old Keep");
  });

  it("attaches directly to an admissible table", async () => {
    attach.mockResolvedValue(undefined);
    const wrapper = mountCard();
    await openPicker(wrapper);
    await tableButton(wrapper, "New Keep").trigger("click");
    expect(attach).toHaveBeenCalledWith({ partyMemberId: "pm1", campaignId: "c24" });
  });

  it("opens the dialog when an attach is refused anyway, and toasts any other failure", async () => {
    attach.mockRejectedValueOnce({
      code: "RS001",
      details: JSON.stringify({ character_ruleset: "2024", campaign_ruleset: "2014", campaign_game_system: "dnd5e-2014" }),
    });
    const wrapper = mountCard();
    await openPicker(wrapper);
    await tableButton(wrapper, "New Keep").trigger("click");
    await flushPromises();
    expect(wrapper.findComponent({ name: "RulesetBounceDialog" }).exists()).toBe(true);
    expect(toastError).not.toHaveBeenCalled();

    attach.mockRejectedValueOnce(new Error("nope"));
    const second = mountCard();
    await openPicker(second);
    await tableButton(second, "New Keep").trigger("click");
    await flushPromises();
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("says so when the table benched the character it just attached", async () => {
    attach.mockResolvedValue(undefined);
    refetchReviews.mockResolvedValue({ data: [{ status: "pending" }, { status: "approved" }] });
    const wrapper = mountCard();
    await openPicker(wrapper);
    await tableButton(wrapper, "New Keep").trigger("click");
    await flushPromises();
    expect(toastInfo).toHaveBeenCalledWith(
      "Mira joined New Keep, but 1 choice is waiting for the DM's approval. They cannot be made active yet.",
    );
  });

  it("stays quiet when nothing is waiting after the attach", async () => {
    attach.mockResolvedValue(undefined);
    refetchReviews.mockResolvedValue({ data: [] });
    const wrapper = mountCard();
    await openPicker(wrapper);
    await tableButton(wrapper, "New Keep").trigger("click");
    await flushPromises();
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it("marks an attached character that is waiting", () => {
    const wrapper = mount(CharacterPoolCard, {
      props: { character, classLabel: "Fighter", attachedCampaign: open, availableCampaigns: [], waitingCount: 1 },
      global: { stubs: { FocalImage: true, RulesetBounceDialog: true } },
    });
    expect(wrapper.get("[data-testid='waiting-marker']").text()).toBe("Waiting for approval");
  });
});

describe("CharacterPoolCard menu", () => {
  beforeEach(() => {
    detach.mockReset().mockResolvedValue(undefined);
    remove.mockReset().mockResolvedValue(undefined);
    confirmMock.mockReset();
    push.mockReset();
  });

  const attached = () =>
    mount(CharacterPoolCard, {
      props: { character, classLabel: "Fighter", attachedCampaign: open, availableCampaigns: [], waitingCount: 0 },
      global: { stubs: { FocalImage: true, RulesetBounceDialog: true } },
    });
  const menu = (w: ReturnType<typeof mountCard>) => w.findComponent({ name: "OverflowMenu" });
  const keys = (w: ReturnType<typeof mountCard>) => (menu(w).props("items") as { key: string }[]).map((i) => i.key);

  it("offers detach and copy on an attached character, and edit, copy and delete on a resting one", () => {
    expect(keys(attached())).toEqual(["detach", "clone"]);
    expect(keys(mountCard())).toEqual(["edit", "clone", "delete"]);
  });

  it("does not detach when the confirmation is cancelled, and detaches the right character when confirmed", async () => {
    const w = attached();
    confirmMock.mockResolvedValue(false);
    menu(w).vm.$emit("select", "detach");
    await flushPromises();
    expect(detach).not.toHaveBeenCalled();

    confirmMock.mockResolvedValue(true);
    menu(w).vm.$emit("select", "detach");
    await flushPromises();
    expect(detach).toHaveBeenCalledWith("pm1");
  });

  it("does not delete when the confirmation is cancelled, and deletes the right character when confirmed", async () => {
    const w = mountCard();
    confirmMock.mockResolvedValue(false);
    menu(w).vm.$emit("select", "delete");
    await flushPromises();
    expect(remove).not.toHaveBeenCalled();

    confirmMock.mockResolvedValue(true);
    menu(w).vm.$emit("select", "delete");
    await flushPromises();
    expect(remove).toHaveBeenCalledWith("pm1");
  });

  it("edit opens the character editor for this character", () => {
    menu(mountCard()).vm.$emit("select", "edit");
    expect(push).toHaveBeenCalledWith({ name: "play-character-edit", query: { memberId: "pm1" } });
  });

  it("shows no waiting marker when nothing is benching an attached character", () => {
    expect(attached().find("[data-testid='waiting-marker']").exists()).toBe(false);
  });
});

describe("CharacterPoolCard Continue (#1437 y6)", () => {
  beforeEach(() => {
    takeSeat.mockReset();
    push.mockReset();
    toastError.mockReset();
  });

  async function pressContinue() {
    const wrapper = mount(CharacterPoolCard, {
      props: { character, classLabel: "Wizard", attachedCampaign: open, availableCampaigns: [open], waitingCount: 0 },
      global: { stubs: { FocalImage: true, OverflowMenu: true, RulesetBounceDialog: true } },
    });
    await wrapper.findAll("button").find((b) => b.text() === "Continue")!.trigger("click");
    await flushPromises();
  }

  // Bug caught: with two characters at one table, Continue on the second opening the first.
  it("takes the seat for this character when another of mine holds it", async () => {
    seat.linkedPartyMemberId = "pm2";
    await pressContinue();
    expect(takeSeat).toHaveBeenCalledWith("pm1");
    expect(push).toHaveBeenCalledWith({ name: "play" });
  });

  // Bug caught: every Continue writing the seat, ringing the whole table for nothing.
  it("writes nothing when this character already holds the seat", async () => {
    seat.linkedPartyMemberId = "pm1";
    await pressContinue();
    expect(takeSeat).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith({ name: "play" });
  });

  // Bug caught: a refused seat change opening the other character as if it had worked.
  it("stays on Home and says so when the seat cannot be taken", async () => {
    seat.linkedPartyMemberId = "pm2";
    takeSeat.mockRejectedValue(new Error("refused"));
    await pressContinue();
    expect(toastError).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
