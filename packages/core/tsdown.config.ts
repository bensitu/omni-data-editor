import { defineConfig } from 'tsdown';
export default defineConfig({
  entry: ['src/index.ts', 'src/recovery.ts'],
  format: 'esm',
  dts: true,
  sourcemap: true,
  target: 'es2022',
  platform: 'neutral',
  clean: true,
});
