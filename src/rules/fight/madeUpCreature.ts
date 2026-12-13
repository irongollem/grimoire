/**
 * A creature the DM makes up mid-fight (#1437): a name, a challenge rating, AC, hit points and one attack, with no
 * bestiary row behind it. Its stat block travels on the combatant (`RunCombatant.stat_block`), and the same block is
 * what gets saved if the DM keeps it in the campaign's own bestiary. Pure, and read by edge functions, so imports are
 * relative.
 */
import { hitPointsToMax } from "../../lib/dice/dice.ts";
import type { RunCombatant } from "../../types/encounter.types.ts";
import type { DamageType } from "../../types/damage.types.ts";
import type { Monster, MonsterInsert, MonsterStatBlock } from "../../types/monster.types.ts";
import type { RulesetKey } from "../../types/ruleset.types.ts";
import { emptyDefenses } from "../../types/statBlock.types.ts";
import { parseActionProse } from "../statBlock/parseAction.ts";

export interface MadeUpDraft {
  name: string;
  cr: string;
  ac: number;
  hp: number;
  attack: { name: string; toHit: number; damage: string; damageType: DamageType };
}

/**
 * APP CONVENTION: what a creature of each challenge rating typically looks like in the published bestiaries, rounded,
 * with all of a turn's damage in one attack. Not the DMG's "Monster Statistics by Challenge Rating" table, whose hit
 * points are the defensive-rating bands a designer balances against rather than what printed monsters have.
 * Columns: CR, AC, HP, to hit, damage.
 */
const TYPICAL: ReadonlyArray<readonly [string, number, number, number, string]> = [
  ["0", 12, 4, 2, "1d4"],
  ["1/8", 12, 9, 3, "1d6+1"],
  ["1/4", 13, 15, 4, "1d6+2"],
  ["1/2", 13, 22, 4, "1d10+2"],
  ["1", 13, 30, 4, "2d6+2"],
  ["2", 14, 45, 4, "2d8+3"],
  ["3", 14, 60, 5, "3d8+3"],
  ["4", 14, 75, 5, "4d8+4"],
  ["5", 15, 95, 6, "5d8+4"],
  ["6", 15, 110, 6, "6d8+4"],
  ["7", 15, 125, 7, "7d8+4"],
  ["8", 16, 135, 7, "7d10+4"],
  ["9", 16, 150, 7, "8d10+4"],
  ["10", 17, 165, 8, "9d10+5"],
  ["11", 17, 180, 8, "10d10+5"],
  ["12", 17, 190, 8, "11d10+5"],
  ["13", 18, 200, 9, "11d12+5"],
  ["14", 18, 215, 9, "12d12+5"],
  ["15", 18, 230, 9, "13d12+5"],
  ["16", 18, 245, 10, "14d12+5"],
  ["17", 19, 260, 11, "15d12+6"],
  ["18", 19, 275, 11, "16d12+6"],
  ["19", 19, 290, 12, "17d12+6"],
  ["20", 19, 310, 12, "18d12+7"],
  ["21", 19, 330, 13, "20d12+7"],
  ["22", 20, 350, 13, "22d12+8"],
  ["23", 20, 380, 14, "24d12+8"],
  ["24", 20, 420, 14, "26d12+9"],
  ["25", 20, 460, 15, "28d12+9"],
  ["26", 21, 500, 15, "30d12+9"],
  ["27", 21, 540, 16, "32d12+10"],
  ["28", 22, 580, 16, "34d12+10"],
  ["29", 22, 620, 17, "36d12+10"],
  ["30", 23, 660, 18, "38d12+10"],
];

export const MADE_UP_CRS: readonly string[] = TYPICAL.map(([cr]) => cr);

export function typicalForCr(cr: string): Omit<MadeUpDraft, "name"> {
  const row = TYPICAL.find(([key]) => key === cr);
  if (row === undefined) throw new Error(`Unknown challenge rating: ${cr}`);
  const [, ac, hp, toHit, damage] = row;
  return { cr, ac, hp, attack: { name: "Attack", toHit, damage, damageType: "slashing" } };
}

/** A starting draft read off an existing monster: its numbers and its first attack that deals damage. */
export function draftFromMonster(m: Pick<Monster, "name" | "stat_block">): MadeUpDraft {
  const block = m.stat_block;
  // A block whose CR is blank or odd still gives a draft; CR 1 is the stand-in the DM can change.
  const typical = typicalForCr(MADE_UP_CRS.includes(block.challenge_rating) ? block.challenge_rating : "1");
  const entry = block.actions?.find((a) => a.structured?.kind === "attack" && a.structured.attack?.hit.length);
  const attack = entry?.structured.attack;
  return {
    name: m.name,
    cr: typical.cr,
    ac: block.armor_class ?? typical.ac,
    hp: hitPointsToMax(block.hit_points, typical.hp),
    attack:
      entry && attack
        ? { name: entry.name, toHit: attack.bonus, damage: attack.hit[0].dice, damageType: attack.hit[0].type ?? typical.attack.damageType }
        : typical.attack,
  };
}

/** The attack written as a book writes it; its structure is read back from that prose, so the two cannot disagree. */
function attackEntry({ name, toHit, damage, damageType }: MadeUpDraft["attack"]) {
  const dice = damage.replace(/\s+/g, "");
  const amount = /^\d+$/.test(dice) ? dice : `${Math.floor(hitPointsToMax(dice, 0))} (${dice})`;
  const description = `Melee Weapon Attack: ${toHit < 0 ? "" : "+"}${toHit} to hit, reach 5 ft., one target. Hit: ${amount} ${damageType} damage.`;
  const structured = parseActionProse({ name, description }, { list: "actions", siblings: [name] });
  return { name, description, structured };
}

export function madeUpStatBlock(d: MadeUpDraft): MonsterStatBlock {
  return {
    armor_class: d.ac,
    hit_points: String(d.hp),
    speed: "30 ft.",
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
    challenge_rating: d.cr,
    defenses: emptyDefenses(),
    actions: [attackEntry(d.attack)],
  };
}

/** The row the campaign's own bestiary (`monsters`) takes when the DM keeps the creature. */
export function madeUpMonsterInsert(d: MadeUpDraft, campaignId: string, ruleset: RulesetKey): MonsterInsert {
  return {
    campaign_id: campaignId,
    ruleset,
    name: d.name,
    monster_type: "humanoid",
    size: "medium",
    alignment: "unaligned",
    habitat: null,
    source: null,
    tags: [],
    description: null,
    notes: null,
    image_url: null,
    cutout_url: null,
    portrait_focal_point: null,
    stat_block: madeUpStatBlock(d),
  };
}

/** A made-up creature in the shape of a monster, for the code that builds and reads combatants from one. Never saved. */
export function madeUpMonster(id: string, name: string, statBlock: MonsterStatBlock): Monster {
  return {
    id,
    user_id: "",
    campaign_id: null,
    name,
    monster_type: "humanoid",
    size: "medium",
    alignment: "unaligned",
    habitat: null,
    source: null,
    tags: [],
    notes: null,
    image_url: null,
    cutout_url: null,
    created_at: "",
    updated_at: "",
    stat_block: statBlock,
  };
}

/** The monster a combatant stands for: its bestiary row, or one made from the stat block it carries. */
export function monsterBehind(c: RunCombatant, monsters: readonly Monster[]): Monster | null {
  if (c.monster_id) return monsters.find((m) => m.id === c.monster_id) ?? null;
  return c.stat_block ? madeUpMonster(c.instance_id, c.name, c.stat_block) : null;
}
