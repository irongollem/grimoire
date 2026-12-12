// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import type { User } from "@supabase/supabase-js";
import { useAuthStore } from "@/stores/auth";
import { readUserMode, useAppUiStore } from "./app";

describe("readUserMode", () => {
  it("keeps the two modes the app writes", () => {
    expect(readUserMode("dm")).toBe("dm");
    expect(readUserMode("player")).toBe("player");
  });

  // A value the app never writes must not read as a mode, or the lens fence
  // (which acts only on a known mode) stands down while the DM shell renders.
  it("reads anything else as never chosen", () => {
    expect(readUserMode("")).toBe("");
    expect(readUserMode('"dm"')).toBe("");
    expect(readUserMode("DM")).toBe("");
  });
});

describe("the chat panel", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("opening it, however it is opened, clears the unread dot; closing it does not raise one", () => {
    const ui = useAppUiStore();
    ui.chatHasUnread = true;
    ui.toggleChat();
    expect([ui.chatOpen, ui.chatHasUnread]).toEqual([true, false]);

    ui.toggleChat();
    expect([ui.chatOpen, ui.chatHasUnread]).toEqual([false, false]);

    ui.chatHasUnread = true;
    ui.openChat();
    expect(ui.chatHasUnread).toBe(false);
  });

  it("opening at a message asks the panel to focus it, every time, and closing forgets it", async () => {
    const ui = useAppUiStore();
    ui.openChatAt("m1");
    const first = ui.chatFocusRequest;
    ui.openChatAt("m1");
    expect(ui.chatFocusRequest).toBeGreaterThan(first);
    expect([ui.chatOpen, ui.chatFocusMessageId]).toEqual([true, "m1"]);
    await nextTick();

    ui.toggleChat();
    await nextTick();
    expect(ui.chatFocusMessageId).toBeNull();
  });
});

describe("DM mode", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("is prep until a session is running", () => {
    const ui = useAppUiStore();
    expect(ui.dmMode).toBe("prep");
    ui.sessionRunning = true;
    expect(ui.dmMode).toBe("play");
  });
});

describe("the lens is kept per account (#1437 y1)", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  const signIn = (id: string | null) => {
    useAuthStore().user = id ? ({ id } as User) : null;
  };

  // The bug: one key for the whole browser, so a player signing in after their DM opened as the DM.
  it("does not hand one account's lens to the next account on the same device", async () => {
    signIn("dm-account");
    const ui = useAppUiStore();
    ui.userMode = "dm";

    signIn("player-account");
    await nextTick();
    expect(ui.userMode).toBe("");

    signIn("dm-account");
    await nextTick();
    expect(ui.userMode).toBe("dm");
  });

  // The guard reads the lens in the same tick as the sign-in, before any render; a value that caught up
  // on the next tick would route the new account by the old account's lens.
  it("switches the lens in the same tick as the account", () => {
    signIn("dm-account");
    const ui = useAppUiStore();
    ui.userMode = "dm";

    signIn("player-account");
    expect(ui.userMode).toBe("");
  });

  it("drops the old device-wide lens instead of reading it", () => {
    localStorage.setItem("grimoire:user-mode", "dm");
    signIn("player-account");
    expect(useAppUiStore().userMode).toBe("");
    expect(localStorage.getItem("grimoire:user-mode")).toBeNull();
  });
});
