import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { build } from 'esbuild';

const DIST_DIR = resolve('dist');

const BUNDLES = [
  {
    entryPoints: [resolve('src/content/mainEntry.ts')],
    outfile: resolve(DIST_DIR, 'content/main.js'),
    format: 'iife',
  },
  {
    entryPoints: [resolve('src/content/isolatedEntry.ts')],
    outfile: resolve(DIST_DIR, 'content/isolated.js'),
    format: 'iife',
  },
  {
    entryPoints: [resolve('src/background/index.ts')],
    outfile: resolve(DIST_DIR, 'background/index.js'),
    format: 'esm',
  },
  {
    entryPoints: [resolve('src/popup/popup.ts')],
    outfile: resolve(DIST_DIR, 'popup/popup.js'),
    format: 'esm',
  },
];

const STATIC_FILES = [
  { from: resolve('manifest.json'), to: resolve(DIST_DIR, 'manifest.json') },
  { from: resolve('src/popup/popup.html'), to: resolve(DIST_DIR, 'popup/popup.html') },
  { from: resolve('src/popup/popup.css'), to: resolve(DIST_DIR, 'popup/popup.css') },
  { from: resolve('src/popup/controls.css'), to: resolve(DIST_DIR, 'popup/controls.css') },
  { from: resolve('src/popup/switch.css'), to: resolve(DIST_DIR, 'popup/switch.css') },
];

function assertVersionSync() {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(resolve('manifest.json'), 'utf8'));
  if (pkg.version !== manifest.version) {
    throw new Error(`版本不一致：package.json=${pkg.version} manifest.json=${manifest.version}`);
  }
}

function ensureOutputDirs() {
  // 僅建立輸出子資料夾並原地覆寫檔案，絕不刪除 dist/
  for (const dir of ['content', 'background', 'popup', 'icons']) {
    mkdirSync(resolve(DIST_DIR, dir), { recursive: true });
  }
}

async function runBuild() {
  assertVersionSync();
  ensureOutputDirs();
  for (const bundle of BUNDLES) {
    await build({
      entryPoints: bundle.entryPoints,
      outfile: bundle.outfile,
      format: bundle.format,
      bundle: true,
      target: 'chrome120',
      platform: 'browser',
      sourcemap: false,
      minify: false,
    });
  }
  for (const asset of STATIC_FILES) {
    copyFileSync(asset.from, asset.to);
  }
  console.log('已成功建置擴充功能至 dist/');
}

runBuild().catch((error) => {
  console.error('建置失敗：', error);
  process.exitCode = 1;
});
