import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const api = process.env.DALANG_API ?? 'http://127.0.0.1:3109';

/** Writes Cloudflare's _headers file. The policy names the backend, so it depends on the settings.
 *  No long cache times: right after a deploy a missing file is answered with index.html, and a browser
 *  must not keep that answer. */
function headers(mode: string): Plugin {
  const backend = loadEnv(mode, process.cwd(), 'VITE_').VITE_API ?? '';
  const google = 'https://accounts.google.com/gsi/';
  const policy = [
    "default-src 'self'", `script-src 'self' ${google}client`, `style-src 'self' 'unsafe-inline' ${google}style`, "img-src 'self' data: blob:",
    "media-src 'self' blob:", "font-src 'self'", `connect-src 'self' ${backend} ${backend.replace(/^http/, 'ws')} ${google}`, `frame-src ${google}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  return {
    name: 'headers', apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset', fileName: '_headers',
        source: `/*
  Content-Security-Policy: ${policy}
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  Permissions-Policy: camera=(), geolocation=(), microphone=(self)
  Referrer-Policy: strict-origin-when-cross-origin
  X-Content-Type-Options: nosniff
`,
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), headers(mode)],
  server: { host: '127.0.0.1', port: 5199, proxy: { '/api': { target: api }, '/ws': { target: api, ws: true } } },
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
}));
