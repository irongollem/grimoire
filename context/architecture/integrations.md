# Third-Party Integrations

Every external system Grimoire talks to, who initiates the call, which
credential it uses, and what breaks when it's down. The one-screen overview
lives in [index.md](index.md); this doc is the per-provider detail.

**Reading rule for outages:** the frontend only ever talks directly to
Supabase, Spotify, Google Cast and the CDN. *Everything else* goes through an edge function, so a non-Supabase
provider outage always surfaces as a failing `functions.invoke()` call.

## AI generation (text · image · music · 3D)

```mermaid
flowchart LR
    fe["Frontend src/ai/*"]

    subgraph edgepath ["Server path (credit-metered)"]
        gen["generate-* edge functions<br/>_shared/textGen.ts · imageGen.ts"]
        credits["_shared/credits.ts<br/>reserve → settle/release<br/>(FIFO lots, ai_credit_ledger)"]
    end

    subgraph providers ["Providers"]
        openai["OpenAI<br/>chat · images · embeddings"]
        anthropic["Anthropic<br/>v1/messages"]
        gemini["Google Gemini<br/>text · image ('Nano Banana') ·<br/>Lyria music · embeddings"]
        meshy["Meshy<br/>image-to-3D (platform key only)"]
    end

    fe -- "functions.invoke()" --> gen
    gen --> credits
    gen --> openai & anthropic & gemini

    forge["forge-mini"] --> meshy
    cron["pg_cron every minute<br/>poll-meshy-jobs"] --> meshy
    cron --> bucket[("mini-models bucket<br/>(Meshy deletes assets after 3 days —<br/>poller must download in time)")]
```

- **Model choice is DB-driven**, not hardcoded: `provider_config` table, read
  by `_shared/provider-config.ts` with a 5-min cache. "Wrong model / wrong
  cost" bugs start in the admin panel's provider config, not in code.
- **Every charge is a whole number of credits, rounded UP.** A generation's
  price is `ai_generation_credit_costs.credit_cost` (always a whole integer)
  times the provider's `text_multiplier`/`image_multiplier`
  (`provider_config`, e.g. OpenAI images at 0.35×) times, for images, the
  size multiplier (1.5× portrait/landscape vs a 1024×1024 square) — a product
  that routinely lands on a fraction (60 × 0.35 × 1.5 = 31.5). `wholeCredits()`
  in `_shared/credit-math.ts` is the single place that fraction becomes a
  whole credit (`Math.ceil`, never down, never negative, epsilon-guarded
  against float noise); every `generate-*`/`forge-mini`/`tile-pack-generator`
  charge ends in a call to it before it is reserved or recorded. A composite
  charge (e.g. a text charge plus a picture charge) rounds up **each part it
  records as its own ledger row**, not their sum — two portraits are two whole-credit charges, not half of a
  rounded total. The client mirrors the same rule for the price it displays
  before generating (`useAiCredits().costOf()` and every per-generator credit
  computed import `wholeCredits` from this same module via the `@edge-shared`
  alias, so there is one implementation, not a client copy that can drift).
  A user's *balance* display stays two-decimal-rounded — old charges can
  still hold a fraction from before this rule, and a balance is a running
  total, not a charge.
