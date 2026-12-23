# 冰箱剩餘食材拯救器

勾選快過期的食材、設定剩餘天數，依緊急程度配對懶人料理，並支援透過 Gemini 查詢冷藏／冷凍保存天數與 Google 帳號雲端同步。

## 免費部署到 Render（免綁信用卡）

1. 在 Google AI Studio 點擊上方 **GitHub** 分頁，將專案同步到你的 GitHub 儲存庫。
2. 前往 [Render](https://render.com/) 使用 GitHub 登入。
3. 點選 **New → Web Service**（或 **Blueprint** 直接讀取 `render.yaml`），選擇剛剛同步的儲存庫。
4. 若手動設定 **Web Service**，請確認以下欄位：
   - **Instance Type**：`Free`
   - **Build Command**：`npm install --include=dev && npm run build`
   - **Start Command**：`npm start`
   - **Health Check Path**：`/api/health`
5. 在 **Environment Variables** 新增：
   - `GEMINI_API_KEY`：填入你的 Google AI Studio API 金鑰（可於 AI Studio 取得）
   - `NODE_ENV`：`production`
6. 部署完成後，會得到一個免費的 `https://xxx.onrender.com` 網址。

### 讓 Google 登入在 Render 網址正常運作

前往 [Firebase Console](https://console.firebase.google.com/) 開啟本專案（`firebase-applet-config.json` 內的 `projectId`）：
- **Authentication → Settings → Authorized domains → Add domain**
- 加入你的 Render 網域（例如 `xxx.onrender.com`，不要加 `https://`）。

> 提醒：Render 免費方案閒置約 15 分鐘會進入休眠，下次開啟需要數十秒喚醒；這是正常現象。

## 本機開發

```bash
npm install
cp .env.example .env # 填入 GEMINI_API_KEY
npm run dev
```
