import { sizeToFootprint } from "../../../lib/battlemap/tokenFootprint.ts";
import { findSubrace } from "../../speciesStats.ts";
import { resolveTokenArt } from "../../../lib/battlemap/tokenArt.ts";
import { combatStats } from "../../encounterCombatLogic.ts";
import { takesPartInCombat } from "../../../lib/encounters/companionCombat.ts";
import type { Encounter, RunCombatant } from "../../../types/encounter.types.ts";
import type { Monster, MonsterSize } from "../../../types/monster.types.ts";
import type { Species } from "../../../types/species.types.ts";
import type { Npc } from "../../../types/npc.types.ts";
import type { PartyMember } from "../../../types/party.types.ts";
import type { Companion } from "../../../types/companion.types.ts";
import { characterInitiativeExtra } from "../../initiative.ts";
import type { JackOfAllTrades } from "../../skillCheck.ts";
import type { AbilityScores } from "../../../types/multiclass.types.ts";
import { abilityMod } from "../../abilityScore.ts";

/**
 * An encounter definition + the DM's rosters → the combatant list the runner
 * starts a fight with.
 *
 * Extracted from EncounterRunView so the resolution rule below is testable.
 * Every roster passed in must be UNSCOPED (`includeAllScopes`): an encounter's
 * `combatants[].monster_id` is a stored reference that outlives any later
 * scoping decision, so resolving it against a campaign-filtered bestiary would
 * drop a creature the DM deliberately put in this fight — with no error, no
 * toast, and nobody noticing until the party asks what happened to the second
 * owlbear (#597).
 *
 * A reference that resolves to nothing is still skipped rather than faked: a
 * monster that was genuinely deleted has no stat block to run.
 */
/* The rosters are narrowed to the fields the runner actually reads. Two things
 * fall out of that, both wanted: a test can state a case in six lines instead
 * of constructing a sixty-field PartyMember to assert something about two of
 * them, and `campaign_id` is not in scope here at all — so no future edit can
 * quietly reintroduce a scope filter inside the builder. A real row satisfies
 * these by construction. */
type RunPartyMember = Pick<
  PartyMember,
  | "id" | "name" | "current_hp" | "max_hp" | "temp_hp" | "conditions" | "curses"
  | "death_save_successes" | "death_save_failures" | "str" | "dex" | "int" | "portrait_url" | "portrait_focal_point"
  | "wildshape_state" | "species_id" | "subrace"
  // What a character adds to DEX when rolling initiative (Alert, Jack of All Trades).
  | "initiative_bonus" | "proficiency_bonus"
  // What the AC calculation reads (`@/rules/armorClass`).
  | "ruleset" | "level" | "unspent_levels" | "con" | "wis" | "cha" | "class_choices" | "rule_effects"
>;

type RunCompanionSource = Pick<
  Companion,
  | "id" | "name" | "current_hp" | "max_hp" | "ac" | "conditions" | "combat_ready"
  | "companion_type" | "portrait_url" | "portrait_focal_point" | "size"
>;

type RunMonsterSource = Pick<
  Monster,
  "id" | "name" | "size" | "stat_block" | "image_url" | "portrait_focal_point" | "cutout_url"
>;

type RunNpcSource = Pick<
  Npc,
  "id" | "name" | "stat_block" | "portrait_url" | "portrait_focal_point" | "cutout_url" | "size"
>;

