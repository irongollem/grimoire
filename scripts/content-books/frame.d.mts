/** Types for scripts/content-books/frame.mjs, a plain Node script (no build step) that its tests import. */
export interface Book { key: string; title: string; publisher: string; copyright: string; sortOrder: number }
export interface DraftFile { file: string; text: string }
export interface BookSpec<Row> {
  book: Book;
  idPrefix: string;
  table: string;
  parse: (text: string, file: string, id: string) => Row;
  upsertSql: (row: Row) => string;
  afterUpsertSql?: (ids: string[]) => string;
  beforePruneSql?: (removed: string) => string;
}
export const GENERATED_MARKER: string;
export class DraftError extends Error {
  constructor(file: string, line: number, message: string);
}
export function escapeSql(text: string): string;
export function sqlLiteral(text: string): string;
export function sqlTextArray(items: string[]): string;
export function stableId(prefix: string, file: string): string;
export function bookRowSql(book: Book): string;
export function buildBookSql<Row>(spec: BookSpec<Row>, files: DraftFile[]): string;
export function readDrafts(dir: string, skip?: string[]): DraftFile[];
export function migrationText(tool: string, sql: string): string;
export function findMigration(dir: string, suffix: string): string;
export function rewriteMigration(path: string, tool: string, sql: string): string;
export function newMigration(name: string, tool: string, sql: string, cwd?: string): string;
export function runCli(cli: {
  argv: string[]; tool: string; defaultDir: string; migrationDir: string; migrationSuffix: string; newName: string; build: (dir: string) => string;
}): void;
