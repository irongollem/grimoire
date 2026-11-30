/**
 * The record keys of a library species' trait rows (#911 wave 3a). A trait is a `class_features` row identified like
 * any official row, by (the species' book, a record key, the edition); the key is the species' own record key and the
 * trait's slug, and a subrace's traits hang under the subrace's slug as well. The migration that turned the traits
 * into rows named them this way, so a re-seed finds the rows it made instead of adding a second set. A name that
 * slugs like an earlier one (two traits called the same, two subraces) takes `_2`, `_3`.
 */

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/** `base`, or `base_2`, `base_3` … when an earlier key in `used` took it; the key is added to `used`. */
function uniqueKey(base: string, used: string[]): string {
  let key = base;
  for (let n = 2; used.includes(key); n++) key = `${base}_${n}`;
  used.push(key);
  return key;
}

function keysFor(prefix: string, names: readonly string[]): string[] {
  const used: string[] = [];
  return names.map((name) => uniqueKey(`${prefix}_${slug(name) || "trait"}`, used));
}

/** The record keys for a species' traits and each subrace's, in the order the names are given. */
export function libraryTraitKeys(
  speciesRecordKey: string,
  traitNames: readonly string[],
  subraces: readonly { name: string; traitNames: readonly string[] }[],
): { own: string[]; subraces: string[][] } {
  const usedSubraceSlugs: string[] = [];
  return {
    own: keysFor(speciesRecordKey, traitNames),
    subraces: subraces.map((sub) => {
      const subraceSlug = uniqueKey(slug(sub.name) || "subrace", usedSubraceSlugs);
      return keysFor(`${speciesRecordKey}_${subraceSlug}`, sub.traitNames);
    }),
  };
}
