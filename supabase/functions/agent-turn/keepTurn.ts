// Keeping the turn (#1205): what a turn that ran is worth, whether it may be kept, and everything that is written or
// told only once it is. The order is the contract: screen what the turn wrote, save it, charge for it, then carry
// out what the narrator decided (the fight, what changed hands, the quests), then say `done`, then tidy up.

import { floorOf } from "../_shared/agent/floor.ts";
import { shownText, speakerIdsOf } from "../_shared/agent/conduct.ts";
import { followersOf } from "../_shared/agent/pursuit.ts";
import { creditsForUsd, usdForSteps } from "../_shared/agent/metering.ts";
import { harvestFacts, handsLine, type HandsChange } from "../_shared/agent/hands.ts";
import type { DowntimeGift } from "../_shared/agent/downtime.ts";
import type { StoredTurn, TurnRow } from "../_shared/agent/transcript.ts";
import { foldIntoSummary } from "../_shared/agent/conversation/foldSummary.ts";
import { round6, saveTurn } from "../_shared/agent/conversation/turnStore.ts";
import { pressureShown } from "../_shared/agent/quests.ts";
import { fightIsTold, fightRecordText, type FightState } from "../_shared/agent/fight.ts";
import { askOf } from "../_shared/agent/playerRoll.ts";
import type { FightChange, FightEnd } from "../_shared/agent/fightChange.ts";
import { boardEndOf, endingChange } from "../_shared/agent/callOffFight.ts";
import type { HitPointChange } from "../_shared/agent/hitPoints.ts";
import type { PlayerCharacter } from "../_shared/agent/playerCharacter.ts";
import { totalTokens, type runTurn } from "../_shared/agent/turn.ts";
import type { CreditLogFields } from "../_shared/credits.ts";
import type { makeTurnTools } from "./turnTools.ts";
import { applyKeptQuestMoves, safely } from "./turnSupport.ts";
import { discardFiled, type TurnEffects, type TurnScope } from "./turnScope.ts";
import type { TurnContext } from "./turnContext.ts";
import { MESSAGES, type AgentTurnDeps, type SessionRow } from "./turnTypes.ts";

/** The finished loop and the tools it ran with, for the steps that decide what of it is kept. */
export interface RanTurn {
  result: Awaited<ReturnType<typeof runTurn>>;
  turnTools: ReturnType<typeof makeTurnTools>;
}

export async function keepTurn(scope: TurnScope, fx: TurnEffects, session: SessionRow, ctx: TurnContext, ran: RanTurn): Promise<void> {
  const { userId, deps, ledger, body, price, calibration, emit } = scope;
  const { result } = ran;
  const { lastSeqLoaded } = ctx;

  const { steps } = result;
  // Every model call that was billed: the narrator's, and the ones a character's speech made.
  const billed = [...steps, ...result.toolSteps.map((t) => t.usage)];
  const tokens = totalTokens(billed);
  // Nothing was used (stopped before the first model call): there is nothing to save or to charge.
  if (steps.length === 0) {
    emit({ type: "done", end: result.end, credits: 0, tokens: 0 });
    return;
  }

  const accrued = round6(creditsForUsd(usdForSteps(billed, price), calibration));

  // ledger input_tokens is ALL input (full rate, cache read and cache write): CreditLogFields has no cached
  // field. The exact split is on the agent_turns rows.
  const last = steps[steps.length - 1];
  const logFields: CreditLogFields = {
    model: last.model,
    provider: last.provider,
    input_tokens: billed.reduce((n, s) => n + s.inputTokens + s.cacheReadTokens + s.cacheWriteTokens, 0),
    output_tokens: billed.reduce((n, s) => n + s.outputTokens, 0),
  };
  // Tokens were spent whether or not they are billed, so they are always logged: a cost of 0 is a free line, which the
  // hold writes after the release.
  const logWithoutCharge = async () => ledger.charge("agent_turn", { cost: 0, log: logFields });

  // What the turn wrote is screened before it is kept. A turn the screen refuses is treated like one that
  // could not be saved: nothing of it is stored, put on record or billed, and the page takes back what it
  // had begun to show. An outage of the screen does not stop play (the same stance as for what is sent in).
  let withheld = false;
  try {
    const written = shownText(result.added);
    if (written !== "") {
      // A turn a child said or did something in is held to the tighter bar (`CHILD_TURN_THRESHOLDS`).
      const speakers = speakerIdsOf(result.added);
      const child = speakers.length === 0 ? false : await deps.anyChild(body.campaignId, speakers);
      withheld = await deps.isFlaggedOutput(written, child);
    }
  } catch (error) {
    console.error("agent-turn: screening the turn's own words failed:", error);
  }
  if (withheld) {
    await discardFiled(scope, fx);
    await safely(logWithoutCharge);
    emit({ type: "error", message: MESSAGES.withheld, withheld: true });
    return;
  }

  // Save first, then charge: a turn that was not kept is not billed.
  const saved = await saveTurn({
    appendTurns: (sessionId, afterSeq, rows, credits) => deps.appendTurns(sessionId, afterSeq, rows, credits),
    sessionId: session.id,
    userId,
    lastSeq: lastSeqLoaded,
    result,
    credits: accrued,
    logName: "agent-turn",
  });
  if (saved.kind !== "kept") {
    await discardFiled(scope, fx);
    await safely(logWithoutCharge);
    emit({ type: "error", message: saved.kind === "conflict" ? MESSAGES.conflict : MESSAGES.notSaved });
    return;
  }

  fx.kept = true;
  const { due, rows } = saved;
  await safely(async () => ledger.charge("agent_turn", { cost: due, log: logFields }));
  await carryOutKeptTurn(scope, fx, session, ctx, ran, { due, tokens, rows });
}

