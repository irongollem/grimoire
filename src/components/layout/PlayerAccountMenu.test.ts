// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import PlayerAccountMenu from "./PlayerAccountMenu.vue";

const spies = vi.hoisted(() => ({ signOut: vi.fn(), push: vi.fn() }));
const discord = vi.hoisted(() => ({ visible: false }));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: spies.push }),
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ signOut: spies.signOut }) }));
vi.mock("@/composables/account/useDiscordInvite", () => ({
  useDiscordInvite: () => ({ url: ref("https://discord.example"), visible: ref(discord.visible) }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  discord.visible = false;
});

const menu = () =>
  mount(PlayerAccountMenu, { props: { open: true }, global: { stubs: { teleport: true, ModeToggle: true } } });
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
});