- **Image quality is set per generation type, not per provider.**
  `ai_generation_credit_costs.image_quality_tier` (`low` / `standard` /
  `high` / null) sits beside each image generation type's credit cost in
  Admin -> Pricing, and `_shared/imageQuality.ts` maps the provider-neutral
  tier to each provider's own vocabulary — OpenAI `quality`
  (low->"low", standard->"medium", high->"high") and Gemini `imageSize`
  (low->"1K", standard->"2K", high->"4K"). `resolveImageQuality()` (reading
  through the same cached row `_shared/credits.ts`'s `fetchCreditCost` uses)
  is what every `generate-*` function and `tile-pack-generator` calls for
  the `quality` it hands `generateImage()` and records in the ledger. A null
  tier (every type's starting state) falls back to the provider's own
  default, `provider_config.image_quality` — so a campaign switching image
  provider keeps the same intent ("low" always means "a tile") instead of
  inheriting whatever knob that provider happened to have. `tile_pack_generation`
  is seeded to `low` (migration `20260926104103`): a tile's whole economy — four
  attempts for 12 credits — is calibrated against `low`'s ~196 output tokens, and
  this is now an ordinary, visible row rather than a separate hardcoded constant.
- **One call path.** Every AI request runs through an edge function with a
  platform key (in `platform_api_keys`, credit-metered). The browser never
  calls a provider. Platform keys are encrypted and decrypted by the
  admin-only `api-key-vault` edge function (`VAULT_KEY`).
- **One request pipeline for every paid function (#1234).** The platform path
  runs through three primitives in `supabase/functions/_shared/pipeline/`, and
  nothing else touches credits. `serveUser` does CORS, the method, auth and
  hands the handler the caller; every refusal is `jsonError(status, code,
  sentence)` (`respond.ts`), and the client's `edgeErrorMessage` shows the
  sentence, so a client that branches on the *code* reads it with
  `functionErrorPayload`. `loadAiCampaign` reads the campaign with its error
  checked (a failed read is 500, never "not found"), applies the access rule
  the function names (`dm` by default, `member`, `owner`, or a function), then
  the campaign's AI choice (`allowsCall` on the calling function's entry in `AI_CALLS`,
  `_shared/aiCalls.ts`, plus `tableAiEnabled` for the AI table); access
  comes first so an outsider learns nothing about the settings.
  `withCreditHold` reserves, runs the paid work and releases **exactly once in
  `finally`**; ledger lines are queued on the hold (`charge`, `free`) and
  written after the release, a ledger write that fails is reported and never
  fails the answer, and the charges of work that threw are written free (the
  platform's spend stays visible, the user is not charged). A background job
  takes the hold with `hold.handOff()` and settles it with `settleHandedOff`,
  whose work ends when the result is stored and charged: job bookkeeping after
  that cannot turn a delivered result into "failed, not charged". A
  reservation whose RPC fails answers 503 `metering_unavailable`, not 402.
  Order in every function: auth, account gate, body, campaign and access,
  rate limit, everything that can be computed before paying, then the hold.
  `creditHoldOnly.test.ts` fails if any other file calls `reserveCredits`,
  `releaseCredits`, `recordGeneration`, `recordSpend` or `spendCredits`.
  **Why not a server:** the audit that led here (20 Nov 2026, 79 functions,
  ~220 calls a day, no runtime-limit failures) found the cost of growth was
  ~30 hand-wired copies of this pipeline drifting into real credit-hold bugs,
  not the hosting; #578 holds the conditions under which running our own
  service would be worth it.
- **Embeddings** (`embed-content`, `embed-monsters` → 8 pgvector
  `*_embeddings` tables) are platform-wide single-provider, pinned to 1536
  dims. Retrieval feeds the generators (RAG).
- **Cutout generation** (`generate-cutout`, #917 story 5) is platform-keys-only
  like Simulacrum below. It sends the entity's *existing*
  picture to OpenAI's image-edit endpoint (`background: "transparent"`) rather
  than authoring a fresh prompt, priced as its own `entity_cutout` generation
  type.
- **Simulacrum/Meshy** is asynchronous: `forge-mini` creates the task, the
  every-minute `poll-meshy-jobs` cron (pg_net → edge function, bearer
  `SIMULACRUM_POLLER_TOKEN` from Vault) polls and downloads results.
  *Symptom:* minis stuck "sculpting" → check the cron job and poller token
  before Meshy itself.
- Stale-job hygiene is cron too: `fail-stale-image-jobs`,
  `fail-stale-ai-generation-jobs` (5 min), `release-stale-credit-holds`
  (15 min). *Symptom:* credits stuck "held" → those jobs.

## Billing — Stripe

```mermaid
flowchart LR
    fe["BillingView /<br/>useStripe"] -- invoke --> co["stripe-create-checkout<br/>stripe-create-credit-checkout<br/>stripe-create-portal"]
    co --> stripe["Stripe<br/>(SDK pinned 2026-07-29.dahlia)"]
    stripe -- "webhook, Stripe-Signature verified" --> wh["stripe-webhook<br/>13 event types"]
    wh --> db[("plans · ai_credit_ledger ·<br/>purchase_consents")]
    admin["Admin panel"] -- invoke --> sync["admin-sync-stripe-*<br/>admin-refund-credit-pack"]
    sync --> stripe
    ci["CI production-release"] -- "stripe:check<br/>(webhook config parity)" --> stripe
```

- The webhook grants Pro and credits. **Webhook config lives in Stripe, not
  in the repo**, and test mode is a separate copy — CI's `stripe:check`
  (`scripts/check-stripe-webhook.ts`) asserts the live `enabled_events` +
  `api_version` match the code *before* migrations push, because three events
  were silently missing on 2026-08-01, including the one that grants Pro.
- *Symptom:* payment succeeded but no Pro/credits → webhook delivery
  (Stripe dashboard) → event-type parity → `stripe-webhook` logs, in that
  order. Refunds/disputes/fraud-warnings also arrive here.

## Media pipeline — Supabase Storage · Cloudflare R2 · CDN

```mermaid
flowchart LR
    fe["Frontend<br/>src/lib/storage/ (barrel)"]
    fe -- "default path" --> ss[("Supabase Storage<br/>16 buckets, RLS +<br/>srd/ admin-prefix policies")]
    fe -- "presigned PUT via r2-sign-upload<br/>(delete/list also edge-proxied — R2 has no RLS)" --> r2[("Cloudflare R2<br/>bucket grimoire-assets")]
    reader["Any client"] --> cdn["cdn.dungeongrimoire.com<br/>Worker: infra/grimoire-cdn-worker.js<br/>reads R2 first, falls back to<br/>Supabase Storage"]
    cdn --> r2 & ss
```

- `VITE_ASSET_CDN_URL` **is set in production** and has been since #577 — it is
  the single switch for both user/canonical art (`urls.ts`) and static app art
  (`artUrl.ts`), not one variable per feature. Unset (the local default) means
  everything resolves against the Supabase origin, which is why dev serves art
  from the build. The R2 config proper is all-four-env-vars-or-nothing and falls
  back silently (`R2UnavailableError`).

  How to check rather than trust this line: `r2WritesEnabled()`
  (`supabase/functions/_shared/r2/config.ts:58`) returns false unless the CDN
  base is non-empty, so any recently uploaded object whose stored URL is a
  `cdn.dungeongrimoire.com` one proves the variable was set at that moment. It
  said "unset (current production default)" here for months after that stopped
  being true, and the #877 session repeated it back to the maintainer as a
  remaining rollout step before he corrected it.
- Public URL contract: `cdn.dungeongrimoire.com/<bucket>/<path>` ==
  R2 key `<bucket>/<path>`. Worker runbook: `infra/README.md`.
- Shared/canonical art lives under the `srd/` prefix, user art under
  `{userId}/` — mixing them up is the wipe-all-canonical-art hazard
  (CLAUDE.md § Storage Path Convention).

### Storage accounting and the quiet ceiling (#1182)

Every file an account stores in a registry bucket has a row in `stored_objects`
(bucket, path, owner, bytes), and `storage_usage` holds the account's total,
kept by a trigger. The owner is the first path segment; shared prefixes
(`srd/`, `library/`, `bases/`) belong to no account and are not recorded.

- **The ceiling is never advertised** (maintainer, 12 Nov 2026: "or people will
  try and fill them"). Free 250 MB, paid plans 10 GB, held as `storage_mb` in
  `plans.quotas` so a young player inherits it through
  `private.effective_quotas`. It is not a `QuotaResource`: no meter, no number
  on the Billing or pricing page, no row in the admin plan editor (whose save
  keeps keys it does not know, `mergeQuotas`). Do not add one.
- **A row is written when an upload is signed** (`r2-sign-upload` calls
  `reserve_storage`), because the size is pinned into the signature and there is
  no completion call. Over the ceiling, the function answers 403 with
  `code: "storage_full"` and signs nothing; the browser turns that into
  `StorageFullError`, and `useStorageFullNotice` shows the one message. Nothing
  is ever deleted by the ceiling, and writing over a key with the same or fewer
  bytes always passes, so an account that is over can still shrink.
- **Counted, never refused:** bytes the server made (`uploadWithRetry`, a
  generation the user already paid credits for). **Not counted at all:** an app
  admin's browser uploads (maintainer, 15 Nov 2026).
- **Nothing is backfilled** (maintainer, 15 Nov 2026): what an account already
  holds is a bonus, and the total starts at zero for everyone, counting only
  uploads signed from now on. This needs no special case: releasing a path that
  was never recorded is a no-op, and the trigger clamps at zero.
- **Accounting fails open.** If `reserve_storage` errors, the upload goes ahead
  and the error is logged: this is a backstop, not a gate that may take uploads
  down.
- **Deletes give the room back:** `deleteByPrefix` and `storage-release` (the
  nightly drain and the art picker's delete) call `release_storage`; deleting the account
  cascades. A file a row lets go of is released by the nightly drain after its
  24-hour grace (see "Releasing files" below), so that room returns the next
  night; a delete from the art picker returns it at once.
- **A row cannot shrink or vanish while its signed URL still works** (sixteen
  minutes, `private.storage_signature_window()`, which must stay above
  `UPLOAD_URL_TTL_SECONDS`). Otherwise signing a large file, then signing the
  same key small or deleting it, then sending the large body to the first URL
  would store bytes the total never saw. Inside the window a second signature
  keeps the larger size and a delete only sets `released_at`; the row stops
  counting at the account's next upload after the window. So a user at the
  ceiling who deletes a picture uploaded minutes ago waits out the window
  before that room is theirs again.
- **`npm run storage:usage`** reconciles the table against an R2 listing. It is
  not a required step: it is the repair for rows left by uploads that were
  signed and never sent, and a backfill if the bonus above is ever withdrawn
  (a dry run by default; it prints counts only).
- **Outside it on purpose:** `tile-packs` and `import-documents` are not in the
  bucket registry and live in Supabase Storage, so they are not counted. An
  upload that falls back to Supabase Storage because the sign call itself was
  unreachable is not recorded either; nothing reads those bytes into the total.

### Releasing files: the server deletes what no row uses (#1422)

A file is deleted by the server, never by the screen that stopped using it.
Until #1422 each client path decided for itself, about a dozen never deleted
(AI art over an existing picture, cutouts, Illuminate, library art edits, the
faction/deity/pantheon/Gallery deletes, rich text outside Notes, Items and the
Journal, every script), and the one that did, the picture field, deleted at
pick time without a reference check, so Cancel after a replace left the row
pointing at a deleted file. On 8 Dec 2026 R2 held about 2,400 images (1.6 GB)
that no row referenced.

- **The trigger** `private.queue_released_files()` runs after update and
  delete on **every** table with a text, JSON or array column, because any of
  them can carry a file's URL; a first, list-based registry of "picture tables"
  missed rich text at once (`item_entries.content`). It queues each file URL the
  old row named and the new row does not into `private.storage_release_queue`,
  keyed by bucket and **stem** (the path less its `_w<digits>` suffix and
  extension, `imageProvenanceStem`), so an original and its sizes are one entry.
  Whoever wrote the row: the app, the MCP server, a script, a cascade. A new
  table needs the trigger in its own migration, or
  `storage_release_registry.test.sql` fails. Exempt, each with its reason in
  migration `20261208221812`: `stored_objects` and `image_provenance` (the
  bookkeeping the drain itself deletes), `rate_limit_events`, and the derived
  `*_embeddings` tables. `encounter_state` and `agent_turns` hold only copies
  and fire on delete alone: a fight writes on every action, but the in-use
  check counts their copies, so a file they alone kept alive must be checked
  again once their row goes.
- **The drain** is the `storage-release` edge function, called nightly by the
  `drain-storage-releases` cron job (Vault secrets `storage_release_url` and
  `storage_release_token`, the token also the function secret
  `STORAGE_RELEASE_TOKEN`; unset, the queue just waits). An entry is due 24
  hours after its last release, which covers an undo, a draft saved late, and a
  replace that is put back. A due file is deleted only when
  `storage_stems_in_use` finds its stem nowhere in **any** text, JSON or array
  column in `public`, so the answer never depends on the trigger list: a table
  missing from it can leak a file, never lose one in use. It reads each column
  once, pulls every path out of it with one fixed pattern and compares each
  tail of a path (size suffix and extension dropped) to the stems by equality
  (`20261208233055`); a pattern of every stem, the first version, timed out past
  about 50 stems on production. Copies,
  customized library clones, Gallery entries and Open Book releases all keep a
  file alive by naming it (so replaced AI art stays while its Gallery entry
  does; deleting the entry releases it). A file signed for upload again after
  its release (the same bytes, now that names are content-addressed), before
  the read or during the drain, waits for the next night. A failed delete goes
  back to the end of the queue behind a fresh grace period
  (`queue_storage_releases`), so failures never fill every read and starve the
  rest; the run reports their count to Sentry.
- **Names are content-addressed per account:** an upload's name is the SHA-256
  of its stored bytes inside the owner's folder, so the same file uploaded
  twice is one object. Never across accounts (maintainer, 8 Dec 2026): that
  would need cross-account reference counting, complicate erasure and the
  storage total, and tell one account whether another holds a file.
- **A signed-in delete** (`src/lib/storage/release.ts`) calls `storage-release`
  with the user's token and up to 200 paths of one bucket in the caller's own
  folder. It answers in `in_use` those a row names, queues those signed for
  upload in the last 24 hours (an unsaved form in another tab may hold the same
  content-addressed object; the drain decides once the grace period has
  passed), and deletes the rest now. One request is one scan of the database,
  so a caller with many files sends them as one set (the Illuminator's sweep),
  never file by file.
- **What the queue never sees** is a file no row ever named: an upload whose
  save failed (each such path releases it), an Illuminator file made and
  dropped (the sweep), or a picture uploaded and abandoned before save (the
  picture field, `ImageUpload`, hands every file it uploaded to the server when
  it closes; one held by a saved row is kept). Library art under `srd/` is
  swept by script. Document imports keep random names: every cleanup path
  deletes an import's sources outright, so two imports must never share one.

### Static app art (#864/#877) — `app-art/` in the same bucket

The 91 shipped art files (card backs, damage/movement/vision glyphs,
placeholders, the Simulacrum vitruvian) are content-hash-keyed under
`app-art/` in `grimoire-assets`, so they cannot collide with the migrated
user/canonical objects. `src/generated/artManifest.json` maps served path →
R2 key; `artUrl()` returns its argument unchanged when either the CDN base is
unset **or** the path has no manifest entry, so an un-rolled-out environment
is a silent no-op rather than a broken image.

**Rollout order matters, and there is no Vercel step.** `VITE_ASSET_CDN_URL`
is already set (see above), so `artUrl()` begins returning CDN URLs for all 91
paths the moment the code deploys — publish the bytes *before* pushing, or
production 404s every one of them. Published 14 Sep 2026: all 91 uploaded and
verified against the bucket, ahead of the deploy.

`art:publish` never deletes — a hashed key from an older deploy may still be
referenced by a client that has not reloaded, and a key nothing links to
simply stops being requested. `--dry-run` plans, `--verify` checks without
writing, and both are safe to re-run: the script is HEAD-first and
skip-if-present, so an interrupted publish converges by running it again.

**One trap in that resume check, found on the first real publish.** R2's HEAD
response carries no `content-length` for a text content type — the response is
compressed in transit, so it is chunked — and every `.svg` in the manifest is
in that case. `headObject` honestly reports `null` rather than coercing to 0,
so the old `size === bytes.byteLength` check could never be true for an SVG:
`--verify` called all 23 of them "size mismatch … r2 unknown" when each was
byte-identical, and the skip-if-present resume re-uploaded them on every run.
`matchesStored` now settles an unknown size by reading the object and
comparing bytes — the strongest answer available, paid for only by the objects
HEAD cannot size.

## Content sources — Open5e

- Browser-side importers (`src/lib/library/open5eApi.ts` + per-entity
  importers) pull spells/creatures/items/species/backgrounds/classes/feats
  from `api.open5e.com/v2`, paginated 500 at a time.
- Server-side: `sync-srd-rules` edge function on a **weekly cron** upserts
  `/v2/rulesets` + `/v2/rules` into `library_rules`, keyed on
  `(source_document_key, source_record_key)` — those keys are Open5e's own;
  never rewrite them.
- *Symptom:* import wizard hangs/empty → Open5e API availability; rules
  content stale → the weekly cron.

## Audio — Freesound · Spotify · Cast · Lyria

- **Freesound**: edge-proxied (`freesound-search`, `FREESOUND_API_KEY`);
  only CC0/CC-BY results surfaced, previews rewritten to
  `cdn.freesound.org`.
- **Spotify**: entirely browser-side, per-campaign client ID, PKCE (no
  secret). Playback SDK from `sdk.scdn.co`; requires Spotify Premium in
  practice. Token/refresh problems live in `src/lib/audio/spotifyAuth.ts`,
  not in any edge function.
- **Google Cast**: `useCast.ts` loads the sender SDK from `gstatic.com` only
  when someone clicks Cast (or preloads for a browser that has cast before),
  never merely because the soundboard opened — loading it hands the visitor's
  IP to Google. Chrome/Edge desktop + Android only.
- **Lyria (AI music)**: `lyria-3.5` via the Gemini **Interactions API**
  (`/v1beta/interactions`, `store: false`) — edge `generate-music`. Model id comes from
  `provider_config.audio_model`.

## Email — Resend

`send-notification-email` → `api.resend.com` (`RESEND_API_KEY`,
`NOTIFY_FROM_EMAIL`). Only two triggers (note shared, session date proposed),
invoked fire-and-forget from the UI — **deliberately not a DB trigger** so
backup restores can't re-email people. No-ops silently when the key is unset;
recipients re-derived server-side. Auth emails (signup/reset) go through
Supabase's own SMTP config, outside this repo.

## GitHub

- **Bug reports**: `create-bug-report` edge function files issues on
  `irongollem/grimoire` with a fine-grained PAT (issues:write) stored
  encrypted in `platform_api_keys`. The repo is public, so no
  reporter-identifying data goes into issue bodies. The report is stored on
  `bug_reports` before GitHub is called, text included, so an expired token
  leaves it waiting in Admin → Reports (with the reason, in the admin-only
  `bug_report_filings`) to be filed again, and the reporter is thanked rather
  than asked to retry. Each filing claims that row first, so a double click
  cannot open two issues.
- **CI/CD**: see [release-pipeline.md](release-pipeline.md).

## Inbound surface (who calls *us*)

All edge functions with `verify_jwt = false` and their real auth:

| Caller | Endpoint | Actual auth |
| --- | --- | --- |
| Stripe | `stripe-webhook` | `Stripe-Signature` vs `STRIPE_WEBHOOK_SECRET` |
| pg_cron via pg_net (self) | `poll-meshy-jobs` | Bearer token vs `SIMULACRUM_POLLER_TOKEN` (Vault) |
| Calendar apps | `ical-feed` | Per-campaign random `ical_token` in the URL |
| A player answering from their email | `session-rsvp`, reached via the app's `/api/rsvp` relay (the gateway serves function HTML as `text/plain`) | Per-invitation random token in the URL (`session_rsvp_invites`); GET only renders a form, POST acts |
| An inbound-email provider relaying an iTIP reply | `session-rsvp-inbound` | Shared secret vs `INBOUND_EMAIL_SECRET`; refuses everything with 503 until it is set |
| MCP clients (claude.ai etc.) | `mcp` | Supabase OAuth 2.1 JWT (dynamic client registration on; consent at `/oauth/consent`), RLS-scoped |
| Browser, may be anonymous | `create-bug-report` | Validated in code |
| Browser, authenticated | `stripe-create-*` | JWT verified manually (so typed JSON errors can be returned) |

No inbound webhooks exist from Meshy, Freesound, Open5e, Spotify or GitHub —
those are all outbound-only or polled. If a request claims to be from one of
them, it isn't.

**Resend is the one exception, and only if inbound mail is configured.** When
`INBOUND_EMAIL_SECRET` and `RSVP_INBOUND_DOMAIN` are set, a mail provider
delivers replies to `rsvp+<token>@<domain>` to `session-rsvp-inbound` — that is
how pressing Accept in a mail app becomes availability in Grimoire. Nothing
requires it to be Resend: the function reads several providers' webhook shapes
and authenticates on its own shared secret, not on anything Resend-specific.
Unset, the mailer omits the invitation entirely rather than sending one whose
replies reach nobody, and the one-click links carry the feature alone.

## Monitoring — errors only, and that boundary is deliberate (#644)

**Sentry, EU region** (`ingest.de.sentry.io`, org `crocode-bv`, project
`dungeon-grimoire`) receives **errors and nothing else**. Note when reading
event history: nothing arrived before 15 Aug 2026 — from #644's ship until
then, both `VITE_SENTRY_DSN` and the edge `SENTRY_DSN` secret held the DSN of
a defunct earlier project, and the ingest rejected every event with a 403. An
empty stretch before that date is the outage, not an absence of errors. There is still no
analytics, no product telemetry, and no third-party script in `index.html` —
the SDK is bundled from npm, so nothing is fetched from a foreign origin at
runtime except the error POST itself.

Switched off, and each for a reason worth keeping:

| Off | Why |
| --- | --- |
| **Session replay** | Records the DOM. For a DM that is campaign secrets, unrevealed plot and player notes. Permanent — no `beforeSend` can filter a replay after the fact. |
| Tracing | Bundle weight for a performance problem we do not have. |
| Logs, metrics | The Supabase and Vercel dashboards already answer this. |

Where it is wired:

- **Frontend** — `src/lib/observability/sentry.ts`, called from `main.ts`
  before any plugin. Installs Vue's `errorHandler` plus the global handlers,
  and adds `router.onError` (router failures bypass `errorHandler`).
- **Edge functions** — `_shared/observability/sentryEdge.ts`, reached two ways:
  the `catch` in `withCors`, which covers the 43 functions that use it, and
  `withErrorReporting` in `_shared/observability/report.ts` for the five that do
  not (`ical-feed`, `mcp`, `session-rsvp`, `session-rsvp-inbound`,
  `sync-srd-rules`) — all 48 are reported. An earlier
  revision of this line said the non-`withCors` ones were not, which stopped
  being true when `withErrorReporting` was introduced for exactly them. It is a
  hand-rolled envelope POST rather than `@sentry/deno` — see the file header
  for why an npm dependency in all 48 bundles is the wrong trade against a
  deploy path that resolves dependencies over the network.
- **Scrubbing** — `_shared/observability/scrub.ts`, shared verbatim by both
  through the `@edge-shared` alias. Read it before changing what is reported:
  it is what makes the privacy policy's "technical error data only" true.

**Production only, deliberately.** `VITE_SENTRY_DSN` and `SENTRY_AUTH_TOKEN`
are set on Vercel's Production environment and nowhere else, so preview
deploys neither report nor upload maps — a PR build would otherwise spend
~800 source-map files of quota on a bundle that has no DSN and can never
report. Enabling preview reporting means adding *both* variables; the
`environment` tag (`__SENTRY_ENVIRONMENT__`, from `VERCEL_ENV`) already
separates the streams if you do.

Local builds are cheaper still: with no DSN, `import.meta.env.VITE_SENTRY_DSN`
inlines to `undefined`, the guard in `initErrorTracking` becomes
`if (!undefined) return`, and rolldown eliminates the entire SDK. Error
tracking costs a contributor's build, and the CI build, exactly zero bytes.

Error visibility is therefore Sentry **plus** the five dashboards that were
always there: Supabase logs (edge functions, Postgres, Auth), Stripe, Vercel,
GitHub Actions, and user-filed bug reports via `create-bug-report`. Sentry
does not see Postgres, Stripe webhook failures, or anything in the four
unwrapped functions above — for those, the dashboards are still the only
surface.

## Credentials map (where a secret lives decides where it can leak or break)

| Scope | Store | Keys |
| --- | --- | --- |
| Frontend build (public) | Vercel env (`VITE_*`) | Supabase URL + anon key, CDN URL, Spotify dev client ID, marketing URL, `VITE_SENTRY_DSN` |
| Frontend build (secret) | Vercel env | `SENTRY_AUTH_TOKEN` — source-map upload, **Production only** |
| Edge functions | Supabase secrets | service-role key, `VAULT_KEY`, Stripe secret + webhook secret, Resend, Freesound, `SIMULACRUM_POLLER_TOKEN`, `SENTRY_DSN` |
| Database (pg_net callers) | Supabase Vault | `marketing_deploy_hook`, `simulacrum_poller_url/token` |
| CI | GitHub Actions secrets | `SUPABASE_ACCESS_TOKEN`, `PRODUCTION_DB_PASSWORD`, `PRODUCTION_PROJECT_ID`, `STRIPE_SECRET_KEY` |
| Per-campaign | The campaign row | Spotify client ID |
