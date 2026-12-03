/**
 * Names Grimoire's own words must never use (#1296): other publishers' books and the named characters and places in
 * them. A common option name ("Fey Touched") is fine; "Tasha's", a named wizard or a Forgotten Realms place is not.
 * Read by the Grimoire Options content tests and by the optional rules registry's test.
 */
export const OTHERS_NAMES =
  /tasha|xanathar|mordenkainen|bigby|melf|tenser|otiluke|leomund|evard|iggwilv|forgotten realms|faer[uû]n|eberron|ravnica|wizards of the coast|\bwotc\b|\btcoe\b|\btce\b|\bxgte\b|cauldron of everything|guide to everything/i;
