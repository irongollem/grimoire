// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useAppUiStore } from "@/stores/ui/app";
import PlayerAccountMenu from "./PlayerAccountMenu.vue";

const spies = vi.hoisted(() => ({ signOut: vi.fn(), push: vi.fn() }));
const discord = vi.hoisted(() => ({ visible: false }));
const build = vi.hoisted(() => ({ waiting: false, reload: vi.fn() }));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: spies.push }),
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ signOut: spies.signOut }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({
  useDiscordInvite: () => ({ url: ref("https://discord.example"), visible: ref(discord.visible) }),
}));

vi.mock("@/composables/useAppUpdate", () => ({
  get updateAvailable() {
    return ref(build.waiting);
  },
  reloadApp: build.reload,
}));

beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  discord.visible = false;
  build.waiting = false;
});

const menu = (noCampaign = false) =>
  mount(PlayerAccountMenu, { props: { open: true, noCampaign }, global: { stubs: { teleport: true, ModeToggle: true } } });
const row = (w: ReturnType<typeof menu>, label: string) =>
  w.findAllComponents(AppButton).find((b) => b.props("label") === label);

describe("PlayerAccountMenu", () => {
  it("signs out and leaves for the login page", async () => {
    const w = menu();
    await row(w, "Sign Out")!.trigger("click");
    await flushPromises();
    expect(spies.signOut).toHaveBeenCalled();
    expect(spies.push).toHaveBeenCalledWith({ name: "login" });
  });

  it("shuts itself and asks for the bug report", async () => {
    const w = menu();
    await row(w, "Report a bug")!.trigger("click");
    expect(w.emitted("update:open")).toEqual([[false]]);
    expect(w.emitted("report-bug")).toHaveLength(1);
  });

  it("offers Discord only where the invite is allowed, so a child account never sees it", () => {
    expect(row(menu(), "Join our Discord")).toBeUndefined();
    discord.visible = true;
    expect(row(menu(), "Join our Discord")).toBeDefined();
  });

  // Bug caught: a player with no nav, so no More sheet, never able to take a waiting build (#1437 y6).
  it("takes the new build when the menu has to offer it", async () => {
    build.waiting = true;
    await row(menu(true), "Reload to update")!.trigger("click");
    expect(build.reload).toHaveBeenCalledTimes(1);
  });

  // Bug caught: the reload offered with nothing waiting, or a second time beside the nav's own.
  it("offers no reload otherwise", () => {
    expect(row(menu(true), "Reload to update")).toBeUndefined();
    build.waiting = true;
    expect(row(menu(false), "Reload to update")).toBeUndefined();
  });

  // Bug caught: a player with no campaign, whose header has no campaign switcher, left with no way to start one.
  it("opens the campaigns sheet, where a new campaign is made, for a player with no campaign", async () => {
    const w = menu(true);
    await row(w, "New campaign")!.trigger("click");
    expect(useAppUiStore().playerCampaignsOpen).toBe(true);
    expect(w.emitted("update:open")).toEqual([[false]]);
  });

  // Bug caught: the row repeating, beside the header's switcher, what the switcher already offers.
  it("offers no new campaign where the header has its switcher", () => {
    expect(row(menu(false), "New campaign")).toBeUndefined();
  });
});
