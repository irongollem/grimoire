import { watch } from "vue";
import { START_LOCATION, type Router, type RouteLocationNormalized, type RouteLocationRaw } from "vue-router";
import { isCancelledError, type QueryClient } from "@tanstack/vue-query";
import type { CampaignRole } from "@/types/campaign.types";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";
import { levelAllows } from "@edge-shared/aiLevels.ts";
import { systemOffers } from "@/systems/registry";
import { featureForPath } from "./systemFeatures";
import { campaignOwnerKey, fetchCampaignOwner, fetchTableAccess, tableAccessKey, TABLE_ACCESS_STALE_MS } from "@/composables/campaign/useTableAccess";
import { preloadLayout } from "@/layouts/layoutLoader";
import { MY_MEMBERSHIPS_KEY, fetchMyMemberships } from "@/composables/campaign/useCampaignMembers";
import { reportHandledError } from "@/lib/observability/sentry";
import {
  isPlayerArea,
  lensContradicts,
  lensFromMemberships,
  lensReadFailed,
  lensUnresolved,
  lensRefusal,
  resolveRoleInCampaign,
  routeLens,
} from "./lens";

export { routes } from "./routes";

/**
 * Routes a child account is fenced away from (#919): billing, and the family
 * pages that manage *other* accounts. Everything else a child can reach
 * (`/account` itself, the player portal, a DM's own campaign if they run one)
 * stays open. The server is the real boundary (the edge functions' own
 * `child_account` gate, `is_user_pro`); this is presentation only.
 */
const CHILD_BLOCKED_ROUTE_NAMES = new Set(["billing", "family", "family-add"]);

function isChildBlockedRoute(to: Pick<RouteLocationNormalized, "name">): boolean {
  return typeof to.name === "string" && CHILD_BLOCKED_ROUTE_NAMES.has(to.name);
}

/**
 * How long after each failed lens read the next one goes out; the last delay repeats. Not a poll for
 * live data: it runs only while a navigation is held for want of this one account-level answer.
 */
const LENS_RETRY_DELAYS_MS = [500, 1_000, 2_000, 4_000, 5_000];

/**
 * The lens of a signed-in account with none stored here: from its memberships, `null` for an account
 * in no campaign. `undefined` when the question no longer stands: a newer navigation has taken over,
 * or the account signed out or changed. Read with `staleTime: 0`: the cache is not keyed by account,
 * so a sign-out and sign-in in one tab would otherwise read the last account's.
 *
 * A failed read is retried until it answers, and the navigation waits (#1448). Aborting it instead
 * left the app on the loading screen for good: nothing ever ran the navigation again, though a read
 * fails for reasons that pass by themselves (a token refresh not through yet, a cancel from a cache
 * reset, a network still waking). The delays need no event to wake them: whenever the session does
 * arrive, the next attempt finds it.
 *
 * The loading screen goes up only for the app's first navigation, when the shell on screen is the start
 * location's (the DM's); later navigations already have the right shell and keep it while this reads.
 * A failed read puts it up whenever it happens, since it is the screen with the way out on it.
 */
async function lensForNewDevice(
  queryClient: QueryClient,
  { firstNavigation, superseded }: { firstNavigation: boolean; superseded: () => boolean },
): Promise<CampaignRole | null | undefined> {
  const auth = useAuthStore();
  const userId = auth.user?.id;
  const moot = () => superseded() || auth.user?.id !== userId;
  if (firstNavigation) lensUnresolved.value = true;
  for (let attempt = 0; ; attempt++) {
    try {
      const memberships = await queryClient.fetchQuery({
        queryKey: MY_MEMBERSHIPS_KEY,
        queryFn: fetchMyMemberships,
        staleTime: 0,
        retry: false,
      });
      // Signed out mid-read, `fetchMyMemberships` answers `[]`, which is nobody's lens.
      if (moot()) return undefined;
      lensReadFailed.value = false;
      return lensFromMemberships(memberships);
    } catch (error) {
      if (moot()) return undefined;
      // A cancel is the cache reset on a new identity stopping this read on purpose (`resetForNewIdentity`), not a
      // fault: the retry below asks again as the new account (DUNGEON-GRIMOIRE-1R).
      if (attempt === 0 && !isCancelledError(error)) reportHandledError(error, "router.lensForNewDevice");
      lensUnresolved.value = true;
      lensReadFailed.value = true;
    }
    const delay = LENS_RETRY_DELAYS_MS[Math.min(attempt, LENS_RETRY_DELAYS_MS.length - 1)];
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (moot()) return undefined;
  }
}

