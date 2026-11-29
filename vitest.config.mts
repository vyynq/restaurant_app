import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    env: loadEnv(mode, process.cwd(), ""), // charge .env s'il existe (tests d'intégration)
    fileParallelism: false, // les tests d'intégration partagent la même base
  },
}));
