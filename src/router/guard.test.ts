// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory, createRouter, type RouteRecordRaw } from "vue-router";
import type { QueryClient } from "@tanstack/vue-query";
import type { User } from "@supabase/supabase-js";
import type { Campaign, CampaignMember } from "@/types/campaign.types";
import { flushPromises } from "@vue/test-utils";
import { CancelledError } from "@tanstack/vue-query";

/**
 * The lens fence, wired (#847).
 *
 * `lens.test.ts` covers the classification and the rule as pure functions.
 * What is left to get wrong is the wiring, and two of the three ways are
 * invisible to those: acting before the mode redirects have settled, and
 * redirecting home while already home — which vue-router counts towards its
 * infinite-redirection limit and aborts the navigation for.
 */
// `child_accounts` is the one table the child-account fence reads (through
// `auth.loadChildLink`, when the store has not loaded the fact yet). It is the
// shared fake, so a lookup that forgets to name the caller finds another
// account's row.
const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: (table: string) => fake.client.from(table),
  },
  getCurrentUser: () => null,
  setCachedUser: () => {},
}));
vi.mock("@/lib/themeRuntime", () => ({ setTheme: () => {}, setPlayerSeat: () => {} }));
const { reportHandledError } = vi.hoisted(() => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/observability/sentry", async (original) => ({
  ...(await original<typeof import("@/lib/observability/sentry")>()),
  reportHandledError,
}));
// The real one dynamically imports a shell .vue, which this has no use for.
vi.mock("@/layouts/layoutLoader", () => ({ preloadLayout: async () => undefined }));

import { setupRouterGuard } from "./index";
import { routes } from "./routes";
import { lensReadFailed, lensRefusal, lensUnresolved } from "./lens";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";

const Stub = { template: "<div />" };

/** A shape-accurate slice of the real table — the meta the guard reads, not the
 *  110 routes carrying it. `lens.test.ts` is what holds those. */
const TEST_ROUTES: RouteRecordRaw[] = [
  { path: "/dashboard", name: "dashboard", component: Stub, meta: { requiresAuth: true } },
  { path: "/npcs", name: "npcs", component: Stub, meta: { requiresAuth: true } },
  {
    path: "/play/home",
    name: "play-home",
    component: Stub,
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player" },
  },
  {
    path: "/account",
    name: "account",
    component: Stub,
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true },
  },
  {
    path: "/billing",
    name: "billing",
    component: Stub,
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true },
  },
  {
    path: "/account/family",
    name: "family",
    component: Stub,
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true },
  },
  {
    path: "/account/family/add",
    name: "family-add",
    component: Stub,
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true },
  },
  { path: "/codex", name: "codex", component: Stub, meta: { requiresAuth: true, playerReadable: true } },
  { path: "/play/inventory", name: "play-inventory", component: Stub, meta: { requiresAuth: true, requiresPlayer: true, layout: "player" } },
  { path: "/monsters", name: "monsters", component: Stub, meta: { requiresAuth: true } },
  { path: "/play/spells", name: "play-spells", component: Stub, meta: { requiresAuth: true, requiresPlayer: true, layout: "player" } },
  { path: "/admin", name: "admin", component: Stub, meta: { requiresAuth: true, requiresAdmin: true } },
  { path: "/play", name: "play", component: Stub, meta: { requiresAuth: true, requiresPlayer: true, layout: "player" } },
  // The real meta: whether a player with no campaign may stay is what the test below is about.
  { path: "/play/settings", name: "play-settings", component: Stub, meta: routes.find((r) => r.name === "play-settings")?.meta },
  { path: "/login", name: "login", component: Stub, meta: { layout: "auth", requiresGuest: true } },
  { path: "/welcome", name: "welcome", component: Stub, meta: { layout: "auth", requiresAuth: true } },
  { path: "/reset-password", name: "reset-password", component: Stub, meta: { layout: "auth" } },
  { path: "/w/:slug", name: "open-book", component: Stub, meta: { layout: "public", public: true } },
  { path: "/table", name: "ai-table", component: Stub, meta: { requiresAuth: true } },
];

