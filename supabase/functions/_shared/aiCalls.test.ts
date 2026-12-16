import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AI_CALLS, type AiCall } from "./aiCalls.ts";
import { effectiveAiLevel, levelAllows } from "./aiLevels.ts";

const FUNCTIONS = resolve(process.cwd(), "supabase/functions");
/** A file that talks to a model provider, by the host it calls. */
const PROVIDER_HOST =
  /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis|api\.meshy\.ai|typesafe\.ai|api\.elevenlabs|api\.inworld/;
const RELATIVE_IMPORT = /(?:^|[\s;])(?:import|export)\s+(?!type\s)(?:[^"'`;]*?\sfrom\s+)?["'](\.[^"']+)["']|import\(\s*["'](\.[^"']+)["']\s*\)/g;

const code = (path: string) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Whether anything `entry` imports calls a provider, or reads a platform key to call one. */
function reachesProvider(entry: string): boolean {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const source = code(file);
    if (PROVIDER_HOST.test(source) || file.endsWith("platform-keys.ts")) return true;
    for (const match of source.matchAll(RELATIVE_IMPORT)) queue.push(resolve(dirname(file), match[1] ?? match[2]));
  }
  return false;
}

const functions = readdirSync(FUNCTIONS).filter((name) => name !== "_shared" && existsSync(join(FUNCTIONS, name, "index.ts")));

/** Every non-test source file of one function. */
function ownCode(name: string): string {
  const dir = join(FUNCTIONS, name);
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && statSync(join(dir, f)).isFile())
    .map((f) => code(join(dir, f)))
    .join("\n");
}

const entries = Object.entries(AI_CALLS) as [string, AiCall][];

describe("every model call is classified under one stop (#1449)", () => {
  // Bug caught: a new function calling a model that no campaign's "No AI" stops.
  it("lists every function that can reach a provider", () => {
    const missing = functions.filter((name) => reachesProvider(join(FUNCTIONS, name, "index.ts")) && !(name in AI_CALLS));
    expect(missing, `Add these to AI_CALLS in _shared/aiCalls.ts and gate them: ${missing.join(", ")}`).toEqual([]);
  });

  it("lists no function that is gone", () => {
    expect(entries.map(([name]) => name).filter((name) => !functions.includes(name))).toEqual([]);
  });

  // Bug caught: a function listed with a tier that its code never checks, so the list says gated and the server is not.
  it("has every listed function gate on its own entry", () => {
    const ungated = entries.filter(([name, call]) => {
      if (call.tier === "outside") return false;
      const source = ownCode(name);
      const named = new RegExp(`call: "${name}"|(?:allowsCall|embeddable)\\([^;]*?"${name}"`).test(source);
      return !named && !(call.tier === "everything" && source.includes("tableAiEnabled("));
    });
    expect(ungated.map(([name]) => name)).toEqual([]);
  });
});

describe("what a stored choice allows", () => {
  // Decision (#1449): unchosen behaves as Smart search only; anything unrecognised fails closed.
  it.each([
    [null, "search"],
    [undefined, "none"],
    ["banana", "none"],
    ["none", "none"],
    ["search", "search"],
    ["everything", "everything"],
  ])("reads %s as %s", (stored, level) => {
    expect(effectiveAiLevel(stored)).toBe(level);
  });

  it.each([
    ["none", "search", false],
    ["none", "everything", false],
    ["search", "search", true],
    ["search", "everything", false],
    ["everything", "search", true],
    ["everything", "everything", true],
  ] as const)("%s allows a %s call: %s", (stored, tier, allowed) => {
    expect(levelAllows(stored, tier)).toBe(allowed);
  });
});
