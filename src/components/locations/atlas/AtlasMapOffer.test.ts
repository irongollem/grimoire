import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasBetaPill from "./AtlasBetaPill.vue";
import AtlasMapOffer from "./AtlasMapOffer.vue";

type Props = InstanceType<typeof AtlasMapOffer>["$props"];
const mountOffer = (over: Partial<Props> = {}) =>
  mount(AtlasMapOffer, { props: { form: "pinned", name: "Ashmouth", hostName: "Redbrook", ...over } });
const buttons = (over: Partial<Props>) =>
  mountOffer(over)
    .findAllComponents(AppButton)
    .filter((b) => !b.element.closest('[aria-label="Close"]') && b.props("label") && b.props("label") !== "Beta")
    .map((b) => [b.props("label"), b.props("variant")]);

describe("AtlasMapOffer", () => {
  it.each([
    // Frames 07, 08 and 09 of #1460: the words of each.
    ["pinned", "Ashmouth has no map of its own. This is Redbrook's."],
    ["unpinned", "Ashmouth is not on Redbrook's map yet. Click where it stands."],
    ["standin", "A stand-in until you add your own map"],
  ] as const)("%s says so", (form, text) => {
    expect(mountOffer({ form }).text()).toContain(text);
  });

  it.each([
    ["a tavern", {}, [["Bring a map", "primary"]]],
    // Bug: no way into Mapwright from a bare town.
    ["a town", { offersRoll: true }, [["Roll a map", "primary"], ["Bring a map", "outline"]]],
    ["a site", { isSite: true }, [["Draw one", "primary"], ["Bring a map", "outline"], ["Blank grid", "outline"]]],
    // Bug: a battle map with no way to its editor or back into the Atlas.
    ["a battle map", { isBattleMap: true }, [["Edit battle map", "primary"], ["Show it in the Atlas", "outline"], ["Bring a map", "outline"]]],
    ["a district of a rolled town", { offersRoll: true, windowHostName: "Harmere" }, [["Show this part of Harmere's map", "primary"], ["Roll a map", "outline"], ["Bring a map", "outline"]]],
    ["a pinned place", { canMove: true }, [["Bring a map", "primary"], ["Move the pin", "outline"]]],
  ])("offers %s its ways to a map", (_name, over, expected) => {
    expect(buttons(over)).toEqual(expected);
  });

  it("offers Skip only before the place is pinned, and closes by ✕ except on the stand-in", () => {
    expect(buttons({ form: "unpinned" }).map(([label]) => label)).toEqual(["Skip", "Bring a map"]);
    expect(mountOffer({ form: "standin" }).find('button[aria-label="Close"]').exists()).toBe(false);
    expect(mountOffer({ form: "pinned" }).find('button[aria-label="Close"]').exists()).toBe(true);
  });

  it("puts the Beta pill beside Roll a map, not inside it", () => {
    const w = mountOffer({ offersRoll: true });
    const pill = w.findComponent(AtlasBetaPill);
    expect(pill.exists()).toBe(true);
    expect(pill.element.closest("button")).toBeNull();
    expect(mountOffer({}).findComponent(AtlasBetaPill).exists()).toBe(false);
  });

  it("hands up the file chosen in the dialog, and nothing when none is", async () => {
    const w = mountOffer();
    const input = w.get('input[type="file"]');
    await input.trigger("change");
    expect(w.emitted("file")).toBeUndefined();
    const file = new File(["x"], "a.png", { type: "image/png" });
    Object.defineProperty(input.element, "files", { value: [file] });
    await input.trigger("change");
    expect(w.emitted("file")).toEqual([[file]]);
  });
});