function makeRouter(memberships: { campaign_id: string; role: "dm" | "player" }[] | Error) {
  const fetchQuery = vi.fn(() =>
    memberships instanceof Error ? Promise.reject(memberships) : Promise.resolve(memberships),
  );
  const router = createRouter({ history: createMemoryHistory(), routes: TEST_ROUTES });
  setupRouterGuard(router, { fetchQuery } as unknown as QueryClient);
  return { router, fetchQuery };
}

/** As `makeRouter`, but each memberships read waits for `release()`, so a test can look mid-read. */
function makeRouterHeld(memberships: { campaign_id: string; role: "dm" | "player" }[]) {
  const waiting: (() => void)[] = [];
  const fetchQuery = vi.fn(() => new Promise((resolve) => waiting.push(() => resolve(memberships))));
  const router = createRouter({ history: createMemoryHistory(), routes: TEST_ROUTES });
  setupRouterGuard(router, { fetchQuery } as unknown as QueryClient);
  const release = () => {
    while (waiting.length) waiting.shift()?.();
  };
  return { router, fetchQuery, release };
}

/** Signed in, in the DM lens, with `campaignId` active — and no membership row
 *  loaded, so the fence has to go and resolve one. */
async function signedInDm(campaignId: string | null) {
  const auth = useAuthStore();
  // Settles `initialized` against the null session above, then puts a user in
  // place; every later `initialize()` returns immediately.
  await auth.initialize();
  auth.user = { id: "u1" } as User;
  useAppUiStore().userMode = "dm";
  useCampaignStore().activeCampaignId = campaignId;
}

beforeEach(() => {
  reportHandledError.mockClear();
  localStorage.clear();
  fake.reset();
  setActivePinia(createPinia());
  lensRefusal.value = null;
  lensUnresolved.value = false;
  lensReadFailed.value = false;
});

/** A `child_accounts` row for u1, who turns 16 (leaves the fence) on `adultOn`. */
function seedChild(adultOn: string, childUserId = "u1") {
  fake.seed("child_accounts", [{
    child_user_id: childUserId,
    parent_user_id: "parent1",
    login_name: "kid-hero",
    adult_on: adultOn,
    consent_version: "2026-09-28",
    consented_at: "2020-01-01",
  }]);
}

// Playing a character is kept for the tab in session storage; a test must not hand it to the next one.
afterEach(() => safeSessionStorage().clear());

