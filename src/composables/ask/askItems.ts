/**
 * The shapes of an Ask thread (#1253, #1270): the items the panel draws, and the small helpers about them. Split from
 * `useAskConversation` so the conversation and its preview step (`useAskPreviews`) share them without importing each other.
 */
import { askGenerator, type AskChoice, type AskIdea, type AskProposal, type AskRecordRef, type AskReportDraft } from "@edge-shared/agent/askContract";
import type { AdvisorId } from "@/lib/ask/askAdvisor";
import type { AskBind } from "@/lib/ask/askBind";
import type { WalkStopRef } from "@/lib/canon/canonWalk";
import type { RollTableRollResult } from "@/lib/rollTables/rollTableRoll";
import type { AskPreview, AskPreviewShown, AskQuote, AskResultLink, AskRunPart, AskRunResult } from "@/lib/ask/askAdapter";
import type { RollNeedsBook, RolledDraft, RolledPart, RollOnlyId, RollOutcome } from "@/lib/ask/askRoll";

/** What stands in for anything that would reach a model in a campaign short of Everything (`AiOffNotice` says it too). */
export const AI_OFF_MESSAGE = "Generative AI is off for this campaign.";

export type ResultPart = AskRunPart & { left?: boolean; retrying?: boolean };

/** Where one row's own press stands: under way, done (with the links it left), or failed (the row may be pressed again). */
export interface PreviewRowState {
  phase: "running" | "done" | "failed";
  doneLabel?: string;
  links?: AskResultLink[];
  /** On a failed row, why; on a done row, a quiet note the press came back with. */
  error?: string;
}

/** A row of a preview is named by its place: the section and the row in it. */
export const previewRowKey = (section: number, row: number) => `${section}:${row}`;

