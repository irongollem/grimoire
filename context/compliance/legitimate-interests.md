# Legitimate Interests — Register

The balancing test behind every purpose the privacy policy claims under GDPR
Art. 6(1)(f). Companion to `context/compliance/retention.md` (how long we keep
things) and `data-subject-rights.md` (what happens when someone asks).

**Why this file exists.** Legitimate interest is the only lawful basis that
requires *us* to have done the reasoning. Consent is evidenced by the user's
click and contract by the contract; LI is evidenced by nothing at all unless it
is written down. Art. 5(2) makes us accountable for demonstrating it, and
"we thought about it at the time" is not a demonstration. A basis asserted in
the public policy with no test behind it is the same failure mode retention.md
describes: it looks decided and is not.

Each entry answers three questions — the **purpose** (what interest is being
pursued), the **necessity** (why nothing less intrusive achieves it), and the
**balance** (why it does not override the person's rights). Positions are dated
because they can be revisited.

**The register is complete as of 14 Aug 2026**: the privacy policy's §3 table
claims legitimate interest seven times, and there are seven entries below (an eighth, §8, waits on the matching policy row, which lives in the marketing repo). That
is the invariant to preserve — a new legitimate-interest row in the policy
without an entry here puts us back where #732 found us, asserting a basis with
no test behind it. Add the entry in the same change as the policy row, not
afterwards.

## 1. Contacting a user about a fault that affected their account

*Decided 14 Aug 2026, alongside the #727 fix.*

- **Purpose.** Telling someone that a specific defect hit their account, and
  what was done about it. The trigger case: a lost session rendered a fully
  empty app rather than an error, so an affected user could only conclude that
  Grimoire does not work. They cannot report what they cannot see, and we found
  it in our own logs rather than from a report.
- **Necessity.** There is no in-app route to a user who has stopped opening the
  app, which is precisely the population affected by a fault that makes the app
  look broken. A status page or release note reaches people already engaged.
  Email is the only channel that reaches the person the defect drove away.
- **Balance.** This is what a reasonable user expects: being told when something
  broke on their account is closer to a service obligation than an intrusion,
  and its whole content is an admission against our own interest. It is narrow
  (only users the fault demonstrably touched), it carries nothing commercial,
  and it is easy to stop. The data used is the account email already held under
  contract — nothing new is collected and nothing is shared. **Not overridden.**

## 2. Asking a user about their experience of the service

*Decided 14 Aug 2026.*

- **Purpose.** Asking someone who tried Grimoire, and particularly someone who
  stopped, what their experience was — so the product can be fixed by evidence
  rather than by guessing.
- **Necessity.** In-app prompts and analytics only reach people who are still
  here, and aggregate analytics at this scale is close to useless — a handful of
  accounts supports no funnel and no cohort. The people whose opinion carries
  the most information are exactly the ones no in-product mechanism can reach.
  Asking them directly is the least intrusive method that works, and it is one
  message rather than an ongoing programme.
- **Balance.** The weight here is real but small: an unexpected email is a minor
  intrusion, and the person did not ask to be asked. Against that, the message
  is individual rather than bulk, carries no offer, promotion or upgrade pitch,
  contains no tracking pixel, comes from a human address, and stops permanently
  on a one-line reply. **Not overridden — but only while those conditions hold.**
  Adding a product pitch, a tracking pixel, or bulk-sending tooling turns this
  into direct marketing, at which point Art. 6(1)(f) is no longer the question
  and ePrivacy consent is (Telecommunicatiewet 11.7 for us as a Dutch sender;
  PECR reg. 22 and UCA Art. 3(1)(o) for UK and Swiss recipients). The
  soft-opt-in exemptions in all three are built around an existing *sale*, so
  they do not cover users who have never paid.

*Tooling (14 Oct 2026).* Admin → Users groups accounts by use (new, active,
exploring, lapsed, bounced) and offers an **Email** link per row that opens the
admin's own mail client on a pre-filled draft from an editable template. That is
deliberately a draft per person, sent by hand from a human address, so it stays
inside the conditions above; a "send to all" button would not. What the template
may say was decided the same day: a list of what is new since the person left is
a reason to come back, which is a pitch, and the privacy policy promises these
emails carry none. So the default draft asks for feedback and points at the
Discord, and its `{{highlights}}` placeholder fills in only for an account that
opted in to news (below); for everyone else it renders as nothing.

**News and updates are not a legitimate interest at all.** They are direct
marketing, so they rest on consent (Art. 6(1)(a); Telecommunicatiewet 11.7):
an unticked box at signup and a toggle in account settings, recorded in
`notification_preferences.email_product_news` with a server-stamped
`product_news_consented_at` (`20261014210515`). Unticked by default because a
pre-ticked box is not consent (CJEU C-673/17, Planet49). Every news email must
also carry a way to stop.

**The objection record.** The two email purposes above rely on being genuinely
stoppable, so a request to stop has to outlive the person who received it.
Whatever form that record takes, it holds an email address indefinitely for the
sole purpose of never using it again — which is lawful and expected, and is the
one case where keeping data *is* the way to honour the objection. See the
matching row in `retention.md`.

## 3. Cookieless visitor statistics

*Decided 14 Aug 2026, issue #645.*

- **Purpose.** Knowing how many people reach the app, which screens they open,
  and on what kind of device — so that decisions about what to fix are made on
  evidence rather than guesswork. The immediate question it exists to answer:
  new accounts appear to arrive on phones and leave, and nothing in the product
  could confirm or refute that.
- **Necessity.** The alternatives are all *more* intrusive, not less. A product
  analytics suite with funnels and session replay would answer the question in
  more detail while storing an identifier on the device, profiling across
  visits, and recording what is on screen — screens which here hold the user's
  own campaign writing. Server logs, the other option, hold full IP addresses.
  Cookieless aggregate counting is the weakest tool that answers the question,
  and it was chosen *because* it is the weakest.
- **Balance.** Nothing is stored on the device, so ePrivacy Art. 5(3) does not
  engage and there is nothing for the user to consent to or refuse; no profile
  is built, no identifier persists between visits, and no advertising network is
  involved. URLs are reduced to their route shape in the browser before sending,
  so neither the ids of a user's own content nor anything they typed into a
  search box reaches the processor — the same reduction #644 applies to Sentry.
  What remains is aggregate and anonymous. **Not overridden.** The condition
  this depends on is the absence of storage and identity: adding cookies,
  persistent visitor ids, session replay, or a join to account identity would
  make this a different processing operation needing its own analysis, and
  almost certainly consent.

## 4. Preventing abuse and ensuring security

*Written 14 Aug 2026, issue #732. The controls predate it; the reasoning did not.*

- **Purpose.** Bounding what a single account can spend or trigger in a burst.
  The gates stand in front of things that cost real money or real credibility:
  paid AI provider calls, outbound email to a whole party, an issue-writing
  GitHub token, and the account export — which is the app's most expensive
  single read and, on a stolen session, the fastest route to a whole account in
  one file.
- **Necessity.** Two datasets, both minimal. `rate_limit_events` holds
  `user_id, action, created_at` and nothing else, for 25 hours — barely longer
  than the longest window it enforces (`data_export`, one hour).
  `abuse_guard_trips` holds a spend figure, a window figure and an account age,
  for 180 days. **No IP address, no user-agent and no device fingerprint is
  captured anywhere in the app**, which matters because those are what an abuse
  system normally reaches for first. The account id is already known under the
  contract, so this creates no new identifier and builds no new profile; there
  is no less-intrusive way to count a per-account rate than to count it per
  account.
- **Balance.** Users expect a service to have fraud and burst controls, and the
  data is a counter rather than a behaviour record — what was done, not what was
  written. Retention is short enough that the events cannot become a history.
  The one place a security control could collide with a data-subject right is
  handled explicitly at the source: the `data_export` budget is documented in
  `supabase/functions/_shared/rate-limit.ts` as generous enough that a real
  person never notices and tight enough to stop a bulk-read loop, on the
  principle that **a denied request costs the subject a wait, never the right**
  — Art. 12(3) allows a month; the limit resets in an hour. **Not overridden.**
- **Bot check on the auth forms** *(added 2 Oct 2026; in the code, not yet
  switched on in production, see `docs/auth-captcha.md`)*. Sign-in, sign-up and
  password reset each carry a Cloudflare Turnstile token that Supabase Auth
  verifies. The purpose is the same one as above, moved to the only three calls
  a visitor can make with no account at all, where a per-account counter has
  nothing to count. It changes the sentence in bold under Necessity in one
  respect: the app still stores no IP address, user-agent or fingerprint, but
  the challenge runs in the visitor's browser against
  `challenges.cloudflare.com`, so **Cloudflare processes the IP address and
  browser signals of everyone who opens an auth form**, signed in or not.
  Cloudflare is already a processor here (the asset CDN), and the widget is
  loaded only on the four auth forms, never inside the app. Still to do before
  it is switched on: name Turnstile in the privacy policy (marketing repo), and
  read Cloudflare's Turnstile privacy terms for what it retains and whether the
  widget stores anything on the device, which decides whether the policy's
  cookie section needs a line as well.
- **Current state, so this is not read as more than it is.** The velocity guard
  is configured off (`abuse_guard_config.enabled = false`, `enforce = false`) and
  ships that way deliberately per #467, pending real usage data to tune
  thresholds. Today the live processing is the rate limiter alone.

## 5. Automatic error reporting

*Written 14 Aug 2026, issue #732. Design shipped with #644.*

- **Purpose.** Knowing that the app broke, where, and for how many people,
  without waiting to be told.
- **Necessity.** Waiting to be told demonstrably does not work. The session
  fault in #727 left a real user looking at an empty app for 35 minutes; it was
  never reported, and was found in server logs days later. The account id in
  particular earns its place: it is what distinguishes "one person hit this"
  from "everyone is hitting this", which changes the response entirely. It is an
  internal identifier that means nothing without our database.
- **Balance.** The scrubbing *is* the balance, and it is two independent layers
  on the assumption that the first one failed. At collection,
  `dataCollection` in `src/lib/observability/sentry.ts` switches off user info,
  cookies, request and response headers, HTTP bodies, URL query parameters,
  GraphQL documents and variables, gen-AI inputs and outputs, database query
  data, and stack-frame variables — the last because a generator's frame holds
  the whole prompt. Then `_shared/observability/scrub.ts` walks the entire event
  and redacts every surviving string: email addresses, JWTs (one is a working
  session), auth headers, uuids and provider key shapes, bounded at 4096
  characters. It is deny-by-key rather than an allowlist precisely so that a
  field added by a future SDK version arrives already filtered. No session
  replay, no tracing. **Not overridden** — and the condition is written at the
  source: that module's header states that widening its deny lists is a change
  to a published legal statement, not a tweak.

## 6. AI usage logging for pricing calibration

*Written 14 Aug 2026, issue #732. The entry where our interest is commercial
rather than protective, which is worth saying rather than glossing.*

- **Purpose.** Knowing what a generation actually cost, so that the credit price
  can be set against real provider costs instead of a guess.
- **What this covers, and what it does not.** Calibration is served by
  *metering*, not by content: `ai_credit_ledger` rows carry model, provider,
  token counts, image count and an `is_byok` flag (history only, no longer written), and **no prompt text at all**.
  Those columns already exist to charge the user under the contract, so the
  calibration use is a further use of data lawfully held for a compatible
  purpose in the same context (Art. 6(4)) rather than a fresh collection.
  Prompt text lives elsewhere — `ai_generation_jobs.request_json`,
  `image_generation_jobs.prompt` — for a different reason entirely, namely
  delivering and retrying the generation the user asked for, which is contract
  performance. It is cleared at 90 days by `scrub-stale-ai-prompt-content`. It
  is **not** the basis for calibration and must not quietly become it.
- **Necessity.** Credits sell at a fixed price against variable provider costs
  (roughly €0.0025 per credit at present). Without per-generation token counts
  there is no way to tell whether a price sits above or below cost, and the
  alternatives are to guess or to over-charge as insurance. Nothing less
  intrusive answers the question, because the question *is* what it cost.
- **Balance.** The interest here is ours and it is commercial, so it deserves
  the harder look. It survives because what is processed is metering rather than
  content, because it is already held to bill the same person, and because no
  profile is built and nothing is shared. **Not overridden** — with an honest
  operational limit: an Art. 21 objection to the *calibration* use could be
  honoured by excluding that account's rows from analysis without touching
  billing, since the same rows serve both. There is no mechanism for that today,
  and building one is worth doing when someone asks, not before.

## 7. Acting on bug reports and feature requests

*Written 14 Aug 2026, issue #732. Storage design shipped with #634.*

- **Purpose.** Being able to act on a report: to see what the reporter saw, and
  to go back to them if the report does not stand on its own.
- **Necessity.** A screenshot is the part that carries real risk, since a user
  photographs whatever was on screen, and it is accordingly the part with the
  shortest life — 90 days, against 365 for the row. Identity is needed because
  a bug report frequently cannot be reproduced without asking one more question.
- **Balance.** The person initiates this, so nothing about it is unexpected —
  though that initiating act is *not* consent, and calling it consent would be
  wrong: the text of a published issue cannot be un-published on withdrawal, and
  a fix would not be reverted because someone changed their mind. Legitimate
  interest with a voluntary trigger is the honest label. The minimization is the
  split: what the user wrote goes to the public repository, while their identity
  and screenshot stay in our database and the issue refers to them by number
  rather than by name. The policy warns, in terms, that the text reaches the
  open internet. Until the issue exists the text waits on the row, so a filing
  GitHub refuses is not lost, and it is cleared once the issue holds it
  (`20261025225737`). **Not overridden.**
- **The failure this design already had.** #634 found the screenshots stored
  with no `{userId}/` prefix, so `delete-account` could never find them — a
  retention and erasure promise silently broken by a storage layout, not by a
  policy. Worth remembering when weighing any future "we only keep it briefly"
  claim: the claim is only as true as the mechanism that enforces it.

## 8. Anonymous usage counters

*Decided 15 Dec 2026, #1437 d1. The policy row lives in the marketing repo and is the maintainer's to add; the proposed sentence is in `context/features/usage-counters.md`.*

- **Purpose.** Knowing which screens and which named actions (start a fight,
  take a rest, pick a search result) people use, and on which screens a click
  seems to do nothing or is repeated in frustration, so the product is fixed
  from evidence rather than counted by hand.
- **Necessity.** §3 already answers "how many reach the app" at the processor,
  but it cannot be queried by action and has no click signal. Session replay
  would answer the click question in more detail and is the thing §3 and §5 say
  must not be introduced, because it records the DOM and the DM's secrets are
  on it. A counter keyed on `(week, kind, name, lens)` is the weakest tool that
  answers the question, and was chosen because it is the weakest.
- **Balance.** `public.usage_counters` has no user, campaign, entity, IP,
  device or timestamp column: only a Monday date, one of four kinds, a route
  name or one of fourteen fixed action names, `dm` or `player`, and a count.
  Nothing is stored on the device; counts live in memory and are flushed in one
  batch every few minutes or when the tab is hidden. A route is its router name
  (`npc-detail`), never its path or query. The click detectors are our own and
  report only a kind: they never read an element's text, id, class or position.
  A child account sends nothing (checked in the client and again in the RPC),
  and so does the admin's own account. Cells under 5 are not shown to the
  admin, the table is deny-all, and rows are deleted after 26 weeks.
  **The one adjacency:** the write goes through `record_usage()`, which is
  rate limited per account through `check_rate_limit`, so `rate_limit_events`
  holds "this account flushed" for 25 hours (§4), and a second bucket,
  `usage_new_cell` (at most 60 new cells per rolling 24 hours, so one account
  cannot fill the week's table), is kept for the same 25 hours
  (`rate_limit_events` retention, `20260621000008`). Those rows say that a
  flush or a new cell happened and never what it held; no counter row ever receives an account id.
  **Not overridden.** The condition this depends on is the same as §3: adding a
  user id, a campaign id, an element's text or selector, a finer timestamp, or
  session replay would make this a different operation needing its own
  analysis, and almost certainly consent.
