> 元件規格。總則、token 與元件總表見 [design-system.md](../design-system.md)。

### Wizard frame

#### 總表紀錄（原 §4.1 · Wizard frame）

- `_layer`：🟠 organism
- Status：✓ Project
- CSS：[shared.css](../shared.css)

**2026-10-28（UI-CHANGES 四百零五）預覽尺寸切換**：「預覽與發布」全頁預覽（`.pstage`）主欄右上多一組 `.pstage__device`（顯示器／手機兩顆圖示鈕，`aria-pressed`），狀態在 `.pstage[data-device=desktop | mobile]`、記 localStorage `ztor.pstage-device`；手機時 `.pstage__main > .fep-shop` 收成 390px 置中加框，粉絲頁容器查詢切手機版型。樣式在 `ds-components/publish-stage.css`、邏輯在 `js/publish-stage.js`。 **2026-10-28（UI-CHANGES 四百零四）底列膠囊**：`.wizard__bottom` 改成與頂列同一種浮起的磨砂膠囊（`::before` 畫玻璃底＋模糊＋邊＋陰影，左右 `--sp-28`、離底 `--sp-16`；漸層淡出移到 `::after`），推翻 2026-09-23 的「同色遮色片」。 **2026-10-28（UI-CHANGES 四百零二）預覽欄**：建立活動／商品／組合包的粉絲頁預覽（`.fan-phone`）改成貼右緣的整高欄 `.preview-dock__rail`（上下右各 16、寬 340、`--fan-phone-zoom:.94`），開啟時 `.wizard__sheet` 與 `.wizard__bottom` 往左讓出 356px；開關是 `.wizard__top-actions` 裡儲存狀態鈕右邊的眼睛圖示鈕 `.preview-dock-toggle`（`aria-pressed`），欄右上角 `.preview-dock__close` ✕。預設開啟、記 localStorage；≥1100px 才啟用。行為 `partials/preview-dock.js`（`.wizard[data-preview=open | closed]`、`[data-preview-active]`）；沒有可停靠預覽的步驟不作用。樣式 `ds-components/preview-dock.css`。**例外註記**：`.preview-dock__rail` 的 `position:fixed; bottom` 不加 `env(safe-area-inset-bottom)`——只在 ≥1100px（桌機與平板橫向）啟用，手機寬度不畫，沒有底部橫條會蓋住它。 **2026-10-28（UI-CHANGES 四百零一）儲存狀態鈕**：`.wizard__top-actions` 右側只留一顆 `button.wizard__save-status`（`data-wizard-save`＋`data-wizard-savedraft`），取代舊的「已儲存 · 剛剛」文字與另一顆「儲存為草稿」鈕（規格 D060 全程自動儲存，第二顆只是重複第一顆）。平常顯示狀態點＋字；滑過（儲存中除外）狀態點換成存檔圖示（`.wizard__save-status__ico`）、字改「立即儲存」（`.wizard__save-status__hover`），點一下就存，沒有選單；離開靠返回箭頭。四態 `data-state`：`saved`（綠點「已儲存」）／`saving`（轉圈「儲存中…」，滑過不變）／`failed`（`--status-error`「儲存失敗」）／`offline`（`--status-warning` 點「未儲存」）；failed／offline 原型沒有觸發點，只在 `design-system.html` 的 4.50 demo 出現。`.is-hover` 只供 demo 靜態示範滑過。行為在 `partials/wizard-chrome.js`（create-event 自有 JS）。 **2026-10-28（UI-CHANGES 三百九十四，取代三百九十三與下方 2026-10-15 的「≤1024 一律兩排」）**：頂列 721–1024px 單排（標題｜進度條 1fr｜儲存，狀態小字收起；步驟 ≥5 的頁仍兩排）；≤720px 兩排，第二排進度條坐在貼邊底板（`--ztu-film`＋上緣貼邊分隔線＋下弧同膠囊，`--wh-pad-*` 負外距）。 **2026-10-28（UI-CHANGES 三百九十三，已被上條取代）**：≤1024px 兩排時，`.wizard__progress` 裡的 `.progress-stepper--segmented` 取消「最寬 步數×200px、置中」，軌道滿寬對齊第一排左右緣（原本 600px 置中、兩端對不齊）。 **2026-10-28（UI-CHANGES 三百九十二）**：返回膠囊（`.wizard__top-lead`）左內距 8→0、左外距 −8→+2，`.wizard__back` 加 `margin-left:-2px`——箭頭墨跡離左緣 22→12px，與上下留白一致；箭頭與標題頁面位置不動。 建立流程聚焦版面，**六頁單一框架**（§5.2.4，create-product/-bundle/-auction/-project/-event/register-ip 一致）。**結構 v3（2026-06-24，對齊 `.main` 卡片語言）**：`.wizard`＝灰 canvas（`--surface-shell`，固定高不捲）＞ `.wizard__sheet`＝白色 content 卡（內部捲動、下緣圓角 28px＋向下投影、圓角歸自己）＋ `.wizard__bottom`＝其下 in-flow 平面灰 footer。**Header**（`.wizard__sheet` 內、sticky）：`.wizard__top-bar` grid 三欄＝`.wizard__back`(返回箭頭)＋`.wizard__top-titlewrap`(標題＋`.wizard__top-sub` 副標) 靠左（**2026-07-16：兩者合併為單一返回按鈕**——`.wizard__top-lead` 當膠囊面，hover 套 `--accent` 圓角底[`--radius-lg` 16px、內距 8/16/8/8，Figma 781:4142]、點標題也回上頁；命中區/焦點環由 `.wizard__back::after` stretched 撐滿整個 lead，markup 不變）｜中欄＝多步驟 `.wizard__progress`(漸層 Progress stepper)／單頁空｜`.wizard__top-actions`(自動儲存狀態＋Preview) 右。**三欄軌道（2026-07-24 修）**：`minmax(var(--wizard-lead-min), 1fr) minmax(0, 820px) minmax(min-content, 1fr)`——左欄補 180px 下限。原本兩側都是純 `1fr`，左欄標題塊有 `min-width:0`＋ellipsis 所以最小能縮到 0、右欄的儲存狀態與按鈕不能縮（約 196px），視窗一窄中欄的 820px 就把左欄吃成 0、標題溢出壓在進度條上（1058px 實測 col1=0）；補下限後擠壓改由進度條吸收，寬螢幕（1440px 實測 266/820/266）版面不變。**Footer**：`.wizard__bottom-actions`([Back 多步才有]＋主動作)＋左側次要動作（如 Save & exit）。**`.wizard__bottom--end`（2026-08-09 promote）**：沒有左側次要動作時整組靠右收齊。此前站上有十個 wizard footer 各自寫著同一段 inline `style="justify-content:flex-end"`——正是 Q9 要收斂的「散落的即席樣式」，本輪收成修飾類並把十個消費頁一次換掉（`create-project`／`-auction`／`-bundle`／`-campaign`／`-product`／`-event`／`publish-work`／`funding-simulate`／`admin-ip-bank-entry`／`funding-test/create-campaign`）。建立活動同輪撤掉「儲存並離開」（工作列已有儲存為草稿），因此成為這個修飾類的消費者。**`.wizard__bottom-hint`（2026-07-30 新增）**：主動作（如 Continue）被停用時，在它左側補一行「為什麼不能按」的原因（例：「還需要一個完整的套組才能繼續。」）；只在停用時出現，可按時 JS 加回 `.hidden` 整行清空、不留佔位（不用 `visibility:hidden` 是為了不占版面）。視覺與 `.field__hint`（欄位輔助說明）同級——刻意壓低、不與主動作按鈕搶視覺，靠右對齊、`max-width:320px` 避免長句擠壓按鈕。動機：先前主動作被擋關的原因只寫在步驟內的教練提示（如 Bundles 步驟右軌），使用者看的是 footer 那顆灰按鈕，兩者隔著整個表單、按鈕自己不解釋自己。首個消費頁：`create-project.html`（回饋套組步驟擋關時顯示 `cpp.bd.hint.blocked`）。**`.wizard__body` 表單版修飾類**（2026-07-09 自 7 個建立頁的頁內覆寫 promote）：`.wizard__body--form`（頂距 `--sp-72` 72px，取代逐頁寫死）／`.wizard__body--narrow`（1000px，create-auction/-bundle）／`.wizard__body--mid`（1140px，create-product〔2026-07-16：由 narrow→wide→mid，剛好容下多選項＋限量的逐規格表在 preview-split 表單欄完整展開，比 wide 收斂、floor≈1100〕）／`.wizard__body--wide`（1240px，create-campaign）；create-event/-project/register-ip 只掛 `--form`（維持基底 820px 寬）。已知分岔未收：funding-simulate.html（頂距 32px）、funding-test.html／create-campaign.html 內文其他覆寫（44px），仍留頁內。**`.wizard__step-head`（2026-08-04 新增）**：步驟標題列帶右側動作——`.wizard__step-head-titles`（標題＋副標成一組，靠左）與一顆動作按鈕靠右，兩者 `align-items:center` 垂直置中。**副標的下緣留白移到容器身上**（`.wizard__step-head-titles .wizard__step-sub { margin-bottom: 0 }`）：留在副標上會被算進標題組的高度，按鈕就會對齊到「含那段空白」的中線、看起來偏上。首個消費頁＝`create-event.html` 細節那一步的「切換活動類型」（switch icon＋目前類型名稱，點了把類型閘門叫回來重選；已填欄位不動、選完回到原本那一步）。此前站上 30 個 `.wizard__step-title` 全是單獨一行、右側沒有版位，這是第一個。**2026-09-23 頂列與底列改版（UI-CHANGES 七十四，推翻上文結構 v3 的「灰 canvas＋下緣圓角卡＋其下平面 footer」與 Wave 2b 的玻璃橫帶頂列／底列）**：①頂列＝浮起的圓角磨砂膠囊，材質照抄 `.list-toolbar`（`--ztu-glass-bg`＋`blur(--ztu-blur-glass)`＋1px `--border`＋`--shadow-card`/`--shadow-edge-top`＋`--radius-xl`；淺色＝`--card`＋`--shadow-card`）。膠囊畫在 `.wizard__top::before`、`inset` 與 `.wizard__top` 的 padding 讀同一組 `--wizard-top-pad-t/-x/-b`（16/28/12），大小＝內容框——頂列多一排（create-bundle 的 Section tabs）時同一顆膠囊包住兩排，兩排之間 `.wizard__top-bar:has(+ :not([hidden]))` 一條 `--border-soft`。膠囊外圍透明、`pointer-events:none`（子元素 auto），內容捲上去從四周露出、捲進膠囊底下變模糊。`.wizard__top-bar` 內距 20/28 → 12/20/12/24。`.wizard__top::before` 自 `.edge-shadow` 的共用選擇器移出（留墓碑）。②`.wizard` 畫布色＝`--wizard-mask`（預設 `--surface-page`；非 `--sectioned` 卡在淺色＝`--card`、無點陣），視窗只剩一種背景；`.wizard__sheet` 拿掉下緣圓角與投影、`padding-bottom: var(--wizard-foot-h, 72px)`（無底列的頁歸零）。③`.wizard__bottom` 絕對定位疊在內容卡底部，`background: inherit`＋`background-attachment: fixed`（與內容卡同色同點陣、對齊視窗），無邊線無玻璃；`::before` 上緣 `--sp-56` 漸層淡出到 `--wizard-mask`。高度由 `partials/wizard-chrome.js` 的 ResizeObserver 量成 `--wizard-foot-h`（閘門上底列收起＝0）。④≤900px 維持文件捲動：底列 sticky、內容卡不留底距。定案經過：`lab-wizard-chrome.html` 比較頁兩輪（使用者：底列「一整條與背景相同顏色…只是一塊疊在上面的遮色片」「這裡要漸消」、頂列外圍「不該黑底」、膠囊「要半透明磨砂背景」），步驟列保留進度軌（分頁底線變體未採用）；比較頁定案後已刪 **2026-10-15 手機版頂列（≤720px）**：`.wizard__top-bar` 改兩排——第一排 `minmax(0,1fr) auto`＝返回／標題（可縮、ellipsis）＋`.wizard__top-actions`；第二排＝`.wizard__progress` 滿寬（`grid-column: 1 / -1`、無左右內距）；`.wizard__top` 外距 `--wizard-top-pad-x` 收成 `--sp-16`、上 `--sp-12`；儲存狀態（非 `--button` 變體）收成只剩狀態點（`font-size:0` 藏字、讀屏仍讀得到）。原本三欄軌道的左欄下限 180px＋右欄 min-content 在 375px 就超寬（實測整頁溢出 128px），中欄進度條被擠成 0 寬、標籤疊在儲存狀態上。六個建立頁共用，一次生效。<br>**2026-10-15 中寬頂列（≤1024px）**：兩排版型由 ≤720 擴到 ≤1024——三欄 grid 在 768／1024 寬中欄只剩 30～70px 一格，進度條標籤畫進右欄的儲存狀態；≤1024 一律第一排返回／標題＋右側工具、第二排進度條滿寬（`--progress-stepper-tail: 0`）。721～1024 的外距與儲存狀態文字維持桌機版，≤720 才收外距、把儲存狀態收成圓點

