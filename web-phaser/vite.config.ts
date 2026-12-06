import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: 'assets',
  server: {
    proxy: { '/v1/accounts': 'http://127.0.0.1:8081' },
  },
});
