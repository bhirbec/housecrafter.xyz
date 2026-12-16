import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const packages = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  publicDir: fileURLToPath(new URL('../../textures/assets', import.meta.url)),
  server: { fs: { allow: [packages] } },
  build: { target: 'es2022' },
});
