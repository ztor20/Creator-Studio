/* ============================================================
   Ztor Creator Studio · R 2.1 — Dev Tools (prototype state harness)
   ------------------------------------------------------------
   原型情境切換 + 元素 inspector 的浮動面板。純前端、自包含，
   但**樣式走我們的 design system tokens**（var(--card)/--primary/
   --border/--foreground…），所以亮/暗色自動跟著 app 走。

   開啟方式：**只有 Alt(Option) ＋ 右鍵**（按著 Alt 才攔截 contextmenu；
     純右鍵保留瀏覽器原生選單）。未開啟時右下角不顯示任何東西。
     Esc 或面板的 × 關閉。

   狀態：localStorage `ztor.devstate` ＋同步 URL 參數
     （?data=…&event=…&skip=1），可用連結分享情境。
   對外 API：window.ztorDevState.get()/set(patch)/on(cb)；
     變更派發 document 事件 `ztor:devstate-changed`（逐功能接、非逐頁改）。
   外觀類切換（Theme / Language / Display mode·版面）不屬 devstate：
     直接驅動既有系統 window.ztorTheme（theme.js）、window.setLang（i18n.js）、
     window.ztorNavMode（theme.js），各自持久化；面板只讀現值高亮、點擊呼叫其 API，
     並監聽其事件在面板開啟時同步高亮。

   Inspector：面板內「Inspect element」開關。開啟後 hover 頁面元素即高亮，
     面板即時讀出 selector／尺寸／盒模型／字體與顏色；點擊鎖定該元素。
     （評估過 eruda / dom-inspector 等現成品：不是太重就是樣式不合 DS，
       故自寫精簡版，約 80 行，純讀取、不改頁面。）
   ============================================================ */
