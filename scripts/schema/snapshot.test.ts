import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pinnedCliVersion, rowSnapshotQuery, sameSignature, splitDump, tableColumnsModule, throwawayConfig } from "./snapshot.mjs";

const block = (name: string, type: string, schema: string, sql: string) =>
  `--\n-- Name: ${name}; Type: ${type}; Schema: ${schema}; Owner: -\n--\n\n${sql}\n\n`;

const dump = (...blocks: string[]) =>
  `--\n-- PostgreSQL database dump\n--\n\n\\restrict RANDOMTOKEN\n\nSET x = 1;\n\n${blocks.join("")}\\unrestrict RANDOMTOKEN\n\n--\n-- PostgreSQL database dump complete\n--\n`;

describe("pinnedCliVersion", () => {
  it("reads the version from the real workflow, so a reformat of release.yml cannot silently unpin the generator", () => {
    expect(pinnedCliVersion(readFileSync("./.github/workflows/release.yml", "utf8"))).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("refuses two different pins: generating with one and checking with the other would fail every PR", () => {
    const step = (v: string) => `      - uses: supabase/setup-cli@abc # v3\n        with:\n          version: ${v}\n`;
    expect(() => pinnedCliVersion(step("2.1.0") + step("2.2.0"))).toThrow(/different/);
    expect(pinnedCliVersion(step("2.1.0") + step("2.1.0"))).toBe("2.1.0");
  });

  it("throws on a setup-cli step whose version it cannot read, instead of dropping it from the agreement check", () => {
    const ok = "      - uses: supabase/setup-cli@abc\n        with:\n          version: 2.1.0\n";
    expect(() => pinnedCliVersion(ok + "      - uses: supabase/setup-cli@abc\n        with:\n          version: latest\n")).toThrow(/readable pinned version/);
    expect(() => pinnedCliVersion(ok + "      - uses: supabase/setup-cli@abc\n")).toThrow(/readable pinned version/);
  });

  it("reads a quoted version and a version after another with: key, and still compares it", () => {
    const quoted = '      - uses: supabase/setup-cli@abc\n        with:\n          version: "2.1.0"\n';
    const second = "      - uses: supabase/setup-cli@abc\n        with:\n          other: x\n          version: 2.2.0 # pin\n";
    expect(pinnedCliVersion(quoted)).toBe("2.1.0");
    expect(() => pinnedCliVersion(quoted + second)).toThrow(/different/);
  });

  it("refuses a workflow with no pin rather than falling back to whatever CLI is installed", () => {
    expect(() => pinnedCliVersion("steps: []")).toThrow(/no supabase\/setup-cli/);
  });
});

describe("throwawayConfig", () => {
  const base = `project_id = "grimoire"\n\n[db.seed]\nenabled = true\nsql_paths = ["./seed*.sql"]\n\n[analytics]\nenabled = false\n`;

  it("gets its own project id and seed off: sharing the id would address the shared stack's containers", () => {
    const out = throwawayConfig(base, "grimoire-dbtypes-1", { api: 1, db: 2, shadow: 3 });
    expect(out).toContain('project_id = "grimoire-dbtypes-1"');
    expect(out).not.toContain('project_id = "grimoire"');
    expect(out).toMatch(/\[db\.seed\]\nenabled = false/);
    expect(out).toContain("port = 2");
  });

  it("turns the seed off when sql_paths comes before enabled, and throws when it cannot, so seed.sql never replays real data", () => {
    const reordered = `project_id = "g"\n\n[db.seed]\nsql_paths = [\n  "./seed*.sql",\n]\nenabled = true\n\n[analytics]\nenabled = true\n`;
    const out = throwawayConfig(reordered, "p", { api: 1, db: 2, shadow: 3 });
    expect(out).toMatch(/\[db\.seed\][\s\S]*enabled = false[\s\S]*\[analytics\]\nenabled = true/);
    expect(() => throwawayConfig(`project_id = "g"\n`, "p", { api: 1, db: 2, shadow: 3 })).toThrow(/db\.seed/);
    expect(() => throwawayConfig(`project_id = "g"\n[db.seed]\nsql_paths = []\n`, "p", { api: 1, db: 2, shadow: 3 })).toThrow(/seed/);
  });

  it("throws when the config starts declaring ports itself, instead of writing a duplicate table TOML rejects", () => {
    expect(() => throwawayConfig(`${base}\n[db]\nport = 5\n`, "p", { api: 1, db: 2, shadow: 3 })).toThrow(/port section/);
  });
});

describe("sameSignature", () => {
  it("matches a types-only header to the named arguments of its grant, ignoring OUT parameters", () => {
    expect(sameSignature("uuid, numeric", "p_a uuid, p_b numeric")).toBe(true);
    expect(sameSignature("uuid", "p_a uuid, OUT ok boolean")).toBe(true);
    expect(sameSignature("timestamp with time zone, numeric(10,2)", "p_at timestamp with time zone, p_n numeric(10,2)")).toBe(true);
  });

  it("tells overloads apart", () => {
    expect(sameSignature("uuid", "p_a uuid, p_b boolean")).toBe(false);
    expect(sameSignature("uuid", "p_a text")).toBe(false);
  });
});

describe("splitDump", () => {
  const table = block("npcs", "TABLE", "public", "CREATE TABLE public.npcs (\n    id uuid\n);");
  const pk = block("npcs npcs_pkey", "CONSTRAINT", "public", "ALTER TABLE ONLY public.npcs\n    ADD CONSTRAINT npcs_pkey PRIMARY KEY (id);");
  const trigger = block("npcs npcs_updated_at", "TRIGGER", "public", "CREATE TRIGGER npcs_updated_at BEFORE UPDATE ON public.npcs FOR EACH ROW EXECUTE FUNCTION public.f();");
  const policy = block("npcs npcs_select", "POLICY", "public", "CREATE POLICY npcs_select ON public.npcs FOR SELECT USING (true);");
  const rls = block("npcs", "ROW SECURITY", "public", "ALTER TABLE public.npcs ENABLE ROW LEVEL SECURITY;");
  const grant = block("TABLE npcs", "ACL", "public", "GRANT SELECT ON TABLE public.npcs TO authenticated;");
  const f1 = block("transfer(uuid)", "FUNCTION", "public", "CREATE FUNCTION public.transfer(p_a uuid) RETURNS void LANGUAGE sql AS $$ select 1 $$;");
  const f2 = block("transfer(uuid, boolean)", "FUNCTION", "public", "CREATE FUNCTION public.transfer(p_a uuid, p_b boolean) RETURNS void LANGUAGE sql AS $$ select 1 $$;");
  const f2grant = block("FUNCTION transfer(p_a uuid, p_b boolean)", "ACL", "public", "REVOKE ALL ON FUNCTION public.transfer(p_a uuid, p_b boolean) FROM PUBLIC;");
  const view = block("v_things", "VIEW", "public", "CREATE VIEW public.v_things AS SELECT 1;");
  const viewTrigger = block("v_things t", "TRIGGER", "public", "CREATE TRIGGER t INSTEAD OF INSERT ON public.v_things FOR EACH ROW EXECUTE FUNCTION public.f();");
  const schemaAcl = block("SCHEMA public", "ACL", "-", "GRANT USAGE ON SCHEMA public TO anon;");

  it("keeps a table's constraint, trigger, policy, row security and grant in the table's own file", () => {
    const files = splitDump(dump(table, pk, trigger, rls, policy, grant));
    expect([...files.keys()]).toEqual(["public/tables/npcs.sql"]);
    const text = files.get("public/tables/npcs.sql") as string;
    for (const part of ["CREATE TABLE", "npcs_pkey", "CREATE TRIGGER", "ENABLE ROW LEVEL SECURITY", "CREATE POLICY", "GRANT SELECT"]) {
      expect(text).toContain(part);
    }
  });

  it("gives overloaded functions distinct files and puts each grant with the right overload, not the first by name", () => {
    const files = splitDump(dump(f1, f2, f2grant));
    const names = [...files.keys()].sort();
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
    const withGrant = [...files].filter(([, text]) => text.includes("REVOKE ALL"));
    expect(withGrant).toHaveLength(1);
    expect(withGrant[0][1]).toContain("p_b boolean) RETURNS");
  });

  it("files a trigger on a view with the view", () => {
    expect(splitDump(dump(view, viewTrigger)).get("public/views/v_things.sql")).toContain("INSTEAD OF INSERT");
  });

  it("keeps schema-level entries instead of dropping them", () => {
    expect(splitDump(dump(schemaAcl)).get("_schema_level.sql")).toContain("GRANT USAGE ON SCHEMA public");
  });

  it("throws on a grant it cannot place instead of filing it under _schema_level.sql", () => {
    const orphan = block("TABLE ghost", "ACL", "public", "GRANT SELECT ON TABLE public.ghost TO authenticated;");
    expect(() => splitDump(dump(table, orphan))).toThrow(/Could not place/);
  });

  it("drops the SET lines pg_dump puts between blocks, so they do not stick to the previous object", () => {
    const sets = block("f()", "FUNCTION", "public", "CREATE FUNCTION public.f() RETURNS void LANGUAGE sql AS $$ select 1 $$;\n\n\nSET default_tablespace = '';\n\nSET default_table_access_method = heap;");
    const out = splitDump(dump(sets)).get("public/functions/f.sql");
    expect(out).not.toContain("SET default_");
    expect(out).toContain("select 1");
  });

  it("is the same whatever order the dump lists things in, and carries no session token", () => {
    const a = splitDump(dump(table, pk, trigger, policy, grant, f1));
    const b = splitDump(dump(f1, grant, policy, trigger, pk, table));
    expect([...b.entries()].sort()).toEqual([...a.entries()].sort());
    for (const text of a.values()) expect(text).not.toContain("RANDOMTOKEN");
  });

  it("refuses two objects whose files differ only by case, which a case-insensitive checkout would merge", () => {
    expect(() => splitDump(dump(block("Foo", "TABLE", "public", "CREATE TABLE public.foo ();"), block("foo", "VIEW", "public", "x")))).not.toThrow();
    expect(() =>
      splitDump(dump(block("Foo", "TABLE", "public", "CREATE TABLE public.\"Foo\" ();"), block("foo", "TABLE", "public", "CREATE TABLE public.foo ();"))),
    ).toThrow(/case-insensitive/);
  });
});

describe("tableColumnsModule", () => {
  const types = `export type Database = {
  graphql_public: {
    Tables: {
      other: {
        Insert: {
          nope?: string
        }
      }
    }
  }
  public: {
    Tables: {
      items: {
        Row: {
          id: string
          worked_out: Json | null
        }
        Insert: {
          id?: string
          name: string
          total?: never
        }
        Update: {
          id?: string
        }
      }
    }
  }
}`;
  // Bug: a computed field or a generated column listed as one to insert, so a file that carries it is refused; or another schema's table.
  it("lists what a row can be inserted with, and nothing else", () => {
    const text = tableColumnsModule(types);
    expect(text).toContain('  items: "id name",\n');
    expect(text).not.toMatch(/worked_out|total|nope|other/);
  });
  it("refuses types it cannot read, rather than writing an empty list that drops every column", () => {
    expect(() => tableColumnsModule("export type Database = {}")).toThrow(/no public Tables/);
  });
});

describe("rowSnapshotQuery", () => {
  it("orders the rows by the declared key, so a regeneration cannot reshuffle the file and fail the CI check", () => {
    const sql = rowSnapshotQuery({ table: "private.world_link_types", columns: ["type"], orderBy: ["from_kind", "type"] });
    expect(sql).toBe("select coalesce(json_agg(json_build_object('type', type) order by from_kind, type), '[]') from private.world_link_types;");
  });
  it("refuses a name that is not a plain identifier instead of pasting it into SQL", () => {
    expect(() => rowSnapshotQuery({ table: "public.t; drop table x", columns: ["a"], orderBy: ["a"] })).toThrow(/plain identifier/);
    expect(() => rowSnapshotQuery({ table: "public.t", columns: ["a'"], orderBy: ["a"] })).toThrow(/plain identifier/);
  });
});
