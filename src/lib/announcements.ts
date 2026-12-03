/**
 * One-off product announcements shown at the top of the DM shell and of the
 * player portal (AnnouncementBanner), each to the side it concerns. Each is shown once per account until dismissed; the
 * dismissal is stored server-side (announcement_dismissals), so it stays gone
 * on every device.
 *
 * To announce something: add an entry with a new, never-reused `id`. Entries
 * can be deleted once they are old; a stale dismissal row for a deleted id is
 * harmless.
 */
/** Which shell shows a notice: the DM's, or the player portal. */
export type AnnouncementAudience = "dm" | "player";

export interface Announcement {
  /** Stable and unique forever; it is the dismissal key. */
  id: string;
  /** Who it is for. A notice whose action is a DM page must not reach a player, and the reverse. */
  audience: AnnouncementAudience;
  title: string;
  body: string;
  /** ISO date. Accounts created after this never see it (nothing changed for them). */
  publishedAt: string;
  /** Optional link shown as the notice's action. */
  action?: { label: string; to: string };
}

export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: "2026-10-vellum",
    audience: "dm",
    title: "A new look for Dungeon Grimoire",
    body:
      "We've moved Dungeon Grimoire to a new look we prefer: Vellum, with Vellum Lamplight if you were using the dark theme. " +
      "If you prefer the old look, you can switch back to the Tome or Grimoire theme in your campaign settings.",
    publishedAt: "2026-10-02",
    action: { label: "Campaign settings", to: "/campaign/settings" },
  },
  // #1290: one field was both the public About and the backstory's opening, and the whole party could read it.
  {
    id: "2026-11-backstory-private-player",
    audience: "player",
    title: "Your backstory is private now",
    body:
      "Your character's About and the opening of your backstory used to be one text, and your whole party could read it. " +
      "They are now two. What you had written is kept as the opening of your backstory, which only you and your DM can read. " +
      "Your About, which the party sees, starts empty: write a few lines on your character's Lore tab if you want one.",
    publishedAt: "2026-11-29",
    action: { label: "My story", to: "/play/journal?tab=story" },
  },
  {
    id: "2026-11-backstory-private-dm",
    audience: "dm",
    title: "Backstories are private now",
    body:
      "A character's About and the opening of its backstory used to be one text, and every player at the table could read it. " +
      "They are now two. What your players had written is kept as each backstory's opening, which only that player and you can read. " +
      "Their About, which the party sees, starts empty until they write one.",
    publishedAt: "2026-11-29",
    action: { label: "Backstories", to: "/canon" },
  },
  // #1296 wave 3: the text a table typed in for each Artificer infusion (class_option_texts) went with the table.
  {
    id: "2026-12-artificer-infusions",
    audience: "dm",
    title: "Artificer infusions now come with their own text",
    body:
      "Every Artificer infusion now has a description of its own in Dungeon Grimoire, so there is nothing left to type in from a book. " +
      "Any infusion text your table added earlier has been replaced by it. " +
      "If you want an infusion to work differently at your table, make it a homebrew feature.",
    publishedAt: "2026-12-03",
  },
];

/**
 * The announcements an account still has to see in one shell, oldest first:
 * those for the other audience are left out, published after the account was
 * created are skipped (a new account has nothing to be told about), and
 * dismissed ones are gone. Pure, for testing.
 */
export function pendingAnnouncements(
  all: readonly Announcement[],
  audience: AnnouncementAudience,
  dismissedIds: ReadonlySet<string>,
  accountCreatedAt: string | null | undefined,
): Announcement[] {
  const created = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN;
  return all
    .filter((a) => a.audience === audience)
    .filter((a) => !dismissedIds.has(a.id))
    .filter((a) => Number.isNaN(created) || created < Date.parse(a.publishedAt))
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
}
