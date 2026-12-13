/** What a DM is asked before initiative is rolled again, by the runner and by Look up (#1437), which names the fight:
 *  it asks from any page. */
export function rerollInitiativeConfirm(fight?: string) {
  return {
    message:
      "Grimoire rolls for everyone in the fight, heroes included, and replaces the numbers players typed or rolled. If someone has not had a turn this round, the current turn ends and the highest of them goes next; otherwise the turn stays where it is.",
    options: { title: fight ? `Roll initiative again for ${fight}?` : "Roll initiative again?", confirmLabel: "Roll again", danger: false },
  };
}
