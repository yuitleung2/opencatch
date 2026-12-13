# OpenCatch

OpenCatch 是香港夾公仔機店舖指南的概念驗證版本。介面支援繁體中文及英文切換，並提供店舖搜尋、機台刊登、管理員審核、商品交易及管理工具。

## 開始使用

直接開啟 `index.html` 即可使用本機 JSON 模式，毋須建置或安裝套件。要將資料放到線上 PostgreSQL，使用 Supabase 設定下方的雲端模式。

### 設定 Supabase 雲端資料庫

1. 在 [Supabase](https://supabase.com/) 建立一個 Project。香港用戶可選擇 Singapore 等鄰近區域（若你的方案提供）。
2. 打開 Project 的 SQL Editor，貼上並執行 [`supabase-schema.sql`](./supabase-schema.sql)。它會建立或更新資料表、使用者角色、個人檔案、收藏清單、商品庫存、站內訊息、審核流程及 Row Level Security（RLS）政策。已存在的店舖會保留並視為已批准；現有交易刊登會保留並以交換方式顯示。重新執行此檔案可套用後續 schema 更新。
3. 在 Project 的 Connect 對話框或 Settings → API Keys 頁面複製 Project URL 和 **publishable key**（舊專案的 `anon` key 亦可），填入 [`supabase-config.js`](./supabase-config.js)：

   ```js
   window.OPEN_CATCH_SUPABASE = {
     url: "https://你的-project-id.supabase.co",
     anonKey: "你的公開 anon key"
   };
   ```

   **切勿**放入 `service_role` 或 secret key。瀏覽器裡的公開 anon key 不是密碼；資料安全依賴 SQL 中的 RLS 政策。
4. 透過本機靜態伺服器或網站託管服務，以 `http://` 或 `https://` 開啟 `index.html`。設定完成後，畫面會顯示 Supabase 連線狀態。
5. 在 Supabase Authentication 設定 Email 登入方式及 Site URL／Redirect URLs。將部署後的完整網站網址（例如 `https://yuitleung2.github.io/opencatch/`）加入 Redirect URLs；若用本機伺服器測試，也加入實際使用的 localhost 網址。確認電郵會返回註冊或登入時所在的網站頁面。
6. 要啟用用戶名稱登入，從 repository 根目錄部署 Edge Function（先安裝 Supabase CLI，並連結至你的 project）：

   ```powershell
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase functions deploy username-login
   ```

   `supabase/config.toml` 已為此函式關閉 Gateway JWT 驗證；函式仍會以私密的 server-side service-role key 查找用戶名稱，並交由 Supabase Auth 驗證密碼。Supabase Edge Runtime 會提供專案環境變數；不要把 service-role key 複製到網站或提交到 Git。預設只接受 `https://yuitleung2.github.io` 網站來源；若部署在其他網域，請在函式 secrets 設定逗號分隔的 `ALLOWED_ORIGINS`，例如 `supabase secrets set ALLOWED_ORIGINS=https://example.com`，然後重新部署。
7. 註冊帳戶時需要輸入電郵及用戶名稱（3 至 30 個英文字母、數字或底線）。登入時可使用用戶名稱或電郵。若未收到或原有確認連結失效，返回登入模式輸入註冊電郵，再按「重新發送確認電郵」。重新發送的連結使用目前網站網址；Supabase Redirect URLs 必須包含此網址。
8. 在 SQL Editor 將你的帳戶設定用戶名稱並提升為管理員，將下方查詢中的電郵和用戶名稱換成自己的資料後執行。只有你確認擁有該帳戶後才執行：

   ```sql
   update public.profiles p
   set username = lower('your_username'),
       role = 'admin'
   from auth.users u
   where p.id = u.id
     and lower(u.email) = lower('you@example.com');
   ```

   新註冊帳戶預設為一般用戶。管理員角色只可透過 Supabase SQL Editor 設定，不可由前端自行提升。之後以該管理員帳戶重新登入即可審核店舖、機台刊登及管理其他內容。店舖主／機台機主／一般用戶是公開社群身份，與管理員權限分開。
9. 管理員可在「快速搜尋」按「匯入舊版 shops.json」，選取原有店舖 JSON。相同 ID 會略過，不會覆蓋線上資料。

若 Supabase 尚未設定，應用程式保留原本的 JSON 檔案匯入／儲存模式。Supabase 已設定但連線失敗時，畫面會顯示錯誤，不會假裝資料已成功儲存。
新增夾公仔機需登入及 Supabase 雲端模式；一般用戶提交後須待管理員審核。

## 在手機開啟網站

這是響應式網站，不是需要從 App Store 或 Google Play 安裝的原生手機 App。可用 GitHub Pages 免費託管，再用手機瀏覽器開啟：

1. 將專案推送到 GitHub repository。
2. 如果 **Settings → Pages** 顯示「Upgrade or make this repository public」，請到 **Settings → General → Danger Zone → Change repository visibility → Make public**，依提示確認。這會公開 repository 內的所有原始碼及檔案；若不希望公開，請改用支援 private repository 的其他靜態網站託管服務。
3. 開啟 **Settings → Pages**。
4. 在 **Build and deployment** 選擇 **Deploy from a branch**，分支選 `main`、資料夾選 `/(root)`，再按 **Save**。若你把專案放在 repository 的子資料夾，請將 `index.html` 等網站檔案移到 repository 根目錄，或改用 GitHub Actions 部署。
5. 等待 Pages 部署完成；部署頁面會顯示網站網址，通常是 `https://<github-username>.github.io/<repository-name>/`。
6. 在手機開啟該網址。iPhone 可在 Safari 使用「分享 → 加入主畫面」；Android 可在 Chrome 選單使用「安裝應用程式」或「加到主畫面」，選項會因瀏覽器版本而異。

GitHub Pages 網站預設可公開瀏覽，即使來源 repository 是 private，也不代表網站內容私密（企業方案的存取限制設定除外）。`supabase-config.js` 只應放公開 publishable/anon key，絕不可放入 `service_role` 或 secret key。訪客可搜尋公開內容；提交店舖或交易資料需要登入，並受本 README 的「帳戶角色及線上權限」政策限制。

## 帳戶角色及線上權限

- Supabase Email／密碼登入；新帳戶預設為一般用戶。管理員由專案擁有人在 SQL Editor 提升。
- `shops`：所有人可搜尋已批准店舖；登入用戶可提交店舖，亦可編輯任何已批准店舖，修改會重新進入待審核狀態。只有提交者或管理員可刪除店舖；管理員可管理所有店舖及匯入舊資料。
- `machine_listings`：登入用戶可提交單部機台（名稱／型號、類型、位置、商品及聯絡方法）；管理員審核通過後，資料及聯絡方法會公開。提交者可刪除自己的刊登。
- `profiles`：登入者可編輯自己的公開名稱、社群身份和聯絡方式；管理員權限不能由使用者自行修改。店舖主、夾公仔機機主及一般用戶身份不會授予管理權限。
- `public_profiles`：公開名稱和社群身份可供瀏覽；只有使用者勾選公開聯絡方式後，聯絡資料才會顯示。登入者只可讀取自己的私人聯絡資料。
- `user_favorites`：登入者可收藏店舖及單部機台，資料同步至帳戶並預設只有本人可讀。使用者可在個人檔案主動開啟公開分享；連結使用隨機私密 token，公開讀取由資料庫函式檢查，關閉分享後立即失效。刪除店舖或機台時，相應收藏會一併清除。
- `trade_listings`：任何人可瀏覽商品庫存；登入用戶可刊登出售、交換或兩者皆可的商品，可填港幣參考價及想交換的商品，並刪除自己的刊登。新刊登不會公開個人聯絡資料，除非使用者在個人檔案選擇公開。
- `messages`：登入用戶可就商品私下傳訊息；只有寄件人及收件人能讀取訊息，收件人可標示已讀。個人檔案會顯示未讀數字提醒，並在頁面開啟時定期更新；目前不會發送電郵或手機推播通知。
- `shop_reactions`：公開讀取票數，只能透過 SQL 函式原子地增加喜歡／不喜歡票數。
- `maintenance_providers`：公開讀取；管理員可新增或管理服務商資料。
- 維修需求及廣告申請由管理員管理；聯絡資料不會公開給一般用戶。

使用者角色及店舖審核由 PostgreSQL RLS 強制執行，不只依賴隱藏前端按鈕。本機 JSON 模式不提供登入或角色安全，角色功能只適用於已設定 Supabase 的雲端模式。不要把 Service Role key 放到瀏覽器或前端檔案。

## 個人檔案、商品庫存及站內訊息

登入後開啟「個人檔案」，設定公開名稱、社群身份和聯絡方式。只有勾選「在公開檔案及商品刊登顯示此聯絡方式」，其他人才能看到該聯絡方式；不公開聯絡資料時，仍可透過商品上的「傳訊息」按鈕接收私人站內訊息。

在店舖或機台卡片選擇「收藏」，即可將項目儲存到帳戶並在個人檔案查看。收藏清單預設為私人；如要分享，請在個人資料勾選公開收藏，儲存後複製連結。訪客透過連結只能瀏覽收藏中的公開店舖及已批准機台；取消勾選並儲存即可停止分享。分享功能需要先執行最新的 `supabase-schema.sql`，並透過 HTTPS 或本機網頁伺服器開啟網站。

商品刊登支援出售、交換或兩者皆可，可選填港幣參考價格及想交換的商品。所有人可瀏覽庫存；登入用戶可在商品頁傳送訊息、在個人檔案查看收件箱及未讀數字、回覆和標示已讀。未讀數會在登入狀態下每 30 秒更新一次（頁面在背景時暫停），並非即時推播；若需要電郵、手機推播或即時聊天，需另行設定通知服務。

舊版交易刊登會保留並以交換方式顯示，既有的刊登聯絡欄位也可能繼續公開。若不希望公開舊刊登的聯絡方式，請在 Supabase Dashboard 檢視並移除該筆舊資料中的 `contact` 值。

## 相片與 JSON 格式

店舖可加入預設及自訂標籤；熱門商品專區會顯示標記為「人氣商品」、「特別商品」或「限時優惠」的店舖。每間店舖最多 3 張 JPG 相片，每張上限 2 MB。相片以 Base64 JSON 儲存在 PostgreSQL，方便 POC 匯入舊資料；大量使用時應改用 Supabase Storage，避免資料庫增長過快。

新增店舖時只需從「少於 5 部、5 至 10 部、10 至 20 部、20 至 30 部、30 部以上」選擇機台數量範圍，並必須選擇大型機、標準機或迷你機中最少一種類型。商品／店舖描述為選填。場地營運／機主類別為必填；Facebook、Instagram 及電子充電器出租資訊為選填。重新執行最新 SQL 後，現有雲端店舖會依原有 `machine_count` 自動更新 `machine_count_range`，並依分類數量推斷機台類型；舊版 JSON 店舖則會在載入時自動分類。

沒有分類數量的舊店舖不會猜測機台類型；編輯這些店舖時需選擇最少一種類型。

管理員匯入的店舖可將未公開的 24 小時營業、電子支付及機台數量設為 `null`，網站會顯示資料未提供；一般提交表格仍要求選擇。JSON 匯入可使用 `status: "pending"` 保留待審核狀態，並用 `sourceNotes` 記錄來源備註。編輯缺少資料的店舖時，需要先補齊表格必填欄位。

店舖商品可勾選一番賞、JellyCat、Chiikawai、Pokeman Card、陀螺、零食、電子產品、毛公仔及 Figures 盒，也可填寫其他商品。店舖可標記是否有場務。地址會連結至 Google 地圖，目錄亦可按地址／地區搜尋。附近搜尋會在瀏覽器取得訪客位置，按店舖座標排序；只有已填座標的店舖會出現在附近結果。新增或編輯店舖時，可在店內使用裝置定位填入座標，或手動輸入 Google Maps 座標；附近搜尋不會把訪客位置傳送至伺服器或第三方。

目錄可按香港島、九龍或新界篩選。篩選依地址中的已知地區名稱判斷；地址不完整或同時提及多個地區時，店舖可能不會出現在地區篩選結果中。店舖及投票資料的連線狀態、匯入和備份功能在側邊選單的「資料及備份」。

雲端模式需要在 Supabase 執行最新的 [`supabase-schema.sql`](./supabase-schema.sql)，以新增場務及座標欄位。緯度和經度必須同時提供或同時留空；舊店舖可先不填座標。

舊版 JSON 可在本機模式使用，也可由管理員匯入 Supabase：

```json
{
  "version": 1,
  "shops": [
    {
      "id": "unique-id",
      "name": "店舖名稱",
      "address": "香港地址",
      "latitude": 22.3193,
      "longitude": 114.1694,
      "open24Hours": true,
      "machineCount": 8,
      "machineCountRange": "5-10",
      "products": "毛公仔、公仔",
      "hasStaff": true,
      "electronicPayment": true,
      "operatorType": "venue_operator_only",
      "facebookAccount": "OpenCatchShop",
      "instagramAccount": "@opencatchshop",
      "chargerRentalAvailable": true,
      "tags": ["人氣商品"],
      "photos": []
    }
  ]
}
```

`machineCountRange` 可為 `under-5`、`5-10`、`10-20`、`20-30` 或 `30-plus`；舊版 `machineCount` 資料會載入時依數值自動分類。`operatorType` 可為 `venue_operator_only`、`venue_operator_and_machine_owner` 或 `machine_owner_only`。Facebook、Instagram、充電器租借資訊、`tags` 和 `photos` 可選；舊版店舖資料仍可開啟。下載 JSON 備份可匯出目前載入的資料；管理員資料可由管理控制台管理，亦可在 Supabase Dashboard 備份。
