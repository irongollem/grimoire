import { supabase } from "@/lib/supabase";
import type { Json } from "@/types/database.generated";
import type { RestoredLevelGrant } from "./legacyLevelGrants";

/**
 * Puts each restored character's own levels in place of the ones its arrival gave (`restore_level_grants`). Run once the
 * characters are in and before their class rows, which the levels arrival gave could push past level 20. `idMap` maps a character's id in the file to the id it was restored under.
 */
export async function restoreLevelGrants(grants: ReadonlyMap<string, RestoredLevelGrant[]>, idMap: ReadonlyMap<string, string>): Promise<void> {
  for (const [fileId, list] of grants) {
    const memberId = idMap.get(fileId);
    if (memberId === undefined) throw new Error("A character's levels have no restored character to go to.");
    const { error } = await supabase.rpc("restore_level_grants", { p_member_id: memberId, p_grants: list as unknown as Json });
    if (error) throw new Error(`Restoring the levels of a character failed: ${error.message}`);
  }
}
