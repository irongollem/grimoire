import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RollResult } from "@/lib/dice/dice";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

const sendRoll = vi.fn<(result: RollResult) => Promise<void>>();
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/dice/diceAudio", () => ({
  getDiceAudioEnabled: () => false,
  setDiceAudioEnabled: vi.fn(),
  getDiceMode: () => "tool",
  setDiceModePref: vi.fn(),
  playDiceRollSound: vi.fn(),
}));

import { toast } from "@/lib/toast";
import { useDicePrefs } from "./useDicePrefs";
import { setNextRollMode } from "./useNextRollMode";
import { usePromptedRoll } from "./usePromptedRoll";

const RULING = { mode: "advantage" as const, reason: "DM's ruling", claim: { member: "m1", effect: "e1" } };
const D20 = { counts: { 20: 1 }, modifier: 0, label: "Check" };

/** The server: a ruling is takable once, by whichever caller asks first (`take_next_roll_effects`). */
function serverHolds(...ids: string[]) {
  const held = new Set(ids);
  fake.onRpc("take_next_roll_effects", (args) => {
    const taken = (args.p_effect_ids as string[]).filter((id) => held.delete(id));
    return taken;
  });
}
const claims = () => fake.calls.filter((c) => c.target === "take_next_roll_effects");

/** rollDie(sides) = floor(random * sides) + 1. */
function queue(...values: number[]) {
  const spy = vi.spyOn(Math, "random");
  for (const v of values) spy.mockReturnValueOnce(v);
}

