import { remapKeep as r, type IdMap } from "./campaignSerialization";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

interface SessionSource {
  campaign_sessions?: Row[];
  notes: Row[];
  /** Read only to fold into the session log; a file from before one session record (#1437 t8) carries them. */
  session_proposals?: Row[];
  session_availability?: Row[];
  session_cadences?: Row[];
}

export interface RestoredSessions {
  /** The log to insert, ids and campaign already pointing at the restored campaign. */
  sessions: Row[];
  /** The notes to insert, `session_id` remapped; none carries `session_num`. */
  notes: Row[];
  /** The players' answers, keyed by `session_id`, one per session (all are the restorer's). */
  availability: Row[];
  /** The table's rhythm with the regular evenings the plans cancelled. */
  cadences: Row[];
  /** Each session's recap note, set once both rows exist: a session is inserted before its notes. Old ids for notes. */
  recaps: { sessionId: string; noteId: string }[];
}

/**
 * Which note each session's recap was, by backup ids. A file from before `recap_note_id` (#1437) has the column on no
 * session: the earliest note written for each is taken, as the migration did for live data.
 */
function recapsByBackupSession(backup: SessionSource): Map<string, string> {
  const rows = backup.campaign_sessions ?? [];
  const noteIds = new Set(backup.notes.map((n) => n.id as string));
  if (rows.some((s) => "recap_note_id" in s)) {
    return new Map(rows.flatMap((s) => (noteIds.has(s.recap_note_id) ? [[s.id as string, s.recap_note_id as string] as const] : [])));
  }
  const earliest = [...backup.notes].sort(
    (a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)),
  );
  const out = new Map<string, string>();
  for (const note of earliest) {
    if (note.session_id && !out.has(note.session_id)) out.set(note.session_id, note.id);
  }
  return out;
}

/** The calendar day a legacy numbered note recorded: its real date, else the day it was written. */
function legacyPlayedOn(note: Row): string | null {
  const real = note.session_real_date;
  if (typeof real === "string" && /^\d{4}-\d{2}-\d{2}$/.test(real)) return real;
  return typeof note.created_at === "string" ? note.created_at.slice(0, 10) : null;
}

/**
 * Sessions and session notes for a restore. A restored copy never holds a running
 * session (the log allows one open session per campaign, and a copy is not the
 * game tonight), so an open one is closed at its own start, as the migration that
 * introduced the log closed the ones it carried over.
 *
 * A backup taken before the log existed has no `campaign_sessions` and numbers
 * its session notes with `notes.session_num`. Each such note becomes a session
 * of its own, titled by the note, exactly as that migration did for live data.
 */
export function restoreSessions(
  backup: SessionSource,
  idMap: IdMap,
  newCampaignId: string,
  userId: string,
  today: string,
): RestoredSessions {
  const folded = foldProposals(backup, idMap, today);
  const sessions: Row[] = (backup.campaign_sessions ?? []).map(({ recap_note_id: _recap, ...s }) => {
    const folding = folded.plans.get(s.id as string);
    const own = typeof s.title === "string" ? s.title.trim() : "";
    return {
      ...s,
      ...folding?.plan,
      // The session's own title stands; the plan's fills a blank one.
      ...(folding ? { title: own || folding.title } : {}),
      id: r(s.id, idMap),
      campaign_id: newCampaignId,
      user_id: userId,
      ended_at: s.ended_at ?? s.started_at ?? null,
    };
  });
  for (const planned of folded.planned) sessions.push({ ...planned, campaign_id: newCampaignId, user_id: userId });

  const recaps = [...recapsByBackupSession(backup)].map(([sessionId, noteId]) => ({
    sessionId: r(sessionId, idMap) as string,
    noteId,
  }));

  // `category` is dropped: notes no longer have one (a backup from before #1226 still carries it).
  const notes = backup.notes.map(({ session_num: legacyNumber, category: legacyCategory, ...note }) => {
    if (note.session_id) return { ...note, session_id: r(note.session_id, idMap) };
    if (legacyCategory === "session" && typeof legacyNumber === "number") {
      const title = typeof note.title === "string" ? note.title.trim() : "";
      const id = crypto.randomUUID();
      sessions.push({
        id,
        campaign_id: newCampaignId,
        user_id: userId,
        number: legacyNumber,
        title: title || null,
        played_on: legacyPlayedOn(note),
      });
      recaps.push({ sessionId: id, noteId: note.id });
      return { ...note, session_id: id };
    }
    return { ...note, session_id: null };
  });

  const sessionIds = new Set(sessions.map((x) => x.id));
  const availability = restoredAvailability(backup, folded.targets, idMap, sessionIds, newCampaignId, userId);
  const cadences = (backup.session_cadences ?? []).map((sc) => ({
    ...sc,
    id: r(sc.id, idMap),
    campaign_id: newCampaignId,
    user_id: userId,
    skipped_dates: skippedDates(sc.skipped_dates, folded.skipped),
  }));

  return { sessions, notes, availability, cadences, recaps };
}

