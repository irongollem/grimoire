// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { NAV_GROUPS } from "@/lib/nav";

const stub = vi.hoisted(
  () => async (id: string) => {
    const { h } = await import("vue");
    return { default: { render: () => h("span", { "data-testid": id }) } };
  },
);
const auth = await vi.hoisted(async () =>
  (await import("vue")).reactive({
    user: { id: "u1" } as { id: string } | null,
    currentRole: "dm",
    isDM: true,
    isPlayer: false,
    isAppAdmin: false,
    membership: null,
    accountDisplayLabel: "Jeffrey",
    signOut: async () => undefined,
    refreshMembership: async () => undefined,
  }),
);
const campaign = await vi.hoisted(async () =>
  (await import("vue")).reactive<{ activeCampaignId: string | null; activeCampaign: { name: string; demo_source?: string } | null; canGenerate: boolean; isPresenting: boolean }>({
    activeCampaignId: "c1",
    activeCampaign: { name: "The Kind Country" },
    canGenerate: true,
    isPresenting: false,
  }),
);
const busy = await vi.hoisted(async () => (await import("vue")).ref(false));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ ...campaign, switchToCampaign: vi.fn() }) }));
vi.mock("@/stores/ui/lookup", () => ({ useLookupUiStore: () => ({ openPanel: vi.fn() }) }));
vi.mock("@/composables/nav/useVisibleNav", async () => {
  const { computed } = await import("vue");
  const { NAV_GROUPS } = await import("@/lib/nav");
  return { useVisibleNav: () => ({ groups: computed(() => NAV_GROUPS), items: computed(() => []) }) };
});
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({ ...(await importOriginal<object>()), useIsTouch: () => ref(false) }));
vi.mock("@/composables/usePrefetchOnIntent", () => ({ usePrefetchOnIntent: () => ({}) }));
vi.mock("@/composables/ask/useFamiliarAccess", () => ({ useCanOpenFamiliar: () => ref(true), useCanAskInWords: () => ref(true) }));
vi.mock("@/composables/layout/useCanLookUp", () => ({ useCanLookUp: () => ref(true) }));
vi.mock("@/composables/campaign/useCampaignPresence", () => ({ useCampaignPresence: () => ({ onlineUsers: ref([]) }) }));
vi.mock("@/composables/campaign/useCampaigns", () => ({
  useDmCampaigns: () => ({ data: ref([]), isLoading: ref(false) }),
  useDmArchivedCampaigns: () => ({ data: ref([]) }),
  useClaimOrphanedData: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  useRestoreCampaign: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({ useUpdateCampaignMember: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate: ref(true) }) }));
vi.mock("@/composables/billing/useSubscription", () => ({ useSubscription: () => ({ isPro: ref(false) }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({ useDiscordInvite: () => ({ url: ref(""), visible: ref(false) }) }));
vi.mock("@/composables/usePwaInstall", () => ({ usePwaInstall: () => ({ canInstall: ref(false), hasNativePrompt: ref(false), install: vi.fn() }) }));
vi.mock("@/components/layout/useRailSignals", () => ({ useRailSignals: () => ({ isRunning: ref(false), anyRunning: ref(false), busy }) }));
vi.mock("@/components/layout/SessionRail.vue", () => stub("session-rail"));
vi.mock("@/components/layout/ModeToggle.vue", () => stub("mode-toggle"));
vi.mock("@/components/common/dice/DiceRoller.vue", () => stub("dice"));
vi.mock("@/components/notes/DmScratchpadToggle.vue", () => stub("scratchpad"));
vi.mock("@/components/ask/AskButton.vue", () => stub("ask"));
vi.mock("@/components/lookup/LookUpButton.vue", async () => {
  const { h } = await import("vue");
  // Renders the one prop the sidebar must pass: the Familiar's unread dot rides on Look up.
  return {
    default: {
      props: { showAskUnread: Boolean },
      render(this: { showAskUnread: boolean }) {
        return h("span", { "data-testid": "lookup", "data-ask-dot": String(this.showAskUnread) });
      },
    },
  };
});
vi.mock("@/components/campaign/DemoCampaignOffer.vue", () => stub("demo-offer"));
vi.mock("@/components/common/overlays/BugReportModal.vue", () => stub("bug-report"));
// The real one is an AppModal, teleported out of whatever opened it; here it stays in place and only its presence is read.
vi.mock("@/components/campaign/NewCampaignModal.vue", async () => {
  const { defineComponent, h } = await import("vue");
  return {
    __esModule: true,
    default: defineComponent({
      props: { modelValue: Boolean },
      setup: (props) => () =>
        props.modelValue
          ? h("div", { class: "fixed inset-0", "data-testid": "new-campaign-modal" }, [h("div", { "aria-modal": "true" })])
          : null,
    }),
  };
});

import AppSidebar from "./AppSidebar.vue";

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: "/encounters/:id/run", name: "encounter-run", component: { render: () => null } },
    { path: "/login", name: "login", component: { render: () => null } },
    { path: "/campaign/settings", name: "campaign-settings", component: { render: () => null } },
    { path: "/:rest(.*)*", name: "page", component: { render: () => null } },
  ],
});