export type AskItem =
  | { kind: "user"; id: number; text: string }
  | { kind: "reply"; id: number; text: string; who: string | null }
  | { kind: "ask"; id: number; question: string; choices: AskChoice[]; answered: boolean }
  | { kind: "read"; id: number; records: AskRecordRef[] }
  | { kind: "ideas"; id: number; ideas: AskIdea[]; handedOff: number[] }
  | {
      kind: "proposal";
      id: number;
      proposal: AskProposal;
      state: "quote" | "cancelled" | "running" | "previewing" | "discarded" | "done" | "failed";
      /** On a discarded generation, how many of its rows had already been made and kept: the fold does not say "nothing was saved". */
      kept?: number;
      /** What the generation cost so far, the folded line's price: each "Again" adds its own. Set once it has run. */
      credits?: number;
      /** The DM's yes or no to each line that would change an existing record; read by the quote and the run. */
      choices: Record<string, boolean>;
      /** Set when a page's button opened the card, so the DM fills it in; a card the model proposed has no such mark. */
      origin?: "button";
      /** Set with the card by the page that opened it: the record the run makes is tied to this, once, when it lands. */
      bind?: AskBind;
      /**
       * Where the finished run landed: a run never holds up the conversation, so its result (or its failure) is added
       * at the bottom when it ends, and the proposal's own place links to it.
       */
      landedAt?: number;
    }
  /**
   * A generation held for the DM's yes (#1270): what it made, not saved yet. `ready` waits for Create, Again or
   * Discard; the other phases are a press under way or its end.
   */
  | {
      kind: "preview";
      id: number;
      proposalItemId: number;
      phase: "ready" | "saving" | "again" | "saved" | "discarded" | "failed";
      shown: AskPreviewShown;
      /** The rows whose own press has run or is running, by `previewRowKey`; cleared when "Again" replaces what is shown. */
      rows: Record<string, PreviewRowState>;
      /** A save or a second generation that did not work, said for the DM; the preview stays as it was. */
      error?: string;
      /** Set with a save of unknown outcome (`phase: "failed"`): the list the DM checks before making it again. */
      listRoute?: string;
      /** Once discarded, how many records its row presses had already made: they stay. */
      kept?: number;
    }
  /** A report Ask drafted. Nothing is sent: the DM reviews it in the report form and presses Send there. */
  | { kind: "report"; id: number; report: AskReportDraft }
  | { kind: "confirmed"; id: number; text: string }
  | {
      kind: "result";
      id: number;
      name: string;
      /** Heading words given by the adapter, used as they are instead of "{name} is ready". */
      heading?: string;
      noun: string;
      review: boolean;
      record: AskRunResult["record"];
      route: string | null;
      /** More ways in, beside the main Open. */
      links?: AskResultLink[];
      /** A result that lives in the page's own panel: opened there after navigating to `route`. */
      open?: () => void;
      /** The picture the run made, shown on the card. */
      picture?: string;
      parts: ResultPart[];
      /** What tying the record to the page that asked for it came to ("Bound to Young"); absent when nothing was asked. */
      bound?: { ok: boolean; text: string };
    }
  /** "Design it with me" (#1282): the question the Familiar asks at a stop; answered once the DM's words have become a block. */
  | { kind: "walk-question"; id: number; stop: WalkStopRef; text: string; answered: boolean; /** Asked to draw more out of a thin answer, once per stop per walk. */ followUp?: boolean }
  /**
   * The section the DM's answer became: written as it stands, drafted by AI from it, or skipped. `drafted` waits for the
   * proposals to be reviewed on the same helper and scope (`walkScope`), where typed words change the draft.
   */
  | {
      kind: "walk-block";
      id: number;
      stop: WalkStopRef;
      /** The DM's words, editable until the block is saved. */
      answer: string;
      /**
       * `left`: the walk moved on with nothing of this section kept. A block the walk moves on from settles (`saved` when
       * its section is now filled, else `left`), so the thread never shows two sections open at once.
       */
      phase: "open" | "saving" | "saved" | "drafting" | "drafted" | "skipped" | "left" | "failed";
      error?: string;
      /** A word to the DM that does not take the block away: the pitch cannot be declared done empty. */
      notice?: string;
      /** What drafts for this block cost so far: each "Again" adds its own. */
      credits?: number;
    }
  /**
   * "Design it with me" asks how first (#1282): section by section, or the DM just tells their story. Answered once
   * pressed (or when the walk or the interview has begun), so the chips go quiet.
   */
  | { kind: "walk-choose"; id: number; text: string; answered: boolean }
  /**
   * A roll table rolled in the thread (#1449): free, no model. `rolls` is newest first; "Roll again" adds to the front.
   * The name and die are kept so the card still reads when the table has been deleted.
   */
  | { kind: "table"; id: number; tableId: string; tableName: string; dice: string | null; rolls: RollTableRollResult[] }
  /**
   * A Name card in the thread (#1449): free, no model. The `seed` makes its six names, so a re-render never rerolls them;
   * "Roll 6 more" replaces it. `cultureId` is a culture picked when the card opened (the table editor's Build names, a culture
   * found on the shelf); without it the card starts on Automatic. What else the card needs (species, biome, era, kind, engine) is the DM's to pick on the card.
   */
  | { kind: "names"; id: number; seed: number; cultureId?: string }
  /**
   * The Weather card (#1449 round 4a): today's sky for the party's place, read from the calendar when drawn. Nothing is
   * stored on the item and nothing is saved: the sky is the #1086 system's, so there is no weather roller.
   */
  | { kind: "weather"; id: number }
  /**
   * An advisor card (#1449 round 5, frame 05): a form with a live answer, free, no model. Nothing about it is stored on the
   * item: the card holds its own fields, and when a page opened it `target` is the token of that page's form (`useAskFormFill`),
   * which the card reads its starting fields from and Apply writes into.
   */
  | { kind: "advisor"; id: number; advisor: AdvisorId; target: string | null }
  /**
   * A roll held for the DM's yes (#1449 round 4a, frame 03): "Rolled · not saved yet", a row per part, free. The draft itself
   * and its seeds are in the thread's `rolls` map (like a preview's `held`); what the card draws is here.
   */
  | RolledItem
  | { kind: "upsell"; id: number }
  | { kind: "error"; id: number; message: string };

/** Where a rolled card came from: a proposal's card (its Roll button) or a generator that is only rolled (Trinket, Rumour). */
export type RolledSource = { kind: "proposal"; proposalItemId: number } | { kind: "only"; generator: RollOnlyId };

/** One row of a rolled card: the part, and whether the DM keeps it (pinned) when the rest is rolled again. */
export type RolledItemPart = RolledPart & { pinned: boolean };

export type RolledPhase = "needs-book" | "rolling" | "ready" | "saving" | "saved" | "discarded" | "failed";

export interface RolledItem {
  kind: "rolled";
  id: number;
  source: RolledSource;
  phase: RolledPhase;
  /** The headline when the draft names no part (a generator whose rows are the whole of it). */
  fallbackTitle: string;
  /** What the draft makes ("NPC"), for the discard line; set once rolled. */
  noun: string;
  /** What Create says, or null when the draft makes no record (a rumour): the card draws no Create then. */
  createLabel: string | null;
  /** The part whose value is the headline, or null. */
  titleKey: string | null;
  /** The headline made of several rows, when `titleKey` is null (`RolledDraft.titleTemplate`). */
  titleTemplate?: string;
  /** The draft's extra buttons, by label (Copy, Pin to a notice board). */
  actions: { label: string; doneLabel: string }[];
  /** The draft can hand its rows to the AI card: the card draws "Flesh this out with AI" when the campaign can ask in words. */
  canFleshOut: boolean;
  parts: RolledItemPart[];
  /** Set while `phase` is "needs-book". */
  needsBook?: RollNeedsBook;
  /** Switch it on is under way, or failed. */
  switching?: boolean;
  switchFailed?: boolean;
  /** A save that did not happen, or a part that is empty, said for the DM. */
  error?: string;
  /** With a save of unknown outcome (`phase: "failed"`): the list the DM checks before rolling again. */
  listRoute?: string;
  /** Once discarded: it went to the AI card, so the line says that and not "Nothing was saved". */
  handedOff?: true;
  /** Each extra button's own press, by its index in `actions`. */
  doneActions: Record<number, "running" | "done" | "failed">;
  actionErrors: Record<number, string>;
}

