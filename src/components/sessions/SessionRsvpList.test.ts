// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import SessionRsvpList from "./SessionRsvpList.vue";

const state = vi.hoisted(() => ({ absences: [] as unknown[] }));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useCampaignMembers: () => ({
    data: ref([
      { id: "m1", user_id: "bram", role: "player", display_name: "Bram" },
      { id: "m2", user_id: "ada", role: "player", display_name: "Ada" },
      { id: "m3", user_id: "cy", role: "player", display_name: "Cy" },
      { id: "m4", user_id: "dm", role: "dm", display_name: "The DM" },
    ]),
  }),
}));
vi.mock("@/composables/sessions/useSessionSchedule", () => ({
  useAllSessionAvailability: () => ({
    data: ref([
      { session_id: "s1", user_id: "bram", available: true },
      { session_id: "s1", user_id: "ada", available: false },
      { session_id: "other", user_id: "cy", available: true },
    ]),
  }),
  useSessionAbsences: () => ({ data: ref(state.absences) }),
}));

describe("SessionRsvpList", () => {
  it("lists each player's answer for this session, and the DM is not a player", () => {
    state.absences = [];
    const text = mount(SessionRsvpList, { props: { sessionId: "s1", date: "2026-12-17" } }).text();
    expect(text).toContain("1 of 3 said yes");
    expect(text).toContain("1 not answered yet");
    expect(text).toMatch(/Bram\s*Yes/);
    expect(text).toMatch(/Ada\s*No/);
    // Cy answered a different session, so is still open here.
    expect(text).toMatch(/Cy\s*No answer yet/);
    expect(text).not.toContain("The DM");
  });

  // Fails if absences of another evening are read as this one's.
  it("reads an unanswered player as away only on the evening they said they are away", () => {
    state.absences = [{ user_id: "cy", absent_on: "2026-12-17" }];
    expect(mount(SessionRsvpList, { props: { sessionId: "s1", date: "2026-12-17" } }).text()).toMatch(/Cy\s*Away that day/);
    expect(mount(SessionRsvpList, { props: { sessionId: "s1", date: "2026-12-24" } }).text()).toMatch(/Cy\s*No answer yet/);
  });

  it("an answer outranks an absence", () => {
    state.absences = [{ user_id: "bram", absent_on: "2026-12-17" }];
    expect(mount(SessionRsvpList, { props: { sessionId: "s1", date: "2026-12-17" } }).text()).toMatch(/Bram\s*Yes/);
  });
});
