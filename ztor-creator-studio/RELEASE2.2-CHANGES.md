# RELEASE2.2-CHANGES — release2.2 凍結版改版紀錄

這個分支（`release2.2`，原名 `phase1`，2026-10-07 改名 `release2.3`，2026-10-27 再改名 `release2.2`）是 Creator Studio 原型 **release2.2（E-Shop）交付依據**。日常編修都在 `main`；只有明確要進 release2.2 的修正才會搬進本分支，每搬一次就在這裡加一筆並升版號。開發看這一份就知道凍結版改了什麼、什麼時候改的。

## 怎麼看

- 站台檔在 `app/`，開啟後版本鎖死在 release2.2（不可切換、網址參數無效）。
- 功能範圍以 `app/feature-scope-map.md` 各模組功能表標 🟢 release2.2 的項目為準（切出當時的狀態）。
- 固定網址：https://ztor-cs-release2-3.vercel.app（舊網址 https://ztor-cs-phase1.vercel.app 繼續有效，內容相同）
- 版本標籤：v1.5 起為 `release2.2-vX.Y`；v1.4 的 `release2.3-v1.4` 與 v1.0～v1.3 的 `phase1-vX.Y` 保留不動。

> 2026-10-27 序號改名：下方 v1.4 以前的條目保留當時寫法。換算：release2.3＝現 release2.2（E-Shop）、release2.4＝現 release2.3（活動）。

## 版本

### v1.7 · 2026-12-30

- 示範訂單 ZT-10486 拿掉「平台滿額折抵」，5 元併進優惠碼折抵，實付與淨額不變。平台滿額折抵只在完整版（D648）

### v1.6 · 2026-11-05

- 內容：版本面板加「其他版本（另開網址）」，可跳到完整版、release2.3、release2.4。畫面與功能範圍不變。
- 原因：各交付版改成獨立分支與獨立網址。

### v1.5 · 2026-10-27

- 內容：改名，畫面與功能範圍不變。
  - 分支 `release2.3` 改名 `release2.2`（GitHub 會把舊名稱自動轉到新名稱）
  - 本紀錄檔 `RELEASE2.3-CHANGES.md` 改名 `RELEASE2.2-CHANGES.md`
  - `app/js/devtools.js` 的鎖定版本代號 `release2.3` 改 `release2.2`，面板說明同步改；鎖定段落標記改 `★ RELEASE2.2 FROZEN`
  - `app/feature-scope-map.md` 的 Tier 欄 `🟢 release2.3` 改 `🟢 release2.2`、`🔵 release2.4` 改 `🔵 release2.3`，開發版本配置表那一列改 `release2.2`
  - `CLAUDE.md`、`AGENTS.md`、`README.md` 的分支名與紀錄檔名換新名
  - 網址不變：https://ztor-cs-release2-3.vercel.app 與 https://ztor-cs-phase1.vercel.app 照舊有效
- 原因：交付版序號整體往前一號（D484）：E-Shop＝release2.2、活動＝release2.3、粉絲管理＋媒體庫＝release2.4。
- 工具：搬修正改用 `release-port.sh release2.2`、部署改用 `deploy-release.sh release2.2`（維護者本機的專案根）。

### v1.4 · 2026-10-07

- 內容：改名，畫面與功能範圍不變。
  - 分支 `phase1` 改名 `release2.3`（GitHub 會把舊名稱自動轉到新名稱）
  - 本紀錄檔 `PHASE1-CHANGES.md` 改名 `RELEASE2.3-CHANGES.md`
  - `app/js/devtools.js` 的鎖定版本代號 `p1` 改 `release2.3`，面板說明同步改；鎖定段落標記改 `★ RELEASE2.3 FROZEN`
  - `app/feature-scope-map.md` 的 Tier 欄 `🟢 Phase 1` 改 `🟢 release2.3`、`🔵 Next` 改 `🔵 release2.4`，開發版本配置表那一列改 `release2.3`
  - 新網址 https://ztor-cs-release2-3.vercel.app，舊網址保留
- 原因：交付版改用 release 編號稱呼，release2.3 是 E-Shop，下一期 release2.4 是 Events。
- 工具：搬修正改用 `release-port.sh release2.3`、部署改用 `deploy-release.sh release2.3`（維護者本機的專案根）。

### v1.3 · 2026-10-01

- 來源：`main` 的 D339 改動（隨 PR #289 進入 `main`），只搬程式與設計系統文件；`ASSUMPTIONS.md`、`UI-CHANGES.md`、`requirements-map.md` 三份紀錄檔與凍結版已分歧，未搬（完整紀錄看 `main`）。
- 內容：一個商品同時只屬於一個取貨場次。建立或編輯取貨場次時，商品下拉中已綁定其他場次的商品仍列出但不可選，右側標「已綁定」（英文 Assigned），排在可選商品之後；編輯本場次時，本場次自己的商品照常可移除。Combobox 元件新增停用選項（`.combobox__opt:disabled`＋`.combobox__opt-tag`），設計系統文件與元件圖鑑同步。
- 示範資料：取貨商品樣本新增一件屬高雄場的海報，建立與編輯兩種情境都看得到停用列。
- 功能表：無新增（屬既有 O26「建立取貨場次」）。

### v1.2 · 2026-09-29

- 來源：`main` 的 D333 改動（PR #286），只搬程式與設計系統文件；`ASSUMPTIONS.md`、`UI-CHANGES.md`、`requirements-map.md` 三份紀錄檔與凍結版已分歧，未搬（完整紀錄看 `main`）。
- 內容：訂單詳情金額拆解的平台費可展開——收合顯示合計（單一費率附費率、多種費率寫「多種費率」），展開依費率類別逐列列出計費基準與平台費；支付費維持單列。新增混合費率示範訂單 #ZT-10489（實體 15%＋數位 15%＋含票券組合包 5%），不帶 `?id=` 打開訂單詳情時預設就是這一筆。
- 功能表：新增 O32「平台費展開」🟢 Phase 1。

### v1.1 · 2026-09-24

- 來源：`main` 的 D324 改動（PR #281），以 `phase1-port.sh` 搬入。
- 內容：Admin Creator Studio 列入 Phase 1——Creator 管理（名冊＋creator 詳情）、創作者活動管理、影片上架審核、Admin IP Bank（兩頁）、IP Bank Reporting、平台費率設定；帳戶設定頁（`settings.html`）同時列入。
- 不變：平台優惠設定仍只在最終版（D279），Phase 1 看不到。頁內指向 Phase 1 以外內容的連結（活動詳情、IP 詳情等）照樣隱藏。
- 要看 Admin 頁：開面板（Alt＋右鍵）把「Role · 身分」切到 Admin。

### v1.0 · 2026-09-23

- 來源：自 `main` 切出（monorepo commit `351d96d`，PR #280 合併後）。
- 涵蓋產品決策：`documents/decisions.md` 至 D315（2026-09-23）。
- 鎖定改動（只在本分支）：`app/js/devtools.js` 版本固定 `p1`、面板不提供版本切換、首次進站不跳版本選擇；`app/feature-scope-map.md` 開發版本配置表只留 `p1` 一列。
- 固定網址：https://ztor-cs-phase1.vercel.app（部署 repo `lern2317/ztor-cs-phase1`，由 `deploy-phase1.sh` 推送）
