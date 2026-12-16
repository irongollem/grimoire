/**
 * The name cultures a campaign can build from (#1449): a culture is a roll table with `name_patterns` set, so the
 * campaign's own tables and the switched-on books' tables are read through the Familiar's table reads, kept to the ones
 * that are cultures and mapped onto the engine's `NameCulture`. Read only where this is called (the Name card), never
 * at boot.
 */
import { computed } from "vue";
import { useFamiliarTables } from "@/composables/ask/useFamiliarTables";
import { useEnableSource } from "@/composables/library/useEnabledSources";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { PATTERN_SHAPES } from "@/lib/names/patterns";
import type { NameCulture, NamePart, NamePatternId } from "@/lib/names/types";
import type { LibraryRollTable, RollTable } from "@/types/rollTable.types";

/** The book that ships the cultures, and the title it is switched on under. */
export const NAMES_BOOK = { slug: "grimoire-names", title: "Grimoire Names" } as const;

const isPatternId = (value: string): value is NamePatternId => value in PATTERN_SHAPES;

/** A culture roll table as a `NameCulture`: null when it is not a culture. An entry with no slot or no text is no part. */
export function cultureFromTable(table: Pick<RollTable | LibraryRollTable, "id" | "name" | "name_patterns" | "entries">): NameCulture | null {
  if (table.name_patterns === null || table.name_patterns === undefined) return null;
  const parts: NamePart[] = [];
  for (const entry of table.entries) {
    const text = entry.label.trim();
    if (entry.slot === undefined || text === "") continue;
    parts.push({ text, slot: entry.slot, concept: entry.concept?.trim() ?? "" });
  }
  return { id: table.id, name: table.name, patterns: table.name_patterns.filter(isPatternId), parts };
}

/** One group of the culture pick: the DM's own ("Yours") or one book's, under its title. */
export interface CultureGroup {
  label: string;
  cultures: { id: string; name: string }[];
}

export function useNameCultures() {
  const tables = useFamiliarTables();
  const { labelFor } = useSourceTitles();
  const enable = useEnableSource();

  const own = computed(() => tables.own.value.flatMap((table) => { const culture = cultureFromTable(table); return culture === null ? [] : [{ table, culture }]; }));
  const library = computed(() => tables.library.value.flatMap((table) => { const culture = cultureFromTable(table); return culture === null ? [] : [{ table, culture }]; }));

  const cultures = computed<NameCulture[]>(() => [...own.value, ...library.value].map((c) => c.culture));
  /** Yours first, then each book under its title. */
  const groups = computed<CultureGroup[]>(() => {
    const out: CultureGroup[] = [];
    if (own.value.length > 0) out.push({ label: "Yours", cultures: own.value.map(({ table }) => ({ id: table.id, name: table.name })) });
    const byBook = new Map<string, CultureGroup>();
    for (const { table } of library.value) {
      const group = byBook.get(table.source) ?? { label: labelFor(table.source) ?? table.source, cultures: [] };
      group.cultures.push({ id: table.id, name: table.name });
      byBook.set(table.source, group);
    }
    return [...out, ...byBook.values()];
  });

  const byId = computed(() => new Map(cultures.value.map((c) => [c.id, c])));

  return {
    cultures,
    groups,
    cultureById: (id: string): NameCulture | null => byId.value.get(id) ?? null,
    loaded: tables.loaded,
    failed: tables.failed,
    /** Switches on the book that ships the cultures, for this campaign; the cultures arrive when the lists are read again. */
    switchOn: () => enable.mutateAsync({ source_slug: NAMES_BOOK.slug, source_title: NAMES_BOOK.title }),
    switching: enable.isPending,
    switchFailed: enable.isError,
  };
}