export function setupRouterGuard(router: Router, queryClient: QueryClient) {
  // Which navigation is the current one, so a lens read held for an older one stops retrying.
  let navigation = 0;

  router.beforeEach(async (to, from) => {
    if (import.meta.env.SSR) return;
    const thisNavigation = ++navigation;

    const auth = useAuthStore();
    await auth.initialize();

    // Signed out (or the session expired): there is no account whose lens could be unresolved, and a
    // screen left up from a failed read would otherwise cover /login.
    if (!auth.isAuthenticated) {
      lensUnresolved.value = false;
      lensReadFailed.value = false;
    }

    if (to.meta.requiresAuth && !auth.isAuthenticated) {
      return { name: "login", query: { redirect: to.fullPath } };
    }

    // A public page (the Open Book, #1085) belongs to no lens, no campaign and no mode: it reads the same for a
    // visitor, a DM and a player, and none of the redirects below may move any of them off it. Auth is still
    // initialised above because the app shell waits on it, but nothing here depends on who is looking.
    if (to.meta.public === true) {
      lensUnresolved.value = false;
      lensReadFailed.value = false;
      void preloadLayout(to);
      return;
    }

    // #729: routing is fenced by the persisted DM/Player *lens*, not by the
    // active campaign's membership role — which hat you wear is chosen, not
    // inherited from whichever campaign happened to load. An account that has
    // not chosen on this device takes it from its memberships; an account with
    // no membership anywhere gets the /welcome first-run choice instead of
    // silently landing on the DM dashboard.
    const appUi = useAppUiStore();
    const tableUi = useTableUiStore();
    if (auth.isAuthenticated && !appUi.userMode) {
      const userId = auth.user?.id;
      const superseded = () => thisNavigation !== navigation;
      const lens = await lensForNewDevice(queryClient, { firstNavigation: from === START_LOCATION, superseded });
      // An account in no campaign reads again on each navigation (it can only reach /welcome and its
      // account pages until it chooses), so that joining one by invite gives it that lens at once.
      // Unknown is not "never chose": nothing below runs on a guess. A superseded navigation is
      // dropped; one whose account signed out or changed under it is run again from the top.
      if (superseded()) return false;
      if (auth.user?.id !== userId) return to.fullPath;
      appUi.userMode = lens ?? "";
    }
    const mode = appUi.userMode;
    const home = () =>
      mode === "player"
        ? { name: auth.isPlayer ? "play" : "play-home" }
        : { name: "dashboard" };

    if (to.meta.requiresGuest && auth.isAuthenticated) {
      return home();
    }
    if (to.meta.requiresAdmin && !auth.isAppAdmin) {
      return home();
    }

    // Routes an account must reach whatever its mode: redeeming an invite,
    // setting a new password from a reset link (how a brand-new account with
    // no mode yet gets back in), and the account pages, which belong to no
    // campaign. The last matters for a parent who signs up from a young
    // player's request email (#919): with no mode yet, sending them to
    // /welcome would lose the approval form they came for.
    const modeless = to.name === "join-campaign" || to.name === "reset-password" || to.meta.accountScoped === true;

    if (auth.isAuthenticated && !mode && !to.meta.requiresGuest && to.name !== "welcome" && !modeless) {
      return { name: "welcome" };
    }
    if (auth.isAuthenticated && mode && to.name === "welcome") {
      return home();
    }

    // The /play area belongs to player mode; everything else to DM mode.
    const inPlayerArea = isPlayerArea(to.path);
    // The inventory page reads no memberId: a DM opens a character's pack from its
    // Inventory tab on /party/:id (#1112), so the param must not let them into it.
    const dmManagingMember = auth.isDM && !!to.query.memberId && to.name !== "play-inventory";

    // Player-mode users are redirected away from DM routes...
    if (auth.isAuthenticated && mode === "player" && !inPlayerArea && !to.meta.playerReadable && !modeless) {
      return home();
    }

    // ...and DM-mode users away from the player portal.
    // Exceptions:
    //   - Playing a character at the AI table puts the DM on the player side
    //   - A memberId query param means the DM is managing a specific character
    if (mode === "dm" && inPlayerArea && !tableUi.playingAs && !dmManagingMember) {
      return { name: "dashboard" };
    }

    // Campaign-scoped player routes need an actual membership; the
    // playerStandalone ones (character pool, create/edit and its pickers)
    // exist precisely for the member-of-nothing player (#730).
    if (to.meta.requiresPlayer && !to.meta.playerStandalone && !auth.isPlayer && !tableUi.playingAs && !dmManagingMember) {
      return { name: "play-home" };
    }

    // The lens fence (#847). Choosing a hat is #729's job, done above; this is
    // the other half — the active campaign must be one where the chosen role
    // actually holds. See ./lens.ts for why an unresolved role is never
    // grounds to act, and why the eviction is confirmed against the server
    // rather than the cache.
    //
    // Written over the lens rather than for the DM alone, because the rule is
    // symmetric and the DM-only spelling is a hole the co-DM work (#590) would
    // walk straight into. `surface !== mode` is not a violation: a DM playing a character on
    // the player portal, and a player on a `playerReadable` DM route, are both
    // deliberate crossings that the checks above have already allowed.
    const campaignStore = useCampaignStore();
    const surface = routeLens(to);
    const activeId = campaignStore.activeCampaignId;
    if (surface && surface === mode && activeId) {
      let role = await resolveRoleInCampaign(queryClient, activeId);
      if (lensContradicts(surface, role)) {
        role = await resolveRoleInCampaign(queryClient, activeId, { fresh: true });
      }
      if (lensContradicts(surface, role)) {
        lensRefusal.value = { lens: surface, role: role ?? null };
        campaignStore.clearActiveCampaign();
        // Only when there is somewhere to go: the campaign is already closed,
        // and redirecting home *to* home is a self-redirect the router counts
        // towards its infinite-redirection limit.
        const target = home();
        if (to.name !== target.name) return target;
      }
    }

    // The game-system fence (#934). A 5e route (bestiary, spellbook, character
    // sheets, the player's character tabs) is closed in a campaign whose system
    // does not offer it, so a bookmark or a typed URL cannot reach what the nav
    // hides. The path decides, like the lens (./systemFeatures.ts). Read after the
    // lens fence, which may just have closed the campaign; with none open there
    // is no system to ask, and nothing to refuse.
    const closed = systemFence(to.path, campaignStore);
    if (closed) return closed;

    // The AI table is released to chosen accounts only (#1021, `feature_access`): its routes are closed in a
    // campaign whose owner has not been granted it, so a typed address cannot reach what the nav hides. Closed
    // when the answer cannot be had: a limited release fails closed.
    if (isTableRoute(to) && !(await tableIsOpen(queryClient, campaignStore, auth))) {
      // A sitting remembered for this tab must not keep a DM in the player lens, with a banner pointing at a screen
      // the account can no longer open.
      useTableUiStore().exitTablePlay();
      return { name: isPlayerArea(to.path) ? "play" : "dashboard" };
    }

    // The child-account fence (#919). Independent of the lens fence above: a
    // child may be a DM or a player, and either lens can reach billing or the
    // family pages by path even though nothing in that lens links to them.
    // The auth store holds the fact; a deep link can arrive before it has
    // loaded, so load it here rather than let an unknown read as "not a child".
    // Still unknown after that (the lookup failed) is treated as closed: the
    // next navigation retries, which costs an adult one click, never a child
    // a page it should not see.
    if (auth.isAuthenticated && auth.user && isChildBlockedRoute(to)) {
      if (!auth.childLinkLoaded) await auth.loadChildLink(auth.user.id);
      if (!auth.childLinkLoaded || auth.isChildAccount) return { name: "account" };
    }

    // Deliberately not awaited, and deliberately last. The shells are lazy
    // (see layoutLoader.ts); firing the request here — past every redirect, so
    // we never fetch a shell we are about to navigate away from — puts it in
    // flight alongside the route component instead of one round trip behind
    // it. beforeResolve below awaits the same promise.
    void preloadLayout(to);
  });

  // The system is not always known when a navigation passes the fence: on a
  // cold load with no remembered hint the store answers the 5e fallback until
  // the campaign row arrives, and switching campaigns changes the system under
  // the page already open. So the fence is asked again whenever the system or
  // the campaign changes, and a page the new system does not offer is left.
  let watchingSystem = false;
  router.afterEach((_to, _from, failure) => {
    // Only now is the right shell on screen for the lens the guard just read.
    if (!failure) lensUnresolved.value = false;
    if (watchingSystem) return;
    watchingSystem = true;
    const campaignStore = useCampaignStore();
    watch(
      () => [campaignStore.activeCampaignId, campaignStore.activeGameSystem] as const,
      () => {
        const closed = systemFence(router.currentRoute.value.path, campaignStore);
        if (closed) void router.replace(closed);
      },
    );
  });

  // The app mounts on router.isReady(), so the shell must be resolved before
  // navigation confirms or the first paint is a blank frame. This awaits the
  // request beforeEach already started, so it usually costs nothing.
  router.beforeResolve(async (to) => {
    if (import.meta.env.SSR) return;
    await preloadLayout(to);
  });
}

