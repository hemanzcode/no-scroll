import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync } from 'fs';
await build({ entryPoints: ['apps/web/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: 'dist/app.js', legalComments: 'none' });
copyFileSync('apps/web/index.html', 'dist/index.html');
for (const f of readdirSync('apps/web/legal')) copyFileSync('apps/web/legal/' + f, 'dist/' + f);
mkdirSync('dist/migrations', { recursive: true });
for (const f of readdirSync('backend/migrations')) copyFileSync('backend/migrations/' + f, 'dist/migrations/' + f);
mkdirSync('dist/assets', { recursive: true });
for (const f of readdirSync('apps/web/assets')) copyFileSync('apps/web/assets/' + f, 'dist/assets/' + f);
