import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: 'assets',
  server: {
    proxy: {
      '/v1/accounts': 'http://127.0.0.1:8081',
      '/v1/sessions': 'http://127.0.0.1:8081',
      '/v1/me': 'http://127.0.0.1:8081',
      '/v1/leaderboards': 'http://127.0.0.1:8082',
    },
  },
});