export interface RunCombatantSources {
  encounter: Pick<
    Encounter,
    "party_member_ids" | "companion_ids" | "party_member_factions" | "combatants"
  >;
  party: RunPartyMember[];
  companions: RunCompanionSource[];
  /** Custom + library monsters, unscoped. */
  monsters: RunMonsterSource[];
  npcs: RunNpcSource[];
  /** The species the party's characters have, for their size. A hero with none, or of one with no size, is Medium. */
  species: Pick<Species, "id" | "size" | "subraces">[];
  /** A hero's calculated AC (`useArmorClass().acFor`, the engine's), snapshotted into the combatant. */
  acFor: (member: RunPartyMember) => number;
  /**
   * A hero's Jack of All Trades (`useCampaignJackOfAllTrades().jackFor`),
   * snapshotted into `initiative_extra`. It reads "none" until the class rows
   * load, so the caller builds only once they have.
   */
  jackFor: (member: RunPartyMember) => JackOfAllTrades;
  /**
   * A hero's six scores with what their gear and features set or raise and NO Wild Shape form (`characterScores`): their Dexterity is
   * the combatant's `dex_mod`, and their initiative bonus is asked of them. A form rides on `RunCombatant.wildshape` instead, as it
   * starts and ends inside the fight.
   */
  scoresFor: (member: RunPartyMember) => AbilityScores;
  /**
   * A hero's hit point maximum with what its features and gear add and NO conditions (`rosterHpMax`), seeded into the combatant. The
   * fight puts the combatant's own conditions on it (`combatantHpMax`), so a condition here would count twice. The party row's
   * `max_hp` stays the stored hit dice number; the fight never writes its own over it.
   */
  maxHpFor: (member: RunPartyMember) => number;
}

/** A character's size: their subrace's if it sets one, else the species', else Medium (app convention). */
function characterSize(member: Pick<PartyMember, "species_id" | "subrace">, species: RunCombatantSources["species"]): MonsterSize {
  const found = member.species_id ? species.find((sp) => sp.id === member.species_id) : undefined;
  // Same rule as `effectiveSize`: a subrace's size replaces its species'.
  const size = found ? (findSubrace(found, member.subrace)?.size ?? found.size) : null;
  return size ?? "medium";
}

