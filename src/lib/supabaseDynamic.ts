import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/**
 * `supabase.from()` for a table that is only known at run time: a backup that walks its table list, a copy that
 * takes the table from a registry. Rows read through it are untyped and writes are unchecked, so use it only
 * where the table name is genuinely data. A query that names its table in the source uses `supabase.from("x")`,
 * which the generated types check.
 */
export function fromDynamicTable(table: string) {
  // The same client with the schema left out of its type, so a table can be named by a string. Read per call, not
  // at load, so a test that mocks `@/lib/supabase` without a client still imports this module.
  const looseClient: SupabaseClient = supabase;
  return looseClient.from(table);
}
