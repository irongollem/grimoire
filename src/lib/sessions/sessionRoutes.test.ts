import { describe, expect, it } from "vitest";
import { sessionNoteRoute, sessionRecapRoute, sessionWriteRoute } from "./sessionRoutes";

describe("session note routes", () => {
  // Bug (#1437): "End session with recap" with no note yet opened the Chronicler's card, which only its own button may do.
  it("the recap route never asks for the Chronicler", () => {
    expect(sessionRecapRoute("s1", null)).toEqual({ path: "/notes/new", query: { session: "s1", recap: "1" } });
  });

  it("the recap route keeps the unread-notes fallback and the existing recap", () => {
    expect(sessionRecapRoute("s1", undefined)).toEqual({ path: "/sessions/s1" });
    expect(sessionRecapRoute("s1", "n1")).toEqual({ path: "/notes/n1", query: { edit: "true" } });
  });

  // Bug (#1437): Write opened /notes/new beside an existing recap, starting a second note.
  it("write opens the existing recap to edit, and the new-note route when there is none", () => {
    expect(sessionWriteRoute("s1", "n1")).toEqual({ path: "/notes/n1", query: { edit: "true" } });
    expect(sessionWriteRoute("s1", null)).toEqual(sessionNoteRoute("s1"));
    expect(JSON.stringify(sessionWriteRoute("s1", null))).not.toContain("chronicler");
  });

  it("draft adds the Chronicler to either", () => {
    expect(sessionWriteRoute("s1", "n1", { chronicler: true })).toEqual({ path: "/notes/n1", query: { edit: "true", chronicler: "1" } });
    expect(sessionWriteRoute("s1", null, { chronicler: true })).toEqual({
      path: "/notes/new",
      query: { session: "s1", recap: "1", chronicler: "1" },
    });
  });
});