**風格裁決依據**：本規格的規則包含 STYLE-DECISIONS Q124 的裁決（索引與原文見 [STYLE-DECISIONS.md](../STYLE-DECISIONS.md)）。

### 變體 · Overlay（原 Vault wizard）（原 §4.248，2026-11-09 併入）

#### 4.248 Vault wizard（媒體庫四步建立流程）

**Purpose** — 2026-11-02（UI-CHANGES 四百三十九，`note/媒體庫UX重新規劃.md` 3.9）：新增庫房走四步——命名 → 放內容 → 誰能解鎖 → 開始與結束（第 4 步 2026-12-31 加，UI-CHANGES 七百一十五，D650；S165 不在版本內時只有前三步）。版型照建立專案、建立活動的全畫面 `.wizard`：頂列＝返回＋標題＋庫房名稱＋分段進度條＋已存草稿，中間 `.wizard__body`，底列放上一步／下一步，第 4 步的主鈕跟著選擇寫「存成草稿」「立即開始」或「定時開始」；不放粉絲預覽。

**`_layer`** · organism ｜ **source tier** · App

**Anatomy**
- `.wizard.vault-wizard` — 蓋在頁面上（`position: fixed; inset: 0; z-index: 70`）；同時寫 `.wizard` 是為了贏過 shared.css 的 `.wizard { position: relative }`；`[hidden]` 由 shared.css 的 `.wizard[hidden]` 處理
- `html.wizard-overlay-open body` — 開著時鎖住背後頁面捲動
- 其餘（`__top`、`__progress`、`__step-head`、`__bottom`）全部沿用 `.wizard`；進度條用 Progress stepper 的 `--segmented --anystep`，建立草稿之後每一步都可回頭點

