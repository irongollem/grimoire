import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

/**
 * Every client call to an edge function is accounted for (#1437 l5).
 *
 * The AI-use notice used to open on page load. It now opens at the DM's first AI action (`useAiUseGate`), so each
 * user-started AI action has to await `ensureAiNotice()` before it shows progress or sends anything. There is no
 * shared client wrapper for those calls, so nothing in the types stops a new generator from skipping it. This test is
 * that stop: it finds every file under `src/` that calls an edge function and holds the set equal to `SITES` below,
 * so a new call site fails here until someone says how it reaches a gate (or why it needs none).
 *
 * The five classes:
 *   gate here    the file itself awaits `ensureAiNotice` / `requireCredits` / `canSpend`.
 *   gatedBy      the click that reaches this call passes one of the named files' gates (each must contain one).
 *   functional   AI that finds rather than makes (search by meaning, and its judged ranking): exempt, because the
 *                notice is for generative AI (the maintainer, 12 Dec 2026: it is "for people who hate generative
 *                AI, not functional AI"; context/compliance/ai-act.md §4).
 *   background   runs without a click and generates nothing new (indexing, cleanup, follow-ons of a gated turn).
 *   notAi        not an AI call at all (billing, admin tools, storage, feeds).
 *
 * Whether a gate sits on the path to the call, rather than merely somewhere in the file, is not checked here. A
 * `gatedBy` path crosses modules (a card's run in one file, its transport in another), and a textual "gate before
 * call" order fails on files whose transport is defined above the function that gates it (`useTableTurn`). The
 * placement is held by behaviour instead: each gate's caller has a test that Not now sends nothing (the Familiar's
 * send and launch, the table's turns, the credit gates, `sendChatLine`, `RefinePictureDialog`).
 */
type Site =
  | { gate: "here" }
  | { gatedBy: readonly string[]; why: string }
  | { functional: typeof FUNCTIONAL }
  | { background: string }
  | { notAi: string };

const FUNCTIONAL = "functional (embedding search), not generative: the notice covers generative AI";

const ASK = "src/composables/ask/useAskConversation.ts";
const WALK = "src/composables/ask/useAskWalk.ts";

