import type { RouteRecordRaw } from "vue-router";
import { CANON_PART_PATTERN } from "@/lib/canon/canonParts";
import { dungeonCraftTabRedirect } from "./dungeonCraftRedirect";

export const routes: RouteRecordRaw[] = [
  // ── Root ──────────────────────────────────────────────────────────────
  // Marketing (landing, pricing, legal) now lives on the apex domain as a
  // separate Astro site; this app is served from app.dungeongrimoire.com and
  // owns no public marketing surface. Hitting the root sends authed users to
  // their dashboard and guests to login (via the dashboard route's guard).
  {
    path: "/",
    redirect: "/dashboard",
  },

  // ── Auth (no sidebar layout) ──────────────────────────────────────────
  {
    path: "/login",
    name: "login",
    component: () => import("@/views/auth/LoginView.vue"),
    meta: { layout: "auth", requiresGuest: true },
  },
  {
    path: "/signup",
    name: "signup",
    component: () => import("@/views/auth/SignupView.vue"),
    meta: { layout: "auth", requiresGuest: true },
  },
  {
    path: "/forgot-password",
    name: "forgot-password",
    component: () => import("@/views/auth/ForgotPasswordView.vue"),
    meta: { layout: "auth", requiresGuest: true },
  },
  // Not requiresGuest: the emailed link arrives signed in with a recovery
  // session, and the form is what that session is for.
  {
    path: "/reset-password",
    name: "reset-password",
    component: () => import("@/views/auth/ResetPasswordView.vue"),
    meta: { layout: "auth" },
  },

  // ── The Open Book (#1085): a released campaign, read as a book by anyone. Public: no sign-in, no campaign,
  //    and the router guard lets a signed-in visitor through untouched (`meta.public`). Contents, index, chapter
  //    and entry share one component on purpose, so turning from one to the next keeps the book mounted.
  {
    path: "/w/:slug",
    name: "open-book",
    component: () => import("@/views/openBook/OpenBookCoverView.vue"),
    meta: { layout: "public", public: true, darkChrome: true, title: "Open Book" },
  },
  {
    path: "/w/:slug/contents",
    name: "open-book-contents",
    component: () => import("@/views/openBook/OpenBookReaderView.vue"),
    meta: { layout: "public", public: true, darkChrome: true, title: "Contents" },
  },
  {
    path: "/w/:slug/index",
    name: "open-book-index",
    component: () => import("@/views/openBook/OpenBookReaderView.vue"),
    meta: { layout: "public", public: true, darkChrome: true, title: "Index" },
  },
  {
    path: "/w/:slug/:chapter",
    name: "open-book-chapter",
    component: () => import("@/views/openBook/OpenBookReaderView.vue"),
    meta: { layout: "public", public: true, darkChrome: true, title: "Open Book" },
  },
  {
    path: "/w/:slug/:chapter/:entryId",
    name: "open-book-entry",
    component: () => import("@/views/openBook/OpenBookReaderView.vue"),
    meta: { layout: "public", public: true, darkChrome: true, title: "Open Book" },
  },

  // ── Invite join (auth layout, accessible before login) ────────────────
  {
    path: "/join/:token",
    name: "join-campaign",
    component: () => import("@/views/auth/JoinCampaignView.vue"),
    meta: { layout: "auth" },
  },

  // ── First-run "What are you?" choice (#729) — the guard sends any
  //    authenticated account with no mode and no membership here.
  {
    path: "/welcome",
    name: "welcome",
    component: () => import("@/views/auth/WelcomeView.vue"),
    meta: { layout: "auth", requiresAuth: true, title: "Welcome" },
  },

  // ── OAuth consent (Supabase OAuth 2.1 Server redirects DMs here to approve
  //    an AI client connecting via the MCP server). Must be logged in to consent.
  {
    path: "/oauth/consent",
    name: "oauth-consent",
    component: () => import("@/views/auth/OAuthConsentView.vue"),
    meta: { layout: "auth", requiresAuth: true, title: "Authorize AI Connection" },
  },
  // Legal pages (privacy / terms / refunds) live on the marketing site —
  // see legalUrl() in src/lib/marketing.ts. The app links out to them.

  // ── Player portal ─────────────────────────────────────────────────────
  // `playerStandalone` marks the routes a player can use with no campaign
  // membership at all (#729/#730): the character pool, the creation flow and
  // its picker sub-pages, the Hall of the Fallen and Settings. Everything else in /play is campaign-scoped
  // and bounces a role-less player back to play-home.
  {
    path: "/play",
    name: "play",
    component: () => import("@/views/player/PlayerHearthView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Hearth" },
  },
  {
    path: "/play/character",
    name: "play-character",
    component: () => import("@/views/player/PlayerCharacterView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Character" },
  },
  {
    path: "/play/home",
    name: "play-home",
    component: () => import("@/views/player/PlayerHomeView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Adventurer's Rest" },
  },
  {
    // Standalone: the wall outlives a membership, so a player who has left every campaign
    // still reaches the names of their characters (#982).
    path: "/play/fallen",
    name: "play-fallen",
    component: () => import("@/views/player/PlayerFallenView.vue"),
    // fillsMain: the stone wall is the page's ground edge to edge. darkChrome: the wall is always
    // dark, so the bars around it go dark with it.
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Hall of the Fallen", fillsMain: true, darkChrome: true },
  },
  {
    path: "/play/champions",
    name: "play-champions",
    component: () => import("@/views/player/PlayerChampionsView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Champions" },
  },
  {
    path: "/play/character/create",
    name: "play-character-create",
    component: () => import("@/views/player/PlayerCharacterCreateView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Create Character" },
  },
  {
    path: "/play/character/edit",
    name: "play-character-edit",
    component: () => import("@/views/player/PlayerCharacterCreateView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Edit Character" },
  },
  {
    path: "/play/character/levelup",
    name: "play-character-levelup",
    component: () => import("@/views/player/PlayerLevelUpView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Level Up" },
  },
  {
    path: "/play/character/sheet",
    name: "play-character-sheet",
    component: () => import("@/views/player/PlayerCharacterSheetView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Character Sheet" },
  },
  {
    path: "/play/party",
    name: "play-party",
    component: () => import("@/views/player/PlayerPartyView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "People" },
  },
  {
    path: "/play/quests",
    redirect: { path: "/play/journal", query: { tab: "quest-log" } },
  },
  {
    path: "/play/quests/:id",
    name: "play-quest-detail",
    component: () => import("@/views/player/PlayerQuestDetailView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Quest" },
  },
  {
    path: "/play/journal",
    name: "play-journal",
    component: () => import("@/views/player/PlayerJournalView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Journal" },
  },
  // fullscreenMobile: the reader draws its own phone header (back, title), so
  // PlayerLayout drops its top bar and bottom nav below md, as DefaultLayout does.
  {
    path: "/play/handouts/:id",
    name: "play-handout",
    component: () => import("@/views/player/PlayerHandoutView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Handout", fullscreenMobile: true },
  },
  {
    path: "/play/notice-boards/:id",
    name: "play-notice-board",
    component: () => import("@/views/player/PlayerNoticeBoardView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Notice Board", fullscreenMobile: true },
  },
  {
    path: "/play/notes",
    redirect: "/play/journal",
  },
  {
    path: "/play/inventory",
    name: "play-inventory",
    component: () => import("@/views/player/PlayerInventoryView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Inventory" },
  },
  {
    path: "/play/background",
    name: "play-background",
    component: () => import("@/views/player/PlayerBackgroundPickerView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Choose Background", back: "/play/character", backToOrigin: true },
  },
  {
    path: "/play/species",
    name: "play-species",
    component: () => import("@/views/player/PlayerSpeciesPickerView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Choose Species", back: "/play/character", backToOrigin: true },
  },
  {
    path: "/play/crafting",
    name: "play-crafting",
    component: () => import("@/views/player/PlayerCraftingView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Workshop" },
  },
  // fullscreenMobile: the workbench draws its own phone header (back link, recipe name).
  // Declared before :recipeId so "experiment" is never read as a recipe id.
  {
    path: "/play/crafting/experiment/:discipline",
    name: "play-crafting-experiment",
    component: () => import("@/views/player/PlayerExperimentView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Experiment", fullscreenMobile: true },
  },
  {
    path: "/play/crafting/invent/:discipline",
    name: "play-crafting-invent",
    component: () => import("@/views/player/PlayerInventView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Inventor's notebook", fullscreenMobile: true },
  },
  {
    path: "/play/crafting/:recipeId",
    name: "play-crafting-workbench",
    component: () => import("@/views/player/PlayerWorkbenchView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Workbench", fullscreenMobile: true },
  },
  {
    path: "/play/downtime",
    name: "play-downtime",
    component: () => import("@/views/player/PlayerDowntimeView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "The Interlude" },
  },
  {
    path: "/play/encounter",
    name: "player-encounter",
    component: () => import("@/views/player/PlayerEncounterView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Live Encounter" },
  },
  {
    path: "/play/encounter/map",
    name: "player-encounter-map",
    component: () => import("@/views/player/PlayerEncounterMapView.vue"),
    // fillsMain: the map draws its own frame edge to edge, so the player layout
    // gives it the whole content area instead of a padded column of no height.
    // fullscreenMobile: on a phone the view draws its own turn header and Map / My sheet / Roll nav (#1125).
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Battle Map", fillsMain: true, fullscreenMobile: true },
  },
  {
    // What the player's character knows of the world's ties, focus-first (#1084).
    path: "/play/web",
    name: "play-web",
    component: () => import("@/views/world/PlayerWorldWebView.vue"),
    // fillsMain: the web draws its own frame edge to edge, as the battle map does.
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "World Web", fillsMain: true },
  },
  {
    path: "/play/factions",
    name: "play-factions",
    component: () => import("@/views/player/PlayerFactionsView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Factions" },
  },
  {
    // The player's own family tree, and the kin of people they know (#1083), drawn from get_player_visible_kin.
    path: "/play/family/:key",
    name: "play-family-tree",
    component: () => import("@/views/family/FamilyTreeView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Family" },
  },
  {
    path: "/play/puzzles",
    redirect: { path: "/play/journal", query: { tab: "puzzles" } },
  },
  {
    path: "/play/puzzles/:id",
    name: "play-puzzle-detail",
    component: () => import("@/views/player/PlayerPuzzleDetailView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Puzzle" },
  },
  {
    path: "/play/rules",
    name: "play-rules",
    component: () => import("@/views/player/PlayerReliquaryView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Reliquary" },
  },
  {
    path: "/play/atlas",
    name: "play-atlas",
    component: () => import("@/views/player/PlayerAtlasView.vue"),
    // fillsMain: the map is the screen, edge to edge (#1460).
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Atlas", fillsMain: true },
  },
  {
    path: "/play/bestiary",
    name: "play-bestiary",
    component: () => import("@/views/player/PlayerBestiaryView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Bestiary" },
  },
  {
    path: "/play/spells",
    name: "play-spells",
    component: () => import("@/views/player/PlayerSpellsView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Spellbook" },
  },
  {
    path: "/play/calendar",
    name: "play-calendar",
    component: () => import("@/views/player/PlayerCalendarView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "Calendar" },
  },
  {
    path: "/play/settings",
    name: "play-settings",
    component: () => import("@/views/player/PlayerSettingsView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, playerStandalone: true, layout: "player", title: "Settings" },
  },

  // ── App ───────────────────────────────────────────────────────────────
  {
    path: "/dashboard",
    name: "dashboard",
    component: () => import("@/views/DashboardView.vue"),
    meta: { requiresAuth: true, title: "Campaign Dashboard" },
  },
  {
    // The songs page: the music a DM shared with players, as big picture buttons for a phone, pinned to the home
    // screen as its own app (index.html picks its manifest at load, so links to it are full page loads). Signed-in only: a player, a young player or the DM reads their
    // own campaigns' songs through get_player_songs. The public layout gives it the whole screen with no app chrome,
    // and accountScoped + playerReadable let either lens reach it. It shows the active campaign's songs, or every
    // campaign the account is in when none is active (a pinned page keeps its own storage).
    path: "/songs",
    name: "songs",
    component: () => import("@/views/soundboard/SongsView.vue"),
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true, layout: "public", darkChrome: true, title: "Grimoire Songs" },
  },
  {
    path: "/billing",
    name: "billing",
    component: () => import("@/views/BillingView.vue"),
    // accountScoped: reachable in DM mode with no campaign — see DmCampaignGate.
    // playerReadable: the account is not DM/player-scoped, it is per-user, so a
    // player following the "Manage account & billing" link from PlayerSettingsView
    // must reach it too — see the same note on /account below.
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true, title: "Billing & Subscription" },
  },
  {
    path: "/account",
    name: "account",
    component: () => import("@/views/AccountSettingsView.vue"),
    // playerReadable: this route holds no campaign, so `routeLens()` never
    // fences it (see lens.ts), but the ordinary player-mode redirect above it
    // does — every real player (not just a DM playing) reaches this page
    // from PlayerSettingsView's "Manage account & billing" link, and #919's
    // Family page hangs off it the same way.
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true, title: "My Account" },
  },
  {
    path: "/account/family",
    name: "family",
    component: () => import("@/views/FamilyView.vue"),
    // Same reachability as /account above — a parent may be in either lens.
    // The child-account guard in router/index.ts sends a child away from here.
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true, title: "Family" },
  },
  {
    path: "/account/family/add",
    name: "family-add",
    component: () => import("@/views/AddChildView.vue"),
    meta: { requiresAuth: true, accountScoped: true, playerReadable: true, title: "Add a Young Player" },
  },
  {
    path: "/campaign/settings",
    name: "campaign-settings",
    component: () => import("@/views/campaign/CampaignSettingsView.vue"),
    meta: { requiresAuth: true, title: "Campaign Settings" },
  },

  // Sessions: the log, one session, and the things learned outside any session.
  // `rhythm` and `unsorted` are registered before `:id` so it is not read as a session id.
  {
    path: "/sessions",
    name: "sessions",
    component: () => import("@/views/sessions/SessionsView.vue"),
    meta: { requiresAuth: true, title: "Sessions" },
  },
  {
    path: "/sessions/rhythm",
    name: "session-rhythm",
    component: () => import("@/views/sessions/SessionRhythmView.vue"),
    meta: { requiresAuth: true, title: "Rhythm" },
  },
  {
    path: "/sessions/unsorted",
    name: "sessions-unsorted",
    component: () => import("@/views/sessions/SessionsUnsortedView.vue"),
    meta: { requiresAuth: true, title: "Sort what the party learned" },
  },
  {
    path: "/sessions/:id",
    name: "session-detail",
    component: () => import("@/views/sessions/SessionDetailView.vue"),
    meta: { requiresAuth: true, title: "Session" },
  },

  // Canon (#1226)
  {
    // One part at a time (#1258 item 19). The pattern lists the parts, so `/canon/tonight` and
    // `/canon/import` are never read as one; a bare `/canon` opens the part the DM was last on.
    path: `/canon/:part(${CANON_PART_PATTERN})?`,
    name: "canon",
    component: () => import("@/views/canon/CanonView.vue"),
    meta: { requiresAuth: true, title: "Canon" },
  },
  {
    path: "/canon/tonight",
    name: "canon-tonight",
    component: () => import("@/views/canon/CanonTonightView.vue"),
    meta: { requiresAuth: true, title: "Tonight" },
  },
  {
    // An arc is a chapter of the Canon: the old page address opens the chapter on that arc.
    path: "/canon/arcs/:id",
    name: "canon-arc",
    redirect: (to) => ({ path: "/canon/arcs", query: { arc: to.params.id } }),
    meta: { requiresAuth: true, title: "Arc" },
  },
  {
    path: "/canon/import",
    name: "canon-import",
    component: () => import("@/views/canon/CanonImportView.vue"),
    meta: { requiresAuth: true, title: "Bring in a book" },
  },

  // Notes
  {
    path: "/notes",
    name: "notes",
    component: () => import("@/views/notes/NotesView.vue"),
    meta: { requiresAuth: true, title: "Campaign Notes" },
  },
  {
    path: "/notes/new",
    name: "note-new",
    component: () => import("@/views/notes/NoteDetailView.vue"),
    meta: { requiresAuth: true, title: "New Note" },
  },
  {
    path: "/notes/:id",
    name: "note-detail",
    component: () => import("@/views/notes/NoteDetailView.vue"),
    meta: { requiresAuth: true, title: "Note" },
  },

  // Calendar
  {
    path: "/calendar",
    name: "calendar",
    component: () => import("@/views/calendar/CalendarView.vue"),
    meta: { requiresAuth: true, title: "Faerûn Calendar" },
  },

  // Scriptorium
  {
    path: "/scriptorium",
    name: "scriptorium",
    component: () => import("@/scriptorium/views/ScriptoriumView.vue"),
    meta: { requiresAuth: true, title: "Scriptorium" },
  },
  // fullscreenMobile: below md this route is either the phone reading view
  // or the "writing needs more room" explanation (#915 story 7), both of
  // which draw their own compact chrome — same contract as the NPC/monster
  // sheets and quest surfaces.
  {
    path: "/scriptorium/new",
    name: "scriptorium-new",
    component: () => import("@/scriptorium/views/ScriptoriumEditorView.vue"),
    meta: { requiresAuth: true, title: "New Document", fullscreenMobile: true },
  },
  {
    path: "/scriptorium/:id",
    name: "scriptorium-editor",
    component: () => import("@/scriptorium/views/ScriptoriumEditorView.vue"),
    meta: { requiresAuth: true, title: "Edit Document", fullscreenMobile: true },
  },

  // Illuminator (#1435): the picture editor on any picture of yours, outside a book or a record
  {
    path: "/illuminator",
    name: "illuminator",
    component: () => import("@/illuminator/views/IlluminatorView.vue"),
    meta: { requiresAuth: true, title: "Illuminator" },
  },

  // NPCs
  {
    path: "/npcs",
    name: "npcs",
    component: () => import("@/views/npcs/NpcsView.vue"),
    meta: { requiresAuth: true, title: "NPC Tracker" },
    // `:id` is a *child* so the grid stays mounted while a single NPC is being
    // read: on tablet and up the sheet is a modal over the list, and remounting
    // the list underneath it would throw away scroll position and the revealed
    // page of the infinite scroll — the two things the modal exists to keep.
    // `NpcDetailView` still takes the whole screen when it should (any phone
    // width, and `?edit=true` everywhere), and `NpcsView` renders nothing then.
    // See `useDetailModal`.
    children: [
      {
        path: ":id",
        name: "npc-detail",
        component: () => import("@/views/npcs/NpcDetailView.vue"),
        // fullscreenMobile: the mobile screen is a full-screen takeover with its
        // own top + bottom bars, so the global AppTopBar / DmBottomNav are
        // suppressed on phones to avoid two stacked, overlapping bars. Meta is
        // merged across matched records, so nesting does not hide it.
        meta: { requiresAuth: true, title: "NPC Sheet", fullscreenMobile: true },
      },
    ],
  },
  {
    path: "/npcs/new",
    name: "npc-new",
    component: () => import("@/views/npcs/NpcDetailView.vue"),
    // Deliberately NOT nested under /npcs: creating an NPC is the full editor at
    // every width, so there is no list to sit over. Static segments outrank the
    // `:id` param, so this still wins the match.
    // fullscreenMobile: the mobile edit screen is a full-screen takeover with
    // its own top + bottom bars, so the global AppTopBar / DmBottomNav are
    // suppressed on phones to avoid two stacked, overlapping bars. Desktop is
    // unaffected (the flag only applies below md).
    meta: { requiresAuth: true, title: "New NPC", fullscreenMobile: true },
  },
  {
    // The World web (#1084) replaced the Relationship Web at /npcs/web: every tie in the campaign, not only the ones between people.
    path: "/web",
    name: "world-web",
    component: () => import("@/views/world/WorldWebView.vue"),
    meta: { requiresAuth: true, title: "World Web" },
  },
  // The old address of the web: a bookmark or link still lands on it, not on an NPC called "web".
  { path: "/npcs/web", redirect: "/web" },
  {
    // The one-off review of links from before family trees (#1083): which way each old "Family" link goes.
    path: "/npcs/family-links",
    name: "npc-family-links",
    component: () => import("@/views/npcs/SortFamilyLinksView.vue"),
    meta: { requiresAuth: true, title: "Sort Out Family Links" },
  },
  {
    // A family tree centred on one person (#1083); :key is a person key, npc:<uuid> or pc:<uuid>.
    path: "/family/:key",
    name: "family-tree",
    component: () => import("@/views/family/FamilyTreeView.vue"),
    meta: { requiresAuth: true, title: "Family Tree" },
  },
  {
    path: "/npcs/sets",
    name: "npc-sets",
    component: () => import("@/views/npcs/NpcSetsView.vue"),
    meta: { requiresAuth: true, title: "NPC Sets" },
  },

  // Gallery — account-wide library of every generated image
  {
    path: "/gallery",
    name: "gallery",
    component: () => import("@/views/gallery/GalleryView.vue"),
    meta: { requiresAuth: true, title: "Gallery" },
  },

  // Simulacrum (portrait → 3D mini)
  {
    path: "/minis",
    name: "minis",
    component: () => import("@/views/minis/MinisView.vue"),
    meta: { requiresAuth: true, layout: "default", title: "Simulacrum" },
  },
  {
    path: "/minis/forge",
    name: "minis-forge",
    component: () => import("@/views/minis/SimulacrumForgeView.vue"),
    meta: { requiresAuth: true, layout: "default", title: "Simulacrum" },
  },
  // Monsters
  {
    path: "/monsters",
    name: "monsters",
    component: () => import("@/views/monsters/MonstersView.vue"),
    meta: { requiresAuth: true, title: "Bestiary" },
    // Same shape as `/npcs` — `:id` is a child so the bestiary grid stays
    // mounted while one monster is being read. See the note there.
    children: [
      {
        path: ":id",
        name: "monster-detail",
        component: () => import("@/views/monsters/MonsterDetailView.vue"),
        // fullscreenMobile: the mobile screen is a full-screen takeover with its
        // own top + bottom bars, so the global AppTopBar / DmBottomNav are
        // suppressed on phones to avoid two stacked, overlapping bars. Meta is
        // merged across matched records, so nesting does not hide it.
        meta: { requiresAuth: true, title: "Monster", fullscreenMobile: true },
      },
    ],
  },
  {
    path: "/monsters/new",
    name: "monster-new",
    component: () => import("@/views/monsters/MonsterDetailView.vue"),
    // Deliberately NOT nested under /monsters: creating a monster is the full
    // editor at every width, so there is no list to sit over. Static segments
    // outrank the `:id` param, so this still wins the match.
    // fullscreenMobile: the mobile edit screen is a full-screen takeover with
    // its own top + bottom bars, so the global AppTopBar / DmBottomNav are
    // suppressed on phones to avoid two stacked, overlapping bars. Desktop is
    // unaffected (the flag only applies below md).
    meta: { requiresAuth: true, title: "New Monster", fullscreenMobile: true },
  },

  // Party
  {
    path: "/party",
    name: "party",
    component: () => import("@/views/party/PartyView.vue"),
    meta: { requiresAuth: true, title: "Party Tracker", skeleton: "rows" },
  },
  {
    path: "/party/new",
    name: "party-member-new",
    component: () => import("@/views/player/PlayerCharacterCreateView.vue"),
    meta: { requiresAuth: true, title: "Create Character" },
  },
  {
    // Before /party/:id, or "fallen" is read as a character id.
    path: "/party/fallen",
    name: "party-fallen",
    component: () => import("@/views/party/PartyFallenView.vue"),
    // darkChrome: the wall is always dark, so the bars around it go dark with it.
    meta: { requiresAuth: true, title: "Hall of the Fallen", darkChrome: true },
  },
  {
    path: "/party/:id",
    name: "party-member",
    component: () => import("@/views/party/PartyMemberView.vue"),
    meta: { requiresAuth: true, title: "Character Sheet" },
  },

  // Spells
  {
    path: "/spells",
    name: "spells",
    component: () => import("@/views/spells/SpellsView.vue"),
    meta: { requiresAuth: true, title: "Spellbook" },
    // Same shape as `/monsters`: `:id` is a child so the spellbook grid stays
    // mounted while one spell is being read. See `useDetailModal`.
    children: [
      {
        path: ":id",
        name: "spell-detail",
        component: () => import("@/views/spells/SpellDetailView.vue"),
        // fullscreenMobile: reading on a phone is a takeover with its own app
        // bar (SpellSheetMobile), so the global bars are suppressed below md.
        meta: { requiresAuth: true, title: "Spell", fullscreenMobile: true },
      },
    ],
  },
  {
    path: "/spells/new",
    name: "spell-new",
    component: () => import("@/views/spells/SpellDetailView.vue"),
    // Deliberately NOT nested under /spells: creating a spell is the full
    // editor at every width, so there is no list to sit over. Static segments
    // outrank the `:id` param, so this still wins the match.
    meta: { requiresAuth: true, title: "New Spell" },
  },

  // Vault (Items)
  {
    path: "/vault",
    name: "vault",
    component: () => import("@/views/items/ItemsView.vue"),
    meta: { requiresAuth: true, title: "Vault" },
  },
  {
    path: "/vault/new",
    name: "item-new",
    component: () => import("@/views/items/ItemDetailView.vue"),
    meta: { requiresAuth: true, title: "New Item" },
  },
  {
    path: "/vault/:id",
    name: "item-detail",
    component: () => import("@/views/items/ItemDetailView.vue"),
    meta: { requiresAuth: true, title: "Item" },
  },

  // Dungeon Craft (tabbed hub: features + traps + puzzles; the other old tabs redirect to their own pages)
  {
    path: "/dungeon-craft",
    name: "dungeon-craft",
    component: () => import("@/views/dungeon-features/DungeonCraftView.vue"),
    meta: { requiresAuth: true, title: "Dungeon Craft" },
    beforeEnter: dungeonCraftTabRedirect,
  },
  { path: "/dungeon-features", redirect: "/dungeon-craft" },
  { path: "/traps",            redirect: { path: "/dungeon-craft", query: { tab: "traps" } } },
  { path: "/puzzles",          redirect: { path: "/dungeon-craft", query: { tab: "puzzles" } } },
  // A redirect keeps the query it arrived with (a function form), so a link with extra keys is not stripped.
  { path: "/notice-boards",    redirect: (to) => ({ path: "/locations", query: { ...to.query, tab: "notice-boards" } }) },

  // Loot tables: a page of its own in every system; the Vault shows it as its second tab where it is offered.
  {
    path: "/loot-tables",
    name: "loot-tables",
    component: () => import("@/views/items/LootTablesView.vue"),
    meta: { requiresAuth: true, title: "Loot Tables" },
  },

  // Roll Tables: a page of its own (#1437); the detail views live beside the other dungeon craft details.
  {
    path: "/roll-tables",
    name: "roll-tables",
    component: () => import("@/views/rollTables/RollTablesView.vue"),
    meta: { requiresAuth: true, title: "Roll Tables" },
  },
  {
    path: "/roll-tables/new",
    name: "roll-table-new",
    component: () => import("@/views/dungeon-features/RollTableDetailView.vue"),
    meta: { requiresAuth: true, title: "New Roll Table" },
  },
  {
    path: "/roll-tables/:id",
    name: "roll-table-detail",
    component: () => import("@/views/dungeon-features/RollTableDetailView.vue"),
    meta: { requiresAuth: true, title: "Roll Table" },
  },

  // Cartographer — tile-based map editor (M1 skeleton; see context/features/cartographer.md)
  {
    path: "/cartographer",
    name: "cartographer-list",
    component: () => import("@/cartographer/views/CartographerListView.vue"),
    meta: { requiresAuth: true, title: "Cartographer" },
  },
  // Start a map and Bring a map (#1125, frames 05 and 06) take the whole screen like the editor does.
  {
    path: "/cartographer/new",
    name: "cartographer-new",
    component: () => import("@/cartographer/views/CartographerStartView.vue"),
    meta: { requiresAuth: true, title: "New Map", fullscreenMobile: true },
  },
  {
    path: "/cartographer/bring",
    name: "cartographer-bring",
    component: () => import("@/cartographer/views/CartographerBringView.vue"),
    meta: { requiresAuth: true, title: "Bring a Map", fullscreenMobile: true },
  },
  {
    path: "/cartographer/packs",
    name: "cartographer-packs",
    component: () => import("@/cartographer/views/TilePackManagerView.vue"),
    meta: { requiresAuth: true, title: "Tile Packs" },
  },
  {
    path: "/cartographer/:id",
    name: "cartographer-editor",
    component: () => import("@/cartographer/views/CartographerEditorView.vue"),
    meta: { requiresAuth: true, title: "Edit Map", fullscreenMobile: true },
  },
  // Exploring a site: the Play screen with the party walking its map (#1125 decision 9). It replaced the Atlas
  // pane's Run layout, so `?run=true` no longer means anything.
  {
    path: "/locations/:id/explore",
    name: "site-explore",
    component: () => import("@/views/locations/SiteExploreView.vue"),
    meta: { requiresAuth: true, title: "Exploring" },
  },
  // One Table screen per map (epic #1133): follows the party, shows a fight on this map while one is live, for a screen the table looks at.
  {
    path: "/locations/:id/table",
    name: "map-table",
    component: () => import("@/views/locations/MapTableView.vue"),
    meta: { requiresAuth: true, title: "Table screen" },
  },

  // Loot table detail
  {
    path: "/loot-tables/new",
    name: "loot-table-new",
    component: () => import("@/views/dungeon-features/LootTableDetailView.vue"),
    meta: { requiresAuth: true, title: "New Loot Table" },
  },
  {
    path: "/loot-tables/:id",
    name: "loot-table-detail",
    component: () => import("@/views/dungeon-features/LootTableDetailView.vue"),
    meta: { requiresAuth: true, title: "Loot Table" },
  },

  // Notice board (#1064): a board is created with a name, then built in place (it saves itself).
  {
    path: "/notice-boards/new",
    name: "notice-board-new",
    component: () => import("@/views/dungeon-features/NoticeBoardNewView.vue"),
    meta: { requiresAuth: true, title: "New Notice Board" },
  },
  {
    path: "/notice-boards/:id",
    name: "notice-board-detail",
    component: () => import("@/views/dungeon-features/NoticeBoardDetailView.vue"),
    meta: { requiresAuth: true, title: "Notice Board" },
  },

  // Trap detail
  {
    path: "/traps/new",
    name: "trap-new",
    component: () => import("@/views/traps/TrapDetailView.vue"),
    meta: { requiresAuth: true, title: "New Trap" },
  },
  {
    path: "/traps/:id",
    name: "trap-detail",
    component: () => import("@/views/traps/TrapDetailView.vue"),
    meta: { requiresAuth: true, title: "Trap" },
  },

  // Dungeon feature detail
  {
    path: "/dungeon-features/new",
    name: "dungeon-feature-new",
    component: () => import("@/views/dungeon-features/DungeonFeatureDetailView.vue"),
    meta: { requiresAuth: true, title: "New Dungeon Feature" },
  },
  {
    path: "/dungeon-features/:id",
    name: "dungeon-feature-detail",
    component: () => import("@/views/dungeon-features/DungeonFeatureDetailView.vue"),
    meta: { requiresAuth: true, title: "Dungeon Feature" },
  },

  // Puzzle detail
  {
    path: "/puzzles/new",
    name: "puzzle-new",
    component: () => import("@/views/puzzles/PuzzleDetailView.vue"),
    meta: { requiresAuth: true, title: "New Puzzle" },
  },
  {
    path: "/puzzles/:id",
    name: "puzzle-detail",
    component: () => import("@/views/puzzles/PuzzleDetailView.vue"),
    meta: { requiresAuth: true, title: "Puzzle" },
  },

  // Character Codex
  {
    path: "/codex",
    redirect: "/codex/species",
  },
  {
    path: "/codex/:tab(species|backgrounds|classes|archetypes|abilities|feats)",
    name: "codex",
    component: () => import("@/views/codex/CharacterCodexView.vue"),
    meta: { requiresAuth: true, playerReadable: true, title: "Character Codex" },
  },

  { path: "/species", redirect: "/codex/species" },
  {
    path: "/species/new",
    name: "species-new",
    component: () => import("@/views/species/SpeciesDetailView.vue"),
    meta: { requiresAuth: true, title: "New Species" },
  },
  {
    path: "/species/:id",
    name: "species-detail",
    component: () => import("@/views/species/SpeciesDetailView.vue"),
    meta: { requiresAuth: true, title: "Species" },
  },

  { path: "/features", redirect: "/codex/abilities" },
  {
    path: "/features/new",
    name: "feature-new",
    component: () => import("@/views/features/FeatureDetailView.vue"),
    meta: { requiresAuth: true, title: "New Ability" },
  },
  {
    path: "/features/:id",
    name: "feature-detail",
    component: () => import("@/views/features/FeatureDetailView.vue"),
    meta: { requiresAuth: true, title: "Ability" },
  },

  { path: "/feats", redirect: "/codex/feats" },
  {
    path: "/feats/new",
    name: "feat-new",
    component: () => import("@/views/features/FeatureDetailView.vue"),
    meta: { requiresAuth: true, title: "New Feat" },
  },

  { path: "/levelup/custom", redirect: "/codex/archetypes" },
  {
    path: "/levelup/custom/new",
    name: "archetype-new",
    component: () => import("@/views/levelup/CustomSubclassEditorView.vue"),
    meta: { requiresAuth: true, title: "New Archetype" },
  },
  {
    path: "/levelup/custom/:id",
    name: "archetype-detail",
    component: () => import("@/views/levelup/CustomSubclassEditorView.vue"),
    meta: { requiresAuth: true, title: "Archetype" },
  },

  { path: "/levelup/classes", redirect: "/codex/classes" },
  {
    path: "/levelup/classes/new",
    name: "custom-class-new",
    component: () => import("@/views/levelup/CustomClassEditorView.vue"),
    meta: { requiresAuth: true, title: "New Class" },
  },
  {
    path: "/levelup/classes/:id",
    name: "custom-class-detail",
    component: () => import("@/views/levelup/CustomClassEditorView.vue"),
    meta: { requiresAuth: true, title: "Class" },
  },

  { path: "/backgrounds", redirect: "/codex/backgrounds" },
  {
    path: "/backgrounds/new",
    name: "background-new",
    component: () => import("@/views/backgrounds/BackgroundDetailView.vue"),
    meta: { requiresAuth: true, title: "New Background" },
  },
  {
    path: "/backgrounds/:id",
    name: "background-detail",
    component: () => import("@/views/backgrounds/BackgroundDetailView.vue"),
    meta: { requiresAuth: true, title: "Background" },
  },

  // Hall of Heroes
  {
    path: "/hall-of-heroes",
    name: "hall-of-heroes",
    component: () => import("@/views/HallOfHeroesView.vue"),
    meta: { requiresAuth: true, title: "Hall of Heroes" },
  },
  {
    path: "/hall-of-heroes/:id",
    name: "hero-detail",
    component: () => import("@/views/HeroDetailView.vue"),
    meta: { requiresAuth: true, title: "Hero" },
  },
  {
    path: "/hall-of-heroes/new",
    name: "hero-new",
    component: () => import("@/views/HeroEditorView.vue"),
    meta: { requiresAuth: true, title: "New Hero" },
  },
  {
    path: "/hall-of-heroes/:id/edit",
    name: "hero-edit",
    component: () => import("@/views/HeroEditorView.vue"),
    meta: { requiresAuth: true, title: "Edit Hero" },
  },

  // Encounters
  {
    path: "/encounters",
    name: "encounters",
    component: () => import("@/views/encounters/EncountersView.vue"),
    meta: { requiresAuth: true, title: "Encounters" },
  },
  {
    path: "/encounters/new",
    name: "encounter-new",
    component: () => import("@/views/encounters/EncounterDetailView.vue"),
    meta: { requiresAuth: true, title: "New Encounter" },
  },
  {
    path: "/encounters/:id",
    name: "encounter-detail",
    component: () => import("@/views/encounters/EncounterDetailView.vue"),
    meta: { requiresAuth: true, title: "Encounter Builder" },
  },
  {
    path: "/encounters/:id/run",
    name: "encounter-run",
    component: () => import("@/views/encounters/EncounterRunView.vue"),
    meta: { requiresAuth: true, title: "Combat", skeleton: "rows" },
  },

  // The AI-run table (#1021): the DM plays a character, the Narrator (the AI Dungeon Master) tells the story.
  {
    path: "/table",
    name: "ai-table",
    component: () => import("@/aiTable/views/TableStartView.vue"),
    meta: { requiresAuth: true, title: "The table" },
  },
  {
    // The record the table keeps (#1021), as the DM reads it: everything, hidden facts included, with Reveal.
    path: "/table/story",
    name: "table-story",
    component: () => import("@/aiTable/views/TableStoryView.vue"),
    meta: { requiresAuth: true, title: "The story so far" },
  },
  // A sitting is played on the player side (below): an old address goes to the door, which picks the story up.
  { path: "/table/:sessionId", redirect: "/table" },
  {
    // The same record as the played character may read it: what the party knows, and nothing hidden.
    path: "/play/table/story",
    name: "play-table-story",
    component: () => import("@/aiTable/views/TableStoryView.vue"),
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "The story so far" },
  },
  {
    // Playing is done as a player (maintainer, 17 Nov 2026): the sitting lives in the player portal, under the
    // played character's lens (`useTableUiStore().tablePlay`), so the DM's navigation and toolkit are not on screen.
    // `new` is a conversation that does not exist yet; its first turn creates it and the address becomes the real id.
    // fullscreenMobile: below md the screen draws its own bar and Story / Sheet / Scene tabs (Solo Table, frame 09).
    path: "/play/table/:sessionId",
    name: "table-session",
    component: () => import("@/aiTable/views/TableView.vue"),
    // fillsMain: the story, the sheet and the scene are three columns that fill the page and scroll on their own.
    meta: { requiresAuth: true, requiresPlayer: true, layout: "player", title: "The table", fullscreenMobile: true, fillsMain: true },
  },

  // Quests
  {
    path: "/quests",
    name: "quests",
    component: () => import("@/views/quests/QuestsView.vue"),
    meta: { requiresAuth: true, title: "Quest Log" },
  },
  {
    path: "/quests/new",
    name: "quest-new",
    component: () => import("@/views/quests/QuestDetailView.vue"),
    // Deliberately NOT nested under /quests: creating a quest is the full
    // editor at every width, so there is no list to sit over. Static segments
    // outrank the `:id` param, so this still wins the match.
    meta: { requiresAuth: true, title: "New Quest" },
  },
  {
    path: "/quests/:id",
    name: "quest-detail",
    component: () => import("@/views/quests/QuestDetailView.vue"),
    // Also NOT nested: a quest is one full screen (the story flow with a
    // drawer, #1183), never a modal over the log — "i utterly
    // dont like the quest in a modal. its too much data and inconsistent."
    // This used to be a child of `/quests` so the overview could pop over the
    // list the way an NPC's sheet does, but a quest holds far more state than
    // a glance can carry, and the story-flow graph and the run cockpit were
    // already full-screen commitments under that scheme — the modal only ever
    // covered one of three surfaces. `/quests/new` above still wins the match
    // against this `:id` (static segments outrank dynamic ones), so ordering
    // still matters even without the nesting.
    // fullscreenMobile: below md the quest surfaces draw their own top bar and
    // docked action bar (#872, "Quest Phone Frames") — the same takeover the
    // NPC and monster sheets use, so the run cockpit's fold is not spent on
    // two stacked bars. Desktop and tablets are untouched.
    meta: { requiresAuth: true, title: "Quest", fullscreenMobile: true },
  },
  {
    path: "/quests/:id/beats/:beatId",
    name: "quest-beat-detail",
    // A beat is the quest screen's opened drawer, not a page of its own (#1183):
    // old links and bookmarks land on it, other query keys carried along.
    redirect: (to) => ({
      path: `/quests/${String(to.params.id)}`,
      query: { ...to.query, beat: String(to.params.beatId), open: "1" },
    }),
    meta: { requiresAuth: true, title: "Quest Beat", fullscreenMobile: true },
  },

  // Workshop (Crafting)
  {
    path: "/crafting",
    name: "crafting",
    component: () => import("@/views/crafting/CraftingView.vue"),
    meta: { requiresAuth: true, title: "Workshop" },
  },
  {
    path: "/downtime",
    name: "downtime",
    component: () => import("@/views/downtime/DowntimeBoardView.vue"),
    meta: { requiresAuth: true, title: "The Interlude" },
  },
  {
    path: "/crafting/new",
    name: "crafting-new",
    component: () => import("@/views/crafting/CraftingRecipeView.vue"),
    meta: { requiresAuth: true, title: "New Recipe" },
  },
  {
    path: "/crafting/:id",
    name: "crafting-detail",
    component: () => import("@/views/crafting/CraftingRecipeView.vue"),
    meta: { requiresAuth: true, title: "Recipe" },
  },

  // Atlas (Locations)
  {
    path: "/locations",
    name: "locations",
    component: () => import("@/views/locations/LocationsView.vue"),
    meta: { requiresAuth: true, title: "Atlas" },
  },
  {
    path: "/locations/new",
    name: "location-new",
    component: () => import("@/views/locations/LocationCreateView.vue"),
    meta: { requiresAuth: true, title: "New Location" },
  },
  // A place has one DM screen now, the Atlas (`/locations?at=<id>`, see
  // `placeRoute`) — this path survives only so an old bookmark or external
  // link still lands somewhere real, carrying over whatever mode flags it had.
  {
    path: "/locations/:id",
    redirect: (to) => ({ path: "/locations", query: { ...to.query, at: to.params.id } }),
  },
  // A place's map is a tab in the Atlas; changing it is this full-screen
  // editor, like the Scriptorium's (#1125). `?layer=` picks where it opens.
  {
    path: "/locations/:id/map",
    name: "place-map-editor",
    component: () => import("@/cartographer/views/PlaceMapEditorView.vue"),
    meta: { requiresAuth: true, title: "Edit Map", fullscreenMobile: true },
  },

  // A town's or a land's map, grown by Mapwright and kept on the place (#1456).
  {
    path: "/locations/:id/generate",
    name: "place-map-generate",
    component: () => import("@/mapwright/views/RollMapView.vue"),
    meta: { requiresAuth: true, title: "Roll a Map", fullscreenMobile: true },
  },

  // Book Nook: the list of a campaign's nooks, beside the Cartographer. Creating one opens its studio (#1142).
  {
    path: "/book-nook",
    name: "book-nook",
    component: () => import("@/views/bookNook/BookNookListView.vue"),
    meta: { requiresAuth: true, title: "Book Nook" },
  },
  // The Book Nook studio: a nook's layers, stage and inspector, full screen like Edit map (#1142). It saves itself.
  {
    path: "/book-nook/:id",
    name: "book-nook-studio",
    component: () => import("@/views/bookNook/BookNookStudioView.vue"),
    meta: { requiresAuth: true, title: "Book Nook", fullscreenMobile: true },
  },

  // Deities (Pantheon)
  {
    path: "/deities",
    name: "deities",
    component: () => import("@/views/deities/DeityListView.vue"),
    meta: { requiresAuth: true, title: "Pantheon" },
  },
  {
    path: "/deities/new",
    name: "deity-new",
    component: () => import("@/views/deities/DeityDetailView.vue"),
    meta: { requiresAuth: true, title: "New Deity" },
  },
  {
    path: "/deities/:id",
    name: "deity-detail",
    component: () => import("@/views/deities/DeityDetailView.vue"),
    meta: { requiresAuth: true, title: "Deity" },
  },

  // Pantheons
  {
    path: "/pantheons",
    name: "pantheons",
    component: () => import("@/views/pantheons/PantheonListView.vue"),
    meta: { requiresAuth: true, title: "Pantheons" },
  },
  {
    path: "/pantheons/new",
    name: "pantheon-new",
    component: () => import("@/views/pantheons/PantheonDetailView.vue"),
    meta: { requiresAuth: true, title: "New Pantheon" },
  },
  {
    path: "/pantheons/:id",
    name: "pantheon-detail",
    component: () => import("@/views/pantheons/PantheonDetailView.vue"),
    meta: { requiresAuth: true, title: "Pantheon" },
  },

  // Factions
  {
    path: "/factions",
    name: "factions",
    component: () => import("@/views/factions/FactionListView.vue"),
    meta: { requiresAuth: true, title: "Factions" },
  },
  {
    path: "/factions/new",
    name: "faction-new",
    component: () => import("@/views/factions/FactionDetailView.vue"),
    meta: { requiresAuth: true, title: "New Faction" },
  },
  {
    path: "/factions/:id",
    name: "faction-detail",
    component: () => import("@/views/factions/FactionDetailView.vue"),
    meta: { requiresAuth: true, title: "Faction" },
  },

  // Rules Reliquary
  {
    path: "/rules",
    name: "rules",
    component: () => import("@/views/rules/RulesView.vue"),
    meta: { requiresAuth: true, title: "Rules Reliquary" },
  },
  {
    path: "/rules/new",
    name: "rule-new",
    component: () => import("@/views/rules/RuleEditView.vue"),
    meta: { requiresAuth: true, title: "New Rule" },
  },
  {
    path: "/rules/:id",
    name: "rule-detail",
    component: () => import("@/views/rules/RuleEditView.vue"),
    meta: { requiresAuth: true, title: "Edit Rule" },
  },

  // Soundboard
  {
    path: "/soundboard",
    name: "soundboard",
    component: () => import("@/views/soundboard/SoundboardView.vue"),
    meta: { requiresAuth: true, title: "Soundboard" },
  },
  {
    // The CC-BY half of the curated library has to be credited somewhere in
    // the app; this is that somewhere.
    path: "/soundboard/credits",
    name: "sound-library-credits",
    component: () => import("@/views/soundboard/SoundLibraryCreditsView.vue"),
    meta: { requiresAuth: true, title: "Grimoire Sounds credits" },
  },
  {
    path: "/spotify/callback",
    name: "spotify-callback",
    component: () => import("@/views/soundboard/SpotifyCallbackView.vue"),
    meta: { layout: "auth" },
  },

  // Card Forge
  {
    path: "/forge",
    name: "forge",
    component: () => import("@/views/cardforge/CardForgeView.vue"),
    meta: { requiresAuth: true, title: "Card Forge" },
  },
  // Character Sheet Export
  {
    path: "/character-sheet",
    name: "character-sheet-picker",
    component: () => import("@/views/publishing/CharacterSheetView.vue"),
    meta: { requiresAuth: true, title: "Character Sheet" },
  },
  {
    path: "/character-sheet/:partyMemberId",
    name: "character-sheet",
    component: () => import("@/views/publishing/CharacterSheetView.vue"),
    meta: { requiresAuth: true, title: "Character Sheet" },
  },
  // The Mint
  {
    path: "/tokens",
    name: "tokens",
    component: () => import("@/views/tokenforge/TokenForgeView.vue"),
    meta: { requiresAuth: true, title: "The Mint" },
  },
  // Admin
  {
    path: "/admin",
    name: "admin",
    component: () => import("@/views/admin/AdminView.vue"),
    meta: { requiresAuth: true, requiresAdmin: true, title: "Admin" },
  },

  // Dev-only: sheet calibration and the component catalogue (#622). Registered
  // in dev and in Vercel preview builds — so a PR's preview can be used to review
  // them — but never in production.
  ...(import.meta.env.DEV || __PREVIEW_BUILD__
    ? [
        {
          path: "/dev/sheet-calibration",
          name: "sheet-calibration",
          // No auth: lets a headless browser hit it directly with query params
          // to drive theme/side/size/debug for screenshot-based calibration.
          component: () => import("@/views/dev/SheetCalibrationView.vue"),
          meta: { requiresAuth: false, title: "Sheet Calibration" },
        },
        {
          path: "/dev/components",
          name: "component-catalogue",
          // No auth, same reason as above: a headless pass screenshots the
          // primitives per theme via ?theme=<id> to catch visual drift that
          // lint, typecheck and unit tests cannot see (#622).
          component: () => import("@/views/dev/ComponentCatalogueView.vue"),
          meta: { requiresAuth: false, title: "Component Catalogue" },
        },
        {
          path: "/dev/mapwright",
          name: "mapwright-dev",
          // Headless passes screenshot every size, hand and paint through its query params (#1456).
          component: () => import("@/mapwright/views/MapwrightDevView.vue"),
          meta: { requiresAuth: false, title: "Mapwright Bench" },
        },
      ]
    : []),

  // 404
  {
    path: "/:pathMatch(.*)*",
    name: "not-found",
    component: () => import("@/views/NotFoundView.vue"),
  },
];
