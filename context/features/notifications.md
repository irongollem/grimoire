# Email Notifications

Email is for **planning between sessions, never for play.** One event exists:

| Event                | Fires when…                                                         | Recipients                                    |
| -------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| **Session scheduled** (`type: "session_scheduled"`, body `{ session_id }`) | A DM presses **Schedule a session** on the Sessions page (a planned `campaign_sessions` row, #1437) | All `campaign_members` with `role = 'player'` |

A campaign's **regular evenings** (its cadence, #1213, see [sessions.md](sessions.md#scheduling-the-cadence-1213)) send nothing: they are nothing to answer. Only a deviation is asked: a *moved* evening goes out as an ordinary scheduled session through this email. A *cancelled* regular evening, and a player's "I can't make it", send no email: there is nothing to answer, so the in-app announcement and the calendar feed carry the first, and the DM's screens the second. There is no reminder email before a regular evening; the recurring event in the player's own calendar does that.

Anything shared during play (a note, a handout, a reveal) reaches players in
the app instead: journal unread dots, live sync, the campaign announcement.
A shared-note email existed until 4 Oct 2026, and #970 briefly added a handout
email beside it; both were removed because a DM shares those mostly mid-session,
with everyone at the table, where an email per share is noise. Do not add an
email for anything that happens at the table.

The session email is **opt-out**: a missing `notification_preferences` row
means it is ON, and players toggle it off under **`/play/settings` → Email
Notifications** (`PlayerSettingsNotifications.vue`).

## Architecture — why client-invoked, not a DB trigger

The DM's action fires a **fire-and-forget** `supabase.functions.invoke` from
the browser (`notifySessionScheduled(sessionId)` in `src/composables/campaign/useEmailNotify.ts`):
`SessionScheduleDialog.vue` sends the created session's id, and also
posts the 📅 in-app `sendCampaignAnnouncement` chat message.

A `campaign_sessions` AFTER-trigger was considered and rejected on purpose:
**campaign backup restore** (`useCampaignBackup.ts`) inserts straight into the
table, and a trigger would mass-email every player about years-old planned sessions on
every restore. Losing coverage of non-UI write paths (MCP, REST) is
the accepted cost — do not "fix" this by adding a trigger.

## The edge function — `send-notification-email`

`supabase/functions/send-notification-email/index.ts`. The request body is a
*pointer*, never an authority:

1. Verifies the caller's JWT (`getUser()`), then that the caller is a
   `role = 'dm'` member of the session's campaign.
2. Re-derives recipients from DB state (the campaign's players); the caller is
   always excluded.
3. **Drops active child accounts** (`filterOutChildAccounts`, #919) before
   anything else touches the id list. A young player's account has no email
   of its own (see [young-players.md](young-players.md)), and this also stops
   an RSVP token being minted for an address nothing can ever answer from.
4. Filters through `notification_preferences` (missing row = opted in).
5. Rate-limits (`email_notify`: 30 invocations/hour/user — one invocation may
   email a whole party).
6. Resolves addresses server-side via `auth.admin.getUserById` — **player
   emails exist only in `auth.users` and must never reach the browser.**
7. Sends one email per recipient via Resend's REST API. Titles and names are
   HTML-escaped in `emails.ts` (pure module, vitest-covered).

A session email is **composed per recipient**, not once for the party, because
each carries that player's own RSVP token — see below.

## Answering a scheduled session from the email itself

The session email is the only place most of the party will see a suggested
date in time to act on it: they open Grimoire on session day, and by then the
DM has already had to pick. So the email carries two ways to answer, and both
land in `session_availability` exactly as the in-app toggle does.

**The token.** `issue_session_rsvp_invites(session_id, user_ids)` mints one
row in `session_rsvp_invites` per recipient (renamed from `session_proposal_invites` in #1437; deleting the session cascades its tokens away, so a token for a cancelled one-off answers as unknown) — a uuid capability, the same
shape as `campaigns.ical_token`. The table has RLS on and **no policies at
all**: nothing in the browser may read it, DMs included, because holding the
token is holding the right to answer in that player's name. Tokens are minted
after the opt-out filter, so nothing is issued for someone who will not be
mailed, and a failure to mint is non-fatal — the email still goes, minus the
buttons.

**Route 1 — two links** (`session-rsvp`, `verify_jwt = false`). "I'm in" and
"Can't make it", each `?token=…&answer=…`. GET renders a confirmation form and
only POST records, because corporate mail gateways and link scanners prefetch
every URL in a message, and unlike an unsubscribe a spurious answer is *wrong*
half the time — a phantom "I'm in" is how a DM books an evening nobody
attends.

The links point at the **app's origin** (`/api/rsvp`, `api/_rsvpRelay.ts`),
which relays to the Edge Function, not at the function itself. On the hosted
`*.supabase.co` domain the gateway rewrites a GET response's `text/html` to
`text/plain` and drops the charset, so a direct link showed players the page's
source (with "—" mangled to "â€”") and no buttons — nothing was ever recorded.
The relay restores `text/html; charset=utf-8`; the confirm form posts back to
the same URL. `APP_URL` on the Edge Function overrides the origin the mail
links to (defaults to production). A GET that reaches the function *without*
the relay's `X-Grimoire-Rsvp-Relay` header — a link in an invitation mailed
before the relay existed — is 302'd to the relay, so old mail works too.

**Route 2 — the invitation** (`session-rsvp-inbound`, `verify_jwt = false`).
The message also carries a `METHOD:REQUEST` iCalendar part built by
`_shared/ics.ts`, which is what makes Gmail, Apple Mail and Outlook draw
Accept / Maybe / Decline on the message. Its `ORGANIZER` is
`rsvp+<token>@<RSVP_INBOUND_DOMAIN>`, and every mail client copies `ORGANIZER`
verbatim into the `METHOD:REPLY` it sends back — so the reply identifies itself
by capability, never by a `From` header (forgeable, and rewritten by corporate
relays anyway). An inbound-email provider posts that reply to
`session-rsvp-inbound`, authenticated by `INBOUND_EMAIL_SECRET`.

**"Maybe" records nothing, on purpose.** Grimoire's availability is a boolean;
writing a tentative as a yes would tell the DM the player is coming, which is a
wrong answer given in that player's name. `availabilityFromPartstat` returns
null for `TENTATIVE`, `DELEGATED` and `NEEDS-ACTION`, and the endpoint answers
200 with a reason so the provider stops redelivering.

**Two secrets, and the graceful degradation between them.** Without
`RSVP_INBOUND_DOMAIN` the invitation is omitted entirely rather than sent with
an organizer address nobody reads — an invitation whose Accept goes nowhere is
worse than none, because the player believes they have answered. Without
`INBOUND_EMAIL_SECRET` the inbound function refuses everything with 503 rather
than accepting unauthenticated mail. The one-click links work either way.

Session emails link `/play/settings` (the RSVP toggles).

## Terms of Service notice (admin)

`send-terms-notice` is an admin-only edge function that emails accounts when the Terms of Service change. Body `{ dryRun?: boolean }`; it returns `{ configured, version, changes, pending, alreadyAccepted, alreadyNotified, previouslyFailed, sent, failed }`. A dry run only counts. Every count is as it stands after the call, so a real run's answer is the new status: `pending` is already reduced by `sent` and `alreadyNotified` increased by it.

- **Manual only, by design.** Terms change rarely, and an automatic email to every user fired from CI is easy to set off by mistake. An admin presses the button when `TERMS_VERSION` has been bumped and released.
- **Who gets it, and why.** Every account that has not yet accepted the current `TERMS_VERSION` (`user_subscriptions.terms_version`), because the in-app Terms gate will stop them at their next visit and the email tells them why. Never mailed: accounts with no email, young players' generated login addresses (`isChildLoginEmail`), and banned accounts.
- **No opt-out.** It is a notice about the reader's agreement with Grimoire, not a notification preference, so the footer says it cannot be switched off.
- **Idempotent per version.** After each attempt a `terms_notices (user_id, terms_version)` row is upserted: `sent_at` on success (that is what "notified" means, and the account is never mailed again), or only `failed_at` on failure. Running again, or a crash mid-run, never mails anyone twice. Failed addresses are retried, but last: recipients never attempted come first, then earlier failures oldest first, so a few permanently bad addresses cannot stall the send (`previouslyFailed` counts them, and the admin tab says so). The lookups page through `user_subscriptions` and `terms_notices` 1000 rows at a time, because PostgREST truncates one response at `max_rows`.
- **50 per run.** One invocation sends to at most 50 recipients, sequentially, to stay inside the function's time limit; `pending` says how many are left, and the admin runs it again. One `terms_notice_sent` audit row (`{ terms_version, sent, failed }`) is written per run that sent anything.
- **Wording.** The "what's new" list is `TERMS_CHANGES` in `_shared/consent.ts`, the same list the in-app Terms gate shows. Rewrite it in the same change as a `TERMS_VERSION` bump. The email itself is `_shared/termsNotice.ts`; email addresses are never returned or logged.

## Inactivity notice (admin)

`send-inactivity-notice` is an admin-only edge function that emails accounts unused for 12 months, as the first half of the retention rule in the privacy policy: still unused 30 days after the notice, an admin may delete the account. Body `{ dryRun?: boolean }`; it returns `{ configured, pending, previouslyFailed, sent, failed, batchSize }`. A dry run only counts. `pending` is as it stands after the call (recipients still due minus `sent`).

- **Manual only, by design.** An admin presses the button; deletion is a separate admin action after the 30 days.
- **Who gets it, and why.** The recipients come from the `inactivity_notice_recipients()` RPC (service role only), which holds every account whose retention state is `notice_due`. Never due: Pro, Tester and admin accounts, parents of a child account, banned accounts, and players seated in a campaign whose DM was active within 12 months. A child account's notice goes to the parent's address; when no parent address is found the row carries the child's reserved login address, which the function skips (`isChildLoginEmail`), as it does a missing email.
- **Real activity.** `last_active_at` is stamped by `touch_account_activity()`, which `src/main.ts` calls on `INITIAL_SESSION`, `SIGNED_IN` and `TOKEN_REFRESHED` through `src/lib/account/accountActivity.ts` (at most once an hour per user per tab, and the server also ignores a stamp within the hour). Any visit keeps the account.
- **Idempotent.** After each attempt `record_inactivity_notice(user, sent)` stores `sent_at` or `failed_at`. A notice counts as sent only while it is newer than the last activity, so an account that returns and goes quiet again is mailed again, and a crash mid-run never mails anyone twice. Never-attempted recipients come first, earlier failures last.
- **50 per run.** At most 50 recipients, sequentially; `pending` says how many are left. One `inactivity_notice_sent` audit row (`{ sent, failed }`) is written per run that sent anything.
- **Wording.** `_shared/inactivityNotice.ts` (adult and parent variants; the deletion date is the send date plus 30 days). It is a service notice with no marketing content. Email addresses are never returned or logged.

## Configuration (production)

Without configuration the function is deployed but inert (`{ configured:
false }` — the poll-meshy-jobs precedent). To activate:

```bash
supabase secrets set RESEND_API_KEY=re_...
supabase secrets set NOTIFY_FROM_EMAIL="Grimoire <notifications@dungeongrimoire.com>"  # optional, this is the default

# Optional — turns on the mail-app Accept/Decline route. Both or neither:
# the domain puts the token in the invitation's ORGANIZER address, the secret
# authenticates the provider webhook that brings the reply back.
supabase secrets set RSVP_INBOUND_DOMAIN=dungeongrimoire.com
supabase secrets set INBOUND_EMAIL_SECRET="$(openssl rand -hex 32)"
```

Then point an inbound route for `rsvp+*@<RSVP_INBOUND_DOMAIN>` at
`<project>/functions/v1/session-rsvp-inbound`, passing the secret as the
`X-Grimoire-Inbound-Secret` header or a `?secret=` query parameter — whichever
the provider can set. `session-rsvp-inbound/extract.ts` reads the webhook
shapes of the common providers (an explicit `ics` field, base64 attachments,
raw MIME) rather than binding to one.

The sending domain (`dungeongrimoire.com`) must be verified in the Resend
dashboard (DKIM + SPF DNS records) before Resend will accept the `from`.
Supabase itself offers SMTP only for **auth** emails (signup/reset) — there is
no Supabase-provided API for application email, hence Resend.

## DB

- `notification_preferences` (migration `20260805000002`): `user_id` PK →
  `auth.users`, `email_session_proposals` `default true`. Its
  `email_shared_notes` column was dropped by `20261004173539` with the note
  email. RLS: own-row only, all four verbs. Rows are created lazily
  on first toggle (`useNotificationPreferences.ts`), so existing accounts need
  no backfill.

## News and updates (opt-in)

`notification_preferences.email_product_news` is the one email toggle that is **off** when there is no row: it is consent to direct marketing, not a service email, so it exists only once the person turns it on (`20261014210515`). Two ways in: the unticked box under the Terms box on both account-creating forms (`SignupConsent`, carried as `product_news: "true"` in signup metadata and recorded by `private.record_signup_product_news()` on `auth.users` insert), and the "News and updates" toggle in account settings. `product_news_consented_at` is stamped by a trigger on every opt-in and cleared on withdrawal; the client never writes it, so it is the proof the consent rests on. A young player's account never carries the flag. Admin → Users shows who opted in, and the outreach draft's `{{highlights}}` fills in only for them. No news sender exists yet; when one is built it must read this column, and every message must say how to stop.
