import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import SkillRollList from "./SkillRollList.vue";
import type { PartyMember } from "@/types/party.types";
import { jackByMode } from "@/test/jackOfAllTrades";
import { testRolls } from "@/test/characterRolls";
import type { RulesetKey } from "@/types/ruleset.types";
import type { AppliedCondition } from "@/types/condition.types";

const mocks = vi.hoisted(() => ({
  flavor: vi.fn(),
  prompt: vi.fn(),
  campaign: { activeCampaign: null as { user_id: string; immersive_rolls: boolean } | null },
  auth: { user: null as { id: string } | null },
  jack: "none" as "none" | "any_check" | "skill_check",
  whisper: { ids: new Set<string>(), ok: true },
}));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: mocks.flavor }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.prompt }) }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSpeaker: () => ({ speakerName: (m: { name: string }) => m.name }) }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useCampaignMembers: () => ({ data: ref([]) }) }));
vi.mock("@/composables/campaign/useWhisperRecipients", () => ({
  useWhisperRecipients: () => ({ allowedIds: ref(mocks.whisper.ids), query: { isSuccess: ref(mocks.whisper.ok) } }),
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => mocks.auth }));

const member = {
  name: "Wren", str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10, proficiency_bonus: 2,
  skill_proficiencies: { stealth: "expertise", perception: "proficient" },
} as unknown as PartyMember;

/** The list for the member under conditions, with Jack of All Trades as `mocks.jack` says; the engine answers every skill. */
function mountList(density?: "list" | "compact", extra: { conditions?: AppliedCondition[]; ruleset?: RulesetKey; settled?: () => Promise<void> } = {}) {
  const jack = jackByMode(mocks.jack);
  const rolls = testRolls({ ...member, conditions: extra.conditions ?? [] }, { features: jack.features, ruleset: extra.ruleset ?? "2014", settled: extra.settled });
  return mount(SkillRollList, {
    props: { member, rolls, density },
    global: { directives: { "roll-mode": {} } },
  });
}

describe("SkillRollList", () => {
  it("lists all eighteen skills in the Skills tab layout", () => {
    const w = mountList();
    expect(w.findAll("button")).toHaveLength(18);
    expect(w.text()).toContain("DEX");
  });

  it("compact lists the same eighteen without ability tags", () => {
    const w = mountList("compact");
    expect(w.find("[data-skill-compact]").exists()).toBe(true);
    expect(w.findAll("button")).toHaveLength(18);
    expect(w.text()).not.toContain("DEX");
  });

  it("scores a skill from the member's proficiency", () => {
    expect(mountList("compact").text()).toContain("Stealth");
    expect(mountList("compact").text()).toContain("+6");
  });
});

describe("SkillRollList Jack of All Trades", () => {
  afterEach(() => { mocks.jack = "none"; });

  it("a Bard adds half proficiency to a skill they lack, and the list shows it", () => {
    // PHB 2014 "Jack of All Trades": half proficiency, rounded down (2 -> +1) on checks without proficiency.
    mocks.jack = "any_check";
    expect(mountList("compact").text()).toContain("+1");
  });

  it("a character without it shows no +1 on an untrained skill", () => {
    expect(mountList("compact").text()).not.toContain("+1");
  });
});

