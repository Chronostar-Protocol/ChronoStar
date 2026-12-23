import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // tsconfig keeps `jsx: preserve` for Next.js, so tell vitest to use the automatic JSX runtime.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    globals: true,
    exclude: ["**/node_modules/**", "**/e2e/**", "**/.next/**"],
    coverage: {
      provider: "v8",
      // Always emit the report, even when tests fail, so CI can publish it.
      reportOnFailure: true,
      reporter: ["text", "text-summary", "json-summary", "html"],
      reportsDirectory: "./coverage",
      // Critical transaction/API helpers (src/lib/contracts.ts, api.ts,
      // ledger.ts) are included via this glob and appear in every report.
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/**/*.d.ts"],
      // Thresholds sit just below the measured baseline (2026-12-20:
      // lines/statements 33.24%, functions 48.45%, branches 71.94%;
      // api.ts lines 77.41%) so they pass today and fail on regression.
      // Raise them as coverage grows. contracts.ts currently reports 0%
      // because its suite cannot load (missing zustand dependency, #666);
      // add a per-file threshold for it once that suite runs again.
      thresholds: {
        lines: 30,
        statements: 30,
        functions: 45,
        branches: 65,
        "src/lib/api.ts": {
          lines: 70,
          statements: 70,
          functions: 45,
          branches: 60,
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
