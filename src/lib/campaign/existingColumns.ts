/**
 * The rows of an export file as today's tables take them: a key the table no longer has (a column dropped since the file was
 * written) is left out. PostgREST refuses a whole insert for one unknown key, so without this every dropped column broke every older
 * file that held it: `items.armor_class` broke each bundle with an item in it (30 Nov 2026), and before it the quest columns of #793
 * and #799. What a dropped column MEANT is carried by its own translation before this runs (`legacyItems`, `legacyClassMirror`,
 * `retiredSpeciesTraits`); this is the floor under them, not a replacement.
 */
type Row = Record<string, unknown>;

export async function onlyExistingColumns(table: string, rows: readonly Row[]): Promise<Row[]> {
  // Loaded when a file is imported, not with the page.
  const { TABLE_COLUMNS } = await import("./tableColumns.generated");
  const listed = TABLE_COLUMNS[table];
  if (listed === undefined) throw new Error(`There is no table "${table}" to import into.`);
  const columns = new Set(listed.split(" "));
  return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => columns.has(key))));
}
