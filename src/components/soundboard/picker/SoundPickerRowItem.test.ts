import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import SoundPickerRowItem from "@/components/soundboard/picker/SoundPickerRowItem.vue";

const mountRow = (props: Record<string, unknown> = {}) =>
  mount(SoundPickerRowItem, { props: { title: "Tavern", detail: "Scene: Tavern", listenable: true, ...props } });
const listen = (w: ReturnType<typeof mountRow>) => w.find('[data-testid="sound-picker-listen"]');

describe("SoundPickerRowItem", () => {
  // Bug: a loading button is inert, so a second press cannot cancel a slow load.
  it("keeps Listen pressable while loading, so a second press cancels", async () => {
    const wrapper = mountRow({ loading: true });
    expect(listen(wrapper).attributes("disabled")).toBeUndefined();
    await listen(wrapper).trigger("click");
    expect(wrapper.emitted("listen")).toHaveLength(1);
  });

  // Bug: a screen reader hears a list of identical "Listen" and "Use this" buttons.
  it("names each button with the row's title", () => {
    const wrapper = mountRow();
    expect(listen(wrapper).attributes("aria-label")).toBe("Listen to Tavern");
    expect(wrapper.find('[data-testid="sound-picker-use"]').attributes("aria-label")).toBe("Use Tavern");
    expect(mountRow({ playing: true }).find('[data-testid="sound-picker-listen"]').attributes("aria-label")).toBe("Stop Tavern");
    expect(mountRow({ loading: true }).find('[data-testid="sound-picker-listen"]').attributes("aria-label")).toBe("Cancel listening to Tavern");
  });
});
