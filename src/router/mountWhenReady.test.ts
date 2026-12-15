import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { nextTick } from "vue";
import { mountWhenReady } from "./mountWhenReady";
import { lensReadFailed } from "./lens";

vi.mock("@/lib/supabase", () => ({ supabase: {}, getCurrentUser: () => null, setCachedUser: () => {} }));

const router = () =>
  createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: { template: "<div />" } }] });

beforeEach(() => {
  lensReadFailed.value = false;
});

describe("mounting the app", () => {
  // Without this a held first navigation shows only the static splash, which has no way out (#1448).
  it("mounts while the first navigation is still held on a failing lens read, and only once", async () => {
    const held = router();
    const mount = vi.fn();
    const ready = mountWhenReady(held, mount, () => false);
    await nextTick();
    expect(mount).not.toHaveBeenCalled();

    lensReadFailed.value = true;
    await nextTick();
    expect(mount).toHaveBeenCalledTimes(1);

    await held.push("/");
    await ready;
    expect(mount).toHaveBeenCalledTimes(1);
  });
});
