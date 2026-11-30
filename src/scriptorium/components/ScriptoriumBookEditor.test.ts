// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { computed, defineComponent, h, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ScriptoriumBookEditor from "./ScriptoriumBookEditor.vue";
import ScriptoriumBookSettings from "./ScriptoriumBookSettings.vue";
import ScriptoriumExportDialog from "./ScriptoriumExportDialog.vue";
import { useAppUiStore } from "@/stores/ui/app";
import { useScriptoriumUiStore } from "@/scriptorium/stores/ui";
import type { ScriptoriumDocument } from "@/scriptorium/types";

const mocks = await vi.hoisted(async () => {
  const { ref: vueRef } = await import("vue");
  return {
  saveNow: vi.fn(),
  hold: vi.fn(),
  focusBlock: vi.fn(),
  deleteDoc: vi.fn(),
  mark: vi.fn(),
  sweep: vi.fn(),
  confirm: vi.fn(),
  replace: vi.fn(),
  refetch: vi.fn(),
  list: vueRef<{ id: string; title: string }[]>([]),
  kind: "book" as "book" | "handout",
  campaignId: null as string | null,
  query: {} as Record<string, string>,
  };
});

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: mocks.query, params: { id: "d1" }, name: "scriptorium-edit" }),
  useRouter: () => ({ replace: mocks.replace, push: vi.fn() }),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}));
