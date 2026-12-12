// Public ICS feed consumed by players' calendar apps (Google / Apple / Outlook).
//
// Those clients can't attach a Supabase JWT when subscribing to an ICS URL, so
// JWT verification is turned off at the gateway via
// `[functions.ical-feed] verify_jwt = false` in `supabase/config.toml`
// (per-function `config.toml` files inside the function directory are NOT read
// by `supabase functions deploy`). Security is the random per-campaign
// `ical_token` in the URL path.
//
// WHAT IT CARRIES, AND WHY THAT CHANGED. The feed used to be confirmed
// sessions only. That is the state a calendar is *for*, but it is not when
// players look: most of the party opens Grimoire on session day, so a date the
// DM suggested on Tuesday reached nobody until it was already settled — the
// suggestion was invisible during the only window in which answering it does
// any good. Proposed dates are now published too, as TENTATIVE, TRANSPARENT
// (they must not book the evening out) and labelled in the SUMMARY, which is
// the only marker that survives a month-view truncation. See _shared/ics.ts.
//
// Both states are the same `campaign_sessions` row (a planned evening, #1437)
// and so share one UID, the session's id: a client that stored the suggestion
// replaces it when the DM confirms, rather than leaving the player with two
// evenings booked. A planned session that was played or deleted is simply not
// emitted, and a subscribed calendar is replaced wholesale on each poll, so
// dropping one is how it disappears.
//
// A CADENCE (#1213) is one recurring event (RRULE) rather than an event per
// evening, so it reaches as far ahead as a player scrolls. Every deviation
// (`campaign_sessions.replaces_date`, a moved, renamed or played evening) and
// every cancelled one (`session_cadences.skipped_dates`) is an EXDATE on the
// evening it replaced: a cancelled evening drops out, a moved one is its own
// row's event below, and a renamed one ('regular' status) is its own event at
// the rhythm's time.
//
// Still never published: notes on cancelled or past sessions, per-player
// availability, or anything else a campaign member has not already been shown.
// The token is shared by the whole party, so the feed must hold nothing that
// distinguishes one member from another — the per-player RSVP path is the
// emailed invitation instead (see session-rsvp).
import { withErrorReporting } from "../_shared/observability/report.ts";
import { createClient } from "@supabase/supabase-js";
import { buildSessionFeed, renamedEveningEvent, type IcsSeries, type IcsSessionEvent } from "../_shared/ics.ts";
import type { CadenceRule } from "../_shared/cadence.ts";
import { isChildAccount } from "../_shared/accountGate.ts";

const RESPOND_URL = "https://app.dungeongrimoire.com/play/settings";

/** A planned `campaign_sessions` row: `schedule_status`, `scheduled_on` and the length are set by the schedule check. */
interface SessionRow {
  id: string;
  title: string | null;
  schedule_note: string | null;
  scheduled_on: string;
  scheduled_time: string | null;
  duration_minutes: number | null;
  schedule_status: "proposed" | "confirmed" | "regular";
  updated_at: string;
}

interface CadenceRow extends CadenceRule {
  id: string;
  title: string;
  start_time: string;
  duration_minutes: number;
  skipped_dates: string[];
  updated_at: string;
}

interface CampaignRow {
  id: string;
  name: string;
  user_id: string;
}

