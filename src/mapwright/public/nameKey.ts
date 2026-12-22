/*
 * When two names on a map are the same name (#1460): trimmed and case-blind. Upper then lower, because a caps face
 * letters "ß" as "SS", and the lettering is what is compared.
 */
import { MAX_TEXT } from "@/mapwright/public/lockShape";

export const nameKey = (name: string) => name.trim().toUpperCase().toLowerCase();

/** The names to leave off a drawing, as keys. */
export const nameKeys = (names: readonly string[] = []): ReadonlySet<string> => new Set(names.map(nameKey));

/** More names than any sheet letters; keeps a hand-edited recipe from growing without bound. */
const MAX_PRINTED = 2_000;

/** A recipe's `printed` list as stored. Absent stays absent: the picture was kept before its names were recorded. */
export function parsePrinted(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((name): name is string => typeof name === "string" && name.trim() !== "").slice(0, MAX_PRINTED).map((name) => name.slice(0, MAX_TEXT));
}
