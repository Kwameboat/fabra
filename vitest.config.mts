import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts"],
      exclude: ["lib/db/index.ts", "lib/supabase/**", "**/*.d.ts"],
      reporter: ["text", "html"],
      // §10 targets: pricing engine, URL parser and shipping engine ≥ 95%, state machine fully covered.
      thresholds: {
        "lib/pricing/engine.ts": { statements: 95, lines: 95, functions: 95, branches: 95 },
        "lib/catalog/parse-url.ts": { statements: 95, lines: 95, functions: 95, branches: 95 },
        "lib/shipping/engine.ts": { statements: 95, lines: 95, functions: 95, branches: 95 },
        "lib/shipping/estimate.ts": { statements: 95, lines: 95, functions: 95, branches: 90 },
        "lib/orders/state-machine.ts": { statements: 100, lines: 100, functions: 100, branches: 100 },
      },
    },
  },
});
