/* orders-store.js · 訂單 demo 資料的單一來源（2026-08-07）
   ------------------------------------------------------------------
   在此之前，訂單清單（orders.html）的四列寫死在 HTML，而 order-detail.html 是
   一份與清單無關的寫死樣本（#ZT-10482）；清單「點任何一列」都導到同一個網址、
   不帶訂單編號，所以從純數位訂單 #ZT-10481 點進去看到的是別人的資料，狀態自然
   對不上（清單寫「已交付」、明細的出貨彈窗講的卻是實體物流）。

   本檔把訂單資料收成一份，清單與明細同吃：
     · orders.html        依 list() 產生列，列上帶 data-order-id，點列 → order-detail.html?id=<id>
     · order-detail.html  依 ?id= 讀 get(id)；沒帶 id 用 first()；查無 id 顯示查詢失敗

   ── 狀態語言（規格 0-設計規格書 §7.2「訂單」列，2026-09-09 隨 D253 改寫）──────
     待付款（Unpaid）／已付款（Paid）／待出貨（To Ship）／已出貨（Shipped）／
     已完成（Completed）／爭議（Disputed）／已取消（Cancelled）
   ⚠ 本軸沒有「已退款（Refunded）」（D253）：平台不提供任何退款動作，退款一律發生在
     平台外且必先於作廢，兩件事永遠成對發生，故用「已取消」單一狀態表達。
   兩條軸不混用（5.1.5.3.1 §2.2／PCR-001）：
     pay      付款・結算軸：unpaid | paid | disputed | cancelled（§7.2 規定單筆訂單
              只屬其中一個值，所以這是單值不是陣列；cancelled＝所有品項皆已作廢的
              終態，取代原本的 refunded，見 isCancelled()）
     fulfil   履約軸：toship | pickup | shipped | completed（可並列，混合訂單兩顆）
              待付款訂單還沒有履約動作，故 fulfil 為空陣列，兩處畫面都以「—」呈現；
              訂單進 cancelled 終態後履約也不會再發生，同樣以「—」呈現（見消費頁）。
   ⚠ 舊原型用過的「Delivered／已交付」不在 §7.2 的狀態表內，2026-08-07 統一收回
     「已完成（Completed）」，不再有第三個說法。

   ── 履約型態 kind（決定明細頁怎麼呈現，5.1.5.3.1 §2.5 區塊狀態）──────
     shipping  含實體物流：出貨彈窗顯示物流商＋追蹤碼（同一單併有數位品項也算這型，
               因為這張單確實要寄一件實體物出去）
     mixed     物流＋現場 QR 領取：同上，取貨品項在品項列顯示待取貨與場次入口
     pickup    純現場 QR 領取：§2.5「純取貨訂單不顯示物流商／追蹤碼欄位，改引導至
               核銷與領點」，核銷在 pickup.html 的場次 scanner
     digital   純數位：無實體物流，改呈現數位交付狀態，不顯示物流商／追蹤碼

   ── 2026-08-07 第二輪：把 demo 資料補到蓋滿狀態矩陣（使用者裁示）──────
   原本只有四筆（混合／純數位／爭議／已出貨），七個篩選頁籤裡的「待付款」是空的，
   純現場取貨、實體＋數位同單、部分退款、多品項這幾種也都沒有樣本。補到 12 筆，
   目標是「每個頁籤點下去都有結果、每種履約組合都看得到」，不是筆數愈多愈好。
   世界觀沿用站上既有的港片素材（九龍夜行／海上霸姬）與 js/products-store.js 的商品名；
   買家名沿用既有的「名＋姓氏縮寫」寫法。品項名走 i18n key，所以周湯豪 persona
   切過去時由 js/i18n.js 的 PERSONA_DICT.nick 覆蓋成他自己的作品衍生物。

   ── 金額口徑 ────────────────────────────────────────────────────
   金額為 demo 示意值，口徑仍以收入管理（Earnings）為準、明細頁不重算（§2.3.2）。
   每一筆都照同一條算式，隨手抽一筆都驗得平：
     商品金額（goods）＝各品項小計加總
     平台費（platform）＝商品金額 × 15%（§7.6 一般商品費率）
     支付費（payment） ＝商品金額 × 2.4%（§7.6 全站支付費）
     淨額（net）       ＝商品金額 ＋ 運費 － 平台費 － 支付費
   #ZT-10482 原本寫死的支付費是 −$1.30（＝2.32%，與 2.4% 對不上），本輪一併更正為
   −$1.34、淨額 $51.26，讓 12 筆共用同一條算式。

   ── 買家付款幣別 fx（2026-08-07 建立，2026-11-05 D514 改寫，2026-11-06 D517 補展開）──
   訂單金額記在品項的基準幣別（＝創作者幣別，D514）。粉絲用別的幣別付款時 fx 帶付款幣別、
   結帳鎖定的匯率與時點，明細頁的金額拆解多出「換匯手續費」與「買家實付」兩列（§2.3.2）；
   同幣別訂單 fx 為 null，兩列都不產生。
   粉絲端只看到一個價格；D539 起只有 Admin（含代管態）在明細頁看得到這兩列與展開，創作者模式不顯示（isAdminView()）：
   fx.before＝換算前金額（基準幣別）、fx.after＝換算後金額（付款幣別）、fx.paidBase＝買家實付的創作者幣別金額。

   ── 換匯手續費 fx.swap（2026-11-05 D514 決定六，D517 決定一修訂）──────────
   粉絲付款幣別與基準幣別不同時併進粉絲看到的售價、歸平台。基準＝品項折後實付換算成付款幣別（運費不計入，
   〔推導〕2；折扣先算完，〔推導〕6），乘成交當下凍結的費率。粉絲實付＝品項＋運費＋換匯手續費。
   淨額、平台費、支付費一律不看這筆（不是創作者收入；支付費基準不變，〔推導〕4），所以 amounts 不動。
   bookyay 帶入的票照一般規則收（D517 決定六，港幣不收的特例退場）。費率依幣別配對（D540），起始 3% 是示意值（ASSUMPTIONS UIA-334）。
   退款含不含換匯手續費改回〔產品待確認〕（D517 決定八）：撤銷隨品項退的算法 swapBack() 退場。

   ── 領取單位（Pickup unit）資料層（2026-09-03，使用者裁決 D240）─────────────
   定義權威在 documents/0-設計規格書.md §7.2「領取單位（Pickup unit）的正式定義」，
   本檔只落地：每個 mode:'pickup' 品項新增 units［長度＝qty］，元素含 code／status／
   at／session；status 四值 pending（待核銷）｜done（已核銷）｜unset（核銷場次待設定，
   商品未綁場次時 session 為 null）｜void（Admin 作廢，領取碼即刻失效）。組合商品
   品項 mode:'bundle'，members 展開成成員商品的領取單位（成員 qty × 組合 qty），
   組合本身不產生碼；成員 units 多帶 from 標記來源組合，mode:'ship' 的成員沒有 units
   （依裁決二）。
   #ZT-10482（Mika L.）藉這輪追加一顆組合品項「Launch night bundle」示範混合取貨，
   goods／platform／payment／net／total／fx 一併重算（142.00 / −21.30 / −3.41 /
   125.29 / 142.00 / NT$4,725.00），與本節開頭「金額口徑」同一條算式；上方 2026-08-07
   的舊註解（$56.00 系列數字）是那一輪的歷史記錄，不再是這筆訂單的現況。
   輔助函式 unitsOf(order)／unitSummary(item) 掛在 window.ztorOrders，供
   scanner.html／pickup-detail.html／order-detail.html 之後接這份資料層時使用。

   ── 作廢即失效（2026-09-03 D242，2026-09-09 隨 D253 收斂觸發源）───────────
   裁決見 documents/decisions.md D242／D253：Admin 作廢訂單品項時，該品項展開的全部
   領取單位轉 void、領取碼即刻失效、不可再核銷；作廢的若是組合品項，只有被作廢成員的
   單位失效，其餘成員不受影響。**唯一觸發源是 Admin 作廢**（D253 收斂 D242 原本「退款
   成立」與「作廢」兩個觸發源為一個——平台不再提供退款動作，退款一律先發生在平台外，
   系統只承接完成後的作廢動作）。demo 訂單落地這條規則：
     #ZT-10471（Yuki H.）── 同一訂單裡一個品項已作廢失效、另一個品項仍可領的最小對照：
       vinyl（PU-10471-01）因作廢轉 void，cap（PU-10471-02）不受影響仍待核銷。
     #ZT-10473（Jonas P.）── 組合的部分成員被作廢：「Launch night bundle」的 cap 成員
       兩件都轉 void（PU-10473-01／02），vinyl 成員（PU-10473-03）不受影響仍待核銷。
       「是否允許只作廢組合中的部分成員」屬 D242 未定清單第 1 項（隨 D253 改指作廢），
       本檔只落地「若發生，對應到哪些單位」這條已裁決規則。
   unitSummary(item) 回傳新增 voided／unset 兩個計數（見下方定義）：total／done 意義
   不變，voided＝已因作廢失效的件數、unset＝核銷場次待設定的件數；pending（待核銷）＝
   total − done − voided − unset，未另開欄位。三個消費頁共用同一口徑：**voided 的件
   不算進待核銷**（規格 5.1.5.3.1 §2.3.1／5.1.5.15 F4.1）。

   ── 作廢明細（Void，2026-09-08 D252 建立，2026-09-09 隨 D253 擴大範圍）──────
   定義權威在 documents/5.1.5.3.1-訂單詳情.md 與 0-設計規格書.md §7.2；本檔只落地：
     · 作廢以「品項（訂單明細）」為單位，逐筆執行，Admin 專屬（Creator 與買家不能作廢）。
     · 可作廢條件＝該品項尚未完成履約，且尚未作廢。「未完成履約」依品項型態各自判準
       （D253 推翻 D252 原本僅取貨型可作廢的限制）：
         取貨型（含組合內的取貨成員）── 所有領取單位皆未核銷（沒有任何一件 status
           === 'done'）。
         出貨型（mode:'ship'）── 所屬訂單尚未標記出貨（shipStage 不是 shipped／
           completed）。demo 資料裡出貨型品項沒有自己的狀態欄位，讀訂單層的履約軸。
         數位（mode:'digital'）── 尚未交付，判準是訂單層 delivery.on 是否有日期。
           即時下載型的數位訂單付款當下就交付完成（有 delivery.on）＝終態不可作廢；
           預購／尚未發布的數位商品沒有 delivery.on＝未完成履約、可作廢（樣本見
           #ZT-10488）。
     · 作廢效果＝有領取單位的品項（取貨型／含取貨成員的組合），其展開的全部領取單位
       status → 'void'，領取碼即刻失效；沒有領取單位的品項（出貨型、數位、全為 ship
       成員的組合）改在品項自己身上記 `voided: true` ＋ `voidedAt`。兩種記法的終態
       意義相同，只是資料形狀不同（有沒有領取碼可以失效）。
     · 訂單層＝所有品項皆已作廢時，訂單進終態「已取消（Cancelled）」；否則訂單狀態不變、
       只有品項層顯示已取消。這個值是**衍生**的（isCancelled(order)），不是第三條狀態軸——
       fulfil 軸的語意不動（PCR-001）；pay 軸則依 D253 把 cancelled 當作 unpaid／paid／
       disputed 之外的第四個值，o.cancelled 是把這個衍生結果快取起來給清單與明細頁用。
     · 原型不做的事：庫存回補**由後端執行**，本原型只在確認彈窗提示會發生（D431，2026-10-16：
       撤銷一律不寄 email，原本的「訂單已取消」信退場）；作廢也不呼叫 Stripe——人工退款是Admin在 Stripe 後台（平台外）先做完
       的前置，平台不處理任何金流。
   demo 資料（都在下方 ORDERS 內）：
     #ZT-10467 部分品項已作廢——黑膠整項作廢、帽子仍可領，訂單狀態不變（pay 仍 paid）。
     #ZT-10466 全部品項已作廢——單品與組合成員全數失效，訂單進「已取消」（pay 改
       cancelled）。
   2026-09-09 D253 改寫前，本節與下一節原本各自描述「退款即失效」與「作廢明細」兩條
   相關但獨立的規則，並各自留了對照 demo；D253 把兩者收斂成一個模型（作廢是唯一觸發
   源），原本 6 筆 `pay:'refunded'` 的 demo 訂單一併改寫——見下方 ORDERS 各筆的行內
   註記（上游規格改動的原文備份於 documents/backup_plan.md Plan305；本檔屬呈現層，
   改寫前後的差異只留在本檔行內註記與 git 歷史）。

   ── 平台費組成（2026-09-29 D333）──────────────────────────────────
   規格 5.1.5.3.1 §2.3.2「平台費可展開」：同一張訂單的品項可能落在不同費率葉節點，
   平台費逐品項用各自葉節點的費率算、再加總（D309）。本檔只落地資料形狀：
     · 品項可帶 feeLeaf（葉節點，對應 admin-platform-fees.html 的 fees.leaf.* key）
       與 feePct（售出當下凍結的費率 %）。沒帶時依履約型態推：ship／pickup → 直售·
       實體商品、digital → 直售·數位商品、bundle → 組合商品，費率一律 15%——也就是
       其餘既有訂單一直在用的那條算式，所以它們的平台費合計不變。
     · platformLines(order) 依「葉節點＋費率」分組，回傳每組的計費基準與平台費。
       計費基準＝該組品項折後實付（D278）；整單型折抵（分級、優惠碼、平台滿額）按
       各組實付比例分攤（D309），最後一組吃尾差，各組基準加總剛好等於折後品項實付。
     · 費率是訂單自己凍結的值（§7.6 費率版本），不是讀 admin-platform-fees.html 的
       當前值——所以這裡的 15% 與費率設定頁目前的 5% 不衝突（後者的示範值見
       ASSUMPTIONS UIA-169）。
   混合費率示範＝#ZT-10489（Aiko S.）：紀念 T 恤（直售·實體 15%）＋原聲帶數位下載
   （直售·數位 15%）＋首映夜雙人套票組合包（含活動票券成員，整筆走活動 › 現場活動
   票券 5%，D293）。平台費 32×15% ＋ 12×15% ＋ 120×5% ＝ 4.80 ＋ 1.80 ＋ 6.00 ＝ 12.60；
   支付費看買家實付（含運費）一次算：(164 ＋ 8) × 2.4% ＝ 4.128 → 4.13（D333 決定二，
   不逐品項拆）；淨額 164 ＋ 8 − 12.60 − 4.13 ＝ 155.27；fx.paid ＝ 172 × 31.5 ＝ 5,418。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  /* 場次代號：沿用 pickup.html 既有示範場次（data-pk-url 的 tpe-signing-7f3a2），
     單一來源、不在各筆訂單重複硬寫字串。 */
  var PICKUP_SESSION = 'tpe-signing-7f3a2';
  /* 2026-10-22（D471，修訂 D470）：訂單詳情的品項取貨狀態要寫出「在哪一場領」——場次照品項所屬商品
     （組合包設了自己的場次時照組合包）的場次，就是領取單位上的 session，不另記買家選擇。
     SESSIONS＝場次代號 → 名稱 i18n key 與場次詳情網址（第二場同 pickup.html 的 khh-fanmeet-9d1c4）。 */
  var SESSIONS = {
    'tpe-signing-7f3a2': { nameKey: 'pk.row1.name', name: 'Taipei signing — pickup', href: 'pickup-detail.html?s=active' },
    'khh-fanmeet-9d1c4': { nameKey: 'pk.row2.name', name: 'Kaohsiung fan-meet — pickup', href: 'pickup-detail.html?s=scheduled' }
  };
  /* 品項（或組合成員）的領取單位屬於哪一場 → { code, nameKey, name, href }；核銷場次待設定（session 為 null）＝null */
  function sessionOf(it) {
    var u = it && it.units && it.units.filter(function (x) { return x.session; })[0];
    if (!u) return null;
    var s = SESSIONS[u.session] || { nameKey: '', name: u.session, href: 'pickup.html' };
    return { code: u.session, nameKey: s.nameKey, name: s.name, href: s.href };
  }

  /* 幣別模型（D514，取代 2026-08-07 的「商店結算幣別＝USD」）：金額記在基準幣別（＝創作者幣別）。
     這批電子商店示範訂單的創作者幣別是 USD（與創作者預設 TWD 不同，只是示範資料沿用，ASSUMPTIONS UIA-334），
     買家在台灣、以 TWD 付款，所以跨幣別是常態。刻意留兩個對照：
       ZT-10470 買家在舊金山（USD）＝同幣別，fx 為 null，驗證「同幣別不產生換算列」（§2.3.2）
       ZT-10469 純數位、無寄送地址的海外買家（SGD；D539 前是第五種幣別，幣別只剩四種後改成新加坡幣），讓幣別不只一種
     下方資料裡的 fx.paid ＝（商品金額＋運費）× 匯率；applySwap() 再加上換匯手續費。 */
  var ORDERS = [
    {
      /* 混合費率（2026-09-29 D333）：同一張單裡有三個費率葉節點——實體 T 恤、數位下載、
         含活動票券的組合包。組合包整筆走活動票務費率、不拆成員（D293），所以平台費
         展開後是三列、兩種費率。算式見檔頭「平台費組成」。放在陣列第一筆＝沒帶 ?id=
         打開訂單詳情時預設看到的就是這一筆。 */
      id: 'ZT-10489', date: '2026-06-10', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10489 aiko 九龍夜行 紀念 t 恤 原聲帶 首映夜 雙人套票 kowloon after dark tee ost premiere night ticket bundle',
      buyer: {
        name: 'Aiko S.',
        shipTo: '5F, No. 88, Sec. 2, Zhongshan N. Rd, Taipei 104, TW',
        country: 'TW', city: 'Taipei',
        contact: 'aiko.s@example.com'
      },
      items: [
        {
          nameKey: 'od.item2.name', name: 'Kowloon After Dark tee (M)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$32.00', amt: 32, mode: 'ship',
          feeLeaf: 'eshop.physical', feePct: 15,
          productId: 'tee', opts: { size: 'M' },
          snap: {
            price: '$32.00', variant: 'M',
            desc: 'Soft-washed cotton tee with a 九龍夜行 print. Unisex fit.',
            manage: 'product-detail.html?id=tee'
          }
        },
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark OST — digital download',
          catKey: 'cp.dsub.album', qty: 1, unit: '$12.00', amt: 12, mode: 'digital',
          feeLeaf: 'eshop.digital', feePct: 15,
          snap: {
            price: '$12.00', variant: '',
            desc: 'Five-track EP — full download with lyrics.',
            manage: 'product-detail.html?id=album'
          }
        },
        {
          /* 票務商品＝組合包（D292）：票券成員 2 張＋一個寄送的商品成員。票券成員的
             mode:'ticket' 只給訂單詳情畫履約欄用（顯示「電子門票」），不產生領取單位——
             電子門票與領取單位的關係仍待確認（主規格 §8.1），本檔不預先定義。 */
          nameKey: 'od.item13.name', name: 'Premiere night ticket bundle',
          catKey: 'bundle', qty: 1, unit: '$120.00', amt: 120, mode: 'bundle',
          feeLeaf: 'events.onsite', feePct: 5,
          snap: {
            price: '$120.00', variant: '',
            desc: 'Two general-admission tickets to the Kowloon After Dark premiere night, plus an enamel pin shipped with your order.',
            manage: 'bundle-detail.html?id=bundle-premiere'
          },
          members: [
            { nameKey: 'od.item14.name', name: 'Premiere night · general admission', qty: 2, mode: 'ticket' },
            { nameKey: 'od.item7.name', name: 'Neon sign enamel pin', qty: 1, mode: 'ship' }
          ]
        }
      ],
      delivery: { methodKey: 'od.dig.method.instant', on: '2026-06-10', downloads: '1' },
      amounts: { goods: '$164.00', shipping: '$8.00', platform: '−$12.60', payment: '−$4.13', net: '$155.27' },
      total: '$164.00', totalAmt: 164,
      fx: { currency: 'TWD', paid: 'NT$5,418.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 待付款：尚未付款，所以還沒有任何履約動作（fulfil 空）。明細頁的「標記出貨」
         主操作對這種訂單停用——規格 5.1.5.3.1 §4 情境 1 是「確認付款後」才出貨。 */
      id: 'ZT-10486', date: '2026-06-09', kind: 'shipping',
      pay: 'unpaid', fulfil: [],
      text: 'zt-10486 nina 九龍夜行 連帽外套 kowloon after dark hoodie',
      buyer: {
        name: 'Nina P.',
        shipTo: 'No. 45, Ln 8, Sec. 1, Xinsheng S. Rd, Taipei 106, TW',
        country: 'TW', city: 'Taipei',
        contact: 'nina.p@example.com'
      },
      items: [
        {
          nameKey: 'od.item5.name', name: 'Kowloon After Dark hoodie (L)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$58.00', amt: 58, mode: 'ship',
          productId: 'hoodie', opts: { size: 'L' },
          snap: {
            price: '$58.00', variant: 'L',
            desc: 'Brushed-fleece hoodie with an embroidered neon-sign mark. Unisex fit.',
            manage: 'product-detail.html?id=hoodie'
          }
        }
      ],
      /* 折抵示範（2026-09-15 D274／D275 建，2026-09-17 D278 改基準）：粉絲分級折扣
         Super Fans 折 58 × 5% ＝2.90、優惠碼 SUMMER25 折 $10、平台滿額折扣再折 $5——
         三項在畫面各列一行，但平台費看「所有折扣算完後的品項實付」：40.10 × 15%
         ＝6.015 → 6.02（D278 推翻 D275「看定價」；平台跟著少抽 2.68）。買家實付
         （含運費）＝40.10 ＋ 5 ＝45.10，payment ＝45.10 × 2.4% ＝1.0824 → 1.08（D274
         第 2 項，支付費基準是買家實付）；net＝40.10 ＋ 5（運費）− 6.02 − 1.08 ＝38.00。
         fx.paid ＝45.10 × 31.5 ＝1420.65。其餘 11 筆訂單無折扣，order.discount 不存在，
         畫面不變。
         tierKey（2026-10-02 D348）：等級名跟著介面語系切換（中文介面寫「超級粉絲」），
         tier 只是沒有 i18n 時的後備字。 */
      discount: { tier: 'Super Fans', tierKey: 'tier-settings.tier.superfan', tierAmount: '−$2.90', code: 'SUMMER25', codeAmount: '−$10.00', thresholdAmount: '−$5.00' },
      amounts: { goods: '$58.00', shipping: '$5.00', platform: '−$6.02', payment: '−$1.08', net: '$38.00' },
      total: '$58.00', totalAmt: 58,
      fx: { currency: 'TWD', paid: 'NT$1,420.65', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 多品項（4 列）＋待出貨：清單的品項摘要與明細頁的品項表都要撐得住多列 */
      id: 'ZT-10485', date: '2026-06-09', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10485 theo 幕後寫真誌 紀念 t 恤 六片帽 琺瑯徽章 zine tee cap pin',
      buyer: {
        name: 'Theo K.',
        shipTo: '3F, No. 210, Sec. 3, Roosevelt Rd, Taipei 100, TW',
        country: 'TW', city: 'Taipei',
        contact: 'theo.k@example.com'
      },
      items: [
        {
          nameKey: 'od.item1.name', name: 'Pirate Queen zine vol. 02',
          catKey: 'e-shop.cat.books', qty: 1, unit: '$24.00', amt: 24, mode: 'ship',
          productId: 'zine', opts: {},
          /* D465（2026-10-21）：訂單品項記下賣出時從哪一格賣的——zine 有鎖給單售，這件從單售鎖定賣出 */
          lockFrom: { kind: 'single' },
          snap: {
            price: '$24.00', variant: '',
            desc: '32-page photo zine documenting the east-coast tour. Letterpress cover.',
            manage: 'product-detail.html?id=zine'
          }
        },
        {
          nameKey: 'od.item2.name', name: 'Kowloon After Dark tee (M)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$32.00', amt: 32, mode: 'ship',
          productId: 'tee', opts: { size: 'M' },
          lockFrom: { kind: 'free' },   /* D465：tee 沒鎖單售＝從未鎖定賣出 */
          snap: {
            price: '$32.00', variant: 'M',
            desc: 'Soft-washed cotton tee with a 九龍夜行 print. Unisex fit.',
            manage: 'product-detail.html?id=tee'
          }
        },
        {
          nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$26.00', amt: 26, mode: 'ship',
          productId: 'cap', opts: { colour: 'Black' },
          snap: {
            price: '$26.00', variant: 'Black',
            desc: 'Embroidered six-panel cap with an adjustable strap.',
            manage: 'product-detail.html?id=cap'
          }
        },
        {
          nameKey: 'od.item7.name', name: 'Neon sign enamel pin',
          catKey: 'e-shop.cat.accessories', qty: 2, unit: '$12.00', amt: 24, mode: 'ship',
          productId: 'pin', opts: {},
          snap: {
            price: '$12.00', variant: '',
            desc: 'Hard-enamel pin, gold plating. Neon-sign mark.',
            manage: 'product-detail.html?id=pin'
          }
        }
      ],
      amounts: { goods: '$106.00', shipping: '$8.00', platform: '−$15.90', payment: '−$2.54', net: '$95.56' },
      total: '$106.00', totalAmt: 106,
      fx: { currency: 'TWD', paid: 'NT$3,591.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 純現場 QR 領取：整單都在簽名場次現場領，沒有物流，也沒有寄送地址。
         §2.5 區塊狀態——出貨彈窗不顯示物流商／追蹤碼，改引導到核銷與領點。 */
      id: 'ZT-10484', date: '2026-06-09', kind: 'pickup',
      pay: 'paid', fulfil: ['pickup'],
      text: 'zt-10484 sora 九龍夜行 原聲黑膠 編號 現場領取 kowloon after dark vinyl pickup',
      buyer: {
        name: 'Sora M.',
        /* D570（2026-12-17）：黑膠（acetate）勾了「購買時索取粉絲收貨地址」，粉絲選現場領取也填了地址；
           原本「現場領取無寄送地址、整列收起」改成顯示粉絲填的收件資料 */
        shipTo: '12F, No. 7, Sec. 5, Xinyi Rd, Taipei 110, TW',
        country: 'TW', city: 'Taipei',
        contact: 'sora.m@example.com'
      },
      items: [
        {
          nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
          catKey: 'e-shop.cat.collectibles', qty: 1, unit: '$180.00', amt: 180, mode: 'pickup',
          productId: 'acetate', opts: {},
          snap: {
            price: '$180.00', variant: '',
            desc: 'Hand-numbered acetate LP — limited run of 50, signed.',
            manage: 'product-detail.html?id=acetate'
          },
          units: [
            { code: 'PU-10484-01', status: 'pending', at: null, session: PICKUP_SESSION }
          ]
        }
      ],
      amounts: { goods: '$180.00', shipping: '', platform: '−$27.00', payment: '−$4.32', net: '$148.68' },
      total: '$180.00', totalAmt: 180,
      fx: { currency: 'TWD', paid: 'NT$5,670.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 混合訂單（寄送＋現場 QR 領取＋組合品項）——原本 order-detail.html 寫死的那一筆。
         2026-09-03（D240）追加組合商品「Launch night bundle」示範：組合下單展開成
         2 個 pickup 成員＋1 個 ship 成員，混合取貨方式在同一張單同時出現。 */
      id: 'ZT-10482', date: '2026-06-08', kind: 'mixed',
      pay: 'paid', fulfil: ['toship', 'pickup'],
      text: 'zt-10482 mika 幕後寫真誌 九龍夜行 紀念 t 恤 pirate queen zine tee 組合 launch night bundle',
      buyer: {
        name: 'Mika L.',
        shipTo: 'No. 12, Ln 3, Dadaocheng, Taipei 103, TW',
        country: 'TW', city: 'Taipei',
        contact: 'mika.l@example.com'
      },
      items: [
        {
          nameKey: 'od.item1.name', name: 'Pirate Queen zine vol. 02',
          catKey: 'e-shop.cat.books', qty: 1, unit: '$24.00', amt: 24, mode: 'ship',
          productId: 'zine', opts: {},
          snap: {
            price: '$24.00', variant: '',
            desc: '32-page photo zine documenting the east-coast tour. Letterpress cover.',
            manage: 'product-detail.html?id=zine'
          }
        },
        {
          nameKey: 'od.item2.name', name: 'Kowloon After Dark tee (M)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$32.00', amt: 32, mode: 'pickup',
          productId: 'tee', opts: { size: 'M' },
          snap: {
            price: '$32.00', variant: 'M',
            desc: 'Soft-washed cotton tee with a 九龍夜行 print. Unisex fit.',
            manage: 'product-detail.html?id=tee'
          },
          units: [
            { code: 'PU-10482-01', status: 'pending', at: null, session: PICKUP_SESSION }
          ]
        },
        {
          /* 組合品項（D240 裁決二）：組合本身不產生領取碼，catKey 'bundle' 沒有對應
             i18n 分類詞條（現有 e-shop.cat.* 詞彙都是實體分類、非「這是一個組合」的
             標記），品項表的分類欄會落到既有的「—」佔位，不影響渲染。 */
          nameKey: 'od.item12.name', name: 'Launch night bundle',
          catKey: 'bundle', qty: 1, unit: '$86.00', amt: 86, mode: 'bundle',
          snap: {
            price: '$86.00', variant: '',
            desc: 'Launch-night bundle — six-panel cap ×3 and numbered vinyl picked up on-site, enamel pin shipped separately.',
            manage: 'product-detail.html?id=bundle-launch'
          },
          members: [
            {
              nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
              qty: 3, mode: 'pickup',
              units: [
                { code: 'PU-10482-02', status: 'done', at: '13:40', session: PICKUP_SESSION, from: 'od.item12.name' },
                { code: 'PU-10482-03', status: 'pending', at: null, session: PICKUP_SESSION, from: 'od.item12.name' },
                { code: 'PU-10482-04', status: 'pending', at: null, session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            },
            {
              nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
              qty: 1, mode: 'pickup',
              units: [
                { code: 'PU-10482-05', status: 'pending', at: null, session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            },
            {
              /* ship 成員不產生 units（D240 裁決二：只有 pickup 成員逐件展開） */
              nameKey: 'od.item7.name', name: 'Neon sign enamel pin',
              qty: 1, mode: 'ship'
            }
          ]
        }
      ],
      amounts: { goods: '$142.00', shipping: '$8.00', platform: '−$21.30', payment: '−$3.41', net: '$125.29' },
      total: '$142.00', totalAmt: 142,
      fx: { currency: 'TWD', paid: 'NT$4,725.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 作廢即失效示範 A（D242，2026-09-03；2026-09-09 隨 D253 改寫）：ops 已在平台外
         （Stripe）完成人工退款，Admin 回平台作廢對應品項——同一張單裡一個品項已作廢、
         另一個品項不受影響仍可核銷，訂單本身未全數作廢、狀態維持不變（paid）。
         純現場 QR 領取，無寄送地址。 */
      id: 'ZT-10471', date: '2026-06-05', kind: 'pickup',
      pay: 'paid', fulfil: ['pickup'],
      text: 'zt-10471 yuki 九龍夜行 原聲黑膠 六片帽 部分作廢 已取消 現場領取 vinyl cap voided cancelled pickup',
      buyer: {
        name: 'Yuki H.',
        shipTo: '',
        country: '', city: '',
        contact: 'yuki.h@example.com'
      },
      items: [
        {
          nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
          catKey: 'e-shop.cat.collectibles', qty: 1, unit: '$180.00', amt: 180, mode: 'pickup',
          productId: 'acetate', opts: {},
          snap: {
            price: '$180.00', variant: '',
            desc: 'Hand-numbered acetate LP — limited run of 50, signed.',
            manage: 'product-detail.html?id=acetate'
          },
          /* Admin 作廢 → 領取單位轉 void、領取碼即刻失效（D242 裁決一，觸發源由 D253 收斂）*/
          voidedAt: '2026-06-11', voidedBy: 'admin', voidReason: '買家來信申請取消',
          units: [
            { code: 'PU-10471-01', status: 'void', at: '2026-06-11', session: PICKUP_SESSION }
          ]
        },
        {
          nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$26.00', amt: 26, mode: 'pickup',
          productId: 'cap', opts: {},
          snap: {
            price: '$26.00', variant: '',
            desc: 'Embroidered six-panel cap with an adjustable strap.',
            manage: 'product-detail.html?id=cap'
          },
          /* 這件沒有被作廢，不受影響——裁決一只動被作廢品項展開的單位 */
          units: [
            { code: 'PU-10471-02', status: 'pending', at: null, session: PICKUP_SESSION }
          ]
        }
      ],
      amounts: { goods: '$206.00', shipping: '', platform: '−$30.90', payment: '−$4.94', net: '$170.16' },
      total: '$206.00', totalAmt: 206,
      fx: { currency: 'TWD', paid: 'NT$6,489.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 作廢即失效示範 B（D242；2026-09-09 隨 D253 改寫）：組合品項的部分成員被作廢——
         只有被作廢成員的領取單位失效，其餘成員不受影響（裁決二）。見本檔上方
         「作廢即失效」節的說明。 */
      id: 'ZT-10473', date: '2026-06-04', kind: 'pickup',
      pay: 'paid', fulfil: ['pickup'],
      text: 'zt-10473 jonas 首賣夜 組合包 六片帽 原聲黑膠 部分作廢 已取消 launch night bundle cap vinyl voided cancelled',
      buyer: {
        name: 'Jonas P.',
        shipTo: '',
        country: '', city: '',
        contact: 'jonas.p@example.com'
      },
      items: [
        {
          nameKey: 'od.item12.name', name: 'Launch night bundle',
          catKey: 'bundle', qty: 1, unit: '$86.00', amt: 86, mode: 'bundle',
          snap: {
            price: '$86.00', variant: '',
            desc: 'Launch-night bundle — six-panel cap ×2 and numbered vinyl, both picked up on-site.',
            manage: 'product-detail.html?id=bundle-launch'
          },
          members: [
            {
              /* 被作廢的成員：兩件都轉 void */
              nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
              qty: 2, mode: 'pickup',
              units: [
                { code: 'PU-10473-01', status: 'void', at: '2026-06-10', session: PICKUP_SESSION, from: 'od.item12.name' },
                { code: 'PU-10473-02', status: 'void', at: '2026-06-10', session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            },
            {
              /* 未被作廢的成員：不受影響，仍待核銷 */
              nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
              qty: 1, mode: 'pickup',
              units: [
                { code: 'PU-10473-03', status: 'pending', at: null, session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            }
          ]
        }
      ],
      amounts: { goods: '$86.00', shipping: '', platform: '−$12.90', payment: '−$2.06', net: '$71.04' },
      total: '$86.00', totalAmt: 86,
      fx: { currency: 'TWD', paid: 'NT$2,709.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 作廢示範 A（2026-09-08；2026-09-09 隨 D253 改寫 pay 值）：Admin 作廢了其中一個
         取貨品項，另一個品項仍可領——品項層顯示已取消、訂單狀態不變（全部作廢才進
         「已取消」）。純現場領取，無寄送地址。作廢的前置是Admin已在 Stripe 完成
         人工退款，但平台不記錄這筆退款、也沒有「已退款」這個付款狀態（D253），
         訂單本身未全數作廢，pay 維持 paid。 */
      id: 'ZT-10467', date: '2026-06-02', kind: 'pickup',
      pay: 'paid', fulfil: ['pickup'],
      text: 'zt-10467 elena 九龍夜行 原聲黑膠 六片帽 作廢 已取消 現場領取 vinyl cap voided cancelled pickup',
      buyer: {
        name: 'Elena R.',
        shipTo: '',
        country: '', city: '',
        contact: 'elena.r@example.com'
      },
      items: [
        {
          nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
          catKey: 'e-shop.cat.collectibles', qty: 1, unit: '$180.00', amt: 180, mode: 'pickup',
          productId: 'acetate', opts: {},
          snap: {
            price: '$180.00', variant: '',
            desc: 'Hand-numbered acetate LP — limited run of 50, signed.',
            manage: 'product-detail.html?id=acetate'
          },
          /* Admin 已作廢這一項：領取碼即刻失效。at 記的是作廢時間（已核銷的單位才把 at
             讀成核銷時間，見消費頁的 status === 'done' 判斷）。 */
          voidedAt: '2026-06-06', voidedBy: 'admin', voidReason: '商品缺貨，無法供應',
          units: [
            { code: 'PU-10467-01', status: 'void', at: '2026-06-06', session: PICKUP_SESSION }
          ]
        },
        {
          nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
          catKey: 'e-shop.cat.apparel', qty: 2, unit: '$26.00', amt: 52, mode: 'pickup',
          productId: 'cap', opts: {},
          snap: {
            price: '$26.00', variant: '',
            desc: 'Embroidered six-panel cap with an adjustable strap.',
            manage: 'product-detail.html?id=cap'
          },
          /* 沒有被作廢的品項不受影響，仍待核銷——這一筆就是拿來對照的 */
          units: [
            { code: 'PU-10467-02', status: 'pending', at: null, session: PICKUP_SESSION },
            { code: 'PU-10467-03', status: 'pending', at: null, session: PICKUP_SESSION }
          ]
        }
      ],
      amounts: { goods: '$232.00', shipping: '', platform: '−$34.80', payment: '−$5.57', net: '$191.63' },
      total: '$232.00', totalAmt: 232,
      fx: { currency: 'TWD', paid: 'NT$7,308.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 作廢示範 B（2026-09-08；2026-09-09 隨 D253 改寫 pay 值）：整張單的品項都被作廢 →
         訂單進終態「已取消」（isCancelled() 推導，付款・結算軸依 D253 顯示 cancelled，
         取代原本的 refunded）。一個單品＋一個組合（組合的取貨成員逐件失效），驗證
         兩種展開結構在已取消態下的呈現。 */
      id: 'ZT-10466', date: '2026-06-01', kind: 'pickup',
      pay: 'paid', fulfil: ['pickup'],
      text: 'zt-10466 kai 九龍夜行 紀念 t 恤 首賣夜 組合包 整單作廢 已取消 tee launch night bundle voided cancelled order',
      buyer: {
        name: 'Kai T.',
        shipTo: '',
        country: '', city: '',
        contact: 'kai.t@example.com'
      },
      items: [
        {
          nameKey: 'od.item2.name', name: 'Kowloon After Dark tee (M)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$32.00', amt: 32, mode: 'pickup',
          productId: 'tee', opts: { size: 'M' },
          snap: {
            price: '$32.00', variant: 'M',
            desc: 'Soft-washed cotton tee with a 九龍夜行 print. Unisex fit.',
            manage: 'product-detail.html?id=tee'
          },
          voidedAt: '2026-06-05', voidedBy: 'admin', voidReason: '重複下單，買家保留另一筆 #ZT-10465',
          units: [
            { code: 'PU-10466-01', status: 'void', at: '2026-06-05', session: PICKUP_SESSION }
          ]
        },
        {
          nameKey: 'od.item12.name', name: 'Launch night bundle',
          catKey: 'bundle', qty: 1, unit: '$86.00', amt: 86, mode: 'bundle',
          snap: {
            price: '$86.00', variant: '',
            desc: 'Launch-night bundle — six-panel cap ×2 and numbered vinyl, both picked up on-site.',
            manage: 'product-detail.html?id=bundle-launch'
          },
          voidedAt: '2026-06-05', voidedBy: 'admin', voidReason: '重複下單，買家保留另一筆 #ZT-10465',
          members: [
            {
              nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
              qty: 2, mode: 'pickup',
              units: [
                { code: 'PU-10466-02', status: 'void', at: '2026-06-05', session: PICKUP_SESSION, from: 'od.item12.name' },
                { code: 'PU-10466-03', status: 'void', at: '2026-06-05', session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            },
            {
              nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
              qty: 1, mode: 'pickup',
              units: [
                { code: 'PU-10466-04', status: 'void', at: '2026-06-05', session: PICKUP_SESSION, from: 'od.item12.name' }
              ]
            }
          ]
        }
      ],
      amounts: { goods: '$118.00', shipping: '', platform: '−$17.70', payment: '−$2.83', net: '$97.47' },
      total: '$118.00', totalAmt: 118,
      fx: { currency: 'TWD', paid: 'NT$3,717.00', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 純數位訂單：無實體物流（§2.5 區塊狀態）——出貨彈窗改呈現數位交付狀態 */
      id: 'ZT-10481', date: '2026-06-08', kind: 'digital',
      pay: 'paid', fulfil: ['completed'],
      text: 'zt-10481 devon 九龍夜行 原聲帶 數位下載 kowloon after dark ost digital download',
      buyer: {
        name: 'Devon W.',
        shipTo: '',                        /* 純數位無寄送地址：明細頁整列收起 */
        country: '', city: '',
        contact: 'devon.w@example.com'
      },
      items: [
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark OST — digital download',
          catKey: 'cp.dsub.album', qty: 1, unit: '$12.00', amt: 12, mode: 'digital',
          snap: {
            price: '$12.00', variant: '',
            desc: 'Five-track EP — full download with lyrics.',
            manage: 'product-detail.html?id=album'
          }
        }
      ],
      amounts: { goods: '$12.00', shipping: '', platform: '−$1.80', payment: '−$0.29', net: '$9.91' },
      total: '$12.00', totalAmt: 12,
      fx: { currency: 'TWD', paid: 'NT$378.00', rate: '1 USD = 31.5 TWD' },
      /* 數位交付紀錄（§2.5「數位商品呈現下載／存取權限的交付狀態」）。
         規格沒有給數位交付專屬狀態名，狀態值沿用訂單履約軸的 completed（見 ASSUMPTIONS UIA-107）。 */
      delivery: { methodKey: 'od.dig.method.instant', on: '2026-06-08', downloads: '2' }
    },
    {
      /* 純數位・預購未發行：買家已付款，但專輯要到發行日才開放下載，delivery 沒有 on
         日期＝尚未交付。這是「數位未交付」的可作廢樣本（D253 裁決四：作廢範圍涵蓋所有
         未完成履約的品項，數位以尚未交付為準）。 */
      id: 'ZT-10488', date: '2026-06-10', kind: 'digital',
      /* 履約軸留空：數位尚未交付，fulfil 值域（toship／pickup／shipped／completed）沒有
         對應的值，交付狀態由 delivery 欄位表達。 */
      pay: 'paid', fulfil: [],
      text: 'zt-10488 harper 九龍夜行 續作 數位預購 kowloon after dark ii digital pre-order',
      buyer: {
        name: 'Harper T.',
        shipTo: '',
        country: '', city: '',
        contact: 'harper.t@example.com'
      },
      items: [
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark II — digital pre-order',
          catKey: 'cp.dsub.album', qty: 1, unit: '$14.00', amt: 14, mode: 'digital',
          snap: {
            price: '$14.00', variant: '',
            desc: 'Follow-up EP — download opens on release day.',
            manage: 'product-detail.html?id=album'
          }
        }
      ],
      amounts: { goods: '$14.00', shipping: '', platform: '−$2.10', payment: '−$0.34', net: '$11.56' },
      total: '$14.00', totalAmt: 14,
      /* 尚未交付：delivery 只記交付方式，沒有 on 日期與下載次數 */
      delivery: { methodKey: 'od.dig.method.preorder', on: '', downloads: '0' }
    },
    {
      /* 實體＋數位同一單：連帽外套要寄、數位專輯付款當下就交付完成。
         kind 仍是 shipping（這張單確實要寄實體物），數位那一列在品項層自己顯示已完成。 */
      id: 'ZT-10479', date: '2026-06-07', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10479 elena 九龍夜行 連帽外套 原聲帶 數位下載 hoodie ost digital',
      buyer: {
        name: 'Elena R.',
        shipTo: '7F-2, No. 66, Sec. 4, Ren’ai Rd, Taipei 106, TW',
        country: 'TW', city: 'Taipei',
        contact: 'elena.r@example.com'
      },
      items: [
        {
          nameKey: 'od.item5.name', name: 'Kowloon After Dark hoodie (L)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$58.00', amt: 58, mode: 'ship',
          productId: 'hoodie', opts: { size: 'L' },
          snap: {
            price: '$58.00', variant: 'L',
            desc: 'Brushed-fleece hoodie with an embroidered neon-sign mark. Unisex fit.',
            manage: 'product-detail.html?id=hoodie'
          }
        },
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark OST — digital download',
          catKey: 'cp.dsub.album', qty: 1, unit: '$12.00', amt: 12, mode: 'digital',
          snap: {
            price: '$12.00', variant: '',
            desc: 'Five-track EP — full download with lyrics.',
            manage: 'product-detail.html?id=album'
          }
        }
      ],
      amounts: { goods: '$70.00', shipping: '$5.00', platform: '−$10.50', payment: '−$1.68', net: '$62.82' },
      total: '$70.00', totalAmt: 70,
      fx: { currency: 'TWD', paid: 'NT$2,362.50', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 實體黑膠（編號 1/50），已出貨、買家發起爭議 → 付款・結算軸 disputed */
      id: 'ZT-10477', date: '2026-06-06', kind: 'shipping',
      pay: 'disputed', fulfil: ['shipped'],
      text: 'zt-10477 aria 九龍夜行 原聲黑膠 編號 kowloon after dark vinyl numbered',
      buyer: {
        name: 'Aria S.',
        shipTo: '5F, No. 88, Sec. 2, Zhongshan N. Rd, Taipei 104, TW',
        country: '', city: '',
        contact: 'aria.s@example.com'
      },
      items: [
        {
          nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
          catKey: 'e-shop.cat.collectibles', qty: 1, unit: '$180.00', amt: 180, mode: 'ship',
          productId: 'acetate', opts: {},
          snap: {
            price: '$180.00', variant: '',
            desc: 'Hand-numbered acetate LP — limited run of 50, signed.',
            manage: 'product-detail.html?id=acetate'
          }
        }
      ],
      amounts: { goods: '$180.00', shipping: '$12.00', platform: '−$27.00', payment: '−$4.32', net: '$160.68' },
      total: '$180.00', totalAmt: 180,
            fx: { currency: 'TWD', paid: 'NT$6,048.00', rate: '1 USD = 31.5 TWD' },
      /* 已出貨 → §2.5「完成後呈現對應憑證（追蹤碼）」：出貨彈窗帶出已填的物流商與追蹤碼 */
      shipment: { carrier: 'DHL', tracking: 'JD0140126548' }
    },
    {
      /* 出貨型品項作廢示範（2026-09-09，隨 D253 改寫）：買家在出貨前取消其中一件，
         ops 在平台外（Stripe）完成人工退款，Admin 回平台作廢寫真誌那件（$24.00）；
         tee 那件不受影響、仍待出貨。作廢的可用條件是「尚未標記出貨」（D253），所以
         這筆訂單的履約軸改成 toship（作廢前原型舊版寫成已出貨兩件皆退款，在新模型下
         不成立——已出貨即終態不可作廢，見 §2.8「停用情況」）；訂單未全數作廢，
         付款軸維持 paid（品項層顯示已取消，不是訂單層）。 */
      id: 'ZT-10476', date: '2026-06-06', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10476 hugo 九龍夜行 紀念 t 恤 幕後寫真誌 部分作廢 已取消 tee zine voided cancelled',
      buyer: {
        name: 'Hugo B.',
        shipTo: 'No. 5, Ln 24, Sec. 2, Fuxing S. Rd, Taipei 106, TW',
        country: 'TW', city: 'Taipei',
        contact: 'hugo.b@example.com'
      },
      items: [
        {
          nameKey: 'od.item2.name', name: 'Kowloon After Dark tee (M)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$32.00', amt: 32, mode: 'ship',
          productId: 'tee', opts: { size: 'M' },
          snap: {
            price: '$32.00', variant: 'M',
            desc: 'Soft-washed cotton tee with a 九龍夜行 print. Unisex fit.',
            manage: 'product-detail.html?id=tee'
          }
        },
        {
          nameKey: 'od.item1.name', name: 'Pirate Queen zine vol. 02',
          catKey: 'e-shop.cat.books', qty: 1, unit: '$24.00', amt: 24, mode: 'ship',
          productId: 'zine', opts: {},
          snap: {
            price: '$24.00', variant: '',
            desc: '32-page photo zine documenting the east-coast tour. Letterpress cover.',
            manage: 'product-detail.html?id=zine'
          },
          /* 出貨型品項作廢：沒有領取單位可失效，改在品項自己身上記 voided（見檔頭
             「作廢明細」節）。at 為作廢時間。 */
          /* 2026-10-16 示範資料補齊（D431：撤銷原因選填）：這一筆示範「沒填原因」——撤銷紀錄只寫時間與執行者（原為「重複下單…」） */
          voided: true, voidedAt: '2026-06-10', voidedBy: 'admin',
          /* D465 決定 8：從單售鎖定賣出、撤銷後退回原本那個鎖定（還在就退回，即使被調低過） */
          lockFrom: { kind: 'single' }
        }
      ],
      amounts: { goods: '$56.00', shipping: '$5.00', platform: '−$8.40', payment: '−$1.34', net: '$51.26' },
      total: '$56.00', totalAmt: 56,
      fx: { currency: 'TWD', paid: 'NT$1,921.50', rate: '1 USD = 31.5 TWD' }
    },
    {
      /* 混合訂單的另一半局面：物流那段已出貨，取貨那段還等場次 scanner 核銷（§2.5 混合訂單） */
      id: 'ZT-10472', date: '2026-06-05', kind: 'mixed',
      pay: 'paid', fulfil: ['shipped', 'pickup'],
      text: 'zt-10472 priya 幕後寫真誌 九龍夜行 原聲黑膠 現場領取 zine vinyl pickup',
      buyer: {
        name: 'Priya N.',
        shipTo: 'No. 133, Sec. 1, Nanjing E. Rd, Taipei 104, TW',
        country: 'TW', city: 'Taipei',
        contact: 'priya.n@example.com'
      },
      items: [
        {
          nameKey: 'od.item1.name', name: 'Pirate Queen zine vol. 02',
          catKey: 'e-shop.cat.books', qty: 1, unit: '$24.00', amt: 24, mode: 'ship',
          productId: 'zine', opts: {},
          snap: {
            price: '$24.00', variant: '',
            desc: '32-page photo zine documenting the east-coast tour. Letterpress cover.',
            manage: 'product-detail.html?id=zine'
          }
        },
        {
          nameKey: 'od.item4.name', name: 'Kowloon After Dark vinyl · numbered 1/50',
          catKey: 'e-shop.cat.collectibles', qty: 1, unit: '$180.00', amt: 180, mode: 'pickup',
          productId: 'acetate', opts: {},
          snap: {
            price: '$180.00', variant: '',
            desc: 'Hand-numbered acetate LP — limited run of 50, signed.',
            manage: 'product-detail.html?id=acetate'
          },
          /* 「核銷場次待設定」示範：商品尚未加入任何場次，領取單位還沒有 session（D240）*/
          units: [
            { code: 'PU-10472-01', status: 'unset', at: null, session: null }
          ]
        }
      ],
      amounts: { goods: '$204.00', shipping: '$5.00', platform: '−$30.60', payment: '−$4.90', net: '$173.50' },
      total: '$204.00', totalAmt: 204,
      fx: { currency: 'TWD', paid: 'NT$6,583.50', rate: '1 USD = 31.5 TWD' },
      shipment: { carrier: '黑貓宅急便', tracking: '9021-4478-3418' }
    },
    {
      /* 實體寄送，已出貨 */
      id: 'ZT-10470', date: '2026-06-05', kind: 'shipping',
      pay: 'paid', fulfil: ['shipped'],
      text: 'zt-10470 kai 幕後寫真誌 pirate queen zine',
      buyer: {
        name: 'Kai T.',
        shipTo: '1042 Valencia St, San Francisco, CA 94110, US',
        country: 'US', city: 'San Francisco',
        contact: 'kai.t@example.com'
      },
      items: [
        {
          nameKey: 'od.item1.name', name: 'Pirate Queen zine vol. 02',
          catKey: 'e-shop.cat.books', qty: 2, unit: '$24.00', amt: 48, mode: 'ship',
          productId: 'zine', opts: {},
          snap: {
            price: '$24.00', variant: '',
            desc: '32-page photo zine documenting the east-coast tour. Letterpress cover.',
            manage: 'product-detail.html?id=zine'
          }
        }
      ],
      amounts: { goods: '$48.00', shipping: '$5.00', platform: '−$7.20', payment: '−$1.15', net: '$44.65' },
      total: '$48.00', totalAmt: 48,
      fx: null,
      shipment: { carrier: '黑貓宅急便', tracking: '9021-4478-3310' }
    },
    {
      /* 純數位、三個品項：單曲＋紀錄片＋後援會會員卡，付款當下全數交付完成 */
      id: 'ZT-10469', date: '2026-06-04', kind: 'digital',
      pay: 'paid', fulfil: ['completed'],
      text: 'zt-10469 otis 九龍夜行 主題單曲 海上霸姬 幕後紀錄 官方後援會 single documentary membership',
      buyer: {
        name: 'Otis L.',
        shipTo: '',                        /* 純數位無寄送地址：明細頁整列收起 */
        country: '', city: '',
        contact: 'otis.l@example.com'
      },
      items: [
        {
          nameKey: 'od.item9.name', name: 'Kowloon After Dark — lead single',
          catKey: 'cp.dsub.music', qty: 1, unit: '$1.50', amt: 1.5, mode: 'digital',
          snap: {
            price: '$1.50', variant: '',
            desc: 'Lead single — instant download after purchase.',
            manage: 'product-detail.html?id=song'
          }
        },
        {
          nameKey: 'od.item10.name', name: 'Pirate Queen — behind the scenes',
          catKey: 'cp.dsub.movie', qty: 1, unit: '$9.00', amt: 9, mode: 'digital',
          snap: {
            price: '$9.00', variant: '',
            desc: 'Feature-length tour documentary — stream or download.',
            manage: 'product-detail.html?id=movie'
          }
        },
        {
          nameKey: 'od.item11.name', name: 'Lam Ka-wai official fan club',
          catKey: 'cp.dsub.membership', qty: 1, unit: '$8.00', amt: 8, mode: 'digital',
          snap: {
            price: '$8.00', variant: '',
            desc: 'Recurring membership card — perks, early access, community.',
            manage: 'product-detail.html?id=membership'
          }
        }
      ],
      amounts: { goods: '$18.50', shipping: '', platform: '−$2.78', payment: '−$0.44', net: '$15.28' },
      total: '$18.50', totalAmt: 18.5,
            fx: { currency: 'SGD', paid: 'S$24.98', rate: '1 USD = 1.35 SGD' },
      delivery: { methodKey: 'od.dig.method.instant', on: '2026-06-04', downloads: '5' }
    },
    {
      /* 整單作廢示範（2026-09-09，隨 D253 改寫）：買家在出貨前取消，ops 在平台外
         （Stripe）完成人工退款，Admin 回平台作廢這張單唯一的品項 → 訂單所有品項皆已
         取消，isCancelled() 推導訂單進終態「已取消」（付款・結算軸顯示 cancelled，
         取代原本的 refunded，見 renderStatus）。履約軸原型舊版寫成「已完成」事後整單退，
         在新模型下不成立——已完成即終態不可作廢，故履約軸改回 toship（作廢發生在
         出貨前）。 */
      id: 'ZT-10474', date: '2026-06-03', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10474 wen 九龍夜行 帆布低筒鞋 整單作廢 已取消 sneakers voided cancelled order',
      buyer: {
        name: 'Wen C.',
        shipTo: 'No. 9, Ln 55, Sec. 3, Bade Rd, Taipei 105, TW',
        country: '', city: '',
        contact: 'wen.c@example.com'
      },
      items: [
        {
          nameKey: 'od.item8.name', name: 'Kowloon After Dark canvas low-tops (US 10)',
          catKey: 'e-shop.cat.footwear', qty: 1, unit: '$64.00', amt: 64, mode: 'ship',
          productId: 'shoes', opts: { size: 'US 10' },
          snap: {
            price: '$64.00', variant: 'US 10',
            desc: 'Canvas low-top sneaker on a rubber cup sole.',
            manage: 'product-detail.html?id=shoes'
          },
          voided: true, voidedAt: '2026-06-11', voidedBy: 'admin', voidReason: '買家來信申請取消'
        }
      ],
      amounts: { goods: '$64.00', shipping: '$5.00', platform: '−$9.60', payment: '−$1.54', net: '$57.86' },
      total: '$64.00', totalAmt: 64,
      fx: { currency: 'TWD', paid: 'NT$2,173.50', rate: '1 USD = 31.5 TWD' }
    },
    /* ── 免費訂單（2026-10-14 · D414 決定一）──────────────────────────────────
       金額 0 的商品訂單也是訂單：照常列在訂單管理、能打開訂單詳情；不經金流，所以沒有付款資訊（PAY_INFO 不收，
       payment 為 null → 清單付款欄「—」、詳情付款區寫「免費訂單，不經金流」、不顯示付款編號）。
       三筆：免費數位下載（已交付）、免費數位下載（預購未發行，可整單撤銷）、免費實體貼紙組（待出貨，可整單撤銷）。
       金額一律 $0.00：平台費、支付費都是 0，淨額 0。fx 為 null（買家沒付錢，沒有換算）。 */
    {
      id: 'ZT-10492', date: '2026-06-11', kind: 'digital',
      pay: 'paid', fulfil: ['completed'],
      text: 'zt-10492 free 免費 試聽單曲 數位下載 free sample track digital download rae',
      buyer: { name: 'Rae S.', shipTo: '', country: '', city: '', contact: 'rae.s@example.com' },
      items: [
        {
          nameKey: 'od.item15.name', name: 'Kowloon After Dark — free sample track',
          catKey: 'cp.dsub.album', qty: 1, unit: '$0.00', amt: 0, mode: 'digital',
          snap: { price: '$0.00', variant: '', desc: 'Free sample track — instant download, no payment.', manage: 'product-detail.html?id=album' }
        }
      ],
      amounts: { goods: '$0.00', shipping: '', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$0.00', totalAmt: 0, fx: null,
      delivery: { methodKey: 'od.dig.method.instant', on: '2026-06-11', downloads: '1' }
    },
    {
      id: 'ZT-10491', date: '2026-06-11', kind: 'digital',
      pay: 'paid', fulfil: [],
      text: 'zt-10491 free 免費 預購 數位 free pre-order digital theo',
      buyer: { name: 'Theo L.', shipTo: '', country: '', city: '', contact: 'theo.l@example.com' },
      items: [
        {
          nameKey: 'od.item16.name', name: 'Kowloon After Dark III — free pre-order',
          catKey: 'cp.dsub.album', qty: 1, unit: '$0.00', amt: 0, mode: 'digital',
          snap: { price: '$0.00', variant: '', desc: 'Free pre-order — the download opens on release day.', manage: 'product-detail.html?id=album' }
        }
      ],
      amounts: { goods: '$0.00', shipping: '', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$0.00', totalAmt: 0, fx: null,
      delivery: { methodKey: 'od.dig.method.preorder', on: '', downloads: '0' }
    },
    {
      id: 'ZT-10490', date: '2026-06-11', kind: 'shipping',
      pay: 'paid', fulfil: ['toship'],
      text: 'zt-10490 free 免費 貼紙組 sticker pack free giveaway mei',
      buyer: { name: 'Mei C.', shipTo: 'No. 21, Sec. 2, Zhongshan N Rd, Taipei 104, TW', country: 'TW', city: 'Taipei', contact: 'mei.c@example.com' },
      items: [
        {
          nameKey: 'od.item17.name', name: 'Neon sign sticker pack (free gift)',
          catKey: 'e-shop.cat.accessories', qty: 1, unit: '$0.00', amt: 0, mode: 'ship',
          productId: 'pin', opts: {},
          snap: { price: '$0.00', variant: '', desc: 'Five-sticker pack, free with sign-up. Ships at no charge.', manage: 'product-detail.html?id=pin' }
        }
      ],
      amounts: { goods: '$0.00', shipping: '', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$0.00', totalAmt: 0, fx: null
    },
    /* ── 已過期（2026-10-15 · D424 決定 1）──────────────────────────────
       粉絲在付款畫面倒數到期、訂單被捨棄時，平台仍留一筆紀錄，狀態「已過期」：
         · pay:'expired'＝付款・結算軸的第五個值（unpaid／paid／disputed／cancelled 之外）；
           沒有付款資訊（PAY_INFO 不登記＝付款欄全「—」）、沒有履約動作（fulfil 空）。
         · 不計收入：平台費、支付費、淨額一律 0（amounts 寫 0，訂單詳情的金額拆解另走「不計入收入」的版本）。
         · 不扣庫存：保留的庫存已釋回——原型的庫存不讀訂單，這裡只記事實，不另做扣回。
         · 沒有領取單位（不產生取貨碼），所以核銷與領點與 scanner 不會讀到它們。
       倒數幾分鐘不在本次範圍（D424 決定 1）；expiredAt 是示意的到期時間。
       三筆刻意分散：單件出貨、多件出貨＋數位、純數位——讓「已過期」分頁與訂單類型篩選交叉時都有結果。
       活動門票訂單不產生已過期（活動交易明細只列已付款與已取消，見 event-detail.html 交易明細）。 */
    {
      id: 'ZT-10495', date: '2026-06-11', kind: 'shipping',
      pay: 'expired', fulfil: [], expiredAt: '2026-06-11 20:45',
      text: 'zt-10495 ren 九龍夜行 連帽外套 已過期 kowloon after dark hoodie expired',
      buyer: { name: 'Ren T.', shipTo: 'No. 7, Ln 52, Sec. 4, Ren\'ai Rd, Taipei 106, TW', country: 'TW', city: 'Taipei', contact: 'ren.t@example.com' },
      items: [
        {
          nameKey: 'od.item5.name', name: 'Kowloon After Dark hoodie (L)',
          catKey: 'e-shop.cat.apparel', qty: 1, unit: '$58.00', amt: 58, mode: 'ship',
          productId: 'hoodie', opts: { size: 'L' },
          snap: { price: '$58.00', variant: 'L', desc: 'Brushed-fleece hoodie with an embroidered neon-sign mark. Unisex fit.', manage: 'product-detail.html?id=hoodie' }
        }
      ],
      amounts: { goods: '$58.00', shipping: '$5.00', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$58.00', totalAmt: 58, fx: null
    },
    {
      id: 'ZT-10494', date: '2026-06-10', kind: 'shipping',
      pay: 'expired', fulfil: [], expiredAt: '2026-06-10 23:10',
      text: 'zt-10494 sora 六片帽 琺瑯徽章 原聲帶 已過期 cap pin ost expired',
      buyer: { name: 'Sora K.', shipTo: '3F, No. 15, Fuxing S. Rd, Taipei 105, TW', country: 'TW', city: 'Taipei', contact: 'sora.k@example.com' },
      items: [
        {
          nameKey: 'od.item6.name', name: 'Kowloon After Dark six-panel cap',
          catKey: 'e-shop.cat.accessories', qty: 1, unit: '$28.00', amt: 28, mode: 'ship',
          productId: 'cap', opts: {},
          snap: { price: '$28.00', variant: '', desc: 'Six-panel cap with an embroidered 九龍夜行 mark.', manage: 'product-detail.html?id=cap' }
        },
        {
          nameKey: 'od.item7.name', name: 'Neon sign enamel pin',
          catKey: 'e-shop.cat.accessories', qty: 2, unit: '$9.00', amt: 18, mode: 'ship',
          productId: 'pin', opts: {},
          snap: { price: '$9.00', variant: '', desc: 'Hard-enamel pin shaped like the film\'s neon sign.', manage: 'product-detail.html?id=pin' }
        },
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark OST — digital download',
          catKey: 'cp.dsub.album', qty: 1, unit: '$12.00', amt: 12, mode: 'digital',
          snap: { price: '$12.00', variant: '', desc: 'Five-track EP — full download with lyrics.', manage: 'product-detail.html?id=album' }
        }
      ],
      amounts: { goods: '$58.00', shipping: '$5.00', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$58.00', totalAmt: 58, fx: null
    },
    {
      id: 'ZT-10493', date: '2026-06-07', kind: 'digital',
      pay: 'expired', fulfil: [], expiredAt: '2026-06-07 09:32',
      text: 'zt-10493 lena 原聲帶 數位 已過期 ost digital expired',
      buyer: { name: 'Lena W.', shipTo: '', country: '', city: '', contact: 'lena.w@example.com' },
      items: [
        {
          nameKey: 'od.item3.name', name: 'Kowloon After Dark OST — digital download',
          catKey: 'cp.dsub.album', qty: 1, unit: '$12.00', amt: 12, mode: 'digital',
          snap: { price: '$12.00', variant: '', desc: 'Five-track EP — full download with lyrics.', manage: 'product-detail.html?id=album' }
        }
      ],
      amounts: { goods: '$12.00', shipping: '', platform: '−$0.00', payment: '−$0.00', net: '$0.00' },
      total: '$12.00', totalAmt: 12, fx: null
    }
  ];

  /* 履約軸／付款・結算軸的徽章語言（§7.2）。字樣走 i18n key，顏色是呈現決策：
     success＝這一格已經妥了、warning＝還等你動手、error＝出事了、neutral＝已成定局的紀錄。
     「已付款」用綠色是 STYLE-DECISIONS Q11 的裁決。 */
  var FULFIL_BADGE = {
    toship:    { key: 'orders.status.toship',    text: 'To ship',        cls: 'badge--warning' },
    pickup:    { key: 'orders.status.pickup',    text: 'Awaiting pickup', cls: 'badge--warning' },
    shipped:   { key: 'orders.status.shipped',   text: 'Shipped',        cls: 'badge--neutral' },
    completed: { key: 'orders.status.completed', text: 'Completed',      cls: 'badge--success' }
  };
  /* 2026-09-09（D253）：付款・結算軸拿掉 refunded，改用 cancelled 表達——平台不提供
     退款動作，「已取消」取代「已退款」；cancelled 沿用與 orders.status.cancelled
     相同的視覺（badge--error，與領取單位／品項層的已取消徽章同色）。 */
  var PAY_BADGE = {
    unpaid:    { key: 'orders.pay.unpaid',    text: 'Unpaid',    cls: 'badge--warning' },
    paid:      { key: 'orders.pay.paid',      text: 'Paid',      cls: 'badge--success' },
    cancelled: { key: 'orders.pay.cancelled', text: 'Cancelled', cls: 'badge--error' },
    disputed:  { key: 'orders.pay.disputed',  text: 'Disputed',  cls: 'badge--error' },
    /* D424 決定 1：已過期＝付款期限內沒付款、訂單被捨棄。中性灰（badge--neutral）：
       已成定局的紀錄、不需要任何人動手，跟「已出貨」同一個「定局」語意；不用紅色，
       因為它不是出事（不是爭議、不是撤銷），只是一筆沒成立的訂單。 */
    expired:   { key: 'orders.pay.expired',   text: 'Expired',   cls: 'badge--neutral' }
  };

  /* ── 篩選頁籤（F2）的歸屬由狀態算出來，不手寫 ──────────────────────
     手寫兩份（徽章一份、頁籤一份）遲早會對不上：某一列顯示「已出貨」卻不出現在
     「已出貨」頁籤裡，是清單最難查的那種不一致。所以這裡由 pay／fulfil 直接推導。
     2026-09-09（D253）：退款與爭議不再併成一個篩選分組——平台已無退款動作，「已取消」
     與「爭議」是兩件不同的事，各自成頁籤（cancelled 由下面的 o.cancelled 短路產生，
     disputed 走 PAY_TAB）；待取貨（pickup）沒有對應頁籤（F2 只有七個），所以不產生 token。 */
  var PAY_TAB = { unpaid: 'unpaid', paid: 'paid', disputed: 'disputed', expired: 'expired' };   /* expired：D424 決定 1，獨立頁籤「已過期」 */
  var FULFIL_TAB = { toship: 'toship', shipped: 'shipped', completed: 'completed' };
  function computeFilters(o) {
    var tabs = [];
    var push = function (v) { if (v && tabs.indexOf(v) < 0) tabs.push(v); };
    push(PAY_TAB[o.pay]);
    /* 已取消是終態：履約不會再發生，所以不再落進待出貨／已出貨／已完成那些履約頁籤，
       只留付款・結算軸的頁籤加上「已取消」，否則同一筆會同時出現在兩個互斥的分頁裡。 */
    if (o.cancelled) { push('cancelled'); return tabs; }
    o.fulfil.forEach(function (v) { push(FULFIL_TAB[v]); });
    return tabs;
  }
  /* 訂單層的衍生欄位一次算完：作廢會改變 cancelled，cancelled 又會改變篩選歸屬，
     所以兩者永遠一起重算，不讓呼叫端各自記得要更新哪一個。 */
  function refreshDerived(o) {
    o.cancelled = isCancelled(o);
    o.filters = computeFilters(o);
    o.free = Number(o.totalAmt) === 0;   /* D414：金額 0 的免費訂單，不經金流 */
    return o;
  }
  /* ── 付款資訊與發貨時間（2026-10-13 · D411）────────────────────────
     規格 5.1.5.3 F3（清單的付款時間、付款方式、發貨時間欄）、5.1.5.3.1 §2.2.1（訂單詳情的付款區）。
     既有 16 筆電子商店訂單用一張表補，不逐筆改上面的物件：
       [付款時間, 付款方式, 付款編號]——付款時間取下單當天；待付款（ZT-10486）沒有這一列＝付款欄全「—」。
       付款方式三值：card／applepay／linepay（字樣走 od.pay.method.*）；金流商一律 Stripe（D411 範例）。
       付款編號為示意字串（原型，非真實金流資料）。
     SHIPPED_AT＝訂單內出貨型品項第一次出貨的時間（F3「發貨時間」）；只有已出貨的三筆有值，其餘清單顯示「—」。
     訂單類型（商品／門票／組合包）與來源由 typesOf() 從品項推導，不另存。 */
  var PAY_INFO = {
    'ZT-10489': ['2026-06-10 14:22', 'card', 'pi_3PQx7k2eZvKYlo2C0a8R4Tqd'],
    'ZT-10485': ['2026-06-09 21:05', 'applepay', 'pi_3PQw1n2eZvKYlo2C1kD93mXa'],
    'ZT-10484': ['2026-06-09 11:48', 'linepay', 'pi_3PQv9c2eZvKYlo2C0Pq7LbEe'],
    'ZT-10482': ['2026-06-08 19:31', 'card', 'pi_3PQu4s2eZvKYlo2C1Hn2RyWc'],
    'ZT-10471': ['2026-06-05 13:12', 'card', 'pi_3PQq8f2eZvKYlo2C0Zt6UeGb'],
    'ZT-10473': ['2026-06-04 16:40', 'applepay', 'pi_3PQp2a2eZvKYlo2C1Mw5JsQf'],
    'ZT-10467': ['2026-06-02 10:26', 'card', 'pi_3PQm7h2eZvKYlo2C0Rx1NcTy'],
    'ZT-10466': ['2026-06-01 22:14', 'linepay', 'pi_3PQl3d2eZvKYlo2C1Vb8KaPo'],
    'ZT-10481': ['2026-06-08 09:57', 'applepay', 'pi_3PQt6g2eZvKYlo2C0Ey4WdLm'],
    'ZT-10488': ['2026-06-10 08:33', 'card', 'pi_3PQy2j2eZvKYlo2C1Cs9HfVn'],
    'ZT-10479': ['2026-06-07 20:48', 'card', 'pi_3PQs5b2eZvKYlo2C0Gu3TiRk'],
    'ZT-10477': ['2026-06-06 12:03', 'card', 'pi_3PQr1e2eZvKYlo2C1Lp6YoBj'],
    'ZT-10476': ['2026-06-06 18:19', 'linepay', 'pi_3PQr9k2eZvKYlo2C0Nf2QzSd'],
    'ZT-10472': ['2026-06-05 15:36', 'applepay', 'pi_3PQq3m2eZvKYlo2C1Ja7XgUh'],
    'ZT-10470': ['2026-06-05 09:12', 'card', 'pi_3PQp8r2eZvKYlo2C0Kc4VbNw'],
    'ZT-10469': ['2026-06-04 23:41', 'applepay', 'pi_3PQo6t2eZvKYlo2C1Dh5ZmQe'],
    'ZT-10474': ['2026-06-03 14:55', 'card', 'pi_3PQn4w2eZvKYlo2C0Bg9SkTr']
  };
  var SHIPPED_AT = { 'ZT-10477': '2026-06-07 15:20', 'ZT-10472': '2026-06-06 11:05', 'ZT-10470': '2026-06-06 10:12' };
  var METHOD_KEY = { card: 'od.pay.method.card', applepay: 'od.pay.method.applepay', linepay: 'od.pay.method.linepay' };
  var METHOD_EN = { card: 'Credit card', applepay: 'Apple Pay', linepay: 'LINE Pay' };
  ORDERS.forEach(function (o) {
    var p = PAY_INFO[o.id];
    o.payment = p ? { paidAt: p[0], provider: 'Stripe', method: p[1], paymentId: p[2] } : null;
    o.shippedAt = SHIPPED_AT[o.id] || '';
    o.source = 'ztor';
  });
  /* 訂單類型（D411 決定五）：品項 mode 推導——bundle＝組合包、ticket＝門票、其餘（出貨／取貨／數位）＝商品。
     一筆訂單可含多種，依「商品 → 門票 → 組合包」固定順序回傳。 */
  function typesOf(o) {
    var has = {};
    (o.items || []).forEach(function (it) { has[it.mode === 'bundle' ? 'bundle' : it.mode === 'ticket' ? 'ticket' : 'product'] = true; });
    return ['product', 'ticket', 'bundle'].filter(function (t) { return has[t]; });
  }
  ORDERS.forEach(refreshDerived);

  /* 換匯手續費（D514、D540）：依幣別配對各一個費率，同配對兩個方向同費率；六個配對起始都是 3%，最終數字待 Susan（ASSUMPTIONS UIA-334）。
     示範費率與 admin-platform-fees.html 換匯手續費表的示意值同一份（兩邊要一起改）；訂單上是成交當下凍結的值，之後調費率不改既有訂單。
     原型把幣別配對與費率記在訂單層（o.fx.swap），規格是記在訂單品項層，這是呈現簡化（ASSUMPTIONS）。
     這張表是唯一查表來源：swapPairKey(a, b) 不分方向。 */
  var SWAP_PAIR_PCT = { 'HKD-USD': 3, 'HKD-TWD': 3, 'HKD-SGD': 3, 'USD-TWD': 3, 'USD-SGD': 3, 'SGD-TWD': 3 };
  function swapPairKey(a, b) {
    if (SWAP_PAIR_PCT[a + '-' + b] !== undefined) return a + '-' + b;
    if (SWAP_PAIR_PCT[b + '-' + a] !== undefined) return b + '-' + a;
    return null;
  }
  var PAY_SYMBOL = { TWD: 'NT$', USD: 'US$', HKD: 'HK$', SGD: 'S$' };   // D539：只有四種
  function numOf(str) { return Number(String(str || '').replace(/[^0-9.]/g, '')) || 0; }
  /* 換算後金額的小數位（D593）：四種幣別預設都無條件進位到整數，所以不帶小數。
     進位方式的設定在平台費率設定頁（只放記憶體），改設定不影響既有訂單。 */
  function payDec() { return 0; }
  function payMoney(cur, n) {
    var dec = payDec(cur);
    return PAY_SYMBOL[cur] + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  /* 換算價無條件進位（D539 決定三，取代四捨五入）。先 toFixed(6) 收掉浮點尾巴再進位，
     免得 24.975 × 100 算成 2497.5000000001 這類誤差多進一位。 */
  function roundPay(cur, n) {
    var k = Math.pow(10, payDec(cur));
    return Math.ceil(Number((n * k).toFixed(6))) / k;
  }
  function applySwap(o) {
    var f = o.fx;
    if (!f || f.swap !== undefined) return;
    var rate = Number((String(f.rate).match(/=\s*([\d.]+)/) || [])[1]) || 1;
    var sum = numOf(f.paid);                                   // 品項＋運費（付款幣別）
    /* 匯率字串的左邊可能是基準幣別（1 USD = 31.5 TWD，付 TWD），也可能是付款幣別（1 USD = 31.5 TWD，付 USD），換算方向依此判斷。 */
    var payIsLeft = (String(f.rate).match(/^1\s+([A-Z]+)/) || [])[1] === f.currency;
    function toPay(n) { return payIsLeft ? n / rate : n * rate; }
    function toBase(n) { return payIsLeft ? n * rate : n / rate; }
    var items = sum - toPay(numOf(o.amounts && o.amounts.shipping));   // 運費不計入基準
    /* 基準幣別＝匯率字串裡不是付款幣別的那一個（示範資料的匯率一律寫成 1 USD = x 其他幣別，兩邊都是四種幣別之一）。 */
    var codes = String(f.rate).match(/[A-Z]{3}/g) || [];
    var baseCur = codes.filter(function (c) { return c !== f.currency; })[0] || f.currency;
    var pair = swapPairKey(f.currency, baseCur);
    var pct = pair ? SWAP_PAIR_PCT[pair] : 0;
    /* D593：匯率與換匯手續費都算進去之後才進位一次；手續費列＝買家實付 − 品項與運費，畫面上的加法對得起來。 */
    var sumR = roundPay(f.currency, sum);
    var paidR = roundPay(f.currency, sum + items * pct / 100);
    var fee = paidR - sumR;
    f.sum = payMoney(f.currency, sumR);
    f.at = (o.payment && o.payment.paidAt) || o.date;
    f.swap = { pair: pair, pct: pct, amount: payMoney(f.currency, fee), n: fee };
    f.paid = payMoney(f.currency, paidR);
    /* 展開用（D517 決定二）：換算前後金額都是折後品項實付，與買家實付的創作者幣別金額，一律用訂單匯率換回。 */
    var sample = o.amounts && o.amounts.goods;
    f.before = likeMoney(sample, toBase(items));
    f.after = payMoney(f.currency, roundPay(f.currency, items));
    f.paidBase = likeMoney(sample, toBase(sum + fee));
  }
  /* 依樣本金額的寫法（符號、小數位）格式化：訂單金額字串各自帶符號，這裡不另立一份幣別表。 */
  function likeMoney(sample, n) {
    var str = String(sample || ''), sym = str.replace(/[\d.,\s]+$/, ''), dec = str.indexOf('.') >= 0 ? 2 : 0;
    return sym + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  ORDERS.forEach(applySwap);
  /* ── F1 訂單摘要的四張 KPI 卡（5.1.5.3 F1）──────────────────────
     一樣由同一份資料算，不寫死數字——寫死的話補一筆訂單就會跟清單對不上。
       待出貨（To ship）    ＝履約軸有「待出貨」的訂單數。現場 QR 領取品項不列入
                             物流待出貨（F1 明文），所以只看 toship、不看 pickup。
       待處理（Pending）    ＝還沒付款、等著被處理的訂單數。已過期（pay:'expired'，D424）不算——
                             付款期限已過、訂單已捨棄，沒有東西要處理。
       已取消／爭議         ＝落在 cancelled 或 disputed 篩選分組的訂單數（2026-09-09
                             隨 D253 從「退款／爭議」改名——平台已無退款動作）。
       近 30 天完成         ＝履約軸已完成、且日期落在最新一筆訂單往前 30 天內的訂單數。
                             demo 資料是凍結的日期（2026-06），所以用資料裡最新的一天
                             當「今天」，否則這張卡永遠是 0。 */
  function toTime(d) { return new Date(String(d) + 'T00:00:00').getTime(); }
  function kpi() {
    var newest = ORDERS.reduce(function (m, o) { return Math.max(m, toTime(o.date)); }, 0);
    var floor = newest - 30 * 24 * 60 * 60 * 1000;
    var n = { toship: 0, pending: 0, cancelDisputed: 0, completed: 0, overdue: 0 };
    var V = window.ztorParcels && window.ztorParcels.view;   /* D583 · O44：有包裹的訂單照包裹狀態數 */
    allOrders().forEach(function (o) {   /* D411：含門票訂單（「近 30 天」的錨點仍取電子商店示範資料最新的一天） */
      var v = V ? V(o) : null, f = v ? v.tabs : o.fulfil;
      if (f.indexOf('toship') >= 0) n.toship++;
      if (v && v.overdue) n.overdue++;
      if (o.pay === 'unpaid') n.pending++;
      if (o.filters.indexOf('cancelled') >= 0 || o.filters.indexOf('disputed') >= 0) n.cancelDisputed++;
      if (f.indexOf('completed') >= 0 && toTime(o.date) >= floor && toTime(o.date) <= newest) n.completed++;
    });
    return n;
  }

  function normalize(id) { return String(id || '').replace(/^#/, '').trim().toUpperCase(); }

  /* ── 領取單位 helper（D240）───────────────────────────────────────
     unitsOf(order)：扁平化該訂單所有領取單位，含 pickup 品項自己的 units，
     以及 bundle 品項展開後、其 pickup 成員的 units（ship 成員沒有 units、略過）。
     每個元素補齊消費頁common需要的欄位：品項名／選項組合／來源組合／買家／訂單號。
     unitSummary(item)：單一品項的「N 件中 M 件已核銷」，bundle 品項要合計全部
     pickup 成員的 units（不含 ship 成員，因為它沒有可核銷的領取單位）。 */
  function unitsOf(order) {
    var out = [];
    (order.items || []).forEach(function (it) {
      if (it.mode === 'pickup' && it.units) {
        it.units.forEach(function (u) {
          out.push({
            code: u.code, status: u.status, at: u.at, session: u.session,
            itemName: it.name, itemNameKey: it.nameKey,
            variant: (it.snap && it.snap.variant) ? it.snap.variant : null,
            from: u.from || null,
            buyer: order.buyer.name, orderNo: order.id
          });
        });
      } else if (it.mode === 'bundle' && it.members) {
        it.members.forEach(function (m) {
          if (m.mode !== 'pickup' || !m.units) return;
          m.units.forEach(function (u) {
            out.push({
              code: u.code, status: u.status, at: u.at, session: u.session,
              itemName: m.name, itemNameKey: m.nameKey,
              variant: m.variant || null,
              from: u.from || null,
              buyer: order.buyer.name, orderNo: order.id
            });
          });
        });
      }
    });
    return out;
  }

  /* D472（2026-10-22）：換綁核銷場次前確認彈窗要列的「受影響件數」——尚未核銷、已歸到某個場次的領取單位數。
     pendingPickupUnits({ productId })：單售品項（mode 'pickup'、productId 相符）的件；
     pendingPickupUnits({ bundleId })：組合品項（mode 'bundle'，組合 id 取 item.bundleId，或 snap.manage 網址的 ?id=）各 pickup 成員的件總和。
     只算 status 'pending' 且有 session 的件：已核銷（done）、已作廢（void）不算；核銷場次待設定（unset）本來就不屬於任何場次、也不算。
     組合成員的示範資料沒有記 productId，所以商品的件數只含單售品項（ASSUMPTIONS UIA-292）。只看電子商店示範訂單（ORDERS），不含活動側。 */
  function pendingPickupUnits(q) {
    q = q || {};
    var n = 0;
    var count = function (units) { (units || []).forEach(function (u) { if (u.status === 'pending' && u.session) n++; }); };
    var bundleIdOf = function (it) {
      if (it.bundleId) return it.bundleId;
      var m = /[?&]id=([^&#]+)/.exec((it.snap && it.snap.manage) || '');
      return m ? decodeURIComponent(m[1]) : null;
    };
    ORDERS.forEach(function (o) {
      (o.items || []).forEach(function (it) {
        if (q.productId && it.mode === 'pickup' && it.productId === q.productId) count(it.units);
        if (q.bundleId && it.mode === 'bundle' && bundleIdOf(it) === q.bundleId) {
          (it.members || []).forEach(function (m) { if (m.mode === 'pickup') count(m.units); });
        }
      });
    });
    return n;
  }

  /* 單一 units［]的計數（D242）：total 不變（購買件數），done／voided／unset 分開算，
     pending（待核銷）由消費頁自己推：total − done − voided − unset。voided 的件不算
     待核銷（規格 5.1.5.3.1 §2.3.1／5.1.5.15 F4.1 的共同口徑）。 */
  function summarizeUnits(units) {
    var done = 0, voided = 0, unset = 0;
    (units || []).forEach(function (u) {
      if (u.status === 'done') done++;
      else if (u.status === 'void') voided++;
      else if (u.status === 'unset') unset++;
    });
    return { total: (units || []).length, done: done, voided: voided, unset: unset };
  }

  function unitSummary(item) {
    if (item.mode === 'pickup') return summarizeUnits(item.units);
    if (item.mode === 'bundle') {
      var total = 0, done = 0, voided = 0, unset = 0;
      (item.members || []).forEach(function (m) {
        if (m.mode !== 'pickup') return;
        var s = summarizeUnits(m.units);
        total += s.total; done += s.done; voided += s.voided; unset += s.unset;
      });
      return { total: total, done: done, voided: voided, unset: unset };
    }
    return { total: 0, done: 0, voided: 0, unset: 0 };
  }

  /* ── 作廢明細（Void，2026-09-08 D252 建立，2026-09-09 隨 D253 擴大範圍）────────
     voidState(item, order) 把「這一項現在能不能作廢」收成一個字串，讓三處判斷（按不按
     得下去、顯不顯示按鈕、要說哪一句原因）吃同一個答案，不各自重寫條件：
       'ok'        尚未完成履約、尚未作廢 → 可作廢
       'redeemed'  已完成履約（取貨型任一單位已核銷／出貨型已出貨／數位已交付）
                   → 終態，不可作廢
       'voided'    已經作廢 → 不可再作廢、不可逆
     取貨型／含取貨成員的組合，「是否完成履約」看領取單位（done>0 即已完成）；
     出貨型與數位沒有領取單位，改看 `item.voided` 旗標＋所屬訂單的履約軸（shipStage）——
     出貨型「已出貨」＝shipStage 為 shipped／completed，數位品項在本檔的 demo 模型下
     交付與否看訂單層 delivery.on：有日期＝已交付終態，沒有＝預購／未發布，可作廢
     ⚠ 這裡只回答「能不能」，權限（Admin 代管態）不在這支——權限是誰在看的問題、與品項
     本身的狀態無關，由呈現層另外判斷，兩者混在一起會讓資料層依賴登入狀態。
     order 參數只用來讀 fulfil（判斷出貨型是否已出貨），不讀寫；呼叫端固定傳整筆訂單。 */
  function fulfilStageOf(order) {
    var f = (order && order.fulfil) || [];
    if (f.indexOf('completed') >= 0) return 'completed';
    if (f.indexOf('shipped') >= 0) return 'shipped';
    if (f.indexOf('toship') >= 0) return 'toship';
    return '';
  }
  /* D584 · O44：頁面有載入 js/order-parcels.js 時，出貨了沒看品項所在的包裹；沒載入（或版本不含 O44）回 null，照舊看整單 */
  function parcelShipped(item, order) {
    var P = window.ztorParcels;
    if (!P || !order || !P.enabled(order)) return null;
    var i = (order.items || []).indexOf(item);
    return i >= 0 && P.parcelsOfItem(order, i).length ? P.shippedAny(order, i) : null;
  }
  function voidState(item, order) {
    /* D424 決定 1：已過期的訂單沒成立、沒收錢，品項沒有可撤銷的東西——回 'expired'，呈現層說明原因 */
    if (order && order.pay === 'expired') return 'expired';
    var agg = unitSummary(item);
    var hasPickup = (item.mode === 'pickup' && item.units && item.units.length) ||
                    (item.mode === 'bundle' && agg.total > 0);
    if (hasPickup) {
      if (agg.voided === agg.total) return 'voided';
      /* D446：組合包裡有門票已入場（item.redeemed）也算已完成——原本取貨成員還沒領時會漏掉這一條、直接回 'ok'。 */
      if (item.mode === 'bundle' && item.redeemed) return 'redeemed';
      if (agg.done > 0) return 'redeemed';
      /* D584 · O44：組合包有寄送成員所在的包裹已出貨，也算已完成履約 */
      if (parcelShipped(item, order)) return 'redeemed';
      return 'ok';
    }
    /* 出貨型／數位／全為 ship 成員的組合：沒有領取單位可驗，改看品項自己的 voided
       旗標與所屬訂單的履約階段。 */
    if (item.voided) return 'voided';
    /* D411：門票品項的撤銷在活動詳情執行（5.1.5.3.1 §2.3.4），本頁不提供；含門票的組合包門票已報到＝已完成履約（D361 決定四）。 */
    if (item.mode === 'ticket') return 'elsewhere';
    if (item.redeemed) return 'redeemed';
    /* 數位：交付與否看訂單層的 delivery 紀錄（有 on 日期＝已交付、終態）。預購或
       尚未發布的數位商品沒有 delivery.on，屬未完成履約，D253 起可作廢。 */
    if (item.mode === 'digital') return (order && order.delivery && order.delivery.on) ? 'redeemed' : 'ok';
    var pc = parcelShipped(item, order);
    if (pc !== null) return pc ? 'redeemed' : 'ok';
    var stage = fulfilStageOf(order);
    if (stage === 'shipped' || stage === 'completed') return 'redeemed';
    return 'ok';
  }

  function markVoid(units, at) {
    (units || []).forEach(function (u) { u.status = 'void'; u.at = at; });
  }

  /* voidItem(order, item)：可作廢時，取貨型／含取貨成員的組合把展開的全部領取單位
     （含組合成員的單位）轉 void 並記下作廢時間；出貨型／數位／全為 ship 成員的組合
     沒有領取單位可轉，改在品項自己身上記 `voided: true` ＋ `voidedAt`。完成後重算
     訂單層的衍生狀態。回傳是否真的作廢了（狀態不允許時回 false，呼叫端不必自己先
     判斷一次）。
     ⚠ 原型只動狀態：**庫存回補由後端執行**，這裡不模擬，也不呼叫 Stripe——人工退款是
     Admin在平台外先完成的前置。確認彈窗會把這些事告訴操作者。D431（2026-10-16）：撤銷不寄 email。 */
  function voidItem(order, item, reason) {
    if (voidState(item, order) !== 'ok') return false;
    var at = new Date().toISOString().slice(0, 10);
    /* 撤銷紀錄（D271）：不分品項型態都在品項上記 voidedAt／voidedBy／voidReason（原因選填、
       空字串不記），只供品項列的撤銷紀錄讀、給 Admin 查（D431：不進買家信）。取貨型的領取單位仍各自轉 void。 */
    item.voidedAt = at; item.voidedBy = 'admin';
    if (reason) item.voidReason = String(reason).trim(); else delete item.voidReason;
    var agg = unitSummary(item);
    var hasPickup = (item.mode === 'pickup' && item.units && item.units.length) ||
                    (item.mode === 'bundle' && agg.total > 0);
    if (item.mode === 'pickup') markVoid(item.units, at);
    else if (item.mode === 'bundle' && hasPickup) {
      (item.members || []).forEach(function (m) { if (m.mode === 'pickup') markVoid(m.units, at); });
    } else {
      item.voided = true; item.voidedAt = at;
    }
    refreshDerived(order);
    return true;
  }

  /* ── 整單撤銷（D414，5.1.5.3.1 §2.8「整單撤銷」）────────────────────────────
     wholeVoidState(order) 回答「這張訂單現在能不能整單撤銷」，一個字串讓按鈕與提示吃同一個答案：
       'ok'         每個品項都未完成履約、也都還沒撤銷 → 可整單撤銷（D424 定案）
       'cancelled'  訂單已經是已取消
       'expired'    訂單已過期（D424 決定 1：付款期限內沒付款，沒有可撤銷的東西）
       'ticket'     含門票品項（直接買票的品項在活動詳情撤銷，本頁不處理；此為示範處理，ASSUMPTIONS）
       'fulfilled'  有品項已完成履約 → 請改為逐一撤銷尚可撤銷的品項
       'voided'     有品項已撤銷、其餘還在 → 請改為逐一撤銷其餘品項
     優先順序＝品項本身的事實先於身分（誰能按由呈現層的 adminScope() 另外判斷，與 voidState 同一個切法）。
     voidWholeOrder(order, reason)：效果＝每個品項各撤銷一次（呼叫 voidItem，所以領取單位失效、狀態轉已取消照品項撤銷），
     每個品項另標 voidWhole:true 供撤銷紀錄顯示「整單撤銷」；訂單層已取消由 refreshDerived 算出。不呼叫金流。 */
  function wholeVoidState(order) {
    var items = (order && order.items) || [];
    if (!items.length) return 'fulfilled';
    if (order.pay === 'expired') return 'expired';   /* D424：已過期訂單沒有撤銷 */
    if (isCancelled(order)) return 'cancelled';
    var st = items.map(function (it) { return voidState(it, order); });
    if (st.indexOf('elsewhere') >= 0) return 'ticket';
    if (st.indexOf('redeemed') >= 0) return 'fulfilled';
    if (st.indexOf('voided') >= 0) return 'voided';
    return 'ok';
  }
  function voidWholeOrder(order, reason) {
    if (wholeVoidState(order) !== 'ok') return false;
    (order.items || []).forEach(function (it) {
      if (voidItem(order, it, reason)) it.voidWhole = true;
    });
    refreshDerived(order);
    return true;
  }

  /* 訂單層「已取消」＝所有品項都已作廢（終態）。衍生、不是第三條狀態軸：fulfil 軸的
     語意不動（PCR-001 兩軸不混用）；pay 軸則依 D253 把 cancelled 當作 unpaid／paid／
     disputed 之外的第四個值，清單與詳情頁改用這顆徽章取代原本的 paid／已退款。
     D253 起出貨型與數位品項也能作廢，所以整單取消不再限於純取貨訂單。 */
  function isCancelled(order) {
    var items = order.items || [];
    if (!items.length) return false;
    for (var i = 0; i < items.length; i++) if (voidState(items[i], order) !== 'voided') return false;
    return true;
  }

  /* ── 平台費組成（2026-09-29 D333，規則見檔頭「平台費組成」）────────────────
     platformLines(order) → [{ leaf, leafKey, pct, base, fee, feeCents, count }]，依
     「葉節點＋費率」分組、保留品項出現順序。金額一律以「分」整數計算，避免浮點尾差。 */
  var FEE_LEAF_BY_MODE = { ship: 'eshop.physical', pickup: 'eshop.physical', digital: 'eshop.digital', bundle: 'eshop.bundle' };
  var FEE_LEAF_KEY = {
    'eshop.physical': 'fees.leaf.eshop.physical',
    'eshop.digital': 'fees.leaf.eshop.digital',
    'eshop.bundle': 'fees.leaf.eshop.bundle',
    'events.onsite': 'fees.leaf.events.onsite'
  };
  var FEE_PCT_DEFAULT = 15;
  function toCents(str) {
    var n = parseFloat(String(str || '').replace(/[^0-9.]/g, ''));
    return isNaN(n) ? 0 : Math.round(n * 100);
  }
  function fmtCents(c, cur, dec) {
    if (cur) return cur + (c / 100).toLocaleString('en-US', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
    return '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function platformLines(order) {
    var groups = [], byKey = {}, goodsC = 0;
    (order.items || []).forEach(function (it) {
      var leaf = it.feeLeaf || FEE_LEAF_BY_MODE[it.mode] || 'eshop.physical';
      var pct = it.feePct != null ? it.feePct : FEE_PCT_DEFAULT;
      var key = leaf + '@' + pct;
      var g = byKey[key];
      if (!g) { g = byKey[key] = { leaf: leaf, leafKey: FEE_LEAF_KEY[leaf] || leaf, pct: pct, grossC: 0, count: 0 }; groups.push(g); }
      var c = Math.round(it.amt * 100);
      g.grossC += c; g.count++; goodsC += c;
    });
    var d = order.discount || {};
    var discC = toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount);
    var allocated = 0;
    return groups.map(function (g, i) {
      var share = i === groups.length - 1 ? discC - allocated : (goodsC ? Math.round(discC * g.grossC / goodsC) : 0);
      allocated += share;
      var baseC = g.grossC - share;
      var feeC = Math.round(baseC * g.pct / 100);
      return { leaf: g.leaf, leafKey: g.leafKey, pct: g.pct, count: g.count,
               base: fmtCents(baseC, order.cur, order.dec), fee: '\u2212' + fmtCents(feeC, order.cur, order.dec), feeCents: feeC };
    });
  }

  /* ── 信用卡退單準備金與退款服務費（2026-12-17 · D572，§7.6）────────────────
     兩筆都從創作者收入扣，比照平台費：
       · 信用卡退單準備金＝品項實付 × 0.5%，每筆成交預扣（原沖銷準備金）。
       · 退款服務費＝被撤銷品項的金額 × 費率（示意 5%，值待確認），有撤銷品項才有。
     費率讀 js/platform-fees.js 的 DEDUCT（與平台費率設定頁同一份示意值）。
     資料裡寫死的 amounts.net 是「扣平台費、支付費後」的舊口徑，這裡在顯示與匯出時再扣兩筆，
     不回頭改 ORDERS 的字串——撤銷是在頁面上即時發生的，退款服務費要跟著當下的撤銷狀態算。
     已過期與免費訂單不計收入，兩筆都是 0。 */
  function deductOf(order) {
    var F = window.ztorFees, A = order.amounts || {}, d = order.discount || {};
    var dec = order.dec != null ? order.dec : 2;
    var rnd = function (c) { return dec === 0 ? Math.round(c / 100) * 100 : Math.round(c); };
    var netOldC = toCents(A.net);
    var fm = function (c) { return c < 0 ? '\u2212' + fmtCents(-c, order.cur, order.dec) : fmtCents(c, order.cur, order.dec); };   /* 負的淨額寫成 −$7.54，不寫 $-7.54 */
    /* 2026-12-17（§7.6 撤銷的財務口徑第 1 項，D513）：撤銷沖回該品項已認列的商品收入——A.net 是成交當下的淨額、
       含已撤銷品項，所以淨額要再扣掉沖回金額（voidC）。平台費、支付費是否跟著退（§7.6 待確認第 2 項）規格未定；
       原型跟結算報表（settlement-report.js 依未撤銷比例收費）與活動交易明細合計同一口徑：撤銷那部分的平台費、支付費退回（feeBackC）。
       起點 startC＝商品金額＋運費−折抵，訂單詳情「你拿到多少」從這裡起算（換匯手續費歸平台，不在這段）。 */
    var startC = toCents(A.goods) + toCents(A.shipping) - (toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount));
    var voidLines = [];
    var share0 = 1;
    (function () {
      var g = toCents(A.goods), dsc = toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount);
      share0 = g > 0 ? (g - dsc) / g : 0;
    })();
    (order.items || []).forEach(function (it) {
      if (voidState(it, order) !== 'voided') return;
      var c = it.amt != null ? Math.round(Number(it.amt) * 100 * share0) : 0;
      voidLines.push({ item: it, c: c, amt: '\u2212' + fm(c) });
    });
    var voidAllC = voidLines.reduce(function (a, l) { return a + l.c; }, 0);
    var voidRawC = voidLines.reduce(function (a, l) { return a + (l.item.amt != null ? Math.round(Number(l.item.amt) * 100) : 0); }, 0);
    var goodsRawC = toCents(A.goods);
    var feeBackC = goodsRawC > 0 ? Math.round((toCents(A.platform) + toCents(A.payment)) * voidRawC / goodsRawC) : 0;
    /* 換匯手續費折成創作者幣別（買家實付的創作者幣別金額 − 商品與運費折後金額），訂單詳情 ② 用它跟上面幾列同一種幣別 */
    var fxo = order.fx, discAll = toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount);
    var swapBase = fxo && fxo.paidBase ? fm(toCents(fxo.paidBase) - startC) : '';
    var base = { swapBase: swapBase, startC: startC, start: fm(startC), voidC: voidAllC, void: '\u2212' + fm(voidAllC), voidLines: voidLines,
                 feeBackC: feeBackC, feeBack: '+' + fm(feeBackC), voidNet: '\u2212' + fm(voidAllC - feeBackC),
                 netBase: fm(netOldC - voidAllC + feeBackC) };   /* 不扣準備金與退款服務費的淨額（版本不含 S157 時用） */
    if (!F || order.pay === 'expired' || order.pay === 'unpaid' || netOldC === 0) {
      return Object.assign(base, { reserveC: 0, refundC: 0, netC: netOldC - voidAllC + feeBackC, net: fm(netOldC - voidAllC + feeBackC), has: false });
    }
    /* 品項實付＝品項金額扣掉依比例分到的折扣。已撤銷品項不預扣準備金、改收退款服務費（基準同樣是折後實付）——
       與活動交易明細、結算報表同一口徑（UIA-356 呈現假設） */
    var goodsC = toCents(A.goods), discC = toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount);
    var share = goodsC > 0 ? (goodsC - discC) / goodsC : 0;
    var voidC = 0;
    (order.items || []).forEach(function (it) {
      if (voidState(it, order) !== 'voided') return;
      voidC += it.amt != null ? Math.round(Number(it.amt) * 100 * share) : 0;
    });
    var reserveC = rnd(Math.max(0, goodsC - discC - voidC) * F.DEDUCT.reserve / 100);
    var refundC = voidC ? rnd(voidC * F.DEDUCT.refund / 100) : 0;
    var netC = netOldC - voidC + feeBackC - reserveC - refundC;
    return Object.assign(base, { reserveC: reserveC, refundC: refundC, netC: netC, has: true,
             reserve: '\u2212' + fm(reserveC), refund: '\u2212' + fm(refundC), net: fm(netC),
             reservePct: F.DEDUCT.reserve, refundPct: F.DEDUCT.refund });
  }

  /* ── 門票訂單（2026-10-13 · D411 決定三）──────────────────────────────
     直接購買活動門票的訂單、與活動裡的組合包訂單，共用電子商店的訂單管理與訂單詳情。
     資料不在本檔另寫一份：來源是 js/events-store.js 的交易明細（transactions／bundleTransactions），
     本檔只把「一筆交易」轉成訂單詳情吃得下的形狀（ticketOrder）。兩處是同一筆訂單、同一個訂單編號。
       · 訂單管理清單的示範＝EVENT_DEMO 指定的幾場 bookyay 演唱會各取幾筆（不把整場幾百筆灌進清單）。
       · 訂單詳情 get(id) 查不到電子商店訂單時，交給 ztorEvents.findOrder(id) 反查——交易明細的每一列都打得開。
     需要頁面先載入 js/events-store.js；沒載入時門票訂單整組不存在，電子商店訂單照舊。
     金額：活動以創作者幣別計價（示範 TWD，整數），訂單詳情照活動幣別顯示（cur／dec）；平台費 10%（events.onsite，
     與交易明細同一個數字），支付費照 §7.6 的 2.4% 以實付算一次（ticketPayFee）。
     D418（2026-10-15）起活動詳情的交易明細、結案、收支與匯出也扣支付費，直接呼叫這一支（window.ztorOrders.payFee），
     兩處的淨額因此同一個數字（原 UIA-253 的兩處差異結案）。 */
  var EVENT_PAY_RATE = 0.024;   /* §7.6 全站支付費率；門票訂單一律以這筆訂單的實付（毛額）算一次 */
  function ticketPayFee(gross) { return Math.round((Number(gross) || 0) * EVENT_PAY_RATE); }
  var EVENT_DEMO = [
    /* 2026-10-16（D429）：bookyay 自動組合包（bd-tc-duo／bd-kh-duo／bd-pt-duo）退場，改指向同場保留的創作者自建組合包 */
    /* free（2026-10-16 示範資料補齊，稽核 S7）：免費門票訂單改接 bookyay 活動 nick-live-taichung-bky 的免費陪同票 tier-tc-companion（金額 0）取 3 筆——
       原本接非 bookyay 的 nantou-lantern-opening，release2.3 收起那場活動、訂單卻照樣出現在清單裡。 */
    { ev: 'nick-live-taichung-bky', tickets: 2, bundles: ['bd-tc-ga-tee'], free: 3 },
    { ev: 'nick-live-taoyuan-bky', tickets: 2, bundles: ['bd-ty-ga-tee'] },
    { ev: 'nick-live-kaohsiung-bky', tickets: 2, bundles: ['bd-kh-ga-tee'] },
    { ev: 'nick-summer-pingtung-bky', tickets: 1, bundles: ['bd-pt-ga-tee'] },
    /* D550（2026-11-26）：勾了「購買時索取收貨地址」的電子門票活動（非 bookyay，交付版沒有 S95 時 get() 回查不到、自動略過） */
    { ev: 'album-signing-taipei', tickets: 2 }
    /* 墓碑 2026-10-16：{ ev: 'nantou-lantern-opening', tickets: 0, free: 3 }（D414 免費門票訂單，「Kids under 6 · free」）改接上面台中場的免費陪同票 */
  ];
  var TX_METHOD = { 'Card': 'card', 'Apple Pay': 'applepay', 'LINE Pay': 'linepay' };
  function curOf(ev) {
    var c = (ev && ev.currency) || 'TWD';
    return c === 'TWD' ? 'NT$' : c === 'HKD' ? 'HK$' : c === 'USD' ? '$' : c + ' ';
  }
  function ticketOrder(ev, tx) {
    var cur = curOf(ev);
    var fmt = function (n) { return cur + Math.round(n).toLocaleString('en-US'); };
    var nth = Number(String(tx.orderId).slice(-4)) || 0;
    var voided = tx.status === 'voided';
    var tierOf = function (id) { return (ev.tiers || []).filter(function (t) { return t.id === id; })[0] || null; };
    var when = ev.date + (ev.start ? ' ' + ev.start : '');
    var kv = (ev.images && ev.images.keyvisual) || '';
    var voidMeta = voided ? { voided: true, voidedAt: tx.voidedAt || '', voidedBy: tx.voidedBy === 'bookyay' ? 'bookyay' : 'admin' } : {};
    var items = [], tickets = [], kind = 'ticket', fulfil = [];
    var tkCode = function (i) { return 'TK-' + String(tx.orderId).replace(/^ZT-/, '') + '-' + String(i + 1).padStart(2, '0'); };
    /* 已報到：直接買票的交易照 transactions() 標的 checkedIn；組合包交易沒有這一欄，進行中／已結束的場次依編號決定性標（示範）。 */
    var bundleIn = !voided && (ev.status === 'ended' ? (nth % 10) < 9 : ev.status === 'live' ? (nth % 10) < 6 : false);
    if (tx.kind !== 'bundle') {
      var tier = tierOf(tx.tierId);
      var it = {
        nameKey: '', name: tx.tier, catKey: 'od.cat.ticket', qty: tx.qty, unit: fmt(tx.gross / tx.qty), amt: tx.gross,
        mode: 'ticket', feeLeaf: 'events.onsite', feePct: 10, thumb: (tier && tier.img) || kv,
        event: { id: ev.id, name: ev.name }, solo: !!tx.solo,
        /* D465：賣出時的那一格——這張門票有鎖給單售就是單售鎖定，否則未鎖定 */
        lockFrom: { kind: (window.ztorEvents && window.ztorEvents.tierSingleLock && tier && window.ztorEvents.tierSingleLock(tier) !== null) ? 'single' : 'free', tierId: tx.tierId }
      };
      for (var k in voidMeta) it[k] = voidMeta[k];
      items.push(it);
      for (var i = 0; i < tx.qty; i++) {
        tickets.push({ code: tkCode(i), eventId: ev.id, eventName: ev.name, when: when, tier: tx.tier, solo: !!tx.solo, source: '',
                       status: voided ? 'void' : tx.checkedIn ? 'in' : 'valid' });
      }
    } else {
      var b = (ev.bundles || []).filter(function (x) { return x.id === tx.bundleId; })[0] || { name: tx.tier, tickets: { tierIds: [], qty: 1 } };
      var per = (b.tickets && b.tickets.qty) || 1;
      var t0 = tierOf(b.tickets && b.tickets.tierIds && b.tickets.tierIds[0]);
      var members = [{ name: t0 ? t0.name : tx.tier, qty: per * tx.qty, mode: 'ticket' }];
      var unitN = 0;
      (b.products || []).forEach(function (p) {
        var q = (Number(p.qty) || 1) * tx.qty, units = [];
        for (var u = 0; u < q; u++) {
          unitN++;
          units.push({ code: 'PU-' + String(tx.orderId).replace(/^ZT-/, '') + '-' + String(unitN).padStart(2, '0'),
                       status: voided ? 'void' : ev.status === 'ended' ? 'done' : 'pending',
                       at: voided ? String(tx.voidedAt || '').slice(0, 10) : ev.status === 'ended' ? '17:' + String(10 + unitN).padStart(2, '0') : null,
                       session: PICKUP_SESSION, from: '' });
        }
        members.push({ name: p.name, qty: q, mode: 'pickup', units: units });
      });
      var bit = {
        nameKey: '', name: b.name, catKey: 'bundle', qty: tx.qty, unit: fmt(tx.gross / tx.qty), amt: tx.gross, mode: 'bundle',
        feeLeaf: 'events.onsite', feePct: 10, thumb: kv, event: { id: ev.id, name: ev.name },
        snap: { price: fmt(tx.gross / tx.qty), variant: '', desc: '', manage: 'event-detail.html?id=' + encodeURIComponent(ev.id) + '#tiers' },
        members: members, redeemed: bundleIn,
        /* D465：組合包有鎖定套數＝從它的鎖定格賣出，否則從未鎖定 */
        lockFrom: { kind: Number(b.lockSets) > 0 ? 'bundle' : 'free', bundleId: b.id, bundleName: b.name }
      };
      for (var k2 in voidMeta) bit[k2] = voidMeta[k2];
      items.push(bit);
      for (var j = 0; j < per * tx.qty; j++) {
        tickets.push({ code: tkCode(j), eventId: ev.id, eventName: ev.name, when: when, tier: t0 ? t0.name : tx.tier, solo: !!(t0 && t0.solo),
                       source: b.name, status: voided ? 'void' : bundleIn ? 'in' : 'valid' });
      }
      if (unitN) { kind = 'pickup'; fulfil = ev.status === 'ended' ? ['completed'] : ['pickup']; }
    }
    var payFee = ticketPayFee(tx.gross);
    var first = String(tx.buyer || '').split(' ');
    /* D550（5.1.5.3.1 §2「收件」）：活動取票方式是電子門票、勾了「購買時索取收貨地址」，訂單帶粉絲填的收件資料（示範地址依編號決定）；
       S149 不在版本內時不帶 */
    var addr = { shipTo: '', country: '', city: '' };
    var pubE = (ev && ev.publish) || {}, DS = window.ztorDevState;
    if (pubE.collectAddr && (pubE.pickup || 'eticket') === 'eticket' && !(DS && DS.featOn && !DS.featOn('S149'))) {
      var ADDRS = [
        { shipTo: '7F, No. 32, Sec. 4, Ren\'ai Rd, Da\'an Dist., Taipei 106, TW', country: 'TW', city: 'Taipei' },
        { shipTo: 'No. 18, Ln 56, Wenxin Rd, Xitun Dist., Taichung 407, TW', country: 'TW', city: 'Taichung' },
        { shipTo: 'Flat B, 12/F, 88 Nathan Rd, Tsim Sha Tsui, Kowloon, HK', country: 'HK', city: 'Hong Kong' }
      ];
      addr = ADDRS[nth % ADDRS.length];
    }
    /* 跨幣別示範（D514）：每三筆一筆用別的幣別付款，換算後併進換匯手續費；bookyay 帶入的票同樣收（D517 決定六）。 */
    var fxOf = function () {
      var E = window.ztorEvents;
      if (!E || !(tx.gross > 0) || nth % 3 !== 0) return null;
      var base = (ev && ev.currency) || 'TWD';
      var F = E.FX_PER_USD, cur = base === 'USD' ? 'TWD' : 'USD';
      var rate = cur === 'USD' || base === 'USD' ? '1 USD = ' + (cur === 'USD' ? F[base] : F[cur]) + ' ' + (cur === 'USD' ? base : cur)
        : '1 ' + cur + ' = ' + (Math.round(F[base] / F[cur] * 100) / 100) + ' ' + base;
      return { currency: cur, paid: payMoney(cur, E.fx(base, cur, tx.gross)), rate: rate };
    };

    var o = {
      id: tx.orderId, date: tx.orderDate, kind: kind, pay: 'paid', fulfil: fulfil,
      text: (tx.orderId + ' ' + tx.buyer + ' ' + ev.name + ' ' + tx.tier + ' ticket 門票' + (tx.kind === 'bundle' ? ' bundle 組合包' : '')).toLowerCase(),
      buyer: { name: tx.buyer, shipTo: addr.shipTo, country: addr.country, city: addr.city,
               contact: (first[0] || 'fan').toLowerCase() + '.' + ((first[1] || 'x').charAt(0)).toLowerCase() + '@example.com' },
      items: items, tickets: tickets,
      amounts: { goods: fmt(tx.gross), shipping: '', platform: '\u2212' + fmt(tx.fee), payment: '\u2212' + fmt(payFee), net: fmt(tx.gross - tx.fee - payFee) },
      total: fmt(tx.gross), totalAmt: tx.gross, fx: fxOf(), cur: cur, dec: 0,
      /* D414：金額 0 的免費訂單不經金流，沒有付款資訊（清單與詳情顯示「—」） */
      payment: tx.gross > 0 ? { paidAt: tx.paidAt, provider: tx.provider || 'Stripe', method: TX_METHOD[tx.method] || 'card', paymentId: tx.paymentId } : null,
      shippedAt: '', source: 'ztor',
      event: { id: ev.id, name: ev.name, bky: ev.source === 'bookyay' }
    };
    applySwap(o);
    return refreshDerived(o);
  }
  var evOrders = null, evById = {};
  function eventOrders() {
    if (evOrders) return evOrders;
    evOrders = [];
    var E = window.ztorEvents;
    if (!E || !E.get || !E.transactions) return evOrders;
    EVENT_DEMO.forEach(function (d) {
      var ev = E.get(d.ev);
      if (!ev) return;
      E.transactions(d.ev).filter(function (t) { return t.orderId; }).slice(0, d.tickets).forEach(function (t) {
        var o = ticketOrder(ev, t); evOrders.push(o); evById[o.id] = o;
      });
      if (d.free) E.transactions(d.ev).filter(function (t) { return t.orderId && t.gross === 0; }).slice(0, d.free).forEach(function (t) {
        var o = ticketOrder(ev, t); evOrders.push(o); evById[o.id] = o;
      });
      var btx = E.bundleTransactions ? E.bundleTransactions(d.ev) : [];
      (d.bundles || []).forEach(function (bid) {
        var t = btx.filter(function (x) { return x.bundleId === bid && x.orderId; })[0];
        if (t) { var o = ticketOrder(ev, t); evOrders.push(o); evById[o.id] = o; }
      });
    });
    return evOrders;
  }
  /* 清單順序：新的在上（下單日期由新到舊，同一天維持原本的排列）。 */
  function allOrders() {
    var all = ORDERS.concat(eventOrders());
    return all.map(function (o, i) { return [o, i]; })
      .sort(function (a, b) { return (toTime(b[0].date) - toTime(a[0].date)) || (a[1] - b[1]); })
      .map(function (x) { return x[0]; });
  }

  /* ── 匯出 CSV 的表格內容（2026-10-15 · D416，5.1.5.3 F2「匯出」）──────────────
     exportTable(orders, { ship }) → { headers, rows }，一列一筆訂單，欄位分五組：
       訂單基本｜金額｜付款｜履約｜買家（ship 為真才加收件姓名／電話／地址）。
     表頭與列舉值走 i18n（csv.*），所以英文介面匯出的是英文表頭。
     金額一律是純數字：同一組數字取自訂單的 amounts／discount（訂單詳情「金額拆解」畫的就是它們，
     平台費、支付費、淨額不在這裡重算）；買家實付＝商品小計 − 折扣合計 + 運費，與詳情頁的算式一致。
     平台費、支付費匯出為正數（詳情頁畫成負號只是扣項的呈現）。
     原型沒有的資料留空、不編造：收件電話。訂單時間只有付款時間帶時分，同一天才拿來補訂單日期的時分秒。 */
  /* 匯出用的狀態文字（跟清單徽章同一份字樣）：已取消訂單兩欄都寫已取消（已過期同理，D424）；履約可並列時以 / 隔開，沒有履約動作留空 */
  function badgeText(b) { var t = window.i18nT; return b ? ((t && t(b.key)) || b.text) : ''; }
  function payLabel(o) { return badgeText(PAY_BADGE[o.cancelled ? 'cancelled' : o.pay]); }
  function fulfilLabel(o) {
    var P = window.ztorParcels, v = P && P.view ? P.view(o) : null;   /* D583 · O44：照包裹 */
    if (v && v.stage && !o.cancelled) {
      return [badgeText(v.stage === 'completed' ? FULFIL_BADGE.completed : P.badge(v.stage))].concat(v.pickup ? [badgeText(FULFIL_BADGE.pickup)] : []).join(' / ');
    }
    /* D424：已過期比照已取消——履約不會發生，兩欄都寫已過期 */
    if (o.pay === 'expired') return badgeText(PAY_BADGE.expired);
    return o.cancelled ? badgeText(PAY_BADGE.cancelled)
      : (o.fulfil || []).map(function (v) { return badgeText(FULFIL_BADGE[v]); }).join(' / ');
  }
  /* 換匯手續費只給 Admin 看（D539 決定一）：Admin 身分（含代管態）才算。讀 ztor.role 的當下值，
     身分在頁內被 cheat code 切換也跟得上（theme.js 的 ztorRoleId() 是載入當下的快照，只當退路）。 */
  function isAdminView() {
    try { return localStorage.getItem('ztor.role') === 'admin'; }
    catch (e) { return typeof window.ztorRoleId === 'function' && window.ztorRoleId() === 'admin'; }
  }
  function exportTable(orders, opts) {
    opts = opts || {};
    var admin = isAdminView();
    var T = function (k, fb) { return (window.i18nT && window.i18nT(k)) || fb; };
    var CUR = { '$': 'USD', 'NT$': 'TWD', 'HK$': 'HKD' };
    var H = function (k, fb) { return T('csv.h.' + k, fb); };
    /* D580／D583 · O44：運費與預付關稅由 Ztor 代收，淨額不含；出貨單成本只有免運訂單才由創作者負擔。
       一列加得起來：買家實付−運費−預付關稅−平台費−支付費−撤銷＋退回−準備金−退款服務費−出貨單成本＝淨額 */
    var PC = window.ztorParcels, SH = window.ztorShipping, O44 = !!(PC && PC.view && SH && SH.on());
    var headers = [
      H('orderid', 'Order #'), H('orderdate', 'Order date'), H('ordertype', 'Order type'), H('source', 'Order source'),
      H('paystatus', 'Payment status'), H('fulstatus', 'Fulfilment status'),
      H('cur', 'Currency'), H('subtotal', 'Items subtotal'), H('discount', 'Total discounts'), H('shipping', 'Shipping')
    ].concat(O44 ? [H('duties', 'Prepaid duties')] : [], [
      H('paid', 'Buyer paid'), H('platform', 'Platform fee'), H('payfee', 'Payment fee'),
      H('voidamt', 'Voided amount'), H('feeback', 'Fees returned'),
      H('reserve', 'Chargeback reserve'), H('refundfee', 'Refund service fee')
    ], O44 ? [H('labelcost', 'Label cost')] : [], [H('net', 'Net to creator')]);
    /* D539：付款幣別、換匯手續費、粉絲實付三欄只在 Admin 匯出時出現；創作者匯出只有創作者幣別的金額。 */
    if (admin) headers.push(H('paycur', 'Payment currency'), H('swap', 'Currency swap fee'), H('paidfx', 'Fan paid (payment currency)'));
    headers.push(
      H('paidat', 'Paid at'), H('provider', 'Payment provider'), H('method', 'Payment method'), H('payid', 'Payment ID'),
      H('shippedat', 'Shipped at'), H('carrier', 'Carrier'), H('tracking', 'Tracking number'));
    if (O44) headers.push(H('deliveredat', 'Delivered at'));
    headers.push(H('summary', 'Items'), H('voidn', 'Voided items'),
      H('buyer', 'Buyer name'), H('email', 'Buyer email')
    );
    if (opts.ship) headers.push(H('rname', 'Recipient name'), H('rphone', 'Recipient phone'), H('raddr', 'Recipient address'));
    var rows = (orders || []).map(function (o) {
      var cur = o.cur ? (CUR[String(o.cur).trim()] || String(o.cur).trim()) : 'USD';
      var dec = o.dec != null ? o.dec : 2;
      var A = o.amounts || {}, d = o.discount || {};
      var goodsC = toCents(A.goods), shipC = toCents(A.shipping);
      var discC = toCents(d.tierAmount) + toCents(d.codeAmount) + toCents(d.thresholdAmount);
      var f = function (c) { return (c / 100).toFixed(dec); };
      var pm = o.payment;
      /* D514：前面的金額欄都是基準幣別；跨幣別訂單另列付款幣別、換匯手續費、粉絲實付，同幣別留空 */
      var num = function (v) { return v ? String(v).replace(/[^\d.]/g, '') : ''; };
      var FX = o.fx;
      /* 訂單日期含時分秒：付款時間與下單同一天時取它的時分，其餘只有日期 */
      var orderAt = pm && String(pm.paidAt).slice(0, 10) === o.date ? pm.paidAt + ':00' : o.date;
      var types = typesOf(o).map(function (t) { return T('csv.type.' + t, t); }).join(' / ');
      var fulfil = fulfilLabel(o);
      var summary = (o.items || []).map(function (it) {
        var nm = it.nameKey ? T(it.nameKey, it.name) : ((it.event ? it.event.name + ' · ' : '') + it.name);
        return nm + ' ×' + it.qty;
      }).join(' / ');
      var voidN = (o.items || []).filter(function (it) { return voidState(it, o) === 'voided'; }).length;
      var sh = o.shipment || {};
      var V = O44 ? PC.view(o) : null, M = O44 && PC.enabled(o) ? PC.money(o) : null;
      var dead = o.pay === 'expired';   /* 已過期：沒有收錢，運費與關稅也寫 0，整列才加得起來 */
      var row = [
        o.id, orderAt, types, o.source === 'ztor' ? T('csv.source.ztor', 'ztor storefront') : (o.source || ''),
        payLabel(o), fulfil,
        cur, f(goodsC), f(discC), f(O44 && dead ? 0 : shipC)].concat(O44 ? [M && M.dutiesC && !dead ? f(M.dutiesC) : ''] : [], [f(o.pay === 'expired' ? 0 : goodsC - discC + shipC + (M ? M.dutiesC : 0)),   /* 逾期未付的訂單買家沒有付錢，買家實付寫 0，整列才加得起來 */
        f(toCents(A.platform)), f(toCents(A.payment))
      ]);
      /* D572：信用卡退單準備金與退款服務費（沒有撤銷時退款服務費留空），淨額跟著扣 */
      var DX = deductOf(o);
      /* D575：撤銷金額與費用退回，有撤銷品項才有值；整列 買家實付−平台費−支付費−撤銷＋退回−準備金−退款服務費＝淨額 */
      row.push(DX.voidC ? f(DX.voidC) : '', DX.voidC ? f(DX.feeBackC || 0) : '');
      row.push(f(DX.reserveC), DX.refundC ? f(DX.refundC) : '');
      if (O44) row.push(M && M.labelC ? f(M.labelC) : '');
      row.push(f(DX.netC - (O44 && !dead ? shipC + (M ? M.labelC : 0) : 0)));
      if (admin) row.push(FX ? FX.currency : '', FX && FX.swap ? num(FX.swap.amount) : '', FX ? num(FX.paid) : '');
      row.push(
        pm ? pm.paidAt : '', pm ? pm.provider : '', pm ? T(METHOD_KEY[pm.method] || '', METHOD_EN[pm.method] || pm.method) : '', pm ? pm.paymentId : '',
        (V ? V.shippedAt : o.shippedAt) || '',
        V ? V.list.filter(function (p) { return p.tracking; }).map(function (p) { return PC.courier(p.courier).name; }).join(' / ') : sh.carrier || '',
        V ? V.list.map(function (p) { return p.tracking; }).filter(Boolean).join(' / ') : sh.tracking || '');
      if (O44) row.push(V ? V.deliveredAt.filter(Boolean).join(' / ') : '');
      row.push(summary, voidN,
        o.buyer ? o.buyer.name : '', o.buyer ? o.buyer.contact : ''
      );
      if (opts.ship) row.push(o.buyer && o.buyer.shipTo ? o.buyer.name : '', '', o.buyer ? (o.buyer.shipTo || '') : '');
      return row;
    });
    return { headers: headers, rows: rows };
  }

  var CANCELLED_BADGE = { key: 'orders.status.cancelled', text: 'Cancelled', cls: 'badge--error' };

  /* ── 撤銷退回原本賣出的那個鎖定（D465 決定 8、補充二，2026-10-21；主規格 §7.14）──────────────
     品項 lockFrom＝賣出時從哪一格賣的：{ kind: 'single' | 'bundle' | 'free', bundleId?, bundleName?, tierId? }。
     returnTarget(item, order) 回撤銷時量要退回哪一格：那個鎖定現在還在（即使被調低過）就退回它；
     它已被刪除或改成不鎖定、或原本就從未鎖定賣出，就退回未鎖定（gone:true 表示原鎖定已不在）。
     原型只示意，不真的改庫存數字（庫存回補由後端執行）。 */
  function returnTarget(item, order) {
    var lf = item && item.lockFrom;
    if (!lf || lf.kind === 'free') return { kind: 'free', gone: false };
    var LS = window.ListingState, ES = window.ztorEvents;
    var evId = (item.event && item.event.id) || (order && order.event && order.event.id) || null;
    var ev = (evId && ES && ES.get) ? ES.get(evId) : null;
    var alive = false;
    if (lf.kind === 'single') {
      if (ev) {
        var tier = (ev.tiers || []).filter(function (t) { return t.id === lf.tierId; })[0];
        alive = !!(tier && ES.tierSingleLock(tier) !== null);
      } else {
        var p = (item.productId && window.ztorGetProduct) ? window.ztorGetProduct(item.productId) : null;
        alive = !!(p && LS && LS.lockOf(p, 'single') !== null);
      }
    } else if (lf.kind === 'bundle') {
      if (ev) {
        var b = (ev.bundles || []).filter(function (x) { return x.id === lf.bundleId; })[0];
        alive = !!(b && Number(b.lockSets) > 0);
      } else {
        var pb = (lf.bundleId && window.ztorGetBundle) ? window.ztorGetBundle(lf.bundleId) : null;
        alive = !!(pb && Number(pb.lockSets) > 0);
      }
    }
    return alive ? { kind: lf.kind, bundleName: lf.bundleName || '', gone: false } : { kind: 'free', gone: true, was: lf.kind };
  }

  window.ztorOrders = {
    list: function () { return allOrders(); },
    get: function (id) {
      var key = normalize(id);
      if (!key) return null;
      for (var i = 0; i < ORDERS.length; i++) if (ORDERS[i].id === key) return ORDERS[i];
      /* D411：門票訂單——先找清單示範，再請 events-store 由編號反查（交易明細每一列都打得開） */
      eventOrders();
      if (evById[key]) return evById[key];
      var hit = window.ztorEvents && window.ztorEvents.findOrder ? window.ztorEvents.findOrder(key) : null;
      if (hit) { evById[key] = ticketOrder(hit.ev, hit.tx); return evById[key]; }
      return null;
    },
    first: function () { return ORDERS[0]; },
    kpi: kpi,
    fulfilBadge: function (v) { return FULFIL_BADGE[v] || null; },
    payBadge: function (v) { return PAY_BADGE[v] || null; },
    cancelledBadge: function () { return CANCELLED_BADGE; },
    unitsOf: unitsOf,
    unitSummary: unitSummary,
    sessionOf: sessionOf,                               /* D471：品項領取單位所屬的核銷場次（訂單詳情寫出在哪一場領） */
    pendingPickupUnits: pendingPickupUnits,             /* D472：換綁核銷場次前確認彈窗的受影響件數 */
    voidState: voidState,
    voidItem: voidItem,
    wholeVoidState: wholeVoidState,                    /* D414：整單撤銷可用條件 */
    voidWholeOrder: voidWholeOrder,
    returnTarget: returnTarget,                        /* D465：撤銷退回原本賣出的那個鎖定 */
    isCancelled: isCancelled,
    platformLines: platformLines,
    deductOf: deductOf,                                 /* D572：信用卡退單準備金、退款服務費與扣完的淨額 */
    toCents: toCents,
    payFee: ticketPayFee,                              /* D418：門票／活動組合包訂單的支付費（活動詳情交易明細共用同一支） */
    typesOf: typesOf,                                   /* D411：訂單類型（product／ticket／bundle） */
    payLabel: payLabel, fulfilLabel: fulfilLabel,        /* D416：匯出與交易明細共用的狀態字樣 */
    exportTable: exportTable,                           /* D416：匯出 CSV 的表頭與列 */
    isAdminView: isAdminView,                           /* D539：換匯手續費、粉絲付款幣別只給 Admin 看 */
    methodKey: function (m) { return METHOD_KEY[m] || null; },
    methodText: function (m) { return METHOD_EN[m] || m || ''; }
  };
})();
