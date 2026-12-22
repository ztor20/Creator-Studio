/* ============================================================
   Ztor — 平台忠誠點數設定的已儲存值（原型的單一來源）
   2026-11-02 建立（UI-CHANGES 四百六十、ASSUMPTIONS UIA-332）。

   平台忠誠點數設定（admin-platform-loyalty.html，規格 5.1.0.8）按「儲存」時把參數寫進
   localStorage 一個鍵；粉絲名冊、粉絲詳情、媒體庫等頁載入時讀這裡，數字就跟著設定走。
   正式環境的值來自 BO Global Setting，原型用瀏覽器本機儲存示範「改了設定、其他頁跟著變」。

   ⚠ 原型示範：存在這台瀏覽器，換瀏覽器或清除網站資料就回到預設。
   清除方法：平台忠誠點數設定 → 修改紀錄分頁底部「還原預設」，
   或在瀏覽器主控台執行 localStorage.removeItem('ztor.loyaltySettings')。

   API（window.ztorLoyalty）：
     get()            → 目前生效的設定（已儲存值蓋在預設值上），欄位見 DEFAULTS
                        （cat 四類整類倍數、win 計算天數、hold 邀請扣回期間：2026-12-21，D595；ben 分級權益：2026-12-22，D599）
     DEFAULTS         → 規格預設值（唯讀）
     raw()            → 已儲存的原始資料 { values, names, switches }
     save(raw)        → 寫入原始資料，廣播 ztor:loyalty-changed
     reset()          → 清除已儲存值，廣播 ztor:loyalty-changed
     tierName(tier)   → 自訂顯示名稱（沒有自訂就回 null；tier＝inner／super／devoted／fan）
     inputKey(label, field) → 平台設定頁輸入框在 values 裡的鍵
     perms.list()     → 有分級設定編輯權限的創作者 [{ seed, since, custom }]（D557，平台忠誠點數設定「創作者權限」分頁管）
     perms.has(id)    → 這位創作者（handle 或 seed）有沒有權限；粉絲管理分級設定、Creator 詳情都讀這一支
     perms.grant(seed) / perms.revoke(seed) → 加入／收回，廣播 ztor:tier-perms-changed

   另外向 js/i18n.js 註冊翻譯掛勾（window.ztorI18nHook）：
     - 分級名稱的 i18n 鍵（fans.tier.*、tier-settings.tier.*…）有自訂名稱就回自訂名稱，
       中英文介面都顯示同一個字（使用者輸入的字不翻譯）。
     - 字串裡的 [[token|預設]] 換成目前設定值，例如「近 [[active|90]] 天」。
   所有讀寫都包 try/catch：讀不到（私密視窗、封鎖儲存）就用預設值。
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'ztor.loyaltySettings';

  /* 規格預設值（5.1.0.8 F9–F11、§7.5）。 */
  var DEFAULTS = Object.freeze({
    KA: 10,                                   /* 舊名：單一基礎比率。2026-12-14 起＝KC.TWD（示範明細照 TWD 入帳），保留給舊程式讀 */
    /* 2026-12-14（採納清單 A3）：逐幣別基礎比率 K_c——每 1 單位該幣別得幾分（再 × γ），不做幣別之間的換算；只有 Admin 能設。
       USD 300 是示意值（需求只給 TWD／HKD／SGD 的例子，UIA-348）。 */
    KC: Object.freeze({ TWD: 10, HKD: 50, SGD: 200, USD: 300 }),
    gamma: Object.freeze({ a3: 1.1, a4: 1.0 }),   /* 活動票券、電子商店商品 */
    pts: Object.freeze({ b1: 150, b4: 5, b5: 10, b3: 400 }),   /* 共創投票、按讚、收藏、邀請追蹤 */
    /* D569（2026-12-17）：按讚、收藏各自一個上限（滾動視窗內最多幾點），預設各 750（暫定，Admin 可改）；舊值：兩者合計 1,500。 */
    cap: Object.freeze({ b4: 750, b5: 750, b3: 4000 }),
    /* D595（2026-12-21）：四類行為的整類倍數全域預設（藝人憑權限覆寫）、互動與推薦的計算天數、邀請朋友的扣回期間 */
    cat: Object.freeze({ buy: 1, check: 1, int: 1, ref: 1 }),
    win: Object.freeze({ b4: 90, b5: 90, b3: 90 }),
    hold: Object.freeze({ b3: 14 }),
    topPct: Object.freeze([1, 10, 30]),       /* 核心圈／超級粉絲／上榜粉絲（累積） */
    /* D599（2026-12-22）：分級權益的全域預設（Admin 在平台忠誠點數設定「分級」分頁設，創作者憑權限覆寫）。
       數值類 null＝這一級沒有；開關類 true／false。示範值沿用粉絲管理分級設定原本寫死的那份。 */
    ben: Object.freeze({
      early:      Object.freeze({ inner: 7,    super: 3,     devoted: 1,     fan: null }),
      discount:   Object.freeze({ inner: 20,   super: 10,    devoted: 5,     fan: null }),
      auction:    Object.freeze({ inner: true, super: false, devoted: false, fan: false }),
      vipshop:    Object.freeze({ inner: true, super: true,  devoted: false, fan: false }),
      vault:      Object.freeze({ inner: true, super: true,  devoted: false, fan: false }),
      bdayvoice:  Object.freeze({ inner: true, super: true,  devoted: false, fan: false }),
      bdayvideo:  Object.freeze({ inner: true, super: false, devoted: false, fan: false }),
      demos:      Object.freeze({ inner: true, super: true,  devoted: false, fan: false }),
      bts:        Object.freeze({ inner: true, super: true,  devoted: false, fan: false }),
      livestream: Object.freeze({ inner: true, super: false, devoted: false, fan: false })
    }),
    BEN_VALUE: Object.freeze(['early', 'discount']),   /* 數值類權益（其餘是開關） */
    sFloor: 500,                              /* 全域最低忠誠點數 */
    grace: 14,                                /* 降級緩衝天數 */
    dormancy: 90,                             /* 多久沒有行為就往下掉一階（最終版 S132，流失風險小字的 M） */
    activeDays: 90,                           /* 活躍視窗（活躍粉絲收入同視窗） */
    riskDays: 30,                             /* 流失風險視窗 */
    recentDays: 7                             /* 入帳視窗：「近 N 天入帳 +X」 */
  });

  /* 平台設定頁輸入框（data-ploy-label｜data-ploy-field）→ get() 欄位 */
  function inputKey(label, field) { return String(label || '') + '|' + String(field || ''); }
  var MAP = [
    ['KC.TWD',     inputKey('ploy.kc.title', 'ploy.kc.twd')],
    ['KC.HKD',     inputKey('ploy.kc.title', 'ploy.kc.hkd')],
    ['KC.SGD',     inputKey('ploy.kc.title', 'ploy.kc.sgd')],
    ['KC.USD',     inputKey('ploy.kc.title', 'ploy.kc.usd')],
    ['gamma.a3',   inputKey('ploy.ev.a3', 'ploy.ev.col.points')],
    ['gamma.a4',   inputKey('ploy.ev.a4', 'ploy.ev.col.points')],
    ['pts.b1',     inputKey('ploy.ev.b1', 'ploy.ev.col.points')],
    ['pts.b4',     inputKey('ploy.ev.b4', 'ploy.ev.col.points')],
    ['pts.b5',     inputKey('ploy.ev.b5', 'ploy.ev.col.points')],
    ['pts.b3',     inputKey('ploy.ev.b3', 'ploy.ev.col.points')],
    ['cap.b4',     inputKey('ploy.ev.b4', 'ploy.ev.cap-max')],
    ['cap.b5',     inputKey('ploy.ev.b5', 'ploy.ev.cap-max')],
    ['cap.b3',     inputKey('ploy.ev.b3', 'ploy.ev.cap-max')],
    ['win.b4',     inputKey('ploy.ev.b4', 'ploy.ev.cap-window')],
    ['win.b5',     inputKey('ploy.ev.b5', 'ploy.ev.cap-window')],
    ['win.b3',     inputKey('ploy.ev.b3', 'ploy.ev.cap-window')],
    ['hold.b3',    inputKey('ploy.ev.b3', 'ploy.b3.hold-field')],
    ['cat.buy',    inputKey('ploy.ev.cat.buy', 'ploy.ev.cat-mult')],
    ['cat.check',  inputKey('ploy.ev.cat.check', 'ploy.ev.cat-mult')],
    ['cat.int',    inputKey('ploy.ev.cat.int', 'ploy.ev.cat-mult')],
    ['cat.ref',    inputKey('ploy.ev.cat.ref', 'ploy.ev.cat-mult')],
    ['topPct.0',   inputKey('fans.tier.inner', 'ploy.tier.col.top')],
    ['topPct.1',   inputKey('fans.tier.super', 'ploy.tier.col.top')],
    ['topPct.2',   inputKey('fans.tier.devoted', 'ploy.tier.col.top')],
    ['ben.early.inner',      inputKey('ben.item.early', 'fans.tier.inner')],
    ['ben.early.super',      inputKey('ben.item.early', 'fans.tier.super')],
    ['ben.early.devoted',    inputKey('ben.item.early', 'fans.tier.devoted')],
    ['ben.discount.inner',   inputKey('ben.item.discount', 'fans.tier.inner')],
    ['ben.discount.super',   inputKey('ben.item.discount', 'fans.tier.super')],
    ['ben.discount.devoted', inputKey('ben.item.discount', 'fans.tier.devoted')],
    ['sFloor',     inputKey('ploy.tier.floor')],
    ['grace',      inputKey('ploy.decay.grace')],
    ['dormancy',   inputKey('ploy.decay.active')],
    ['activeDays', inputKey('ploy.kpi.active')],
    ['riskDays',   inputKey('ploy.kpi.risk')],
    ['recentDays', inputKey('ploy.kpi.recent')]
  ];

  function readRaw() {
    try {
      var s = localStorage.getItem(KEY);
      if (!s) return { values: {}, names: {}, switches: {} };
      var o = JSON.parse(s) || {};
      return { values: o.values || {}, names: o.names || {}, switches: o.switches || {} };
    } catch (e) { return { values: {}, names: {}, switches: {} }; }
  }

  function num(v, fb) { var n = Number(v); return (v === '' || v == null || !isFinite(n)) ? fb : n; }

  function get() {
    var r = readRaw(), v = r.values;
    var out = {
      KA: DEFAULTS.KA,
      KC: { TWD: DEFAULTS.KC.TWD, HKD: DEFAULTS.KC.HKD, SGD: DEFAULTS.KC.SGD, USD: DEFAULTS.KC.USD },
      gamma: { a3: DEFAULTS.gamma.a3, a4: DEFAULTS.gamma.a4 },
      pts: { b1: DEFAULTS.pts.b1, b4: DEFAULTS.pts.b4, b5: DEFAULTS.pts.b5, b3: DEFAULTS.pts.b3 },
      cap: { b4: DEFAULTS.cap.b4, b5: DEFAULTS.cap.b5, b3: DEFAULTS.cap.b3 },
      cat: Object.assign({}, DEFAULTS.cat), win: Object.assign({}, DEFAULTS.win), hold: Object.assign({}, DEFAULTS.hold),
      topPct: DEFAULTS.topPct.slice(),
      ben: (function () { var o = {}; Object.keys(DEFAULTS.ben).forEach(function (k) { o[k] = Object.assign({}, DEFAULTS.ben[k]); }); return o; })(),
      sFloor: DEFAULTS.sFloor, grace: DEFAULTS.grace, dormancy: DEFAULTS.dormancy,
      activeDays: DEFAULTS.activeDays, riskDays: DEFAULTS.riskDays, recentDays: DEFAULTS.recentDays,
      names: {}, switches: {}
    };
    MAP.forEach(function (m) {
      if (!(m[1] in v)) return;
      var path = m[0].split('.');
      if (path.length === 1) out[path[0]] = num(v[m[1]], out[path[0]]);
      else if (path.length === 3) { var n3 = num(v[m[1]], out[path[0]][path[1]][path[2]]); out[path[0]][path[1]][path[2]] = n3 > 0 ? n3 : null; }   /* 權益數值 0＝這一級沒有 */
      else out[path[0]][path[1]] = num(v[m[1]], out[path[0]][path[1]]);
    });
    ['inner', 'super', 'devoted', 'fan'].forEach(function (k) {
      var n = r.names[k];
      if (typeof n === 'string' && n.trim()) out.names[k] = n.trim();
    });
    Object.keys(r.switches).forEach(function (k) {
      out.switches[k] = !!r.switches[k];
      var b = k.split('.');   /* 權益開關存成 ben.<權益>.<分級> */
      if (b[0] === 'ben' && out.ben[b[1]] && b[2] in out.ben[b[1]]) out.ben[b[1]][b[2]] = !!r.switches[k];
    });
    out.KA = out.KC.TWD;
    return out;
  }

  function broadcast() {
    try { document.dispatchEvent(new CustomEvent('ztor:loyalty-changed')); } catch (e) { /* ignore */ }
  }
  function save(raw) {
    try { localStorage.setItem(KEY, JSON.stringify({ values: raw.values || {}, names: raw.names || {}, switches: raw.switches || {} })); }
    catch (e) { /* 寫不進去就只在這次載入有效 */ }
    broadcast();
  }
  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    broadcast();
  }
  function tierName(tier) { var n = get().names[tier]; return n || null; }

  /* ── 給 js/i18n.js 的翻譯掛勾 ── */
  var NAME_KEYS = {
    'fans.tier.inner': 'inner', 'tier-settings.tier.inner': 'inner', 'fan-detail.tier.inner': 'inner', 'fg.tier.inner': 'inner',
    'dash.fans.tier.inner': 'inner', 'msg.to.inner.tag': 'inner',
    'fans.tier.super': 'super', 'tier-settings.tier.superfan': 'super', 'fg.tier.super': 'super',
    'dash.fans.tier.super': 'super', 'msg.to.super.tag': 'super',
    'fans.tier.devoted': 'devoted', 'tier-settings.tier.devoted': 'devoted', 'fg.tier.ranked': 'devoted',
    'dash.fans.tier.devoted': 'devoted', 'msg.to.devoted.tag': 'devoted',
    'fans.tier.fan': 'fan', 'tier-settings.tier.fan': 'fan', 'fg.tier.fan': 'fan', 'dash.fans.tier.fan': 'fan'
  };
  var cache = null;
  function cur() { if (!cache) cache = get(); return cache; }
  document.addEventListener('ztor:loyalty-changed', function () { cache = null; });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { cache = null; broadcast(); } });

  /* 粉絲管理的分級設定可能有創作者自訂的前 % 名與門檻：頁面把目前生效的值放在 window.ztorTierLocal（{ topPct, sFloor }），
     說明文字裡的數字優先跟著它，沒有就用平台值（D599）。 */
  var POOL = 1283;   /* 說明泡泡「前 % 名」範例的進排名人數 */
  function cut(p, i) { var c = Math.round(POOL * p / 100); return i === 0 ? Math.max(1, c) : c; }
  function token(k) {
    var s = cur(), loc = window.ztorTierLocal || {};
    var top = loc.topPct || s.topPct, floor = loc.sFloor != null ? loc.sFloor : s.sFloor;
    var c = [cut(top[0], 0), cut(top[1], 1), cut(top[2], 2)];
    switch (k) {
      case 'floor': return floor.toLocaleString('en-US');
      case 'p1': return String(top[0]);
      case 'p2': return String(top[1]);
      case 'p3': return String(top[2]);
      case 'c1': case 'c2': case 'c3': return c[+k.slice(1) - 1].toLocaleString('en-US');
      case 'n1': return c[0].toLocaleString('en-US');
      case 'n2': return Math.max(0, c[1] - c[0]).toLocaleString('en-US');
      case 'n3': return Math.max(0, c[2] - c[1]).toLocaleString('en-US');
      case 'nrest': return Math.max(0, POOL - c[2]).toLocaleString('en-US');
      case 'egpts': return Math.round(floor * 0.24).toLocaleString('en-US');   /* 「為什麼還要有點數下限」範例：低於門檻的點數 */
      case 'active': return String(s.activeDays);
      case 'risk': return String(s.riskDays);
      case 'recent': return String(s.recentDays);
      case 'dormancy': return String(s.dormancy);
      case 'tier.inner': case 'tier.super': case 'tier.devoted': case 'tier.fan':
        return s.names[k.slice(5)] || null;   /* 沒有自訂名稱：用字串裡寫的預設名 */
      default: return null;
    }
  }
  window.ztorI18nHook = {
    name: function (key) { var t = NAME_KEYS[key]; return t ? (cur().names[t] || null) : null; },
    token: token
  };

  /* ── 分級設定編輯權限（D557，2026-12-14）────────────────────────────
     單一來源：Admin 在平台忠誠點數設定的「創作者權限」分頁加入／收回（規格 5.1.0.8 F12）；
     粉絲管理的分級設定照它決定能不能改，Creator 詳情只唯讀顯示。取代 js/sidebar.js 名冊上的 tierEdit 旗標。
     以 seed（名冊的固定識別，改店鋪網址也不變）記。custom＝已自訂幾個值：原型不存創作者的覆寫，
     示範值寫死在預設清單（周湯豪 2 個），新加入的人從 0 起算（ASSUMPTIONS UIA-351）。 */
  var PERM_KEY = 'ztor.tierPerms';
  var PERM_DEFAULT = [{ seed: 'nick', since: '2026-12-01', custom: 2 }];
  function permList() {
    try {
      var s = localStorage.getItem(PERM_KEY);
      if (s) { var a = JSON.parse(s); if (Array.isArray(a)) return a; }
    } catch (e) { /* 讀不到就用預設 */ }
    return PERM_DEFAULT.map(function (p) { return { seed: p.seed, since: p.since, custom: p.custom }; });
  }
  function permWrite(a) {
    try { localStorage.setItem(PERM_KEY, JSON.stringify(a)); } catch (e) { /* 只在這次載入有效 */ }
    try { document.dispatchEvent(new CustomEvent('ztor:tier-perms-changed')); } catch (e) { /* ignore */ }
  }
  function seedOf(id) {
    var list = (window.ztorCreator && window.ztorCreator.list) || [];
    for (var i = 0; i < list.length; i++) if (list[i].handle === id || list[i].seed === id) return list[i].seed || list[i].handle;
    return id;
  }
  function permHas(id) {
    if (!id) return false;
    var seed = seedOf(id);
    return permList().some(function (p) { return p.seed === seed; });
  }
  function permGrant(seed, since) {
    var a = permList();
    if (a.some(function (p) { return p.seed === seed; })) return;
    a.push({ seed: seed, since: since, custom: 0 });
    permWrite(a);
  }
  function permRevoke(seed) {
    permWrite(permList().filter(function (p) { return p.seed !== seed; }));
  }
  function permReset() {
    try { localStorage.removeItem(PERM_KEY); } catch (e) { /* ignore */ }
  }

  window.ztorLoyalty = {
    KEY: KEY,
    DEFAULTS: DEFAULTS,
    get: get,
    raw: readRaw,
    save: save,
    reset: reset,
    tierName: tierName,
    inputKey: inputKey,
    perms: { list: permList, has: permHas, grant: permGrant, revoke: permRevoke, reset: permReset, KEY: PERM_KEY }
  };
})();
