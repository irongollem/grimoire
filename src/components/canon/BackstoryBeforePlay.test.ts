import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PartyMember } from "@/types/party.types";

const mocks = vi.hoisted(() => ({ save: vi.fn(), updateMember: vi.fn(), refetch: vi.fn() }));
// Hoisted refs stand in for the query: `loaded` is the first-load state, `opening` its data.
const state = vi.hoisted(() => ({ opening: { value: null as string | null }, loaded: { value: false }, failed: { value: false } }));
vi.mock("@/composables/party/usePartyMemberBackstory", async () => {
  const { ref: vueRef } = await import("vue");
  state.opening = vueRef<string | null>(null);
  state.loaded = vueRef(false);
  state.failed = vueRef(false);
  return {
    useBackstoryOpening: () => ({ data: state.opening, isSuccess: state.loaded, isError: state.failed, refetch: mocks.refetch }),
    useSaveBackstoryOpening: () => ({ mutateAsync: mocks.save }),
  };
});
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: mocks.updateMember }) }));

import BackstoryBeforePlay from "./BackstoryBeforePlay.vue";

const member = { id: "m1", name: "Tansy", player_description: "the public about" } as unknown as PartyMember;
const Editor = { name: "RichTextEditor", props: ["modelValue"], emits: ["update:modelValue"], template: "<div data-testid='editor' />" };
const Viewer = { name: "RichTextViewer", props: ["content"], template: "<div data-testid='viewer'>{{ content }}</div>" };
const mountIt = (editable: boolean) =>
  mount(BackstoryBeforePlay, { props: { member, editable }, global: { stubs: { RichTextEditor: Editor, RichTextViewer: Viewer } } });

describe("BackstoryBeforePlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.save.mockReset();
    mocks.save.mockResolvedValue(undefined);
    mocks.updateMember.mockReset();
    state.opening.value = null;
    state.loaded.value = false;
    state.failed.value = false;
    mocks.refetch.mockReset();
  });

  // Bug caught: the edit saved onto party_members.player_description (the public About), so the private opening
  // stayed empty and the About was overwritten with it.
  it("saves an edit to the backstory opening and never touches the party member row", async () => {
    state.opening.value = "old";
    state.loaded.value = true;
    const w = mountIt(true);
    w.findComponent({ name: "RichTextEditor" }).vm.$emit("update:modelValue", "new text");
    await vi.advanceTimersByTimeAsync(11_000);
    expect(mocks.save).toHaveBeenCalledWith({ partyMemberId: "m1", opening: "new text" });
    expect(mocks.updateMember).not.toHaveBeenCalled();
  });

  // Bug caught: the editor opened on the About text, or on an empty draft, instead of the loaded opening.
  it("shows the loaded opening, not the member's About, to a reader", () => {
    state.opening.value = "the private opening";
    state.loaded.value = true;
    const w = mountIt(false);
    expect(w.find("[data-testid='viewer']").text()).toBe("the private opening");
  });

  // Bug caught: an autosave firing from an empty draft before the opening arrived, replacing a written opening with nothing.
  it("writes nothing, and offers no editor, until the opening has loaded", async () => {
    const w = mountIt(true);
    expect(w.findComponent({ name: "RichTextEditor" }).exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  // Bug caught: a failed read left a bare heading, with no editor, no message and no way to try again.
  it("says a failed read and offers to try again, without an editor to save over the opening", async () => {
    state.failed.value = true;
    const w = mountIt(true);
    expect(w.find("[data-testid='before-play-error']").exists()).toBe(true);
    expect(w.findComponent({ name: "RichTextEditor" }).exists()).toBe(false);
    await w.find("[data-testid='before-play-error'] button").trigger("click");
    expect(mocks.refetch).toHaveBeenCalled();
  });

  // Bug caught: a reader told "They have not written anything yet" about an opening that merely failed to load.
  it("does not call a failed read an empty story", () => {
    state.failed.value = true;
    expect(mountIt(false).text()).not.toContain("not written anything");
  });

  // Bug caught: the draft staying on its pre-load value, so the first edit after loading saved over the opening.
  it("starts the draft from the opening that arrives after mount", async () => {
    const w = mountIt(true);
    state.opening.value = "arrived later";
    state.loaded.value = true;
    await vi.advanceTimersByTimeAsync(0);
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "RichTextEditor" }).props("modelValue")).toBe("arrived later");
    await vi.advanceTimersByTimeAsync(11_000);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  // Bug caught: a read-only view still drawing an editor.
  it("draws no editor when not editable", () => {
    state.loaded.value = true;
    expect(mountIt(false).findComponent({ name: "RichTextEditor" }).exists()).toBe(false);
  });
});
