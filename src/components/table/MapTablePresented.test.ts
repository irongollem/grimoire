// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";

const h = vi.hoisted(() => ({ presented: null as unknown, npc: null as unknown, board: null as unknown }));
vi.mock("@/composables/campaign/usePresentation", async () => {
  const { computed } = await import("vue");
  return { usePresented: () => computed(() => (h.presented as { value: unknown }).value) };
});
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpc: () => ({ data: h.npc }) }));
vi.mock("@/composables/locations/useLocations", () => ({ useLocation: () => ({ data: ref(undefined) }) }));
vi.mock("@/composables/noticeBoards/useNoticeBoards", () => ({ useNoticeBoard: () => ({ data: h.board }) }));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({ useScriptoriumDocument: () => ({ data: ref(undefined) }) }));

import { useCampaignStore } from "@/stores/campaign";
import type { Campaign } from "@/types/campaign.types";
import MapTablePresented from "./MapTablePresented.vue";

const npcRow = (audience: string) => ({
  audience, name: "Mira Vance", race: null, occupation: "Ferrywoman", disguise_name: null, disguise_portrait_url: null,
  is_revealed: true, unmasked_at: null, portrait_url: null, portrait_focal_point: null, disguise_portrait_focal_point: null,
  player_visible_fields: ["name", "occupation"],
});

function mountIt(sends: boolean) {
  useCampaignStore().activeCampaign = { id: "camp-1", presents_on_table_screen: sends } as Campaign;
  return mount(MapTablePresented, { global: { stubs: { FocalImage: true, RichTextViewer: true } } });
}

beforeEach(() => {
  setActivePinia(createPinia());
  h.presented = ref({ kind: "npc", id: "mira", at: "t1" });
  h.npc = ref(npcRow("party"));
  h.board = ref(undefined);
});

describe("the Table screen's presentation", () => {
  it("shows what the whole party may see, when the campaign sends it here", () => {
    expect(mountIt(true).get("[data-testid='table-presented-name']").text()).toBe("Mira Vance");
  });

  // Bug: the setting was ignored and every presentation went on the room's TV.
  it("shows nothing while the setting is off", () => {
    expect(mountIt(false).find("[data-testid='table-presented']").exists()).toBe(false);
  });

  // Bug: the room read a person only some of the players had met.
  it("shows nothing for a person only some of the party have", () => {
    h.npc = ref(npcRow("members"));
    expect(mountIt(true).find("[data-testid='table-presented']").exists()).toBe(false);
  });

  // Bug: the card stayed on the TV after the DM stopped.
  it("goes away when the DM stops", () => {
    h.presented = ref(null);
    expect(mountIt(true).find("[data-testid='table-presented']").exists()).toBe(false);
  });

  it("shows a notice board once it is shown to the party", () => {
    h.presented = ref({ kind: "noticeBoard", id: "b1", at: "t1" });
    h.board = ref({ is_revealed: true, name: "The Gilded Wall" });
    expect(mountIt(true).get("[data-testid='table-presented-name']").text()).toBe("The Gilded Wall");
  });
});
