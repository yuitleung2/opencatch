# OpenCatch

OpenCatch 是香港夾公仔機店舖指南的概念驗證版本。介面支援繁體中文及英文切換，並提供店舖搜尋、新增店舖、熱門商品、機台支援／維修及廣告申請等功能。機台租賃及商品交易專區暫時顯示籌備中提示。

## 開始使用

直接開啟 `index.html` 即可使用本機 JSON 模式，毋須建置或安裝套件。要將資料放到線上 PostgreSQL，使用 Supabase 設定下方的雲端模式。

### 設定 Supabase 雲端資料庫

1. 在 [Supabase](https://supabase.com/) 建立一個 Project。香港用戶可選擇 Singapore 等鄰近區域（若你的方案提供）。
2. 打開 Project 的 SQL Editor，貼上並執行 [`supabase-schema.sql`](./supabase-schema.sql)。它會建立所需資料表、索引約束、投票函式及 Row Level Security（RLS）政策。
3. 在 Project 的 Connect 對話框或 Settings → API Keys 頁面複製 Project URL 和 **publishable key**（舊專案的 `anon` key 亦可），填入 [`supabase-config.js`](./supabase-config.js)：

   ```js
   window.OPEN_CATCH_SUPABASE = {
     url: "https://你的-project-id.supabase.co",
     anonKey: "你的公開 anon key"
   };
   ```

   **切勿**放入 `service_role` 或 secret key。瀏覽器裡的公開 anon key 不是密碼；資料安全依賴 SQL 中的 RLS 政策。
4. 透過本機靜態伺服器或網站託管服務，以 `http://` 或 `https://` 開啟 `index.html`。設定完成後，畫面會顯示 Supabase 連線狀態。
5. 在「快速搜尋」按「匯入舊版 shops.json」，選取原有店舖 JSON。相同 ID 會略過，不會覆蓋線上資料。

若 Supabase 尚未設定，應用程式保留原本的 JSON 檔案匯入／儲存模式。Supabase 已設定但連線失敗時，畫面會顯示錯誤，不會假裝資料已成功儲存。

## 在手機開啟網站

這是響應式網站，不是需要從 App Store 或 Google Play 安裝的原生手機 App。可用 GitHub Pages 免費託管，再用手機瀏覽器開啟：

1. 將專案推送到 GitHub repository。
2. 如果 **Settings → Pages** 顯示「Upgrade or make this repository public」，請到 **Settings → General → Danger Zone → Change repository visibility → Make public**，依提示確認。這會公開 repository 內的所有原始碼及檔案；若不希望公開，請改用支援 private repository 的其他靜態網站託管服務。
3. 開啟 **Settings → Pages**。
4. 在 **Build and deployment** 選擇 **Deploy from a branch**，分支選 `main`、資料夾選 `/(root)`，再按 **Save**。若你把專案放在 repository 的子資料夾，請將 `index.html` 等網站檔案移到 repository 根目錄，或改用 GitHub Actions 部署。
5. 等待 Pages 部署完成；部署頁面會顯示網站網址，通常是 `https://<github-username>.github.io/<repository-name>/`。
6. 在手機開啟該網址。iPhone 可在 Safari 使用「分享 → 加入主畫面」；Android 可在 Chrome 選單使用「安裝應用程式」或「加到主畫面」，選項會因瀏覽器版本而異。

GitHub Pages 網站預設可公開瀏覽，即使來源 repository 是 private，也不代表網站內容私密（企業方案的存取限制設定除外）。`supabase-config.js` 只應放公開 publishable/anon key，絕不可放入 `service_role` 或 secret key。公開網站亦會讓訪客使用前端提供的提交功能，請先了解本 README 的「線上資料及權限」說明。

## 線上資料及權限

- `shops`：公開讀取及新增；不能由公開用戶更新或刪除既有店舖。
- `shop_reactions`：公開讀取票數，只能透過 SQL 函式原子地增加喜歡／不喜歡票數。
- `maintenance_providers`：公開讀取及新增；服務商聯絡方式會公開顯示。
- `maintenance_requests` 及 `advertisements`：任何訪客可提交，但公開用戶不能讀取提交內容。管理員可在 Supabase Dashboard 檢視及審核，避免把聯絡方式公開給所有人。

此 POC 未有登入及防濫用機制，因此任何人都可以新增店舖、服務商或提交申請。公開上線前，建議增加登入、驗證碼或伺服器端審核。不要把 Service Role key 放到瀏覽器或前端檔案。

## 相片與 JSON 格式

店舖可加入預設及自訂標籤；熱門商品專區會顯示標記為「人氣商品」、「特別商品」或「限時優惠」的店舖。每間店舖最多 3 張 JPG 相片，每張上限 2 MB。相片以 Base64 JSON 儲存在 PostgreSQL，方便 POC 匯入舊資料；大量使用時應改用 Supabase Storage，避免資料庫增長過快。

舊版 JSON 可在本機模式使用，也可匯入 Supabase：

```json
{
  "version": 1,
  "shops": [
    {
      "id": "unique-id",
      "name": "店舖名稱",
      "address": "香港地址",
      "open24Hours": true,
      "machineCount": 8,
      "products": "毛公仔、公仔",
      "electronicPayment": true,
      "tags": ["人氣商品"],
      "photos": []
    }
  ]
}
```

`tags` 和 `photos` 為可選欄位，舊版店舖資料仍可開啟。下載 JSON 備份可匯出目前載入的資料；維修需求及廣告申請受 RLS 保護，管理員應從 Supabase Dashboard 備份或檢視。
