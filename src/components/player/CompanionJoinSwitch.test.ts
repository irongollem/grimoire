import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CompanionJoinSwitch from "./CompanionJoinSwitch.vue";
import type { Companion } from "@/types/companion.types";

const h = vi.hoisted(() => ({ update: vi.fn(), error: vi.fn() }));
vi.mock("@/composables/encounters/useCompanions", () => ({ useUpdateCompanion: () => ({ mutateAsync: h.update }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.error, fromError: String }) }));

const companion = { id: "c1", name: "Biscuit", combat_ready: true } as Companion;
const mountSwitch = () => mount(CompanionJoinSwitch, { props: { companion } });
const pressed = (w: ReturnType<typeof mountSwitch>) =>
  w.findAll("button").filter((b) => b.attributes("aria-pressed") === "true").map((b) => b.text());

beforeEach(() => {
  h.update.mockReset();
  h.error.mockReset();
});

describe("CompanionJoinSwitch", () => {
  // Bug: the tap shows nothing until the row is read again, so a player taps twice and undoes it.
  it("shows the tap at once", async () => {
    h.update.mockReturnValue(new Promise(() => {}));
    const w = mountSwitch();
    await w.findAll("button")[1].trigger("click");
    expect(pressed(w)).toEqual(["Elsewhere"]);
  });

  // Bug: a refused write leaving the switch saying the companion stays behind.
  it("goes back and says so when the write fails", async () => {
    h.update.mockRejectedValue(new Error("no"));
    const w = mountSwitch();
    await w.findAll("button")[1].trigger("click");
    await flushPromises();
    expect(pressed(w)).toEqual(["Joining"]);
    expect(h.error).toHaveBeenCalled();
  });
});
