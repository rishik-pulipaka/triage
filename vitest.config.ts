import path from "path";
import { defineConfig } from "vitest/config";

// Tests run in Node (API routes and lib code are server-side).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
  test: { environment: "node", include: ["__tests__/**/*.test.ts"] },
});
