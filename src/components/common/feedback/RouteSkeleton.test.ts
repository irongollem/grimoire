import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import {
  NAVIGATION_PENDING_DELAY_MS,
  installNavigationPending,
} from "@/router/navigationPending";
import { routes } from "@/router/routes";
import ListSkeleton from "./ListSkeleton.vue";
import RouteSkeleton from "./RouteSkeleton.vue";

const Stub = { render: () => null };
const never = () => new Promise<typeof Stub>(() => {});
const realMeta = (path: string) => routes.find((r) => r.path === path)?.meta;

describe("RouteSkeleton shape (UX l3)", () => {
  let router: Router;
  let uninstall: () => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", component: Stub },
        // The real routes' meta on stand-in pages that never finish loading.
        { path: "/party", component: never, meta: realMeta("/party") },
        { path: "/encounters/:id/run", component: never, meta: realMeta("/encounters/:id/run") },
        { path: "/gallery", component: never },
        { path: "/loaded", component: Stub, meta: { skeleton: "rows" } },
        { path: "/broken", component: () => Promise.reject(new Error("chunk")), meta: { skeleton: "rows" } },
      ],
    });
    uninstall = installNavigationPending(router);
    await router.push("/");
  });

  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  async function shapeWhileLoading(path: string) {
    void router.push(path);
    await vi.advanceTimersByTimeAsync(NAVIGATION_PENDING_DELAY_MS);
    return mount(RouteSkeleton).getComponent(ListSkeleton).props("variant");
  }

  it.each(["/party", "/encounters/abc/run"])("%s never promises a card gallery", async (path) => {
    expect(await shapeWhileLoading(path)).toBe("stack");
  });

  it("a page that asks for nothing still gets the gallery", async () => {
    expect(["grid", "rows"]).toContain(await shapeWhileLoading("/gallery"));
  });

  it.each(["/loaded", "/broken"])("the rows shape does not outlive the navigation to %s", async (path) => {
    await router.push(path).catch(() => undefined);
    const variant = mount(RouteSkeleton).getComponent(ListSkeleton).props("variant");
    expect(variant).not.toBe("stack");
  });
});
