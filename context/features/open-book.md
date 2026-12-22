# Open Book

A campaign released as a public, read-only book at `/w/<slug>` (#1085). The DM decides what goes in; visitors flip through it like a grimoire: a leather cover, chapter tabs, ribbons, page curl. Design: the 15-board canvas https://claude.ai/artifact/MoxErPvKQNUGoTmukgq7hN.

## Decisions

- **A release is a snapshot.** `release_open_book` freezes `private.open_book_snapshot` into `open_book_releases.snapshot`. Visitors read only that, through the `open-book` Edge Function with the service role. `anon` gains no table, policy or RPC. Editing the campaign changes nothing public until the next release. The one time stored releases were edited is `20261222014223` (#1460): it removed pins, parents and homes naming a place the book does not hold, and touched each live book's `updated_at`, which the function's ETag is built on.
- **The book never runs ahead of the table.** An entry is eligible only when *every* party member at the table can read it (`audience = 'party'` for a place, NPC, faction, pantheon, deity, note, lore entry or lore passage, #1292 PR 6b/6c/6d; the party itself is every character the campaign has, so a fallen character is not waited for, #1259. A list naming every character is `members`, not the party: lore told to each character by name stays out of the book). The snapshot restates the `get_player_visible_*` projections' redaction with that whole-party predicate, because those projections are keyed on `auth.uid()`. Rich text goes through `private.withhold_secret_blocks`. A disguised NPC appears under its cover name. NPCs carry no prose (players never see appearance or personality).
- **`names` holds only cited ids.** Mentions store ids, not labels, so the snapshot ships a name map. It is limited to ids that the book's own text cites; otherwise a taken-out NPC's name leaked (caught by a test).
- **Owner only, Pro to release.** A co-DM edits the campaign but does not publish it. Preview (`preview_open_book`) is free for every owner; it is the upsell. A child account cannot release.
- **What goes in:** `include_shared` (default on) puts in everything the whole party can see; `open_book_entries` is the per-entry override (the eye control's "In the Open Book" option, and the bulk actions on NPC and faction lists). Entries are forgotten when their row is deleted.
- **Chapters:** Atlas, Folk, Factions and Houses, Pantheon, Lore and Legend, Chronicle (an almanac, then session reports), plus an index of names.
- **Lore and Legend is the campaign's canon (#1226, snapshot `v: 2`).** `snapshot.lore` holds canon lore entries (`id, title, lore_kind, world_date, image_url, body, passages[], created_at`) in the order of their dates in the world; a passage ships only when it is the entry's first or the whole party has been told it, and secret blocks are withheld. `snapshot.truths` holds the truths known to all (`{ id, title }`, no body). Notes no longer appear here: only session reports ship, under the Chronicle. The chapter opens on one article, "Truths of the world" (the `truths` entry kind, id `truths`, `TruthsArticle`), then each lore entry (`LoreArticle`: its picture as a lead plate, its body, then its passages in order under their headings, then its ties). A canon entry is taken in or out like any other (`open_book_entries.entity_type = 'canon'`); the picker lists the truths known to all (always eligible) and lore (eligible once the whole party can read it) under Lore and Legend. Lore ties print as connections (`LinkKind` `canon`). No release made before `v: 2` exists, so the reader keeps no v1 path.

## Files

| Area | Where |
| --- | --- |
| Schema, snapshot, RPCs | `supabase/migrations/20261023230210_open_book.sql`; tests `supabase/tests/open_book.test.sql` |
| Demo copy carries the book | `20261023230211_demo_copy_carries_open_book.sql` (see `demo-campaign.md`) |
| PDF storage rules | `20261023230212_open_book_pdf_storage_policies.sql`; bucket `open-book-pdfs` in `storage-policy.ts` and `buckets.ts` |
| Public read | `supabase/functions/open-book/` (`?part=meta` for titles and cards) |
| Share pages and cards | `api/open-book-page.ts` (meta tags, rewrite of `/w/*` in `vercel.json`), `api/open-book-card.ts` + `_openBookCard*.ts` (satori + sharp, 1200×630 JPEG) |
| Types | `src/types/openBook.types.ts` |
| Book model, pagination, sections | `src/lib/openBook/` (`bookModel`, `sections`, `pagination`, `curl`, `ribbons`, `leather`, `preview`) |
| Reader | `src/components/openBook/reader/` (`BookReader`, `PageFlow`, `BookTurn`, `articles/*`), `src/views/openBook/`, `src/layouts/PublicLayout.vue` |
| Settings | Campaign settings tab "Open Book": `src/components/campaign/OpenBookTab.vue`, `src/components/openBook/settings/` |
| PDF | `src/lib/openBook/pdf/`, `src/composables/openBook/useOpenBookPdf.ts`, `src/components/openBook/print/` |

## How the reader works

- **Pagination is CSS columns.** An article flows into one tall multi-column box; a page is a window onto it, shifted by `k * pitch`. `pagination.ts` turns flow width into page count. A spread shows two pages, a phone one. Only a chapter's opener section has a frontispiece on its first verso; other entries start on the verso.
- **A lead picture stands alone** on page 1, contained to the page, never cropped. A session report's first picture becomes its lead plate (`splitLeadImage`).
- **Turning.** `BookTurn` owns the animation. The fold geometry is pure (`curl.ts`): the outer bottom corner lifts first, a tilted fold crosses the page with the next verso mirrored over it. A corner can be dragged; released past halfway it clicks the existing dog-ear, so the reader's own turn path runs. Reduced motion cross-fades.
- **Web and PDF page numbers differ.** The web book paginates to the reader's screen; the PDF is A5.

## Connections (#1084)

A release snapshot may carry `ties`: every tie between two entries that are both in the release and that the whole party knows (links by reveal; memberships, shared homes, seats and kin as records). `lib/openBook/connections.ts` narrows the key (a release made before it has none, which reads as no ties) and `BookModel.connectionsOf(id)` returns an entry's ties from its own side, grouped people, factions, places, deities, each line a catalogue word (`connectionWord`) plus the far page. `ArticleConnections` prints the block on place, folk, faction and deity pages (right after the facts on a folk page, which has no prose); a `told` line follows the name in italics, the DM's note never ships. Page numbers exist only in the PDF: `prepareSectionHtml` gives each `.book-conn` line a `.pb-pg` link and `applyFolios` fills in the far page's folio; the web reader prints the link and a dotted leader without a number, since web pages follow the reader's screen.

## Owner preview

"Preview the book" sets a per-tab sessionStorage marker `{slug, campaignId}` and opens the real reader at `/w/<slug>`. While it is set, `usePublicOpenBook` reads `preview_open_book` through the owner's session and dresses it as the next release. A banner says so and sets `noindex`. A refusal ends the preview and falls back to the public read. Without the marker, the public read never sends the session.

## PDF

Each release row has "Export PDF". The articles are drawn by the reader's own components in a throwaway Vue app with a memory router (they read `useRoute().params.slug`), laid out by Paged.js (A5: cover, title page, contents and index with page numbers, chapter openers, running heads; in-book links become PDF anchors), then printed by `render-pdf` (Cloudflare, rate-limited per user) and stored at `open-book-pdfs/<user>/<campaign>/<release>-<uuid>.pdf`. `pdf_url` goes on the release; the reader offers "Download PDF" when `allow_pdf` is on. Replacing or deleting removes the old file. Locally `render-pdf` answers 503 without its secrets.

## Rules that bite

- **Anything new a visitor can read must go through the snapshot**, with the whole-party predicate and secret-block removal. Never widen the Edge Function to read live tables.
- **A new entity type in the book** needs: a snapshot section, an `open_book_entries.entity_type` value, a forget trigger, an article component, and a redaction test.
- **The reader is a public route** (`meta.public`, `layout: "public"`). It must work signed out; `lens.test.ts` lists it as unfenced.
- **Images in a released book stay referenced.** the server's release check (`storage_stems_in_use`, #1422) keeps any file a release still names, `open_book_releases.snapshot` included, because it reads every text and JSON column. Until #1422 `open_book_images_in_use` fed the browser's `deleteUnreferenced`. A release's PDF (`pdf_url`) is released when the row is deleted or the PDF is replaced; an export whose row could not record it releases its own upload (`releaseStoredUrl`).
