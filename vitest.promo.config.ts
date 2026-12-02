// The promo pipeline's own tests (scripts/promo), which the main config and CI leave out: run by hand, `npm run promo:test`.
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "@edge-shared": path.resolve(import.meta.dirname, "supabase/functions/_shared") } },
  test: { include: ["scripts/promo/**/*.{test,spec}.ts"], environment: "node", globals: false, clearMocks: true },
});
