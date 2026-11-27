import { defineConfig, type Plugin } from 'vite';

/** Proxy path used by the workshop dev environment (CloudFront → /code/ports/5173/). */
const PROXY_BASE = '/code/ports/5173/';
const ALLOWED_HOSTS = ['d1urjb0jdf724q.cloudfront.net'];

/**
 * Works whether or not the proxy strips the path prefix: any request that arrives without the base
 * is rewritten to include it, so both `/src/main.ts` and `/code/ports/5173/src/main.ts` resolve.
 */
function prefixFallback(base: string): Plugin {
  return {
    name: 'proxy-prefix-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '/';
        if (!url.startsWith(base)) req.url = base + url.replace(/^\/+/, '');
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const proxy = mode === 'proxy'; // `npm run dev:proxy`
  return {
    base: proxy ? PROXY_BASE : '/',
    plugins: proxy ? [prefixFallback(PROXY_BASE)] : [],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      allowedHosts: ALLOWED_HOSTS,
      // HMR websockets do not survive the proxy; reload the page manually after code changes.
      hmr: proxy ? false : undefined,
    },
    preview: { allowedHosts: ALLOWED_HOSTS },
    build: { target: 'es2022', sourcemap: true },
  };
});