(function () {
  if (window.__ztorDevToolsMounted) return;

  /* 被 iframe 嵌進來時只掛「傳話的」、不掛面板（2026-07-30 建立，07-31 補傳話）。
     詳情頁被 detail-sheet 用 iframe 開（`?embed=1`）、商店設定走 embed-modal 也是 iframe，
     這些文件同樣會載入本檔。若照掛面板，彈窗裡會生出第二個——它 position:fixed 是相對
     **iframe 的視窗**，看起來就被關在彈窗裡、而不是浮在整個瀏覽器視窗上。
     但也不能整個不掛：iframe 是獨立文件，滑鼠事件不會冒泡到外層，
     游標在彈窗範圍內按 Alt＋右鍵就沒有任何東西接得到（07-30 那版的副作用）。
     所以這裡只註冊手勢、把它 postMessage 給最外層，由外層那個位置正確的面板來開關。
     用 self !== top 判斷而不是只看 ?embed=1：任何 iframe 情境都涵蓋，不必逐一列舉。 */
  var embedded = true;
  try { embedded = window.self !== window.top; } catch (e) { embedded = true; }   /* 跨來源存取被擋＝一定在 iframe 裡 */
  if (embedded) {
    document.addEventListener('contextmenu', function (e) {
      if (!e.altKey) return;
      e.preventDefault();
      try { window.top.postMessage({ ztor: 'devtools-toggle' }, '*'); } catch (err) {}
    });
    return;
  }

  window.__ztorDevToolsMounted = true;

  /* 站台根目錄：由本檔自己的 <script src> 推導（.../js/devtools.js → .../）。
     版本變體住在子目錄（funding-test/），用相對路徑抓
     feature-scope-map.md 會變成 `<子目錄>/feature-scope-map.md` 而 404——
     版本表照樣有內建後備能跑，但 console 會留一筆紅色錯誤。 */
  var SITE_ROOT = (function () {
    var src = document.currentScript && document.currentScript.src;
    return src ? src.replace(/js\/devtools\.js.*$/, '') : '';
  })();

  /* 2026-09-01 由兩檔加到四檔（使用者裁示「補齊新 dashboard 的 UI 狀態」）：
     「空」其實有兩種，而中間那一段——**已經建立過東西、但只有一兩筆**——才是新帳號
     用最久的狀態，先前完全示範不出來。
     `empty` 與 `has-data` 的鍵刻意不動：全站三十幾頁的空狀態都掛在
     `html[data-data-state="empty"]` 上（見 shared.css），改鍵會一次弄壞所有頁。
     中間那兩檔對其他頁而言等於「不是 empty」＝照常顯示，只有新總覽認得它們。 */
  var DATA = [
    ['empty', 'Empty', '全新帳號，什麼都還沒建立（第一次進站）'],
    ['only-product', 'Only product', '只建立了商品：右排沒有項目與活動，背景退用商品主圖'],
    ['one-project', 'One project', '只有一個項目：右排一列、第二屏一張卡'],
    ['has-data', 'Has Data', '已建立過任何內容（預設）'],
  ];
  /* 商店層尺寸指南（2026-09-11 使用者：「我要如何看到沒有設定預設尺寸指南時的畫面」→「請改」）：
     資料在 js/size-guides-store.js（localStorage 'ztor.sizeGuides'），這裡只切「預設三份」與「全部刪光」兩態，
     建立商品／商品細節的尺寸指南列與商店設定的清單都跟著同一份資料變。devtools 每頁都在、store 只掛三頁，
     所以直接動 localStorage、再 reload（那幾列是載入時算的）。 */
  var SIZEGUIDES = [
    ['seed', 'Default 3', '商店有預設的衣服／褲子／帽子三份（預設）'],
    ['none', 'None', '商店一份指南都沒有：建立商品顯示「尚未設定尺寸指南」'],
  ];
  var SG_LS = 'ztor.sizeGuides';
  function curSizeGuides() {
    try { var raw = localStorage.getItem(SG_LS); if (raw === null) return 'seed'; var arr = JSON.parse(raw); return (Array.isArray(arr) && arr.length) ? 'seed' : 'none'; } catch (e) { return 'seed'; }
  }
  var EVENTDAY = [
    ['no-event', 'No Event', '沒有進行中的活動（預設）'],
    ['pre-event', 'Pre-Event', '活動開始前'],
    ['live', 'Live', '活動進行中'],
    ['post-event', 'Post-Event', '活動結束後'],
    ['multi-event', 'Multi-Event', '同時多場活動'],
  ];
  /* 外觀類切換：直接驅動既有系統（theme.js / i18n.js），
     各自持久化，不併入 devstate；面板只讀現值高亮、點擊呼叫其 API。*/
  var THEME = [
    ['dark', 'Dark', '強制暗色（預設）'],
    ['light', 'Light', '強制亮色'],
    ['system', 'System', '跟隨系統'],
  ];
  var LANG = [
    ['en', 'English', '英文（預設）'],
    ['zh-Hant', '中文', '繁體中文'],
  ];
  var NAV = [
    ['topbar', 'Topbar', '水平頂列（預設）'],
    ['sidebar', 'Sidebar', '左側直欄'],
  ];
  /* ---- 版本（最高級別 gate）：讀 feature-scope-map.md 重新配置 ----
     一份 md 當單一真相：版本清單＋規則取自其「## 開發版本配置」表，
     功能→tier 取自各 pillar 功能表的 Tier 欄：欄內寫了 releaseX.Y 就用它（例：🟢 release2.2），
     否則依圖示對照 TIER_EMOJI。fetch 失敗（file://）用內建後備。
     規則語法：all｜tier:release2.2,release2.3｜feat:ID／-feat:ID｜page:原頁=變體（特殊版換頁，行為製作時定）。
     減功能型靠元素的 data-feat → tier 比對；特殊版（page:）不減功能、換頁行為待接。
     data-feat＝功能在版本內才顯示；data-feat-off＝功能「不」在版本內才顯示（base／預設呈現），
     兩者同位置成對即可做「release2.2 用預設、release2.3 起換升級版」的呈現切換（如 S31.1 低庫存門檻）。
     2026-10-07 改名：tier 代號 p1→release2.3、next→release2.4（交付版本以 release 編號稱呼）；2026-10-27 序號改名，現稱 release2.2、release2.3。*/
  /* ⚫ 退場：2026-10-19 起也對照成 'retired'（不在任何交付版，與 tbd 同樣在 release2.3 隱藏、最終版照舊全開）。
     以前沒登記，退場列讀不到 tier、只靠 FEAT_TIER 後備值，後備值還留著舊 tier。 */
  /* 🟣 release2.4（2026-10-23）：粉絲管理＋媒體庫那一期，與 release2.3 並存（release2.3 下一版、release2.4 再下一版）。 */
  /* 🟡 release2.41／🟠 release2.5（2026-12-23）：release2.4 凍結；2.41＝忠誠點數掛到電子商店與活動（需求確認中），2.5＝寄送與訂單批量處理。後面的版本包含前面的版本。 */
  var TIER_EMOJI = { '🟢': 'release2.2', '🔵': 'release2.3', '🟣': 'release2.4', '🟡': 'release2.41', '🟠': 'release2.5', '⚪': 'tbd', '⚫': 'retired' };
  var RELEASE_RE = /\brelease\d+\.\d+\b/;
  /* 每筆：[鍵, 顯示名, 類型(開發/測試), 規則, 說明]。類型用於分組（測試版自成一組）。
     2026-09-23 起：已交付的版本改由 monorepo 的凍結分支代表（版本鎖死、獨立網址），
     main 的面板只留「最終版」與下一個交付版的預覽（已交付 🟢 ＋ 標成下一版 🔵）。
     2026-10-07 起凍結分支 phase1 改名 release2.3、「下一版預覽」改名 release2.4（鍵 next→release2.4）；2026-10-27 序號改名後分別是 release2.2、release2.3。
     要進下一期的功能在 feature-scope-map 標 🔵 release2.3 即可。
     2026-10-23 起兩個未來版本並存：release2.3（🔵，活動）＋ release2.4（🟣，粉絲管理與媒體庫，規則含 release2.3）。 */
  var VERSIONS = [
    ['full', '最終版', '開發', 'all', '全部功能（預設）'],
    ['funding-test', 'funding-test', '測試', 'route:create-project.html=funding-test/create-campaign.html', '建立項目改接募資建立流程'],
    ['deck-for-sony', 'Deck for Sony', 'Demo', 'route:earnings.html=earnings-sony.html', '收入管理改為 Sony 簡報版，其餘同最終版'],
    ['stock-ui-test', '庫存UI測試', '測試', 'route:create-product.html=lab-stock-settings.html', '建立商品改接庫存設定 demo，其餘同最終版'],
  ];
  /* 舊瀏覽器的 devstate 可能還存著已退場的版本鍵（p1／p1-next／p1-next-tbd／golive-4step／home-canvas）。
     未知鍵一律回到 full：否則 isFullBaseVersion() 判 false，會被當成限縮版、導覽少一半。
     例外：2026-10-07 改名的 next 直接對到活動那一版的鍵（2026-10-27 起叫 release2.3，VERSION_ALIAS），不退回 full。 */
  var VERSION_ALIAS = {};
  /* RELEASE_LOCK（2026-11 起）：各交付版是獨立分支＋獨立網址，切換版本＝跳到另一個網址、看另一份檔案（下方 go: 列）。
     main 這裡是 null；release-cut.sh 切分支時只改這一行，其餘程式與 main 完全相同，修正搬進分支才不會卡在鎖定段落。
     有值時：版本鎖死在這一版，網址參數與瀏覽器記憶都無效，也不跳首次選版本的 popup。 */
  var RELEASE_LOCK = {"key": "release2.5", "name": "release2.5（開發中）", "rule": "tier:release2.2,release2.3,release2.4,release2.41,release2.5", "desc": "寄送與訂單批量處理，目前開發版本"};
  if (RELEASE_LOCK) VERSIONS = [[RELEASE_LOCK.key, RELEASE_LOCK.name, '開發', RELEASE_LOCK.rule, RELEASE_LOCK.desc]];
  /* 版本清單放在完整版網址的 js/release-links.js（只有一份），舊分支也讀得到之後新增的版本。
     用 script 載入，跨網域不需要另外設定；讀不到（離線）時面板就只少這幾列。 */
  var RELEASE_LINKS_URL = 'https://ztor-v2-creator-studio.vercel.app/js/release-links.js';
  function mergeReleaseRows() {
    var list = window.ZTOR_RELEASES;
    if (!list) return;
    var own = RELEASE_LOCK ? RELEASE_LOCK.key : 'full';
    VERSIONS = VERSIONS.filter(function (v) { return v[0].indexOf('go:') !== 0; });
    list.forEach(function (r) {
      if (r.key !== own) VERSIONS.push(['go:' + r.key, r.name, '版本', 'go:' + r.url, r.desc]);
    });
  }
  /* 選到另一個版本：跳到該版網址的同一頁，帶著目前的查詢參數（version 參數除外）。回傳 true＝已處理。 */
  function goRelease(key) {
    if (String(key).indexOf('go:') !== 0) return false;
    var list = window.ZTOR_RELEASES || [], id = key.slice(3);
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === id) {
        var q = new URLSearchParams(location.search); q.delete('version');
        var qs = q.toString();
        location.href = list[i].url + location.pathname + (qs ? '?' + qs : '') + location.hash;
        return true;
      }
    }
    return false;
  }
  function knownVersion(v) { for (var i = 0; i < VERSIONS.length; i++) if (VERSIONS[i][0] === v) return true; return false; }
  /* `full` 是版本 gate 的保留 tier，不是 feature-scope-map 的產品 ID。
     必須在 md 尚未載入或 fetch 失敗時也成立，否則 Phase 1 會短暫漏顯 full-only 功能。 */
  /* 載入前／失敗後的安全後備：非 P1 gate 不能因 fetch 問題降格成 P1。 */
  var FEAT_TIER = {
    full: 'full', S05: 'release2.3', S06: 'release2.3', S11: 'tbd', S24: 'tbd', 'S31.1': 'release2.3' /* S45 組合限量 2026-11-05 D513 退場 */,
    S52: 'release2.3', S53: 'release2.3', S54: 'retired', S55: 'tbd', S56: 'release2.3',   // 2026-09-29 D328 補登（活動：語言複選／跨日／門票簡介／顯示／bookyay 帶入）
    S149: 'release2.4', S150: 'tbd',   // 2026-11-26 D550（電子門票索取收貨地址）、D551（鎖定庫存未排定）
    S151: 'release2.4',   // 2026-11-27 D554（上傳圖片時的裁切工具；同日使用者指示排進 release2.4）
    S152: 'release2.4',   // 2026-12-14 D555（活動單張門票的優惠碼選碼欄）
    S154: 'tbd',          // 2026-12-16 D567（粉絲詳情分級徽章旁的降級倒數與沉睡小標籤）
    S156: 'release2.4',   // 2026-12-17 D570（商品現場 QR 領取：購買時索取粉絲收貨地址）
    S157: 'release2.4',   // 2026-12-17 D572（結算報表 Excel＋信用卡退單準備金與退款服務費）
    O44: 'release2.5',    // 2026-12-21 D583（訂單詳情逐包裹建立出貨單）；2026-12-23 排進 release2.5
    O45: 'release2.5',    // 2026-12-23 D607（訂單批量處理），與寄送一起進 release2.5
    S160: 'release2.4',   // 2026-12-21 D593（平台費率設定的進位規則）
    S161: 'release2.4',   // 2026-12-28 D611（撤銷時費用由誰負擔、應退給粉絲、實際退款金額）
    S162: 'release2.4',   // 2026-12-28 D612（信用卡退單準備金釋出）
    S163: 'release2.41',          // 2026-12-29 D630（限庫房解鎖購買：商品、組合包、門票的開關；S164／S165 保留給第 2 批的媒體庫商品獎勵與開始結束時間）
    S166: 'tbd',          // 2026-12-30 D648（平台滿額折抵：示範訂單、撤銷扣回、匯出欄位，只在完整版）
    S164: 'release2.41', S165: 'release2.41',   // 2026-12-29 D630–D632（媒體庫商品獎勵＋進庫後永久保留／庫房開始與結束時間，取代 S125 排程）
    O46: 'release2.4',    // 2026-12-28 D611、D616（撤銷讓包裹全部撤銷時「運費」由誰負擔：單品撤銷到包裹最後一件、整單、批量）；D622 由 release2.5 改 release2.4：運費歸 Ztor 的口徑也看這一項，沒有包裹資料時寄送品項全部撤銷才出現
    O47: 'release2.5',    // 2026-12-28 D609（周邊結算報表的寄送欄位與免運出貨單成本扣項）
    O48: 'release2.5',    // 2026-12-28 D609（Ztor 內部物流對帳表）
    S159: 'release2.4',   // 2026-12-18 UI-CHANGES 647（媒體庫內容的列表檢視）
    S158: 'release2.4',   // 2026-12-18 D578（粉絲詳情點數明細的時間篩選）
    S155: 'tbd',          // 2026-12-17 使用者裁決（UIA-355）：計分設定裡之後階段的購買品項與品味推手上限，release2.4 只露 P0 兩種
    S153: 'tbd',          // 2026-12-14 Loyalty P0 採納清單 A2（共創投票 B1 延到 P2，release2.4 收起、最終版保留）
    S57: 'retired',   // 2026-09-29 D334（活動：說明區塊）；2026-10-05 D354 退場（功能表 ⚫）
    S86: 'tbd' /* 2026-12-18 D588：照 P0 需求，release2.4 不放逐件任務（舊值 'release2.4'，2026-10-23 裁決） */,   // 2026-10-08 D377（媒體庫第二層：每件內容的任務、每件可看人數；大彩蛋拆到 S121、其餘六種行動任務拆到 S122）
    O34: 'release2.3', O35: 'release2.3', O36: 'release2.3', O37: 'release2.3',   // 2026-10-13 D411（訂單：付款資訊／日期區間與類型篩選／門票訂單／重寄訂單信）
    O38: 'release2.3',   // 2026-10-14 D414（訂單詳情：撤銷整張訂單）
    O39: 'release2.3',   // 2026-10-15 D416（匯出 CSV 與確認視窗：訂單管理＋活動交易明細）
    O40: 'release2.3', O41: 'release2.3', O42: 'release2.3',   // 2026-10-15 D424（已過期訂單／匯出中提示／匯出紀錄）
    S140: 'release2.4', S141: 'tbd', S142: 'retired' /* 2026-11-02 D503 撤除，QR 改在掃碼領點場次產生（功能表 ⚫） */, S143: 'release2.4', O43: 'release2.4',   // 2026-11-02 D499（數位型別卡／文檔與會員卡／忠誠點數商品／A6 開關／掃碼領點場次）
    S97: 'release2.3',   // 2026-10-15 D422 決定二（建立活動第 6 步票務商品的電影關聯，自 S64 拆出）
    S98: 'tbd',          // 2026-10-15 D423 決定四（活動詳情成本與營收摘要，release2.3 不提供）
    S99: 'release2.3',   // 2026-10-15 D423 決定一（活動詳情票務商品卡片／列表與隱藏／顯示）
    S100: 'release2.3',  // 2026-10-19 D447（活動詳情：門票與票務商品庫存設為 0）
    'S47.1': 'release2.3', 'S51.1': 'release2.3', 'S81.1': 'release2.3',   // 2026-10-16 D433／D432／D435（改允許的門票、優惠碼可選獨立票、活動發布後只能改庫存）
    S96: 'release2.3',   // 2026-10-15 D417 決定五（bookyay 活動自設折扣與早鳥）；2026-10-20 D461 改 release2.3（release2.3 的 bookyay 門票也能自加折扣與限時折扣）
    S104: 'tbd',         // 2026-10-20 D461（門票的限時購買與限購，只在最終版；js/purchase-conds.js TIX_FEAT，組合包不掛）
    S105: 'release2.41',         // 2026-10-21 D463（一般商品與組合包共用購買條件；D524 起六種、沒有限時購買、組合包不沿用成員、建立時可設；2026-12-31 D649 排進 release2.41，js/purchase-conds.js UNI_FEAT）
    'S34.1': 'tbd',      // 2026-10-22 D471（組合包可改用自己的核銷場次；預設沿用各成員的場次。只在最終版，partials/pickup-session-modal.js mountBundlePickup）
    S95: 'tbd',          // 2026-10-13 D410 決定四（非 bookyay 的示範活動，release2.3 隱藏；後備表先登記，避免載入表格前 release2.3 閃現）
    S94: 'release2.3',   // 2026-10-12 D398（組合包的購買條件與限購：D456 起限購不繼承成員、自己設；純商品組合包的購買條件）
    S93: 'release2.4' /* 2026-10-23 使用者裁決 release2.4 媒體庫範圍＝需求網址 MVP */,   // 2026-10-09 媒體庫三分頁（內容摘要、存取權限的即時人數條；鑰匙使用與已發鑰匙清單拆到 S123、待補數字拆到 S124）
    S106: 'release2.4' /* 2026-10-23 使用者裁決 release2.4 媒體庫範圍＝需求網址 MVP */,  // 2026-10-22 D475（媒體庫單件內容預覽、庫房分享連結）
    S107: 'tbd', S108: 'tbd', S109: 'tbd', S110: 'release2.4' /* 2026-10-23 改 🟣（需求站 P0 手動調整點數） */, S111: 'tbd',   // 2026-10-23 D476（忠誠點數 B 類：崗位歸屬欄位／各職務分到的點數／賽季範圍倍率與我的賽季加倍／Admin 手動調整點數／歷史訂單回填）
    S112: 'release2.4', S113: 'release2.4', S114: 'release2.4' /* 2026-10-23 使用者裁決 release2.4 媒體庫範圍＝需求網址 MVP */,   // 2026-10-23 D477（媒體庫：庫房狀態／指定一位粉絲與上鎖卡／解開紀錄兩個數字；排程拆到 S125）
    S120: 'release2.4',   // 2026-10-23 媒體庫頁本身（頁級 data-page-feat、兩份 FULL_ROUTES 依功能放行）
    S121: 'tbd', S122: 'tbd', S123: 'tbd', S124: 'tbd', S125: 'retired',   // 2026-10-23 release2.4 不放的媒體庫功能：大彩蛋／其餘六種行動任務／鑰匙／待補規格的數字；排程 S125 於 2026-12-29 D632 退場（改 S165）
    S115: 'release2.4', S116: 'release2.4', S117: 'release2.4',   // 2026-10-23 release2.4 粉絲管理 P0（粉絲名冊／分級設定唯讀／粉絲詳情）
    S131: 'tbd',   // 2026-10-30 使用者裁示不進 release2.4：流失風險卡的小字（分級 · 沉默 N/M 天）與 hover 完整清單，只在最終版
    S130: 'release2.4',   // 2026-10-30 使用者裁示加進：粉絲系統說明頁（fans-guide.html）
    S129: 'release2.4',   // 2026-10-30 使用者裁示加進：粉絲名冊的國家、升級進度、狀態三欄（自 S118 拆出）
    S128: 'release2.4',   // 2026-10-30 使用者裁示加進：粉絲詳情的下一級進度、最近活躍兩張 KPI（自 S118 拆出）
    S127: 'release2.4',   // 2026-10-30 使用者裁示加進：粉絲詳情的點數明細（自 S118 拆出）
    S126: 'release2.4',   // 2026-10-27 使用者裁示加回：粉絲名冊的「活躍粉絲」KPI（自 S118 拆出）
    S118: 'tbd', S119: 'release2.4',   // 2026-10-23 粉絲管理 P0 以外（名冊與詳情延伸／分級設定編輯、權益與計分），只在最終版；S119 於 2026-11-06 使用者裁示改進 release2.4（分級設定可修改）
    S58: 'release2.3',   // 2026-09-29 D335（活動：描述與說明區塊內文的圖片與影片）
    S59: 'release2.3', S60: 'retired', S61: 'release2.3',   // 2026-09-30 D340（活動：內文粗體與清單／粉絲頁說明區塊／顯示設定）
    S65: 'release2.4' /* 2026-11-02 D498 改 🟣（需求站 dev 頁 Global Setting P0） */, S66: 'release2.4',        // 2026-12-17 D569 改 🟣。2026-10-02 D347（平台忠誠點數設定頁／分級設定的各購買品項的份量與互動推薦每 90 天最多得分）
    S134: 'release2.3', O41: 'release2.3',   // 2026-11-05 D514（換匯手續費：Admin 設定／訂單明細）
    S146: 'tbd',   // 2026-11-24 D549 改未排定（不進 release2.3、release2.4，只在最終版）；2026-11-19 D542（匯率告警設定：平台費率設定頁 F7；D543 起為換匯手續費標題列「警告設定」按鈕＋彈窗（收件人名單、逐配對門檻）；告警信 emails/rate-alert-zh.html 一併算在內）
    S147: 'release2.4', S148: 'release2.4',   // 2026-11-19 D541（bookyay 帶入活動：ztor 自己的封面照／bookyay 同步新增門票的待上架標示與儀表板待處理事項）
    S135: 'retired',   // 2026-11-06 D517（新增幣別）；2026-11-17 D539 退場（功能表 ⚫，幣別只剩四種）
    S133: 'tbd',   // 2026-11-03 活躍粉絲卡可點、開粉絲組成彈窗（預設未排定，只在最終版）
    S132: 'tbd',   // 2026-11-02 D498：平台忠誠點數設定裡 dev 頁 P1／P2 或沒有的區塊（全站活動、賽季加倍、等級保留、平台常數、誠信規則），只在最終版
    S68: 'tbd', S69: 'tbd', S144: 'release2.3' /* 2026-11-08 D520 商品貼文分頁；2026-11-09 使用者指示從 release2.3 起生效 */, S145: 'release2.3' /* 2026-11-09 D525 修改庫存；使用者指示從 release2.3 起生效 */, S70: 'tbd', S71: 'tbd', O33: 'tbd',   // 2026-10-05 D360（需求看板頁／商品層需求入口／服飾配件分類與屬性／尺寸顏色快捷預設／訂單收件國家城市）
    S62: 'release2.3',   // 2026-10-07 使用者裁示：時間層級與定時上架上限隨 release2.3
    S63: 'release2.3', S64: 'release2.3',   // 2026-10-16 使用者指示組合包納入 release2.3（原 2026-10-09 D390 補登為 tbd）
    S72: 'release2.3', S73: 'release2.3', S74: 'tbd', S75: 'tbd' /* 2026-10-15 D422 決定一：release2.3 不含共看派對 */, S76: 'tbd', S77: 'tbd', S78: 'release2.3', S79: 'release2.3' /* 2026-10-20：見面會／音樂節／發表派對進 release2.3 */, S101: 'tbd', S102: 'tbd' /* 2026-10-20：release2.3 取票方式只有電子門票 */, S103: 'tbd' /* 2026-10-20 D460：release2.3 全是 bookyay 匯入、票種票價張數已鎖定，create-event 步驟 4 的票務設定彈窗不出現 */, S80: 'retired',   // 2026-10-07 release2.3 切割（活動模組／bookyay 帶入建立／手動建立／Watch Party／複製與再辦一次／舊流程／在地化／其他線下類型入口／直接促銷同意）
    S81: 'release2.3',                           // 2026-10-07 D361 建；2026-10-08 D371 改 release2.3（活動：創作者與 Admin 上架／下架＋已下架徽章）
    S82: 'tbd',                                  // 2026-10-07 D366／D367（活動：購票規則的粉絲分級條件——限粉絲分級購買、粉絲分級折扣、限時＋限粉絲分級折扣）
    S83: 'release2.3',                           // 2026-10-08 D371 決定四（活動：建立活動第 7 步「其他售票時間」摘要，原掛 S62）
    S84: 'release2.3',                           // 2026-10-08 D373 決定三（Admin 創作者活動管理整頁＋側欄入口＋Creator 詳情「已匯入 M 場」）
    S85: 'release2.3',                           // 2026-10-08 D375 決定七（活動：完售徽章；暫停部分已於 D444 移除）
    S87: 'tbd', S88: 'tbd', S89: 'tbd', S90: 'tbd', S91: 'tbd', S92: 'release2.3',   // 2026-10-09 D383 範圍收斂（多場次／系列活動／到店自取／轉售／招待票 ⚪；門票隱藏狀態與標示 🔵，自 S55 拆出）；同日 S78 改 release2.3
    S67: 'release2.3',                           // 2026-10-05 D354（活動：描述區塊的新增描述與排序；S54 門票簡介〔D353〕、S57 說明區塊、S60 粉絲頁說明區塊同日退場，已無元素掛標記）
    O04: 'release2.3', O09: 'release2.3',   /* 2026-10-16 使用者裁決 release2.3 電子商店範圍 */
    O17: 'release2.3', O18: 'retired', O22: 'release2.3', O23: 'retired' /* 2026-10-19 對齊功能表 ⚫ 退場（D253） */,
    E08: 'release2.3', E09: 'release2.3', E13: 'tbd', E14: 'tbd', E15: 'tbd', E16: 'tbd', E17: 'tbd', E18: 'release2.3', E20: 'release2.3', E22: 'release2.3' /* 2026-10-15 對齊功能表 🔵（原誤寫 tbd） */, E23: 'release2.3', E24: 'tbd', E25: 'tbd', E26: 'tbd',
    B07: 'tbd', B10: 'release2.3'   // 2026-10-15 對齊功能表（B07 ⚪ 貨到付款／B10 🔵 公開探索欄）；沒登記會在載入表格前被當成 release2.2
  };   // { S30:'release2.2', … } 由 md 功能表填
  /* ✝ 2026-07-30：pickup.html／pickup-detail.html／scanner.html 移出本清單——核銷與領點已列進
     feature-scope-map（O24–O30，🟢 Phase 1），不再是「未列 scope 的整頁功能」，各版本皆可進入（D157）。 */
  var FULL_ROUTES = {
    /* ✝ 2026-09-24 D324：creators.html、settings.html 移出——Admin 平台層（除平台優惠設定）與帳戶設定列入 Phase 1。
       平台優惠設定仍 Phase 4（D279），補進本清單與 sidebar.js 同名清單對齊。 */
    'index.html': 1, 'dashboard-classic.html': 1, 'admin-platform-promotions.html': 1, 'projects.html': 1, 'project-detail.html': 1, 'create-project.html': 1,
    /* 2026-10-02 D347：平台忠誠點數設定（S65 ⚪ 未排定），與 sidebar.js 同名清單同步。
       2026-11-02 D498：S65 改 🟣 release2.4，改依功能放行；sidebar.js 的 TIER_ROUTES 同步。 */
    'admin-platform-loyalty.html': 'S65',
    /* 2026-10-07 release2.3 切割：events.html／event-detail.html／create-event.html 移出——活動模組列入 release2.3
       （S72 🔵），三頁改頁級 data-page-feat="S72"；sidebar.js 同名清單同步。 */
    'create-campaign.html': 1, 'funding-simulate.html': 1, 'edit-event.html': 1,
    /* 2026-10-23 release2.4：值可以是功能 ID（字串）＝依功能放行——該功能在目前版本內才顯示連結，否則同 1。
       粉絲名冊／粉絲詳情改依 S115／S117（🟣）放行；sidebar.js 的 TIER_ROUTES 同步。 */
    'fans-crm.html': 'S115', 'fan-detail.html': 'S117', 'tier-settings.html': 1, 'my-ip.html': 1, 'ip-detail.html': 1,
    'ip-market.html': 1, 'register-ip.html': 1,
    /* 2026-07-30 補：外部 r2.2 改版新增的 6 頁只加進 sidebar.js 的同名清單、漏了這裡，
       導致低版本下導覽藏得掉、頁內連結卻還點得進去（版本 gate 漏水）。 */
    /* 2026-10-23：媒體庫改依 S120（🟣 release2.4）放行，sidebar.js 的 TIER_ROUTES 同步。 */
    'tier-benefits.html': 1, 'media-vault.html': 'S120', 'brand-campaigns.html': 1,
    'brand-campaign-detail.html': 1, 'fans-guide.html': 'S130',   /* 2026-10-30 改依 S130（🟣）放行 */ 'manage-ip.html': 1,
    /* 2026-07-31 D158：受眾分析新頁（Fans 群組第 6 個目的地）。 */
    'fan-analytics.html': 1,
    /* 2026-08-09 D181：粉絲分析拆兩頁，新頁只用 ztor 拿得到的資料。 */
    'audience-report.html': 1,
    /* 2026-10-05 D360：需求看板（S68 ⚪ 未排定），與 sidebar.js 同名清單同步。 */
    'demand-board.html': 1,
    /* 2026-10-09 D383：系列活動母頁（S88 ⚪；頁級本來就是 full），補進清單讓 release2.3 的連結一併收起；sidebar.js 同名清單同步。 */
    'series-detail.html': 1
  };
  function featTier(id) { return FEAT_TIER[id.trim()] || (id.trim() === 'full' ? 'full' : 'release2.2'); }
  function parseScopeMd(txt) {
    var lines = txt.split('\n'), vs = [], inVer = false;
    lines.forEach(function (ln) {
      if (/^##\s*開發版本配置/.test(ln)) { inVer = true; return; }
      if (inVer && /^##\s/.test(ln)) inVer = false;
      if (inVer) {
        var m = ln.match(/^\|\s*`?([\w.-]+)`?\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*`?([^|`]+?)`?\s*\|\s*([^|]*?)\s*\|/);
        if (m && m[1] !== '鍵' && !/^-+$/.test(m[1])) vs.push([m[1], m[2], m[3], m[4], m[5]]);
      }
    });
    if (vs.length && !RELEASE_LOCK) { VERSIONS = vs; mergeReleaseRows(); }
    lines.forEach(function (ln) {
      var idm = ln.match(/\|\s*`([SOEB]\d{2,3}(?:\.\d+)?)`\s*\|/);
      if (!idm) return;
      /* Tier 欄＝第一個含 🟢/🔵/⚪ 的儲存格；欄內有 releaseX.Y 就用它，否則依圖示對照。
         只看 Tier 欄，備註欄提到 release 編號不會被誤讀。 */
      var cells = ln.split('|');
      for (var c = 0; c < cells.length; c++) {
        for (var em in TIER_EMOJI) {
          if (cells[c].indexOf(em) >= 0) {
            var rel = RELEASE_RE.exec(cells[c]);
            FEAT_TIER[idm[1]] = rel ? rel[0] : TIER_EMOJI[em];
            return;
          }
        }
      }
    });
  }
  function curVersionRule() {
    for (var i = 0; i < VERSIONS.length; i++) if (VERSIONS[i][0] === state.version) return VERSIONS[i][3];
    return 'all';
  }
  function tiersForRule(rule) {
    var m = /tier:([\w.,]+)/.exec(rule || '');   // release 編號含小數點
    return m ? m[1].split(',') : null;   // null ＝ 全部 tier（all／route／page 規則皆不減功能）
  }
  function routesForRule(rule) {
    var out = [];
    (rule || '').split(/\s+/).forEach(function (tok) {
      var m = /^route:([^=]+)=(.+)$/.exec(tok);
      if (m) out.push([m[1], m[2]]);
    });
    return out;
  }
  /* 以 Phase 4（最終完整版）為基底的版本：full 本身，以及只改接個別頁面、
     其餘同 Phase 4 的特殊版（funding-test、deck-for-sony）。這些版本不減功能，
     故 full-only 頁面與跨頁連結照常可見。新增同型特殊版時把 key 加進這裡。 */
  /* 已退場的鍵（golive-4step、home-canvas）不再列：load() 會把未知鍵改寫成 full，這裡不必再兜底。 */
  function isFullBaseVersion(v) { return v === 'full' || v === 'funding-test' || v === 'deck-for-sony' || v === 'stock-ui-test'; }
  /* FULL_ROUTES 的值：1＝只在最終版類版本；功能 ID＝該功能在目前版本內才放行（不看 showFuture：預覽不是權限）。 */
  function routeOpen(route) {
    var v = FULL_ROUTES[route];
    if (!v || isFullBaseVersion(state.version)) return true;
    if (v === 1) return false;
    var allow = tiersForRule(curVersionRule());
    return !allow || allow.indexOf(featTier(String(v))) >= 0;
  }
  function applyRouteAvailability() {
    document.querySelectorAll('a[href]').forEach(function (a) {
      var route = (a.getAttribute('href') || '').split(/[?#]/)[0].toLowerCase();
      if (!FULL_ROUTES[route]) return;
      a.classList.toggle('ztd-ver-hidden', !routeOpen(route));
      a.classList.toggle('ztd-ver-future', false); // future preview must never re-open a blocked route
    });
  }
  /* future 是視覺預覽，不是權限提升。被 feature gate 排除的連結可以淡顯，
     但 href／鍵盤焦點必須拿掉；切回可用版本再完整還原。 */
  function setFeatureLinkDisabled(el, disabled) {
    var links = el.matches && el.matches('a[href],a[data-ztd-feat-href]') ? [el] : Array.prototype.slice.call(el.querySelectorAll('a[href],a[data-ztd-feat-href]'));
    links.forEach(function (a) {
      if (disabled) {
        if (a.hasAttribute('href')) { a.setAttribute('data-ztd-feat-href', a.getAttribute('href')); a.removeAttribute('href'); }
        if (a.hasAttribute('tabindex')) a.setAttribute('data-ztd-feat-tabindex', a.getAttribute('tabindex'));
        a.setAttribute('tabindex', '-1'); a.setAttribute('aria-disabled', 'true');
      } else if (a.hasAttribute('data-ztd-feat-href')) {
        a.setAttribute('href', a.getAttribute('data-ztd-feat-href')); a.removeAttribute('data-ztd-feat-href');
        if (a.hasAttribute('data-ztd-feat-tabindex')) { a.setAttribute('tabindex', a.getAttribute('data-ztd-feat-tabindex')); a.removeAttribute('data-ztd-feat-tabindex'); }
        else a.removeAttribute('tabindex');
        a.removeAttribute('aria-disabled');
      }
    });
  }
  /* 版本選項渲染：一行一個、依類型分「開發版本／測試版」兩組。
     mode='onb' 給首次 popup（data-onb 暫存選擇）；否則面板（data-kind=version 立即套用）。*/
  /* 版本依「類型」欄（v[2]）分組：已知類型給友善標題與固定排序，未知類型
     照其在 VERSIONS 中首次出現的順序接在已知組之後。加新組只要在
     feature-scope-map 的「開發版本配置」表填新類型即可，不必再動這裡。 */
  var VER_GROUP_LABEL = { '開發': '開發版本', '版本': '其他版本（另開網址）', '測試': '測試版', 'Demo': 'Presentation demo' };
  var VER_GROUP_ORDER = ['開發', '版本', '測試', 'Demo'];
  function verRows(current, mode) {
    /* 依類型分組＋排序（面板 dropdown 與首次 popup 大卡片共用同一份分組）*/
    var groups = {}, seen = [];
    VERSIONS.forEach(function (v) {
      var t = v[2] || '開發';
      if (!groups[t]) { groups[t] = []; seen.push(t); }
      groups[t].push(v);
    });
    seen.sort(function (a, b) {
      var ia = VER_GROUP_ORDER.indexOf(a), ib = VER_GROUP_ORDER.indexOf(b);
      ia = ia < 0 ? VER_GROUP_ORDER.length + seen.indexOf(a) : ia;
      ib = ib < 0 ? VER_GROUP_ORDER.length + seen.indexOf(b) : ib;
      return ia - ib;
    });
    /* 面板：原生 <select>＋optgroup（省空間），下方顯示當前版本說明。
       首次 popup（onb）維持大卡片一行一個（進站主選擇，卡片較好點）。*/
    if (mode !== 'onb') {
      var curDesc = '';
      var opts = seen.map(function (t) {
        return '<optgroup label="' + (VER_GROUP_LABEL[t] || t) + '">'
          + groups[t].map(function (v) {
              if (v[0] === current) curDesc = v[4] || '';
              return '<option value="' + v[0] + '"' + (v[0] === current ? ' selected' : '') + '>' + v[1] + '</option>';
            }).join('')
          + '</optgroup>';
      }).join('');
      return '<select class="ztd__select" data-ver-select aria-label="Build version">' + opts + '</select>'
        + '<div class="ztd__select-desc">' + curDesc + '</div>';
    }
    function row(v) {
      return '<button class="ztd__optrow' + (v[0] === current ? ' is-active' : '') + '" data-onb="' + v[0] + '">'
        + '<span class="ztd__optrow-name">' + v[1] + '</span><span class="ztd__optrow-desc">' + (v[4] || '') + '</span></button>';
    }
    return seen.map(function (t) {
      return '<div class="ztd__subgroup">' + (VER_GROUP_LABEL[t] || t) + '</div>'
        + '<div class="ztd__rows-v">' + groups[t].map(row).join('') + '</div>';
    }).join('');
  }
  /* 版本閘要管到的文件：本頁，加上同源 iframe（詳情覆蓋層 detail-sheet、商店設定 embed-modal）。
     iframe 裡的 devtools.js 只掛傳話的、不跑版本閘（上方 embedded 分支），所以活動詳情在覆蓋層裡開時，
     未納入版本的功能（例：release2.3 的招待票）原本照樣顯示；改由外層代為套用，並補上收起用的樣式。 */
  function gateDocs() {
    var docs = [document];
    Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f) {
      try {
        var d = f.contentDocument;
        if (!d || !d.head || !d.body) return;
        if (!d.getElementById('ztd-frame-gate')) {
          var st = d.createElement('style'); st.id = 'ztd-frame-gate';
          st.textContent = '.ztd-ver-hidden{display:none!important}';
          d.head.appendChild(st);
        }
        docs.push(d);
      } catch (e) {}
    });
    return docs;
  }
  function applyVersion() {
    var rule = curVersionRule();
    /* 1) 減功能：依 tier 隱藏／標記帶 data-feat 的元素 */
    var allow = tiersForRule(rule);
    var docs = gateDocs();
    docs.forEach(function (doc) { doc.querySelectorAll('[data-feat]').forEach(function (el) {
      /* data-feat 支援逗號多值（外殼包多個功能時）：任一功能在版本內→顯示；全部不在→藏 */
      var ids = el.getAttribute('data-feat').split(',');
      var inVer = !allow || ids.some(function (id) {
        return allow.indexOf(featTier(id)) >= 0;
      });
      el.classList.toggle('ztd-ver-hidden', !inVer && !state.showFuture);
      el.classList.toggle('ztd-ver-future', !inVer && state.showFuture);
      setFeatureLinkDisabled(el, !inVer);
    }); });
    /* 1b) 反向閘：data-feat-off 的元素是「該功能未納入版本時才顯示」的 base／預設呈現，
       與同位置的 data-feat 元素成對——功能在版本內（或預覽 future）→ 顯示升級版、收起 base；
       功能不在 → 顯示 base、藏升級版。逗號多值＝任一功能在版本內即收起 base。 */
    docs.forEach(function (doc) { doc.querySelectorAll('[data-feat-off]').forEach(function (el) {
      var offIds = el.getAttribute('data-feat-off').split(',');
      var featShown = offIds.some(function (id) {
        var inVer = !allow || allow.indexOf(featTier(id)) >= 0;
        return inVer || state.showFuture;
      });
      el.classList.toggle('ztd-ver-hidden', featShown);
    }); });
    /* 1c) 空殼收合（2026-10-16）：區段卡片（.bd-sec／.form-section）裡標題列以外的內容
       全被上面兩步收起時，整段（含標題與說明）一起收起，不留只剩標題的空卡片。
       只收「因版本閘而空」的殼——內容至少要有一個 .ztd-ver-hidden，其餘只能是同樣被收起的節點
       或只包著被收起節點的外框；[hidden] 由頁面自己控制，不算空。由內往外處理，巢狀區段也能連鎖收起。
       自己收的殼標 data-ztd-empty，下次切版本先還原再重算。 */
    collapseEmptySections();
    /* 作用中分頁被版本藏掉時，自動切到第一個可見的兄弟 tab（點擊觸發頁面自身切換 JS）*/
    docs.forEach(function (doc) { doc.querySelectorAll('.tabs__item.ztd-ver-hidden, .filter-tabs__item.ztd-ver-hidden').forEach(function (t) {
      var active = t.classList.contains('tabs__item--active') || t.classList.contains('filter-tabs__item--active') || t.getAttribute('aria-selected') === 'true';
      if (!active || !t.parentElement) return;
      var sib = t.parentElement.querySelector('.tabs__item:not(.ztd-ver-hidden), .filter-tabs__item:not(.ztd-ver-hidden)');
      if (sib && sib !== t) sib.click();
    }); });
    /* 2) 改接：route:來源=目標（連結改接抽成 applyRouteRedirects，供 DOM 變動後重跑）*/
    applyRouteRedirects();
    applyRouteAvailability();
  }
  /* 不含 .card：bento 版面的 .card 收掉會在格線留洞（收入管理「最近交易」卡，2026-10-16 留給使用者決定） */
  var EMPTY_SEC_SEL = '.bd-sec, .form-section';
  var EMPTY_SEC_HEAD = '.bd-sec__head, .bd-sec__title, .bd-sec__sub, .form-section__head, .form-section__title, .form-section__sub, h1, h2, h3, h4, h5, h6';
  function collapseEmptySections() {
    document.querySelectorAll('[data-ztd-empty]').forEach(function (el) {
      el.removeAttribute('data-ztd-empty');
      /* 自己帶功能標記的區段，上面兩步已依版本設好收起與否，不能在這裡把它拿掉 */
      if (!el.hasAttribute('data-feat') && !el.hasAttribute('data-feat-off')) el.classList.remove('ztd-ver-hidden');
    });
    function ownText(el) {
      for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && n.textContent.trim()) return true;
      return false;
    }
    /* gone：被版本收起，或是沒有自己的文字、子節點全都 gone 的外框 */
    function gone(el) {
      if (el.classList.contains('ztd-ver-hidden')) return true;
      if (!el.children.length || ownText(el)) return false;
      for (var i = 0; i < el.children.length; i++) if (!gone(el.children[i])) return false;
      return true;
    }
    var secs = Array.prototype.slice.call(document.querySelectorAll(EMPTY_SEC_SEL)).reverse();
    secs.forEach(function (sec) {
      if (sec.classList.contains('ztd-ver-hidden') || ownText(sec)) return;
      var body = Array.prototype.filter.call(sec.children, function (c) { return !c.matches(EMPTY_SEC_HEAD); });
      if (!body.length || body.length === sec.children.length) return;   /* 沒有內容或沒有標題列：不是這裡要處理的殼 */
      if (!body.every(gone)) return;
      sec.classList.add('ztd-ver-hidden');
      sec.setAttribute('data-ztd-empty', '');
    });
  }
  /* route 連結改接：先把上次改過的還原，再套當前版本（標 data-route-keep 的不動）。
     抽成獨立函式，讓 sidebar／i18n 事後重繪注入的新連結（MutationObserver）也能重新改接。 */
  function applyRouteRedirects() {
    var rule = curVersionRule();
    document.querySelectorAll('a[data-route-orig]').forEach(function (a) {
      a.setAttribute('href', a.getAttribute('data-route-orig'));
      a.removeAttribute('data-route-orig');
    });
    routesForRule(rule).forEach(function (pair) {
      var from = pair[0], to = pair[1];
      document.querySelectorAll('a[href]').forEach(function (a) {
        if (a.hasAttribute('data-route-keep')) return;
        var h = a.getAttribute('href');
        if (h === from || h.split(/[?#]/)[0] === from) {
          a.setAttribute('data-route-orig', h);
          a.setAttribute('href', to);
        }
      });
    });
  }
  /* 全頁功能（scope 未列＝full-only）不能只靠 data-feat：直接輸入 URL 時，
     該頁沒有可見產品內容才是正確的低版本行為。導向 P1 可用的 E-Shop，保留
     version/query/hash；funding-test 明確定義為其餘同 Phase 4，故可通過。 */
  function guardPageFeature() {
    var pageFeat = document.documentElement.getAttribute('data-page-feat');
    if (!pageFeat || isFullBaseVersion(state.version)) return false;
    var allow = tiersForRule(curVersionRule());
    if (!allow || allow.indexOf(featTier(pageFeat)) >= 0) return false;
    var here = (location.pathname.split('/').pop() || '').toLowerCase();
    if (here === 'e-shop.html') return false; // defensive: avoid a malformed page attribute loop
    var target = 'e-shop.html' + location.search + location.hash;
    location.replace(target);
    return true;
  }
  /* route 頁級改接：連結改接只影響「點擊」，但你可能已停在來源頁（或直接輸入 URL）。
     切到 deck-for-sony 卻還停在 earnings.html 就看不到 Sony 版——故在此把整頁換過去。
     掃全部版本的 route 規則，雙向處理：
       1) 停在「作用中版本」的來源頁 → 換到目標頁（earnings.html → earnings-sony.html）
       2) 停在某變體目標頁、但該版本沒作用、且無作用版本也指向此頁 → 導回來源頁
          （earnings-sony.html 在非 deck-for-sony 版 → 回 earnings.html）
     保留 query／hash；earnings-sony.html 不是任何來源，故無迴圈。

     2026-08-10 修：目標頁住在子目錄時（`funding-test/create-campaign.html`、
     `golive-4step/create-project-4step.html`）回程從來沒有成立過——比對用的 `here` 只有
     檔名，永遠對不上帶路徑的 `to`，所以切回其他版本仍停在變體頁。改成用「目標的檔名」
     比對，並依目標路徑的深度補上對應數量的 `../`（location.replace 是相對當前網址解析的，
     在子目錄裡直接丟 `create-project.html` 會找到子目錄裡不存在的那一支）。 */
  function guardRoutePage() {
    var here = (location.pathname.split('/').pop() || '').toLowerCase();
    var pairs = [];
    VERSIONS.forEach(function (v) {
      routesForRule(v[3]).forEach(function (p) {
        var depth = (p[1].match(/\//g) || []).length;
        pairs.push({
          from: p[0].toLowerCase(),
          toBase: (p[1].split('/').pop() || '').toLowerCase(),
          fromRaw: p[0], toRaw: p[1], ver: v[0],
          back: new Array(depth + 1).join('../')
        });
      });
    });
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].ver === state.version && pairs[i].from === here) {
        location.replace(pairs[i].toRaw + location.search + location.hash); return true;
      }
    }
    for (var j = 0; j < pairs.length; j++) {
      if (pairs[j].toBase === here && pairs[j].ver !== state.version) {
        var stillActive = pairs.some(function (p) { return p.toBase === here && p.ver === state.version; });
        if (!stillActive) { location.replace(pairs[j].back + pairs[j].fromRaw + location.search + location.hash); return true; }
      }
    }
    return false;
  }
  function loadVersions() {
    try {
      var rl = document.createElement('script');
      rl.src = RELEASE_LINKS_URL; rl.async = true;
      rl.onload = function () { mergeReleaseRows(); paint(); };
      document.head.appendChild(rl);
    } catch (e) {}
    try {
      fetch(SITE_ROOT + 'feature-scope-map.md').then(function (r) { return r.ok ? r.text() : null; })
        .then(function (t) { if (t) { parseScopeMd(t); if (root.classList.contains('is-open')) paint(); applyVersion(); } })
        .catch(function () {});
    } catch (e) {}
  }
  function curTheme() { return (window.ztorTheme && window.ztorTheme.getPreference && window.ztorTheme.getPreference()) || 'system'; }
  function curLang() { return document.documentElement.lang === 'zh-Hant' ? 'zh-Hant' : 'en'; }
  function curNav() { return (window.ztorNavMode && window.ztorNavMode.get && window.ztorNavMode.get()) || 'topbar'; }
  /* Role · 身分 — spec §4.1 / D086。2026-09-08 使用者裁決：身分只有兩態。
     「代管誰」不再是這一組的事——那由上面的 Persona 組決定（打開周湯豪的頁面
     把身分切成 Admin ＝ Admin 代管周湯豪，切回 General ＝ 周湯豪本人視角），
     所以 2×3 就是全部組合。改版前這一組列的是名冊每一位，等於把同一件事
     （代管誰）記了第二遍，與 persona 各說各話。
     讀寫 sidebar.js 的共用模型（window.ztorCreator.role／setRole → ztor.role）。 */
  function roleOpts() {
    return [
      ['general', 'General creator', 'creator 本人視角（無 admin chrome）'],
      ['admin',   'Admin',           'Admin 代管目前 persona · 可進 Admin 頁']
    ];
  }
  function curRole() {
    return (window.ztorCreator && window.ztorCreator.role && window.ztorCreator.role()) || 'general';
  }
  /* 資料人格 Persona — window.ztorPersona（js/i18n.js）的薄包裝，僅供面板渲染用；
     載入順序固定 theme→i18n→sidebar→devtools，window.ztorPersona 理論上必存在，
     這裡的判斷式只是防禦寫法，不是像舊版那樣拿它當「有沒有 admin 選項」的岔路。 */
  function personaOpts()    { return (window.ztorPersona && window.ztorPersona.list)    ? window.ztorPersona.list()    : [['default', 'default User', '']]; }
  function personaCurrent() { return (window.ztorPersona && window.ztorPersona.current) ? window.ztorPersona.current() : 'default'; }

  /* ---- 頁面自訂 dev 預覽開關（page-scoped，非全站）----
     頁面在載入 devtools 前設 window.ZTOR_DEV_PAGE_GROUPS = [{ key, label,
       options:[[val,name,desc],…], def }, …]；選值存 state.pageOpts[key]，
     切換時透過 ztor:devstate-changed 的 detail.pageOpts 派給該頁自行套用。
     未設定時完全不渲染、對其他頁零影響。用於「建立後鎖定」的欄位在 demo
     仍能預覽替代版面（如 product-detail 的實體/數位、單一/多規格、限量）。*/
  var PAGE_GROUPS = (window.ZTOR_DEV_PAGE_GROUPS && window.ZTOR_DEV_PAGE_GROUPS.length) ? window.ZTOR_DEV_PAGE_GROUPS : [];
  /* 頁面自訂的一次性示範動作（2026-11-11 D529）：頁面在載入 devtools 前設
     window.ZTOR_DEV_PAGE_ACTIONS = [{ key, label, desc, run }]，開發 tab 畫成按鈕、按一下呼叫 run()。
     給「期間有人下單」這類只能靠時間差才看得到的狀態用；未設定時不渲染。 */
  var PAGE_ACTIONS = (window.ZTOR_DEV_PAGE_ACTIONS && window.ZTOR_DEV_PAGE_ACTIONS.length) ? window.ZTOR_DEV_PAGE_ACTIONS : [];
  function pageActionsHtml() {
    if (!PAGE_ACTIONS.length) return '';
    return '<div class="ztd__group"><p class="ztd__group-label">本頁示範動作</p>'
      + PAGE_ACTIONS.map(function (a) {
        return '<button class="ztd__row" data-act="page-action" data-key="' + a.key + '"><span>' + a.label + (a.desc ? '<span class="ztd__opt-desc">' + a.desc + '</span>' : '') + '</span></button>';
      }).join('') + '</div>';
  }

  /* [local-default] 預覽預設情境：周湯豪 · 有資料 · 多場活動 · 最終版。
     2026-12-24 起版本預設改回最終版（原本預設 Deck for Sony，開原型就進 Sony 簡報版）；
     與 i18n.js 的 [local-default]（persona=nick、語言=en）成一組。 */
  var DEFAULTS = { skipValidation: false, data: 'has-data', eventDay: 'multi-event', version: 'full', showFuture: false };
  var LS = 'ztor.devstate';
  /* 舊預設留在瀏覽器記憶裡的 Deck for Sony 改回最終版，只做一次；之後手動選 Deck for Sony 照常記住 */
  var LS_MIGRATE = 'ztor.devstate.default-full';

  function load() {
    var s = Object.assign({}, DEFAULTS);
    try { Object.assign(s, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
    try {
      if (!localStorage.getItem(LS_MIGRATE)) {
        if (s.version === 'deck-for-sony') s.version = 'full';
        localStorage.setItem(LS_MIGRATE, '1');
      }
    } catch (e) {}
    var q = new URLSearchParams(location.search);
    if (q.has('data')) s.data = q.get('data');
    if (q.has('event')) s.eventDay = q.get('event');
    if (q.has('skip')) s.skipValidation = q.get('skip') === '1' || q.get('skip') === 'true';
    if (q.has('version')) s.version = q.get('version');
    if (q.has('future')) s.showFuture = q.get('future') === '1' || q.get('future') === 'true';
    if (VERSION_ALIAS[s.version]) s.version = VERSION_ALIAS[s.version];   // 改名過的鍵 → 新鍵
    if (!knownVersion(s.version) || String(s.version).indexOf('go:') === 0) s.version = 'full';   // 已退場或打錯的版本鍵 → 最終版
    if (RELEASE_LOCK) s.version = RELEASE_LOCK.key;   // 交付版分支：無視網址參數與瀏覽器記憶
    return s;
  }
  var state = load();
  /* page-scoped 預覽選值：確保 state.pageOpts 存在且每個 group 有預設；
     不放進 DEFAULTS 以免 reset 時與 DEFAULTS 共用同一物件參照。 */
  function seedPageOpts() {
    if (!state.pageOpts || typeof state.pageOpts !== 'object') state.pageOpts = {};
    PAGE_GROUPS.forEach(function (g) { if (state.pageOpts[g.key] == null) state.pageOpts[g.key] = g.def; });
  }
  seedPageOpts();
  var listeners = [];

  function persist() {
    try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {}
    var q = new URLSearchParams(location.search);
    q.set('data', state.data);
    q.set('event', state.eventDay);
    if (state.skipValidation) q.set('skip', '1'); else q.delete('skip');
    if (state.version && state.version !== 'full' && !RELEASE_LOCK) q.set('version', state.version); else q.delete('version');
    if (state.showFuture) q.set('future', '1'); else q.delete('future');
    history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
  }
  function emit() {
    var d = Object.assign({}, state);
    /* 把狀態反映到 <html>，任何頁面 / CSS 都能據此反應（通用橋接）*/
    var el = document.documentElement;
    el.setAttribute('data-data-state', state.data);
    el.setAttribute('data-event-day', state.eventDay);
    el.setAttribute('data-skip-validation', state.skipValidation ? '1' : '0');
    el.setAttribute('data-version', state.version);
    if (guardPageFeature()) return;
    if (guardRoutePage()) return;
    applyVersion();
    listeners.forEach(function (f) { try { f(d); } catch (e) {} });
    document.dispatchEvent(new CustomEvent('ztor:devstate-changed', { detail: d }));
  }

  /* ---- styles：用 design system tokens（亮/暗色自動跟隨）---- */
  var css = ''
    + '.ztd{font-family:var(--font-ui,system-ui,sans-serif)}'
    + '.ztd *{box-sizing:border-box}'
    + '.ztd__panel{display:none;position:fixed;right:18px;bottom:18px;z-index:2147483000;width:344px;max-width:calc(100vw - 36px);'
    + 'height:auto;min-height:220px;max-height:calc(100vh - 36px);overflow:auto;resize:vertical;'  /* resize:vertical → 右下角原生握把可調高度 */
    + 'background:var(--card);color:var(--foreground);border:1px solid var(--border);border-radius:var(--radius-xl,16px);'
    + '-webkit-backdrop-filter:var(--overlay-blur);backdrop-filter:var(--overlay-blur);'  /* 暗色 --card 半透明，毛玻璃避免透出後方（同全域浮層治理）*/
    + 'box-shadow:0 16px 48px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.06)}'
    + '.ztd.is-open .ztd__panel{display:block}'
    + '.ztd__head{display:flex;align-items:center;gap:10px;padding:15px 16px;border-bottom:1px solid var(--border);cursor:move;user-select:none}'  /* 標題列＝拖移把手 */
    + '.ztd__title{font-size: var(--fs-14);font-weight: var(--fw-regular);flex:1}'
    + '.ztd__head svg,.ztd__iconbtn svg{width:18px;height:18px}'
    + '.ztd__iconbtn{width:30px;height:30px;display:inline-grid;place-items:center;border:0;border-radius:var(--radius-md,7px);background:transparent;color:var(--foreground-muted);cursor:pointer}'
    + '.ztd__iconbtn:hover{background:var(--muted);color:var(--foreground)}'
    + '.ztd__iconbtn.is-on{background:var(--primary);color:var(--primary-foreground)}'
    + '.ztd__body{padding:14px 16px 4px}'
    /* 三 tab 分頁列（情境/開發/設置）：底線 accent，橘只出現在作用中底線 */
    + '.ztd__tabs{display:flex;gap:2px;margin:-2px 0 14px;border-bottom:1px solid var(--border)}'
    + '.ztd__tab{flex:1;padding:9px 6px;border:0;background:transparent;color:var(--muted-foreground);'
    + 'font:inherit;font-size:var(--fs-13);font-weight:var(--fw-regular);cursor:pointer;'
    + 'border-bottom:2px solid transparent;margin-bottom:-1px;border-radius:var(--radius-sm,5px) var(--radius-sm,5px) 0 0}'
    + '.ztd__tab:hover{color:var(--foreground);background:var(--muted)}'
    + '.ztd__tab.is-active{color:var(--foreground);border-bottom-color:var(--primary)}'
    + '.ztd__tabpanel[hidden]{display:none}'
    /* 版本 dropdown（面板版；首次 popup 仍用大卡片）*/
    + '.ztd__select{width:100%;padding:10px 30px 10px 12px;border:1px solid var(--border);border-radius:var(--radius-md,7px);'
    + 'background:var(--card);color:var(--foreground);font:inherit;font-size:var(--fs-13);font-weight:var(--fw-regular);cursor:pointer;'
    + "-webkit-appearance:none;appearance:none;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 11px center}"
    + '.ztd__select:focus{outline:2px solid var(--primary);outline-offset:1px}'
    + '.ztd__select-desc{font-size:var(--fs-11);color:var(--muted-foreground);margin-top:6px;line-height:1.4}'
    + '.ztd__group{margin-bottom:16px}'
    + '.ztd__group-label{font-size: var(--fs-11);font-weight: var(--fw-regular);letter-spacing:.06em;color:var(--muted-foreground);text-transform:uppercase;margin:0 0 9px}'
    /* 開關列＝標籤＋真 switch（橘只出現在滑軌，量很小）。比照 ds switch.css */
    + '.ztd__row{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:11px 13px;'
    + 'border:1px solid var(--border);border-radius:var(--radius-md,7px);background:var(--card);color:var(--foreground);'
    + 'font:inherit;font-size: var(--fs-13);font-weight: var(--fw-regular);cursor:pointer;text-align:left}'
    + '.ztd__row:hover{background:var(--muted)}'
    + '.ztd__sw{position:relative;width:36px;height:20px;flex:none;background:var(--muted);border-radius:999px;box-shadow:0 0 0 1px var(--border);transition:background .2s ease}'
    + '.ztd__sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--card);box-shadow:0 1px 2px rgba(0,0,0,.15);transition:left .15s ease}'
    + '.ztd__row.is-on .ztd__sw{background:var(--primary);box-shadow:none}'
    + '.ztd__row.is-on .ztd__sw::after{left:18px}'
    /* 單選選項：選中＝淡橘 tint＋細橘環（比照 ds selection-card--active），不再整塊橘 */
    + '.ztd__grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}'
    + '.ztd__opt{padding:11px 13px;border:1px solid var(--border);border-radius:var(--radius-md,7px);background:var(--card);'
    + 'color:var(--foreground);font:inherit;font-size: var(--fs-13);font-weight: var(--fw-regular);cursor:pointer;text-align:left}'
    + '.ztd__opt:hover{background:var(--muted)}'
    + '.ztd__opt.is-active{background:color-mix(in srgb,var(--primary) 14%,var(--card));box-shadow:inset 0 0 0 1.5px var(--primary);border-color:transparent}'
    + '.ztd__opt-desc{display:block;font-size: var(--fs-11);font-weight: var(--fw-regular);color:var(--muted-foreground);margin-top:4px;line-height:1.4}'   /* 說明預設常駐 */
    /* 版本（最高級別 gate）：組強調框＋版本外功能的隱藏/標記樣式（全站套用）*/
    + '.ztd__group--top{border:1px solid var(--border);background:var(--card);border-radius:var(--radius-md,7px);padding:12px 13px 4px;margin-bottom:18px}'
    /* 版本選項：一行一個＋分組小標題（開發版本／測試版）*/
    + '.ztd__subgroup{font-size:var(--fs-11);font-weight:var(--fw-regular);color:var(--muted-foreground);letter-spacing:.04em;margin:2px 0 7px}'
    + '.ztd__subgroup:not(:first-child){margin-top:13px}'
    + '.ztd__rows-v{display:flex;flex-direction:column;gap:6px}'
    + '.ztd__optrow{display:block;width:100%;text-align:left;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-md,7px);background:var(--card);color:var(--foreground);font:inherit;cursor:pointer;transition:.15s}'
    + '.ztd__optrow:hover{background:var(--muted)}'
    + '.ztd__optrow.is-active{background:color-mix(in srgb,var(--primary) 14%,var(--card));box-shadow:inset 0 0 0 1.5px var(--primary);border-color:transparent}'
    + '.ztd__optrow-name{display:block;font-size:var(--fs-13);font-weight:var(--fw-regular)}'
    + '.ztd__optrow-desc{display:block;font-size:var(--fs-11);color:var(--muted-foreground);margin-top:3px;line-height:1.4}'
    + '.ztd-ver-hidden{display:none!important}'
    + '.ztd-ver-future{opacity:.42!important;outline:1px dashed var(--primary);outline-offset:2px}'
    /* 縮小：只留 header，body／foot 收起，面板高度回到 auto（蓋掉 resize 存的高度）*/
    + '.ztd.is-min .ztd__body,.ztd.is-min .ztd__foot{display:none}'
    + '.ztd.is-min .ztd__panel{min-height:0;height:auto!important;resize:none}'
    + '.ztd.is-min .ztd__head{border-bottom:0}'
    + '.ztd__foot{padding:11px 16px;border-top:1px solid var(--border);font-size: var(--fs-11);color:var(--muted-foreground);'
    + 'display:flex;align-items:center;justify-content:space-between;gap:10px}'
    + '.ztd__reset{background:transparent;border:0;color:var(--foreground-muted);font:inherit;font-size: var(--fs-12);cursor:pointer;text-decoration:underline;padding:0}'
    + '.ztd__reset:hover{color:var(--foreground)}'
    /* inspector readout */
    + '.ztd__inspect{border:1px solid var(--border);border-radius:var(--radius-md,7px);overflow:hidden}'
    + '.ztd__inspect-empty{padding:13px 14px;font-size: var(--fs-12);color:var(--muted-foreground)}'
    + '.ztd__inspect-row{display:flex;gap:10px;padding:9px 14px;font-size: var(--fs-12);border-top:1px solid var(--border)}'
    + '.ztd__inspect-row:first-child{border-top:0}'
    + '.ztd__inspect-k{flex:0 0 64px;color:var(--muted-foreground)}'
    + '.ztd__inspect-v{flex:1;min-width:0;color:var(--foreground);font-family:var(--font-mono,ui-monospace,monospace);word-break:break-all}'
    + '.ztd__inspect.is-locked{outline:2px solid var(--primary);outline-offset:-1px}'
    + '.ztd__badge{display:inline-block;padding:1px 8px;border-radius:999px;background:var(--primary);color:var(--primary-foreground);font-weight: var(--fw-regular)}'
    + '.ztd__muted{color:var(--muted-foreground)}'
    /* highlight overlay：非元件＝藍框；是元件＝橘框（一眼分辨）*/
    + '.ztd-hl{position:fixed;z-index:2147482999;pointer-events:none;border:1.5px solid var(--status-info,#266DF0);'
    + 'background:color-mix(in srgb,var(--status-info,#266DF0) 12%,transparent);border-radius:2px;display:none}'
    + '.ztd-hl.is-on{display:block}'
    + '.ztd-hl--component{border-color:var(--primary);background:color-mix(in srgb,var(--primary) 16%,transparent)}'
    + '.ztd-hl__tag{position:absolute;top:-22px;left:0;white-space:nowrap;font:var(--fs-11)/1.6 var(--font-mono,ui-monospace,monospace);'
    + 'padding:1px 6px;border-radius:4px;background:var(--surface-inverse,#000);color:var(--foreground-on-inverse,#fff)}'
    + '.ztd-hl--component .ztd-hl__tag{background:var(--primary);color:var(--primary-foreground)}'
    /* 首次進站 onboarding popup：選版本 → 確定 → 進入（之後不再跳）*/
    + '.ztd-onb{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:20px;background:rgba(0,0,0,.45);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);font-family:var(--font-ui,system-ui,sans-serif)}'
    + '.ztd-onb__card{width:min(440px,100%);max-height:calc(100vh - 40px);overflow:auto;background:var(--card);color:var(--foreground);border:1px solid var(--border);border-radius:var(--radius-xl,16px);padding:22px 22px 20px;box-shadow:0 16px 48px rgba(0,0,0,.28)}'
    + '.ztd-onb__title{display:flex;align-items:center;gap:8px;font-size:var(--fs-18,18px);font-weight:var(--fw-regular);margin-bottom:6px}'
    + '.ztd-onb__title svg{width:20px;height:20px;color:var(--primary)}'
    + '.ztd-onb__sub{font-size:var(--fs-13);color:var(--muted-foreground);margin-bottom:16px;line-height:1.5}'
    + '.ztd-onb__opts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px}'
    /* 與上面那組選項之間留一段（2026-09-01 使用者回報「這個之間要有一個空格」）：
       這一顆是「動作」不是「又一個選項」，貼著最後一張卡時兩者讀成同一塊——最後一張
       正好是選中的（橘框），底下再接一顆橘色實心鈕，看起來像那張卡長出一截。
       16px 取的是上面說明文字與清單之間的同一階，不新造一個間距。
       **這一段本來是有的**：早期選項是 `.ztd-onb__opts`（帶 `margin-bottom:16px`），
       改成分組清單（`.ztd__subgroup` ＋ `.ztd__rows-v`）之後那條規則就沒有對象了。 */
    + '.ztd-onb__ok{margin-top:16px;width:100%;padding:12px;border:0;border-radius:var(--radius-md,7px);background:var(--primary);color:var(--primary-foreground);font:inherit;font-weight:var(--fw-regular);font-size:var(--fs-14);cursor:pointer}'
    + '.ztd-onb__ok:hover{filter:brightness(.96)}'
    + '@media (max-width:420px){.ztd-onb__opts{grid-template-columns:1fr}}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* ---- inline icons ---- */
  var SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>';
  var CLOSE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var MIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>';        // 縮小（減號）
  var EXPAND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';   // 展開（向下）

  function optsHtml(list, current, kind) {
    return list.map(function (o) {
      return '<button class="ztd__opt' + (o[0] === current ? ' is-active' : '') + '" data-kind="' + kind + '" data-val="' + o[0] + '">'
        + o[1] + '<span class="ztd__opt-desc">' + o[2] + '</span></button>';
    }).join('');
  }
  /* page-scoped 預覽開關的分組渲染（data-kind=page＋data-group=<key>）；無 group 回空字串。 */
  function pageGroupsHtml() {
    return PAGE_GROUPS.map(function (g) {
      var cur = state.pageOpts[g.key];
      var opts = g.options.map(function (o) {
        return '<button class="ztd__opt' + (o[0] === cur ? ' is-active' : '') + '" data-kind="page" data-group="' + g.key + '" data-val="' + o[0] + '">'
          + o[1] + '<span class="ztd__opt-desc">' + (o[2] || '') + '</span></button>';
      }).join('');
      return '<div class="ztd__group"><p class="ztd__group-label">' + g.label + '</p><div class="ztd__grid">' + opts + '</div></div>';
    }).join('');
  }

  /* ---- 面板位置／高度（拖移＋resize）持久化 ---- */
  var GEO = 'ztor.devtools.geo';
  var geo = (function () { try { return JSON.parse(localStorage.getItem(GEO) || '{}') || {}; } catch (e) { return {}; } })();
  function saveGeo() { try { localStorage.setItem(GEO, JSON.stringify(geo)); } catch (e) {} }
  function applyGeo() {
    var p = root.querySelector('.ztd__panel'); if (!p) return;
    if (geo.left != null && geo.top != null) {
      var L = Math.max(6, Math.min(geo.left, window.innerWidth - 60));
      var T = Math.max(6, Math.min(geo.top, window.innerHeight - 60));
      p.style.left = L + 'px'; p.style.top = T + 'px'; p.style.right = 'auto'; p.style.bottom = 'auto';
    }
    if (geo.height) p.style.height = geo.height + 'px';
  }

  var root = document.createElement('div');
  root.className = 'ztd';
  function paint() {
    var min = root.classList.contains('is-min');
    root.innerHTML = ''
      + '<div class="ztd__panel" role="dialog" aria-label="Cheat Codes">'
      +   '<div class="ztd__head">' + SPARK + '<span class="ztd__title">Cheat Codes</span>'
      +     '<button class="ztd__iconbtn" data-act="minimize" aria-label="' + (min ? 'Expand' : 'Minimize') + '">' + (min ? EXPAND : MIN) + '</button>'
      +     '<button class="ztd__iconbtn" data-act="close" aria-label="Close">' + CLOSE + '</button>'
      +   '</div>'
      +   '<div class="ztd__body">'
      /* 三 tab：情境（要模擬什麼狀況）／開發（檢查工具）／設置（外觀基本）。切 tab 只改顯示、
         狀態存 localStorage 跨頁記住。Reset 維持底部全域按鈕（跨 tab 皆適用）。 */
      +     '<div class="ztd__tabs" role="tablist">'
      +       '<button class="ztd__tab' + (activeTab === 'scenario' ? ' is-active' : '') + '" data-act="tab" data-tab="scenario" role="tab">情境</button>'
      +       '<button class="ztd__tab' + (activeTab === 'dev' ? ' is-active' : '') + '" data-act="tab" data-tab="dev" role="tab">開發</button>'
      +       '<button class="ztd__tab' + (activeTab === 'settings' ? ' is-active' : '') + '" data-act="tab" data-tab="settings" role="tab">設置</button>'
      +     '</div>'
      /* ── 情境：版本（最高級 gate，保留強調框）＋顯示未來功能＋User＋Data State＋Event Day ── */
      +     '<div class="ztd__tabpanel" data-tab-panel="scenario"' + (activeTab !== 'scenario' ? ' hidden' : '') + '>'
      +       '<div class="ztd__group ztd__group--top"><p class="ztd__group-label">版本 · Build version</p>'
      +         verRows(state.version, 'panel')
      +         '<button class="ztd__row' + (state.showFuture ? ' is-on' : '') + '" data-act="toggle-future" style="margin-top:9px"><span>顯示未來功能（淡色標記）</span><span class="ztd__sw"></span></button>'
      +       '</div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Persona · 資料人格</p>'
      +         '<div class="ztd__grid">' + optsHtml(personaOpts(), personaCurrent(), 'persona') + '</div></div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Role · 身分</p>'
      +         '<div class="ztd__grid">' + optsHtml(roleOpts(), curRole(), 'role') + '</div></div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Data State</p>'
      +         '<div class="ztd__grid">' + optsHtml(DATA, state.data, 'data') + '</div></div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Event Day</p>'
      +         '<div class="ztd__grid">' + optsHtml(EVENTDAY, state.eventDay, 'eventDay') + '</div></div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Size guides · 商店尺寸指南</p>'
      +         '<div class="ztd__grid">' + optsHtml(SIZEGUIDES, curSizeGuides(), 'sizeguides') + '</div></div>'
      +     '</div>'
      /* ── 開發：本頁預覽開關（pageGroups，逐頁才有）＋Inspect＋Validation ── */
      +     '<div class="ztd__tabpanel" data-tab-panel="dev"' + (activeTab !== 'dev' ? ' hidden' : '') + '>'
      +       pageGroupsHtml()
      +       pageActionsHtml()
      +       '<div class="ztd__group"><p class="ztd__group-label">Inspect</p>'
      +         '<button class="ztd__row' + (inspecting ? ' is-on' : '') + '" data-act="toggle-inspect"><span>Inspect element</span><span class="ztd__sw"></span></button>'
      +         '<div class="ztd__inspect" id="ztd-inspect" style="margin-top:8px"><div class="ztd__inspect-empty">開啟後把游標移到頁面元素；點擊鎖定。橘框＝已建立元件、藍框＝非元件。</div></div>'
      +       '</div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Validation</p>'
      +         '<button class="ztd__row' + (state.skipValidation ? ' is-on' : '') + '" data-act="toggle-skip"><span>Skip validation</span><span class="ztd__sw"></span></button>'
      +       '</div>'
      +     '</div>'
      /* ── 設置：外觀基本（Theme／Language／Display）＋重新顯示首次 popup ── */
      +     '<div class="ztd__tabpanel" data-tab-panel="settings"' + (activeTab !== 'settings' ? ' hidden' : '') + '>'
      /* 2026-10-15 淺色模式暫時關閉（STYLE-DECISIONS Q135）：Theme 組在 theme.js 回報 lightModeOff 時整組不畫 */
      +       ((window.ztorTheme && window.ztorTheme.lightModeOff) ? '' :
              '<div class="ztd__group"><p class="ztd__group-label">Theme</p>'
      +         '<div class="ztd__grid">' + optsHtml(THEME, curTheme(), 'theme') + '</div></div>')
      +       '<div class="ztd__group"><p class="ztd__group-label">Language</p>'
      +         '<div class="ztd__grid">' + optsHtml(LANG, curLang(), 'lang') + '</div></div>'
      +       '<div class="ztd__group"><p class="ztd__group-label">Display mode · 版面</p>'
      +         '<div class="ztd__grid">' + optsHtml(NAV, curNav(), 'nav') + '</div></div>'
      +       '<div class="ztd__group"><button class="ztd__row" data-act="reonboard"><span>重新顯示首次 popup</span></button></div>'
      /* 送審資料會累積：一個項目送出過就不能再送（作品已經在審核隊伍裡），
         要反覆示範上架流程就得先把它清回四筆種子。放在設置頁而不是掛上面的
         全域 Reset——那顆管的是 devstate，兩者清的東西不同、混在一起會誤清。 */
      +       '<div class="ztd__group"><button class="ztd__row" data-act="reset-review"><span>重置送審資料</span></button></div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="ztd__foot"><button class="ztd__reset" data-act="reset">Reset</button>'
      +     '<span class="ztd__muted">Alt＋右鍵 開關 · 拖標題移動 · 拉底邊調高</span></div>'
      + '</div>';
    applyGeo();
  }
  var OPEN_LS = 'ztor.devtools.open';   // 跨頁記住開/關，換頁不被重置
  var MIN_LS = 'ztor.devtools.min';     // 跨頁記住縮小/展開
  var TAB_LS = 'ztor.devtools.tab';     // 跨頁記住目前 tab（情境/開發/設置）
  var activeTab = (function () {
    try { var t = localStorage.getItem(TAB_LS); if (t === 'scenario' || t === 'dev' || t === 'settings') return t; } catch (e) {}
    return 'scenario';
  })();
  try { if (localStorage.getItem(MIN_LS) === '1') root.classList.add('is-min'); } catch (e) {}
  paint();
  document.body.appendChild(root);
  /* 跨頁還原開啟狀態：上一頁開著就自動開（換頁不再被關掉）*/
  try { if (localStorage.getItem(OPEN_LS) === '1') open(); } catch (e) {}

  var hl = document.createElement('div');
  hl.className = 'ztd-hl';
  hl.innerHTML = '<span class="ztd-hl__tag"></span>';
  document.body.appendChild(hl);

  function open() { root.classList.add('is-open'); applyGeo(); try { localStorage.setItem(OPEN_LS, '1'); } catch (e) {} }
  function close() { root.classList.remove('is-open'); setInspect(false); try { localStorage.setItem(OPEN_LS, '0'); } catch (e) {} }
  /* is-open / is-min 在 root 上、innerHTML 只換子節點故會保留；inspect 由 paint 讀 `inspecting` 渲染 */
  function update() { paint(); persist(); emit(); }

  /* ---- 已建立元件對照表（block class 根 → 元件名）。
     **自動**從頁面載入的 ds-components/*.css 推導：掃每支元件 CSS 的規則、
     取每條 selector 第一個 class 的 block 根，對應到「檔名→元件名」。
     頁面用到的元件其 CSS 必然載入，故涵蓋永遠正確、新元件免手動維護。
     少數住 shared.css 的元件（stepper / wizard / app-sidebar）以小清單補上。
     （file:// 直開會因 SecurityError 讀不到 cssRules，退回只剩補充清單；
       以 http / Vercel 開啟則完整。）---- */
  function blockOf(cls) { return cls.split('__')[0].split('--')[0]; }
  var NAME_OVERRIDE = {
    'kpi': 'KPI tile', 'header': 'App nav · topbar', 'dropdown-menu': 'Dropdown menu',
    'selection-card': 'Selection card', 'store-settings': 'Store settings', 'field-system': 'Field system',
    'payout-modal': 'Payout modal', 'cookie-banner': 'Cookie banner', 'empty-stub': 'Empty stub',
    'page-intro': 'Page intro', 'product-list': 'Product list', 'project-list': 'Project list',
    'preview-card': 'Preview card', 'preview-panel': 'Preview panel', 'readiness': 'Readiness card',
    'upload-tile': 'Upload tile', 'field-pill': 'Field pill', 'data-list': 'Data list',
  };
  function prettyName(stem) {
    if (NAME_OVERRIDE[stem]) return NAME_OVERRIDE[stem];
    return stem.replace(/-/g, ' ').replace(/^\w/, function (c) { return c.toUpperCase(); });
  }
  var REG = {};
  function collectRules(rules, name) {
    for (var j = 0; j < rules.length; j++) {
      var r = rules[j];
      if (r.selectorText) {
        var m = r.selectorText.match(/\.[A-Za-z][\w-]*/);   // 該 selector 第一個 class
        if (m) { var b = blockOf(m[0].slice(1)); if (!REG[b]) REG[b] = name; }
      } else if (r.cssRules) { collectRules(r.cssRules, name); }   // @media 等遞迴
    }
  }
  // 檔名 ≠ 主 class 根的少數元件（file:// 後備用，cssRules 讀不到時仍能認出）
  var FILE_BLOCK_ALIAS = { 'button': 'btn', 'field-system': 'field' };
  function buildReg() {
    REG = { 'stepper': 'Stepper', 'wizard': 'Wizard frame', 'app-sidebar': 'App nav · sidebar', 'app-topbar': 'App nav · topbar' };  // shared.css 持有的元件，手動補充
    var sheets = document.styleSheets;
    for (var i = 0; i < sheets.length; i++) {
      var href = sheets[i].href || '';
      if (href.indexOf('/ds-components/') < 0) continue;
      var file = href.split('/').pop().split('?')[0].replace('.css', '');
      if (file === '_tokens' || file === 'fonts' || file === 'navigation-menu') continue;
      // 檔名／別名後備 key：即使 cssRules 被擋（file://），多數「主 class＝檔名」的元件仍能認出
      if (!REG[file]) REG[file] = prettyName(file);
      if (FILE_BLOCK_ALIAS[file] && !REG[FILE_BLOCK_ALIAS[file]]) REG[FILE_BLOCK_ALIAS[file]] = prettyName(file);
      var rules; try { rules = sheets[i].cssRules; } catch (e) { continue; }   // 跨來源/file:// → 至少留檔名/別名 key
      if (rules) collectRules(rules, prettyName(file));
    }
  }
  buildReg();
  function componentOf(el) {
    if (!el || !el.getAttribute) return null;
    var classes = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean);
    for (var i = 0; i < classes.length; i++) { if (REG[blockOf(classes[i])]) return REG[blockOf(classes[i])]; }
    return null;
  }
  function containerComponent(el) {
    var n = el.parentElement;
    while (n && n !== document.body) { var c = componentOf(n); if (c) return c; n = n.parentElement; }
    return null;
  }

  /* ---- inspector ---- */
  var inspecting = false, locked = null;
  function setInspect(on) {
    if (on) buildReg();   // 重建對照表，涵蓋初始化後才載入的元件 CSS
    inspecting = on; locked = null;
    var btn = root.querySelector('[data-act="toggle-inspect"]');
    if (btn) btn.classList.toggle('is-on', on);
    var box = root.querySelector('#ztd-inspect');
    if (box) box.classList.remove('is-locked');
    if (!on) { hl.classList.remove('is-on'); if (box) box.innerHTML = '<div class="ztd__inspect-empty">開啟後把游標移到頁面元素；點擊鎖定。橘框＝已建立元件、藍框＝非元件。</div>'; }
  }
  function selectorOf(el) {
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    if (cls.length) s += '.' + cls.join('.');
    return s;
  }
  function rowsFor(el) {
    var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    function row(k, v) { return '<div class="ztd__inspect-row"><span class="ztd__inspect-k">' + k + '</span><span class="ztd__inspect-v">' + v + '</span></div>'; }
    var comp = componentOf(el), inside = comp ? null : containerComponent(el);
    var compVal = comp ? '<span class="ztd__badge">' + comp + '</span>'
      : (inside ? '<span class="ztd__muted">— 非元件 class（位於 ' + inside + ' 內）</span>'
        : '<span class="ztd__muted">— 非元件 class（純 DOM 元素）</span>');
    return row('component', compVal)
      + row('class', selectorOf(el))
      + row('size', Math.round(r.width) + ' × ' + Math.round(r.height))
      + row('box', 'm ' + cs.margin.replace(/px/g, '') + ' · p ' + cs.padding.replace(/px/g, '') + ' · b ' + parseInt(cs.borderTopWidth) )
      + row('type', cs.fontSize + ' ' + (cs.fontFamily.split(',')[0].replace(/["']/g, '')) + ' ' + cs.fontWeight)
      + row('color', cs.color + (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? ' · bg ' + cs.backgroundColor : ''));
  }
  /* elementFromPoint 會跳過 pointer-events:none 的元素（如 disabled 按鈕），
     回傳上一層。這裡用 getBoundingClientRect 往下精修到「座標落在的最深子元素」，
     讓 inspect 也選得到 disabled / pointer-events:none 的元素。 */
  function refine(el, x, y) {
    var node = el, descended = true;
    while (descended) {
      descended = false;
      var kids = node.children;
      for (var i = kids.length - 1; i >= 0; i--) {   // 反向＝接近上層 paint order
        var c = kids[i];
        if (c.closest && c.closest('.ztd')) continue;
        var r = c.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          node = c; descended = true; break;
        }
      }
    }
    return node;
  }
  function showHl(el) {
    var r = el.getBoundingClientRect();
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px';
    hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
    hl.classList.add('is-on');
    var comp = componentOf(el);
    hl.classList.toggle('ztd-hl--component', !!comp);
    hl.querySelector('.ztd-hl__tag').textContent = (comp ? comp + ' · ' : '') + selectorOf(el) + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
  }
  function readout(el) {
    var box = root.querySelector('#ztd-inspect'); if (box) box.innerHTML = rowsFor(el);
  }
  document.addEventListener('mousemove', function (e) {
    if (!inspecting || locked) return;
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el.closest('.ztd') || el === hl || el.closest('.ztd-hl')) return;
    el = refine(el, e.clientX, e.clientY);
    showHl(el); readout(el);
  }, true);
  document.addEventListener('click', function (e) {
    if (!inspecting) return;
    if (e.target.closest('.ztd')) return;     // 面板內互動照常
    e.preventDefault(); e.stopPropagation();
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el.closest('.ztd')) return;
    el = refine(el, e.clientX, e.clientY);
    locked = el; showHl(el); readout(el);
    var box = root.querySelector('#ztd-inspect'); if (box) box.classList.add('is-locked');
  }, true);
  window.addEventListener('scroll', function () { if (inspecting && locked) showHl(locked); }, true);

  root.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-act],[data-kind]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'close') return close();
    if (act === 'minimize') { var m = root.classList.toggle('is-min'); try { localStorage.setItem(MIN_LS, m ? '1' : '0'); } catch (e) {} return paint(); }
    if (act === 'tab') { activeTab = btn.getAttribute('data-tab'); try { localStorage.setItem(TAB_LS, activeTab); } catch (e) {} return paint(); }
    if (act === 'reset') {
      state = Object.assign({}, DEFAULTS); state.pageOpts = {}; seedPageOpts(); setInspect(false);
      /* 2026-09-18 D288：電子商店的下架／封存／連動結果記在 sessionStorage（products-store 的工作階段覆蓋），Reset 一併清掉回到 seed */
      if (window.ProductsStore && window.ProductsStore.forgetSession) window.ProductsStore.forgetSession();
      if (window.UnlockStore && window.UnlockStore.forget) window.UnlockStore.forget();   /* D630 限庫房解鎖購買的工作階段覆蓋 */
      return update();
    }
    if (act === 'reonboard') { try { localStorage.removeItem(ONBOARD_LS); } catch (e) {} showOnboarding(); return; }
    /* 清回四筆種子後重新整理：審核狀態塊、發文類型下拉、項目狀態徽章都是載入時算的，
       不 reload 的話畫面還停在舊結果，看起來像沒清掉。 */
    if (act === 'reset-review') {
      /* devtools 每頁都在，work-review-store 只掛在四個頁面——不在的頁面直接砍
         localStorage，store 下次讀取到空的就會自己重種。用前綴掃而不是寫死鍵名，
         版本號往前走（v2→v3）時這裡不用跟著改。 */
      if (window.ztorWorkReview) window.ztorWorkReview.reset();
      else try {
        Object.keys(localStorage)
          .filter(function (k) { return k.indexOf('ztor.workReview') === 0; })
          .forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) {}
      location.reload();
      return;
    }
    if (act === 'toggle-skip') { state.skipValidation = !state.skipValidation; return update(); }
    if (act === 'toggle-future') { state.showFuture = !state.showFuture; return update(); }
    if (act === 'toggle-inspect') { setInspect(!inspecting); return; }
    if (act === 'page-action') { var pa = PAGE_ACTIONS.filter(function (x) { return x.key === btn.getAttribute('data-key'); })[0]; if (pa && pa.run) pa.run(); return; }
    var kind = btn.getAttribute('data-kind');
    if (!kind) return;
    var val = btn.getAttribute('data-val');
    /* page-scoped 預覽開關：存 state.pageOpts[group]，emit 時併入 detail.pageOpts 派給該頁 */
    if (kind === 'page') { state.pageOpts[btn.getAttribute('data-group')] = val; return update(); }
    /* 外觀類：呼叫既有系統（自行持久化），再 repaint 更新高亮；不動 devstate */
    if (kind === 'theme') { if (window.ztorTheme) window.ztorTheme.setPreference(val); return paint(); }
    if (kind === 'lang')  { if (window.setLang) window.setLang(val); return paint(); }
    if (kind === 'nav')   { if (window.ztorNavMode) window.ztorNavMode.set(val); return paint(); }
    /* persona＝「Persona · 資料人格」組：切換資料人格（default/nick/userB）；
       set() 內部 reload，資料檔與覆蓋層在下次載入生效。
       role＝「Role · 身分」組：general｜admin 兩態，走 window.ztorCreator.setRole()；
       導覽由它派發的 ztor:creator-changed 事件即時重繪（sidebar.js mountAndRestore
       ＋ Admin 頁門禁），不需要額外呼叫 reload。 */
    if (kind === 'persona') { if (window.ztorPersona) window.ztorPersona.set(val); return; }
    if (kind === 'role') { if (window.ztorCreator) window.ztorCreator.setRole(val); return paint(); }
    /* sizeguides：'seed'＝清掉 localStorage 讓 store 重鋪三份示範；'none'＝寫入空陣列（store 不會自己長回來）。 */
    if (kind === 'sizeguides') {
      try { if (val === 'none') localStorage.setItem(SG_LS, '[]'); else localStorage.removeItem(SG_LS); } catch (e) {}
      location.reload();
      return;
    }
    state[kind] = val; update();
  });

  /* 版本 dropdown（原生 select 觸發 change 而非 click）：套用選定版本 */
  root.addEventListener('change', function (e) {
    var sel = e.target.closest('select[data-ver-select]');
    if (!sel) return;
    if (goRelease(sel.value)) return;
    state.version = sel.value; update();
  });

  /* 拖移：標題列為把手（避開頭部按鈕）。拖移後改用 left/top 定位 */
  root.addEventListener('pointerdown', function (e) {
    var head = e.target.closest('.ztd__head'); if (!head) return;
    if (e.target.closest('.ztd__iconbtn')) return;
    var p = root.querySelector('.ztd__panel'); var r = p.getBoundingClientRect();
    var ox = e.clientX - r.left, oy = e.clientY - r.top;
    p.style.right = 'auto'; p.style.bottom = 'auto'; p.style.left = r.left + 'px'; p.style.top = r.top + 'px';
    function mv(ev) {
      p.style.left = Math.max(6, Math.min(window.innerWidth - r.width - 6, ev.clientX - ox)) + 'px';
      p.style.top = Math.max(6, Math.min(window.innerHeight - 44, ev.clientY - oy)) + 'px';
    }
    function up() {
      document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
      geo.left = parseInt(p.style.left); geo.top = parseInt(p.style.top); geo.height = p.offsetHeight; saveGeo();
    }
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    e.preventDefault();
  });
  /* 原生 resize（CSS resize:vertical）結束後存高度 */
  document.addEventListener('mouseup', function () {
    if (!root.classList.contains('is-open')) return;
    var p = root.querySelector('.ztd__panel'); if (!p) return;
    if (p.offsetHeight !== geo.height) { geo.height = p.offsetHeight; saveGeo(); }
  });

  /* Alt(Option) ＋ 右鍵：唯一開啟入口；純右鍵不攔截 */
  document.addEventListener('contextmenu', function (e) {
    if (!e.altKey) return;
    e.preventDefault();
    root.classList.contains('is-open') ? close() : open();
  });
  /* 同一個手勢發生在被嵌入的 iframe 裡（detail-sheet、embed-modal）時，
     由那份文件 postMessage 過來——iframe 的事件不會冒泡，只能這樣接。
     只認自家訊息格式，不驗 origin 是因為原型也跑在 file://（origin 為 "null"）。 */
  window.addEventListener('message', function (e) {
    if (!e.data || e.data.ztor !== 'devtools-toggle') return;
    root.classList.contains('is-open') ? close() : open();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (inspecting) { setInspect(false); return; }
    if (root.classList.contains('is-open')) close();
  });

  /* 從別處（topbar 按鈕、Settings）改了主題/語言/版面時，面板開著就同步高亮 */
  function syncAppearance() { if (root.classList.contains('is-open') && !inspecting) paint(); }
  document.addEventListener('ztor:theme-changed', syncAppearance);
  document.addEventListener('ztor:navmode-changed', syncAppearance);
  document.addEventListener('ztor:creator-changed', syncAppearance);
  document.addEventListener('i18n:applied', syncAppearance);

  window.ztorDevState = {
    get: function () { return Object.assign({}, state); },
    set: function (patch) { Object.assign(state, patch || {}); update(); },
    on: function (cb) { if (typeof cb === 'function') listeners.push(cb); },
    /* 2026-10-07（D366）：給 JS 事後畫出來的選單用——頁面先問「這個功能在目前版本裡嗎」決定要不要畫，
       畫完再呼叫 regate() 讓新節點上的 data-feat 照版本收起（MutationObserver 只重跑路由閘，不重跑 data-feat）。 */
    featOn: function (id) { var a = tiersForRule(curVersionRule()); return !a || !!state.showFuture || a.indexOf(featTier(String(id))) >= 0; },
    regate: function () { applyVersion(); },
    /* 2026-10-23：給 sidebar.js 的依功能放行路由用——只看版本規則、不看 showFuture（預覽不能把被擋的頁打開）。 */
    featInVersion: function (id) { var a = tiersForRule(curVersionRule()); return !a || a.indexOf(featTier(String(id))) >= 0; },
  };
  /* 2026-11-26（D551）：events-store 比 devtools 早讀資料、當下不知道版本——把 store 需要提早知道的功能開關寫進
     localStorage `ztor.feat-off`，store 同步讀；值跟上次不同就重新整理一次（同一個值不會再重整，不會循環）。 */
  (function () {
    try {
      var off = ['S150', 'S118', 'S153'].filter(function (id) { return !window.ztorDevState.featOn(id); }).join(',');   /* D569：S118／S153 給 fans-roster.js 算總數 */
      if ((localStorage.getItem('ztor.feat-off') || '') === off) return;
      localStorage.setItem('ztor.feat-off', off);
      if (localStorage.getItem('ztor.feat-off') === off && (window.ztorEvents || window.ztorFans)) location.reload();
    } catch (e) { /* 存取不到就不重整 */ }
  })();
  emit();
  loadVersions();
  /* partials/i18n 會在初次 applyVersion 後注入連結；新節點也必須遵守 full-only route gate。 */
  if (window.MutationObserver) {
    new MutationObserver(function () { applyRouteRedirects(); applyRouteAvailability(); })
      .observe(document.body, { childList: true, subtree: true });
  }
  /* 任何同源 iframe 載入完都補套一次版本閘（load 不冒泡，用捕獲階段接）：覆蓋層、組合包／商店的「新增商品」彈窗
     （create-product.html?embed=1）等都靠這裡，不必各自記得呼叫 regate()。 */
  document.addEventListener('load', function (e) {
    if (e.target && e.target.tagName === 'IFRAME') applyVersion();
  }, true);
  /* 首次進站：跳 popup 選版本 → 確定進入（每裝置第一次；手機免 Alt＋右鍵也能設版本）*/
  var ONBOARD_LS = 'ztor.devtools.onboarded';
  function showOnboarding() {
    var _old = document.querySelector('.ztd-onb'); if (_old) _old.remove();
    var ov = document.createElement('div'); ov.className = 'ztd-onb';
    var sel = state.version || 'full';
    function draw() {
      ov.innerHTML = '<div class="ztd-onb__card">'
        + '<div class="ztd-onb__title">' + SPARK + 'Cheat Codes</div>'
        + '<p class="ztd-onb__sub">選擇要檢視的版本。之後桌面可 Alt＋右鍵叫出完整面板再調整。</p>'
        + verRows(sel, 'onb')
        + '<button class="ztd-onb__ok">確定</button>'
        + '</div>';
    }
    draw();
    ov.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-onb]');
      if (opt) { sel = opt.getAttribute('data-onb'); draw(); return; }
      if (e.target.closest('.ztd-onb__ok')) {
        try { localStorage.setItem(ONBOARD_LS, '1'); } catch (e) {}
        if (goRelease(sel)) return;
        state.version = sel; update();
        ov.remove();
      }
    });
    document.body.appendChild(ov);
  }
  try { if (!RELEASE_LOCK && !localStorage.getItem(ONBOARD_LS)) showOnboarding(); } catch (e) {}
})();
