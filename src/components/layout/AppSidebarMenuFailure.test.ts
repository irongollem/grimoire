// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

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
// The rail and the account menu's body are loaded on demand: a test holds a chunk back or fails it.
const chunks = vi.hoisted(() => ({ gate: Promise.resolve(), fail: false, loads: 0 }));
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
vi.mock("@/components/layout/AccountMenuPanel.vue", async () => {
  chunks.loads++;
  await chunks.gate;
  if (chunks.fail) throw new Error("Failed to fetch dynamically imported module");
  return vi.importActual("@/components/layout/AccountMenuPanel.vue");
});
vi.mock("@/components/layout/SessionRail.vue", () => stub("session-rail"));
vi.mock("@/components/layout/ModeToggle.vue", () => stub("mode-toggle"));
vi.mock("@/components/common/dice/DiceRoller.vue", () => stub("dice"));
vi.mock("@/components/notes/DmScratchpadToggle.vue", () => stub("scratchpad"));
vi.mock("@/components/ask/AskButton.vue", () => stub("ask"));
vi.mock("@/components/lookup/LookUpButton.vue", () => stub("lookup"));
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

async function settle() {
  await vi.dynamicImportSettled();
  await flushPromises();
}
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settle();
};
async function mountUnsettled(path: string) {
  await router.push(path);
  const wrapper = mount(AppSidebar, { attachTo: document.body, global: { plugins: [router], directives: { prefetch: {} } } });
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  chunks.gate = Promise.resolve();
  chunks.fail = false;
  chunks.loads = 0;
});

describe("a failing account menu body", () => {
  // Bug caught: Sign out, Account and Billing unreachable when the menu's chunk failed.
  it("keeps Sign out in the menu when its body will not load", async () => {
    const signOut = vi.fn(async () => undefined);
    auth.signOut = signOut;
    chunks.fail = true;
    await mountUnsettled(FULL);
    await click(q('[data-tour="account-menu"]'));
    const error = q('[data-testid="account-menu-error"]')!;
    expect(error).not.toBeNull();
    const buttons = [...error.querySelectorAll("button")];
    expect(buttons.some((b) => b.textContent?.includes("Reload"))).toBe(true);
    await click(buttons.find((b) => b.textContent?.includes("Sign out"))!);
    expect(signOut).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.name).toBe("login");
  });
});
