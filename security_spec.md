# Security Specification — 冰箱剩餘食材拯救器

## 1. Data Invariants

1. 任何使用者只能讀取、查詢、建立、刪除自己 `/users/{userId}/...` 路徑底下的文件，且必須通過 Google 登入驗證（`request.auth.token.email_verified == true`）。
2. `customIngredients/{itemId}` 與 `deletedBase/{delId}` 的 `ownerId` 必須嚴格等於路徑變數 `userId` 與 `request.auth.uid`，且建立後不允許竄改（禁止 client update 竄改核心欄位；自訂食材若需重查可直接刪除再建立，不開放任意 update 漏洞）。
3. `customIngredients` 所有欄位必須通過嚴格型別、鍵名白名單（`hasAll` + `hasOnly`）、字串長度、分類列舉、冷藏天數（1–180）與冷凍天數（null 或 `f..730`）檢查。
4. `src` 與 `recipes` 陣列長度上限皆為 3，若非空則至少驗證第一個元素型別（防止惡意注入巨大陣列或錯誤型別）。
5. 所有文件 ID 均須符合 `^[a-zA-Z0-9_\-]+$` 且長度 <= 128（`itemId` <= 64），避免 ID poisoning。
6. `createdAt` 必須嚴格等於 `request.time`。
7. 查詢（`list`）必須同時在規則端驗證 `resource.data.ownerId == request.auth.uid` 與路徑 `userId == request.auth.uid`，絕不依賴前端過濾。

## 2. The "Dirty Dozen" Attack Payloads

1. **Unauthenticated read/write**: 未登入狀態對 `/users/alice/customIngredients/c1` 執行 get/create → PERMISSION_DENIED。
2. **Cross-user read (IDOR)**: `bob` 嘗試讀取 `/users/alice/customIngredients/c1` → PERMISSION_DENIED。
3. **Cross-user list (Query Trust)**: `bob` 對 `/users/alice/customIngredients` 執行 list → PERMISSION_DENIED。
4. **Owner spoofing on create**: `alice` 建立文件但設定 `ownerId: "bob"` → PERMISSION_DENIED。
5. **Shadow field injection**: `alice` 建立自訂食材夾帶額外欄位 `isAdmin: true` → PERMISSION_DENIED。
6. **Invalid category enum**: `alice` 建立自訂食材設定 `c: "神秘類別"` → PERMISSION_DENIED。
7. **Out-of-range fridgeDays**: `alice` 設定 `f: 999` 或 `f: 0` → PERMISSION_DENIED。
8. **Invalid freezeDays (< fridgeDays)**: `alice` 設定 `f: 10, z: 5` → PERMISSION_DENIED。
9. **Oversized ingredient name / note**: `alice` 設定 `n: "超長超過十字的惡意食材名稱"` 或 `note` 超過 80 字 → PERMISSION_DENIED。
10. **Oversized array / wrong element type**: `alice` 設定 `src` 含 4 筆網址，或 `src: [12345]` → PERMISSION_DENIED。
11. **Forged client timestamp**: `alice` 設定 `createdAt: "2020-01-01T00:00:00Z"`（非 serverTimestamp）→ PERMISSION_DENIED。
12. **ID poisoning / unverified email**: 使用超過 64 字元或含特殊字元的 `itemId`，或 `email_verified: false` 的憑證寫入 → PERMISSION_DENIED。
