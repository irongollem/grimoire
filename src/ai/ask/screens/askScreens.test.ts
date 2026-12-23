import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { AskProposal } from "@edge-shared/agent/askContract";
import { useAskPrefillStore } from "@/stores/ui/askPrefill";
import useQuestDesignerAskScreen from "./questDesignerAskScreen";
import useMapStyleAskScreen from "./mapStyleAskScreen";
import useComplicationAskScreen from "./complicationAskScreen";

/** The places the styler reads: `rolled` holds a town recipe. */
vi.mock("@/composables/locations/useLocations", () => ({
  useFetchLocation: () => async (id: string) => ({ map_recipe: id === "rolled" ? { maker: "town" } : null }),
}));
vi.mock("@/mapwright/public/placeRecipe", () => ({ parseMapRecipe: (raw: unknown) => raw }));

const proposal = (generator: string, over: Partial<AskProposal> = {}): AskProposal => ({
  proposalId: "p1", generator, concept: "  a heist in the mint  ", inputs: {}, ...over,
});

describe("ask screens", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: the Quest Designer opened empty, so the DM had to say it all again.
  it("the Quest Designer opens on /quests/new with the description waiting for it", () => {
    expect(useQuestDesignerAskScreen().route(proposal("quest_designer"))).toBe("/quests/new");
    expect(useAskPrefillStore().take("quest_designer")).toBe("a heist in the mint");
  });

  // Bug caught: the styler was opened for a place the model named wrongly, e.g. a quest id, and led to a 404 editor.
  it("the map styler goes to the target place's editor, and to the Cartographer when no place is named", async () => {
    const target = { type: "location" as const, id: "loc1", name: "The Mint" };
    expect(await useMapStyleAskScreen().route(proposal("map_style", { target }))).toBe("/locations/loc1/map");
    expect(useAskPrefillStore().take("map_style")).toBe("a heist in the mint");
    expect(await useMapStyleAskScreen().route(proposal("map_style", { target: { type: "npc", id: "n1", name: "Mara" } }))).toBe("/cartographer");
    expect(useAskPrefillStore().take("map_style")).toBeNull();
  });

  // Bug caught: Ask opened the Cartographer on a rolled town, which has no drawing to style.
  it("a place with a rolled map goes to its roll screen with the paint choice asked for, and no Cartographer preset", async () => {
    const target = { type: "location" as const, id: "rolled", name: "Harmere" };
    expect(await useMapStyleAskScreen().route(proposal("map_style", { target, inputs: { preset: "woodcut" } }))).toBe(
      "/locations/rolled/generate?paint=1",
    );
    expect(useAskPrefillStore().takeOffer("map_style")).toEqual({ text: "a heist in the mint", inputs: {} });
  });

  // Bug caught: the preset the DM named was dropped on the way to the picker.
  it("hands the named preset and mode over with the wording, and nothing when none was named", async () => {
    const loc = { type: "location" as const, id: "loc1", name: "The Mint" };
    await useMapStyleAskScreen().route(proposal("map_style", { target: loc, inputs: { preset: "woodcut" } }));
    expect(useAskPrefillStore().takeOffer("map_style")?.inputs).toEqual({ preset: "woodcut" });
    await useMapStyleAskScreen().route(proposal("map_style", { target: loc }));
    expect(useAskPrefillStore().takeOffer("map_style")?.inputs).toEqual({});
    const enc = { type: "encounter" as const, id: "e1", name: "Bridge" };
    useComplicationAskScreen().route(proposal("complication", { target: enc, inputs: { mode: "reinforcements" } }));
    expect(useAskPrefillStore().takeOffer("complication")?.inputs).toEqual({ mode: "reinforcements" });
  });

  // Bug caught: a complication was aimed at a record that is not a fight.
  it("the complication goes to the fight's Play screen, and to the encounters list when no fight is named", () => {
    const target = { type: "encounter" as const, id: "e1", name: "Bridge ambush" };
    expect(useComplicationAskScreen().route(proposal("complication", { target }))).toBe("/encounters/e1/run");
    expect(useAskPrefillStore().take("complication")).toBe("a heist in the mint");
    expect(useComplicationAskScreen().route(proposal("complication", { target: { type: "quest", id: "q1", name: "Q" } }))).toBe("/encounters");
    expect(useComplicationAskScreen().route(proposal("complication"))).toBe("/encounters");
    expect(useAskPrefillStore().take("complication")).toBeNull();
  });
});
