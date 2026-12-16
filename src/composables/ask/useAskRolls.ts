/**
 * The roll route of Ask Grimoire (#1449 round 4a): a roll held for the DM's yes, and the presses on it (a die on one row,
 * a pin, typing over a row, Roll again, Create, Discard, an extra button, "Flesh this out with AI", "Switch it on").
 * `useAskConversation` starts one from a card's Roll button or a roll-only generator; everything after is here. State
 * lives in the caller's thread (its `items` and its `rolls` map); nothing is module-level.
 *
 * Free by construction: nothing here asks the AI-use notice, a quote's block or the credits. Seeds are drawn at the press
 * (`newSeed`), one per row rerolled, so a row's value is a pure function of its table and its seed and a re-render never
 * rerolls it.
 */
import { computed } from "vue";
import type { AskRunResult } from "@/lib/ask/askAdapter";
import type { RolledDraft, RolledPart, RollNeedsBook, RollOutcome } from "@/lib/ask/askRoll";
import { askGeneratorList } from "./askRecordRoute";
import { emptyRequiredPart, findItem, rolledEmptyLine, type AskItem, type AskThreadState, type HeldRoll, type NewItem, type RolledItem, type RolledPress, type RolledSource } from "./askItems";

export interface AskRollsDeps {
  /** The thread on screen, reactive: what `saving` reads. */
  items: { value: AskItem[] };
  /** The thread a press is made in. Read at the press, so a switch of campaign during it cannot move it. */
  thread: () => AskThreadState;
  /** Whether a thread is still its campaign's live one: false once the DM started it over, so a late press writes nothing into it. */
  alive: (thread: AskThreadState) => boolean;
  push: (item: NewItem, thread?: AskThreadState) => AskItem;
  /** Whether a model may be asked in the campaign on screen: only "Flesh this out with AI" is an AI control. */
  canAskInWords: () => boolean;
  /** A saved roll's end (the result card and the panel's notice), in the thread it started in; also a roll that ended in a failed result. */
  land: (thread: AskThreadState, source: RolledSource, noun: string, result: AskRunResult, from: { startedAt: string; campaignName: string }) => void;
  /** Switches a book on for the campaign. Absent where the caller cannot (nothing is then offered to switch). */
  enableBook?: (book: RollNeedsBook) => Promise<void>;
  startedAt: () => string;
  campaignName: () => string;
  /** A whole number to seed one part. Replaceable so a test can read the seeds. */
  newSeed?: () => number;
}

const freshSeed = (): number => Math.floor(Math.random() * 0x7fffffff);

export interface RollStart {
  source: RolledSource;
  /** What the headline says for a draft that names no part. */
  fallbackTitle: string;
  /** Rolls everything from one seed. Spends nothing. */
  run: (seed: number) => Promise<RollOutcome>;
}

const plain = (parts: readonly RolledItem["parts"][number][]): RolledPart[] => parts.map(({ pinned: _pinned, ...part }) => part);

