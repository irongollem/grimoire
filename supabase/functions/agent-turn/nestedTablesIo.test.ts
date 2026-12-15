import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import type { NamedTable } from "../_shared/agent/roadTables.ts";
import { loadNestedTables } from "./nestedTablesIo.ts";

const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const names = (...ids: string[]) => ids.map((id) => ({ min: 1, max: 1, label: `x {{table:${id}}}`, notes: null, encounterId: null }));
const root = (...ids: string[]): NamedTable => ({ id: "root", name: "Root", dice: "1d6", entries: names(...ids) });
const row = (id: string, campaign: string | null, next: string[] = []) => ({ id, name: id, dice: null, campaign_id: campaign, entries: next.map((n) => ({ label: `{{table:${n}}}` })) });

function world() {
  const fake = createSupabaseFake();
  fake.seed("roll_tables", [
    row(uuid(1), "c1", [uuid(2)]),
    row(uuid(2), null, ["lib_on"]),
    row(uuid(3), "c2"),
  ]);
  fake.seed("campaign_enabled_sources", [{ campaign_id: "c1", source_slug: "on" }, { campaign_id: "c2", source_slug: "off" }]);
  fake.seed("library_roll_tables", [
    { id: "lib_on", name: "On", dice: "1d4", source: "on", entries: [] },
    { id: "lib_off", name: "Off", dice: "1d4", source: "off", entries: [] },
  ]);
  return fake;
}

const load = async (fake: ReturnType<typeof createSupabaseFake>, roots: NamedTable[]) =>
  (await loadNestedTables(fake.client as unknown as SupabaseClient, "c1", roots)).map((t) => t.id);

describe("loadNestedTables (#1449)", () => {
  // Bug caught: only the first level loaded, so a table named by a named table reads as missing.
  it("follows names through own tables into a switched-on library table", async () => {
    expect(await load(world(), [root(uuid(1))])).toEqual([uuid(1), uuid(2), "lib_on"]);
  });

  // Bug caught: another campaign's table, or a book the campaign never switched on, rolled at this table.
  it("leaves another campaign's table and a source that is off", async () => {
    expect(await load(world(), [root(uuid(3), "lib_off")])).toEqual([]);
  });

  // Bug caught: two tables naming each other being read round and round.
  it("reads each table once when tables name each other", async () => {
    const fake = createSupabaseFake();
    fake.seed("roll_tables", [row(uuid(1), "c1", [uuid(2)]), row(uuid(2), "c1", [uuid(1)])]);
    expect(await load(fake, [root(uuid(1))])).toEqual([uuid(1), uuid(2)]);
  });

  // Bug caught: the chain followed past the depth the engine rolls to.
  it("stops at the engine's depth cap", async () => {
    const fake = createSupabaseFake();
    fake.seed("roll_tables", [1, 2, 3, 4, 5, 6, 7].map((n) => row(uuid(n), "c1", [uuid(n + 1)])));
    expect(await load(fake, [root(uuid(1))])).toHaveLength(5);
  });

  // Bug caught: every journey paying for reads when no table names another.
  it("reads nothing when no entry names a table", async () => {
    const fake = world();
    fake.failNext("roll_tables", { message: "read" });
    expect(await load(fake, [root()])).toEqual([]);
  });

  // Bug caught: a failed read taken for "no such table".
  it("throws when a read fails", async () => {
    const fake = world();
    fake.failNext("roll_tables", { message: "down" });
    await expect(load(fake, [root(uuid(1))])).rejects.toMatchObject({ message: "down" });
  });
});
