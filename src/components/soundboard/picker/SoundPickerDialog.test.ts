import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import SoundPickerDialog from "@/components/soundboard/picker/SoundPickerDialog.vue";
import { SOUND_KIND_ICON } from "@/lib/audio/soundKinds";
import type { SoundPickerRow } from "@/lib/audio/soundPickerRows";
import type { Sound } from "@/types/sound.types";

const audition = vi.hoisted(() => ({ reason: null as string | null, stop: vi.fn(), toggle: vi.fn() }));
vi.mock("@/composables/soundboard/useSoundAudition", async () => {
  const { ref } = await import("vue");
  return {
    useSoundAudition: () => ({
      playingKey: ref(null),
      loadingKey: ref(null),
      playingName: ref(null),
      blockedReason: () => audition.reason,
      stop: audition.stop,
      toggle: audition.toggle,
    }),
  };
});

const row = (key: string): SoundPickerRow => ({
  key,
  title: key,
  detail: "ambient sound",
  icon: SOUND_KIND_ICON.ambience,
  sources: [{ kind: "sound", sound: { id: key } as Sound }],
});

const mountDialog = (rows: SoundPickerRow[], currentKey: string | null = null) =>
  mount(SoundPickerDialog, {
    props: { open: true, title: "Choose", hint: "Hint", rows, currentKey, searchPlaceholder: "Search" },
    global: { stubs: { teleport: true } },
  });
const rowsOf = (wrapper: ReturnType<typeof mountDialog>) => wrapper.findAll('[data-testid^="sound-picker-row-"]');

afterEach(() => {
  audition.reason = null;
  vi.clearAllMocks();
});

describe("SoundPickerDialog", () => {
  // Bug: the preview keeps playing after the dialog is gone from view.
  it("stops the preview when it closes", async () => {
    const wrapper = mountDialog([row("a")]);
    await wrapper.setProps({ open: false });
    expect(audition.stop).toHaveBeenCalled();
  });

  // Bug: the choice in use is lost below the 100-row cap.
  it("puts the choice in use first and draws at most 100 rows", () => {
    const wrapper = mountDialog(Array.from({ length: 130 }, (_, i) => row(`r${i}`)), "r129");
    expect(rowsOf(wrapper)).toHaveLength(100);
    expect(rowsOf(wrapper)[0].attributes("data-testid")).toBe("sound-picker-row-r129");
    expect(wrapper.text()).toContain("Showing 100 of 130");
  });

  // Bug: reopening the dialog still filters by the last search, hiding choices.
  it("starts with a clear search each time it opens", async () => {
    const wrapper = mountDialog([row("cave"), row("inn")]);
    await wrapper.find('input[type="search"]').setValue("cav");
    expect(rowsOf(wrapper)).toHaveLength(1);
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    expect(rowsOf(wrapper)).toHaveLength(2);
    expect(wrapper.emitted("update:search")?.at(-1)).toEqual([""]);
  });

  // Bug: a Listen button that can never play anything, with no word why.
  it("shows the reason in place of Listen", () => {
    audition.reason = "Spotify tracks play from the deck";
    const wrapper = mountDialog([row("a")]);
    expect(wrapper.find('[data-testid="sound-picker-listen"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("Spotify tracks play from the deck");
  });

  // Bug: the dialog opens with the panel focused, so a keyboard user must tab to the search box.
  it("marks the search box to take focus when the dialog opens", () => {
    expect(mountDialog([row("a")]).find("input[type=search]").attributes("autofocus")).toBeDefined();
  });
});
