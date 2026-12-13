// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useScriptoriumUiStore } from "@/scriptorium/stores/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScriptoriumChapterEditor from "./ScriptoriumChapterEditor.vue";
import type { PageFurnitureItem, ScriptoriumChapter } from "@/scriptorium/public/types";

enableAutoUnmount(afterEach);

const mocks = vi.hoisted(() => ({
  invalidateQuota: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/scriptorium/public/composables/useScriptoriumChapters", () => ({
  useSaveChapter: () => ({ mutateAsync: mocks.save }),
}));
vi.mock("@/composables/billing/useQuota", () => ({ useInvalidateQuota: () => mocks.invalidateQuota }));
vi.mock("@/lib/supabase", () => ({ getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/ai/useTextEnhancement", async () => {
  const { ref } = await import("vue");
  return { useEnhanceAvailable: () => ref(false) };
});

const chapter: ScriptoriumChapter = {
  id: "c1",
  document_id: "d1",
  position: 0,
  title: "One",
  content: { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "One" }] }] },
  word_count: 1,
  created_at: "",
  updated_at: "2026-10-29T10:00:00Z",
};

function open(extra: Record<string, unknown> = {}, body: ScriptoriumChapter = chapter) {
  const wrapper = mount(ScriptoriumChapterEditor, {
    props: { paperTone: null, footerStyle: "plain", ...extra, chapter: body, documentId: "d1", campaignId: "c1", theme: "onednd2024", docType: "custom", pageSize: "A4", isTwoColumn: false, inkFriendly: false, furniture: [], selectedFurnitureId: null, pageContext: { paperLabel: "", chapterNumber: 1, chapterTitle: "", isHandout: false, firstPageLabel: null, bookPageCount: null } },
    global: {
      stubs: {
        ScriptoriumEditorToolbar: true,
        ScriptoriumPanel: true,
        TextEnhanceBubble: true,
      },
    },
  });
  return wrapper;
}

describe("the book surface", () => {
  it("puts the book's paper and footer style on the page's own element (a missed class leaves the editor white while the printout is grey)", async () => {
    const wrapper = open({ paperTone: "grey", footerStyle: "ribbon" });
    await flushPromises();
    const classes = wrapper.find('[data-testid="chapter-editor"]').classes();
    expect(classes).toContain("sc-paper");
    expect(wrapper.find('[data-testid="chapter-editor"]').attributes("style")).toContain("--sc-paper-image");
    expect(classes).toContain("sc-footer-style--ribbon");
    expect(classes).toContain("theme-onednd2024");
  });
});

type Exposed = { editor: { commands: { insertContent: (c: string | Record<string, unknown>) => void }; getJSON: () => unknown }; saveNow: () => Promise<void>; hold: () => Promise<void>; dirty: boolean };

async function typeInto(wrapper: ReturnType<typeof open>) {
  await flushPromises();
  const exposed = wrapper.vm as unknown as Exposed;
  exposed.editor.commands.insertContent("more words");
  await flushPromises();
  return exposed;
}

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  mocks.save.mockReset().mockResolvedValue(chapter);
  mocks.invalidateQuota.mockReset();
});

describe("ScriptoriumChapterEditor", () => {
  it("saves the typed text to its own chapter on saveNow", async () => {
    const exposed = await typeInto(open());
    await exposed.saveNow();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.save.mock.calls[0]![0].content)).toContain("more words");
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({ id: "c1", documentId: "d1" });
  });

  it("keeps the edit and reports the error when a save fails, then sends it on the next try", async () => {
    mocks.save.mockRejectedValueOnce(new Error("offline"));
    const wrapper = open();
    const exposed = await typeInto(wrapper);
    await exposed.saveNow();
    expect(exposed.dirty).toBe(true);
    const states = wrapper.emitted("status")!;
    expect(states.at(-1)![0]).toMatchObject({ status: "error", error: "offline" });
    await exposed.saveNow();
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(exposed.dirty).toBe(false);
  });

  it("writes nothing once held, so a pending save cannot hit a chapter that was deleted", async () => {
    const exposed = await typeInto(open());
    await exposed.hold();
    await exposed.saveNow();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("ScriptoriumChapterEditor's panel", () => {
  const withPicture: ScriptoriumChapter = {
    ...chapter,
    content: {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { blockId: "b1" }, content: [{ type: "text", text: "One" }] },
        { type: "image", attrs: { src: "p.webp", width: "330" } },
      ],
    },
  };
  type PanelExposed = { editor: { commands: { setNodeSelection: (pos: number) => void; setTextSelection: (pos: number) => void } } };
  const aside = (w: ReturnType<typeof open>) => w.find("[data-testid=panel-aside]");

  // Fails on: the panel covering the page's text column on a narrow screen: it must stay shut until something is selected.
  it("on a narrow screen opens for a selection, closes on its close button, and reopens for the next one", async () => {
    const wrapper = open({}, withPicture);
    await flushPromises();
    const ed = (wrapper.vm as unknown as PanelExposed).editor;
    expect(aside(wrapper).classes()).toContain("w-0");
    expect(aside(wrapper).attributes("inert")).toBeDefined();
    ed.commands.setNodeSelection(5);
    await nextTick();
    expect(aside(wrapper).classes()).toContain("w-80");
    expect(aside(wrapper).attributes("inert")).toBeUndefined();
    wrapper.findComponent({ name: "ScriptoriumPanel" }).vm.$emit("close");
    await nextTick();
    expect(aside(wrapper).classes()).toContain("w-0");
    // Back into the text, then the same picture again: it opens again.
    ed.commands.setTextSelection(2);
    await nextTick();
    ed.commands.setNodeSelection(5);
    await nextTick();
    expect(aside(wrapper).classes()).toContain("w-80");
  });

  it("closes when the writer clicks back into the text", async () => {
    const wrapper = open({}, withPicture);
    await flushPromises();
    const ed = (wrapper.vm as unknown as PanelExposed).editor;
    ed.commands.setNodeSelection(5);
    await nextTick();
    ed.commands.setTextSelection(2);
    await nextTick();
    expect(aside(wrapper).classes()).toContain("w-0");
  });

  // Fails on: Focus leaving the panel on screen.
  it("Focus hides the panel", async () => {
    const wrapper = open({ panelHidden: true }, withPicture);
    await flushPromises();
    expect(aside(wrapper).exists()).toBe(false);
  });
});

