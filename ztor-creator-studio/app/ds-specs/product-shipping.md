> 元件規格。總則、token 與元件總表見 [design-system.md](../design-system.md)。

### Product shipping fields

- `_layer`：🟠 organism
- Status：✓ App（⚪ 未排定，功能 O44）
- CSS：無自帶 CSS，[partials/product-shipping.js](../partials/product-shipping.js)；資料在 [js/store-shipping.js](../js/store-shipping.js)

實體商品的寄送資料欄位（spec 5.1.5.2 F15／F16／F4、D582，2026-12-21）：建立商品與商品詳情共用同一支。產出三塊，各自放進頁面給的容器：

- 物流資料（`details`）：出貨地址、重量（KG）、長 × 寬 × 高（CM）必填；出貨分類、「不同選項重量不同」選填，一樣直接顯示（D597，原本收在「顯示更多」）。出貨地址選單的最後一列是「新增出貨地址」（zselect 動作列），開 [partials/ship-address-modal.js](../partials/ship-address-modal.js)；存好後自動選用新地址，已有 5 個地址時不出現。
- 海關資料（`customs`）：原產國、海關品名（只收英文）、申報價值必填；海關編碼選填。寄送國家全部跟出貨地同一國時不必填。
- 寄送國家（`countries`）：`.zcheck-set`，預設全勾＝跟著商店設定走。

**用法**：`ZTOR_PARTIALS.mountProductShipping({ details, customs, countries, shipNote, data, multi, price, ship, onChange })` → `{ get, set, paint, paintState, needCustoms, setReadonly, okBasics, okCustoms, okCountries, valid(show) }`。`multi()` 回 true 才出現逐選項重量開關；`ship()` 回 false 時整組不必填。

**保證不變的行為**：
- `get()` 永遠回同一種形狀：`{ from, kg, dim[3], category, perVariant, origin, desc, value, hs, countries }`；`value: null`＝跟著售價，`countries: null`＝跟著商店設定。
- 沒填好的欄位標 `aria-invalid`、錯誤句在欄位底下；`valid(true)` 之前不標紅，之後跟著輸入更新。
- 每次改動呼叫 `onChange(欄位)`；切換語言與商店設定改動時自己重畫，不丟已填的值。

**資料模組** `js/store-shipping.js`（🧩 無畫面）：商店的出貨地址（最多 5 個）、寄送國家、備貨天數、免運開關與門檻，存在這台瀏覽器；另提供 `bundle()`（組合包會分成幾個包裹）與 `overdue()`（逾期）。讀它的頁：`store-settings.html`、`create-product.html`、`product-detail.html`、`create-bundle.html`、`bundle-detail.html`、`orders.html`。

**出貨地址彈窗** `partials/ship-address-modal.js`（D597）：`ZTOR_PARTIALS.openShipAddress(地址或 null, { onSaved, fallback })`。商店設定與商品頁共用同一個彈窗、寫進同一份清單，存好發 `storeshipping:changed`，同時開著的其他瀏覽器分頁也會跟著更新。屬 5.1.8 第 1 類，頁面要連 payout-modal、alert、checkbox、form-grid、toast 的 CSS。

**消費頁**：`create-product.html`（步驟 1、2）、`product-detail.html`（設定分頁的取貨方式）。