enableAutoUnmount(afterEach);

let account = 0;
beforeEach(() => {
  auth.user = { id: `u${++account}` };
  auth.isAppAdmin = false;
  campaign.activeCampaignId = "c1";
  campaign.activeCampaign = { name: "The Kind Country" };
  busy.value = false;
  localStorage.clear();
});
afterEach(() => {
  document.body.innerHTML = "";
});

const FULL = "/dashboard";
const RAIL = "/encounters/1/run";

/** The rail, the edit banner and the dialogs are loaded on demand: wait for their chunks. */
async function settle() {
  await vi.dynamicImportSettled();
  await flushPromises();
}

async function mountAt(path: string) {
  await router.push(path);
  const wrapper = mount(AppSidebar, { attachTo: document.body, global: { plugins: [router], directives: { prefetch: {} } } });
  await settle();
  return wrapper;
}
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const byLabel = (label: string) => q(`[aria-label="${label}"]`);
const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settle();
};
const links = () => [...document.querySelectorAll("nav a")].map((a) => a.getAttribute("href"));
const hiddenOnSave = (routes: string[]) => localStorage.setItem(`grimoire:dm-nav:u${account}`, JSON.stringify({ hidden: routes }));
const flyout = (label: string) => document.querySelector<HTMLElement>(`[data-rail-flyout][aria-label="${label}"]`);
const shown = (el: HTMLElement | null) => el !== null && el.style.display !== "none";

describe.each([
  ["full sidebar", FULL],
  ["rail", RAIL],
])("the DM sidebar as the %s", (_name, path) => {
  // Bug caught: the first-run tour and the account step silently dropped because an anchor moved with the layout.
  it("keeps the anchors the first-run tour points at", async () => {
    await mountAt(path);
    expect(q("aside nav")).not.toBeNull();
    expect(q('[data-tour="account-menu"]')).not.toBeNull();
  });

  // Bug caught: Hide stored but the page still drawn, or drawn in one layout only.
  it("leaves out a hidden page", async () => {
    hiddenOnSave(["/notes"]);
    await mountAt(path);
    expect(links()).toContain("/npcs");
    expect(links()).not.toContain("/notes");
  });

  // Bug caught: Campaign settings left with no entry once it left the list, with a campaign active.
  it("has the settings gear beside the campaign, linking to the settings page", async () => {
    await mountAt(path);
    const gear = q('[data-testid="campaign-settings-gear"]')!;
    expect(gear.getAttribute("aria-label")).toBe("Campaign settings");
    expect(gear.getAttribute("href")).toBe("/campaign/settings");
  });

  // Bug caught: the gear still navigating, or vanishing, when there is no campaign to configure.
  it("locks the gear when no campaign is active", async () => {
    campaign.activeCampaignId = null;
    campaign.activeCampaign = null;
    await mountAt(path);
    const gear = q('[data-testid="campaign-settings-gear"]') as HTMLButtonElement;
    expect(gear.disabled).toBe(true);
    expect(gear.getAttribute("href")).toBeNull();
  });
});

