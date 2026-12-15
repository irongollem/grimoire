import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.error, fromError: (e: Error) => e.message }) }));

import { useRollCorrection } from "./useRollCorrection";
import type { RollMetadata } from "@/types/chat.types";

const card = (over: Partial<RollMetadata> = {}): RollMetadata => ({
  label: "Athletics check", total: 12, modifier: 5, isCrit: false, isFumble: false,
  breakdown: [{ val: 7, dropped: false }],
  thrown: { counts: { 20: 1 }, faces: { 20: [7, 14] }, modes: [] },
  ...over,
});

beforeEach(() => { mocks.rpc.mockReset(); mocks.error.mockReset(); mocks.rpc.mockResolvedValue({ data: {}, error: null }); });

describe("useRollCorrection", () => {
  it("sends 'normal' for Roll it straight, with the rescored first die", async () => {
    const { correctRoll } = useRollCorrection();
    await correctRoll({ id: "m1", metadata: card({ thrown: { counts: { 20: 1 }, faces: { 20: [7, 14] }, modes: ["advantage"] } }) }, "normal");
    const args = mocks.rpc.mock.calls[0][1];
    expect(args.p_applies).toBe("normal");
    expect(args.p_message_id).toBe("m1");
    expect(args.p_roll.total).toBe(12);
  });

  it("sends the typed face for a new die", async () => {
    const { correctRoll } = useRollCorrection();
    await correctRoll({ id: "m1", metadata: card({ thrown: { counts: { 20: 1 }, faces: { 20: [7] }, modes: [] } }) }, "advantage", 14);
    const args = mocks.rpc.mock.calls[0][1];
    expect(args.p_applies).toBe("advantage");
    expect(args.p_roll.thrown.faces[20]).toEqual([7, 14]);
    expect(args.p_roll.total).toBe(19);
  });

  it("toasts and reports false when the server refuses", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("nope") });
    const { correctRoll } = useRollCorrection();
    expect(await correctRoll({ id: "m1", metadata: card() }, "advantage", 14)).toBe(false);
    expect(mocks.error).toHaveBeenCalled();
  });

  it("undo calls undo_roll_correction", async () => {
    const { undoRollCorrection } = useRollCorrection();
    await undoRollCorrection("m1");
    expect(mocks.rpc).toHaveBeenCalledWith("undo_roll_correction", { p_message_id: "m1" });
  });
});
