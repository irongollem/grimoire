// What every step of a running turn shares (#1205): the admitted request with the wiring to answer it, and the one
// object that collects what the narrator decided during the turn. Nothing in `TurnEffects` is carried out until the
// turn is kept (`keepTurn.ts`); that is the point of collecting it rather than doing it on the spot.

import type { BroughtOut } from "../_shared/agent/canon.ts";
import type { FightChange } from "../_shared/agent/fightChange.ts";
import type { CallOffHow } from "../_shared/agent/callOffFight.ts";
import type { HitPointChange } from "../_shared/agent/hitPoints.ts";
import type { HazardRules } from "../_shared/agent/hazard.ts";
import type { HandoutOffer, PlaceShare } from "../_shared/agent/show.ts";
import type { HandsChange } from "../_shared/agent/hands.ts";
import type { Introduction } from "../_shared/agent/introduce.ts";
import type { FightPlan } from "../_shared/agent/fight.ts";
import type { InventionRuling } from "../_shared/agent/invention.ts";
import type { PendingRoll } from "../_shared/agent/playerRoll.ts";
import type { MapPlan } from "../_shared/agent/mapPlan.ts";
import type { DowntimeDeckBack } from "../../../src/types/downtime.types.ts";
import type { DowntimeGift } from "../_shared/agent/downtime.ts";
import type { QuestMove } from "../_shared/agent/quests.ts";
import type { Acquaintance } from "../_shared/agent/acquaintance.ts";
import type { FiledFact } from "./turnTools.ts";
import { safely } from "./turnSupport.ts";
import type { Admitted } from "./admitTurn.ts";
import type { AgentEvent, AgentTurnDeps, TurnLedger } from "./turnTypes.ts";

export interface TurnScope extends Admitted {
  userId: string;
  deps: AgentTurnDeps;
  /** The turn's ledger lines, queued here and written once the hold is released. */
  ledger: TurnLedger;
  /** Never throws: a listener that throws (a closed stream) must not cost the player the turn that is already paid for. */
  emit: (event: AgentEvent) => void;
  signal: AbortSignal | undefined;
}

export interface TurnEffects {
  // Facts are written the moment the narrator files them, before the turn is saved. A turn that is not kept is
  // sent again by the player, and the narrator would file the same facts a second time, so they come off again.
  filed: FiledFact[];
  kept: boolean;
  // Quest moves the narrator made this turn. Objectives and clocks have no undo, so none is written until the turn is kept.
  queued: QuestMove[];
  // The roll the narrator asked the player for this turn; written only once the turn is kept.
  asked: PendingRoll | null;
  /** Handouts handed over in the story this turn; given for real once the turn is kept. */
  handedOut: HandoutOffer[];
  /** Places handed over in the story this turn; shared with the played character once the turn is kept. */
  sharedPlaces: PlaceShare[];
  lastExchange: { ended: "to_player" | "open"; cutShort: boolean } | null;
  narratorKeeps: boolean;
  // What changes hands this turn; moved only once the turn is kept.
  handed: HandsChange[];
  // What the narrator's ruling does to the fight on the board; carried out by the page once the turn is kept.
  fightChange: FightChange | null;
  // How a correction ends the fight (the player overruled it); carried out only once the turn is kept.
  fightCalledOff: CallOffHow | null;
  // What the narrator's roll does to the played character's hit points; written only once the turn is kept.
  hitPointChange: HitPointChange | null;
  // People the narrator gave a record this turn; made only once the turn is kept.
  introduced: Introduction[];
  // Hazards the narrator made this turn; written only once the turn is kept.
  madeHazards: HazardRules[];
  daysPassed: number;
  // Whether those days were days on the road, whose rations the table eats once the turn is kept (`rationsIo.ts`).
  daysOnTheRoad: boolean;
  // How many changes of hands were told before those days passed (a ration bought for the road): made before the
  // meal, so the journey eats from them. Null when no days passed.
  handedBeforeDays: number | null;
  // The prepped downtime back the narrator drew this turn; used up only once the turn is kept.
  downtimeBack: DowntimeDeckBack | null;
  // The item the drawn downtime card brings; put in the played character's pack only once the turn is kept.
  downtimeGift: DowntimeGift | null;
  // Days a correction takes the campaign's date back by; carried out only once the turn is kept.
  daysTakenBack: number;
  // The map the narrator drew for the place it has none for; written (and painted) only once the turn is kept.
  mapPlan: { placeId: string; plan: MapPlan } | null;
  // The fight the narrator starts this turn; started only once the turn is kept.
  fightPlan: FightPlan | null;
  // Clues found and passages told in play this turn (#1226); marked only once the turn is kept.
  broughtOut: BroughtOut[];
  // Rulings on the played character's inventions this turn (#1103); made only once the turn is kept, because an approval has no undo.
  rulings: InventionRuling[];
  // Names a character heard said this turn (#1419); filed only once the turn is kept, so a turn the player resends teaches nobody twice.
  learned: Acquaintance[];
}

export function newEffects(): TurnEffects {
  return {
    filed: [],
    kept: false,
    queued: [],
    asked: null,
    handedOut: [],
    sharedPlaces: [],
    lastExchange: null,
    narratorKeeps: false,
    handed: [],
    fightChange: null,
    fightCalledOff: null,
    hitPointChange: null,
    introduced: [],
    madeHazards: [],
    daysPassed: 0,
    daysOnTheRoad: false,
    handedBeforeDays: null,
    downtimeBack: null,
    downtimeGift: null,
    daysTakenBack: 0,
    mapPlan: null,
    fightPlan: null,
    broughtOut: [],
    rulings: [],
    learned: [],
  };
}

export async function discardFiled(scope: TurnScope, fx: TurnEffects): Promise<void> {
  if (fx.filed.length === 0) return;
  await safely(() => scope.deps.discardFacts(scope.campaign.id, fx.filed.map((f) => f.id)));
}
