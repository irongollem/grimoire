import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { TurnstileOptions } from "@/lib/auth/captcha";
import { THEMES } from "@/lib/themes";
import { setTheme } from "@/lib/themeRuntime";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  render: vi.fn(),
  reset: vi.fn(),
  remove: vi.fn(),
  report: vi.fn(),
}));

vi.mock("@/lib/auth/captcha", async (original) => ({
  ...(await original<typeof import("@/lib/auth/captcha")>()),
  loadTurnstile: mocks.load,
}));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: mocks.report }));

import CaptchaGate from "./CaptchaGate.vue";
import { CaptchaUnavailableError } from "@/lib/auth/captcha";

/** The options the component handed to `turnstile.render`, i.e. the widget's side of the conversation. */
let widget: TurnstileOptions;

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key");
  mocks.render.mockImplementation((_el: HTMLElement, options: TurnstileOptions) => {
    widget = options;
    return "w1";
  });
  mocks.load.mockResolvedValue({ render: mocks.render, reset: mocks.reset, remove: mocks.remove });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function mountGate() {
  const wrapper = mount(CaptchaGate);
  await flushPromises();
  return wrapper;
}

describe("CaptchaGate", () => {
  it("does nothing without a site key, and hands out no token", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "");
    const wrapper = await mountGate();

    await expect(wrapper.vm.take()).resolves.toBeUndefined();
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("renders a widget that only shows itself when it needs a click", async () => {
    await mountGate();

    expect(widget.sitekey).toBe("site-key");
    expect(widget.appearance).toBe("interaction-only");
  });

  it("hands out a token that was ready before the form was submitted", async () => {
    const wrapper = await mountGate();
    widget.callback("tok-1");

    await expect(wrapper.vm.take()).resolves.toBe("tok-1");
  });

  it("waits for the token when the form is submitted first", async () => {
    const wrapper = await mountGate();
    const taken = wrapper.vm.take();
    widget.callback("tok-1");

    await expect(taken).resolves.toBe("tok-1");
  });

  it("never hands the same token out twice, and starts the next challenge at once", async () => {
    const wrapper = await mountGate();
    widget.callback("tok-1");
    await wrapper.vm.take();
    expect(mocks.reset).toHaveBeenCalledWith("w1");

    const second = wrapper.vm.take();
    widget.callback("tok-2");
    await expect(second).resolves.toBe("tok-2");
  });

  it("drops a token that expired while the form sat open", async () => {
    const wrapper = await mountGate();
    widget.callback("stale");
    widget["expired-callback"]();

    const taken = wrapper.vm.take();
    widget.callback("fresh");
    await expect(taken).resolves.toBe("fresh");
  });

  it("rejects a waiting submit when the widget errors, and reports every code once per page", async () => {
    const wrapper = await mountGate();

    const first = wrapper.vm.take();
    expect(widget["error-callback"]("300030")).toBe(true);
    await expect(first).rejects.toBeInstanceOf(CaptchaUnavailableError);
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(mocks.report.mock.calls[0][0].message).toBe("Turnstile error 300030");
    expect(mocks.report.mock.calls[0][2]).toEqual({ code: "300030" });

    // Turnstile retries on its own; the same failure again is not a new report.
    widget["error-callback"]("300030");
    expect(mocks.report).toHaveBeenCalledTimes(1);

    const second = wrapper.vm.take();
    widget["error-callback"]("110200");
    await expect(second).rejects.toBeInstanceOf(CaptchaUnavailableError);
    expect(mocks.report).toHaveBeenCalledTimes(2);
    expect(mocks.report.mock.calls[1][0].message).toBe("Turnstile configuration error 110200");
  });

  it("reports a first challenge that fails before the visitor submits: they cannot get through", async () => {
    await mountGate();
    widget["error-callback"]("300010");
    expect(mocks.report).toHaveBeenCalledTimes(1);
  });

  it("does not report a failed refill nobody waits on, but reports it once a submit waits on it", async () => {
    const wrapper = await mountGate();
    widget.callback("tok-1");
    await wrapper.vm.take();

    widget["error-callback"]("300010");
    expect(mocks.report).not.toHaveBeenCalled();

    const again = wrapper.vm.take();
    widget["error-callback"]("300010");
    await expect(again).rejects.toBeInstanceOf(CaptchaUnavailableError);
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(mocks.report.mock.calls[0][2]).toEqual({ code: "300010" });
  });

  // DUNGEON-GRIMOIRE-K: a login page left open was reported as a broken configuration.
  it.each(["110600", "110620"])("reports a timed-out check (%s) only once a submit waits on it, and not as configuration", async (code) => {
    const wrapper = await mountGate();
    widget["error-callback"](code);
    expect(mocks.report).not.toHaveBeenCalled();

    const taken = wrapper.vm.take();
    widget["error-callback"](code);
    await expect(taken).rejects.toBeInstanceOf(CaptchaUnavailableError);
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(mocks.report.mock.calls[0][0].message).toBe(`Turnstile error ${code}`);
  });

  it("releases a stalled submit and resets the widget so a retry can succeed", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await mountGate();
      const rejected = expect(wrapper.vm.take()).rejects.toBeInstanceOf(CaptchaUnavailableError);
      await vi.advanceTimersByTimeAsync(19_000);
      expect(mocks.report).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await rejected;
      expect(mocks.report).toHaveBeenCalledTimes(1);
      expect(mocks.report.mock.calls[0][0].message).toBe("Turnstile gave no token");
      expect(mocks.reset).toHaveBeenCalledWith("w1");

      const retry = wrapper.vm.take();
      widget.callback("fresh");
      await expect(retry).resolves.toBe("fresh");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not call waiting on the visitor's click a stall, nor a submit that got its token", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await mountGate();
      void wrapper.vm.take();
      widget["before-interactive-callback"]();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.report).not.toHaveBeenCalled();

      widget["after-interactive-callback"]();
      widget.callback("tok");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.report).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not report an unlisted domain on a Vercel deployment URL, but still reports a bad site key there", async () => {
    vi.stubGlobal("location", { ...window.location, hostname: "grimoire-pslqd7qlx-team.vercel.app" });
    try {
      await mountGate();
      widget["error-callback"]("110200");
      expect(mocks.report).not.toHaveBeenCalled();
      widget["error-callback"]("110100");
      expect(mocks.report).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects when the script is blocked, and loads it again on the next submit", async () => {
    mocks.load.mockRejectedValueOnce(new CaptchaUnavailableError());
    const wrapper = await mountGate();
    expect(mocks.render).not.toHaveBeenCalled();

    const taken = wrapper.vm.take();
    await flushPromises();
    widget.callback("tok-1");

    await expect(taken).resolves.toBe("tok-1");
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(mocks.report).toHaveBeenCalledTimes(1);
    expect(mocks.report.mock.calls[0][0].message).toBe("Turnstile script did not load");
  });

  it("rejects the submit when the retried load is blocked too", async () => {
    mocks.load.mockRejectedValue(new CaptchaUnavailableError());
    const wrapper = await mountGate();

    await expect(wrapper.vm.take()).rejects.toBeInstanceOf(CaptchaUnavailableError);
  });

  it("stays out of the form's flow until Turnstile asks for a click", async () => {
    const wrapper = await mountGate();
    expect(wrapper.classes()).toContain("absolute");

    widget["before-interactive-callback"]();
    await flushPromises();
    expect(wrapper.classes()).not.toContain("absolute");

    widget["after-interactive-callback"]();
    await flushPromises();
    expect(wrapper.classes()).toContain("absolute");
  });

  it("keeps a failed check in the flow, so it cannot cover the submit button, until a token arrives", async () => {
    const wrapper = await mountGate();
    widget["before-interactive-callback"]();
    widget["after-interactive-callback"]();
    widget["error-callback"]("600010");
    await flushPromises();
    expect(wrapper.classes()).not.toContain("absolute");

    widget.callback("tok");
    await flushPromises();
    expect(wrapper.classes()).toContain("absolute");
  });

  it("removes the widget and settles a waiting submit when the form goes away", async () => {
    const wrapper = await mountGate();
    const taken = wrapper.vm.take();
    wrapper.unmount();

    await expect(taken).rejects.toBeInstanceOf(CaptchaUnavailableError);
    expect(mocks.remove).toHaveBeenCalledWith("w1");
  });

  it("draws the widget in the mode of the active theme, so a dark page does not get a white box", async () => {
    const dark = THEMES.find((t) => t.mode === "dark")!;
    const light = THEMES.find((t) => t.mode === "light")!;

    setTheme(dark.id);
    await mountGate();
    expect(widget.theme).toBe("dark");

    setTheme(light.id);
    await mountGate();
    expect(widget.theme).toBe("light");
  });

  it.each([
    [280, "compact"],
    [400, "flexible"],
  ])("uses the %ipx-wide form's %s widget", async (width, size) => {
    const form = document.createElement("form");
    document.body.appendChild(form);
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
    try {
      mount(CaptchaGate, { attachTo: form });
      await flushPromises();
      expect(widget.size).toBe(size);
    } finally {
      // @ts-expect-error removing the sizing installed above
      delete HTMLElement.prototype.clientWidth;
      form.remove();
    }
  });

  it("renders one widget however many submits wait on it", async () => {
    const wrapper = await mountGate();
    const first = wrapper.vm.take();
    const second = wrapper.vm.take();
    widget.callback("tok-1");
    widget.callback("tok-2");

    await expect(Promise.all([first, second])).resolves.toEqual(["tok-1", "tok-2"]);
    expect(mocks.render).toHaveBeenCalledTimes(1);
  });

  it("does not render a widget for a form that went away while the script was loading", async () => {
    let finishLoad!: (api: unknown) => void;
    mocks.load.mockReturnValue(new Promise((resolve) => { finishLoad = resolve; }));
    const wrapper = mount(CaptchaGate);
    wrapper.unmount();

    finishLoad({ render: mocks.render, reset: mocks.reset, remove: mocks.remove });
    await flushPromises();

    expect(mocks.render).not.toHaveBeenCalled();
    // Leaving the page is not a Turnstile failure, so nothing goes to Sentry.
    expect(mocks.report).not.toHaveBeenCalled();
  });
});
