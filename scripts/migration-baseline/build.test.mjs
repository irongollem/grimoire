import { describe, expect, it } from "vitest";
import { cut, tolerate } from "./build.mjs";
import { blocks, comparable } from "./dump.mjs";

const block = (name, type, schema, sql, data = false) =>
  `--\n-- ${data ? "Data for " : ""}Name: ${name}; Type: ${type}; Schema: ${schema}; Owner: -\n--\n\n${sql}\n\n`;
const dump = (...b) => `--\n-- PostgreSQL database dump\n--\n\n\\restrict TOKEN\n\nSET statement_timeout = 0;\n\n${b.join("")}--\n-- PostgreSQL database dump complete\n--\n\n\\unrestrict TOKEN\n`;

const defaults = (grants) => block("DEFAULT PRIVILEGES FOR TABLES", "DEFAULT ACL", "public", grants.map((g) => `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ${g};`).join("\n"));

describe("blocks", () => {
  it("keys a repeated header by its ordinal, so the second grantor's defaults are not compared with the first's", () => {
    const b = blocks(dump(block("DEFAULT PRIVILEGES FOR TABLES", "DEFAULT ACL", "public", "A;"), block("DEFAULT PRIVILEGES FOR TABLES", "DEFAULT ACL", "public", "B;")));
    expect(b.slice(1).map((x) => [x.key.endsWith("#2"), x.body])).toEqual([[false, "A;"], [true, "B;"]]);
  });
});

describe("cut", () => {
  const empty = dump(block("buckets", "TABLE DATA", "storage", "INSERT INTO storage.buckets VALUES ('a');", true), defaults(["ALL ON TABLES TO postgres", "TRUNCATE ON TABLES TO anon"]));

  it("keeps only the rows the migrations added to a table the platform already fills", () => {
    const full = dump(block("buckets", "TABLE DATA", "storage", "INSERT INTO storage.buckets VALUES ('a');\nINSERT INTO storage.buckets VALUES ('b');", true), defaults(["ALL ON TABLES TO postgres"]));
    const sql = cut(empty, full, []).statements.join("\n");
    expect(sql).toContain("VALUES ('b')");
    expect(sql).not.toContain("VALUES ('a')");
  });

  // Bug: objects created while the fresh stack's defaults stood got TRUNCATE for anon, which no migration granted.
  it("takes the fresh stack's default grants away before anything is created, and restates the final ones after", () => {
    const full = dump(block("t", "TABLE", "public", "CREATE TABLE public.t (a int);"), defaults(["ALL ON TABLES TO postgres"]));
    const [clear, ...rest] = cut(empty, full, []).statements;
    expect(clear).toContain("REVOKE TRUNCATE ON TABLES FROM anon;");
    expect(clear).not.toContain("FROM postgres");
    expect(rest.at(-1)).toContain("GRANT ALL ON TABLES TO postgres;");
  });

  it("refuses a change to an existing object it cannot restate, instead of leaving it out of the baseline", () => {
    const before = dump(block("f()", "FUNCTION", "storage", "CREATE FUNCTION storage.f() ...one"));
    const after = dump(block("f()", "FUNCTION", "storage", "CREATE FUNCTION storage.f() ...two"));
    expect(() => cut(before, after, [])).toThrow(/does not know how to restate/);
  });

  it("leaves out the platform's own ledgers, which carry the time the stack started", () => {
    const full = dump(block("schema_migrations", "TABLE DATA", "realtime", "INSERT INTO realtime.schema_migrations VALUES (1, now());", true));
    expect(cut(dump(), full, []).statements.join("\n")).not.toContain("schema_migrations");
  });
});

describe("tolerate", () => {
  const pair = (header, want, got) => tolerate([`${header}\n${want}`], [`${header}\n${got}`]);
  const table = "Name: t; Type: TABLE; Schema: public; Owner: -";

  it("accepts an expression that differs only in redundant parentheses", () => {
    expect(pair(table, "CHECK (((a) AND (b)))", "CHECK ((a AND b))").missing).toEqual([]);
  });

  // Bug: a tolerance that matched loosely would pass a baseline whose constraint means something else.
  it("does not accept a constraint whose words differ", () => {
    expect(pair(table, "CHECK ((a AND b))", "CHECK ((a OR b))").missing).toHaveLength(1);
  });

  it("accepts postgres's own grant option on an extension function, but not a lost grant to an API role", () => {
    const acl = "Name: FUNCTION f(); Type: ACL; Schema: extensions; Owner: -";
    const want = "GRANT ALL ON FUNCTION extensions.f() TO anon;";
    expect(pair(acl, want, `${want}\nGRANT ALL ON FUNCTION extensions.f() TO postgres WITH GRANT OPTION;`).missing).toEqual([]);
    expect(pair(acl, want, "GRANT ALL ON FUNCTION extensions.f() TO postgres WITH GRANT OPTION;").missing).toHaveLength(1);
  });
});

describe("comparable", () => {
  it("compares two dumps whatever order pg_dump wrote their lines in", () => {
    const a = dump(block("x", "ACL", "public", "GRANT 1;\nGRANT 2;"));
    const b = dump(block("x", "ACL", "public", "GRANT 2;\nGRANT 1;"));
    expect(comparable(a)).toEqual(comparable(b));
  });
});

describe("unmatched (drift.mjs)", async () => {
  const { unmatched } = await import("./drift.mjs");
  it("cancels a line that only moved, so a column's position is not reported as drift", () => {
    expect(unmatched("a\nb\nc", "c\na\nb")).toEqual([]);
  });
  // Bug: a set comparison would hide a duplicated statement production holds once more than the migrations build.
  it("counts repeats, so a line production holds twice and the migrations once is reported", () => {
    expect(unmatched("grant x;\ngrant x;", "grant x;")).toEqual(["grant x;"]);
  });
});
