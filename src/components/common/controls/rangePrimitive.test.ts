import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Every slider is an AppRange (#1424). Twelve components had each drawn a raw `<input type="range">` with their
 * own track classes, three of them inside per-feature wrappers, and none looked wrong alone. So this is held by a
 * scan rather than by convention, like the one loading indicator: a raw range input cannot come back without
 * failing here, and the message says what to use instead.
 */

const SRC_ROOT = join(import.meta.dirname, "../../.."); // src/components/common/controls -> src
const PRIMITIVE = join(import.meta.dirname, "AppRange.vue");

function vueFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) vueFiles(path, out);
    else if (entry.name.endsWith(".vue")) out.push(path);
  }
  return out;
}

describe("the one slider", () => {
  it("no component but AppRange draws a range input of its own", () => {
    const offenders = vueFiles(SRC_ROOT)
      .filter((file) => file !== PRIMITIVE)
      .filter((file) => /type=["']range["']/.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC_ROOT, file));
    expect(offenders, "Use AppRange (src/components/common/controls/AppRange.vue) for a slider").toEqual([]);
  });
});
