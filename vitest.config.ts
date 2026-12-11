import { defineConfig } from 'vitest/config';

// Plain Node tests for shared logic (config, formatting). Worker tests get their own setup later.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
});