describe("promptRoll with a DM's ruling for the next roll (#1437 t11)", () => {
  beforeEach(() => {
    fake.reset();
    sendRoll.mockResolvedValue(undefined);
    useDicePrefs().setDiceMode("tool");
    setNextRollMode("normal");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    toast.toasts.value = [];
  });

  it("a roll that wins the claim rolls with the ruling and records it in what was thrown", async () => {
    serverHolds("e1");
    queue(0, 0.99);
    const r = await usePromptedRoll().promptRoll({ ...D20, oneShots: [RULING] });
    expect(r?.breakdown).toHaveLength(2);
    expect(r?.thrown?.modes).toContain("advantage");
  });

  // Bug caught: the thrown record held only the combined mode, so a correction that removes one source could not re-decide the roll.
  it("keeps every source undecided in what was thrown: a claimed advantage beside a standing disadvantage", async () => {
    serverHolds("e1");
    queue(0.5);
    const r = await usePromptedRoll().promptRoll({ ...D20, modes: ["disadvantage"], oneShots: [RULING] });
    // They cancel to one die, yet both sources are on the record.
    expect(r?.breakdown).toHaveLength(1);
    expect(r?.thrown?.modes).toEqual(expect.arrayContaining(["advantage", "disadvantage"]));
  });

  it("a lost claim (another tab took the ruling) rolls a single die without it", async () => {
    serverHolds();
    queue(0.5);
    const r = await usePromptedRoll().promptRoll({ ...D20, oneShots: [RULING] });
    expect(r?.breakdown).toHaveLength(1);
    expect(r?.thrown?.modes).not.toContain("advantage");
  });

  it("a rejected claim rolls without the ruling, tells the player, and leaves the ruling waiting", async () => {
    serverHolds("e1");
    fake.failNext("take_next_roll_effects", { message: "offline", code: "08006" });
    queue(0.5);
    const r = await usePromptedRoll().promptRoll({ ...D20, oneShots: [RULING] });
    expect(r?.breakdown).toHaveLength(1);
    expect(toast.toasts.value.map((t) => t.message)).toEqual(["The roll was made without your DM's ruling; it is still waiting."]);
    // Still on the server: the next roll can take it.
    queue(0, 0.99);
    const again = await usePromptedRoll().promptRoll({ ...D20, oneShots: [RULING] });
    expect(again?.breakdown).toHaveLength(2);
  });

  it("a cancelled prompt never claims", async () => {
    serverHolds("e1");
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ ...D20, oneShots: [RULING] });
    answerRollPrompt(null);
    expect(await promise).toBeNull();
    expect(claims()).toHaveLength(0);
  });

  it("the prompt shows the ruling before it is claimed: two faces are asked for", async () => {
    serverHolds("e1");
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ ...D20, oneShots: [RULING] });
    expect(pending.value?.reasons).toContain("DM's ruling");
    expect(pending.value?.basis.modes).toContain("advantage");
    expect(claims()).toHaveLength(0);
    answerRollPrompt({ accepted: [], faces: { 20: [4, 17] } });
    const r = await promise;
    expect(r?.total).toBe(17);
    expect(r?.thrown?.faces).toEqual({ 20: [4, 17] });
    expect(r?.thrown?.modes).toContain("advantage");
  });

  it("a physical roll with two typed faces and a lost claim scores the first face only", async () => {
    serverHolds();
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ ...D20, oneShots: [RULING] });
    // The prompt asked for two faces because the ruling was shown; the claim is lost, so only the first die stands.
    answerRollPrompt({ accepted: [], faces: { 20: [4, 17] } });
    const r = await promise;
    expect(r?.total).toBe(4);
    expect(r?.thrown?.faces).toEqual({ 20: [4] });
  });

  it("a damage roll never claims", async () => {
    serverHolds("e1");
    queue(0.5);
    await usePromptedRoll().promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Damage", isDamage: true, oneShots: [RULING] });
    expect(claims()).toHaveLength(0);
  });

  it("a pool with no d20 never claims", async () => {
    serverHolds("e1");
    queue(0.5);
    await usePromptedRoll().promptRoll({ counts: { 6: 2 }, modifier: 0, label: "Fireball", oneShots: [RULING] });
    expect(claims()).toHaveLength(0);
  });

  const DISADV_RULING = { mode: "disadvantage" as const, reason: "Disadvantage: DM's ruling (Fog)", claim: { member: "m1", effect: "e1" } };

  // PHB (Advantage and Disadvantage): advantage and disadvantage cancel, one against any number. A feature's advantage was cancelled in the
  // prompt by a ruling's disadvantage, so one face was asked for; the ruling is spent, so the roll is advantage and needs a second face.
  // Bug caught: the faces were only ever trimmed, so a roll that now needed two scored on the one die typed, or threw.
  it("a lost claim that uncancels a feature's advantage throws the missing face, keeping the typed one first", async () => {
    serverHolds();
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, pending, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ ...D20, modes: ["advantage"], oneShots: [DISADV_RULING] });
    expect(pending.value?.basis.modes).toEqual(expect.arrayContaining(["advantage", "disadvantage"]));
    queue(0.99);
    answerRollPrompt({ accepted: [], faces: { 20: [7] } });
    const r = await promise;
    expect(r?.breakdown.map((d) => d.val)).toEqual([20, 7]);
    expect(r?.total).toBe(20);
    expect(r?.thrown?.faces).toEqual({ 20: [7, 20] });
    expect(toast.toasts.value.map((t) => t.message)).toEqual(["Your DM's ruling was already spent, so Grimoire rolled the missing d20 for you."]);
  });

  // Bug caught: the faces check sat below the claim, so an answer without faces spent the ruling and then threw.
  it("an answer without faces claims nothing", async () => {
    serverHolds("e1");
    useDicePrefs().setDiceMode("physical");
    const { promptRoll, answerRollPrompt } = usePromptedRoll();
    const promise = promptRoll({ ...D20, oneShots: [RULING] });
    answerRollPrompt({ accepted: [] });
    await expect(promise).rejects.toThrow("without faces");
    expect(claims()).toHaveLength(0);
  });

  // Bug caught: the lines were built before the claim, so a ruling another tab spent was still on the card as the reason.
  it("the result's reasons hold the rulings this roll won, and not one it lost", async () => {
    serverHolds("e1");
    queue(0, 0.99);
    const won = { ...RULING, reason: "Advantage: DM's ruling (High ground)" };
    const lost = { mode: "advantage" as const, reason: "Advantage: DM's ruling (Spent elsewhere)", claim: { member: "m1", effect: "e2" } };
    const r = await usePromptedRoll().promptRoll({ ...D20, modes: ["disadvantage"], modeReasons: ["Disadvantage: Exhaustion 1"], oneShots: [won, lost] });
    expect(r?.reasons).toEqual(["Disadvantage: Exhaustion 1", "Advantage: DM's ruling (High ground)"]);
  });
});