type Plan = Record<string, unknown>;

interface Folded {
  /** Linked proposals: the plan columns (and the title the plan names) to lay onto the session, by its backup id. */
  plans: Map<string, { plan: Plan; title: string | null }>;
  /** Unlinked proposals still ahead: new planned sessions, id already remapped, keeping the proposal's id. */
  planned: Row[];
  /** Cancelled regular evenings still ahead. */
  skipped: string[];
  /** Backup proposal id -> the backup id of the session that stands for it (a kept proposal's own id when unlinked). */
  targets: Map<string, string>;
}

const planOf = (p: Row): Plan => ({
  scheduled_on: p.proposed_date,
  scheduled_time: p.proposed_time ?? null,
  // The old table had no checks here and its form could store a 0 (as the migration: anything not positive is four hours).
  duration_minutes: typeof p.duration_minutes === "number" && p.duration_minutes > 0 ? p.duration_minutes : 240,
  replaces_date: p.replaces_date ?? null,
  min_attendance: typeof p.min_attendance === "number" ? Math.max(p.min_attendance, 1) : 1,
  schedule_note: p.notes ?? null,
});

/**
 * An older file's `session_proposals`, folded the way migration 20261212142053 folded the stored rows. A linked
 * proposal that was not cancelled lays its plan on its session (a "proposed" one is "confirmed": it was started).
 * A past unlinked one lays its plan on the one held session played that day (its start's UTC date, or that date
 * twelve hours earlier for an evening west of UTC, else `played_on`), when there is exactly one and no other
 * proposal claimed it. An unlinked one still ahead becomes a planned session keeping the proposal's id.
 * A cancelled regular evening still ahead becomes a skipped date of the rhythm, and so does any other evening a
 * proposal moved away that no restored session stands for. Anything else is dropped: a past plan with no session
 * that day, or several, has no record it can safely join, and a cancelled one-off is no session.
 */