describe("the lens fence", () => {
  it("lets a DM through to a campaign they run", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("npcs");
    expect(useCampaignStore().activeCampaignId).toBe("c1");
    expect(lensRefusal.value).toBeNull();
  });

  it("closes a campaign the DM lens only plays in, and says so", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    await signedInDm("c1");

    await router.push("/npcs");

    expect(useCampaignStore().activeCampaignId).toBeNull();
    expect(router.currentRoute.value.name).toBe("dashboard");
    expect(lensRefusal.value).toEqual({ lens: "dm", role: "player" });
  });

  it("closes a campaign this account is not a member of at all", async () => {
    const { router } = makeRouter([{ campaign_id: "c2", role: "dm" }]);
    await signedInDm("c1");

    await router.push("/npcs");

    expect(useCampaignStore().activeCampaignId).toBeNull();
    expect(lensRefusal.value).toEqual({ lens: "dm", role: null });
  });

  // The self-redirect: home is a DM route too, so a naive `return home()` from
  // the dashboard bounces the dashboard at itself.
  it("closes the campaign without redirecting when already home", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    await signedInDm("c1");

    await router.push("/dashboard");

    expect(router.currentRoute.value.name).toBe("dashboard");
    expect(useCampaignStore().activeCampaignId).toBeNull();
  });

  // A failed lookup is the absence of evidence, and on the navigation path
  // acting on it would cost a DM their live campaign for one dropped request.
  // Deliberately the opposite of `switchUserMode`, whose unknown costs a click.
  it("leaves the campaign alone when the role cannot be resolved", async () => {
    const { router } = makeRouter(new Error("offline"));
    await signedInDm("c1");

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("npcs");
    expect(useCampaignStore().activeCampaignId).toBe("c1");
    expect(lensRefusal.value).toBeNull();
  });

  it("confirms against the server before closing anything", async () => {
    // Cached says player, the server says dm: the shape of a co-DM promoted a
    // minute ago (#590), and the one case where acting on the cache would make
    // this fence cause the bug it exists to prevent.
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    fetchQuery.mockResolvedValueOnce([{ campaign_id: "c1", role: "player" }]);
    fetchQuery.mockResolvedValueOnce([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");

    await router.push("/npcs");

    expect(fetchQuery).toHaveBeenCalledTimes(2);
    expect(useCampaignStore().activeCampaignId).toBe("c1");
    expect(router.currentRoute.value.name).toBe("npcs");
  });

  it("asks nothing when no campaign is active", async () => {
    const { router, fetchQuery } = makeRouter([]);
    await signedInDm(null);

    await router.push("/npcs");

    expect(fetchQuery).not.toHaveBeenCalled();
    expect(router.currentRoute.value.name).toBe("npcs");
  });

  // The fence is over the campaign, not the page. `/account` holds no campaign
  // of its own, but the campaign in the slot behind it is still the wrong one.
  it("closes the campaign from a DM page that is not campaign-scoped", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    await signedInDm("c1");

    await router.push("/account");

    expect(useCampaignStore().activeCampaignId).toBeNull();
    expect(router.currentRoute.value.name).toBe("dashboard");
  });

  // The symmetric half. The rule is written over the lens rather than for the
  // DM alone, because the DM-only spelling is a hole the co-DM work (#590)
  // would walk straight into.
  it("closes a campaign the player lens actually runs", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    useAppUiStore().userMode = "player";

    await router.push("/play/home");

    expect(useCampaignStore().activeCampaignId).toBeNull();
    expect(lensRefusal.value).toEqual({ lens: "player", role: "dm" });
  });

  it("leaves the player portal to the player lens", async () => {
    // A DM playing a character on the portal is a deliberate crossing, and the fence must
    // not read the surface's lens as the one being worn.
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    useTableUiStore().enterTablePlay("m1");

    await router.push("/play/home");

    expect(fetchQuery).not.toHaveBeenCalled();
    expect(useCampaignStore().activeCampaignId).toBe("c1");
  });
});

/** Signed in, in the player lens — a real player, not a DM playing. */
async function signedInPlayer() {
  const auth = useAuthStore();
  await auth.initialize();
  auth.user = { id: "u1" } as User;
  useAppUiStore().userMode = "player";
}

describe("a player with no campaign (#1437 y6)", () => {
  // Bug caught: the account menu's Settings bouncing a new player back to Home.
  it("may open Settings, and not the Hearth", async () => {
    const { router } = makeRouter([]);
    await signedInPlayer();

    await router.push("/play/settings");
    expect(router.currentRoute.value.name).toBe("play-settings");

    await router.push("/play");
    expect(router.currentRoute.value.name).toBe("play-home");
  });
});

describe("account-scoped routes reachable from the player lens (#919)", () => {
  // /account and /billing hold no campaign, but until `playerReadable` was set
  // on them a real player was bounced home by the "away from DM routes" check
  // below: the link PlayerSettingsView renders to "Manage account & billing"
  // led nowhere. #919's Family page hangs off the same page, so this is a
  // precondition for it rather than incidental.
  it.each(["account", "billing"])("lets a real player reach /%s", async (name) => {
    const { router } = makeRouter([]);
    await signedInPlayer();

    await router.push(`/${name}`);

    expect(router.currentRoute.value.name).toBe(name);
  });
});

