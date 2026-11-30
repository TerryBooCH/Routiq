import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "path";
export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"], testTimeout: 60000, hookTimeout: 60000, fileParallelism: false,
    // .env.local is read for DATABASE_URL, TEST_BASE_URL etc. (Next's loader skips it when NODE_ENV=test)
    env: loadEnv(mode, process.cwd(), ""),
  },
}));
