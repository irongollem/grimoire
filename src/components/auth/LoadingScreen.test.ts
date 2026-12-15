// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import LoadingScreen from "./LoadingScreen.vue";
import { lensReadFailed } from "@/router/lens";

const auth = vi.hoisted(() => ({ isAuthenticated: true, signOut: vi.fn(async (_options?: unknown) => {}) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/router/lens", async () => {
  const { ref } = await import("vue");
  return { lensReadFailed: ref(false) };
});

const assign = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window.location, "assign").mockImplementation(assign);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  lensReadFailed.value = false;
});

async function stuck() {
  const wrapper = mount(LoadingScreen, { global: { stubs: { BrandLogo: true } } });
  await vi.advanceTimersByTimeAsync(12_000);
  return wrapper;
}
const signOutButton = (wrapper: Awaited<ReturnType<typeof stuck>>) =>
  wrapper.findAll("button").find((button) => button.text() === "Sign out");

describe("the way out of a lens that cannot be read (#1448)", () => {
  // Reload boots into the same stored session, so it alone is no way out.
  it("signs this device out, without the network, and goes to /login", async () => {
    lensReadFailed.value = true;
    const wrapper = await stuck();

    await signOutButton(wrapper)!.trigger("click");
    await flushPromises();

    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("offers no sign-out on a boot that is merely slow", async () => {
    expect(signOutButton(await stuck())).toBeUndefined();
  });
});