/** The writes and the page's news that wait for a kept turn. Each failure costs its own part, never the turn. */
async function carryOutKeptTurn(
  scope: TurnScope,
  fx: TurnEffects,
  session: SessionRow,
  ctx: TurnContext,
  ran: RanTurn,
  kept: { due: number; tokens: number; rows: TurnRow[] },
): Promise<void> {
  const { userId, deps, ledger, campaign, provider, price, calibration, callModel, pendingRoll, emit } = scope;
  const { result, turnTools } = ran;
  const { character, questState, fights, hands, stored } = ctx;
  const { due, tokens, rows } = kept;

  // Whoever spoke to the party is where the party is. Written with the kept turn, like their memories.
  const here = turnTools.place();
  if (here !== null && turnTools.spoke.size > 0) {
    await safely(() => deps.placeCharacters(campaign.id, here, [...turnTools.spoke]));
  }
  // The party arrived somewhere: the rest of what the DM's own exploring screen does when the party enters a room,
  // done here because a table with no DM browser has nobody else to do it. In this order (the arrival trigger first,
  // so the room is explored before its squares are revealed and the party stands in it); each its own `safely`, so one
  // that cannot be written costs that write, never the turn or the writes after it. The prepared encounter at the new
  // place needs no write: the Narrator already sees it (`viewAt` in `makeTurnTools`).
  const arrivedAt = turnTools.movedTo();
  if (arrivedAt !== null) {
    const party = [...(character ? [character.id] : []), ...ctx.companions.map((c) => c.id)];
    await safely(() => deps.moveParty.setPlace(campaign.id, arrivedAt));
    await safely(() => deps.moveParty.revealRoom(campaign.id, arrivedAt));
    await safely(() => deps.moveParty.seatParty(campaign.id, arrivedAt, party));
  }
  // What play reveals: the played character has now seen this place and met whoever spoke in front of them.
  // Only for a played character, and only with the kept turn. A failure costs a reveal, never the turn.
  if (session.party_member_id !== null && (here !== null || turnTools.spoke.size > 0)) {
    const memberId = session.party_member_id;
    await safely(() => deps.revealToCharacter({ campaignId: campaign.id, memberId, locationId: here, characterIds: [...turnTools.spoke] }));
  }
  // Kept only now that the turn is: what a character carries away from a moment the player never got to keep
  // would be a memory of something that did not happen. A failure here costs a memory, never the turn.
  if (turnTools.remembered.length > 0) {
    await safely(() =>
      deps.saveMemories({
        campaignId: campaign.id,
        userId,
        provider: provider.provider,
        model: provider.model,
        memories: turnTools.remembered,
        campaignSessionId: session.campaign_session_id,
      })
    );
  }
  // The days the story told have passed, on the server, so a table with no browser open still moves time. Before the
  // quest moves: a payoff fired this turn is fired as of the new date. A date that cannot be moved costs the days,
  // never the turn, and the payoff is then fired as of the date the turn began with. The campaign row rings the
  // doorbell, so every open screen reads the new date by itself.
  let today = campaign.date ?? null;
  // A correction's days taken back are carried out the same way, with the same failure handling. The two never
  // meet in one reply (turnTools refuses the second), so only one of these runs.
  const dateMoves: Array<{ days: number; forward: boolean; move: (campaignId: string, days: number) => ReturnType<AgentTurnDeps["advanceDate"]> }> = [
    { days: fx.daysPassed, forward: true, move: (id, days) => deps.advanceDate(id, days) },
    { days: fx.daysTakenBack, forward: false, move: (id, days) => deps.rewindDate(id, days) },
  ];
  let daysAdvanced = false;
  for (const { days, forward, move } of dateMoves) {
    if (days <= 0) continue;
    try {
      const moved = await move(campaign.id, days);
      today = moved.date;
      daysAdvanced ||= forward;
      if (moved.text !== null) await safely(() => deps.announce(campaign.id, `📅 The date is now ${moved.text}`));
    } catch (error) {
      console.error("agent-turn: moving the campaign's date failed:", error);
    }
  }
  // What changed hands, in the order it was told. One that cannot be made (the giver's pockets changed, the
  // purse was emptied meanwhile) costs that change and its line, never the turn.
  const changeHands = async (changes: readonly HandsChange[]): Promise<HandsChange[]> => {
    if (!character || hands === null) return [];
    const done: HandsChange[] = [];
    for (const change of changes) {
      try {
        await deps.hands.apply({ campaignId: campaign.id, userId, memberId: character.id, memberName: character.name }, change);
        emit({ type: "hands", text: handsLine(change, character.name, hands.coinsText) });
        done.push(change);
      } catch (error) {
        console.error("agent-turn: a change of hands failed:", error);
      }
    }
    return done;
  };
  // The item a downtime card brings, as a thing the character takes: a held one by its reference, a seed's made a
  // campaign item first, so it keeps what it is.
  const giftChange = async (gift: DowntimeGift): Promise<HandsChange> => {
    if (gift.kind === "held") return { kind: "take", thing: gift.name, quantity: 1, ref: gift.ref };
    const id = await deps.mintSeedItem(campaign.id, userId, gift.item);
    return { kind: "take", thing: gift.item.name, quantity: 1, ref: { itemId: id, libraryItemId: null, baseLibraryItemId: null } };
  };
  // What changed hands before the days on the road passed (rations bought for the trip) is made before the meal,
  // so the journey eats from it; what changed after is made after the journey, in its place below.
  const eats = daysAdvanced && fx.daysOnTheRoad && character !== null;
  const beforeTheRoad = eats && fx.handedBeforeDays !== null ? fx.handed.slice(0, fx.handedBeforeDays) : [];
  const made = await changeHands(beforeTheRoad);
  // The days were days on the road and the date moved: the character has eaten them (only where the campaign counts
  // food; the call says so itself). Days in a town eat nothing, and a date that did not move eats nothing either, so
  // a retry is not charged twice. A failure costs the meal, never the turn; the player is told what was eaten.
  if (eats && character) {
    await safely(async () => {
      const line = await deps.eatOnTheRoad({ campaignId: campaign.id, memberId: character.id, gameSystem: campaign.game_system, days: fx.daysPassed });
      if (line !== null) emit({ type: "hands", text: line });
    });
  }
  // A prepped back the narrator drew is used up now, as the DM's own resolve would: a back dealt in a turn that was
  // not kept stays on the pile for the retry. A failure costs that mark (the back may be dealt again), never the turn.
  const dealt = fx.downtimeBack;
  if (dealt !== null) await safely(() => deps.consumeDowntimeBack(campaign.id, dealt));
  // The map the narrator drew for a place that had none, now that the turn is kept. A place that has one by now (the
  // DM drew it meanwhile) is skipped, never an error: the DM's map wins. One that cannot be written costs the map,
  // never the turn. The painting runs on after this, in the background.
  if (fx.mapPlan !== null) {
    try {
      const made = await deps.makeMap(campaign.id, fx.mapPlan.placeId, fx.mapPlan.plan);
      if (made === null) {
        console.warn("agent-turn: the place has a map already, so the narrator's was not drawn.");
      } else {
        await safely(() => deps.announce(campaign.id, `🗺️ A map of ${made.name} is drawn`));
        deps.paintMap(campaign.id, made);
      }
    } catch (error) {
      console.error("agent-turn: drawing the map failed:", error);
    }
  }
  // Only now: a turn that was not kept leaves the quests untouched, and the player's retry makes the moves again.
  if (questState !== null) {
    await applyKeptQuestMoves({
      deps,
      ctx: { campaignId: campaign.id, agentSessionId: session.id, today },
      state: questState,
      queued: fx.queued,
    });
    // Told only when there is or was a clock: a table that never comes under pressure hears nothing of it.
    const shown = pressureShown(questState, fx.queued);
    if (shown !== null || questState.pressure !== null) emit({ type: "pressure", pressure: shown });
  }
  // Rulings on the played character's inventions, as the caller who holds the DM membership. Each its own `safely`: one
  // the database refuses (already decided from the Workshop meanwhile) costs that ruling, never the turn.
  for (const ruling of fx.rulings) await safely(() => deps.decideInvention(ruling));
  await settleFight(scope, fx, session, ctx, here);
  // (The fight's own line on the record is filed in `settleFight`, where the conversation lets go of it.)
  // The rest of what changed hands, and the item a drawn downtime card brings (a seed's made the campaign's own
  // first, as the DM's resolve mints it). An item that cannot be made costs that item, never the turn.
  if (character && hands !== null) {
    const gift = fx.downtimeGift === null ? null : await giftChange(fx.downtimeGift).catch((error: unknown) => {
      console.error("agent-turn: making the downtime card's item failed:", error);
      return null;
    });
    made.push(...(await changeHands([...fx.handed.slice(beforeTheRoad.length), ...(gift === null ? [] : [gift])])));
    // A body that parts were cut from is used up, and the record says so: that is what keeps the same wolf
    // from being skinned twice. One that cannot be filed costs the sentence, never the parts.
    for (const fact of harvestFacts(made, character.name)) {
      try {
        const out = await deps.fileFact({
          campaignId: campaign.id, campaignSessionId: session.campaign_session_id, agentSessionId: session.id,
          provider: provider.provider, model: provider.model, fact, about: [], hidden: false, closes: null,
        });
        if ("id" in out) fx.filed.push({ id: out.id, body: fact, hidden: false });
      } catch (error) {
        console.error("agent-turn: putting the harvest on record failed:", error);
      }
    }
  }
  // Handouts handed over in the story are given for real, now that the turn is kept. One that cannot be given
  // costs that handout (it stays waiting), never the turn.
  if (character) {
    for (const handout of fx.handedOut) {
      try {
        await deps.giveHandout(campaign.id, handout.id, character.id);
      } catch (error) {
        console.error("agent-turn: handing over a handout failed:", error);
      }
    }
  }
  // Places handed over in the story are shared the same way (the played character is shown them; the map only when
  // the story gave the map). One that cannot be written costs that place, never the turn.
  if (character) {
    for (const place of fx.sharedPlaces) {
      await safely(() => deps.sharePlace({ campaignId: campaign.id, memberId: character.id, placeId: place.id, withMap: place.withMap }));
    }
  }
  await mendCharacter(scope, fx.hitPointChange, character);
  // A clue that came out in play is found and a passage told, now that the turn is kept: a turn that was not kept
  // leaves the canon as it was. One that cannot be written costs that mark, never the turn.
  for (const brought of fx.broughtOut) {
    await safely(() => deps.canon.bringOut({ campaignId: campaign.id, campaignSessionId: session.campaign_session_id }, brought));
  }
  // The people the narrator made up get their records. One that cannot be written (a plan's limit on
  // characters, a name taken meanwhile) costs that record, never the turn: the facts about them are kept.
  for (const intro of fx.introduced) {
    try {
      const made = await deps.introduceCharacter(
        { campaignId: campaign.id, userId, memberId: session.party_member_id, locationId: here, provider: provider.provider, model: provider.model },
        intro,
      );
      // Announced once, when the person is new to the page; a record brought up to date says nothing.
      if (intro.known && intro.replaces === null) emit({ type: "introduced", person: made });
    } catch (error) {
      console.error("agent-turn: giving an invented person a record failed:", error);
    }
  }
  // A hazard the narrator made becomes the campaign's. One that cannot be written costs the record, never the
  // turn: the story already told it.
  for (const hazard of fx.madeHazards) {
    try {
      await deps.makeHazard({ campaignId: campaign.id, userId, provider: provider.provider, model: provider.model }, hazard);
    } catch (error) {
      console.error("agent-turn: keeping a hazard the narrator made failed:", error);
    }
  }
  // A request to roll lasts one turn: this turn answered or dropped the last one, and may have made a new one.
  // The page is told only when the request is stored, or the roll it sends back would be refused.
  const nowAsked = fx.asked;
  if (nowAsked !== null || pendingRoll !== null) {
    try {
      await deps.setPendingRoll(session.id, campaign.id, nowAsked);
      if (nowAsked !== null) emit({ type: "ask_roll", roll: askOf(nowAsked) });
    } catch (error) {
      console.error("agent-turn: storing the roll that was asked for failed:", error);
    }
  }
  // A fact the player has not learned yet never leaves the server: the page shows only what is known.
  for (const fact of fx.filed) if (!fact.hidden) emit({ type: "fact", fact: { id: fact.id, body: fact.body } });
  // `credits` is this turn's own. A summary's credit shows on the ledger, not in the turn that happened to
  // trigger it.
  // Whose floor it is now: the characters keep it when they were stopped mid-conversation and nothing waits
  // on the player, so the page may let them go on while the player watches.
  const floor = floorOf({
    lastExchange: fx.lastExchange,
    narratorKeeps: fx.narratorKeeps,
    rollAsked: fx.asked !== null,
    inFight: fx.fightPlan !== null || (fights !== null && fights.fight !== null && fights.fight.phase !== "over"),
    finished: result.end === "done",
  });
  emit({ type: "done", end: result.end, credits: due, tokens, ...(floor === "characters" ? { floor } : {}) });

  // After `done`, never before: the player must not wait for housekeeping. An abort is the player leaving.
  if (result.end !== "aborted") {
    const storedNow: StoredTurn[] = [
      ...stored,
      ...rows.map((r) => ({ seq: r.seq, role: r.role, blocks: r.blocks })),
    ];
    await foldIntoSummary({ saveSummary: (input) => deps.saveSummary(input), ledger, session, storedNow, callModel, price, calibration, reason: "agent_turn", billed: true, logName: "agent-turn" });
    await foldCharacterMemories(scope, ran.turnTools.remembered);
  }
}

