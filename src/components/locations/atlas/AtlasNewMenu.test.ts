// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  campaign: { canGenerate: true },
  populate: vi.fn(),
  planar: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/composables/ask/useOpenGenerator", () => ({ useOpenGenerator: () => ({ open: mocks.open }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => mocks.campaign }));
vi.mock("@/composables/locations/useLocations", () => ({
  usePopulateLocations: () => ({ isPending: ref(false), mutateAsync: mocks.populate }),
  usePopulatePlanarLocations: () => ({ isPending: ref(false), mutateAsync: mocks.planar }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ info: vi.fn(), success: vi.fn(), error: mocks.toastError, fromError: () => "failed" }),
}));

import AtlasNewMenu from "./AtlasNewMenu.vue";

const gate = vi.fn(() => false);
const mountMenu = (at: { id: string; name: string } | null = { id: "town-1", name: "Redbrook" }) =>
  mount(AtlasNewMenu, {
    props: { at, gateQuotaError: gate },
    global: {
      stubs: { MenuPopover: { template: "<div><slot :close='() => {}' /></div>" } },
    },
  });
type Menu = ReturnType<typeof mountMenu>;
const labels = (w: Menu) => w.findAll('[role="menuitem"]').map((b) => b.text());
const press = (w: Menu, label: string) => w.findAll('[role="menuitem"]').find((b) => b.text() === label)!.trigger("click");

const FREE = ["Place inside Redbrook", "Place anywhere", "Tavern, from tables", "Shop, from tables", "Populate planes", "Populate from a setting"];

describe("AtlasNewMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.campaign.canGenerate = true;
    mocks.populate.mockResolvedValue(1);
    mocks.planar.mockResolvedValue(1);
  });

  // Bugs: the free rolls hidden when AI is on; the paid entry offered when AI is off.
  it("keeps the free rolls at every AI setting and adds Generate, last, only with AI", () => {
    expect(labels(mountMenu())).toEqual([...FREE, "Generate a place"]);
    mocks.campaign.canGenerate = false;
    expect(labels(mountMenu())).toEqual(FREE);
  });

  // Bug: a rolled tavern or shop not set in the place on the table, or a null parent sent with none.
  it("rolls a tavern or shop inside the place on the table", async () => {
    const w = mountMenu();
    await press(w, "Tavern, from tables");
    expect(mocks.open).toHaveBeenLastCalledWith("tavern", { inputs: { parent_id: "town-1" } });
    await press(w, "Shop, from tables");
    expect(mocks.open).toHaveBeenLastCalledWith("shop", { inputs: { parent_id: "town-1" } });
    const bare = mountMenu(null);
    expect(labels(bare)).not.toContain("Place inside Redbrook");
    await press(bare, "Shop, from tables");
    expect(mocks.open).toHaveBeenLastCalledWith("shop", {});
  });

  // Bug: one entry running the other's populate.
  it("runs each populate from its own entry", async () => {
    const w = mountMenu();
    await press(w, "Populate planes");
    expect(mocks.planar).toHaveBeenCalledTimes(1);
    expect(mocks.populate).not.toHaveBeenCalled();
    await press(w, "Populate from a setting");
    expect(mocks.populate).toHaveBeenCalledTimes(1);
  });

  // Bug: the free-tier cap shown as a raw error beside (or instead of) the paywall.
  it("hands a populate's quota error to the gate and raises no toast", async () => {
    const quota = new Error("quota_exceeded");
    mocks.populate.mockRejectedValue(quota);
    mocks.planar.mockRejectedValue(quota);
    gate.mockReturnValue(true);
    const w = mountMenu();
    await press(w, "Populate from a setting");
    await press(w, "Populate planes");
    await flushPromises();
    expect(gate.mock.calls).toEqual([[quota], [quota]]);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });
});
