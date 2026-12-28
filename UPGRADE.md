# Revamp v2 — 操作及升級指南

## 架構與使用

原有 1,295 條預設影片、搜尋、按台循環播放、觀看紀錄、續播、收藏、主題及時間限制保留。

| 檔案 | 用途 |
|---|---|
| `index.html` | 網頁結構 |
| `css/app.css` | 版面、深淺色 |
| `data/catalog.json` | 預設片單、片集包、時長 |
| `js/bootstrap.js` | 載入資源及 PWA 更新提示 |
| `js/storage.js` | 本機設定、PIN、備份驗證 |
| `js/app.js` | 搜尋、播放器、觀看紀錄、家長介面 |
| `js/cloud.js` | Supabase 驗證、同步、衝突及復原 |
| `js/settings.js` | 儲存設定及啟動 |
| `manifest.webmanifest`, `sw.js` | PWA 安裝及離線介面 |

- 本機：PIN、觀看進度、收藏、讚、訂閱、主題、今日計時、片單及家庭設定副本。
- 雲端：共用片單、平日及週末限時、睡眠時段、鎖台、音效。家長必須登入並獲 household membership 才能修改。
- 網站預設使用 household 1，其片單及規則仍公開可讀（小朋友不用登入）；不是私密家庭資料庫。其他 household 只可由其成員讀取。暫未提供切換或新增家庭 UI。
- 網絡故障保留本機副本；舊 schema 唯讀。同步不是即時推送，重新開啟或按「重新同步」讀取更新。
- 過期雲端版本會被拒絕。先匯出本機備份，再重新同步並選擇保留本機或接受雲端。每次成功雲端寫入保存上一版本，可恢復上一個雲端版本（恢復也產生新版本）。

## 家長 PIN 和備份

首次設定 6 至 12 位數字 PIN；已修改的原版 PIN 會轉為加鹽 PBKDF2 雜湊並刪除明文。原本預設 `1234` 不保留。五次錯誤後暫停 60 秒。這只是本機限制，不能防止懂得清除瀏覽器儲存或操作開發者工具的人。

新同步碼 BTV2 不含 PIN 或登入憑證，可匯入舊 BTV1（忽略密碼），驗證影片 ID、重複資料及設定。舊 BTV1 可能含原密碼，不要分享。雲端憑證存於分頁 sessionStorage；關閉分頁後通常須重新登入。Publishable key 不是秘密；不要把 service-role key 或 secret key 放進網站。

## Supabase 升級（必須在正式合併前完成）

1. 在 Supabase Dashboard 確認專案，先備份 `household`、`videos` 及原 schema，妥善私下保存。
2. 在 Authentication → Users 核對家長帳戶 UUID，關閉公開註冊。不要把帳戶 UUID 或登入資料推到 public GitHub。
3. 用 SQL Editor 開啟 `supabase/upgrade-v2.sql`，只替換 `declare parent_id uuid := ...` 該行的全零 UUID，保留下面的全零 UUID 檢查。原片單保持不變；遷移增加 membership、版本、歷史及 RPC，收回舊版直接寫入權限。未替換 UUID 會故意失敗，整個遷移在 transaction 執行。
4. 先於測試專案確認匿名可讀 household 1、匿名及非成員不能寫、家長可寫、舊版本回覆 409、恢復上一版成功。正式專案執行後才合併前端新版。
5. 第二位家長需管理員明確加入 `household_members`；不開放任意 authenticated 使用者寫入。

原版前端在新 schema 上仍可讀 household 1，但舊寫入已禁止。Git rollback 不會回復 Supabase schema 或資料；必須獨立保留資料庫備份，避免重新開放舊有寬鬆權限。完整原 Git backup 位於 `backup-before-improvements-2026-12-27`。

若將來 rollback 前端，使用者裝置上的 v2 Service Worker 可能仍提供快取。先取消註冊該網站的 Service Worker 並清除該網站的 Cache Storage（保留 Local Storage，避免遺失本機記錄）。資料庫必須由管理員按備份及需要的寫入權限復原；不要直接重跑原 `schema.sql`。

## 安裝與測試

GitHub Pages 從 branch 根目錄提供網站，不需 build。用 HTTPS 或 localhost，不要雙擊 HTML。

```sh
node --test tests/core.test.cjs
node tests/server.cjs
```

本機開啟 `http://127.0.0.1:4173`。瀏覽器測試：

```sh
npm install --no-save @playwright/test@1.56.1
npx playwright install chromium
npx playwright test
```

GitHub Actions 執行 Node、Playwright，以及獨立 PostgreSQL 16 容器中的遷移、權限、衝突和還原測試。PostgreSQL 使用模擬 Auth 角色，不是正式 Supabase。實際 YouTube 播放及 Supabase 端對端測試須獨立驗證。

Safari / Android / Chrome / Edge 使用加入主畫面或安裝 App。PWA 快取介面和片單，但 YouTube 仍須連線。更新等待舊頁面關閉才啟用。

## 使用限制

App 只控制自己的白名單，不完全控制 YouTube 官方播放器、外部連結、瀏覽器或作業系統，亦不阻擋廣告。嚴格限制離開 App，需配合 iOS 引導使用、Android 螢幕固定或受限模式。影片可能被刪除、設為私人或禁止嵌入，請選擇其他影片。遵守 [YouTube 服務條款](https://www.youtube.com/t/terms)，影片版權屬原上傳者。