/**
 * The row Create refuses on: the one that names the thing (an NPC's name), else any empty row. A card whose title is
 * there may leave the others empty (a campaign with no species rolls an NPC without one, as Quick create did).
 */
export function emptyRequiredPart(item: Pick<RolledItem, "parts" | "titleKey">): RolledItem["parts"][number] | undefined {
  return item.parts.find((p) => p.value.trim() === "" && p.optional !== true && (item.titleKey === null || p.key === item.titleKey));
}

/** The sentence under a row nothing may be created from: the card says it, and `create` refuses on it. */
export const rolledEmptyLine = (label: string): string => `${label} is empty. Type something or roll it again.`;

/** A press on a rolled card, as the card reports it. */
export type RolledPress =
  | { type: "reroll"; key: string }
  | { type: "pin"; key: string }
  | { type: "edit"; key: string; value: string }
  | { type: "again" }
  | { type: "create" }
  | { type: "discard" }
  | { type: "action"; index: number }
  | { type: "flesh" }
  | { type: "switch-on" };

/** The held side of a rolled card: the draft (once rolled), and what a re-roll of the whole card needs. */
export interface HeldRoll {
  draft: RolledDraft | null;
  /** Rolls the card afresh from a seed: "Switch it on" runs it again once the book is on. */
  run: (seed: number) => Promise<RollOutcome>;
  startedAt: string;
  campaignName: string;
}

export type ReplyItem = Extract<AskItem, { kind: "reply" }>;
export type NewItem = AskItem extends infer T ? (T extends { id: number } ? Omit<T, "id"> : never) : never;

export function partsCredits(parts: readonly AskRunPart[]): number {
  return parts.reduce((sum, p) => sum + p.credits, 0);
}

/** What a discard says when row presses had already made records: "2 quests were made and kept." */
export function keptLine(kept: number, noun: string): string {
  return `${kept} ${noun}${kept === 1 ? "" : "s"} ${kept === 1 ? "was" : "were"} made and kept.`;
}

/** A required concept still empty on a card a button opened: the quote's "missing" block is then the empty box, not a load. */
export function isWaitingForWords(item: Extract<AskItem, { kind: "proposal" }>, quote: AskQuote | null): boolean {
  const concept = item.origin === "button" ? askGenerator(item.proposal.generator)?.concept : undefined;
  return concept?.required === true && item.proposal.concept.trim() === "" && quote?.block?.reason === "missing";
}

/**
 * Roll waits while the quote is still reading what its inputs name (places, factions, people, ties): it is free and
 * ignores a credit or plan block, but a press before those lists arrive would drop the ids they resolve. It waits on
 * `quote.reading` and on nothing else: a "missing" block is also an empty or over-long concept (a limit on the AI's
 * prompt, which the free route does not send), and those are not loads.
 */
export function rollWaitsOnLoad(quote: AskQuote | null): boolean {
  return quote?.reading === true;
}

/** A generation held for the DM's yes: the call that saves it, and what the run's finish needs to say. */
export interface HeldPreview {
  preview: AskPreview;
  proposalItemId: number;
  startedAt: string;
  campaignName: string;
}

/**
 * One campaign's conversation: what is on screen, the previews held for a yes, and the server session. A thread belongs
 * to its campaign, so switching away parks it and switching back restores it; a run or an "Again" that finishes after the
 * switch writes into the thread it started in (`items` is a reactive array, so a write to a parked one is seen on return).
 */
export interface AskThreadState {
  campaignId: string;
  items: AskItem[];
  held: Map<number, HeldPreview>;
  /** The rolled cards held for a yes (`RolledItem`), by item id: parked with the thread like `held`. */
  rolls: Map<number, HeldRoll>;
  sessionId: string | undefined;
  /** The campaign's last conversation has been looked for and dealt with, or this thread was started over. */
  restored: boolean;
}

export function findItem<K extends AskItem["kind"]>(items: AskItem[], id: number, kind: K): Extract<AskItem, { kind: K }> | undefined {
  return items.find((i): i is Extract<AskItem, { kind: K }> => i.id === id && i.kind === kind);
}
