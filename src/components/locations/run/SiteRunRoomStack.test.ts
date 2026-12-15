import { mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import SiteRunRoomStack from "./SiteRunRoomStack.vue";
import type { Location } from "@/types/location.types";

const none = () => ({ data: ref([]) });
vi.mock("@/composables/locations/useLocationPlacements", () => ({ useLocationPlacements: () => none() }));
vi.mock("@/composables/dungeon-features/useTraps", () => ({ useTrapResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/dungeon-features/useDungeonFeatures", () => ({ useDungeonFeatureResolver: () => ({ byId: ref(new Map()) }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useEncounters: () => ({ data: ref([{ id: "e1", name: "Ghouls", location_id: "crypt", combatants: [] }]) }),
}));
vi.mock("@/composables/dungeon-features/useRollTables", () => ({ useRollTables: () => none() }));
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
});