export function useAskRolls(deps: AskRollsDeps) {
  const newSeed = deps.newSeed ?? freshSeed;

  /** A save is under way: starting over must wait for it. */
  const saving = computed(() => deps.items.value.some((i) => i.kind === "rolled" && i.phase === "saving"));

  function cardIn(thread: AskThreadState, id: number): { card: RolledItem; keep: HeldRoll } | null {
    const card = findItem(thread.items, id, "rolled");
    const keep = thread.rolls.get(id);
    return card && keep ? { card, keep } : null;
  }

  function proposalOf(thread: AskThreadState, card: RolledItem) {
    return card.source.kind === "proposal" ? findItem(thread.items, card.source.proposalItemId, "proposal") : undefined;
  }

  /** Create is drawn while the draft can save the rows as they stand (`canCreate`); a draft without it always can. */
  function syncCreate(card: RolledItem, draft: RolledDraft) {
    const offered = draft.create !== undefined && draft.action !== "" && (draft.canCreate?.(plain(card.parts)) ?? true);
    card.createLabel = offered ? draft.action : null;
  }

  /** The card with what a draft says. */
  function fill(card: RolledItem, draft: RolledDraft) {
    card.noun = draft.noun;
    card.titleKey = draft.titleKey;
    card.titleTemplate = draft.titleTemplate;
    card.actions = (draft.actions ?? []).map((a) => ({ label: a.label, doneLabel: a.doneLabel }));
    card.canFleshOut = draft.fleshOut !== undefined;
    card.parts = draft.parts.map((p) => ({ ...p, pinned: false }));
    syncCreate(card, draft);
    card.needsBook = undefined;
    card.error = undefined;
    card.doneActions = {};
    card.actionErrors = {};
    card.phase = "ready";
  }

  /** The card is taken off the thread, and the proposal it came from may be rolled or written again. */
  function withdraw(thread: AskThreadState, card: RolledItem) {
    const at = thread.items.findIndex((i) => i.id === card.id);
    if (at >= 0) thread.items.splice(at, 1);
    thread.rolls.delete(card.id);
    const owner = proposalOf(thread, card);
    if (owner?.state === "previewing") owner.state = "quote";
  }

  /** Rolls the card from a fresh seed and puts what came back on it. */
  async function roll(thread: AskThreadState, card: RolledItem, keep: HeldRoll) {
    card.phase = "rolling";
    let outcome: RollOutcome;
    try {
      outcome = await keep.run(newSeed());
    } catch {
      // Nothing was saved or spent, so the roll may simply be pressed again.
      if (!deps.alive(thread)) return;
      withdraw(thread, card);
      deps.push({ kind: "error", message: "That roll did not finish. Try again." }, thread);
      return;
    }
    if (!deps.alive(thread)) return;
    if (outcome.ok) {
      keep.draft = outcome.draft;
      fill(card, outcome.draft);
      return;
    }
    if ("needsBook" in outcome) {
      card.needsBook = outcome.needsBook;
      card.phase = "needs-book";
      return;
    }
    // The roll ended with nothing to pick at (a failed part saying why): it lands like a failed run.
    withdraw(thread, card);
    deps.land(thread, card.source, card.fallbackTitle, outcome.result, { startedAt: keep.startedAt, campaignName: keep.campaignName });
  }

  /** Puts a rolled card in the thread and rolls it. Resolves once the first roll is back. */
  async function start({ source, fallbackTitle, run }: RollStart) {
    const thread = deps.thread();
    const card = deps.push({
      kind: "rolled", source, phase: "rolling", fallbackTitle, noun: fallbackTitle, createLabel: null, titleKey: null, actions: [], canFleshOut: false, parts: [], doneActions: {}, actionErrors: {},
    }, thread) as RolledItem;
    const keep: HeldRoll = { draft: null, run, startedAt: deps.startedAt(), campaignName: deps.campaignName() };
    thread.rolls.set(card.id, keep);
    await roll(thread, card, keep);
  }

  /** A part that can be pressed on: the card is ready and the part is on it. */
  function readyPart(id: number, key: string) {
    const held = cardIn(deps.thread(), id);
    if (!held || held.card.phase !== "ready" || held.keep.draft === null) return null;
    const part = held.card.parts.find((p) => p.key === key);
    return part ? { ...held, part, draft: held.keep.draft } : null;
  }

  /** What a Copy or a Pin would act on now: the rows' values, so an action finishing after a change knows its work is stale. */
  const valuesOf = (card: RolledItem) => JSON.stringify(card.parts.map((p) => p.value));

  /** A changed value makes every extra button new again: "Copied" and "Pinned" described the old text. */
  function actionsFresh(card: RolledItem) {
    card.doneActions = {};
    card.actionErrors = {};
  }

  /** A new value for one part, from a seed made now and the other parts as they stand; the pin stays as the DM left it. */
  function rerollOne(card: RolledItem, draft: RolledDraft, key: string) {
    const index = card.parts.findIndex((p) => p.key === key);
    const part = card.parts[index];
    if (!part) return;
    const next = draft.reroll(key, newSeed(), plain(card.parts));
    card.parts[index] = { ...next, key, pinned: part.pinned };
    refollow(card, draft, key);
    syncCreate(card, draft);
    actionsFresh(card);
  }

  /** The rows that follow `key` (a shop's stock follows its kind) are worked out again from it, unless the DM pinned or typed over them. */
  function refollow(card: RolledItem, draft: RolledDraft, key: string) {
    card.parts.forEach((part, index) => {
      if (part.follows !== key || part.pinned) return;
      card.parts[index] = { ...draft.reroll(part.key, 0, plain(card.parts)), key: part.key, pinned: false };
    });
  }

  /** The die on one row: that row alone gets a new seed. */
  function rerollRow(id: number, key: string) {
    const held = readyPart(id, key);
    if (!held?.part.rollable) return;
    held.card.error = undefined;
    rerollOne(held.card, held.draft, key);
  }

  function togglePin(id: number, key: string) {
    const held = readyPart(id, key);
    if (held) held.part.pinned = !held.part.pinned;
  }

  /** The DM typed over a row: it is theirs now, so it is pinned and has no table to credit. */
  function edit(id: number, key: string, value: string) {
    const held = readyPart(id, key);
    if (!held) return;
    held.part.value = value;
    held.part.source = null;
    held.part.link = undefined;
    held.part.pinned = true;
    held.card.error = undefined;
    refollow(held.card, held.draft, key);
    syncCreate(held.card, held.draft);
    actionsFresh(held.card);
  }

  /** Roll again: every row not pinned gets a new seed; a pinned or typed-over row is left as it is. */
  function rollAgain(id: number) {
    const held = cardIn(deps.thread(), id);
    if (!held || held.card.phase !== "ready" || held.keep.draft === null) return;
    held.card.error = undefined;
    // The keys first: a reroll replaces the part objects, and a later part may read an earlier part's new value.
    for (const key of held.card.parts.filter((p) => !p.pinned && p.rollable).map((p) => p.key)) rerollOne(held.card, held.keep.draft, key);
  }

  /** What a failed part says, for a save that did not happen. */
  const failureOf = (result: AskRunResult) => result.parts.find((p) => !p.ok && p.error)?.error ?? "It could not be saved.";

  /**
   * Create: saves the rows as they stand, then the usual result. `phase` is the guard: a second press finds it no longer
   * `ready` and does nothing, so one card makes one record. A save that resolves with no record is a known non-save and
   * stays `ready`; one that throws is of unknown outcome, so Create is not offered again (a second press could duplicate).
   */
  async function create(id: number) {
    const thread = deps.thread();
    const held = cardIn(thread, id);
    const save = held?.keep.draft?.create?.bind(held.keep.draft);
    if (!held || held.card.phase !== "ready" || save === undefined) return;
    const { card, keep } = held;
    const empty = emptyRequiredPart(card);
    if (empty) {
      card.error = rolledEmptyLine(empty.label);
      return;
    }
    if (Object.values(card.doneActions).includes("running")) return;
    card.phase = "saving";
    card.error = undefined;
    let result: AskRunResult;
    try {
      result = await save(plain(card.parts));
    } catch {
      card.phase = "failed";
      card.error = "It may have been saved. Check the list before making it again.";
      const owner = proposalOf(thread, card);
      const list = owner ? askGeneratorList(owner.proposal.generator) : null;
      if (list) card.listRoute = list;
      if (owner) owner.state = "failed";
      return;
    }
    if (result.record === null) {
      card.phase = "ready";
      card.error = failureOf(result);
      return;
    }
    card.phase = "saved";
    thread.rolls.delete(id);
    deps.land(thread, card.source, card.noun, result, { startedAt: keep.startedAt, campaignName: keep.campaignName });
  }

  /** Discard: ends the card with nothing saved. */
  function discard(id: number) {
    const thread = deps.thread();
    const held = cardIn(thread, id);
    if (!held || !["ready", "failed", "needs-book"].includes(held.card.phase)) return;
    if (Object.values(held.card.doneActions).includes("running")) return;
    held.card.phase = "discarded";
    thread.rolls.delete(id);
    const owner = proposalOf(thread, held.card);
    if (owner) owner.state = "discarded";
  }

  /** An extra button (Copy, Pin to a notice board): once while it runs and once it is done; a failed one may be pressed again. */
  async function runAction(id: number, index: number) {
    const thread = deps.thread();
    const held = cardIn(thread, id);
    const action = held?.keep.draft?.actions?.[index];
    if (!held || !action || held.card.phase !== "ready") return;
    const state = held.card.doneActions[index];
    if (state === "running" || state === "done") return;
    held.card.doneActions[index] = "running";
    delete held.card.actionErrors[index];
    const acted = valuesOf(held.card);
    let part;
    try {
      part = await action.run(plain(held.card.parts));
    } catch {
      if (!deps.alive(thread)) return;
      held.card.doneActions[index] = "failed";
      held.card.actionErrors[index] = "That did not work.";
      return;
    }
    if (!deps.alive(thread)) return;
    // The text changed while it ran: what it did belongs to the old text, and the button is new again.
    if (valuesOf(held.card) !== acted) return;
    if (part.ok) held.card.doneActions[index] = "done";
    else {
      held.card.doneActions[index] = "failed";
      held.card.actionErrors[index] = part.error ?? "That did not work.";
    }
  }

  /**
   * The hand-off to the AI route: the rows become the proposal's concept and inputs, the proposal is a quote again and
   * this card ends ("Handed to the AI card"). Nothing is saved. Only where a model may be asked.
   */
  function fleshOut(id: number) {
    const thread = deps.thread();
    const held = cardIn(thread, id);
    if (!held || held.card.phase !== "ready" || !deps.canAskInWords() || !held.keep.draft?.fleshOut) return;
    const owner = proposalOf(thread, held.card);
    if (!owner || owner.state !== "previewing") return;
    const handed = held.keep.draft.fleshOut(plain(held.card.parts));
    // The rolled rows follow what the DM already wrote in the concept box; they never replace it.
    const written = owner.proposal.concept.trim();
    owner.proposal = { ...owner.proposal, ...(handed.generator === undefined ? {} : { generator: handed.generator }), concept: written === "" ? handed.concept : `${written}\n\n${handed.concept}`, inputs: { ...owner.proposal.inputs, ...handed.inputs } };
    owner.state = "quote";
    held.card.phase = "discarded";
    held.card.handedOff = true;
    thread.rolls.delete(id);
  }

  /** "Switch it on": the book the roll needs, for this campaign, then the roll again. */
  async function switchOn(id: number) {
    const thread = deps.thread();
    const held = cardIn(thread, id);
    const book = held?.card.needsBook;
    if (!held || !book || held.card.phase !== "needs-book" || held.card.switching || !deps.enableBook) return;
    held.card.switching = true;
    held.card.switchFailed = false;
    try {
      await deps.enableBook(book);
    } catch {
      held.card.switching = false;
      held.card.switchFailed = true;
      return;
    }
    held.card.switching = false;
    await roll(thread, held.card, held.keep);
  }

  /** A press on a card, as the card reports it. */
  async function press(id: number, pressed: RolledPress) {
    switch (pressed.type) {
      case "reroll": return rerollRow(id, pressed.key);
      case "pin": return togglePin(id, pressed.key);
      case "edit": return edit(id, pressed.key, pressed.value);
      case "again": return rollAgain(id);
      case "create": return create(id);
      case "discard": return discard(id);
      case "action": return runAction(id, pressed.index);
      case "flesh": return fleshOut(id);
      case "switch-on": return switchOn(id);
    }
  }

  return { saving, start, press, rerollRow, togglePin, edit, rollAgain, create, discard, runAction, fleshOut, switchOn };
}
