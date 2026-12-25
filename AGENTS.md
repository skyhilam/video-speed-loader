# 極速影載（Video Speed Loader）專案指引

## 專案目標

Chrome Manifest V3 擴充功能，專為網上影片載入加速及解決刷新重載問題而設：

- **並發分段預載**：攔截 HLS（`.m3u8` / `.ts` / `.m4s`）、DASH、Bilibili、一般非 UMP YouTube `/videoplayback` 及直接 MP4/WebM，於滑動視窗內多線程預載後續分片，並提供真 In-Flight 並發去重。
- **平台限制說明**：DRM 加密串流（Widevine / FairPlay / PlayReady）及 YouTube UMP / SABR 複合協議串流不作快取介入；容量上限為**每個網站（Origin）獨立計算**，Popup 會清楚區分本站用量與全域統計。
- **安全與橋接**：`MAIN` 與 `ISOLATED` 以一次性 `MessagePort` 私密通訊（絕不向 `MAIN` 洩漏 `disabledOrigins`，亦不讀寫頁面 `localStorage`）；Background 跨源 Range 拉取內建 SSRF、MIME、串流大小上限與轉址重驗防護。
- **平台與權限說明**：`host_permissions: ["<all_urls>"]` 支援無需逐站授權嘅自動加速與跨源無 CORS 拉取；使用 `activeTab`（已移除冗餘 `tabs` 權限）。
- **跨源代理限制**：為免觸發 CORS 紅字，跨源直接 MP4/WebM 走 Background Range 拉取（並發上限固定為 2）；`src/`、`tests/`、`scripts/` 與 CSS/HTML 均嚴格控制在 150 行或以下。

## 目錄結構

- `src/shared/`：零瀏覽器依賴之純函式與型別（URL 正規化、媒體分類、HLS 解析、LRU 規劃、診斷計數）
- `src/cache/`：IndexedDB 自癒連線、游標淘汰、原子分片寫入、世代號與 MP4 分塊清單
- `src/prefetch/`：In-Flight 去重註冊表、HLS 滑動視窗預載器、MP4 Range 預載器
- `src/interceptors/`：Fail-open `fetch` 與 `XMLHttpRequest` 攔截器（支援相對路徑、同步 XHR 旁路、`blob` 與嚴謹 `abort`）
- `src/content/`：`MAIN` 與 `ISOLATED` 雙世界入口及 `MessagePort` 橋接
- `src/background/`：Service Worker SSRF 防護、設定序列化、分 frame 統計聚合與跨源輔助拉取
- `src/popup/`：控制面板 UI（禁用 `innerHTML`，兩段式清除確認，完整鍵盤與 ARIA 支援）
- `scripts/`：圖示生成腳本（純 `node:zlib`）及 `esbuild` 封裝腳本
- `tests/`：使用 Node 24 原生 `node --test` 之單元與攔截器整合測試

## 開發規範

- **最少依賴**：保持 `dependencies` 為空，零 runtime 依賴。
- **語言**：所有註解與文件必須使用香港繁體中文。
- **程式碼風格**：單引號、必加分號、`comma-dangle: 'always-multiline'`、行寬上限 100、禁用 `var`。
- **檔案大小**：所有程式碼檔案嚴格不可超過 150 行（由 ESLint `max-lines` 把關）。
- **安全禁令**：禁用 `any`、`eval()`、`new Function()`、`innerHTML`、`outerHTML`。
- **建置禁令**：不可刪除 `dist/`、`build/`、`node_modules/` 或 `.git/`；建置腳本只作原地覆寫。

## 驗證指令

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
