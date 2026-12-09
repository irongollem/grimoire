import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createMemoryHistory, createRouter } from "vue-router";
import { expect, it } from "vitest";
import { routes } from "./routes";

/**
 * Every link written as a literal path (`to="/…"` in a template, `to: "/…"` in
 * a nav or announcement record) must land on a real route. The dashboard's
 * Next Session widget sent "Scheduling →" to `/settings?tab=scheduling` while
 * the page lives at `/campaign/settings`, and the 404 was only found by a DM
 * clicking it (9 Dec 2026). Typecheck cannot see a path inside a string.
 */
const SRC = join(__dirname, "..");
const LINK = [/(?:^|\s|:)to="(\/[^"]*)"/g, /\bto: "(\/[^"]*)"/g];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.(vue|ts)$/.test(e.name) && !e.name.endsWith(".test.ts") ? [path] : [];
  });
}

const router = createRouter({ history: createMemoryHistory(), routes });

const links = sourceFiles(SRC).flatMap((file) => {
  const text = readFileSync(file, "utf8");
  return LINK.flatMap((re) => [...text.matchAll(re)].map((m) => ({ file: relative(SRC, file), path: m[1] })));
});

it("finds the literal links it checks", () => {
  expect(links.length).toBeGreaterThan(100);
});

it("resolves every literal link to a real route", () => {
  const broken = links.filter(({ path }) => router.resolve(path).name === "not-found");
  expect(broken).toEqual([]);
});
