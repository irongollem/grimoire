/**
 * A fighting profile for a person with no stat block (#1021; maintainer, 3 Dec 2026: "When someone has no statblock
 * hand them a default 'human' profile that fits and if they have none it becomes commoner").
 *
 * A fight is played by the rules, and the rules play a creature from its stat block, so someone without one could not
 * be fought at all: start_fight refused them and the narrator fell back to an Athletics check for a mace swing. Now
 * each such person is matched to one of the SRD's people (the roles below, in the campaign's edition) by what their
 * record says they are, and the library's stat block for that role becomes their own when the turn is kept. A
 * person whose record says nothing about them, or whom no role fits well enough, is a Commoner. A creature that is
 * not a person (a campaign monster with no stat block) is still refused: it has no "human profile" to take.
 *
 * Pure except for the injected judge, which fails open to Commoner.
 */

import { choiceOf, type ChoiceQuestion, type JudgeRequest, type JudgeResult } from "../typesafe.ts";

/** One of the SRD's people, by its name in each edition's library (`library_monsters`, sources srd-2014 / srd-2024). */
export interface Role {
  key: string;
  /** When this fits, for the judge. */
  fits: string;
  name2014: string;
  name2024: string;
}

// The 2024 SRD renamed two (Thug is Tough, Acolyte is Priest Acolyte) and has no Veteran; Warrior Infantry is its
// trained foot soldier.
export const ROLES: readonly Role[] = [
  { key: "commoner", fits: "an ordinary person with no training to fight: a shopkeeper, servant, farmer, labourer, apprentice, artisan, child, beggar, musician", name2014: "Commoner", name2024: "Commoner" },
  { key: "noble", fits: "a courtier, aristocrat, wealthy merchant or official with a little fencing", name2014: "Noble", name2024: "Noble" },
  { key: "acolyte", fits: "a novice or junior servant of a temple with a little divine magic", name2014: "Acolyte", name2024: "Priest Acolyte" },
  { key: "priest", fits: "an ordained priest, cleric or temple leader", name2014: "Priest", name2024: "Priest" },
  { key: "guard", fits: "a watchman, sentry, militia member or soldier on duty", name2014: "Guard", name2024: "Guard" },
  { key: "thug", fits: "a brawler, enforcer, bouncer or street tough", name2014: "Thug", name2024: "Tough" },
  { key: "bandit", fits: "a robber, raider, highwayman, smuggler, pirate or petty criminal with a blade", name2014: "Bandit", name2024: "Bandit" },
  { key: "bandit_captain", fits: "the leader of bandits, raiders or pirates", name2014: "Bandit Captain", name2024: "Bandit Captain" },
  { key: "scout", fits: "a hunter, ranger, tracker or woodsman with a bow", name2014: "Scout", name2024: "Scout" },
  { key: "spy", fits: "a thief, cutpurse, burglar, informant or secret agent", name2014: "Spy", name2024: "Spy" },
  { key: "veteran", fits: "a seasoned soldier, mercenary or sellsword", name2014: "Veteran", name2024: "Warrior Infantry" },
  { key: "knight", fits: "an armoured knight or sworn champion", name2014: "Knight", name2024: "Knight" },
  { key: "cultist", fits: "a member of a sinister cult", name2014: "Cultist", name2024: "Cultist" },
  { key: "mage", fits: "a trained wizard, sorcerer or arcane scholar", name2014: "Mage", name2024: "Mage" },
  { key: "druid", fits: "a druid or nature priest", name2014: "Druid", name2024: "Druid" },
  { key: "berserker", fits: "a raging warrior from a wild people", name2014: "Berserker", name2024: "Berserker" },
  { key: "gladiator", fits: "an arena fighter or champion brawler", name2014: "Gladiator", name2024: "Gladiator" },
  { key: "assassin", fits: "a professional killer", name2014: "Assassin", name2024: "Assassin" },
];

export const FALLBACK_ROLE = "commoner";

