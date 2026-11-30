import type { Enums } from "./database.generated.ts";

/**
 * Who a shareable row is for, stored as one value (#1292, `public.audience`): nobody, the party (every character the
 * campaign has now or later), or the named members. The names match the columns, so the pair spreads straight into
 * an insert or an update. A database check holds `audience_members` non-empty exactly when `audience` is `members`.
 */
export type Audience = Enums<"audience">;

export interface AudienceValue {
  audience: Audience;
  audience_members: string[];
}