Deno.serve(withErrorReporting(async (req: Request) => {
  if (req.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  // Extract token from URL path: /functions/v1/ical-feed/<token>
  const url = new URL(req.url);
  const pathParts = url.pathname.split("/").filter(Boolean);
  const token = pathParts[pathParts.length - 1];

  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
    return new Response("Not Found", { status: 404 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Look up the campaign by ical_token
  const { data: campaign, error: campErr } = await supabase
    .from("campaigns")
    .select("id, name, user_id")
    .eq("ical_token", token)
    .single<CampaignRow>();

  if (campErr || !campaign) {
    return new Response("Not Found", { status: 404 });
  }

  // A child account (#919) never publishes a link-shareable surface — the
  // token alone would otherwise hand any holder a standing read on a child's
  // schedule with no parental gate in the way. Respond exactly as for an
  // unknown token so this feed can never be used to learn which owners are
  // children. Fails CLOSED: a lookup error refuses to serve rather than risk
  // publishing one.
  try {
    if (await isChildAccount(supabase, campaign.user_id)) {
      return new Response("Not Found", { status: 404 });
    }
  } catch (e) {
    console.error("ical-feed: child-account check failed:", e);
    return new Response("Not Found", { status: 404 });
  }

  // Planned sessions not yet played, future only (today inclusive). A planned
  // evening is a session with a schedule status that has not started and has
  // no played date; a played one stops being a plan.
  const todayIso = new Date().toISOString().slice(0, 10);
  const { data: sessions, error: sessErr } = await supabase
    .from("campaign_sessions")
    .select("id, title, schedule_note, scheduled_on, scheduled_time, duration_minutes, schedule_status, updated_at")
    .eq("campaign_id", campaign.id)
    .not("schedule_status", "is", null)
    .is("started_at", null)
    .is("played_on", null)
    .gte("scheduled_on", todayIso)
    .order("scheduled_on", { ascending: true });

  if (sessErr) {
    console.error("ical-feed sessions error:", sessErr);
    return new Response("Internal Server Error", { status: 500 });
  }

  const rows = (sessions ?? []) as SessionRow[];

  const { data: cadence, error: cadErr } = await supabase
    .from("session_cadences")
    .select("id, title, repeat, every_weeks, weekday, week_of_month, start_time, duration_minutes, starts_on, ends_on, skipped_dates, updated_at")
    .eq("campaign_id", campaign.id)
    .maybeSingle<CadenceRow>();
  if (cadErr) {
    console.error("ical-feed cadence error:", cadErr);
    return new Response("Internal Server Error", { status: 500 });
  }

  // Every evening a session replaced (moved, renamed or played, past ones
  // included: the series still holds those evenings) plus every evening the
  // DM cancelled. The EXDATE is the only thing that takes the evening off the
  // player's calendar.
  let exdates: string[] = [];
  const deviationStamps: string[] = [];
  if (cadence) {
    const { data: deviations, error: devErr } = await supabase
      .from("campaign_sessions")
      .select("replaces_date, updated_at")
      .eq("campaign_id", campaign.id)
      .not("replaces_date", "is", null);
    if (devErr) {
      console.error("ical-feed deviations error:", devErr);
      return new Response("Internal Server Error", { status: 500 });
    }
    exdates = [
      ...(deviations ?? []).map((d) => d.replaces_date as string),
      ...cadence.skipped_dates,
    ];
    // A deviation changes the feed too, so it must move the ETag. A skipped
    // date moves `session_cadences.updated_at`, which is stamped below.
    deviationStamps.push(...(deviations ?? []).map((d) => d.updated_at as string));
  }

  const stamps = [...rows.map((r) => r.updated_at), ...deviationStamps, ...(cadence ? [cadence.updated_at] : [])];
  const lastModDate = stamps.length > 0
    ? new Date(stamps.reduce((max, r) => r > max ? r : max, stamps[0]))
    : new Date();
  const lastModified = lastModDate.toUTCString();
  const etag = `"${lastModDate.getTime().toString(36)}"`;

  // Conditional GET support
  if (req.headers.get("If-None-Match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Last-Modified": lastModified } });
  }

  const series: IcsSeries | null = cadence
    ? {
      id: cadence.id,
      title: cadence.title,
      rule: cadence,
      time: cadence.start_time,
      durationMinutes: cadence.duration_minutes,
      exdates,
    }
    : null;

  // A session may be unnamed: it reads as the rhythm's name, else "Session".
  const fallbackTitle = cadence?.title ?? "Session";
  const events: IcsSessionEvent[] = rows.flatMap((s): IcsSessionEvent[] => {
    const title = s.title ?? fallbackTitle;
    if (s.schedule_status === "regular") {
      const renamed = series ? renamedEveningEvent({ id: s.id, title, notes: s.schedule_note, scheduled_on: s.scheduled_on }, series) : null;
      return renamed ? [renamed] : [];
    }
    return [{
      id: s.id,
      title,
      notes: s.schedule_note,
      date: s.scheduled_on,
      time: s.scheduled_time,
      durationMinutes: s.duration_minutes,
      status: s.schedule_status,
    }];
  });

  const body = buildSessionFeed({
    campaignName: campaign.name,
    events,
    series,
    now: new Date(),
    respondUrl: RESPOND_URL,
  });

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar;charset=utf-8",
      "Content-Disposition": `attachment; filename="${campaign.name.replace(/[^a-z0-9]/gi, "_")}_sessions.ics"`,
      "Cache-Control": "public, max-age=3600",
      ETag: etag,
      "Last-Modified": lastModified,
    },
  });
}));
