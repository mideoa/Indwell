import { browserTests } from '@repo/vitest-config';
import { defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = mergeConfig(
  browserTests,
  defineConfig({
    // Prepared before the tests start, because finding these midway would reload the page.
    optimizeDeps: {
      include: [
        '@mui/material',
        '@tanstack/react-virtual',
        'radix-ui',
        'react',
        'react-aria-components',
        'react-dom',
        'react-dom/client',
        'react-window',
        'react/jsx-dev-runtime',
      ],
    },
  }),
);

export default config;
