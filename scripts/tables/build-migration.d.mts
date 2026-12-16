/** Types for scripts/tables/build-migration.mjs, a plain Node script (no build step) that its tests import. */
export { DraftError, escapeSql } from "../content-books/frame.mjs";
export interface DraftTableEntry {
  label: string;
  min: number;
  max: number;
  weight?: number;
  ref?: { kind: "monster"; id: string };
  /** The `library_items.conceptual_key`s a shop kind stocks, in draft order. */
  stock?: string[];
}
export interface DraftTable {
  id: string;
  name: string;
  description: string;
  group: string;
  dice: string | null;
  entries: DraftTableEntry[];
}
export const DEFAULT_DRAFTS: string;
export const SOURCE: string;
export const ID_PREFIX: string;
export const BOOK: { key: string; title: string; publisher: string; copyright: string; sortOrder: number };
export function tableId(file: string): string;
export function tableGroup(file: string): string;
export function parseTable(markdown: string, file: string, links?: { items: Map<string, string>; based: Set<string> }): DraftTable;
export function tableSql(table: DraftTable): string;
export function pruneSql(removed: string): string;
export function buildSql(files: { file: string; text: string }[]): string;
export function readDrafts(dir: string): { file: string; text: string }[];
