// @vitest-environment jsdom
// Its own file: the engine installs once per module, and the label tests install it as a touch device.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { installTooltipEngine } from "./tooltip";

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const shown = () => document.querySelector('[role="tooltip"]')?.classList.contains("is-visible") ?? false;

describe("the tooltip of a control with a popup", () => {
  beforeAll(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    installTooltipEngine();
  });

  // Bug: "Give to…" stayed up over the menu it had opened and hid the first field in it (#1437 t7).
  it("goes when the popup opens, and stays away while it is open", async () => {
    const button = document.createElement("button");
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("title", "Give to…");
    document.body.appendChild(button);
    await settled();
    button.focus();
    expect(shown()).toBe(true);

    button.setAttribute("aria-expanded", "true");
    await settled();
    expect(shown()).toBe(false);

    button.blur();
    button.focus();
    await settled();
    expect(shown()).toBe(false);
  });
});
