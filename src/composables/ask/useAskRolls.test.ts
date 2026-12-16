import { describe, expect, it, vi } from "vitest";
import { reactive, ref } from "vue";
import type { AskRunResult } from "@/lib/ask/askAdapter";
import type { RolledAction, RolledDraft, RolledPart, RollOutcome } from "@/lib/ask/askRoll";
import type { AskItem, AskThreadState, NewItem, RolledItem } from "./askItems";
import { useAskRolls, type AskRollsDeps } from "./useAskRolls";

const saved: AskRunResult = { record: { type: "npc", id: "n1", name: "Mirela Voss" }, route: "/npcs/n1", parts: [{ label: "NPC", ok: true, credits: 0 }] };
const part = (key: string, value: string, over: Partial<RolledPart> = {}): RolledPart => ({ key, label: key, value, source: `Grimoire Tables · ${key}`, rollable: true, ...over });

interface Setup { over?: Partial<RolledDraft>; canAsk?: boolean; enableBook?: AskRollsDeps["enableBook"]; outcomes?: RollOutcome[]; proposal?: boolean }

/** A thread with one proposal card (`state: previewing`) when `proposal`, and a log of every seed the rolls drew. */
function harness({ over = {}, canAsk = true, enableBook, outcomes, proposal = true }: Setup = {}) {
  const items = ref<AskItem[]>(reactive<AskItem[]>([]) as AskItem[]);
  const thread: AskThreadState = { campaignId: "c1", items: items.value, held: new Map(), rolls: new Map(), sessionId: undefined, restored: true };
  let nextId = 1;
  if (proposal) thread.items.push({ kind: "proposal", id: nextId++, proposal: { proposalId: "p", generator: "npc", concept: "", inputs: { portrait: true } }, state: "previewing", choices: {} });
  const seeds: number[] = [];
  let seed = 100;
  const rerolls: { key: string; seed: number; seen: string[] }[] = [];
  const draft: RolledDraft = {
    action: "Create NPC", noun: "NPC", titleKey: "name",
    parts: [part("name", "Mirela Voss"), part("occupation", "Net-mender"), part("quirk", "Counts bells"), part("species", "Human", { rollable: false, source: null })],
    reroll: (key, s, parts) => { rerolls.push({ key, seed: s, seen: parts.map((p) => p.value) }); return part(key, `${key}@${s}`); },
    create: vi.fn(async () => saved),
    fleshOut: (parts) => ({ concept: parts.map((p) => p.value).join(", "), inputs: { race: "Human" } }),
    ...over,
  };
  const queue = outcomes ? [...outcomes] : null;
  const land = vi.fn();
  const rolls = useAskRolls({
    items: { value: thread.items },
    thread: () => thread,
    alive: () => true,
    push: (item: NewItem) => { thread.items.push({ ...item, id: nextId++ } as AskItem); return thread.items[thread.items.length - 1] as AskItem; },
    canAskInWords: () => canAsk,
    land,
    ...(enableBook ? { enableBook } : {}),
    startedAt: () => "/npcs",
    campaignName: () => "K",
    newSeed: () => { seeds.push(++seed); return seed; },
  });
  const roll = vi.fn(async (): Promise<RollOutcome> => queue?.shift() ?? { ok: true, draft });
  const start = () => rolls.start({ source: { kind: "proposal", proposalItemId: 1 }, fallbackTitle: "NPC", run: roll });
  const card = (): RolledItem => {
    const c = thread.items.find((i) => i.kind === "rolled");
    if (c?.kind !== "rolled") throw new Error("no rolled card");
    return c;
  };
  const owner = () => thread.items[0] as Extract<AskItem, { kind: "proposal" }>;
  return { rolls, start, card, thread, draft, seeds, rerolls, land, roll, owner, id: () => card().id };
}
const values = (card: RolledItem) => Object.fromEntries(card.parts.map((p) => [p.key, p.value]));