function foldProposals(backup: SessionSource, idMap: IdMap, today: string): Folded {
  const proposals = backup.session_proposals ?? [];
  const cadenceTitle = backup.session_cadences?.[0]?.title;
  const rhythmTitle = typeof cadenceTitle === "string" ? cadenceTitle : "Session";
  const plans = new Map<string, { plan: Plan; title: string | null }>();
  const planned: Row[] = [];
  const skipped: string[] = [];
  const targets = new Map<string, string>();

  const newest = (a: Row, b: Row) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")) || String(a.id).localeCompare(String(b.id));
  const titleOf = (p: Row): string | null => (typeof p.title === "string" && p.title !== "Session" && p.title !== rhythmTitle ? p.title : null);
  const lay = (p: Row, sessionId: string) => {
    targets.set(p.id as string, sessionId);
    // The newest proposal of a session wins (a merge can leave two); sorted newest first, so keep the first.
    if (!plans.has(sessionId)) {
      plans.set(sessionId, {
        plan: { ...planOf(p), schedule_status: p.status === "proposed" ? "confirmed" : p.status },
        title: titleOf(p),
      });
    }
  };

  // The held sessions of each day, for a past plan that was never linked to the one it became.
  const heldOn = new Map<string, Set<string>>();
  for (const s of backup.campaign_sessions ?? []) {
    for (const day of heldDays(s)) heldOn.set(day, (heldOn.get(day) ?? new Set()).add(s.id as string));
  }

  const kept = [...proposals].sort(newest).filter((p) => p.status !== "cancelled");
  // Linked plans first, so a past unlinked one never takes a session its own plan already names.
  for (const p of kept) if (p.session_id) lay(p, p.session_id as string);
  for (const p of kept) {
    if (p.session_id || typeof p.proposed_date !== "string") continue;
    if (p.proposed_date < today) {
      const held = [...(heldOn.get(p.proposed_date) ?? [])];
      if (held.length === 1 && !plans.has(held[0])) lay(p, held[0]);
      continue;
    }
    targets.set(p.id as string, p.id as string);
    planned.push({
      id: r(p.id, idMap),
      title: titleOf(p),
      ...planOf(p),
      schedule_status: p.status,
      created_at: p.created_at,
    });
  }
  // An evening a proposal moved away stays gone unless a restored session now stands for it: a cancelled one, a
  // move to a day that passed and joined nothing, the losing one of two proposals on one merged session.
  const standing = new Set(
    [...[...plans.values()].map((x) => x.plan.replaces_date), ...planned.map((x) => x.replaces_date)].filter((d) => typeof d === "string"),
  );
  for (const p of proposals) {
    if (typeof p.replaces_date === "string" && p.replaces_date >= today && (p.status === "cancelled" || !standing.has(p.replaces_date))) {
      skipped.push(p.replaces_date);
    }
  }
  return { plans, planned, skipped, targets };
}

/** The days a held session counts as played on: its start's UTC date and, for an evening west of UTC, the day before. */
function heldDays(s: Row): string[] {
  if (typeof s.started_at === "string") {
    const start = new Date(s.started_at);
    if (!Number.isNaN(start.getTime())) {
      return [...new Set([start.toISOString().slice(0, 10), new Date(start.getTime() - 12 * 3_600_000).toISOString().slice(0, 10)])];
    }
  }
  return typeof s.played_on === "string" ? [s.played_on] : [];
}

/** The rhythm's own skipped dates plus the cancelled evenings an older file carried, sorted and without repeats. */
function skippedDates(own: unknown, cancelled: string[]): string[] {
  const kept = Array.isArray(own) ? own.filter((d): d is string => typeof d === "string") : [];
  return [...new Set([...kept, ...cancelled])].sort();
}

/**
 * The players' answers. An older file keys them by `session_proposal_id`, which stands for the session the proposal
 * became (or is); an answer whose plan was dropped goes with it. Every row is re-attributed to the restorer, and a
 * session holds one answer per person, so the newest one per session stands.
 */
function restoredAvailability(
  backup: SessionSource,
  targets: Map<string, string>,
  idMap: IdMap,
  sessionIds: Set<unknown>,
  newCampaignId: string,
  userId: string,
): Row[] {
  const rows: Row[] = [];
  for (const a of backup.session_availability ?? []) {
    const { session_proposal_id: proposalId, ...rest } = a;
    const sessionId = typeof proposalId === "string" ? targets.get(proposalId) : a.session_id;
    if (typeof sessionId !== "string") continue;
    const restored = r(sessionId, idMap);
    if (!sessionIds.has(restored)) continue;
    rows.push({ ...rest, id: r(a.id, idMap), session_id: restored, campaign_id: newCampaignId, user_id: userId });
  }
  const newest = new Map<unknown, Row>();
  for (const row of rows) {
    const held = newest.get(row.session_id);
    if (!held || String(row.updated_at ?? "") >= String(held.updated_at ?? "")) newest.set(row.session_id, row);
  }
  return [...newest.values()];
}
