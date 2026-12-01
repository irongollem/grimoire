// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { installTooltipEngine, setTooltipText } from "./tooltip";

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function element(attributes: Record<string, string>): HTMLElement {
  const el = document.createElement("span");
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  document.body.appendChild(el);
  return el;
}

describe("the screen reader label of a title", () => {
  beforeAll(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    installTooltipEngine();
  });

  // Bug: the first title stayed the label, so a speed read "0 ft (Grappled)" after the condition had ended.
  it("follows the title when it changes", async () => {
    const el = element({ title: "0 ft (Grappled)" });
    await settled();
    el.setAttribute("title", "30 ft");
    await settled();
    expect(el.getAttribute("aria-label")).toBe("30 ft");
    expect(el.dataset.tooltip).toBe("30 ft");
  });

  // Bug: an added element's own title was skipped (only its descendants were read), so the browser's tooltip showed as well.
  it("is taken from an added element itself", async () => {
    const el = element({ title: "Roll initiative" });
    await settled();
    expect(el.hasAttribute("title")).toBe(false);
    expect(el.dataset.tooltip).toBe("Roll initiative");
  });

  // Bug: a changing title overwrote the label the author wrote.
  it("never replaces a label of the element's own", async () => {
    const el = element({ title: "Delete", "aria-label": "Delete Mira" });
    await settled();
    el.setAttribute("title", "Delete now");
    await settled();
    expect(el.getAttribute("aria-label")).toBe("Delete Mira");
  });

  // Bug: clearing a v-tooltip left its text as the label, because the tooltip was deleted before the two were compared.
  it("goes when the tooltip is cleared, and follows it when it changes", () => {
    const el = element({});
    setTooltipText(el, "Locked");
    setTooltipText(el, "Open");
    expect(el.getAttribute("aria-label")).toBe("Open");
    setTooltipText(el, null);
    expect(el.hasAttribute("aria-label")).toBe(false);
  });
});
