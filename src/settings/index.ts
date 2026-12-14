/**
 * Settings registry: the light, eager half of every built-in campaign setting
 * (id, label, calendar). It is small enough to ship in the boot graph, which
 * the calendar store, the campaign switcher and every picker read synchronously.
 *
 * The heavy half (locations, factions, heroes, pantheons, deities, the default
 * AI prompt) is about 300 kB of seed text in `src/settings/<id>.ts`. It lives in
 * `./content`, one lazily fetched chunk per setting, and must never be imported
 * from here: a static import of any content module would put all nine back into
 * the first paint, which is the regression this split exists to prevent.
 */

import type { CalendarAdapter } from "../types/calendar.types.ts";
import { calendarDefToAdapter, createDefaultCustomCalendarDef } from "./types.ts";
import type { SettingCalendarDef, SettingMeta } from "./types.ts";
import { FAERUN_CALENDAR } from "./faerun.calendar.ts";
import { EBERRON_CALENDAR } from "./eberron.calendar.ts";
import { GREYHAWK_CALENDAR } from "./greyhawk.calendar.ts";
import { DRAGONLANCE_CALENDAR } from "./dragonlance.calendar.ts";
import { RAVENLOFT_CALENDAR } from "./ravenloft.calendar.ts";
import { PLANESCAPE_CALENDAR } from "./planescape.calendar.ts";
import { SPELLJAMMER_CALENDAR } from "./spelljammer.calendar.ts";
import { DARKSUN_CALENDAR } from "./darksun.calendar.ts";
import { MYSTARA_CALENDAR } from "./mystara.calendar.ts";
// Gregorian remains a standalone adapter (it's a real-world calendar, not a D&D setting).
import { gregorianAdapter } from "./gregorian.calendar.ts";

// ── Registry ─────────────────────────────────────────────────────────────────

const SETTING_METAS: readonly SettingMeta[] = [
  { id: "faerun",      label: "Forgotten Realms", calendar: FAERUN_CALENDAR },
  { id: "eberron",     label: "Eberron",          calendar: EBERRON_CALENDAR },
  { id: "greyhawk",    label: "Greyhawk",         calendar: GREYHAWK_CALENDAR },
  { id: "dragonlance", label: "Dragonlance",      calendar: DRAGONLANCE_CALENDAR },
  { id: "ravenloft",   label: "Ravenloft",        calendar: RAVENLOFT_CALENDAR },
  { id: "planescape",  label: "Planescape",       calendar: PLANESCAPE_CALENDAR },
  { id: "spelljammer", label: "Spelljammer",      calendar: SPELLJAMMER_CALENDAR },
  { id: "darksun",     label: "Dark Sun",         calendar: DARKSUN_CALENDAR },
  { id: "mystara",     label: "Mystara",          calendar: MYSTARA_CALENDAR },
];

const SETTING_METAS_BY_ID = new Map(SETTING_METAS.map((s) => [s.id, s]));

/** List every built-in setting's light metadata. */
export function listSettings(): readonly SettingMeta[] {
  return SETTING_METAS;
}

/** Get a setting's light metadata by ID, or undefined if it is not a built-in. */
export function getSetting(id: string): SettingMeta | undefined {
  return SETTING_METAS_BY_ID.get(id);
}

// ── Calendar adapter helpers ──────────────────────────────────────────────────

/** Registry of CalendarAdapters keyed by adapter ID — derived from settings + gregorian. */
export const CALENDAR_REGISTRY: Record<string, CalendarAdapter> = Object.fromEntries([
  ...SETTING_METAS.map((s) => [s.id, calendarDefToAdapter(s.id, s.calendar)]),
  ["gregorian", gregorianAdapter],
]);

/** The calendar of a campaign that has not chosen one: twelve 30-day months, no leap years.
 *  Deliberately not in CALENDAR_REGISTRY (that list is what a DM can pick and what the DB mirrors). */
const BLANK_CALENDAR: CalendarAdapter = calendarDefToAdapter("blank", createDefaultCustomCalendarDef());

/** Whether `adapter` is the blank calendar, i.e. the campaign has not chosen one. */
export function isBlankCalendar(adapter: Pick<CalendarAdapter, "id">): boolean {
  return adapter.id === BLANK_CALENDAR.id;
}

/** Get a CalendarAdapter by ID. A missing, null or unknown id (or 'custom' without a
 *  definition) is the blank calendar, never a built-in setting's.
 *  Pass a `customDef` to resolve id === 'custom' to a runtime adapter built from that JSON. */
export function getCalendarAdapter(id: string | null | undefined, customDef?: SettingCalendarDef | null): CalendarAdapter {
  if (id === "custom" && customDef) {
    return calendarDefToAdapter("custom", customDef);
  }
  if (id && Object.hasOwn(CALENDAR_REGISTRY, id)) return CALENDAR_REGISTRY[id]!;
  return BLANK_CALENDAR;
}

/** List all available CalendarAdapters. */
export function listCalendarAdapters(): CalendarAdapter[] {
  return Object.values(CALENDAR_REGISTRY);
}

// ── DND_SETTINGS list (for pickers / dropdowns) ───────────────────────────────

/** Canonical list of settings for UI pickers. Includes freeform entries. */
export const DND_SETTINGS = [
  ...SETTING_METAS.map((s) => ({ value: s.id, label: s.label })),
  { value: "homebrew", label: "Homebrew" },
  { value: "other",    label: "Other"    },
] as const;

/** The setting a new Hall of Heroes entry starts under: the campaign's own setting pack,
 *  else "homebrew" (no calendar chosen, Gregorian, custom, unknown). Never Faerûn by default. */
export function heroSettingFor(calendarId: string | null | undefined): DndSettingValue {
  return calendarId && SETTING_METAS_BY_ID.has(calendarId) ? (calendarId as DndSettingValue) : "homebrew";
}

export type DndSettingValue = (typeof DND_SETTINGS)[number]["value"];

export type { SettingMeta, SettingCalendarDef } from "./types.ts";
export { calendarDefToAdapter, createDefaultCustomCalendarDef } from "./types.ts";
