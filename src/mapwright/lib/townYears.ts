/*
 * The year on the map (#1456, decision 5). Population is today's size; the Year control looks back along how the
 * town grew. The generator already draws any earlier size of the same town, so this only says which size and
 * whether the decline had begun.
 */
import { townShare } from "@/mapwright/lib/ink/decline";
import { bandOf, clamp } from "@/mapwright/lib/town/params";
import type { Decline, DeclineCause } from "@/mapwright/public/ink";
import type { TownBand } from "@/mapwright/public/town";

export const GROWTHS = ["steady", "early", "late"] as const;
export type Growth = (typeof GROWTHS)[number];

/** How long ago a place of each size was founded, when nothing says. */
const FOUNDED_AGO: Record<TownBand, number> = { hamlet: 40, village: 90, town: 200, city: 400 };
const DECLINING_FOR = 20;
/** A calendar with fewer years than this behind today cannot hold a history, so the years are counted back from today. */
const HISTORY_YEARS = 100;

export const youngCalendar = (today: number): boolean => today >= 1 && today - 1 < HISTORY_YEARS;

/** How a young calendar says a year: never as a number of its own, which would be zero or below. */
export const agoSaid = (years: number): string => (years === 1 ? "1 year ago" : `${years.toLocaleString("en-US")} years ago`);
/** The farthest year the recipe's reader keeps, either way (`public/placeRecipe.ts`; held equal by its test). */
export const MAX_YEAR = 1_000_000;
/** The first houses: the slider never reaches an empty map. */
const FOUNDING_SOULS = 60;

/** The share of the way from the first houses to full size, at a share `x` of the years. */
const GROWN: Record<Growth, (x: number) => number> = {
  steady: (x) => x,
  early: (x) => x * (2 - x),
  late: (x) => x * x,
};

export interface Timeline {
  today: number;
  founded: number;
  /**
   * Where the founding year came from; "first" is a proposal held at the calendar's year 1, "young" one in a calendar
   * too young to hold it, where years are said as "years ago".
   */
  source: "chosen" | "atlas" | "proposed" | "first" | "young";
  growth: Growth;
  /** The year the decline began; it only means something while the place declines. */
  since: number;
}

export interface TimelineInput {
  today: number;
  /** The place's `era_start`. */
  eraStart: number | null;
  /** Today's population. */
  peak: number;
  founded?: number;
  growth?: Growth;
  declineSince?: number;
}

export function timelineOf(of: TimelineInput): Timeline {
  // An era_start is unbounded in the Atlas; the slider is not, so a year of two billion cannot make a slider of two billion.
  const told = of.founded ?? of.eraStart;
  const said = told === null ? null : clamp(told, -MAX_YEAR, MAX_YEAR);
  const proposed = of.today - FOUNDED_AGO[bandOf(of.peak)];
  const young = said === null && youngCalendar(of.today);
  // No calendar says it has years before 1; one already dated earlier does.
  const first = !young && said === null && of.today >= 1 && proposed < 1;
  const founded = Math.min(of.today, said ?? (first ? 1 : proposed));
  return {
    today: of.today,
    founded,
    source: of.founded !== undefined ? "chosen" : of.eraStart !== null ? "atlas" : young ? "young" : first ? "first" : "proposed",
    growth: of.growth ?? "steady",
    since: clamp(of.declineSince ?? of.today - DECLINING_FOR, founded, of.today),
  };
}

export interface Moment {
  population: number;
  decline: Decline;
  /** Why it fell; present only while the place stands fallen in that year. */
  cause?: DeclineCause;
}

/** The town as it stood in `year`; null for today. A declining town stops growing the year its decline begins. */
export function momentAt(year: number | null, line: Timeline, peak: number, decline: Decline, cause?: DeclineCause): Moment | null {
  if (year === null || year >= line.today) return null;
  const full = decline === "none" ? line.today : line.since;
  const before = decline !== "none" && year < line.since;
  const stands = before ? "none" : decline;
  const why = stands === "none" || !cause ? {} : { cause };
  if (year >= full || full <= line.founded) return { population: peak, decline: stands, ...why };
  const share = GROWN[line.growth](Math.max(0, (year - line.founded) / (full - line.founded)));
  const first = Math.min(peak, FOUNDING_SOULS);
  return { population: Math.round(first + (peak - first) * share), decline: stands, ...why };
}

/**
 * The souls a title plate and the Year readout both say, from the souls the drawing houses: fewer the further the
 * place has fallen. The plate prints the number only while it wanes; a ruin's plate says what stands.
 */
export function soulsSaid(housed: number, decline: Decline, cause?: DeclineCause): number {
  if (decline === "none") return housed;
  const left = Math.round(housed * (1 - townShare(decline, cause)));
  return left >= 100 ? Math.round(left / 10) * 10 : left;
}
