import type { PartyMember } from "@/types/party.types";
import { classLabel } from "@/lib/party/classLabel";
import type { CharacterClass } from "@/types/multiclass.types";

type DisguiseFields = Pick<
  PartyMember,
  "disguise_species_id" | "disguise_race" | "disguise_subrace"
>;

/** True when a disguise species is currently active. */
export function isInDisguise(member: DisguiseFields): boolean {
  return !!member.disguise_species_id;
}

function shouldSeeDisguise(
  member: Pick<PartyMember, "id"> & DisguiseFields,
  viewerMemberId: string | null,
  viewerIsDm = false,
): boolean {
  if (!isInDisguise(member)) return false;
  // DM (not when playing a character) and the shapeshifter themselves see the true form.
  if (viewerIsDm) return false;
  if (viewerMemberId === member.id) return false;
  return true;
}

/** The species ID whose full entry should be loaded and displayed to this viewer. */
export function getDisplaySpeciesId(
  member: Pick<PartyMember, "id" | "species_id"> & DisguiseFields,
  viewerMemberId: string | null,
  viewerIsDm = false,
): string | null {
  return shouldSeeDisguise(member, viewerMemberId, viewerIsDm)
    ? member.disguise_species_id
    : member.species_id;
}

/** The race label (name string) for the party card / lightbox header. */
export function getDisplayRace(
  member: Pick<PartyMember, "id"> & DisguiseFields,
  speciesName: string | null,
  viewerMemberId: string | null,
  viewerIsDm = false,
): string | null {
  return shouldSeeDisguise(member, viewerMemberId, viewerIsDm) ? member.disguise_race : speciesName;
}

export function getDisplaySubrace(
  member: Pick<PartyMember, "id" | "subrace"> & DisguiseFields,
  viewerMemberId: string | null,
  viewerIsDm = false,
): string | null {
  return shouldSeeDisguise(member, viewerMemberId, viewerIsDm)
    ? (member.disguise_subrace ?? null)
    : (member.subrace ?? null);
}

/**
 * One-line character summary and total level for sheet headers and the Hearth
 * card: `line` is "Wood Elf · Ranger (Hunter)" (missing parts drop out;
 * several classes read "Fighter 4 / Wizard 3") and
 * `level` is the character's level (`member.level`: its class rows plus its
 * unspent levels), passed through so the header and the card read one value.
 */
export function characterSummary(input: {
  speciesName: string | null;
  subrace: string | null;
  classes: readonly CharacterClass[] | null | undefined;
  level: number;
}): { level: number; line: string } {
  const classes = input.classes ?? [];
  return {
    level: input.level,
    line: [input.speciesName, input.subrace, classLabel(classes, { subclass: true })].filter(Boolean).join(" · "),
  };
}
