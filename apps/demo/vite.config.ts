import { defineConfig, type UserConfig } from 'vite';

const config: UserConfig = defineConfig({
  build: {
    rolldownOptions: {
      input: ['index.html', 'radix.html', 'mui.html'],
      onwarn(warning, warn) {
        // Radix and MUI mark their files "use client" for server rendering, which this demo doesn't use.
        if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning);
      },
    },
  },
});

export default config;