describe("the child-account fence (#919)", () => {
  it.each(["/billing", "/account/family", "/account/family/add"])(
    "sends a child away from %s to /account, in either lens",
    async (path) => {
      seedChild("2099-01-01");
      const dm = makeRouter([]);
      await signedInDm(null);
      await dm.router.push(path);
      expect(dm.router.currentRoute.value.name).toBe("account");

      setActivePinia(createPinia());
      const player = makeRouter([]);
      await signedInPlayer();
      await player.router.push(path);
      expect(player.router.currentRoute.value.name).toBe("account");
    },
  );

  it("leaves a non-child account on billing", async () => {
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/billing");

    expect(router.currentRoute.value.name).toBe("billing");
  });

  // The row is RLS-readable by its child; the lookup must name the caller, or
  // a signed-in parent, who can read their children's rows, would be fenced
  // as if they were the child.
  it("does not fence an account because another account's child row exists", async () => {
    seedChild("2099-01-01", "someone-else");
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/billing");

    expect(router.currentRoute.value.name).toBe("billing");
  });

  // Mirrors private.is_child_account: a link counts until its adult_on, so
  // the day itself is already grown up.
  describe("on the day the child grows up", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-27T12:00:00Z") }));
    afterEach(() => vi.useRealTimers());

    it("still fences the day before", async () => {
      seedChild("2026-10-28");
      const { router } = makeRouter([]);
      await signedInDm(null);
      await router.push("/billing");
      expect(router.currentRoute.value.name).toBe("account");
    });

    it("lets them through on adult_on itself", async () => {
      seedChild("2026-10-27");
      const { router } = makeRouter([]);
      await signedInDm(null);
      await router.push("/billing");
      expect(router.currentRoute.value.name).toBe("billing");
    });
  });

  it("does not fence a route the child restriction doesn't cover", async () => {
    seedChild("2099-01-01");
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/account");

    expect(router.currentRoute.value.name).toBe("account");
  });
});

