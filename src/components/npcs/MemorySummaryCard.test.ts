import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import MemorySummaryCard from "./MemorySummaryCard.vue";

const SUMMARY = { id: "s1", body: "Mara trusts the party.", covers_until: "2026-12-01T00:00:00Z" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function card(props: Partial<{ summary: typeof SUMMARY | null; editable: boolean }> = {}, save = vi.fn().mockResolvedValue(undefined)) {
  const w = mount(MemorySummaryCard, { props: { summary: SUMMARY, name: "Mara", editable: true, save, ...props } });
  return { w, save };
}

describe("MemorySummaryCard", () => {
  // Bug caught: every keystroke written (no debounce), or the edit never written at all.
  it("saves the edited words once after typing stops", async () => {
    const { w, save } = card();
    const field = w.get('[data-testid="memory-summary-body"]');
    await field.setValue("Mara trusts the party");
    await field.setValue("Mara trusts the party, mostly.");
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(save).toHaveBeenCalledExactlyOnceWith("Mara trusts the party, mostly.");
  });

  // Bug caught: a cleared box saved as an empty summary, which the database refuses on every pause in typing.
  it("does not save a blank summary and says why", async () => {
    const { w, save } = card();
    await w.get('[data-testid="memory-summary-body"]').setValue("   ");
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).not.toHaveBeenCalled();
    expect(w.text()).toContain("A summary cannot be empty");
  });

  // Bug caught: a player reading their party member's summary being given an editor (the DM alone may update the row).
  it("is read-only when not editable", async () => {
    const { w, save } = card({ editable: false });
    expect(w.find('[data-testid="memory-summary-body"]').exists()).toBe(false);
    expect(w.get('[data-testid="memory-summary-text"]').text()).toBe("Mara trusts the party.");
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).not.toHaveBeenCalled();
  });

  // Bug caught: an editor shown with no row behind it.
  it("with no summary yet, only explains", async () => {
    const { w } = card({ summary: null });
    expect(w.get('[data-testid="memory-summary-empty"]').text()).toContain("once they have lived through enough");
    expect(w.find('[data-testid="memory-summary-body"]').exists()).toBe(false);
  });

  // Bug caught: a fold's rewrite never reaching a DM who is not typing; and a rewrite clobbering text mid-edit.
  it("takes a rewritten summary when idle, and keeps the DM's words when mid-edit", async () => {
    const { w } = card();
    await w.setProps({ summary: { ...SUMMARY, body: "Rewritten by the fold." } });
    await flushPromises();
    expect((w.get('[data-testid="memory-summary-body"]').element as HTMLTextAreaElement).value).toBe("Rewritten by the fold.");

    await w.get('[data-testid="memory-summary-body"]').setValue("My own edit");
    await w.setProps({ summary: { ...SUMMARY, body: "Another rewrite." } });
    await flushPromises();
    expect((w.get('[data-testid="memory-summary-body"]').element as HTMLTextAreaElement).value).toBe("My own edit");
  });
});
