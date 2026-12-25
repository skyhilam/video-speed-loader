# 極速影載 Video Speed Loader

Chrome Manifest V3 擴充功能，為網上影片提供**並發分段預載**同**本地持久快取**，加快載入，並減少重新整理後要再等緩衝嘅情況。

目前版本：**0.3.1**

## 功能

- 攔截並預載 HLS（`.m3u8` / `.ts` / `.m4s`）、DASH、Bilibili、一般非 UMP YouTube `/videoplayback`，以及直接 MP4/WebM。
- 喺滑動視窗內多線程預載後續分片，並以 In-Flight 去重避免重複請求。
- 快取寫入 IndexedDB；容量上限按**每個網站（Origin）獨立計算**。
- Popup 可開關全域／本站加速、調整單站容量、並發數同預載段數，並顯示命中率同用量。

## 下載同安裝

試用包下載：

- 直接下載：[video-speed-loader-0.3.1.zip](https://github.com/skyhilam/video-speed-loader/releases/download/v0.3.1/video-speed-loader-0.3.1.zip)
- 所有版本：[Releases](https://github.com/skyhilam/video-speed-loader/releases)

Chrome **無法**直接打開 zip 或以一撳方式安裝呢個擴充功能。請用未封裝方式載入：

1. 解壓 zip，會得到 `video-speed-loader-0.3.1` 資料夾（入面有 `manifest.json`）。
2. 喺 Chrome 打開 `chrome://extensions`。
3. 啟用右上角「開發人員模式」（Developer mode）。
4. 撳「載入未封裝項目」（Load unpacked）。
5. 揀解壓出嚟、入面有 `manifest.json` 嘅資料夾。

之後版本嘅 zip 同樣會解壓成 `video-speed-loader-<version>/`，根目錄包含 `manifest.json`。

### 本機建置

需要 Node.js 24 或以上。

```bash
npm ci
npm run build
```

然後喺 `chrome://extensions` 載入未封裝嘅 `dist/` 目錄。

載入後打開有影片嘅網頁，撳工具列上嘅「極速影載」即可開關加速同查看本站快取。

## 已知限制

- **DRM 加密串流**（Widevine / FairPlay / PlayReady）不作快取介入。
- **YouTube UMP / SABR** 複合協議串流不作快取介入。
- 跨源直接 MP4/WebM 會經 Background Range 拉取，並發上限固定為 2。

## 開發同驗證

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

建置完成後，`package.json`、`manifest.json` 同 `dist/manifest.json` 嘅版本號必須一致。CI 會執行上述指令，並把建置結果打包成 `video-speed-loader-<version>.zip`（解壓後係一個根目錄含 `manifest.json` 嘅資料夾）。

## 授權

本專案以 **MITNC-1.0**（`LicenseRef-MITNC-1.0`）授權，全文見 [LICENSE](LICENSE)。
