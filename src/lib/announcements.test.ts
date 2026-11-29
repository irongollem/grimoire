import { describe, expect, it } from "vitest";
import { ANNOUNCEMENTS, pendingAnnouncements, type Announcement } from "@/lib/announcements";

const a = (id: string, publishedAt: string, audience: Announcement["audience"] = "dm"): Announcement =>
  ({ id, audience, title: id, body: "", publishedAt });

describe("pendingAnnouncements", () => {
  const all = [a("b", "2026-10-02"), a("a", "2026-09-01")];

  it("lists undismissed announcements oldest first", () => {
    expect(pendingAnnouncements(all, "dm", new Set(), "2026-01-01T00:00:00Z").map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("drops dismissed ones", () => {
    expect(pendingAnnouncements(all, "dm", new Set(["a"]), "2026-01-01T00:00:00Z").map((x) => x.id)).toEqual(["b"]);
  });

  it("skips announcements published before the account existed", () => {
    expect(pendingAnnouncements(all, "dm", new Set(), "2026-09-15T00:00:00Z").map((x) => x.id)).toEqual(["b"]);
  });

  it("shows an announcement to an account created before it, not to one created at the instant it was published", () => {
    const published = [a("p", "2026-10-02")];
    expect(pendingAnnouncements(published, "dm", new Set(), "2026-10-01T23:59:59Z")).toHaveLength(1);
    expect(pendingAnnouncements(published, "dm", new Set(), "2026-10-02T00:00:00Z")).toHaveLength(0);
  });

  // Bug caught: a DM notice whose button opens Campaign settings shown to a player, who cannot open it.
  it("keeps each notice to its own shell", () => {
    const mixed = [a("for-dm", "2026-10-02", "dm"), a("for-player", "2026-10-03", "player")];
    expect(pendingAnnouncements(mixed, "player", new Set(), null).map((x) => x.id)).toEqual(["for-player"]);
    expect(pendingAnnouncements(mixed, "dm", new Set(), null).map((x) => x.id)).toEqual(["for-dm"]);
  });

  it("shows everything when the account date is unknown", () => {
    expect(pendingAnnouncements(all, "dm", new Set(), null)).toHaveLength(2);
  });
});

describe("ANNOUNCEMENTS", () => {
  // Bug caught: a player sent to a DM route (or the reverse) by a notice's button, which the route guard bounces.
  it("points a player's notice at the player portal and a DM's away from it", () => {
    for (const x of ANNOUNCEMENTS) {
      if (!x.action) continue;
      expect(x.action.to.startsWith("/play"), x.id).toBe(x.audience === "player");
    }
  });

  it("never reuses an id", () => {
    const ids = ANNOUNCEMENTS.map((x) => x.id);
    expect(ids.length).toBe(new Set(ids).size);
  });
});