describe("ScriptoriumChapterEditor zoom", () => {
  it("draws the page at the chosen percentage, not at a fit", async () => {
    useScriptoriumUiStore().scriptoriumZoom = 150;
    const wrapper = open();
    await flushPromises();
    expect(wrapper.get("[data-scale]").attributes("data-scale")).toBe("1.5");
  });
});

describe("the painting canvas count", () => {
  const painting = { type: "image", attrs: { src: "https://x.supabase.co/storage/v1/object/public/asset-images/u1/sheet-1.webp", illuminate: { v: 1, seed: 1, steps: [{ type: "paint", width: 10, height: 10, paper: null, layers: [] }] } } };

  it("asks for the quota only once the save that added a painting has landed (asked at Done it counts the old state)", async () => {
    let finish: () => void = () => undefined;
    mocks.save.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(chapter); }));
    const wrapper = open();
    await flushPromises();
    const exposed = wrapper.vm as unknown as Exposed;
    exposed.editor.commands.insertContent(painting);
    await flushPromises();
    const saving = exposed.saveNow();
    await flushPromises();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateQuota).not.toHaveBeenCalled();
    finish();
    await saving;
    expect(mocks.invalidateQuota).toHaveBeenCalledWith("paint_canvases");
  });

  it("leaves the quota alone when a save changed no painting (a refetch on every keystroke autosave)", async () => {
    const exposed = await typeInto(open());
    await exposed.saveNow();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateQuota).not.toHaveBeenCalled();
  });
});

describe("double-clicking art placed on the page", () => {
  const art: PageFurnitureItem = {
    id: "f1", kind: "art", anchor: { type: "block", blockId: "b1" }, x: 20, y: 10, width: 50, z: "over",
    props: { src: "https://x.supabase.co/storage/v1/object/public/asset-images/u1/a.webp" },
  };
  const withBlock: ScriptoriumChapter = {
    ...chapter,
    content: { type: "doc", content: [{ type: "paragraph", attrs: { blockId: "b1" }, content: [{ type: "text", text: "One" }] }] },
  };
  function mountWithArt(onSelect?: (id: string | null) => void) {
    const wrapper = mount(ScriptoriumChapterEditor, {
      props: {
        paperTone: null, footerStyle: "plain", chapter: withBlock, documentId: "d1", campaignId: "c1", theme: "onednd2024",
        docType: "custom", pageSize: "A4", isTwoColumn: false, inkFriendly: false, furniture: [art], selectedFurnitureId: null,
        pageContext: { paperLabel: "", chapterNumber: 1, chapterTitle: "", isHandout: false, firstPageLabel: null, bookPageCount: null },
        "onUpdate:selectedFurnitureId": (id: string | null) => onSelect?.(id),
      },
      global: {
        stubs: {
          ScriptoriumEditorToolbar: true, ScriptoriumPanel: true, TextEnhanceBubble: true,
          EditorFurnitureLayer: { name: "EditorFurnitureLayer", emits: ["open"], template: "<div />" },
          IlluminatorWorkbench: { name: "IlluminatorWorkbench", template: "<div data-testid='workbench' />" },
        },
      },
    });
    return wrapper;
  }
  const layer = (w: ReturnType<typeof mountWithArt>) => w.findComponent({ name: "EditorFurnitureLayer" });

  it("selects the art and opens the Illuminator on it once the selection lands", async () => {
    const w = mountWithArt((id) => void w.setProps({ selectedFurnitureId: id }));
    await flushPromises();
    layer(w).vm.$emit("open", "f1");
    await flushPromises();
    expect(w.find("[data-testid=workbench]").exists()).toBe(true);
  });

  // Fails on: the "open" left waiting when the selection did not follow, which then fired on a later single click.
  it("forgets the open when the selection does not follow, so a later single click only selects", async () => {
    const w = mountWithArt();
    await flushPromises();
    layer(w).vm.$emit("open", "f1");
    await flushPromises();
    expect(w.find("[data-testid=workbench]").exists()).toBe(false);
    await w.setProps({ selectedFurnitureId: "f1" });
    await flushPromises();
    expect(w.find("[data-testid=workbench]").exists()).toBe(false);
  });
});
