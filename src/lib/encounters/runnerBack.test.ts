import { describe, expect, it } from "vitest";
import { runnerBackTarget } from "@/lib/encounters/runnerBack";

const site = { id: "s1", name: "The Barrow" };

describe("runnerBackTarget", () => {
  // Bug: "Back" went to the builder, so leaving a running fight took two presses.
  it.each([
    ["the dashboard", "/", null, "/", "Dashboard"],
    ["the encounter list", "/encounters", null, "/encounters", "Encounters"],
    ["the builder, so the site", "/encounters/e1", site, "/locations/s1/explore", "The Barrow"],
    ["the builder, so the list", "/encounters/e1", null, "/encounters", "Encounters"],
    ["the new-encounter form", "/encounters/new", null, "/encounters", "Encounters"],
    ["the run itself (a reload or a ?start replace)", "/encounters/e1/run?start=1", null, "/encounters", "Encounters"],
    ["nothing", null, null, "/encounters", "Encounters"],
    ["nothing, in a site", null, site, "/locations/s1/explore", "The Barrow"],
    ["the site's Play screen", "/locations/s1/explore", site, "/locations/s1/explore", "The Barrow"],
    ["another page", "/npcs?x=1", site, "/npcs?x=1", "Back"],
  ])("came from %s", (_name, back, fightSite, to, label) => {
    expect(runnerBackTarget(back, fightSite)).toEqual({ to, label });
  });

  it("never offers the builder", () => {
    for (const back of ["/encounters/e1", "/encounters/new", "/encounters/e1/run", null]) {
      expect(runnerBackTarget(back, null).to).not.toMatch(/^\/encounters\/./);
    }
  });
});
