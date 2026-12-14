// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SessionRunningCard from "./SessionRunningCard.vue";
import { NO_PLAN } from "@/test/sessionPlan";
import type { CampaignSession } from "@/types/session.types";

describe("SessionRunningCard", () => {
  // Bug (#1437): upcoming rows were the only visible way to a running session, and offered Start instead; the Now
  // card must carry a plain Open to the session's page beside End.
  it("has an Open link to the running session's page", () => {
    const session = { id: "live1", number: 4, title: null, started_at: "2026-11-01T19:00:00Z", ended_at: null, ...NO_PLAN } as unknown as CampaignSession;
    const w = mount(SessionRunningCard, {
      props: { session },
      global: { stubs: { RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' } } },
    });
    const open = w.findAll("a").find((a) => a.text() === "Open");
    expect(open?.attributes("href")).toBe("/sessions/live1");
  });
});
