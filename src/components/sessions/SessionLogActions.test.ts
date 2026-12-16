// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { NO_PLAN } from "@/test/sessionPlan";
import type { CampaignSession } from "@/types/session.types";

const ai = vi.hoisted(() => ({ on: true }));
vi.mock("@/composables/ask/useFamiliarAccess", async () => {
  const { computed } = await import("vue");
  return { useCanAskInWords: () => computed(() => ai.on) };
});

import SessionLogActions from "./SessionLogActions.vue";

const session = {
  id: "s1", number: 3, title: null, played_on: null, started_at: "2026-10-04T19:30:00Z", ended_at: "2026-10-04T23:10:00Z", ...NO_PLAN,
} as unknown as CampaignSession;
const labels = () => mount(SessionLogActions, { props: { session, hasNote: false } }).findAll("button").map((b) => b.text());

describe("Draft with the Chronicler", () => {
  // Bug (#1437): with AI off the log still offered the Chronicler, which then had nothing to answer with.
  it("is hidden with AI off while Write notes stays", () => {
    ai.on = false;
    expect(labels()).toContain("Write notes");
    expect(labels()).not.toContain("Draft with the Chronicler");
  });

  it("shows beside Write notes with AI on", () => {
    ai.on = true;
    expect(labels()).toEqual(expect.arrayContaining(["Write notes", "Draft with the Chronicler"]));
  });
});
