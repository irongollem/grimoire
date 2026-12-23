/*
 * Names for what a land holds: rivers, ranges, woods, seas and the land itself, and the stems that settlements and
 * realms are made from. Every name is a function of (seed, kind, position): asking again, or asking in another
 * order, gives the same name; a clash with a name already taken is settled by drawing again from the same place.
 */
import { randInt, stage, type StageKey } from "@/mapwright/lib/hash";
import type { Seed } from "@/mapwright/public/types";

/** Stems of a settlement or a realm's name, the canvas's own. */
export const STEMS = [
  "Har", "Wend", "Ash", "Mar", "Oak", "Thorn", "Black", "Grey", "Hol", "Wyn", "Esk", "Cald", "Fen", "Rook", "Stan", "Elm",
  "Dun", "Sel", "Tor", "Brack", "Low", "Whit", "Corv", "Ald",
] as const;
export const ENDINGS = [
  "row", "ford", "wick", "ham", "bury", "combe", "stead", "holt", "well", "den", "by", "thorpe", "ley", "ton", "gate", "cross",
] as const;
/** The endings of a harbour town. */
export const PORT_ENDINGS = ["mouth", "haven", "port", "quay", "ness"] as const;
/** Realm names are a title and a stem and an ending: "Kingdom of Marmark". */
export const REALM_STYLES = [
  ["Kingdom of ", "mark"],
  ["The March of ", "en"],
  ["Duchy of ", "wald"],
  ["The Free ", "shire"],
] as const;

const RIVER_NAMES = ["Wend", "Esk", "Lyre", "Tarn", "Ouse", "Mole", "Calder", "Sable", "Yar", "Brue", "Tyne", "Avon", "Wey", "Isca"] as const;
const RIVER_ENDINGS = ["wen", "ouse", "burn", "beck", "water", "ey", "dale", "wash"] as const;
const PEAK_ENDINGS = ["fells", " Peaks", "horns", " Teeth"] as const;
const RANGE_ENDINGS = [" Mountains", " Range", "downs", " Heights"] as const;
const WOOD_ENDINGS = ["wood", "weald", " Forest", "holt"] as const;
const DESERT_ENDINGS = [" Waste", " Sands", " Dunes", " Barrens"] as const;
const LAND_ENDINGS = ["land", "mere", "ia", "mark"] as const;

const ST = {
  river: stage("land.name.river"),
  peak: stage("land.name.peak"),
  range: stage("land.name.range"),
  wood: stage("land.name.wood"),
  sea: stage("land.name.sea"),
  desert: stage("land.name.desert"),
  land: stage("land.name.land"),
  place: stage("land.name.place"),
  realm: stage("land.name.realm"),
  lake: stage("land.name.lake"),
  fort: stage("land.name.fort"),
};

function pick<T>(list: readonly T[], seed: Seed, st: StageKey, x: number, y: number, extra: number): T {
  return list[randInt(seed, st, x, y, list.length, extra)];
}

/**
 * The first name of `make` not yet in `taken`, drawing again from the same place until one is free. The draw is
 * the number `make` is given; the positions it keys on are integers, the lattice cell the thing sits on.
 */
export function freshName(
  taken: Set<string>,
  make: (draw: number) => string,
  fallback: string,
): string {
  for (let draw = 0; draw < 24; draw++) {
    const name = make(draw);
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  // Out of draws: the fallback, numbered until it is free, so that no two things ever share a name.
  let name = fallback;
  for (let n = 2; taken.has(name); n++) name = `${fallback} ${n}`;
  taken.add(name);
  return name;
}

export function landName(seed: Seed): string {
  return pick(STEMS, seed, ST.land, 9, 9, 0) + pick(LAND_ENDINGS, seed, ST.land, 9, 8, 0);
}

/** A large lake: "Ashford Water", "Loch Fenwell", "Greymere". */
export function lakeName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => {
      const stem = pick(STEMS, seed, ST.lake, x, y, draw);
      const whole = stem + pick(ENDINGS, seed, ST.lake, x, y, 100 + draw);
      return [`${whole} Water`, `Loch ${whole}`, `${stem}mere`, `${stem} Mere`][randInt(seed, ST.lake, x, y, 4, 200 + draw)];
    },
    "The Still Water",
  );
}

export function riverName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) =>
      draw < 12
        ? pick(RIVER_NAMES, seed, ST.river, x, y, draw)
        : pick(STEMS, seed, ST.river, x, y, 100 + draw) + pick(RIVER_ENDINGS, seed, ST.river, x, y, 200 + draw),
    "The Nameless",
  );
}

export function peakName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => `The ${pick(STEMS, seed, ST.peak, x, y, draw)}${pick(PEAK_ENDINGS, seed, ST.peak, x, y, 100 + draw)}`,
    "The Nameless Peak",
  );
}

export function rangeName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => `The ${pick(STEMS, seed, ST.range, x, y, draw)}${pick(RANGE_ENDINGS, seed, ST.range, x, y, 100 + draw)}`,
    "The Nameless Range",
  );
}

export function woodName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => `${pick(STEMS, seed, ST.wood, x, y, draw)}${pick(WOOD_ENDINGS, seed, ST.wood, x, y, 100 + draw)}`,
    "The Nameless Wood",
  );
}

export function desertName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => `The ${pick(STEMS, seed, ST.desert, x, y, draw)}${pick(DESERT_ENDINGS, seed, ST.desert, x, y, 100 + draw)}`,
    "The Nameless Waste",
  );
}

export function seaName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => {
      const stem = pick(STEMS, seed, ST.sea, x, y, draw);
      const form = randInt(seed, ST.sea, x, y, 3, 100 + draw);
      return form === 0 ? `The ${stem} Sea` : form === 1 ? `${stem} Sound` : `The ${stem} Deeps`;
    },
    "The Nameless Sea",
  );
}

/** A settlement's name: a stem and an ending, a harbour's ending when it stands on the coast. */
export function placeName(seed: Seed, x: number, y: number, harbour: boolean, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => {
      const port = harbour && randInt(seed, ST.place, x, y, 10, 300 + draw) < 6;
      return (
        pick(STEMS, seed, ST.place, x, y, draw) +
        (port ? pick(PORT_ENDINGS, seed, ST.place, x, y, 100 + draw) : pick(ENDINGS, seed, ST.place, x, y, 200 + draw))
      );
    },
    "Nameless",
  );
}

/** A realm's name: the title and ending are the land's, the stem is the realm's own. */
export function realmName(seed: Seed, index: number, taken: Set<string>): string {
  const first = randInt(seed, ST.realm, 0, 1, REALM_STYLES.length, 0);
  return freshName(
    taken,
    (draw) => {
      const [title, ending] = REALM_STYLES[(first + index) % REALM_STYLES.length];
      return `${title}${pick(STEMS, seed, ST.realm, index, 2, draw)}${ending}`;
    },
    "The Realm",
  );
}

/** A border fort: "Fort Ashford", "Harwick Watch", "Fenholt Keep". */
export function fortName(seed: Seed, x: number, y: number, taken: Set<string>): string {
  return freshName(
    taken,
    (draw) => {
      const whole = pick(STEMS, seed, ST.fort, x, y, draw) + pick(ENDINGS, seed, ST.fort, x, y, 100 + draw);
      return [`Fort ${whole}`, `${whole} Watch`, `${whole} Keep`][randInt(seed, ST.fort, x, y, 3, 200 + draw)];
    },
    "The Old Fort",
  );
}
