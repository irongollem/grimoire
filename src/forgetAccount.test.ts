import { afterEach, expect, it, vi } from "vitest";
import { forgetAccount } from "@/forgetAccount";

afterEach(() => vi.unstubAllGlobals());

it("drops the drawn map pictures along with the saved queries at sign-out", async () => {
  // Bug: a DM's unrevealed map stays on a shared device for whoever signs in next.
  const remove = vi.fn(async (_name: string) => true);
  vi.stubGlobal("caches", { delete: remove });
  const clear = vi.fn(async () => {});
  await forgetAccount({ clear });
  expect(remove).toHaveBeenCalledWith("grimoire-mapwright-windows");
  expect(clear).toHaveBeenCalled();
});
