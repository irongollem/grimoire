import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { effectScope, nextTick, shallowRef } from "vue";
import { useListLayout, type ListLayoutContext } from "./useListLayout";
import { useLowArt } from "@/composables/useLowArt";

const KEY = "grimoire:list-layouts";

describe("useListLayout", () => {
  beforeEach(() => {
    localStorage.removeItem(KEY);
  });

  it("starts at the default", () => {
    expect(useListLayout("a", "grid").value).toBe("grid");
    expect(useListLayout("b", "rows").value).toBe("rows");
  });

  it("stores a choice and shares it between callers with the same key", () => {
    const header = useListLayout("npcs", "grid");
    const body = useListLayout("npcs", "grid");
    header.value = "rows";
    expect(body.value).toBe("rows");
  });

  it("keeps lists independent", () => {
    useListLayout("npcs", "grid").value = "rows";
    expect(useListLayout("monsters", "grid").value).toBe("grid");
  });

  it("remembers every list's choice, not only the last one made", () => {
    useListLayout("npcs", "grid").value = "rows";
    useListLayout("monsters", "grid").value = "rows";
    useListLayout("spells", "rows").value = "grid";
    expect(useListLayout("npcs", "grid").value).toBe("rows");
    expect(useListLayout("monsters", "grid").value).toBe("rows");
  });

  it("falls back to the default for an unknown stored value", async () => {
    localStorage.setItem(KEY, JSON.stringify({ npcs: "gallery" }));
    // The shared ref reads storage once, like a reload does, so use a fresh module.
    vi.resetModules();
    const fresh = await import("./useListLayout");
    expect(fresh.useListLayout("npcs", "grid").value).toBe("grid");
  });

  it("keeps saving after the component that first asked for it is gone", async () => {
    vi.resetModules();
    const fresh = await import("./useListLayout");
    // The first caller is a page that then unmounts (its scope stops).
    const page = effectScope();
    page.run(() => fresh.useListLayout("npcs", "grid"));
    page.stop();
    fresh.useListLayout("monsters", "grid").value = "rows";
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY) ?? "null")).toMatchObject({ monsters: "rows" });
  });

  describe("with a context", () => {
    const session: ListLayoutContext = { key: "session", default: "rows" };

    // Bug: the everyday choice (gallery) overrides the session default, or the session pick overwrites it.
    it("keeps the context's choice apart from the everyday one", () => {
      useListLayout("ctx-a", "rows").value = "grid";
      const inSession = useListLayout("ctx-a", "grid", session);
      expect(inSession.value).toBe("rows");
      inSession.value = "rows";
      expect(useListLayout("ctx-a", "rows").value).toBe("grid");
      useListLayout("ctx-a", "rows").value = "rows";
      inSession.value = "grid";
      expect(useListLayout("ctx-a", "grid").value).toBe("rows");
      expect(inSession.value).toBe("grid");
    });

    // Bug: the context is read once at setup, so a session starting on an open list changes nothing.
    it("follows a context that starts and ends while mounted", () => {
      const context = shallowRef<ListLayoutContext | undefined>(undefined);
      const layout = useListLayout("ctx-b", "grid", context);
      expect(layout.value).toBe("grid");
      context.value = session;
      expect(layout.value).toBe("rows");
      layout.value = "grid";
      context.value = { key: "phone", default: "rows" };
      expect(layout.value).toBe("rows");
      context.value = undefined;
      layout.value = "rows";
      context.value = session;
      expect(layout.value).toBe("grid");
    });

    // Bug: a getter context is stored or read as if it were the value itself.
    it("accepts a getter", () => {
      const running = shallowRef(false);
      const layout = useListLayout("ctx-c", "grid", () => (running.value ? session : undefined));
      expect(layout.value).toBe("grid");
      running.value = true;
      expect(layout.value).toBe("rows");
    });
  });

  describe("with low art", () => {
    const { setLowArt } = useLowArt();
    afterEach(() => {
      setLowArt(false);
    });

    it("opens a low-art list nobody has chosen for on rows", () => {
      setLowArt(true);
      expect(useListLayout("npcs", "grid").value).toBe("rows");
    });

    // Bug: every list flipped to rows, including ones that never drew a ledger.
    it("leaves a list that did not opt in on its default", () => {
      setLowArt(true);
      expect(useListLayout("minis", "grid").value).toBe("grid");
    });

    // Bug: low art overrides a viewer's explicit choice.
    it("keeps a stored grid", () => {
      setLowArt(true);
      useListLayout("chosen", "rows").value = "grid";
      expect(useListLayout("chosen", "rows").value).toBe("grid");
    });

    it("gives the default when off and nothing is stored", () => {
      expect(useListLayout("fresh2", "grid").value).toBe("grid");
    });
  });
});