const SITES: Record<string, Site> = {
  // ── src/ai: the generators. Most run from a card in the Familiar (`launch`), the rest from the panel that owns them.
  "src/ai/entityTextGeneration.ts": {
    gatedBy: [ASK, "src/components/locations/site/SiteRoomList.vue", "src/components/quests/inspector/QuestBeatFillBar.vue", "src/components/inventory/InventoryCatalogueCreate.vue", "src/components/campaign/DocumentImportTab.vue", "src/components/quests/overview/QuestPasteImportPanel.vue", "src/ai/useTextEnhancement.ts"],
    why: "The text step of every entity generator: Ask cards, the room fill, the beat fill, the catalogue's new item, a document import's statblocks, and the rich-text enhance bubble.",
  },
  "src/ai/useCanonSuggestions.ts": { gatedBy: [ASK, WALK], why: "Run by the canon cards in the Familiar and by the canon walk's drafts (`runDraft`); CanonReview only shows what they kept." },
  "src/ai/useChroniclerTextGeneration.ts": { gatedBy: [ASK], why: "Only chronicleAskAdapter calls it." },
  "src/ai/useComplicationGeneration.ts": { gatedBy: ["src/components/encounters/ComplicationGeneratorDialog.vue"], why: "The dialog's Generate button." },
  "src/ai/useConnectionSuggestions.ts": { gatedBy: [ASK], why: "ConnectionSuggestions.vue only opens the Familiar's card (`openCard`); connectionSuggestionsAskAdapter runs it." },
  "src/ai/useCutoutGeneration.ts": { gatedBy: ["src/components/common/entity/EntityImageBlock.vue", "src/components/bookNook/studio/addCutout/AddCutoutDialog.vue"], why: "The picture block's cutout button and the nook's Add cutout dialog." },
  "src/ai/useDowntimeGeneration.ts": { gatedBy: ["src/components/downtime/DowntimeResolvePanel.vue"], why: "The resolve panel's button." },
  "src/ai/useEncounterGeneration.ts": { gatedBy: [ASK], why: "Only useGenerateEncounter calls it, from encounterAskAdapter." },
  "src/ai/useEntityImageGeneration.ts": { gatedBy: ["src/components/common/entity/EntityImageBlock.vue", "src/ai/useMissingPortrait.ts"], why: "The picture block's generate button and the missing-portrait fill." },
  "src/ai/useImageGeneration.ts": { gatedBy: [ASK, "src/composables/bookNook/useStartNook.ts"], why: "The picture step of the Ask generators, and a new nook's painting." },
  "src/ai/useLocationGeneration.ts": { gatedBy: [ASK], why: "Only useGenerateLocation calls it, from locationAskAdapter." },
  "src/ai/useLootGeneration.ts": { gatedBy: [ASK], why: "Only useGenerateLootTable calls it, from lootTableAskAdapter." },
  "src/ai/useMiniForge.ts": { gatedBy: ["src/components/simulacrum/MiniSculptStep.vue", "src/components/simulacrum/MiniStylizeStep.vue"], why: "The two forge steps' buttons." },
  "src/ai/useMusicGeneration.ts": { gatedBy: [ASK], why: "musicTrackAskAdapter runs it; SoundForm only recovers finished jobs." },
  "src/ai/useNookPartGeneration.ts": { gatedBy: ["src/components/bookNook/studio/addCutout/AddCutoutDialog.vue"], why: "The Add cutout dialog." },
  "src/ai/useNpcGeneration.ts": { gatedBy: [ASK], why: "The NPC card's run (npcAskAdapter, and every generator that makes a portrait through it)." },
  "src/ai/useNpcVoiceCoach.ts": { gatedBy: [ASK], why: "Only npcVoiceAskAdapter calls it." },
  "src/ai/useQuestDesigner.ts": { gatedBy: ["src/components/quests/flow/QuestDesignerPanel.vue"], why: "The designer panel's turn." },
  "src/ai/useQuestGeneration.ts": { gatedBy: [ASK, "src/components/quests/flow/QuestDesignerPanel.vue"], why: "questHooksAskAdapter and the designer panel." },
  "src/ai/useRefinePicture.ts": { gatedBy: ["src/components/common/entity/RefinePictureDialog.vue"], why: "The refine dialog's button." },
  "src/ai/useRollTableGeneration.ts": { gatedBy: [ASK], why: "Only useGenerateRollTable calls it, from rollTableAskAdapter." },
  "src/ai/useScriptoriumDraft.ts": { gatedBy: [ASK], why: "Only scriptoriumDraftAskAdapter (through useGenerateScriptoriumDraft) calls it." },
  "src/ai/useTrapGeneration.ts": { gatedBy: [ASK], why: "Only useGenerateTrap calls it, from trapAskAdapter." },

  // ── The Familiar, the AI table and the other places a person starts a model by hand.
  "src/composables/ask/askTransport.ts": { gatedBy: [ASK], why: "`sendToAskTurn` is the transport `send` and the walk's helper turns stream through." },
  "src/aiTable/composables/useTableTurn.ts": { gate: "here" },
  "src/aiTable/components/prep/CampaignPrepDialog.vue": { gate: "here" },
  "src/components/notes/NoteTellSitting.vue": { gate: "here" },
  "src/composables/notes/useNoteReading.ts": { gate: "here" },
  "src/composables/party/useCharacterDoll.ts": { gate: "here" },
  "src/aiTable/composables/useForgetSitting.ts": { background: "Deletes a sitting and its clips; asks no model." },
  "src/aiTable/composables/useLeaveTable.ts": { background: "Closes a sitting whose turns passed useTableTurn's gate and writes its record." },
  "src/composables/voices/useTableVoice.ts": { background: "Reads aloud lines a gated table turn or Familiar answer already showed, and the price list; the person's own switch turns it on." },
  "src/composables/voices/useSpeechVoices.ts": { background: "Plays recorded samples of cast voices (free) and the admin's voice casting; the Familiar's greeting is a query that fires on mount." },
  "src/illuminator/composables/useIlluminatePicture.ts": { gatedBy: ["src/illuminator/components/IlluminateAskSection.vue"], why: "The section's three buttons are its only callers." },
  "src/illuminator/paint/useDescribedTips.ts": { gatedBy: ["src/illuminator/paint/components/NewBrushDialog.vue"], why: "The dialog's Describe it button is its only caller." },
  "src/composables/canon/useDescribeLook.ts": { gatedBy: ["src/components/canon/PremiseLook.vue"], why: "The premise look's button." },
  "src/composables/crafting/useCraftInventions.ts": { gatedBy: ["src/components/crafting/invention/InventorNotebook.vue", "src/components/crafting/workbench/ExperimentBench.vue"], why: "The notebook and the experiment bench." },
  "src/composables/simulacrum/useMinis.ts": { background: "Deletes a mini's files (`forge-mini` delete); not a generation." },
  "src/cartographer/composables/tilePackGenerator.ts": { gatedBy: ["src/cartographer/views/TilePackManagerView.vue"], why: "Generation runs from the tile pack manager; the library panels are the admin's." },
  "src/cartographer/composables/useMapExport.ts": { gatedBy: ["src/cartographer/components/CartographerAiStyleModal.vue"], why: "The style render is the modal's Render button." },
  "src/mapwright/composables/usePaintMap.ts": { gatedBy: ["src/mapwright/components/PaintFinish.vue"], why: "Its Paint button, for the first try and every later one, is the only caller of `start`." },
  "src/composables/campaign/useDocumentImport.ts": {
    gatedBy: ["src/components/campaign/DocumentImportTab.vue", "src/components/campaign/ArchiveAiExtract.vue", "src/components/quests/overview/QuestPasteImportPanel.vue"],
    why: "`useStartExtraction` is called by these three panels only.",
  },
  "src/composables/campaign/useArchiveImport.ts": { background: "Free dedupe judging (`import-match`) while an import's review opens; the extraction before it passed a gate." },
  "src/composables/campaign/useImportEntityMatches.ts": { background: "Free dedupe judging (`import-match`) while an import's review opens; the extraction before it passed a gate." },
  "src/composables/campaign/useCampaignMessages.ts": { gatedBy: ["src/components/chat/chatSend.ts"], why: "A played character's reply is asked for only by the chat's Send (`sendChatLine`), after the notice." },
  "src/composables/rules/useManualSuggestions.ts": { functional: FUNCTIONAL },
  "src/composables/useGlobalSearch.ts": { functional: FUNCTIONAL },
  "src/composables/ai/useBackgroundIndexing.ts": { background: "Embedding audits and backfills." },
  "src/composables/admin/useEmbeddingBackfill.ts": { background: "Admin embedding backfill." },
  "src/composables/quests/queueQuestEmbedding.ts": { background: "Embeds a saved quest." },
  "src/lib/canon/queueCanonEmbedding.ts": { background: "Embeds a saved canon entry." },
  "src/lib/queueEmbeddings.ts": { background: "Embeds saved records." },
  "src/composables/factions/useFactions.ts": { background: "Embeds a saved faction." },
  "src/composables/items/useItems.ts": { background: "Embeds a saved item." },
  "src/composables/locations/useLocations.ts": { background: "Embeds a saved location." },
  "src/composables/monsters/useMonsters.ts": { background: "Embeds a saved monster." },
  "src/composables/notes/useNotes.ts": { background: "Embeds a saved note." },
  "src/composables/npcs/useNpcs.ts": { background: "Embeds a saved NPC." },
  "src/lib/campaign/campaignFiles.ts": { background: "Cleans up a campaign's sitting, mini and reading files." },

  // ── Not AI.
  "src/components/auth/ParentRequestForm.vue": { notAi: "Asks a parent's consent by email." },
  "src/components/campaign/AiConnectionTab.vue": { notAi: "Shows the MCP connection address." },
  "src/components/sessions/schedule/CalendarSubscription.vue": { notAi: "A calendar feed." },
  "src/components/common/overlays/BugReportModal.vue": { notAi: "Bug report." },
  "src/components/player/PlayerSettingsCalendar.vue": { notAi: "A calendar feed." },
  "src/composables/account/useAccountDeletion.ts": { notAi: "Account deletion." },
  "src/composables/account/useDataExport.ts": { notAi: "Data export." },
  "src/composables/account/useFamily.ts": { notAi: "Child accounts." },
  "src/composables/admin/useAdminBugReports.ts": { notAi: "Bug reports." },
  "src/composables/admin/useAdminKeys.ts": { notAi: "The key vault." },
  "src/composables/admin/useAdminPlans.ts": { notAi: "Stripe plan sync." },
  "src/composables/admin/useAdminPricing.ts": { notAi: "Stripe price sync." },
  "src/composables/admin/useAdminRefunds.ts": { notAi: "Refunds." },
  "src/composables/admin/useAdminUsers.ts": { notAi: "Admin user tools." },
  "src/composables/admin/useInactivityNotice.ts": { notAi: "Admin email." },
  "src/composables/admin/useTermsNotice.ts": { notAi: "Admin email." },
  "src/composables/ai/useAiCredits.ts": { notAi: "Buying credits." },
  "src/composables/ai/useProviderModels.ts": { notAi: "Lists the models a provider offers." },
  "src/composables/billing/useStripe.ts": { notAi: "Checkout." },
  "src/composables/campaign/useEmailNotify.ts": { notAi: "Notification email." },
  "src/composables/openBook/useOpenBookPdf.ts": { notAi: "Renders a PDF." },
  "src/composables/openBook/usePublicOpenBook.ts": { notAi: "Reads a published book." },
  "src/scriptorium/composables/useScriptoriumPdf.ts": { notAi: "Renders a PDF." },
  "src/lib/audio/providers/freesound.ts": { notAi: "Sound search." },
  "src/lib/encounters/fightWire.ts": { notAi: "Fight commands: rules, not a model." },
  "src/lib/storage/list.ts": { notAi: "File storage." },
  "src/lib/storage/r2.ts": { notAi: "File storage." },
  "src/lib/storage/release.ts": { notAi: "File storage." },
  "src/views/auth/JoinCampaignView.vue": { notAi: "Join-request email." },
};

