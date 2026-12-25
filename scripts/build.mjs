import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const distDir = path.join(root, 'dist');

await esbuild.build({
  entryPoints: [path.join(siteDir, 'js', 'main.js')],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  outfile: path.join(siteDir, 'bundle.js'),
});

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });
for (const file of ['index.html', 'bundle.js', 'booboink.glb']) {
  fs.copyFileSync(path.join(siteDir, file), path.join(distDir, file));
}
