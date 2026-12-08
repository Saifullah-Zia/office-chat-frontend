import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Unit tests: `npm test` (once) or `npm run test:watch`. Files: **/*.test.ts(x) next to the code they test.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**"],
    restoreMocks: true,
  },
});