/**
 * Characters whose ledgers grew this turn fold their oldest memories into their summaries (#1021), after `done` like
 * the transcript's. Each call is billed on the turn's ledger as the transcript summary is: a failed bill is logged.
 */
async function foldCharacterMemories(scope: TurnScope, remembered: readonly { characterId: string }[]): Promise<void> {
  const { userId, deps, ledger, campaign, provider, price, calibration, callModel } = scope;
  if (remembered.length === 0) return;
  try {
    const usages = await deps.foldMemories({
      campaignId: campaign.id,
      userId,
      characterIds: [...new Set(remembered.map((m) => m.characterId))],
      callModel,
      provider: { provider: provider.provider, model: provider.model },
    });
    for (const usage of usages) {
      const cost = round6(creditsForUsd(usdForSteps([usage], price), calibration));
      const log: CreditLogFields = {
        model: usage.model,
        provider: usage.provider,
        input_tokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
        output_tokens: usage.outputTokens,
      };
      await safely(async () => ledger.charge("agent_turn", { cost, log }));
    }
  } catch (error) {
    console.error("agent-turn: folding memories failed:", error);
  }
}

/** The fight on the board: one the narrator starts, one it rules on, or one that has been told to its end. */
async function settleFight(scope: TurnScope, fx: TurnEffects, session: SessionRow, ctx: TurnContext, here: string | null): Promise<void> {
  const { userId, deps, campaign, provider, emit } = scope;
  const { fights } = ctx;
  // A fight that is over goes on record in one sentence, written from how it stands and not by the model: the
  // record is what "The story so far" shows, and a sitting's fights left no trace there. A failure to file it
  // costs the line, never the turn.
  const recordFight = async (fight: FightState, how: Parameters<typeof fightRecordText>[1]): Promise<void> => {
    try {
      const fact = fightRecordText(fight, how);
      const out = await deps.fileFact({
        campaignId: campaign.id,
        campaignSessionId: session.campaign_session_id,
        agentSessionId: session.id,
        provider: provider.provider,
        model: provider.model,
        fact,
        about: [],
        hidden: false,
        closes: null,
      });
      if ("id" in out) fx.filed.push({ id: out.id, body: fact, hidden: false });
    } catch (error) {
      console.error("agent-turn: putting the fight on record failed:", error);
    }
  };
  // A fight the narrator has told the end of (a ruling's ending, or a correction's): the conversation lets go of it.
  const endTold = async (how: FightEnd): Promise<void> => {
    await safely(() => deps.setFight(session.id, campaign.id, null));
    const ended = fights !== null ? fights.fight : null;
    if (ended === null) return;
    await recordFight(ended, how);
    // Foes who gave in or ran are done with; one the party ran from is still there to be met again.
    if (how !== "you_get_away") await safely(() => deps.finishFight(campaign.id, ended.encounterId));
    // Got away: whoever gives chase is the same fight, to be started again where it catches the party.
    else if (followersOf(ended).length > 0) await safely(() => deps.setPursuit(session.id, campaign.id, ended.encounterId));
    // Foes who gave in are alive and still there, with what they carry; ones who fled took it with them.
    if (how === "they_give_in") await safely(() => deps.layFightLoot(campaign.id, ended.encounterId, session.scene_location_id, "yielded"));
  };
  // A fight starts with the kept turn, and the page is told only once it exists. The other way round: once the
  // narrator has been told a fight is over, the conversation lets go of it.
  const planned = fx.fightPlan;
  if (planned !== null && session.party_member_id !== null) {
    try {
      const started = await deps.startFight(
        { campaignId: campaign.id, sessionId: session.id, userId, memberId: session.party_member_id, allies: ctx.companions.filter((c) => c.aiSpeaks).map((c) => c.id), locationId: here, playSessionId: session.campaign_session_id },
        planned,
      );
      emit({ type: "fight", fight: started });
    } catch (error) {
      console.error("agent-turn: starting the fight failed:", error);
    }
  } else if (fx.fightCalledOff !== null) {
    // A correction (#1021 row 23): the player's sentence is the ruling, so no roll was asked and nothing was spent.
    const how = fx.fightCalledOff;
    const end = boardEndOf(how);
    if (end !== null) {
      // The fight happened and ended so: exactly what fight_change's ending does, and the page's board closes it the same way.
      await endTold(end);
      emit({ type: "fight_change", change: endingChange(end) });
    } else {
      // It never happened: nothing is recorded, awarded, laid or finished (its foes are where they were, unhurt), and
      // a board that was running is closed without an outcome, as the DM's own Abandon does.
      await safely(() => deps.setFight(session.id, campaign.id, null));
      if (fights !== null && fights.fight !== null) {
        const encounterId = fights.fight.encounterId;
        await safely(() => deps.abandonFight(campaign.id, encounterId));
      }
      emit({ type: "fight", fight: null, calledOff: true });
    }
  } else if (fx.fightChange !== null) {
    const change: FightChange = fx.fightChange;
    // The board carries the change out. When it ends the fight the narrator has told its end in this reply,
    // so the conversation lets go of the fight now and no aftermath is asked for.
    if (change.ends !== null) await endTold(change.ends);
    emit({ type: "fight_change", change });
  } else if (fights !== null && fights.fight !== null && fightIsTold(fights.fight)) {
    await safely(() => deps.setFight(session.id, campaign.id, null));
    await recordFight(fights.fight, "fought");
    // Fought to the end with no foe standing: the dead do not wait at their place for a second fight.
    if (!fights.fight.fighters.some((f) => f.side === "enemy" && f.hp > 0)) await safely(() => deps.finishFight(campaign.id, fights.fight!.encounterId));
    emit({ type: "fight", fight: null });
  }
}

/** The played character's hit points, and the thing that was used up for it. */
async function mendCharacter(scope: TurnScope, mended: HitPointChange | null, character: PlayerCharacter | null): Promise<void> {
  const { deps, campaign, emit } = scope;
  // A thing that cannot be taken (the narrator named one they do not carry) costs nothing but the tidying: the
  // healing was rolled and stands.
  if (mended !== null && character && character.hitPoints) {
    try {
      await deps.setHitPoints(campaign.id, character.id, mended.after);
      emit({ type: "hit_points", change: { change: mended.change, why: mended.why, by: Math.abs(mended.after - character.hitPoints.current), hp: mended.after, maxHp: mended.max } });
      // The thing that was used leaves whoever carried it: a character's belongings, or the player's own pack.
      if (mended.used !== null) {
        if (mended.used.characterId === null) await deps.hands.useUpCarried(campaign.id, character.id, mended.used.thing);
        else await deps.useUpBelonging(campaign.id, mended.used.characterId, mended.used.thing);
      }
    } catch (error) {
      console.error("agent-turn: changing the character's hit points failed:", error);
    }
  }
}
