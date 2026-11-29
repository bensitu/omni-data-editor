import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const pages = [
  'index.html',
  'showcase/index.html',
  'standalone/index.html',
  'datatables-dialog/index.html',
  'datatables-inline/index.html',
  'tabulator-dialog/index.html',
  'tabulator-inline/index.html',
  'bootstrap-table-dialog/index.html',
  'bootstrap-table-inline/index.html',
  'tanstack-shadcn/index.html',
  'async-select/index.html',
  'recovery/index.html',
];

export default defineConfig({
  plugins: [tailwindcss()],
  base: process.env.OMNIDATAEDITOR_EXAMPLES_BASE ?? '/',
  build: {
    outDir: '../dist/examples',
    emptyOutDir: true,
    rolldownOptions: {
      input: pages.map((page) => fileURLToPath(new URL(page, import.meta.url))),
    },
  },
});