/** Where the game-system fence sends a path the active campaign's system does not offer, or null when it may stay. */
/** The AI table's own screens, on the DM's side and the player's. A prefix on a segment boundary: `/tables` is not one. */
// Decided by the matched route, never by the typed address: the router matches `/TABLE` to the table route, so a
// comparison of the typed path could be walked around by changing its case.
const TABLE_ROUTE_NAMES = new Set(["ai-table", "table-story", "play-table-story", "table-session"]);

function isTableRoute(to: RouteLocationNormalized): boolean {
  return to.matched.some((record) => typeof record.name === "string" && TABLE_ROUTE_NAMES.has(record.name));
}

/**
 * The same line `useTableAccess().open` draws: the campaign at Everything (never for a child account), then the owner
 * granted the table. Closed whenever an answer cannot be had. On a reload the campaign row has not arrived yet, so
 * its owner and AI choice are read by the remembered id rather than guessed.
 */
async function tableIsOpen(
  queryClient: QueryClient,
  campaignStore: ReturnType<typeof useCampaignStore>,
  auth: ReturnType<typeof useAuthStore>,
): Promise<boolean> {
  const campaignId = campaignStore.activeCampaignId;
  if (!campaignId) return false;
  const row = campaignStore.activeCampaign;
  const known = row && row.id === campaignId ? { ownerId: row.user_id, canGenerate: levelAllows(row.ai_level, "everything") } : null;
  const campaign =
    known ??
    (await queryClient
      .fetchQuery({ queryKey: campaignOwnerKey(campaignId), queryFn: () => fetchCampaignOwner(campaignId), staleTime: TABLE_ACCESS_STALE_MS })
      .catch(() => null));
  if (!campaign || !campaign.canGenerate) return false;
  // `campaignStore.canGenerate` is false for a child account; the fact may not be loaded on a deep link.
  if (auth.user && !auth.childLinkLoaded) await auth.loadChildLink(auth.user.id);
  if (!auth.childLinkLoaded || auth.isChildAccount) return false;
  const granted = await queryClient
    .fetchQuery({ queryKey: tableAccessKey(campaign.ownerId), queryFn: () => fetchTableAccess(campaign.ownerId), staleTime: TABLE_ACCESS_STALE_MS })
    .catch(() => false);
  return granted === true;
}

function systemFence(
  path: string,
  campaign: Pick<ReturnType<typeof useCampaignStore>, "activeCampaignId" | "activeGameSystem">,
): RouteLocationRaw | null {
  const needed = featureForPath(path);
  if (!needed || !campaign.activeCampaignId || systemOffers(campaign.activeGameSystem, needed)) return null;
  return { name: isPlayerArea(path) ? "play" : "dashboard" };
}
