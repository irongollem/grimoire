// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("../supabase", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import { configureUsage, count, drain, pendingUsage, resetUsageBuffer } from "./usageBuffer";
import { FLUSH_INTERVAL_MS, flushUsage, startUsageFlushing } from "./usageFlush";

function fill(cells: number) {
  for (let i = 0; i < cells; i++) count("route", `r${i}`);
}

function sentItems(): { name: string; n: number }[] {
  return rpc.mock.calls.flatMap((c) => (c[1] as { p_items: { name: string; n: number }[] }).p_items);
}

describe("usage flush", () => {
  beforeEach(() => {
    resetUsageBuffer();
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
    configureUsage(() => ({ send: true, lens: "dm" }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("makes no call for an empty buffer", async () => {
    await flushUsage();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("chunks into calls of at most 60 items", async () => {
    fill(130);
    await flushUsage();
    expect(rpc.mock.calls.map((c) => (c[1] as { p_items: unknown[] }).p_items.length)).toEqual([60, 60, 10]);
  });

  it("splits a count above 200 so the server clamp loses nothing", async () => {
    for (let i = 0; i < 450; i++) count("action", "damage");
    await flushUsage();
    expect(sentItems().map((i) => i.n).sort((a, b) => a - b)).toEqual([50, 200, 200]);
  });

  it("puts everything back on an RPC error and re-sends it exactly once later", async () => {
    fill(3);
    rpc.mockResolvedValueOnce({ error: { message: "nope" } });
    await flushUsage();
    expect(pendingUsage()).toBe(3);
    await flushUsage();
    expect(sentItems()).toHaveLength(6); // failed attempt + the retry
    expect(pendingUsage()).toBe(0);
    await flushUsage();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("puts everything back when the call throws", async () => {
    fill(2);
    rpc.mockRejectedValueOnce(new Error("offline"));
    await expect(flushUsage()).resolves.toBeUndefined();
    expect(drain()).toHaveLength(2);
  });

  it("restores only the chunks not yet sent when a later chunk fails", async () => {
    fill(70);
    rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "x" } });
    await flushUsage();
    expect(drain()).toHaveLength(10);
  });

  describe("startUsageFlushing", () => {
    it("does not flush at start, flushes when the tab hides, and stops after dispose", async () => {
      vi.useFakeTimers();
      fill(1);
      const dispose = startUsageFlushing();
      expect(rpc).not.toHaveBeenCalled();

      const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      expect(rpc).toHaveBeenCalledTimes(1);

      hidden.mockReturnValue("visible");
      fill(1);
      document.dispatchEvent(new Event("visibilitychange"));
      expect(rpc).toHaveBeenCalledTimes(1);

      dispose();
      hidden.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS);
      expect(rpc).toHaveBeenCalledTimes(1);
      hidden.mockRestore();
    });

    it("flushes on the interval only while something is waiting", async () => {
      vi.useFakeTimers();
      const dispose = startUsageFlushing();
      await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS);
      expect(rpc).not.toHaveBeenCalled();
      fill(1);
      await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS);
      expect(rpc).toHaveBeenCalledTimes(1);
      dispose();
    });
  });
});