vi.mock("@/composables/useUnsavedGuard", () => ({ useUnsavedGuard: vi.fn() }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/scriptorium/composables/illuminatorSweep", () => ({ markForSweep: (...a: unknown[]) => mocks.mark(...a), sweepInBackground: () => mocks.sweep() }));
vi.mock("@/composables/campaign/useCampaigns", () => ({ useAllDmCampaigns: () => ({ data: ref([]) }) }));
vi.mock("@/stores/campaign", async () => {
  const { defineStore } = await import("pinia");
  const { ref } = await import("vue");
  return { useCampaignStore: defineStore("campaign-test", () => ({ activeCampaignId: ref<string | null>(null) })) };
});
vi.mock("@/scriptorium/composables/useScriptorium", () => ({
  useUpdateScriptoriumDocument: () => ({ mutateAsync: vi.fn() }),
  useDeleteScriptoriumDocument: () => ({ mutateAsync: mocks.deleteDoc }),
}));
vi.mock("@/scriptorium/composables/useScriptoriumChapters", () => ({
  useBookChapterList: () => ({ data: computed(() => mocks.list.value), isLoading: ref(false) }),
  useCreateChapter: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  useScriptoriumChapter: (id: { value: string }) => ({
    data: computed(() => (id.value ? { id: id.value, document_id: "d1", content: { type: "doc", content: [] }, updated_at: "1", title: "", word_count: 0, position: 0, created_at: "" } : undefined)),
  }),
}));
vi.mock("@/scriptorium/composables/useScriptoriumPdf", () => ({
  useScriptoriumPdf: () => ({ isExporting: ref(false), exportError: ref(null), progress: ref(null), exportPdf: vi.fn() }),
}));
vi.mock("@/scriptorium/composables/useBookChapterHtml", () => ({
  useBookChapterHtml: () => ({
    chapters: () => [],
    version: ref(0),
    entityRefs: ref([]),
    fullQuery: { refetch: mocks.refetch },
  }),
}));
vi.mock("@/scriptorium/composables/useBookSettings", () => ({
  useBookSettings: () => ({
    draft: { title: "Sothery", kind: mocks.kind, theme: "onednd2024", pageSize: "A4", isTwoColumn: false, showPageNumbers: false, pageNumberStart: 1, footerText: "", inkFriendly: false, campaignId: mocks.campaignId, furniture: [], isPublished: false, tags: [] },
    patch: vi.fn(),
    status: ref("saved"),
    saveError: ref(""),
    dirty: ref(false),
    saveNow: vi.fn(),
    hold: vi.fn(),
    release: vi.fn(),
  }),
}));

const Rail = defineComponent({
  props: ["chapters", "currentId", "beforeLeave", "numbering"],
  emits: ["select"],
  setup(props, { emit }) {
    return () =>
      h("div", { "data-testid": "rail" }, (props.chapters as { id: string }[]).map((c) =>
        h("button", { "data-testid": `go-${c.id}`, onClick: async () => { await props.beforeLeave(); emit("select", c.id); } }),
      ));
  },
});
/** v-show hides with an inline display:none; isVisible needs an attached tree, which these mounts are not. */
const hidden = (w: { find: (s: string) => { attributes: (n: string) => string | undefined } }) =>
  (w.find("[data-testid=kit]").attributes("style") ?? "").includes("display: none");
const Kit = defineComponent({
  setup: () => () => h("div", { "data-testid": "kit" }),
});
const Editor = defineComponent({
  props: ["chapter", "flow", "panelHidden", "pageContext"],
  emits: ["openSettings"],
  setup(_p, { expose, slots, emit }) {
    expose({ saveNow: mocks.saveNow, hold: mocks.hold, release: vi.fn(), focusBlock: mocks.focusBlock, blockIdAtCursor: () => null, dirty: false });
    return () =>
      h(
        "div",
        { "data-testid": "chapter-editor-stub", "data-flow": _p.flow ? "yes" : "no", "data-panel-hidden": String(_p.panelHidden) },
        [slots.footer?.(), h("button", { "data-testid": "panel-settings", onClick: () => emit("openSettings") })],
      );
  },
});
const Pane = defineComponent({
  props: ["reading"],
  emits: ["flow", "close", "progress", "layout"],
  setup(props, { emit, slots }) {
    return () =>
      h("div", { "data-testid": "pane", "data-reading": String(props.reading) }, [
        h("button", { "data-testid": "pane-flow", onClick: () => emit("flow", { chapterId: "c1", pages: [] }) }),
        h("button", { "data-testid": "pane-close", onClick: () => emit("close") }),
        h("button", { "data-testid": "pane-progress", onClick: () => emit("progress", { done: 4, total: 15 }) }),
        h("button", { "data-testid": "pane-laid-out", onClick: () => emit("layout", { pageCount: 1, pages: [], chapters: [], laidOutChapterIds: [], layoutMs: 1 }) }),
        slots.drawer?.(),
      ]);
  },
});
const Drawer = defineComponent({
  emits: ["goToNote"],
  setup(_p, { emit }) {
    return () => h("button", { "data-testid": "note", onClick: () => emit("goToNote", { chapterId: "c2", blockId: "b9" }) });
  },
});
const Header = defineComponent({
  props: ["focus"],
  emits: ["update:focus", "read", "export"],
  setup(props, { emit }) {
    return () =>
      h("div", [
        h("button", { "data-testid": "focus", onClick: () => emit("update:focus", !props.focus) }),
        h("button", { "data-testid": "read", onClick: () => emit("read") }),
        h("button", { "data-testid": "export", onClick: () => emit("export") }),
      ]);
  },
});

const doc = { id: "d1", title: "Sothery", kind: "book", doc_type: "custom", campaign_id: null, ai_provenance: null } as unknown as ScriptoriumDocument;

function open(forDoc: ScriptoriumDocument = doc) {
  return mount(ScriptoriumBookEditor, {
    props: { doc: forDoc },
    global: {
      stubs: {
        ChapterRail: Rail,
        BookKit: Kit,
        ScriptoriumChapterEditor: Editor,
        ScriptoriumPreviewPane: Pane,
        ScriptoriumBookHeader: Header,
        InspectNotesDrawer: Drawer,
        InspectNotesLayer: true,
        ScriptoriumBookSettings: true,
        ScriptoriumExportDialog: true,
        HandoutShareDialog: true,
        HandoutShareControl: true,
        HandoutAudienceLine: true,
        CanonHere: { props: ["kind", "id"], template: "<div data-testid='canon-here' :data-kind='kind' :data-id='id' />" },
      },
    },
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  Object.values(mocks).forEach((m) => typeof m === "function" && "mockReset" in m && m.mockReset());
  mocks.list.value = [{ id: "c1", title: "One" }, { id: "c2", title: "Two" }];
  mocks.query = {};
  mocks.kind = "book";
  mocks.campaignId = null;
  mocks.saveNow.mockResolvedValue(undefined);
  mocks.hold.mockResolvedValue(undefined);
  mocks.deleteDoc.mockResolvedValue(undefined);
  mocks.confirm.mockResolvedValue(true);
});

describe("ScriptoriumBookEditor", () => {
  it("steps the app's sidebar and top bar aside while open, and gives them back on unmount", () => {
    const wrapper = open();
    const ui = useAppUiStore();
    expect(ui.editorFocus).toBe(true);
    wrapper.unmount();
    expect(ui.editorFocus).toBe(false);
  });

  it("saves the chapter being left before the next one opens", async () => {
    const order: string[] = [];
    mocks.saveNow.mockImplementation(async () => { order.push("save"); });
    const wrapper = open();
    await flushPromises();
    mocks.replace.mockImplementation(() => { order.push("switch"); });
    await wrapper.find("[data-testid=go-c2]").trigger("click");
    await flushPromises();
    expect(order).toEqual(["save", "switch"]);
  });

  it("opens the chapter a note points at", async () => {
    const wrapper = open();
    await flushPromises();
    await wrapper.find("[data-testid=note]").trigger("click");
    await flushPromises();
    expect(mocks.saveNow).toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith({ query: { chapter: "c2" } });
  });

  // Fails on: Write mode's old gate, which handed the editor no pages until the writer switched to Split.
  it("gives the editor the open chapter's pages as soon as the layout reports them", async () => {
    const wrapper = open();
    await flushPromises();
    expect(wrapper.find("[data-testid=chapter-editor-stub]").attributes("data-flow")).toBe("no");
    await wrapper.find("[data-testid=pane-flow]").trigger("click");
    expect(wrapper.find("[data-testid=chapter-editor-stub]").attributes("data-flow")).toBe("yes");
  });

  // Fails on: Focus not hiding the chapter list, or not being remembered.
  it("Focus hides the chapter list and is remembered under its own key", async () => {
    localStorage.setItem("grimoire:scriptorium:editor-mode", "write");
    const wrapper = open();
    await flushPromises();
    expect(wrapper.find("[data-testid=rail]").exists()).toBe(true);
    await wrapper.find("[data-testid=focus]").trigger("click");
    expect(wrapper.find("[data-testid=rail]").exists()).toBe(false);
    expect(localStorage.getItem("grimoire:scriptorium:focus")).toBe("true");
  });

  // Fails on: the book kit living only in a book with several chapters, so a handout or a one-chapter
  // book has nothing to drag blocks from.
  it("shows the book kit with no tabs when the book has one chapter", async () => {
    mocks.list.value = [{ id: "c1", title: "One" }];
    const wrapper = open();
    await flushPromises();
    expect(hidden(wrapper)).toBe(false);
    expect(wrapper.find("[data-testid=rail-tabs]").exists()).toBe(false);
  });

  // Fails on: "From the campaign" on the toolbar doing nothing, because the kit is a tab the toolbar cannot reach.
  it("the toolbar's request for the campaign search shows the Book kit tab", async () => {
    const wrapper = open();
    await flushPromises();
    expect(hidden(wrapper)).toBe(true);
    useScriptoriumUiStore().askForCampaignSearch();
    await flushPromises();
    expect(hidden(wrapper)).toBe(false);
    expect(wrapper.find("[data-testid=rail]").exists()).toBe(false);
  });

  // Fails on: Focus hiding the chapter list but leaving the panel on screen.
  it("Focus hides the panel with the chapter list", async () => {
    const wrapper = open();
    await flushPromises();
    const hidden = () => wrapper.find("[data-testid=chapter-editor-stub]").attributes("data-panel-hidden");
    expect(hidden()).toBe("false");
    await wrapper.find("[data-testid=focus]").trigger("click");
    expect(hidden()).toBe("true");
  });

  // Fails on: the panel's Book settings link opening nothing, or the page saying the wrong chapter.
  it("tells the panel the paper and the chapter it is on, and opens the book settings from its link", async () => {
    mocks.query = { chapter: "c2" };
    const wrapper = open();
    await flushPromises();
    const context = wrapper.findComponent(Editor).props("pageContext");
    expect(context).toMatchObject({ paperLabel: "2024 book · A4 · One column", chapterNumber: 2, chapterTitle: "Two", isHandout: false });
    expect(wrapper.findComponent(ScriptoriumBookSettings).props("open")).toBe(false);
    await wrapper.find("[data-testid=panel-settings]").trigger("click");
    expect(wrapper.findComponent(ScriptoriumBookSettings).props("open")).toBe(true);
  });

  // Fails on: Read as spreads not opening, or Close/Escape leaving the writer inside it.
  it("Read as spreads opens the pane full screen and its close returns to the page", async () => {
    const wrapper = open();
    await flushPromises();
    const pane = () => wrapper.find("[data-testid=pane]").attributes("data-reading");
    expect(pane()).toBe("false");
    await wrapper.find("[data-testid=read]").trigger("click");
    expect(pane()).toBe("true");
    expect(wrapper.find("[data-testid=chapter-editor-stub]").exists()).toBe(true);
    await wrapper.find("[data-testid=pane-close]").trigger("click");
    expect(pane()).toBe("false");
  });

  // Fails on: a note's Edit this part leaving the writer inside Read as spreads.
  it("a note's jump to its text leaves Read as spreads", async () => {
    const wrapper = open();
    await flushPromises();
    await wrapper.find("[data-testid=read]").trigger("click");
    await wrapper.find("[data-testid=note]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=pane]").attributes("data-reading")).toBe("false");
  });

  // Fails on: the footer lingering after the book is numbered, or never showing.
  it("tells the chapter list the rest of the book is being numbered, until the first layout lands", async () => {
    const wrapper = open();
    await flushPromises();
    expect(wrapper.findComponent(Rail).props("numbering")).toEqual({ done: 0, total: null });
    await wrapper.find("[data-testid=pane-progress]").trigger("click");
    expect(wrapper.findComponent(Rail).props("numbering")).toEqual({ done: 4, total: 15 });
    await wrapper.find("[data-testid=pane-laid-out]").trigger("click");
    expect(wrapper.findComponent(Rail).props("numbering")).toBeNull();
  });

  it("stops the open chapter writing the moment the chapter list no longer holds it", async () => {
    open();
    await flushPromises();
    mocks.list.value = [{ id: "c2", title: "Two" }];
    await flushPromises();
    expect(mocks.hold).toHaveBeenCalled();
  });

  // #1115: a handout is one chapter on one paper, so its one chapter offers no second.
  it.each([
    ["book", true],
    ["handout", false],
  ] as const)("a one-chapter %s offers Add chapter: %s", async (kind, offered) => {
    mocks.kind = kind;
    mocks.list.value = [{ id: "c1", title: "One" }];
    const wrapper = open();
    await flushPromises();
    expect(wrapper.findAll("button").some((b) => b.text().includes("Add chapter"))).toBe(offered);
  });

  // Fails on: the clues placed in a handout never showing to the DM on it, or a book (which no clue lies in) asking.
  it("shows the clues that lie in a handout, asked by the handout's id, and not on a book", async () => {
    mocks.kind = "handout";
    const handout = open({ ...doc, kind: "handout" } as ScriptoriumDocument);
    await flushPromises();
    expect(handout.get("[data-testid=canon-here]").attributes()).toMatchObject({ "data-kind": "document", "data-id": "d1" });
    mocks.kind = "book";
    const book = open();
    await flushPromises();
    expect(book.find("[data-testid=canon-here]").exists()).toBe(false);
  });

  // Fails on: a deleted book leaving its chapters' Illuminator files behind, or sweeping before they are marked.
  it("marks every chapter's Illuminator files, then sweeps, when the book is deleted, and leaves for the list", async () => {
    const url = (name: string) => `https://x.supabase.co/storage/v1/object/public/asset-images/u1/${name}`;
    const image = (src: string) => ({ type: "doc", content: [{ type: "image", attrs: { src } }] });
    mocks.refetch.mockResolvedValue({
      data: [{ content: image(url("ill-one.webp")) }, { content: image(url("ill-two.webp")) }],
    });
    const wrapper = open();
    await flushPromises();
    wrapper.findComponent(ScriptoriumBookSettings).vm.$emit("delete");
    await flushPromises();
    expect(mocks.deleteDoc).toHaveBeenCalledWith("d1");
    const marked = mocks.mark.mock.calls.flat();
    expect(marked).toContain(url("ill-one.webp"));
    expect(marked).toContain(url("ill-two.webp"));
    expect(mocks.sweep).toHaveBeenCalledTimes(1);
    expect(mocks.replace).toHaveBeenCalledWith("/scriptorium");
  });

  // Fails on: the sweep not running when the editor closes, so dropped files leak for good.
  it("sweeps once the final saves have landed when the editor closes", async () => {
    const wrapper = open();
    await flushPromises();
    wrapper.unmount();
    await flushPromises();
    expect(mocks.sweep).toHaveBeenCalledTimes(1);
  });

  it("deletes nothing when the delete is not confirmed", async () => {
    mocks.confirm.mockResolvedValue(false);
    const wrapper = open();
    await flushPromises();
    wrapper.findComponent(ScriptoriumBookSettings).vm.$emit("delete");
    await flushPromises();
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
  });

  describe("the campaign an export may attach", () => {
    const exportCampaign = async (audience: "dm" | "players") => {
      mocks.campaignId = "camp-1";
      const wrapper = open({ ...doc, drawn_for: audience } as ScriptoriumDocument);
      await flushPromises();
      await wrapper.find("[data-testid=export]").trigger("click");
      return wrapper.findComponent(ScriptoriumExportDialog).props("campaignId");
    };

    // Fails on: a players' book offering "Attach the campaign data", whose bundle carries the DM's own rows.
    it("is withheld from a players' book", async () => {
      expect(await exportCampaign("players")).toBeNull();
    });

    it("is the book's campaign for a DM's book, so the attach option is still offered there", async () => {
      expect(await exportCampaign("dm")).toBe("camp-1");
    });
  });
});
