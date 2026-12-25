import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const VERSION = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version;
const STAGE = `video-speed-loader-${VERSION}`;
const ZIP_NAME = `${STAGE}.zip`;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`${command} 失敗，結束碼 ${result.status}`);
  }
}

function writeInstallNotes() {
  const text = [
    `極速影載 Video Speed Loader ${VERSION}`,
    '',
    'Chrome 唔可以直接打開 zip 安裝。請咁做：',
    '',
    `1. 解壓呢個 zip，會得到 ${STAGE} 資料夾。`,
    '2. 喺 Chrome 打開 chrome://extensions',
    '3. 打開右上角「開發人員模式」',
    '4. 撳「載入未封裝項目」，揀解壓出嚟、入面有 manifest.json 嘅資料夾。',
    '',
  ].join('\n');
  writeFileSync(resolve(STAGE, 'INSTALL.txt'), text);
}

function assertZipShape() {
  const listed = spawnSync('unzip', ['-l', ZIP_NAME], { encoding: 'utf8' });
  if (listed.status !== 0) {
    throw new Error('無法讀取 zip 內容');
  }
  const manifestPath = `${STAGE}/manifest.json`;
  if (!listed.stdout.includes(manifestPath)) {
    throw new Error(`zip 必須包含 ${manifestPath}`);
  }
}

mkdirSync(STAGE, { recursive: true });
cpSync(resolve('dist'), resolve(STAGE), { recursive: true, force: true });
writeInstallNotes();
run('zip', ['-r', ZIP_NAME, STAGE]);
assertZipShape();
console.log(`已打包 ${ZIP_NAME}`);
