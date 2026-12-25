import express from 'express';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';

const siteDir = path.join(__dirname, 'site');
const distDir = path.join(__dirname, 'dist');
const buildScript = path.join(__dirname, 'scripts', 'build.mjs');

// Ensure bundle.js is always present on cold start before serving requests.
if (fs.existsSync(siteDir) && fs.existsSync(buildScript) && !fs.existsSync(path.join(siteDir, 'bundle.js'))) {
  execFileSync(process.execPath, [buildScript], { stdio: 'inherit' });
}

const staticDir = fs.existsSync(path.join(siteDir, 'bundle.js')) ? siteDir : distDir;

app.use(
  express.static(staticDir, {
    etag: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.glb')) {
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      } else if (filePath.includes(`${path.sep}vendor${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    },
  }),
);

// Only serve index.html for navigation routes; return 404 for missing asset files.
app.get(/.*/, (req, res) => {
  if (path.extname(req.path)) {
    res.status(404).end();
    return;
  }
  res.sendFile(path.join(staticDir, 'index.html'));
});

app.listen(port, host, () => {
  console.log(`Booboink server running at http://${host}:${port}`);
});
