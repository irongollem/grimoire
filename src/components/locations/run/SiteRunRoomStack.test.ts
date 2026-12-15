import { mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import SiteRunRoomStack from "./SiteRunRoomStack.vue";
import type { Location } from "@/types/location.types";

const given = vi.hoisted(() => ({ placements: [] as unknown[], tables: [] as unknown[], tablesLoading: false }));
vi.mock("@/composables/locations/useLocationPlacements", () => ({ useLocationPlacements: () => ({ data: ref(given.placements) }) }));
vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({ resolve: () => null, isLoading: ref(given.tablesLoading) }),
}));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/dungeon-features/useDungeonFeatures", () => ({ useDungeonFeatureResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useEncounters: () => ({ data: ref([{ id: "e1", name: "Ghouls", location_id: "crypt", combatants: [] }]) }),
}));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({ useRollTables: () => ({ data: ref(given.tables) }) }));
vi.mock("@/composables/locations/useLocationState", () => ({ useAssertDoorState: () => ({ mutate: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));

describe("SiteRunRoomStack", () => {
  // #1437: Run once linked to the runner's lobby, which is gone.
  it("Run sets the room's fight up in place", async () => {
    const w = mount(SiteRunRoomStack, {
      props: { siteId: "s1", room: { id: "crypt", name: "Crypt", description: null } as Location, regions: [], doors: [], doorState: () => undefined, loot: [], campaignId: null },
      global: { stubs: { RouterLink: RouterLinkStub, FightSetupDialog: { name: "FightSetupDialog", props: { encounterId: String }, template: "<div />" } } },
    });
    await w.findAll("button").find((b) => b.text() === "Run")!.trigger("click");
    expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBe("e1");
  });

  // #1449: a roll made before the tables an entry names have arrived reports them missing.
  it("holds the Roll button while the named tables are still loading", () => {
    given.placements = [{ id: "p1", location_id: "crypt", roll_table_id: "t1", roll_table: { id: "t1", name: "Crypt noises" }, sort_order: 0 }];
    given.tables = [{ id: "t1", name: "Crypt noises", dice: "1d4", entries: [] }];
    given.tablesLoading = true;
    const w = mount(SiteRunRoomStack, {
      props: { siteId: "s1", room: { id: "crypt", name: "Crypt", description: null } as Location, regions: [], doors: [], doorState: () => undefined, loot: [], campaignId: null },
      global: { stubs: { RouterLink: RouterLinkStub, FightSetupDialog: true } },
    });
    expect(w.findAll("button").find((b) => b.text() === "Roll")!.attributes("disabled")).toBeDefined();
  });
});
