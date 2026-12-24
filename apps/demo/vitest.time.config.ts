import { browserTests } from '@repo/vitest-config';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: { ...browserTests.test, include: ['timing/**/*.time.ts'], testTimeout: 60_000 },
});

export default config;
