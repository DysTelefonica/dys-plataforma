import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/*.test.ts", "src/web/**/*.test.ts"],
    exclude: [...configDefaults.exclude],
  },
});