describe("account pages for an account with no mode yet (#919)", () => {
  // A parent who signs up from a young player's request email has no mode
  // and no campaign. The welcome redirect would swallow the approval form.
  it("lets a brand-new parent reach the approval form", async () => {
    const { router } = makeRouter([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/account/family/add?request=abc");

    expect(router.currentRoute.value.name).toBe("family-add");
  });
});

describe("the child-account fence when the lookup fails (#919)", () => {
  it("keeps billing closed while child status is unknown", async () => {
    fake.failNext("child_accounts", { message: "network down" });
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/billing");

    expect(router.currentRoute.value.name).toBe("account");
  });
});

describe("who may be where", () => {
  it("sends a signed-out visitor to sign in, remembering where they were going", async () => {
    const { router } = makeRouter([]);

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("login");
    expect(router.currentRoute.value.query.redirect).toBe("/npcs");
  });

  it("lets a signed-out visitor reach the sign-in and reset pages", async () => {
    const { router } = makeRouter([]);
    await router.push("/login");
    expect(router.currentRoute.value.name).toBe("login");
    await router.push("/reset-password");
    expect(router.currentRoute.value.name).toBe("reset-password");
  });

  it("sends a signed-in account away from sign-in, to the home of its lens", async () => {
    const dm = makeRouter([]);
    await signedInDm(null);
    await dm.router.push("/login");
    expect(dm.router.currentRoute.value.name).toBe("dashboard");

    setActivePinia(createPinia());
    const player = makeRouter([]);
    await signedInPlayer();
    await player.router.push("/login");
    expect(player.router.currentRoute.value.name).toBe("play-home");
  });

  it("keeps an admin page to the admin, sending everyone else home", async () => {
    const dm = makeRouter([]);
    await signedInDm(null);
    await dm.router.push("/admin");
    expect(dm.router.currentRoute.value.name).toBe("dashboard");

    setActivePinia(createPinia());
    const player = makeRouter([]);
    await signedInPlayer();
    await player.router.push("/admin");
    expect(player.router.currentRoute.value.name).toBe("play-home");

    setActivePinia(createPinia());
    const admin = makeRouter([]);
    await signedInDm(null);
    useAuthStore().user = Object.assign({ id: "u1" } as User, { app_metadata: { role: "admin" } });
    await admin.router.push("/admin");
    expect(admin.router.currentRoute.value.name).toBe("admin");
  });

  it("lets a player into the DM pages marked readable by players, and no others", async () => {
    const { router } = makeRouter([]);
    await signedInPlayer();

    await router.push("/codex");
    expect(router.currentRoute.value.name).toBe("codex");

    await router.push("/npcs");
    expect(router.currentRoute.value.name).toBe("play-home");
  });

  // An account that predates the lens (or a fresh device) takes it from its
  // memberships instead of being asked again.
  it("infers the lens of a modeless account from its memberships, and does not ask it to choose", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }, { campaign_id: "c2", role: "dm" }]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("npcs");
    expect(useAppUiStore().userMode).toBe("dm");
  });

  // #1437 y1: the lens was one key per browser, so the player fixture signing in after the DM
  // landed on the DM dashboard (with New Campaign open over "Switch to Player").
  it("opens a player-only account in Player on a device where a DM chose DM", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "the-dm" } as User;
    useAppUiStore().userMode = "dm";
    auth.user = { id: "the-player" } as User;

    await router.push("/dashboard");

    expect(router.currentRoute.value.name).toBe("play-home");
    expect(useAppUiStore().userMode).toBe("player");
  });

  it("keeps a lens the account chose, even one its memberships would not pick", async () => {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "dm" }, { campaign_id: "c2", role: "player" }]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;
    useAppUiStore().userMode = "player";

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("play-home");
    expect(fetchQuery).not.toHaveBeenCalled();
  });

  // The memberships cache is not keyed by account: a sign-out and sign-in in one tab would read the
  // last account's list and pick its lens.
  it("reads the memberships fresh rather than from the cache", async () => {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/npcs");

    expect(fetchQuery).toHaveBeenCalledWith(expect.objectContaining({ staleTime: 0 }));
  });

  // A read fails for reasons that pass by themselves: a token refresh not through yet, a cache reset
  // cancelling it. Aborting the navigation for it left the loading screen up for good (#1448).
  it("goes where it was asked once a failed membership read succeeds, without another navigation", async () => {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    fetchQuery.mockRejectedValueOnce(new Error("refused during a token refresh"));
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;
    let heldAtResolve: boolean | undefined;
    router.beforeResolve(() => void (heldAtResolve = lensUnresolved.value));

    vi.useFakeTimers();
    const landing = router.push("/npcs");
    await vi.advanceTimersByTimeAsync(500);
    await landing;
    vi.useRealTimers();

    expect(router.currentRoute.value.name).toBe("play-home");
    // Still up until the route lands: lifted on the read itself, a player sees the start location's DM shell.
    expect(heldAtResolve).toBe(true);
    expect(lensUnresolved.value).toBe(false);
    expect(lensReadFailed.value).toBe(false);
  });

  // DUNGEON-GRIMOIRE-1R: a new identity's cache reset cancels the read on purpose, and the retry answers it.
  it("reports a failed membership read, but not one the cache reset cancelled", async () => {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    fetchQuery.mockRejectedValueOnce(new CancelledError());
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    vi.useFakeTimers();
    const landing = router.push("/npcs");
    await vi.advanceTimersByTimeAsync(500);
    await landing;
    expect(router.currentRoute.value.name).toBe("play-home");
    expect(reportHandledError).not.toHaveBeenCalled();

    useAppUiStore().userMode = "";
    fetchQuery.mockRejectedValueOnce(new Error("network down"));
    const again = router.push("/account");
    await vi.advanceTimersByTimeAsync(500);
    await again;
    vi.useRealTimers();
    expect(reportHandledError).toHaveBeenCalledWith(expect.objectContaining({ message: "network down" }), "router.lensForNewDevice");
  });

  // Unknown is not "never chose": a failing read must neither send the account to /welcome nor guess a
  // lens. It keeps asking, until there is nobody left to ask for.
  it("holds the screen and keeps asking while the read fails, and stops once signed out", async () => {
    const { router, fetchQuery } = makeRouter(new Error("network down"));
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    vi.useFakeTimers();
    const landing = router.push("/npcs");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchQuery.mock.calls.length).toBeGreaterThan(5);
    expect(router.currentRoute.value.name).toBeUndefined();
    expect(useAppUiStore().userMode).toBe("");
    expect(lensUnresolved.value).toBe(true);
    expect(lensReadFailed.value).toBe(true);

    auth.user = null;
    await vi.advanceTimersByTimeAsync(5_000);
    await landing;
    const asked = fetchQuery.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30_000);
    vi.useRealTimers();

    expect(router.currentRoute.value.name).toBe("login");
    expect(fetchQuery.mock.calls.length).toBe(asked);
    expect(lensUnresolved.value).toBe(false);
    expect(lensReadFailed.value).toBe(false);
  });

  // Two loops left running would have the older one write its lens over whatever came after it.
  it("stops asking for a navigation that a newer one has replaced", async () => {
    const { router, fetchQuery } = makeRouter(new Error("network down"));
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    vi.useFakeTimers();
    void router.push("/npcs");
    await vi.advanceTimersByTimeAsync(0);
    void router.push("/dashboard");
    await vi.advanceTimersByTimeAsync(0);
    const asked = fetchQuery.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    const after = fetchQuery.mock.calls.length;
    auth.user = null;
    await vi.advanceTimersByTimeAsync(5_000);
    vi.useRealTimers();

    expect(after - asked).toBe(1);
  });

  // The loading screen covers the DM shell of the start location while the first read is out; left up
  // after it lands, it would cover the whole app for good.
  it("holds the loading screen during the first read and lifts it once the lens is known", async () => {
    const { router, release } = makeRouterHeld([{ campaign_id: "c1", role: "player" }]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    const landing = router.push("/npcs");
    await vi.waitFor(() => expect(lensUnresolved.value).toBe(true));
    release();
    await landing;

    expect(router.currentRoute.value.name).toBe("play-home");
    expect(lensUnresolved.value).toBe(false);
  });

  // An account in no campaign reads its memberships on every navigation; the shell on screen is already
  // the right one, so swapping it for the loading screen each time is a flash of nothing.
  it("does not put the loading screen up for a later navigation's read", async () => {
    const { router, fetchQuery, release } = makeRouterHeld([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;
    const first = router.push("/welcome");
    await vi.waitFor(() => expect(fetchQuery).toHaveBeenCalledTimes(1));
    release();
    await first;

    const later = router.push("/account");
    await vi.waitFor(() => expect(fetchQuery).toHaveBeenCalledTimes(2));
    expect(lensUnresolved.value).toBe(false);
    release();
    await later;
    expect(router.currentRoute.value.name).toBe("account");
  });

  it("lets a signed-in account with no mode and no memberships choose one", async () => {
    const { router } = makeRouter([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/welcome");

    expect(router.currentRoute.value.name).toBe("welcome");
  });

  it("keeps a player off the DM's pages", async () => {
    const { router } = makeRouter([]);
    await signedInPlayer();

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("play-home");
  });

  describe("the player portal", () => {
    it("is closed to a DM, unless playing a character or managing a character from the party page", async () => {
      const closed = makeRouter([]);
      await signedInDm(null);
      await closed.router.push("/play/home");
      expect(closed.router.currentRoute.value.name).toBe("dashboard");

      useTableUiStore().enterTablePlay("m1");
      await closed.router.push("/play/home");
      expect(closed.router.currentRoute.value.name).toBe("play-home");

      useTableUiStore().exitTablePlay();
      useAuthStore().membership = { role: "dm" } as CampaignMember;
      await closed.router.push("/dashboard");
      await closed.router.push("/play/home?memberId=pm1");
      expect(closed.router.currentRoute.value.name).toBe("play-home");
    });

    // memberId is how a DM opens one of their players' characters; it is not a
    // key for anyone else, nor for the pack page, which reads no memberId.
    it("does not open to a memberId from anyone who is not the campaign's DM, nor to the pack page", async () => {
      const stranger = makeRouter([]);
      await signedInDm(null);
      await stranger.router.push("/play?memberId=pm1");
      expect(stranger.router.currentRoute.value.name).toBe("dashboard");

      useAuthStore().membership = { role: "dm" } as CampaignMember;
      await stranger.router.push("/play/inventory?memberId=pm1");
      expect(stranger.router.currentRoute.value.name).toBe("dashboard");
    });

    it("sends a member-of-nothing player to the character pool rather than a campaign page", async () => {
      const { router } = makeRouter([]);
      await signedInPlayer();

      await router.push("/play");

      expect(router.currentRoute.value.name).toBe("play-home");
    });

    it("lets a seated player into a campaign page", async () => {
      const { router } = makeRouter([]);
      await signedInPlayer();
      useAuthStore().membership = { role: "player" } as CampaignMember;

      await router.push("/play");

      expect(router.currentRoute.value.name).toBe("play");
    });
  });

  it("sends an account that has chosen a mode away from the welcome choice", async () => {
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/welcome");

    expect(router.currentRoute.value.name).toBe("dashboard");
  });
});

describe("the password reset link", () => {
  // The emailed link signs the account in with a recovery session before the
  // guard runs. A brand-new account has no mode yet, and the welcome redirect
  // would swallow the form it came for — the case that prompted the feature.
  it("reaches the form from an account with no mode yet", async () => {
    const { router } = makeRouter([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/reset-password");

    expect(router.currentRoute.value.name).toBe("reset-password");
  });

  it("reaches the form from the player lens", async () => {
    const { router } = makeRouter([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;
    useAppUiStore().userMode = "player";

    await router.push("/reset-password");

    expect(router.currentRoute.value.name).toBe("reset-password");
  });

  it("still sends a modeless account elsewhere to the welcome choice", async () => {
    const { router } = makeRouter([]);
    const auth = useAuthStore();
    await auth.initialize();
    auth.user = { id: "u1" } as User;

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("welcome");
  });
});

describe("a public page (the Open Book, #1085)", () => {
  it("is never redirected for a visitor who is signed out", async () => {
    const { router } = makeRouter([]);
    await router.push("/w/salt");
    expect(router.currentRoute.value.name).toBe("open-book");
  });

  it("is never redirected for a signed-in account with no mode, a DM or a player", async () => {
    for (const mode of ["", "dm", "player"] as const) {
      const { router } = makeRouter([{ campaign_id: "c1", role: mode === "player" ? "player" : "dm" }]);
      await signedInDm("c1");
      useAppUiStore().userMode = mode;
      await router.push("/w/salt");
      expect(router.currentRoute.value.name).toBe("open-book");
    }
  });
});

describe("the game-system fence (#934)", () => {
  /** The active campaign's row says it plays Generic. */
  function playsGeneric(id: string) {
    useCampaignStore().activeCampaign = { id, game_system: "generic" } as Campaign;
  }

  // Bug caught: hiding the nav entry but leaving the route open, so a bookmark
  // or typed URL still reaches the Bestiary in a Generic campaign.
  it("sends a DM away from a 5e route in a campaign whose system lacks it", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    playsGeneric("c1");
    await router.push("/npcs");

    await router.push("/monsters");

    expect(router.currentRoute.value.name).toBe("dashboard");
  });

  it("lets the same DM into that route where the system offers it", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");

    await router.push("/monsters");

    expect(router.currentRoute.value.name).toBe("monsters");
  });

  // Bug caught: a blanket gate that locks a Generic campaign out of its neutral pages.
  it("leaves a neutral route open in a campaign whose system lacks 5e", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    playsGeneric("c1");

    await router.push("/npcs");

    expect(router.currentRoute.value.name).toBe("npcs");
  });

  it("sends a player to the hearth, not the DM dashboard, from a 5e portal route", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "player" }]);
    await signedInPlayer();
    useCampaignStore().activeCampaignId = "c1";
    playsGeneric("c1");
    useAuthStore().membership = { role: "player" } as CampaignMember;

    await router.push("/play/spells");

    expect(router.currentRoute.value.name).toBe("play");
  });

  // With no campaign open there is no system to ask; the route's own shell copes.
  it("refuses nothing while no campaign is open", async () => {
    const { router } = makeRouter([]);
    await signedInDm(null);

    await router.push("/monsters");

    expect(router.currentRoute.value.name).toBe("monsters");
  });
  // Bug caught: on a cold load with no remembered system the store answered the
  // 5e fallback, the Bestiary opened, and nothing asked again when the row said Generic.
  it("leaves a 5e page once the campaign row says its system does not offer it", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    await router.push("/monsters");
    expect(router.currentRoute.value.name).toBe("monsters");

    playsGeneric("c1");
    await flushPromises();

    expect(router.currentRoute.value.name).toBe("dashboard");
  });

  it("stays on a 5e page when the row confirms a system that offers it", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    await router.push("/monsters");

    useCampaignStore().activeCampaign = { id: "c1", game_system: "dnd5e-2024" } as Campaign;
    await flushPromises();

    expect(router.currentRoute.value.name).toBe("monsters");
  });
});

