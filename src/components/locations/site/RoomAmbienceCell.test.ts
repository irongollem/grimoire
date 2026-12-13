import { describe, it, expect } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import RoomAmbienceCell from "./RoomAmbienceCell.vue";
import ThemePickerDialog from "@/components/soundboard/picker/ThemePickerDialog.vue";
import type { ResolvedAmbience } from "@/lib/locations/ambience";

/**
 * The Ambience column's per-row cell (#868, frame "14 Room audio"). Covers
 * the four resolved states the frame's rows show, and that picking always
 * writes *this* location's own `audio_theme` — never the ancestor the
 * resolved value came from.
 */

function resolved(over: Partial<ResolvedAmbience>): ResolvedAmbience {
  return { theme: null, from: null, kind: "none", ...over };
}

const site = { id: "site-1", parent_id: null, audio_theme: "dungeon-wet", name: "Site" };
const room = { id: "room-1", parent_id: "site-1", audio_theme: "shrine-choral", name: "Reliquary" };

function cell(ownTheme: string | null, over: Partial<ResolvedAmbience>) {
  return mount(RoomAmbienceCell, {
    props: { locationId: "room-1", ownTheme, resolved: resolved(over), blankDetail: "Now: dungeon-wet, from Site" },
    global: { stubs: { ThemePickerDialog: true } },
  });
}

const inheriting = () => cell(null, { theme: "dungeon-wet", from: site, kind: "inherited" });
const owning = () => cell("shrine-choral", { theme: "shrine-choral", from: room, kind: "own" });

async function open(wrapper: ReturnType<typeof cell>) {
  await wrapper.find("button").trigger("click");
  await flushPromises();
  return wrapper.getComponent(ThemePickerDialog);
}

describe("RoomAmbienceCell", () => {
  it("renders an inherited theme with a Set… affordance", () => {
    const wrapper = inheriting();
    expect(wrapper.text()).toContain("Inherits ·");
    expect(wrapper.text()).toContain("dungeon-wet");
    expect(wrapper.text()).toContain("Set…");
  });

  it("renders an own theme as a chip with no Set… button", () => {
    const wrapper = owning();
    expect(wrapper.text()).toContain("Own theme →");
    expect(wrapper.text()).toContain("shrine-choral");
    expect(wrapper.text()).not.toContain("Set…");
  });

  it("renders a room's own silence as deliberate", () => {
    const wrapper = cell("silence", { from: { ...room, audio_theme: "silence" }, kind: "silence" });
    expect(wrapper.text()).toContain("Deliberately silent →");
    expect(wrapper.text()).toContain("silence");
  });

  it("renders an inherited silence as an inheritance, not a declaration", () => {
    const wrapper = cell(null, { from: { ...site, audio_theme: "silence" }, kind: "silence-inherited" });
    expect(wrapper.text()).toContain("Inherits ·");
    expect(wrapper.text()).toContain("silence");
    expect(wrapper.text()).not.toContain("Deliberately silent");
    // The affordance must agree with the caption: nothing is declared here,
    // so the row offers Set…, not the pencil an owned value gets.
    expect(wrapper.text()).toContain("Set…");
  });

  it("renders none with no chip", () => {
    const wrapper = cell(null, {});
    expect(wrapper.text()).toContain("No ambience");
    expect(wrapper.text()).toContain("Set…");
  });

  it("mounts no picker until asked, then opens it on this room's own value", async () => {
    // Bug: every row mounting a dialog reads the whole soundboard per room; or the picker shows the inherited theme as set.
    const wrapper = inheriting();
    expect(wrapper.findComponent(ThemePickerDialog).exists()).toBe(false);
    const picker = await open(wrapper);
    expect(picker.props("open")).toBe(true);
    expect(picker.props("modelValue")).toBeNull();
  });

  it("saves a pick on this room, not on the ancestor it inherits from", async () => {
    const wrapper = inheriting();
    (await open(wrapper)).vm.$emit("update:modelValue", "shrine-choral");
    expect(wrapper.emitted("save")).toEqual([["room-1", "shrine-choral"]]);
  });

  it("saves the blank choice as null, so the room inherits again", async () => {
    const wrapper = owning();
    (await open(wrapper)).vm.$emit("update:modelValue", null);
    expect(wrapper.emitted("save")).toEqual([["room-1", null]]);
  });

  it("writes nothing when the value already set is picked again", async () => {
    // Bug: a write and a campaign-wide refetch for choosing what was already there.
    const wrapper = owning();
    (await open(wrapper)).vm.$emit("update:modelValue", "shrine-choral");
    expect(wrapper.emitted("save")).toBeUndefined();
  });

  it("closes the picker when it asks to", async () => {
    const wrapper = owning();
    const picker = await open(wrapper);
    picker.vm.$emit("close");
    await flushPromises();
    expect(picker.props("open")).toBe(false);
  });

  // Bug: after a pick turns "Set…" into the pencil, focus is dropped to the page and a keyboard user loses their place.
  it("moves focus to the edit control that replaces Set… after a pick", async () => {
    const wrapper = mount(RoomAmbienceCell, {
      attachTo: document.body,
      props: { locationId: "room-1", ownTheme: null, resolved: resolved({ theme: "dungeon-wet", from: site, kind: "inherited" }), blankDetail: "x" },
      global: { stubs: { ThemePickerDialog: true } },
    });
    const picker = await open(wrapper);
    picker.vm.$emit("update:modelValue", "shrine-choral");
    picker.vm.$emit("close");
    await wrapper.setProps({ ownTheme: "shrine-choral", resolved: resolved({ theme: "shrine-choral", from: room, kind: "own" }) });
    await flushPromises();
    expect(wrapper.find("button").attributes("aria-label")).toBe("Edit ambience");
    expect(document.activeElement).toBe(wrapper.find("button").element);
    wrapper.unmount();
  });
});
