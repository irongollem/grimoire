// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AtlasNewPlaceSlip from "./AtlasNewPlaceSlip.vue";

const base = { parentName: "Redbrook", pinned: true, startType: "building" as const };
const press = (w: ReturnType<typeof mount>, label: string) => w.findAll("button").find((b) => b.text() === label)!.trigger("click");

describe("AtlasNewPlaceSlip", () => {
  // Bug: a blank name written as a place; a name saved with its padding; the preset type ignored.
  it("creates with the trimmed name and the preset type, and not with a blank name", async () => {
    const w = mount(AtlasNewPlaceSlip, { props: { ...base, step: "name" } });
    await w.get("form").trigger("submit");
    expect(w.emitted("create")).toBeUndefined();
    await w.get("input").setValue("  Tanner's yard ");
    await w.get("form").trigger("submit");
    expect(w.emitted("create")).toEqual([["Tanner's yard", "building"]]);
  });

  // Bug: the type picker not read (always the preset).
  it("creates with the type the DM picked", async () => {
    const w = mount(AtlasNewPlaceSlip, { props: { ...base, step: "name" } });
    await w.get("input").setValue("Salt store");
    await w.get("select").setValue("store");
    await w.get("form").trigger("submit");
    expect(w.emitted("create")![0]).toEqual(["Salt store", "store"]);
  });

  // Bug: the slip claiming a spot ("here") for a place made with no pin.
  it("says where it stands only when a spot was picked", () => {
    expect(mount(AtlasNewPlaceSlip, { props: { ...base, step: "name" } }).text()).toContain("New place inside Redbrook, here");
    expect(mount(AtlasNewPlaceSlip, { props: { ...base, pinned: false, step: "name" } }).text()).not.toContain("here");
  });

  // Bug: No pin / Full form / ✕ wired to one another.
  it("keeps No pin, Full form and Cancel apart while aiming", async () => {
    const w = mount(AtlasNewPlaceSlip, { props: { ...base, step: "aim" } });
    await press(w, "No pin");
    await press(w, "Full form");
    await w.get('[aria-label="Cancel the new place"]').trigger("click");
    expect([w.emitted("skip")?.length, w.emitted("full-form")?.length, w.emitted("cancel")?.length]).toEqual([1, 1, 1]);
    expect(w.emitted("create")).toBeUndefined();
  });
});