describe("the full sidebar", () => {
  // Bug caught: a folded group still listing its rows, so the four groups no longer fit a laptop.
  it("shows no rows for a folded group, only its count, and the rows once it is opened", async () => {
    await mountAt(FULL);
    expect(links()).toContain("/npcs");
    expect(links()).not.toContain("/rules");
    expect(q('[data-testid="nav-group-library"]')!.textContent).toContain(String(NAV_GROUPS.find((g) => g.id === "library")!.items.length));
    await click(q('[data-testid="nav-group-library"]'));
    expect(links()).toContain("/rules");
    expect(q("nav")!.textContent).toContain("rules");
  });

  // Bug caught: a folded group hiding the page the DM is on with nothing to say where it went.
  it("marks the folded group that holds the current page", async () => {
    await mountAt("/monsters/abc");
    expect(q('[data-testid="nav-group-library"] [data-testid="nav-group-current"]')).not.toBeNull();
    expect(q('[data-testid="nav-group-make"] [data-testid="nav-group-current"]')).toBeNull();
  });

  // Bug caught: Dice, Ask, DM notes or Look up dropped from the full sidebar when the brand row was cleared.
  // Bug caught: the Familiar folded into Look up (#1437) but its unread answer no longer shown anywhere in the sidebar.
  it("keeps Look up, the dice and DM notes within reach, with the Familiar's dot on Look up", async () => {
    await mountAt(FULL);
    for (const id of ["lookup", "dice", "scratchpad", "session-rail"]) expect(q(`[data-testid="${id}"]`)).not.toBeNull();
    expect(q('[data-testid="lookup"]')?.getAttribute("data-ask-dot")).toBe("true");
  });

  // Bug caught: Admin lost for app admins, or shown to everyone else.
  it("lists Admin in the full sidebar for an app admin only", async () => {
    await mountAt(FULL);
    expect(links()).not.toContain("/admin");
    auth.isAppAdmin = true;
    await flushPromises();
    expect(links()).toContain("/admin");
  });

  // Bug caught: Edit sidebar's Hide not hiding, Show not bringing it back, Reset not clearing, or Done leaving the editor up.
  it("edits: Hide hides, Show restores, Done closes, Reset returns the default", async () => {
    await mountAt(FULL);
    await click(q('[data-testid="sidebar-edit"]'));
    expect(q('[data-testid="sidebar-edit-banner"]')!.textContent).toContain("Drag to reorder, hide what you never use.");
    await click(byLabel("Hide Party"));
    expect(byLabel("Show Party")).not.toBeNull();
    const done = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Done");
    await click(done!);
    expect(q('[data-testid="sidebar-edit-banner"]')).toBeNull();
    expect(links()).not.toContain("/party");

    await click(q('[data-testid="sidebar-edit"]'));
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Reset to default")!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Done")!);
    expect(links()).toContain("/party");
  });

  // Bug caught: the fold button missing its key, so the shortcut is undiscoverable.
  it("names the fold key on the fold button", async () => {
    await mountAt(FULL);
    const fold = byLabel("Fold the sidebar")!;
    expect(fold.getAttribute("title")).toMatch(/^Fold the sidebar \(.+\\\)$/);
    expect(fold.textContent).toContain("\\");
  });
});