export function buildRunCombatants({
  encounter,
  party,
  companions,
  monsters,
  npcs,
  species,
  acFor,
  jackFor,
  scoresFor,
  maxHpFor,
}: RunCombatantSources): RunCombatant[] {
  const combatants: RunCombatant[] = [];

  for (const memberId of encounter.party_member_ids) {
    const member = party.find((m) => m.id === memberId);
    if (!member) continue;
    const memberSize = characterSize(member, species);
    const scores = scoresFor(member);
    combatants.push({
      instance_id: `p-${member.id}`,
      type: "player",
      name: member.name,
      faction_id: encounter.party_member_factions?.[member.id] ?? "players",
      // Start every encounter with a blank initiative so players roll fresh each
      // time (and the DM can roll for any who don't). We deliberately no longer
      // seed from the persistent party_members.current_initiative, which carried
      // stale values between encounters. See #504.
      initiative: null,
      hp: member.current_hp,
      max_hp: maxHpFor(member),
      // Temp HP the character walked in with (Aid, Inspiring Leader, a fiend
      // warlock's kills) has to come along, or the runner shows none and the
      // first HP write persists temp_hp: 0 back over it.
      temp_hp: member.temp_hp > 0 ? member.temp_hp : undefined,
      ac: String(acFor(member)),
      conditions: [...(member.conditions ?? [])],
      curses: [...(member.curses ?? [])],
      death_saves: {
        successes: member.death_save_successes ?? 0,
        failures: member.death_save_failures ?? 0,
      },
      party_member_id: member.id,
      dex_mod: abilityMod(scores.dex),
      // Alert and Jack of All Trades, so the runner rolls the number the sheet shows (#1149).
      initiative_extra: characterInitiativeExtra(member, jackFor(member), member.wildshape_state ? { ...scores, dex: member.wildshape_state.beast_dex } : scores),
      portrait_url: member.portrait_url ?? null,
      portrait_focal_point: member.portrait_focal_point ?? null,
      // A druid who took a form before the fight walks in wearing it. Left out,
      // the runner treated them as unshaped: the first hit landed on their own
      // HP, and the write after it persisted wildshape_state: null, so the form
      // vanished from their sheet as well.
      wildshape: member.wildshape_state ? { ...member.wildshape_state } : undefined,
      size: memberSize,
      footprint: sizeToFootprint(memberSize),
    });
  }

  for (const compId of encounter.companion_ids) {
    const comp = companions.find((c) => c.id === compId);
    if (!comp) continue;
    // Benched ("elsewhere") companions sit out combat entirely until the DM or
    // player flips them back to "with the party" (#569).
    if (comp.combat_ready === false) continue;
    // A pet never fights, whatever a stale row says (#1115).
    if (!takesPartInCombat(comp)) continue;
    combatants.push({
      instance_id: `c-${comp.id}`,
      type: "player",
      name: comp.name,
      faction_id: encounter.party_member_factions?.[comp.id] ?? "players",
      initiative: null,
      hp: comp.current_hp,
      max_hp: comp.max_hp,
      ac: String(comp.ac),
      conditions: [...comp.conditions],
      curses: [],
      death_saves: { successes: 0, failures: 0 },
      dex_mod: 0,
      portrait_url: comp.portrait_url ?? null,
      portrait_focal_point: comp.portrait_focal_point ?? null,
      companion_id: comp.id,
      size: comp.size,
      footprint: sizeToFootprint(comp.size),
    });
  }

  for (const entry of encounter.combatants) {
    if (entry.monster_id) {
      const monster = monsters.find((m) => m.id === entry.monster_id);
      if (!monster) continue;
      const stats = combatStats(monster.stat_block, 1);
      for (let i = 0; i < entry.count; i++) {
        const displayName =
          entry.count > 1
            ? `${entry.custom_name || monster.name} ${i + 1}`
            : entry.custom_name || monster.name;
        combatants.push({
          instance_id: `m-${entry.id}-${i}`,
          type: "monster",
          name: displayName,
          faction_id: entry.faction_id,
          initiative: null,
          ...stats,
          conditions: [],
          curses: [],
          death_saves: { successes: 0, failures: 0 },
          monster_id: monster.id,
          def_id: entry.id,
          reveal_state: "hidden",
          portrait_url: monster.image_url ?? null,
          portrait_focal_point: monster.portrait_focal_point ?? null,
          token_url: resolveTokenArt(monster)?.tokenUrl,
          position: entry.starting_positions?.[i] ?? null,
          size: monster.size,
          footprint: sizeToFootprint(monster.size),
        });
      }
    } else if (entry.npc_id) {
      const npc = npcs.find((n) => n.id === entry.npc_id);
      if (!npc) continue;
      const stats = combatStats(npc.stat_block, 10);
      for (let i = 0; i < entry.count; i++) {
        const displayName =
          entry.count > 1
            ? `${entry.custom_name || npc.name} ${i + 1}`
            : entry.custom_name || npc.name;
        combatants.push({
          instance_id: `n-${entry.id}-${i}`,
          type: "monster",
          name: displayName,
          faction_id: entry.faction_id,
          initiative: null,
          ...stats,
          conditions: [],
          curses: [],
          death_saves: { successes: 0, failures: 0 },
          npc_id: npc.id,
          def_id: entry.id,
          reveal_state: "hidden",
          portrait_url: npc.portrait_url ?? null,
          portrait_focal_point: npc.portrait_focal_point ?? null,
          token_url: resolveTokenArt(npc)?.tokenUrl,
          position: entry.starting_positions?.[i] ?? null,
          size: npc.size,
          footprint: sizeToFootprint(npc.size),
        });
      }
    }
  }

  return combatants;
}

/**
 * Legendary-action caps for the combatants whose stat block declares any.
 * 3 per 5e RAW; if a stat block ever declares `legendary_action_uses` we'd read
 * that instead, but the hard default keeps things simple until it does.
 */
export function legendaryActionCaps(
  combatants: RunCombatant[],
  monsters: Pick<Monster, "id" | "stat_block">[],
): Record<string, number> {
  const caps: Record<string, number> = {};
  for (const c of combatants) {
    if (!c.monster_id) continue;
    const monster = monsters.find((m) => m.id === c.monster_id);
    if (monster?.stat_block?.legendary_actions?.length) {
      caps[c.instance_id] = 3;
    }
  }
  return caps;
}
