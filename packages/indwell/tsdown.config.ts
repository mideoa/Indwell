import { defineConfig, type UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  fixedExtension: false,
  // Fail the build if a dependency is bundled or imported without being listed here.
  deps: { onlyBundle: [], onlyImport: [] },
  // Check package.json and the type declarations against the built files.
  publint: { strict: true },
  attw: { profile: 'esm-only', level: 'error' },
  failOnWarn: true,
});

export default config;