describe("the rail", () => {
  // Bug caught: Ask, dice, DM notes, Look up or the session dropping off the rail, each reachable only on the full sidebar.
  it("keeps every tool and the session", async () => {
    await mountAt(RAIL);
    for (const id of ["ask", "dice", "scratchpad"]) expect(q(`[data-testid="${id}"]`)).not.toBeNull();
    expect(q('[data-testid="rail-lookup"]')).not.toBeNull();
    expect(q('[data-testid="rail-session"]')).not.toBeNull();
  });

  // Bug caught: Admin missing from the rail, or shown to every account.
  it("lists Admin as a rail glyph for an app admin only", async () => {
    await mountAt(RAIL);
    expect(byLabel("Admin")).toBeNull();
    auth.isAppAdmin = true;
    await flushPromises();
    expect(byLabel("Admin")).not.toBeNull();
  });

  // Bug caught: a running fight or sound invisible while the session sits in a closed flyout.
  it("shows a dot on the session button while something runs", async () => {
    await mountAt(RAIL);
    expect(q('[data-testid="rail-session-busy"]')).toBeNull();
    busy.value = true;
    await flushPromises();
    expect(q('[data-testid="rail-session-busy"]')).not.toBeNull();
  });

  // Bug caught: Beta and the campaign lock lost where a glyph has no room for them: both go in the name.
  it("says Beta and the lock in a glyph's name", async () => {
    campaign.activeCampaignId = null;
    campaign.activeCampaign = null;
    await mountAt(RAIL);
    expect(byLabel("Canon, beta, select a campaign first")).not.toBeNull();
    const party = byLabel("Party, select a campaign first")!;
    expect(party.getAttribute("href")).toBeNull();
    expect(party.getAttribute("aria-disabled")).toBe("true");
    expect(byLabel("Dashboard")!.getAttribute("href")).toBe("/dashboard");
  });

  // Bug caught: the name shown on hover only, so a keyboard user gets a bare glyph.
  it("shows a glyph's name on keyboard focus, and the key on the open button", async () => {
    await mountAt(RAIL);
    byLabel("Atlas")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await flushPromises();
    expect(q('[role="tooltip"]')!.textContent).toContain("Atlas");
    byLabel("Open the sidebar")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await flushPromises();
    expect(q('[role="tooltip"]')!.textContent).toMatch(/Open the sidebar.*\\/);
  });

  // Bug caught: a hover peek sliding a list over the page (the initiative list in the runner).
  it("opens a flyout only on a click, not on hover or focus", async () => {
    await mountAt(RAIL);
    const glyph = byLabel("Library")!;
    for (const type of ["mouseenter", "mouseover", "pointerenter", "pointerover"]) glyph.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    glyph.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await flushPromises();
    expect(shown(flyout("Library"))).toBe(false);
    await click(glyph);
    expect(shown(flyout("Library"))).toBe(true);
  });

  // Bug caught: Library and Make flyouts losing the second line, Beta or the lock the full sidebar draws.
  it("lists a group's pages in its flyout with their second line, Beta and lock", async () => {
    campaign.activeCampaignId = null;
    campaign.activeCampaign = null;
    await mountAt(RAIL);
    await click(byLabel("Make"));
    const panel = flyout("Make")!;
    expect(panel.textContent).toContain("Scriptorium");
    expect(panel.textContent).toContain("documents");
    const bookNook = [...panel.querySelectorAll('[aria-disabled="true"]')].find((el) => el.textContent?.includes("Book Nook"));
    expect(bookNook).not.toBeUndefined();
    expect(bookNook!.textContent).toContain("Beta");
  });

  // Bug caught: a flyout that stays up after Escape, a click elsewhere, or moving to another page.
  it.each([
    ["Escape", async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))],
    ["a click outside", async () => document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))],
    ["a route change", async () => void (await router.push("/encounters/2/run"))],
  ])("closes its flyout on %s", async (_how, act) => {
    await mountAt(RAIL);
    await click(byLabel("Library"));
    expect(shown(flyout("Library"))).toBe(true);
    await act();
    await flushPromises();
    expect(shown(flyout("Library"))).toBe(false);
  });

  // Bug caught: the New campaign dialog destroyed the moment the flyout that opened it closes.
  it("keeps a dialog opened from a flyout when the flyout closes", async () => {
    campaign.activeCampaignId = null;
    campaign.activeCampaign = null;
    await mountAt(RAIL);
    await click(byLabel("Campaigns, No campaign active"));
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Create Campaign"))!);
    expect(q('[data-testid="new-campaign-modal"]')).not.toBeNull();
    // The real modal is teleported to the body: a click on its backdrop is outside the flyout in the DOM only.
    const modal = q('[data-testid="new-campaign-modal"]')!;
    document.body.appendChild(modal);
    modal.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await flushPromises();
    expect(shown(flyout("Campaigns"))).toBe(true);
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await flushPromises();
    expect(shown(flyout("Campaigns"))).toBe(false);
    expect(q('[data-testid="new-campaign-modal"]')).not.toBeNull();
  });

  // Bug caught: Edit sidebar from the rail saving an unfold for the page, so the rail never came back after Done.
  it("shows the full sidebar for Edit sidebar without saving an unfold, and Done returns to the rail", async () => {
    await mountAt(RAIL);
    await click(q('[data-tour="account-menu"]'));
    await click([...document.querySelectorAll("button, a")].find((el) => el.textContent?.trim() === "Edit sidebar")!);
    expect(q('[data-testid="sidebar-unfold"]')).toBeNull();
    expect(q('[data-testid="sidebar-edit-banner"]')).not.toBeNull();
    expect(localStorage.getItem(`grimoire:dm-sidebar-fold:u${account}`)).toBeNull();
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Done")!);
    expect(q('[data-testid="sidebar-unfold"]')).not.toBeNull();
    expect(localStorage.getItem(`grimoire:dm-sidebar-fold:u${account}`)).toBeNull();
  });

  // Bug caught: the fold button while editing toggling against the shown (full) state and leaving the rail stuck on.
  it("folds with its button while editing, and ends the editing", async () => {
    await mountAt(RAIL);
    await click(q('[data-tour="account-menu"]'));
    await click([...document.querySelectorAll("button, a")].find((el) => el.textContent?.trim() === "Edit sidebar")!);
    await click(byLabel("Fold the sidebar"));
    expect(q('[data-testid="sidebar-unfold"]')).not.toBeNull();
    expect(q('[data-testid="sidebar-edit-banner"]')).toBeNull();
  });

  // Bug caught: a keyboard user unable to open a flyout, or left on the page behind it.
  it("opens a flyout from the keyboard, moves focus in, and Escape returns it to the button", async () => {
    await mountAt(RAIL);
    const trigger = byLabel("Library")!;
    trigger.focus();
    trigger.click();
    await settle();
    const panel = flyout("Library")!;
    expect(panel.contains(document.activeElement)).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(shown(panel)).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  // Bug caught: the one click that should close a flyout swallowed by its own full-screen backdrop (the campaign switcher's).
  it("closes on one click on a full-screen backdrop inside the flyout", async () => {
    await mountAt(RAIL);
    await click(byLabel("Library"));
    const backdrop = document.createElement("div");
    backdrop.className = "fixed inset-0";
    flyout("Library")!.appendChild(backdrop);
    backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    await flushPromises();
    expect(shown(flyout("Library"))).toBe(false);
  });

  // Bug caught: a flyout left hanging in the air when the rail's pages scroll away under its button.
  it("closes when the rail's pages scroll, but not when its own list does", async () => {
    await mountAt(RAIL);
    await click(byLabel("Library"));
    flyout("Library")!.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(shown(flyout("Library"))).toBe(true);
    q('nav[aria-label="Main"]')!.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(shown(flyout("Library"))).toBe(false);
  });

  // Bug caught: Escape in the name box closing the whole account menu, so a cancelled rename also lost the menu.
  it("cancels only the name edit on Escape, and closes the menu on the next", async () => {
    await mountAt(RAIL);
    await click(q('[data-tour="account-menu"]'));
    await click([...document.querySelectorAll("button, a")].find((el) => el.textContent?.trim() === "Edit display name")!);
    const input = q('input[placeholder="Your name"]')!;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(q('input[placeholder="Your name"]')).toBeNull();
    expect(shown(flyout("Account menu"))).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
    expect(shown(flyout("Account menu"))).toBe(false);
  });

  // Bug caught: the rail claiming the dashboard widget's tour anchor, so the tour step lands on the rail button.
  it("leaves the dm-session tour anchor to the dashboard widget", async () => {
    await mountAt(RAIL);
    expect(document.querySelectorAll('[data-tour="dm-session"]')).toHaveLength(0);
  });

  // Bug caught: the open-the-sidebar button not unfolding.
  it("unfolds with its button", async () => {
    await mountAt(RAIL);
    await click(q('[data-testid="sidebar-unfold"]'));
    expect(byLabel("Fold the sidebar")).not.toBeNull();
  });
});
