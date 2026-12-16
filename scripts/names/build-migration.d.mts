/** Types for scripts/names/build-migration.mjs, a plain Node script (no build step) that its tests import. */
export { DraftError, escapeSql } from "../content-books/frame.mjs";
export interface DraftPart { text: string; concept: string }
export interface DraftCulture {
  id: string;
  name: string;
  species: string[];
  biomes: string;
  eras: string;
  patterns: string[];
  starts: DraftPart[];
  ends: DraftPart[];
}
export const DEFAULT_DRAFTS: string;
export const SOURCE: string;
export const ID_PREFIX: string;
export const BOOK: { key: string; title: string; publisher: string; copyright: string; sortOrder: number };
export const SPECIES_CULTURES: [string, string][];
export function cultureId(file: string): string;
export function parseCulture(markdown: string, file: string): DraftCulture;
export function describeCulture(culture: DraftCulture): string;
export function cultureEntries(culture: DraftCulture): {
  label: string; slot: "start" | "end"; concept: string; weight: number; min: number; max: number;
}[];
export function cultureSql(culture: DraftCulture): string;
export function pruneSql(removed: string): string;
export function buildSql(files: { file: string; text: string }[]): string;
export function readDrafts(dir: string): { file: string; text: string }[];
