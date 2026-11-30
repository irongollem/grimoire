import type { Json } from "@/types/database.generated";

/**
 * Reads a jsonb value (an RPC that returns `jsonb`, or a jsonb column) as the shape the function documents.
 *
 * The generated types say `Json` for these, and the database does not check the shape, so this is the one place a
 * client states what it expects to get back: a cast kept here, once, rather than at each call site. A reader that
 * must not trust the shape validates it instead of calling this.
 */
export function readJson<T>(value: Json | undefined): T {
  return value as unknown as T;
}
