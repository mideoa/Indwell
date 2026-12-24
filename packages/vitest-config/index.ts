import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

// macOS 27 stops test builds of Firefox from using the real Firefox data folder, so give them their
// own. See https://bugzilla.mozilla.org/show_bug.cgi?id=2078511
if (process.platform === 'darwin') {
  const firefoxData = join(tmpdir(), 'indwell-firefox');
  mkdirSync(firefoxData, { recursive: true });
  process.env.MOZ_APP_DATA ??= firefoxData;
  process.env.MOZ_LOCAL_APP_DATA ??= firefoxData;
}

export const browserTests: ViteUserConfig = defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 5000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      screenshotFailures: false,
      instances: [{ browser: 'chromium' }, { browser: 'firefox' }, { browser: 'webkit' }],
    },
  },
});
