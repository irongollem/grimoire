import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { refDebounced } from "@vueuse/core";
import { supabase } from "@/lib/supabase";
import { useLibrarySourceSlugs } from "@/composables/library/useEnabledSources";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { RulesetKey } from "@/types/ruleset.types";

const MIN_LENGTH = 3;
const DEBOUNCE_MS = 300;
const ROW_LIMIT = 30;
const BOOK_LIMIT = 3;

export interface OffBookMatch {
  source: string;
  source_title: string | null;
}

/** The switched-off books holding a creature whose name matches, at most three. `library_monsters` is readable by anyone. */
async function fetchOffBookMatches(text: string, ruleset: RulesetKey, enabled: string[]): Promise<OffBookMatch[]> {
  let query = supabase
    .from("library_monsters")
    .select("source, source_title")
    .ilike("name", `%${text.replace(/[\\%_]/g, "\\$&")}%`)
    .eq("ruleset", ruleset);
  if (enabled.length > 0) query = query.not("source", "in", `(${enabled.join(",")})`);
  const { data, error } = await query.order("name", { ascending: true }).limit(ROW_LIMIT);
  if (error) throw error;
  const books = new Map<string, OffBookMatch>();
  for (const row of data) {
    if (row.source && !books.has(row.source)) books.set(row.source, { source: row.source, source_title: row.source_title });
  }
  return [...books.values()].slice(0, BOOK_LIMIT);
}

export function useOffBookMatches(text: MaybeRefOrGetter<string>) {
  const settled = refDebounced(computed(() => toValue(text).trim()), DEBOUNCE_MS);
  const { slugs } = useLibrarySourceSlugs();
  const { ruleset } = useTableRuleset();
  return useQuery({
    queryKey: computed(() => ["library-monster-off-book", settled.value, ruleset.value, slugs.value] as const),
    queryFn: ({ queryKey: [, q, rs, enabled] }) => {
      if (enabled === null) throw new Error("useOffBookMatches fetched without enabled sources");
      return fetchOffBookMatches(q, rs, enabled);
    },
    enabled: () => settled.value.length >= MIN_LENGTH && slugs.value !== null,
  });
}
