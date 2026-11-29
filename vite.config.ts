import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { githubApi } from './server/github';
import { localPreviews } from './server/localPreview';
import { aiApi } from './server/ai';
import { accessCheck } from './server/access';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = githubApi(env.GITHUB_TOKEN || env.GH_TOKEN, localPreviews(env.REPO_PREVIEW_LOCAL_APPS), env.PUBLIC_HOSTS);
  const ai = aiApi(env, accessCheck(env.PUBLIC_HOSTS));
  return {
    plugins: [
      react(),
      {
        name: 'codebase-city-github',
        configureServer(server) {
          server.middlewares.use('/api/repo', api);
          server.middlewares.use('/api/ai', ai);
        },
        configurePreviewServer(server) {
          server.middlewares.use('/api/repo', api);
          server.middlewares.use('/api/ai', ai);
        }
      }
    ]
  };
});