describe("useAskRolls: rolling and rerolling", () => {
  // Bug caught: the first roll's seed being the part's value source twice, so every part got the same seed and rerolled alike.
  it("rolls once from one fresh seed and shows the parts unpinned", async () => {
    const h = harness();
    await h.start();
    expect(h.roll).toHaveBeenCalledTimes(1);
    expect(h.seeds).toEqual([101]);
    expect(h.card()).toMatchObject({ phase: "ready", createLabel: "Create NPC", titleKey: "name", canFleshOut: true });
    expect(h.card().parts.every((p) => !p.pinned)).toBe(true);
  });

  // Bug caught: a die rerolling the whole card, or reusing the card's first seed so the row came back the same.
  it("rerolls only the row whose die was pressed, with a seed of its own", async () => {
    const h = harness();
    await h.start();
    h.seeds.length = 0;
    h.rolls.rerollRow(h.id(), "occupation");
    expect(values(h.card())).toEqual({ name: "Mirela Voss", occupation: "occupation@102", quirk: "Counts bells", species: "Human" });
    expect(h.rerolls).toHaveLength(1);
    expect(h.seeds).toHaveLength(1);
    expect(h.rerolls[0].seed).toBe(h.seeds[0]);
  });

  // Bug caught: a die on a row nothing can reroll (a species the DM picked) replacing it with a roll.
  it("leaves a part with no die alone", async () => {
    const h = harness();
    await h.start();
    h.rolls.rerollRow(h.id(), "species");
    expect(h.rerolls).toEqual([]);
  });

  // Bug caught: Roll again rerolling a row the DM pinned.
  it("keeps a pinned row through Roll again and rerolls the rest, each with its own seed", async () => {
    const h = harness();
    await h.start();
    h.rolls.togglePin(h.id(), "quirk");
    h.seeds.length = 0;
    h.rolls.rollAgain(h.id());
    expect(h.card().parts.find((p) => p.key === "quirk")).toMatchObject({ value: "Counts bells", pinned: true });
    expect(h.rerolls.map((r) => r.key)).toEqual(["name", "occupation"]);
    expect(new Set(h.seeds).size).toBe(2);
    // A name that follows the other rows is given them as they stand.
    expect(h.rerolls[1].seen[0]).toBe("name@102");
  });

  // Bug caught: a typed-over row still linking the creature it no longer names.
  it("drops a row's link when the DM types over it", async () => {
    const h = harness();
    await h.start();
    h.card().parts.find((p) => p.key === "quirk")!.link = { label: "Open Yeti", to: "/monsters/yeti" };
    h.rolls.edit(h.id(), "quirk", "Bites coins");
    expect(h.card().parts.find((p) => p.key === "quirk")!.link).toBeUndefined();
  });

  // Bug caught: typing over a row not counting as keeping it, so the next Roll again threw the DM's words away.
  it("pins a typed-over row, and Create saves exactly what was typed", async () => {
    const h = harness();
    await h.start();
    h.rolls.edit(h.id(), "quirk", "Bites coins");
    h.rolls.rollAgain(h.id());
    expect(h.card().parts.find((p) => p.key === "quirk")).toMatchObject({ value: "Bites coins", pinned: true, source: null });
    await h.rolls.create(h.id());
    const sent = vi.mocked(h.draft.create!).mock.calls[0][0];
    expect(sent.find((p) => p.key === "quirk")?.value).toBe("Bites coins");
    expect(sent.some((p) => "pinned" in p)).toBe(false);
  });

  // Bug caught: Roll again with every row pinned still calling reroll (and moving the DM's rows).
  it("rerolls nothing when every row is pinned", async () => {
    const h = harness();
    await h.start();
    for (const p of h.card().parts) h.rolls.togglePin(h.id(), p.key);
    h.rolls.rollAgain(h.id());
    expect(h.rerolls).toEqual([]);
  });

  // Bug caught: a roll that threw leaving a stuck "rolling" card, and a quote that could never be rolled or written again.
  it("puts a thrown roll's proposal back to a quote and removes the card", async () => {
    const h = harness();
    h.roll.mockRejectedValueOnce(new Error("boom"));
    await h.start();
    expect(h.thread.items.some((i) => i.kind === "rolled")).toBe(false);
    expect(h.owner().state).toBe("quote");
    expect(h.thread.items.at(-1)).toMatchObject({ kind: "error" });
  });
});