**Behavior** — 第 1 步按「下一步」就建立草稿（`status: draft`）；之後隨時離開，庫房留在草稿並提示「已存成草稿」。第 2 步＝頁面同一份內容容器；第 3 步＝同一份 Vault open；第 4 步＝開始前檢查（Review row，每列附回到那一步的入口）＋與頁面「開始與結束設定」彈窗同一份欄位（規格見 `4.102-media-vault.md`）。S165 不在版本內時，第 3 步按開始走頁面同一個彈窗（`.payout-modal` 在 z-index 80，蓋過建立流程）。

**Responsive** — 900px 以下 `.wizard__sheet` 改成隨內容長高，蓋在頁面上的殼（`.wizard--overlay`）自己捲動，內容才到得了底（2026-12-31）。

**Token usage** — `--surface-page`（由 `.wizard` 提供）；本檔只有定位與 z-index。

**Dependencies** — Wizard frame（shared.css）、Progress stepper、Form section、Button。

**Consumers** — `media-vault.html`（唯一，頁尾 `[data-vault-wiz]`）。渲染 `js/media-vault.js` 的 `renderWizard`／`wizNext`／`wizGo`。

**CSS** — `.wizard.wizard--overlay` 寫在 `shared.css`（2026-11-09 由 vault-wizard.css 併入）

##### 總表紀錄（原 §4.1 · Vault wizard）

- `_layer`：🟠 organism
- Status：✓ App
- CSS：`shared.css`（`.wizard.wizard--overlay`，原 vault-wizard.css 已刪）

媒體庫四步建立流程（2026-11-02，第 4 步 2026-12-31）：命名 → 放內容 → 誰能解鎖 → 開始與結束，全畫面 .wizard 蓋在頁面上。詳見 §4.248
