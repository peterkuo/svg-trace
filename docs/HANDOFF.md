# svg-trace 專案交接

> 狀態：**`v001 · Beta` 已完成本機交付與驗收，待 GH 發布員統一建倉發布。**（嚴守新 App 首發 GH 單線解耦原則，本對話未執行 `gh repo create`、`git push` 或 Pages 啟用。）

## 目標與使用情境

- 產品：**圖片轉向量 SVG 描圖器（SVG Vectorizer / `svg-trace`）**
- 定位：通用型純本機點陣圖轉可無限縮放 SVG 向量圖工具，特別適合手寫簽名、印章、線稿與簡潔圖示。不屬硬地區限定 App，無 `data-region` 標記。
- 核心流程：支援拖放 PNG / JPG / WebP / GIF / BMP、選檔或剪貼簿貼上（`Ctrl+V` / `⌘V`），並內建 3 張本機程式產生範例圖（簽名、印章、幾何圖示，真實走同一條描圖管線）。提供黑白閾值（含 Otsu 自動閾值與反轉）、透明去背／純白背景、雜訊平滑（去除紙紋與雜點）、筆畫簡化（RDP）與輸出顏色調整（4 色快捷＋自訂取色），左右同步縮放／拖曳對照原圖與向量預覽，一鍵複製 SVG 原始碼或下載 `.svg` 檔，底部可展開檢視乾淨 SVG 原始碼。
- 隱私底線：100% 本機離線運算，零上傳、零帳號、零外部執行期 CDN；單檔 `offline.html` 斷網完整可用。

## 使用者已確認的偏好、專案例外及原因

- 本次為使用者全權授權的自主開發交付：`v001 · Beta`（`version.js` 維持 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta · by TaiOne` 純文字、不可點擊）。
- Beta 首版提供完整 `zh-TW`（繁體中文）與 `en`（英文）介面，其餘 16 語系保留完整共用庫說明／更新／安裝／回饋文案並安全回退英文介面詞彙；`tools/directory-names.json` **已填齊 18 語系簡短在地名稱**，方便公關批次收錄。
- 依 `R053` 分享二分原則與全站許願箱規範：「？」說明頁內提供純工具連結分享按鈕（不夾帶圖片或私人參數），底部保留低調「回報問題／建議／敲碗」連結指向 `https://peterkuo.github.io/webApps/feedback/?app=svg-trace&v=v001&lang=<code>`，並保留於 `offline.html` 與 `verify.mjs`／`history.mjs` 精確前綴白名單。
- 轉正式版（移除 `Beta` 標記）前待補：補齊其餘 16 語系產品內文翻譯與 5 角色黑盒假人驗貨（Persona QA）畢業考。

## 施工前查核與適用條件

- 查核日期：2026-12-26（本機新專案，依 `C:\projects\webApp\AGENTS.md`、`webapp-kit/AGENTS.md`、`publishing.md`、`docs/TASTE.md`、`languages.md` 核對）。
- 主要裝置：桌面與手機雙棲（桌機左右雙欄對照；手機預設聚焦向量單欄並提供「並排／原圖／向量」切換、所有按鈕 ≥ 44×44px 觸控熱區）。
- 必要硬體：無（可選拖放、選檔、貼上剪貼簿）。無 Siri 捷徑、無音效。

## 檔案分工、資料保存、版本與快取機制

- `tracer.js`：零依賴純 JS 向量化引擎（白底 alpha 合成灰階、Otsu 自動閾值、可分離方框模糊與 3×3 多數決濾波、含鞍點消歧的精確邊界追蹤迴圈、簽名面積雜點與針孔過濾、保留銳角 Laplacian 平滑、閉迴圈 RDP 簡化、保留銳角 Catmull-Rom 三次貝茲擬合、精簡 `fill-rule="evenodd"` SVG 輸出）。
- `samples.js`：本機 Canvas 程式產生之 3 張點陣範例圖（`signature`、`seal`、`geometry`），含微紙紋與雜點以示範去雜訊效果。
- `app.js`：介面連動、同步縮放／平移、拖放與貼上載入、非同步 `requestAnimationFrame` 防抖重描（含 `visibilitychange` 清理）、剪貼簿複製（含 `execCommand` 降級）與 `#toast`（`popover="manual"`，R098）、`.svg` 下載、語系與 `#feedback` 連結更新。
- `locales.js`：完整 18 語系共用文案＋完整 `zh-TW`/`en` 產品文案（其餘 16 語系 Beta 期採英文回退，確保無缺鍵）。
- `style.css`：暖亞麻色紙質感（`#f5f3ec`／`#fffef9`／`#345747`）、純 CSS `conic-gradient` 透明棋盤格（無 `url()`）、等寬數字防抖動、安全區頂端留白、`prefers-reduced-motion` 支援。
- `localStorage` 僅保存 `svg-trace.language`（手動語系）與 `svg-trace.prefs`（透明背景與檢視模式），全部以 `try/catch` 包裹防損毀或無痕錯誤。
- `sw.js`：雙軌快取隔離（`browser` 自動查版／`manual` 主畫面手動更新），已預快取 `./tracer.js` 與 `./samples.js`；未預快取 `./history/`。
- 版號：`version.js` 為 `v001`；`offline.html` 由 `node tools/prepare-preview.mjs` 建置並與來源同步。