describe("useAskRolls: Create", () => {
  // Bug caught: a double press of Create making two records from one card.
  it("saves once however often Create is pressed", async () => {
    const h = harness();
    await h.start();
    await Promise.all([h.rolls.create(h.id()), h.rolls.create(h.id())]);
    await h.rolls.create(h.id());
    expect(h.draft.create).toHaveBeenCalledTimes(1);
    expect(h.land).toHaveBeenCalledTimes(1);
    expect(h.land).toHaveBeenCalledWith(h.thread, { kind: "proposal", proposalItemId: 1 }, "NPC", saved, expect.objectContaining({ campaignName: "K" }));
  });

  // Bug caught: a save that threw (outcome unknown) offering Create again, which could make a duplicate.
  it("offers no second Create after a save of unknown outcome, and fails the proposal", async () => {
    const h = harness({ over: { create: vi.fn(async () => { throw new Error("dropped"); }) } });
    await h.start();
    await h.rolls.create(h.id());
    expect(h.card()).toMatchObject({ phase: "failed", error: "It may have been saved. Check the list before making it again.", listRoute: "/npcs" });
    expect(h.owner().state).toBe("failed");
    await h.rolls.create(h.id());
    expect(h.draft.create).toHaveBeenCalledTimes(1);
  });

  // Bug caught: a save that resolved with no record (a known non-save) ending the card, or losing the DM's edits.
  it("stays ready with the part's error when the save resolved with no record, so Create can be pressed again", async () => {
    const h = harness({ over: { create: vi.fn(async () => ({ record: null, route: null, parts: [{ label: "NPC", ok: false, credits: 0, error: "Name taken." }] })) } });
    await h.start();
    h.rolls.edit(h.id(), "quirk", "Bites coins");
    await h.rolls.create(h.id());
    expect(h.card()).toMatchObject({ phase: "ready", error: "Name taken." });
    expect(h.card().parts.find((p) => p.key === "quirk")?.value).toBe("Bites coins");
    expect(h.land).not.toHaveBeenCalled();
    await h.rolls.create(h.id());
    expect(h.draft.create).toHaveBeenCalledTimes(2);
  });

  // Bug caught: a nameless record saved because its name row was emptied by typing.
  it("refuses to create from an emptied title row and says which", async () => {
    const h = harness();
    await h.start();
    h.rolls.edit(h.id(), "name", "   ");
    await h.rolls.create(h.id());
    expect(h.draft.create).not.toHaveBeenCalled();
    expect(h.card().error).toBe("name is empty. Type something or roll it again.");
  });

  // Bug caught: a campaign with no species (an empty species row) unable to create an NPC at all, which Quick create could.
  it("creates with another row empty while the title row is there", async () => {
    const h = harness();
    await h.start();
    h.rolls.edit(h.id(), "quirk", "   ");
    await h.rolls.create(h.id());
    expect(h.draft.create).toHaveBeenCalledTimes(1);
  });

  // Bug caught: a rumour (no create) getting a save that does nothing, or crashing on Enter.
  it("does nothing for a draft that makes no record", async () => {
    const h = harness({ over: { create: undefined, action: "" }, proposal: false });
    await h.rolls.start({ source: { kind: "only", generator: "rumour" }, fallbackTitle: "Rumour", run: h.roll });
    expect(h.card().createLabel).toBeNull();
    await h.rolls.create(h.id());
    expect(h.land).not.toHaveBeenCalled();
  });

  // Bug caught: Discard making a record, or leaving the proposal a live quote beside a card that is gone.
  it("discards with nothing saved and ends the proposal", async () => {
    const h = harness();
    await h.start();
    h.rolls.discard(h.id());
    expect(h.card().phase).toBe("discarded");
    expect(h.owner().state).toBe("discarded");
    await h.rolls.create(h.id());
    expect(h.draft.create).not.toHaveBeenCalled();
  });

  // Bug caught: Discard pressed while the save runs, ending a card whose record was then made anyway.
  it("cannot be discarded while saving", async () => {
    let finish: (r: AskRunResult) => void = () => {};
    const h = harness({ over: { create: vi.fn(() => new Promise<AskRunResult>((r) => { finish = r; })) } });
    await h.start();
    const pending = h.rolls.create(h.id());
    h.rolls.discard(h.id());
    expect(h.card().phase).toBe("saving");
    expect(h.rolls.saving.value).toBe(true);
    finish(saved);
    await pending;
    expect(h.rolls.saving.value).toBe(false);
  });
});

