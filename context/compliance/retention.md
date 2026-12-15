# Retention — Register

The answer to "how long does Grimoire keep this, and what makes that true?" for
every category of data it holds. GDPR Art. 5(1)(e), issue #639, decided
10 Aug 2026. Companion to `context/compliance/data-subject-rights.md`, which
covers what happens when someone asks for their data *back* or *gone*; this file
covers what happens when nobody asks at all.

**Why this file exists.** Retention is the one obligation with no user on the
other end of it. Erasure has a request, export has a request, and both fail
loudly if the code is wrong. A retention period that was never decided fails
silently and looks identical to a table nobody visits — which is precisely how
Grimoire arrived at August 2026 with two enforced periods (AI prompt text,
bug-report screenshots) and 138 tables whose answer was "nobody has thought
about it yet". An undecided period is not neutral. In practice it resolves to
*forever*.

Positions are dated because they can be revisited. **Indefinite entries are
answers, not omissions** — the point of the register is that each category has a
decided answer, not that every number is small.

## 1. The register

| Category | What it is | Period | Mechanism |
| --- | --- | --- | --- |
| Account and authored content | Profile, subscription, preferences, consents, `account_activity`, and the ~104 tables holding campaigns, characters, NPCs, notes, art rows, memberships | **As long as the account is used**: 12 months unused brings a notice, and the account is deleted if still unused 30 days after it (exemptions in §2) | `private.account_retention()` works out who is due what; `send-inactivity-notice` mails; the admin deletes through `delete-account`, so the `on delete cascade` from `auth.users` does the rest (data-subject-rights.md §2) |
| Financial evidence | `ai_credit_ledger`, `purchase_consents` | **7 years** from the end of the financial year; anonymized earlier if the account is erased | `private.purge_expired_retention()` |
| Accountability log | `admin_audit_log` | **7 years**, same clock | `private.purge_expired_retention()` |
| Data-subject request log | `dsr_requests` | **7 years** from `received_at` — not `created_at`, which differs for the email channel | `private.purge_expired_retention()` |
| AI prompt text | `image_generation_jobs.prompt`, `ai_generation_jobs.request_json` | **90 days**, cleared in place | `scrub-stale-ai-prompt-content` (`20260804000005`) |
| Conversations with the model | `agent_sessions`, `agent_turns` (#1205): what an account typed to an AI-run table, what the model answered, and the tool calls between | **As long as the account is used**, like other authored content; sooner when the owner deletes the conversation or its campaign | Cascade from `auth.users` and from `campaigns`; the owner's own delete (`agent_sessions_delete`). Included in the data export through the `user_id` reference on both tables |
| Spoken lines and notes read aloud | The table's voice clips and a note's recording (R2 objects; `notes.reading_hash`), #1021 rows 18 and 19 | **While something points at them.** A note keeps only its current recording, and a recording no note points at is swept when a note or a campaign is deleted (the maintainer, 19 Nov 2026: "same as other content. If no one is referencing it anymore delete it") | `sweepNoteReadings` / the `sweep` action of `note-reading`; the table's clips go with their sitting (`_shared/agent/voiceClips.ts`) |
| What an AI-played party member lived through | `party_member_memories` (#1021 row 26): written when a character is played for its absent player, read by that player and the DM | **As long as the character and the campaign exist** | Cascade from `party_members`, `campaigns` and from the account of the DM at whose table it was written (`user_id`) |
| AI image jobs that produced nothing | `image_generation_jobs` where `status <> 'ready'` or no image | **90 days** | `private.purge_expired_retention()` |
| AI generation job receipts | `ai_generation_jobs` | **365 days** | `private.purge_expired_retention()` |
| Support | `bug_reports` screenshot / row | **90 / 365 days**; the report text only until its issue is filed | `purge-bug-report-data` (`20260809000002`); text cleared by `create-bug-report` (`20261025225737`) |
| Security telemetry | `abuse_guard_trips` | **180 days** | `private.purge_expired_retention()` |
| Rate-limit counters | `rate_limit_events` | **25 hours** | `purge-rate-limit-events` (`20260621000008`) |
| Invite tokens | `app_invites`, `campaign_invites` | **90 days** after the token stops working | `private.purge_expired_retention()` |
| Product signal | `feature_interest` | **365 days** | `private.purge_expired_retention()` |
| Usage counters | `usage_counters`: anonymous weekly counts of screens, named actions and click signals (#1437 d1); no account, campaign or entity column | **26 weeks** | `private.purge_expired_retention()` |
| Documentation gaps | `manual_gaps`: questions about the app that Ask's manual could not answer (#1253 follow-up) | **Indefinite** | — not personal data by construction: no account, campaign or session column, and the question is the model's rewording with names and campaign details left out (`20261123194159`) |
| Objection to being contacted | A request to stop receiving fault notices or experience questions — see `legitimate-interests.md` | **Indefinite**, deliberately | Kept precisely so the address is never used again; deleting it would re-enable the contact the person objected to. Not yet a table — hand-kept while the volume is three people, and the first thing to formalise if it stops being three |
| Deleted canon entries | `canon_trash` (#1255): a canon entry deleted from the Canon page, kept with a snapshot of what hung off it so the DM can restore it | **30 days** from `deleted_at` | `purge-canon-trash` (`20261123235700`) |
| Derived vectors | the eight `*_embeddings` tables | Lifetime of the row they describe | FK cascade from the source row |
| Shared library content | `library_*`, `sound_library`, `content_sources` | **Indefinite** | — not personal data |
| Rules catalogue and operator config | `plans`, `provider_config`, `ai_model_pricing`, `speech_voices` (the voice registry, #1272), the `class_*` policy tables, and the rest | **Indefinite** | — not personal data |

*The Pro waitlist stood here — `pro_waitlist`, its `disposable_email_domains`
signup guard, and the `checkout_config.pro_signup_open` switch that chose
between the waitlist form and the checkout buttons. Migration
`20260923181129` removed the whole apparatus on 23 Sep 2026, the day Pro
checkout opened, having never held a single row.*

The classification is asserted, not just written down: `retention_periods.test.sql`
fails if a table exists in `public` that is neither reached by the erasure
cascade nor named in that test's two lists. A new table now has to be given an
answer before the suite goes green.

## 2. The numbers that are not obvious

**An unused account was the one category whose answer was "forever".** Until
14 Oct 2026 the account row said "as long as the account exists", which for an
account its owner walked away from resolves to never. The decided period
(`20261014194554`): unused for 12 months, a notice; still unused 30 days after
the notice, deleted. Three choices in it are deliberate:

- **Activity is stamped by the app, not read from auth.** `last_sign_in_at` only
  moves on a fresh sign-in and a refresh token avoids one for months, so in
  production 25 of 36 accounts looked as if they were only ever used on their
  first day. `touch_account_activity()` stamps `account_activity.last_active_at`
  at most hourly; the table is deny-all, because an own-row write policy would let
  an account set its own date to 2999 and opt out of the period.
- **Activity after a notice cancels it without clearing anything.** The state
  compares the notice timestamp with the last activity, so a visit simply makes
  the notice stale, and the next 12 quiet months bring a fresh one.
- **Deletion has a person behind it.** The sender is admin-triggered (like the
  Terms notice) and so is the deletion, from Admin → Users, through the same
  `delete-account` erasure as every other deletion. Irreversible, so not a cron.
  The cost is that the period is only as punctual as the admin: the Users tab
  shows the counts due a notice and past one, which is the prompt.

Exempt, because deleting would be wrong or impossible: Pro, Tester and admin
accounts (`is_user_pro`); a parent of a live child account (`delete-account`
refuses it); a locked-out account (a "sign in to keep it" notice would be
untrue, and abuse cases are reviewed by hand); and a player seated in a
campaign whose DM has been active within the period, because their character is
part of a game that is still going. A child account's notice goes to the
parent's address. The public wording is section 5 of the privacy policy
(marketing repo).

**Seven years is measured from the end of the financial year, not from the row.**
Art. 52 AWR runs the clock from the close of the book year the transaction fell
in, so a ledger row from March 2026 is retained until 31 Dec 2033 and becomes
deletable on 1 Jan 2034 — nine months later than `created_at + 7 years` would
say. `private.retention_horizon(7)` truncates to the year and steps back, and
the pgTAP fixture is deliberately placed in the gap between the two readings, so
flattening it into an anniversary fails a test instead of deleting evidence
inside a period the law requires it to be kept.

**The far end of a retention period is an obligation too.** The seven years are
a floor set by tax law and a ceiling set by Art. 5(1)(e); until this migration
only the floor existed. `data-subject-rights.md` §5 named this as a gap in its
own words — "nothing yet *deletes* them at the end of it".

**Writing down a floor meant checking one.** "Kept for seven years" is a claim
about what *cannot* happen to a row in the meantime, and `purchase_consents` was
held back by RLS alone — SELECT-only policies over the default `ALL` grant
Supabase hands `anon`/`authenticated` on every public table. One accidental
write policy and a buyer could have deleted the record of their own consent, the
single row those seven years exist to preserve. `20260810000004` revokes the
writes on both evidence tables, the same second layer `bug_reports` was given at
birth and the older tables never got.

**180 days for `abuse_guard_trips` is a dispute window, not an operational one.**
The velocity guard reads a 24-hour window (`abuse_guard_config.window_hours`), so
the rows are operationally dead after a day. What keeps them is being able to
answer "why was my spending blocked" — from the user, or from a card issuer via a
chargeback, which Stripe allows up to 120 days after the charge.

**365 days for `feature_interest` makes the metric honest as a side effect.** The
table exists to count buy signal for unbuilt features. A click from a year ago
inflates that count with someone who has moved on, so the retention period and
the number's usefulness want the same bound. Expiring it is harmless precisely
because the click is repeatable.

**Invite expiry is measured from `expires_at` where there is one.** An invite
that was *used up* rather than timed out has no "spent at" timestamp, so it falls
back to `created_at` — an approximation, and the reason the period is 90 days
rather than something tighter. An invite with neither an expiry nor a use cap is
a standing open door and is never purged; that is a property of the invite, not
an oversight in the job. Note these rows carry a person's first name in `label`,
which is what makes them personal data at all.

## 3. Two tables that look alike and are not

`image_generation_jobs` and `ai_generation_jobs` are both "a record of an AI
generation", and they get opposite treatment.

`image_generation_jobs` **is the Gallery.** `useGalleryImages.ts` queries it
directly for `status = 'ready'` rows with an image, and that is the only place
those images are listed. A blanket period on this table would not be retention,
it would be deleting content people made and can still open. Only the rows that
produced nothing are bounded.

`ai_generation_jobs` **is a receipt.** `finalize_music_generation_job` attaches
the artifact to a `sounds` row *before* the job reaches `ready`, so the file is
already the user's content under `sounds/{userId}/ai/` and the job row points at
nothing that needs it. Deleting it at a year strands nothing — and there is no
status filter, because the stale-fail cron measures liveness in minutes, so a
row a year old is terminal whatever its `status` column says.

The lesson generalises: **whether a table is a log is a question about who reads
it, not about what its columns are called.** Check for a consumer before giving
a job/event/log table a period.

## 4. Known gaps

- **Storage objects have no period of their own.** Every retention rule above is
  a row rule. Files follow their owning row only where the row is what the app
  reads; a job row deleted at 90 days does not delete a file, which is safe today
  only because the bounded job categories are the ones that produced no file.
  Any future retention rule on a table with a storage path has to say what
  happens to the object, and `pg_cron` cannot do it in SQL — deleting a Supabase
  object needs the storage API.
- **The 7-year purges have never deleted anything.** The oldest ledger row is May
  2026, so the first real deletion is due in 2034. The horizon is covered by
  fixtures placed either side of it, which is the only evidence available until
  then; treat that test as load-bearing rather than decorative.
- **Nothing alerts if a job stops firing.** `cron.job_run_details` records
  failures and nobody reads it. A retention job that silently stopped would look
  exactly like a table that is simply growing.

## 5. Where the code lives

| Concern | File |
| --- | --- |
| The horizon, the guard exceptions, the purge, the schedule | `supabase/migrations/20260810000004_retention_periods.sql` |
| DSR request log — 7 years from receipt, and its own append-mostly guard | `supabase/migrations/20260811152817_dsr_request_log.sql` |
| Both sides of every boundary, and the "every table is classified" assertion | `supabase/tests/retention_periods.test.sql` |
| AI prompt-text scrub (90 days) | `supabase/migrations/20260804000005_ai_log_tamper_evidence.sql` |
| Bug-report screenshot and row purge (90/365) | `supabase/migrations/20260809000002_bug_report_privacy.sql` |
| Rate-limit purge (25 hours) | `supabase/migrations/20260621000008_rate_limit_events.sql` |
| The append-only guards these periods had to be let through | `supabase/migrations/20260808000001_account_deletion_erasure_path.sql` |
| What the user is promised | `src/pages/privacy.md` §5 in the `grimoire-marketing` repo |