// #1021: the AI table is released to chosen accounts only (`feature_access`). The nav hides it; this is the typed address.
describe("the AI table's routes", () => {
  type Owner = { ownerId: string; canGenerate: boolean };
  /** `row` false is a reload: the campaign id is remembered but the row has not arrived. */
  async function openTable(
    granted: boolean | Error,
    { path = "/table", row = true, owner = { ownerId: "u1", canGenerate: true } }: { path?: string; row?: boolean; owner?: Owner | Error } = {},
  ) {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    fetchQuery.mockImplementation(((options: { queryKey: readonly unknown[] }) => {
      if (options.queryKey[0] === "feature-access") return granted instanceof Error ? Promise.reject(granted) : Promise.resolve(granted);
      if (options.queryKey[0] === "campaign-owner") return owner instanceof Error ? Promise.reject(owner) : Promise.resolve(owner);
      return Promise.resolve([{ campaign_id: "c1", role: "dm" }]);
    }) as never);
    await signedInDm("c1");
    if (row) useCampaignStore().activeCampaign = { id: "c1", user_id: "u1", ai_level: "everything", game_system: "dnd5e-2014" } as never;
    await router.push(path);
    return router.currentRoute.value.name;
  }

  it("are open in a campaign whose owner has been granted the table", async () => {
    expect(await openTable(true)).toBe("ai-table");
  });

  it("are closed without the grant, and when the grant cannot be read", async () => {
    expect(await openTable(false)).toBe("dashboard");
    expect(await openTable(new Error("offline"))).toBe("dashboard");
  });

  it("stay open for a granted owner reloading before the campaign row has arrived", async () => {
    expect(await openTable(true, { row: false })).toBe("ai-table");
  });

  it("are closed on a reload when the owner has no grant, or the owner cannot be read", async () => {
    expect(await openTable(false, { row: false })).toBe("dashboard");
    expect(await openTable(true, { row: false, owner: new Error("offline") })).toBe("dashboard");
  });

  it("are not reached by changing the case of the address", async () => {
    expect(await openTable(false, { path: "/TABLE" })).toBe("dashboard");
  });

  it("are closed in a campaign with AI off even for a granted owner, without asking for the grant", async () => {
    const { router, fetchQuery } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    fetchQuery.mockImplementation(((options: { queryKey: readonly unknown[] }) =>
      options.queryKey[0] === "feature-access" ? Promise.resolve(true) : Promise.resolve([{ campaign_id: "c1", role: "dm" }])) as never);
    await signedInDm("c1");
    useCampaignStore().activeCampaign = { id: "c1", user_id: "u1", ai_level: "search", game_system: "dnd5e-2014" } as never;
    await router.push("/table");
    expect(router.currentRoute.value.name).toBe("dashboard");
    // The mock is declared with no parameters, so its recorded calls are read as plain lists.
    const asked = (fetchQuery.mock.calls as unknown as [{ queryKey: readonly unknown[] }][]).map(([options]) => options.queryKey[0]);
    expect(asked).not.toContain("feature-access");
  });

  it("are closed for a child account whose owner has the grant and AI on", async () => {
    seedChild("2999-01-01");
    expect(await openTable(true)).toBe("dashboard");
  });

  it("clear a remembered sitting when refusing, so the player lens and banner do not outlive it", async () => {
    const { router } = makeRouter([{ campaign_id: "c1", role: "dm" }]);
    await signedInDm("c1");
    useCampaignStore().activeCampaign = { id: "c1", user_id: "u1", ai_level: "everything", game_system: "dnd5e-2014" } as never;
    useTableUiStore().enterTablePlay("m1", "s1");
    await router.push("/table");
    expect(useTableUiStore().tablePlay).toBeNull();
  });
});