/** What a person's press must await before an AI call: the notice itself, or a credit gate that asks it first. */
const GATE_CALL = /\b(?:ensureAiNotice|requireCredits|canSpend)\s*\(/;
/** A call to an edge function: the supabase client's, or a raw fetch of its URL. */
const FUNCTION_CALL = /functions\s*\.\s*invoke\b|\/functions\/v1\//;

const root = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if ([".ts", ".vue"].includes(extname(name)) && !name.endsWith(".test.ts")) out.push(relative(root, full));
  }
  return out;
}

/** Without comments, so a doc line that mentions `requireCredits` or `/functions/v1/` neither passes nor trips a check. */
function code(path: string): string {
  return readFileSync(join(root, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1")
    .replace(/<!--[\s\S]*?-->/g, "");
}

const callers = walk(join(root, "src")).filter((path) => FUNCTION_CALL.test(code(path))).sort();

describe("every call to an edge function is accounted for (#1437 l5)", () => {
  // Bug caught: a new AI generator calling its function without the AI-use notice, because nothing said it had to.
  it("lists every file that calls an edge function, and only those", () => {
    const missing = callers.filter((path) => !(path in SITES));
    const stale = Object.keys(SITES).filter((path) => !callers.includes(path));
    expect(missing, `These files call an edge function but are not in SITES. If it is an AI action a person starts, await ensureAiNotice() from useAiUseGate before it shows progress or sends anything, then list it:\n${missing.join("\n")}`).toEqual([]);
    expect(stale, `These SITES entries no longer call an edge function; delete them:\n${stale.join("\n")}`).toEqual([]);
  });

  // Bug caught: a file classed "gate here" whose gate was removed, so its press sends without asking.
  it("has the gate in every file that claims one", () => {
    const lying = Object.entries(SITES).filter(([path, site]) => "gate" in site && !GATE_CALL.test(code(path))).map(([path]) => path);
    expect(lying, `Classed as gating itself, but none of ensureAiNotice / requireCredits / canSpend is called:\n${lying.join("\n")}`).toEqual([]);
  });

  // Bug caught: a call reached "through" a gate that was deleted or moved, leaving the call ungated and the registry green.
  it("has a gate in every file a call is said to be gated by", () => {
    const lying: string[] = [];
    for (const [path, site] of Object.entries(SITES)) {
      if (!("gatedBy" in site)) continue;
      for (const gate of site.gatedBy) if (!GATE_CALL.test(code(gate))) lying.push(`${path} is gated by ${gate}, which calls no gate`);
    }
    expect(lying).toEqual([]);
  });

  // Bug caught: a reason left empty so "background" or "not AI" becomes a way to silence the registry.
  it("says why for every entry that needs no gate", () => {
    const bare = Object.entries(SITES).filter(([, site]) => ("background" in site && site.background.trim() === "") || ("notAi" in site && site.notAi.trim() === "") || ("gatedBy" in site && (site.gatedBy.length === 0 || site.why.trim() === ""))).map(([path]) => path);
    expect(bare).toEqual([]);
  });
});
