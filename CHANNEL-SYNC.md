# 官方頻道自動更新

每日 09:23 UTC 執行 GitHub Actions（香港下午 5:23；紐約冬令時間早上 4:23、夏令時間 5:23）。Actions 亦可手動執行。只讀 YouTube 官方 API 的影片資料，不下載影音，不查詢個人帳戶。Ms Rachel、Blippi Playtime、Numberblocks 官方頻道。Numberblocks 1–5 原季度不變，新片使用「🔢 Numberblocks 新片」。

## 安裝

1. 備份 Git branch 和資料庫。由管理員運行 `supabase/channel-sync.sql`（一次）。它只新增私有 schema、受限角色、已見影片紀錄及觸發器；不替換原有 PIN、設定或片單。
2. Google Cloud 啟用 YouTube Data API v3，限制 API Key 只可使用該 API。GitHub repository Actions secret 設為 `YOUTUBE_API_KEY`。
3. 在 Supabase SQL Editor 私下設定 `alter role btv_sync_runner login password 'YOUR_RANDOM_PASSWORD';`。使用獨立長隨機密碼，不要在 Git、聊天或截圖透露。
4. Supabase Connect → Session pooler → URI。將 `postgres.PROJECT_REF` 改為 `btv_sync_runner.PROJECT_REF`，替換密碼（URI 特殊字元需百分比編碼），加上 `?sslmode=require`。將完整 URI 私下存為 GitHub Actions secret `BTV_SYNC_DB_URL`。不要使用 postgres 或 service-role key。
5. 合併 `.github/workflows/channel-sync.yml` 到 main，在 Actions → YouTube channel sync → Run workflow 執行。Action 日誌只顯示頻道檢查數量及新增數量，不顯示密碼。

## 規則與失敗處理

- 只處理啟用後上載、公開、已處理、可嵌入、非即時直播且長度超過 3 分鐘的影片；短小普通影片亦會被排除。
- 每次重新檢查最近 90 天的上載資料，全部 uploads 分頁掃描，不下載影片。超過 90 天的停機須人工補查。Numberblocks 以官方 handle 驗證；另外兩個頻道同時固定已確認的 channel ID。
- 不補入啟用前的舊片，不改其他影片。以影片 ID 去重，已加入後再刪除的片不會再自動加入；手動加入也會記住。
- 每成功加入一批前儲存現有雲端版本，無新增不產生版本。與家長修改共享同一 household row lock。API 或 SQL 失敗時不寫入部分結果。
- 禁用 GitHub workflow 或將 `btv_sync_runner` 設為 `NOLOGIN` 即可暫停。原網站可繼續使用。復原請用既有的雲端版本恢復及備份，注意恢復不會清除已見 ID。
