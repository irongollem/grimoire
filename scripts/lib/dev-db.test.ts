import { describe, expect, it } from "vitest";
import { databaseContainer, psqlInvocation } from "./dev-db";

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

describe("psqlInvocation", () => {
  it("runs the host's psql against the URL as given, with the file as -f", () => {
    // Bug caught: the host path rewritten as if it ran in the container, so a machine with psql addresses port 5432 on
    // the host, where the stack does not listen.
    expect(psqlInvocation(LOCAL, ["-q"], { kind: "host" }, "/tmp/x.sql")).toEqual({
      command: "psql",
      args: [LOCAL, "-q", "-f", "/tmp/x.sql"],
    });
  });

  it("runs the container's psql on the database's own port, keeping user, password and database", () => {
    const run = psqlInvocation(LOCAL, ["-At", "-c", "select 1"], { kind: "container", name: "supabase_db_grimoire" });
    // Bug caught: the host's published port (54322) kept inside the container, where nothing listens on it.
    expect(run.args).toEqual([
      "exec", "-i", "supabase_db_grimoire", "psql",
      "postgresql://postgres:postgres@127.0.0.1:5432/postgres", "-At", "-c", "select 1",
    ]);
    expect(run.command).toBe("docker");
    expect(run.input).toBeUndefined();
  });

  it("feeds a script file to the container on stdin, never as a host path", () => {
    // Bug caught: `-f /tmp/...` passed into the container, which has no such file.
    const run = psqlInvocation(LOCAL, ["-q"], { kind: "container", name: "db" }, "/tmp/x.sql", (p) => `-- read ${p}`);
    expect(run.args).not.toContain("-f");
    expect(run.input).toBe("-- read /tmp/x.sql");
  });
});

describe("databaseContainer", () => {
  it("names the container after the project id", () => {
    expect(databaseContainer('# a comment\nproject_id = "grimoire"\n[api]\nport = 54321\n')).toBe("supabase_db_grimoire");
  });

  it("refuses a config without a project id rather than guessing a container", () => {
    expect(() => databaseContainer("[api]\nport = 54321\n")).toThrow(/project_id/);
  });
});