## 單檔離線版產生與驗收、授權和素材來源

- 單檔 `offline.html` 已由 `node tools/prepare-preview.mjs` 建置，內嵌 `style.css`、`version.js`、`locales.js`、`tracer.js`、`samples.js`、`app.js` 與完整 MIT 授權，保留 `#feedback` 白名單連結，無外部執行期請求。
- 圖示 `icons/app-180.png`、`app-192.png`、`app-512.png` 由 `tools/icons.mjs` 原創繪製（貝茲曲線與錨點）。
- 詳見 `docs/RIGHTS.md` 與 `LICENSE`。

## 本機預覽、測試、建置及發布指令

```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

跨專案檢查（於 `C:\projects\webApp\webapp-kit` 執行）：

```sh
node tools/stability-lint.mjs svg-trace
node tools/stability-smoke.mjs svg-trace --wait 180
```

## GitHub 儲存庫、分支、Pages 來源、正式網址（待 GH 發布員接手）

- 本機分支：`main`（已完成本機乾淨 `git commit`，尚無 remote）。
- 預計儲存庫：`peterkuo/svg-trace`（公開，Pages 來源 `main` 根目錄）。
- 預計正式網址：`https://peterkuo.github.io/svg-trace/`
- 預計公開清單：`tools/directory-names.json` 已填齊 18 語系名稱，待 GH 發布員建倉推送、啟用 Pages、線上驗收並投遞 `directory-queue`。
- 英文 GitHub About 建議：`Convert PNG/JPG signatures, stamps, line art, and simple icons into clean SVG paths offline.`
- GoatCounter 端點：沿用 `https://taione.goatcounter.com/count`，限定正式站 `/svg-trace/` 及其 `index.html`，尚未上線故尚未收件。

## 共用測試清單

- 已於 `webapp-kit` 執行 `node tools/catalog.mjs --add svg-trace` 登記 Local 清單（待正式站上線後由 GH 發布員同步公開目錄與刷新）。

## 已測項目與結果、實機待測項目

- `node tools/prepare-preview.mjs`：PASS（`Preview v001`）。
- `node --test tools/verify.mjs`：PASS（20/20，含 18 語系、單檔離線、快取、歷史隔離、GoatCounter、18 語目錄名、SVG 引擎邊界案例與孤兒控件掃描）。
- `node ../webapp-kit/tools/stability-lint.mjs svg-trace`：PASS（`0 error(s), 0 warn(s)`）。
- `node ../webapp-kit/tools/stability-smoke.mjs svg-trace --wait 180`：PASS（`5/5 gates`）。
- 無頭瀏覽器 E2E + Hit-Test + 多語 RTL + 離線實開 + 截圖視覺審查（桌機 `1280×800`、手機 `390×844`）：PASS（0 `console.error` / `pageerror`、0 水平溢位、0 遮擋或過小按鈕、三範例與合成 PNG 匯入描圖成功、`de`/`ar` RTL 正常、`file:// offline.html` 正常、印章轉角銳化與手機並排緊湊度視覺複檢通過）。
- 實機待測：iPhone/iPad Safari 加入主畫面、Android Chrome 安裝與剪貼簿貼圖體驗、真實手機相機拍攝簽名與印章之光影閾值表現（轉正式版前補測）。

## 已知限制與下一步

- 引擎目前針對單色前景（簽名、印章、線稿、單色圖示）最佳化；多色照片或漸層海報請先轉成高對比線稿再描圖，或待後續版本評估多色分層描圖選項。
- 轉正前待補：其餘 16 語系產品內文完整翻譯與 5 角色黑盒假人驗貨（Persona QA）。
- **下一步（由 GH 發布員接手）**：建立 `peterkuo/svg-trace` 公開倉 → 推送 `main` → 啟用 Pages（`main` 根目錄）→ 線上驗收 → 投遞 `directory-queue` 同步公開目錄。

## GitHub 發布紀錄（GH 發布員）
- **發布時間**：2026-12-26T18:16:53.694Z
- **GitHub 儲存庫**：https://github.com/peterkuo/svg-trace（Public，分支 `main`）
- **Pages 來源**：`main` 根目錄（`/`）
- **正式網址**：https://peterkuo.github.io/svg-trace/
- **發布版號**：v001
- **公關佇列**：已透過 `publish-app.mjs svg-trace --sync --queue` 投遞至 `webApps` 待合批收錄。

- 2026-12-27 (v002): 依 R105/R154 補齊 `[hidden] { display: none !important; }` / `#toast:not(:popover-open):not(.show)` 防護，`stability-lint` 0 錯誤與 `stability-smoke` 8/8 通過。
