import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { githubApi } from './server/github';
import { localPreviews } from './server/localPreview';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = githubApi(env.GITHUB_TOKEN || env.GH_TOKEN, localPreviews(env.REPO_PREVIEW_LOCAL_APPS));
  return {
    plugins: [
      react(),
      {
        name: 'codebase-city-github',
        configureServer(server) {
          server.middlewares.use('/api/repo', api);
        },
        configurePreviewServer(server) {
          server.middlewares.use('/api/repo', api);
        }
      }
    ]
  };
});