/**
 * How sure the judge must be of a role for it to be taken; below it the person is a Commoner. Measured on 3 Dec 2026
 * (jev-latest) on 14 invented people: the 11 with a clear role (a goblin raider, an apprentice, a watch captain, a cult
 * leader, a countess, a court wizard, a pickpocket, a retired mercenary, a temple novice, a busker, a six-year-old)
 * all got it, at 0.68 to 1.00; two vague ones (a scarred silent man with an axe, "a figure in the corner") got
 * Berserker at 0.62 and Commoner at 0.60. The line sits under every right answer.
 */
export const ROLE_MIN = 0.4;

/** How long a fight's start waits on the choice; slower, everyone asked is a Commoner. Paid once per fight started. */
export const PROFILE_JUDGE_LIMIT_MS = 3_000;

/** A person who must fight and has no stat block: what their record says they are. */
export interface StatlessPerson {
  id: string;
  name: string;
  occupation: string | null;
  /** The record's description, as plain text; "" when there is none. */
  about: string;
}

const ABOUT_MAX = 400;

/** True when the record says nothing about who the person is: nothing to match, so they are a Commoner unasked. */
export function saysNothing(person: StatlessPerson): boolean {
  return (person.occupation ?? "").trim() === "" && person.about.trim() === "";
}

function question(i: number): ChoiceQuestion {
  return {
    type: "choice",
    instructions: `\`people[${i}]\` is a person in a tabletop roleplaying game who is about to fight. From what their record says they are, which of these fits them best as a fighter?`,
    criteria: Object.fromEntries(ROLES.map((r) => [r.key, r.fits])),
  };
}

/** One choice per person whose record says something; null when nobody's does. */
export function roleRequest(people: readonly StatlessPerson[]): JudgeRequest | null {
  const asked = people.filter((p) => !saysNothing(p));
  if (asked.length === 0) return null;
  return {
    state: {
      people: asked.map((p) => ({ name: p.name, occupation: p.occupation ?? "", about: p.about.slice(0, ABOUT_MAX) })),
    },
    questions: Object.fromEntries(asked.map((_, i) => [`role${i}`, question(i)])),
  };
}

/** Each person's role key, in order: the judge's choice when known and sure enough, else Commoner. */
export function rolesFrom(people: readonly StatlessPerson[], result: JudgeResult | null): string[] {
  let asked = 0;
  return people.map((p) => {
    if (saysNothing(p)) return FALLBACK_ROLE;
    const answer = result === null ? null : choiceOf(result, `role${asked}`);
    asked++;
    if (answer === null || answer.confidence < ROLE_MIN) return FALLBACK_ROLE;
    return ROLES.some((r) => r.key === answer.choice) ? answer.choice : FALLBACK_ROLE;
  });
}

/** The library name of a role in an edition; an unknown key is a Commoner. */
export function roleName(key: string, edition: "2014" | "2024"): string {
  const role = ROLES.find((r) => r.key === key) ?? ROLES.find((r) => r.key === FALLBACK_ROLE)!;
  return edition === "2024" ? role.name2024 : role.name2014;
}

/**
 * Chooses a role for each person. Fails open: no judge, a throw (logged without the record's text) or an answer
 * slower than `limitMs` makes everyone asked a Commoner.
 */
export async function chooseRoles(input: {
  people: readonly StatlessPerson[];
  judge: ((request: JudgeRequest) => Promise<JudgeResult>) | null;
  limitMs: number;
}): Promise<string[]> {
  const request = roleRequest(input.people);
  if (request === null || input.judge === null) return rolesFrom(input.people, null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), input.limitMs);
  });
  const asked = input.judge(request).catch((error: unknown) => {
    console.warn("agent-turn: choosing a fighting profile failed; everyone asked fights as a Commoner.", error);
    return null;
  });
  try {
    return rolesFrom(input.people, await Promise.race([asked, slow]));
  } finally {
    clearTimeout(timer);
  }
}
