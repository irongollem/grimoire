import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import ThemePickerDialog from "@/components/soundboard/picker/ThemePickerDialog.vue";
import type { AudioSlot } from "@/lib/audio/audioThemes";
import type { Sound, SoundboardPlaylist } from "@/types/sound.types";

const playlists = ref<SoundboardPlaylist[] | undefined>([]);
const sounds = ref<Sound[] | undefined>([]);
const enabled: (() => boolean)[] = [];
const query = <T,>(data: T) => (when: () => boolean) => {
  enabled.push(when);
  return { data, isLoading: ref(false), isError: ref(false) };
};
vi.mock("@/composables/soundboard/useSoundboardPlaylists", () => ({
  usePlaylists: (when: () => boolean) => query(playlists)(when),
}));
vi.mock("@/composables/soundboard/useSounds", () => ({ useSounds: (when: () => boolean) => query(sounds)(when) }));
vi.mock("@/composables/soundboard/useSoundAudition", async () => {
  const vue = await import("vue");
  return {
    useSoundAudition: () => ({
      playingKey: vue.ref(null),
      loadingKey: vue.ref(null),
      playingName: vue.ref(null),
      blockedReason: () => null,
      stop: vi.fn(),
      toggle: vi.fn(),
    }),
  };
});

function mountPicker(slot: AudioSlot = "ambient", modelValue: string | null = null, open = true) {
  return mount(ThemePickerDialog, {
    props: { open, slot, modelValue, title: "Ambience", blankTitle: "Inherit", blankDetail: "From the parent" },
    global: { stubs: { teleport: true } },
  });
}
type Picker = ReturnType<typeof mountPicker>;
const part = (wrapper: Picker, id: string) => wrapper.find(`[data-testid="${id}"]`);
const use = (wrapper: Picker, id: string) => part(wrapper, id).find('[data-testid="sound-picker-use"]').trigger("click");
const type = async (wrapper: Picker, text: string) => {
  await wrapper.find('input[type="search"]').setValue(text);
  await flushPromises();
};

beforeEach(() => {
  enabled.length = 0;
  playlists.value = [{ id: "p", name: "Deep Cave", playlist_type: "ambient", tags: ["Dungeon"] } as SoundboardPlaylist];
});

describe("ThemePickerDialog", () => {
  // Bug: every closed field on a form loads the whole soundboard.
  it("asks for nothing while closed", () => {
    mountPicker("ambient", null, false);
    expect(enabled.map((when) => when())).toEqual([false, false]);
  });

  // Bug: a music field offers Silence, which no encounter treats as anything.
  it("offers silence for ambience only", async () => {
    expect(part(mountPicker("music"), "theme-silence").exists()).toBe(false);
    const wrapper = mountPicker("ambient");
    await use(wrapper, "theme-silence");
    expect(wrapper.emitted("update:modelValue")).toEqual([["silence"]]);
  });

  // Bug: the row's key is saved instead of the label as the DM spelled it; blank saves "".
  it("emits the label as spelled, and null for the blank choice", async () => {
    const wrapper = mountPicker();
    await use(wrapper, "sound-picker-row-dungeon");
    const blank = mountPicker("ambient", "Dungeon");
    await use(blank, "theme-blank");
    expect(wrapper.emitted("update:modelValue")).toEqual([["Dungeon"]]);
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(blank.emitted("update:modelValue")).toEqual([[null]]);
  });

  // Bug: the same label is added a second time in another case, or "silence" as a plain label.
  it.each([" DUNGEON ", "Silence", "   "])("offers no new label for %j", async (typed) => {
    const wrapper = mountPicker();
    await type(wrapper, typed);
    expect(part(wrapper, "theme-new").exists()).toBe(false);
  });

  // Bug: a place cannot be labelled before its scene exists.
  it("takes a label nothing is tagged with yet", async () => {
    const wrapper = mountPicker();
    await type(wrapper, " crypt ");
    await use(wrapper, "theme-new");
    expect(wrapper.emitted("update:modelValue")).toEqual([["crypt"]]);
  });

  // Bug: "dark  cave" is stored with two spaces and never matches the playlist tagged "dark cave" by eye.
  it("collapses runs of spaces in a new label", async () => {
    const wrapper = mountPicker();
    await type(wrapper, "dark   cave");
    await use(wrapper, "theme-new");
    expect(wrapper.emitted("update:modelValue")).toEqual([["dark cave"]]);
  });

  // Bug: a saved label with nothing behind it vanishes from the picker, or an answered one is called unused.
  it("shows a saved label that plays nothing, and not one that does", () => {
    expect(part(mountPicker("ambient", "swamp"), "theme-unmatched").text()).toContain("swamp");
    expect(part(mountPicker("ambient", "dungeon"), "theme-unmatched").exists()).toBe(false);
  });
});
