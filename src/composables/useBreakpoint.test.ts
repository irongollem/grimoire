import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { aboveQuery, BAR_NAV_QUERY, belowQuery, BREAKPOINTS, type Breakpoint } from "./useBreakpoint";

describe("useBreakpoint queries", () => {
  it("measures in rem, the unit Tailwind's own breakpoints compile to", () => {
    // `lg:` is `(width >= 64rem)`. A px query here agrees with it only at a
    // 16px default font size, and disagrees for anyone who enlarged theirs.
    expect(aboveQuery("lg")).toBe("(width >= 64rem)");
    expect(belowQuery("lg")).toBe("(width < 64rem)");
    expect(aboveQuery("md")).toBe("(width >= 48rem)");
  });

  it("never states a breakpoint in pixels", () => {
    for (const bp of Object.keys(BREAKPOINTS) as Breakpoint[]) {
      expect(aboveQuery(bp)).not.toContain("px");
      expect(belowQuery(bp)).not.toContain("px");
    }
  });
});

describe("the bar-vs-sidebar nav rule (#575)", () => {
  const css = readFileSync(resolve(process.cwd(), "src/assets/theme.css"), "utf8");
  const variantQuery = (name: string) => css.match(new RegExp(`@custom-variant ${name} \\{\\s*@media ([^{]+?)\\s*\\{`))?.[1];

  it("asks whether any pointer is fine, never the primary pointer's type", () => {
    // A touchscreen laptop may report its primary pointer as coarse; with
    // `(pointer: coarse)` it got the phone bar at full width and lost every
    // area only the sidebar lists (a client report, 14 Dec 2026).
    expect(BAR_NAV_QUERY).toContain("any-pointer: fine");
    expect(BAR_NAV_QUERY).not.toMatch(/(^|[^-])pointer: coarse/);
  });

  it("is the same rule in the stylesheet and in script", () => {
    // Two rulers for one decision is how half a screen shows the bar and the
    // other half the sidebar.
    expect(variantQuery("barnav")).toBe(BAR_NAV_QUERY);
    expect(variantQuery("sidenav")).toBe("(any-pointer: fine) and (width >= 48rem)");
    expect(BAR_NAV_QUERY).toBe(`not (${variantQuery("sidenav")})`);
  });
});