describe("useAskRolls: the extra buttons", () => {
  const action = (run: RolledAction["run"]): RolledAction => ({ label: "Copy", doneLabel: "Copied", run });

  // Bug caught: Copy running twice (a second note pinned) or a failure never showing and the button never retrying.
  it("runs once, marks it done, and lets a failed one be pressed again with its error shown", async () => {
    const run = vi.fn<RolledAction["run"]>().mockResolvedValueOnce({ label: "Copy", ok: false, credits: 0, error: "Clipboard refused." }).mockResolvedValue({ label: "Copy", ok: true, credits: 0 });
    const h = harness({ over: { actions: [action(run)] } });
    await h.start();
    await h.rolls.runAction(h.id(), 0);
    expect(h.card()).toMatchObject({ doneActions: { 0: "failed" }, actionErrors: { 0: "Clipboard refused." } });
    await Promise.all([h.rolls.runAction(h.id(), 0), h.rolls.runAction(h.id(), 0)]);
    await h.rolls.runAction(h.id(), 0);
    expect(run).toHaveBeenCalledTimes(2);
    expect(h.card().doneActions[0]).toBe("done");
    expect(h.card().actionErrors[0]).toBeUndefined();
  });

  // Bug caught: "Copied" staying on a new rumour after the die, so the new text could not be copied.
  it.each([
    ["the die", (h: ReturnType<typeof harness>) => h.rolls.rerollRow(h.id(), "quirk")],
    ["typing over a row", (h: ReturnType<typeof harness>) => h.rolls.edit(h.id(), "quirk", "Bites coins")],
    ["Roll again", (h: ReturnType<typeof harness>) => h.rolls.rollAgain(h.id())],
  ])("makes the button new again after %s", async (_name, change) => {
    const run = vi.fn<RolledAction["run"]>().mockResolvedValue({ label: "Copy", ok: true, credits: 0 });
    const h = harness({ over: { actions: [action(run)] } });
    await h.start();
    await h.rolls.runAction(h.id(), 0);
    expect(h.card().doneActions[0]).toBe("done");
    change(h);
    expect(h.card().doneActions).toEqual({});
    await h.rolls.runAction(h.id(), 0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  // Bug caught: a Copy that was still running when the text changed marking the NEW text "Copied".
  it("does not mark the new text done when the change came while the action ran", async () => {
    let finish!: () => void;
    const run = vi.fn<RolledAction["run"]>(() => new Promise((resolve) => { finish = () => resolve({ label: "Copy", ok: true, credits: 0 }); }));
    const h = harness({ over: { actions: [action(run)] } });
    await h.start();
    const pressed = h.rolls.runAction(h.id(), 0);
    h.rolls.edit(h.id(), "quirk", "Bites coins");
    finish();
    await pressed;
    expect(h.card().doneActions[0]).toBeUndefined();
  });

  // Bug caught: an action throwing leaving it "running" for good.
  it("treats a thrown action as failed", async () => {
    const h = harness({ over: { actions: [action(vi.fn(async () => { throw new Error("x"); }))] } });
    await h.start();
    await h.rolls.runAction(h.id(), 0);
    expect(h.card().doneActions[0]).toBe("failed");
  });
});

describe("useAskRolls: canCreate", () => {
  // Bug caught: Create drawn for a roll that cannot be saved (a wilderness situation naming no creature), or left drawn after a reroll or edit changed the answer.
  it("draws Create only while the draft can create the rows as they stand, and asks again after a change", async () => {
    const h = harness({ over: { canCreate: (parts) => parts.some((p) => p.value.includes("Voss")) } });
    await h.start();
    expect(h.card().createLabel).toBe("Create NPC");
    h.rolls.edit(h.id(), "name", "Nobody");
    expect(h.card().createLabel).toBeNull();
    h.rolls.edit(h.id(), "name", "Voss");
    expect(h.card().createLabel).toBe("Create NPC");
  });
});

describe("useAskRolls: Flesh this out with AI", () => {
  // Bug caught: the hand-off saving a record, or leaving the proposal a stale previewing state with its fields unchanged.
  it("hands the rows to the proposal as a quote and saves nothing", async () => {
    const h = harness();
    await h.start();
    h.rolls.fleshOut(h.id());
    expect(h.owner()).toMatchObject({ state: "quote", proposal: { concept: "Mirela Voss, Net-mender, Counts bells, Human", inputs: { portrait: true, race: "Human" } } });
    expect(h.card()).toMatchObject({ phase: "discarded", handedOff: true });
    expect(h.draft.create).not.toHaveBeenCalled();
  });

  // Bug caught: Flesh this out on a Tavern or Wilderness card landing on a quote of its own generator, which has nothing to run, so the AI route is a dead end.
  it("switches the proposal to the generator that has the AI route when the draft names one", async () => {
    const h = harness({ over: { fleshOut: () => ({ generator: "location", concept: "The Salt Lantern", inputs: { location_type: "tavern" } }) } });
    await h.start();
    h.rolls.fleshOut(h.id());
    expect(h.owner().proposal).toMatchObject({ generator: "location", inputs: { location_type: "tavern" } });
  });

  // Bug caught: Flesh this out replacing what the DM had written in the concept box with the rolled rows.
  it("appends the rolled rows to the DM's concept", async () => {
    const h = harness();
    await h.start();
    h.owner().proposal.concept = "A smuggler who fears water";
    h.rolls.fleshOut(h.id());
    expect(h.owner().proposal.concept).toBe("A smuggler who fears water\n\nMirela Voss, Net-mender, Counts bells, Human");
  });

  // Bug caught: the hand-off working where no model may be asked (an AI control reachable at No AI).
  it("does nothing short of Everything", async () => {
    const h = harness({ canAsk: false });
    await h.start();
    h.rolls.fleshOut(h.id());
    expect(h.card().phase).toBe("ready");
    expect(h.owner().state).toBe("previewing");
  });

  // Bug caught: the hand-off offered for a draft with no AI route (a trinket).
  it("does nothing for a draft without fleshOut", async () => {
    const h = harness({ over: { fleshOut: undefined } });
    await h.start();
    expect(h.card().canFleshOut).toBe(false);
    h.rolls.fleshOut(h.id());
    expect(h.card().phase).toBe("ready");
  });
});

describe("useAskRolls: a book that is not switched on", () => {
  // Bug caught: Switch it on enabling the book and leaving the card on its notice, or rolling before the book was on.
  it("enables the book, then rolls again from a new seed", async () => {
    const order: string[] = [];
    const enableBook = vi.fn(async () => { order.push("enable"); });
    const h = harness({ enableBook, outcomes: [{ ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } }] });
    h.roll.mockImplementation(async () => { order.push("roll"); return h.roll.mock.calls.length === 1 ? { ok: false, needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } } : { ok: true, draft: h.draft }; });
    await h.start();
    expect(h.card()).toMatchObject({ phase: "needs-book", needsBook: { title: "Grimoire Tables" } });
    await h.rolls.switchOn(h.id());
    expect(enableBook).toHaveBeenCalledWith({ slug: "grimoire-tables", title: "Grimoire Tables" });
    expect(order).toEqual(["roll", "enable", "roll"]);
    expect(h.card()).toMatchObject({ phase: "ready", needsBook: undefined });
    expect(h.seeds).toHaveLength(2);
  });

  // Bug caught: a failed switch-on rolling anyway, or the loading state never clearing so the button stays dead.
  it("stays on the notice with the failure said when switching on fails, and may be tried again", async () => {
    const enableBook = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue(undefined);
    const h = harness({ enableBook });
    h.roll.mockResolvedValueOnce({ ok: false, needsBook: { slug: "b", title: "B" } });
    await h.start();
    await h.rolls.switchOn(h.id());
    expect(h.card()).toMatchObject({ phase: "needs-book", switching: false, switchFailed: true });
    expect(h.roll).toHaveBeenCalledTimes(1);
    await h.rolls.switchOn(h.id());
    expect(h.card().phase).toBe("ready");
  });

  // Bug caught: Discard on the notice leaving the proposal a quote beside a dead card.
  it("can be discarded while it waits on the book", async () => {
    const h = harness({ outcomes: [{ ok: false, needsBook: { slug: "b", title: "B" } }] });
    await h.start();
    h.rolls.discard(h.id());
    expect(h.card().phase).toBe("discarded");
  });
});

describe("useAskRolls: a roll that ends in a failed result", () => {
  // Bug caught: a roll that could not make anything leaving an empty rolled card instead of landing the failure.
  it("removes the card and lands the failed result", async () => {
    const result: AskRunResult = { record: null, route: null, parts: [{ label: "NPC", ok: false, credits: 0, error: "No tables." }] };
    const h = harness({ outcomes: [{ ok: false, result }] });
    await h.start();
    expect(h.thread.items.some((i) => i.kind === "rolled")).toBe(false);
    expect(h.land).toHaveBeenCalledWith(h.thread, { kind: "proposal", proposalItemId: 1 }, "NPC", result, expect.anything());
  });
});

describe("useAskRolls: rows that follow another and rows that may be empty (#1449 round 4b)", () => {
  const shop = (): Partial<RolledDraft> => ({
    titleKey: null,
    titleTemplate: "{family}'s {kind}",
    parts: [part("family", "Harrow"), part("kind", "Chandler"), part("stock", "candles", { rollable: false, follows: "kind", optional: true }), part("keeper", "Mira, ferryman", { optional: true })],
    reroll: (key, _seed, parts) => part(key, key === "stock" ? `wares of ${parts.find((p) => p.key === "kind")?.value}` : `${key}@new`, key === "stock" ? { rollable: false, follows: "kind", optional: true } : {}),
  });

  // Bug caught: rerolling a shop's kind leaving the old kind's stock on the card.
  it("works a following row out again when the row it follows is rerolled", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.rerollRow(h.id(), "kind");
    expect(values(h.card())).toMatchObject({ kind: "kind@new", stock: "wares of kind@new" });
  });

  // Bug caught: the stock following a kind the DM typed over only after the next roll.
  it("works it out again when the row it follows is typed over", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.edit(h.id(), "kind", "Hatter");
    expect(values(h.card()).stock).toBe("wares of Hatter");
  });

  // Bug caught: a following row the DM typed over (or pinned) being overwritten by the next change of its kind.
  it("leaves a following row alone once the DM pinned it", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.edit(h.id(), "stock", "two barrels of pitch");
    h.rolls.rerollRow(h.id(), "kind");
    expect(values(h.card()).stock).toBe("two barrels of pitch");
  });

  // Bug caught: Roll again leaving the stock behind its kind (the stock row has no die, so Roll again never rerolls it itself).
  it("Roll again moves the stock with the kind", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.rollAgain(h.id());
    expect(values(h.card()).stock).toBe("wares of kind@new");
  });

  // Bug caught: a tavern with no keeper refused at Create ("Kept by is empty"), so the DM cannot make one without.
  it("creates with an optional row empty while no title row names the thing", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.edit(h.id(), "keeper", "");
    await h.rolls.create(h.id());
    expect(h.draft.create).toHaveBeenCalledTimes(1);
  });

  // Bug caught: the optional exemption reaching a required row, so an emptied family name still saves a nameless shop.
  it("still refuses an emptied required row", async () => {
    const h = harness({ over: shop() });
    await h.start();
    h.rolls.edit(h.id(), "family", " ");
    await h.rolls.create(h.id());
    expect(h.draft.create).not.toHaveBeenCalled();
    expect(h.card().error).toBe("family is empty. Type something or roll it again.");
  });

  // Bug caught: the card's headline lost (the template not carried from the draft onto the card).
  it("carries the draft's headline template onto the card", async () => {
    const h = harness({ over: shop() });
    await h.start();
    expect(h.card().titleTemplate).toBe("{family}'s {kind}");
  });
});