describe("SkillRollList rolling", () => {
  const DM = "dm-1";
  beforeEach(() => {
    mocks.flavor.mockReset().mockResolvedValue(undefined);
    mocks.prompt.mockReset().mockResolvedValue({ total: 17, modifier: 6, label: "Stealth Check", breakdown: [{ val: 11, dropped: false }], isCrit: false });
    mocks.campaign.activeCampaign = { user_id: DM, immersive_rolls: true };
    mocks.auth.user = { id: "player-1" };
    mocks.whisper = { ids: new Set([DM]), ok: true };
  });
  const roll = async (w: ReturnType<typeof mountList>, label: string, mode: "advantage" | null = null) => {
    const row = w.findAllComponents({ name: "SkillRollRow" }).find((r) => r.props("label") === label)!;
    row.vm.$emit("roll", mode);
    await flushPromises();
  };

  it("an immersive roll goes to the DM alone: the table sees only a flavour line and a masked result", async () => {
    const w = mountList();
    await roll(w, "Stealth");
    expect(mocks.flavor).toHaveBeenCalledWith("tries to move undetected", "Stealth");
    expect(mocks.prompt).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: DM, senderName: "Wren" }));
    expect(w.emitted("roll")![0][0]).toEqual({ label: "Stealth Check", dice: 0, modifier: 6, total: 0, masked: true });
  });

  it("a skill that is not on the immersive list, or a table without immersive rolls, rolls openly with its real total", async () => {
    const w = mountList();
    await roll(w, "Athletics");
    expect(mocks.flavor).not.toHaveBeenCalled();
    expect(w.emitted("roll")![0][0]).toMatchObject({ dice: 11, total: 17 });
    expect(w.emitted("roll")![0][0]).not.toHaveProperty("masked");
    mocks.campaign.activeCampaign = { user_id: DM, immersive_rolls: false };
    await roll(w, "Stealth");
    expect(mocks.flavor).not.toHaveBeenCalled();
    expect(w.emitted("roll")![1][0]).toMatchObject({ total: 17 });
  });

  it("rolls openly when the DM may not be whispered (a young player and an adult who is not their parent)", async () => {
    mocks.whisper = { ids: new Set(), ok: true };
    const w = mountList();
    await roll(w, "Stealth");
    expect(mocks.flavor).not.toHaveBeenCalled();
    expect(w.emitted("roll")![0][0]).toMatchObject({ total: 17 });
  });

  it("stays immersive until the server has answered who may be whispered, so a hidden result is never published", async () => {
    mocks.whisper = { ids: new Set(), ok: false };
    const w = mountList();
    await roll(w, "Stealth");
    expect(mocks.flavor).toHaveBeenCalled();
    expect(w.emitted("roll")![0][0]).toMatchObject({ masked: true });
  });

  it("a DM playing a character is always allowed to whisper themselves", async () => {
    mocks.whisper = { ids: new Set(), ok: true };
    mocks.auth.user = { id: DM };
    const w = mountList();
    await roll(w, "Stealth");
    expect(mocks.flavor).toHaveBeenCalled();
  });

  it("rolls openly when the campaign has no DM to whisper to", async () => {
    mocks.campaign.activeCampaign = null;
    const w = mountList();
    await roll(w, "Stealth");
    expect(mocks.flavor).not.toHaveBeenCalled();
  });

  it("a Poisoned character's check rolls with disadvantage the engine named, tagged once", async () => {
    // PHB 2014 "Poisoned": disadvantage on ability checks. Bug caught: the condition read from a prop pair, or tagged twice.
    mocks.campaign.activeCampaign = null;
    const w = mountList("list", { conditions: [{ name: "Poisoned" }] });
    await roll(w, "Athletics");
    const args = mocks.prompt.mock.calls[0][0];
    expect(args).toMatchObject({ counts: { 20: 1 }, modifier: 0, label: "Athletics Check" });
    expect(args.modes).toEqual(["disadvantage"]);
    expect(args.reasons).toContain("Disadvantage: Poisoned");
  });

  it("the 2024 Exhaustion penalty is counted once, with Jack of All Trades counted once", async () => {
    // SRD 5.2 "Exhaustion": -2 per level to every d20 Test. A 2014 Jack (any check) adds half proficiency (2 -> +1).
    // Bug caught: the penalty added by the list and again by the answer, or the Jack bonus added on top of the answer's.
    mocks.campaign.activeCampaign = null;
    mocks.jack = "any_check";
    const w = mountList("list", { ruleset: "2024", conditions: [{ name: "Exhaustion", level: 2 } as AppliedCondition] });
    await roll(w, "Athletics");
    // STR 10 (+0), not proficient: +1 from Jack, -4 from Exhaustion 2.
    expect(mocks.prompt.mock.calls[0][0].modifier).toBe(-3);
  });

  it("an advantage source, a disadvantage source and the player's own advantage reach the prompt undecided, so they cancel straight", async () => {
    // 5e: any advantage with any disadvantage is a straight roll, however many of each. Bug caught: the player's pick
    // folded into a mode that was already decided by the conditions (advantage over Poisoned read as advantage).
    mocks.campaign.activeCampaign = null;
    const w = mountList("list", { conditions: [{ name: "Poisoned" }] });
    await roll(w, "Athletics", "advantage");
    expect(mocks.prompt.mock.calls[0][0].modes).toEqual(["disadvantage", "advantage"]);
  });

  it("waits for the granted features before it scores a roll", async () => {
    // Bug caught: a roll made while the class rows load is scored without Jack of All Trades, and the chat total is never corrected.
    mocks.campaign.activeCampaign = null;
    let land!: () => void;
    const settled = vi.fn(() => new Promise<void>((r) => { land = r; }));
    const w = mountList("list", { settled });
    const pending = roll(w, "Athletics");
    await flushPromises();
    expect(mocks.prompt).not.toHaveBeenCalled();
    land();
    await pending;
    expect(mocks.prompt).toHaveBeenCalled();
  });

  it("emits no masked result when a physical-dice prompt for an immersive check is cancelled", async () => {
    mocks.prompt.mockResolvedValue(null);
    const w = mountList();
    await roll(w, "Stealth");
    expect(w.emitted("roll")).toBeUndefined();
  });

  it("announces nothing when the player cancels a physical-dice prompt", async () => {
    mocks.campaign.activeCampaign = null;
    mocks.prompt.mockResolvedValue(null);
    const w = mountList();
    await roll(w, "Athletics");
    expect(w.emitted("roll")).toBeUndefined();
  });
});
