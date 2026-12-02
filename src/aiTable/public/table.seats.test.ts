import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useTableUiStore } from "./table";

beforeEach(() => setActivePinia(createPinia()));

describe("the seats chosen at the door", () => {
  // Bug caught: one campaign's seats read for another, sending a stranger's party ids with the first turn.
  it("are kept per campaign", () => {
    const ui = useTableUiStore();
    ui.setSeat("c1", "a", "absent");
    expect(ui.seatsFor("c1")).toEqual({ a: "absent" });
    expect(ui.seatsFor("c2")).toEqual({});
  });
  // Bug caught: choosing one member's seat dropping the others'.
  it("change one member at a time", () => {
    const ui = useTableUiStore();
    ui.setSeats("c1", { a: "present", b: "speaking" });
    ui.setSeat("c1", "a", "absent");
    expect(ui.seatsFor("c1")).toEqual({ a: "absent", b: "speaking" });
  });
});
