import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Ghi sw.js kèm danh sách file của bản build, để vỏ ứng dụng mở được khi không có mạng. */
function serviceWorker(): Plugin {
  return {
    name: 'food-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'index.html');
      const src = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8');
      const version = createHash('sha1').update(files.join()).update(src).update(readFileSync(new URL('./index.html', import.meta.url))).digest('hex').slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src.replace('__VERSION__', version).replace('/*__FILES__*/', files.map((f) => JSON.stringify(f)).join(',')) });
    },
  };
}

export default defineConfig({
  base: './', // chạy được ở tên miền riêng lẫn thư mục con (GitHub Pages)
  plugins: [react(), serviceWorker()],
  worker: { format: 'es' },
  server: { port: 5174 },
});
