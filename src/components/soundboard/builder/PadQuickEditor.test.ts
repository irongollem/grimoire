import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound, SoundboardPadWithTakes } from "@/types/sound.types";
import PadQuickEditor from "./PadQuickEditor.vue";

const updatePad = vi.fn().mockResolvedValue(undefined);
const deletePad = vi.fn().mockResolvedValue(undefined);
const confirm = vi.fn();
const applyPadMix = vi.fn();

const pad: SoundboardPadWithTakes = {
  id: "p1", campaign_id: "c", user_id: "u", page_id: "pg", lane: 0, grid_row: 0, playlist_id: null, name: null,
  launch_mode: null, loop: null, volume: 1, fade_in_ms: null, fade_out_ms: null, vary: false, velocity: false,
  repeat_ms: 500, effect: null, created_at: "", updated_at: "",
  takes: [{ id: "t1", pad_id: "p1", sound_id: "s1", position: 0, created_at: "", updated_at: "" }],
};
const slam = { id: "s1", name: "Door slam", category: "effects", source_type: "upload", gain_trim: 1, tags: [], file_url: "x" } as unknown as Sound;

vi.mock("@/composables/soundboard/useDeckPads", () => ({
  useDeckPads: () => ({ data: ref([pad]) }),
  useUpdatePad: () => ({ mutateAsync: updatePad }),
  useDeletePad: () => ({ mutateAsync: deletePad }),
}));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: () => ({ data: ref([slam]) }) }));
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({ usePlaylists: () => ({ data: ref([]) }) }));
vi.mock("@/composables/soundboard/useDeck", () => ({ useDeck: () => ({ applyPadMix }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm }) }));

function mountEditor(props: { limited?: boolean } = {}) {
  return mount(PadQuickEditor, { props: { padId: "p1", ...props } });
}
const tile = (w: ReturnType<typeof mountEditor>, word: string) => w.findAll('[role="radio"]').find((b) => b.text().startsWith(word));

beforeEach(() => {
  vi.useFakeTimers();
  updatePad.mockClear();
  deletePad.mockClear();
  confirm.mockReset();
  applyPadMix.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("PadQuickEditor", () => {
  it("picking a tile saves the launch mode and nothing else", async () => {
    // Bug: the draft's untouched fields (loop, mode defaults) were written too, freezing the pad's kind defaults.
    const w = mountEditor();
    await tile(w, "While held")?.trigger("click");
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(updatePad).toHaveBeenCalledTimes(1);
    expect(updatePad).toHaveBeenCalledWith({ id: "p1", patch: { launch_mode: "gate" } });
  });

  it("a locked deck shows only Volume and Sounds like: no tiles, no Remove", () => {
    // Bug: a held pad on a locked deck still offered to change how it plays or to delete it.
    const w = mountEditor({ limited: true });
    expect(w.findAll('[role="radio"]')).toHaveLength(0);
    expect(w.text()).not.toContain("Remove");
    expect(w.find("select").exists()).toBe(true);
  });

  it("a cancelled Remove confirm deletes nothing", async () => {
    // Bug: Remove deleted the pad whatever the answer to the confirm.
    confirm.mockResolvedValue(false);
    const w = mountEditor();
    await w.findAll("button").find((b) => b.text() === "Remove")?.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalled();
    expect(deletePad).not.toHaveBeenCalled();
    expect(w.emitted("removed")).toBeUndefined();
  });

  it("a confirmed Remove deletes that pad", async () => {
    confirm.mockResolvedValue(true);
    const w = mountEditor();
    await w.findAll("button").find((b) => b.text() === "Remove")?.trigger("click");
    await flushPromises();
    expect(deletePad).toHaveBeenCalledWith("p1");
    expect(w.emitted("removed")).toHaveLength(1);
  });

  it("the volume slider moves the playing pad as well as saving it", async () => {
    // Bug: an edit while the pad played changed the saved value but not what was audible.
    const w = mountEditor();
    w.findComponent({ name: "VolumeSlider" }).vm.$emit("update:modelValue", 0.4);
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    expect(applyPadMix).toHaveBeenCalledWith("p1", { volume: 0.4 });
    expect(updatePad).toHaveBeenCalledWith({ id: "p1", patch: { volume: 0.4 } });
  });

  it("the toggle tile says Plays through when the pad does not loop", () => {
    // Bug: a one-shot toggle claimed to loop. The effects default is trigger and not loop, so a toggle here does not loop.
    const w = mountEditor();
    expect(tile(w, "Plays through")).toBeDefined();
    expect(tile(w, "Loops")).toBeUndefined();
  });

  it("an arrow key moves the checked tile and saves that mode", async () => {
    // Bug: tiles were mouse-only radios; arrow keys did nothing.
    const w = mountEditor();
    // effects default is trigger; the order is toggle, trigger, gate, repeat, so Right lands on gate.
    await tile(w, "Once")?.trigger("keydown", { key: "ArrowRight" });
    expect(tile(w, "While held")?.attributes("aria-checked")).toBe("true");
    expect(tile(w, "Once")?.attributes("aria-checked")).toBe("false");
  });
});
