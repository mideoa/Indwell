import { defineConfig, type UserConfig } from 'vite';

const config: UserConfig = defineConfig({
  build: {
    rolldownOptions: {
      input: ['index.html', 'radix.html', 'mui.html', 'react-aria.html'],
      onwarn(warning, warn) {
        // These libraries mark their files "use client" for server rendering, which this demo doesn't use.
        if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning);
      },
    },
  },
});

export default config;
