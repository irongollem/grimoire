import type { Tables } from "./database.generated.ts";

/** A row of `child_accounts` (#919, migration 20260928053257). `adult_on` is `YYYY-MM-DD`: the first day the account is its owner's own. */
export type ChildAccountLink = Tables<"child_accounts">;
