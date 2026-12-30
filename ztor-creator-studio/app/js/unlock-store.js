/* ============================================================
   UnlockStore — 限庫房解鎖購買（Unlock to buy，S163，D630）的共用資料層（2026-12-29，第 1 批）

   記三件事，商品、組合包、門票、媒體庫各頁共用：
     1. 哪些商品打開了「限庫房解鎖購買」（鎖定商品）
     2. 每座庫房的商品獎勵放了哪些鎖定商品（規格：放在哪些庫房記在庫房的內容物，不在商品上另存一份）
     3. 庫房的名稱、狀態與開始／結束時間的鏡像（商品頁要列出「放在哪些庫房」，但商品頁不載 vault-store.js）。
        媒體庫頁（js/media-vault.js）載入時以這份為準：已刪除的庫房拿掉、狀態與時間抄過去；之後每次改動寫回（第 2 批）。

   引用鍵（key）——id 跨活動會重複，所以門票與活動組合包帶活動 id：
     'p:<productId>'            一般商品（js/products-store.js）
     'b:<bundleId>'             電子商店組合包（products-store.js BUNDLE_SEED）
     'et:<eventId>:<tierId>'    門票（js/events-store.js tiers[]）
     'eb:<eventId>:<bundleId>'  活動頁的票務組合包（events-store.js bundles[]）

   讀：
     isLocked(key)          → boolean（功能 S163 不在目前版本時一律 false）
     vaultsOf(key)          → [vault…] 放有它的每一座庫房，含草稿與已下架；已刪除的不列（需求 一.4、五.3）
     liveVaultsOf(key)      → 其中上架中的庫房；時間到了自動上架與下架（D638），讀之前先結算
     hiddenFromAll(key)     → 鎖定、但不在任何已上架庫房 → 粉絲看不到（需求 三.4）
     vaultName(vault)       → 目前語言的庫房名稱
     vaultHref(vault)       → 'media-vault.html?vault=<id>'
     vaults()               → 庫房目錄（鏡像）
     rewardsOf(vaultId)     → [key…]
     on()                   → S163 是否在目前版本
   寫（商品端用 setLocked；其餘由媒體庫頁寫）：
     setLocked(key, on)     → 只寫值，不做檢查；擋關閉／擋改鎖定由各頁先問 vaultsOf 與組合包關係
     addReward(vaultId, key) / removeReward(vaultId, key)
     setVaultMeta(vaultId, { name:{en,zh}, status:'draft'|'listed'|'unlisted', startAt, endAt, media })   新庫房第一次寫入就建立
     removeVault(vaultId)   → 刪除庫房：獎勵一併失效、不再列出（需求 四.4）
     forget()               → 回到示範資料（cheat code Reset 會呼叫）
   事件：每次寫入後在 document 發 'unlock:changed'，detail＝{ key | vaultId }。

   保存：sessionStorage 'ztor.unlock.session'（同 ProductsStore 的工作階段覆蓋，換頁保留、關分頁回到示範資料）。
   示範資料依資料人格（localStorage 'ztor.persona'）分兩套；庫房 id 與名稱對齊 js/vault-store.js 的 VAULTS。
   ============================================================ */
(function () {
  'use strict';
  var SESSION_KEY = 'ztor.unlock.session';
  var PERSONA = (function () {
    try { return localStorage.getItem('ztor.persona') === 'nick' ? 'nick' : 'default'; } catch (e) { return 'default'; }
  })();

  /* 庫房目錄鏡像：id、名稱、狀態對齊 vault-store.js（onset 的名稱依人格不同）。startAt／endAt 是 D638 的開始與結束時間
     （datetime-local 字串，UTC+8），媒體庫頁改了庫房就呼叫 setVaultMeta 寫回這裡（第 2 批）。
     示範時間以「今天」推算（rel）：東岸巡迴二十天後自動下架、片場草稿排了九天後自動上架、
     簽名會（已下架）保留的結束時間三天前就過了（重新上架前要先改或清除，D638）。 */
  function rel(days, hh, mm) {
    var d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0);
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  var VAULTS = [
    { id: 'demos',      status: 'listed',   name: { en: 'Unreleased demos & stems', zh: '未發行 Demo 與分軌' } },
    { id: 'backstage',  status: 'listed',   endAt: rel(20, 23, 59), name: { en: 'East-coast tour · backstage', zh: '東岸巡迴 · 幕後' } },
    { id: 'onset',      status: 'draft',    startAt: rel(9, 20, 0), name: PERSONA === 'nick'
        ? { en: 'On set · Too Handsome to Stay (MV)', zh: '《帥到分手》MV 拍攝現場' }
        : { en: 'On set · Moonlight Over Sham Shui Po', zh: '《深水埗的月光》片場' } },
    { id: 'signing',    status: 'unlisted', endAt: rel(-3, 23, 59), name: { en: 'Signing session · Taipei', zh: '簽名會現場 · 台北' } },
    { id: 'voicenotes', status: 'listed',   name: { en: 'Inner Circle voice notes', zh: '核心圈語音信' } },
    { id: 'open',       status: 'listed',   name: { en: 'Open reel', zh: '公開花絮' } }
  ];

  /* 示範資料（三種情況都看得到）：
     A 鎖定、在已上架庫房裡（另有一座草稿）→ 列出庫房、不能關閉
     B 鎖定、只在已下架庫房 → 「目前對所有粉絲隱藏」＋不能關閉
     C 鎖定、不在任何庫房 → 「目前對所有粉絲隱藏」、可以關閉
     組合包：鎖定、在已上架庫房、含鎖定成員 C → 關閉時兩個理由一起列出
     門票：台北場 Seated 鎖定、在公開花絮；不在任何組合包的允許清單裡 */
  var SEED = {
    'default': {
      /* 2026-12-30：加上清單前段的原聲黑膠（同時設限粉絲分級購買，示範兩個條件都要符合）；它也在簽名會限定組裡，所以那組一起鎖 */
      locked: ['p:acetate', 'p:tote', 'p:album', 'p:poster', 'p:coaster', 'b:vinyl-poster-set', 'b:signing-set', 'b:internal-test-set', 'et:realive-asia-taipei:tier-seat'],
      rewards: {
        backstage: ['p:acetate', 'p:tote', 'b:signing-set'], onset: ['p:tote', 'b:internal-test-set'], signing: ['p:album'],
        voicenotes: ['b:vinyl-poster-set'], open: ['et:realive-asia-taipei:tier-seat']
      }
    },
    nick: {
      /* nick 的電子商店列是 wy-* 實體商品；不在任何組合包裡的只有 wy-24ce-mesh（同時是隱藏商品，示範「隱藏＋鎖」） */
      locked: ['p:wy-24ce-mesh', 'p:nick-album', 'p:wy-24ce-sock', 'b:nick-fanbook-set', 'et:realive-asia-taipei:tier-seat'],
      rewards: {
        backstage: ['p:wy-24ce-mesh'], onset: ['p:wy-24ce-mesh'], signing: ['p:nick-album'],
        voicenotes: ['b:nick-fanbook-set'], open: ['et:realive-asia-taipei:tier-seat']
      }
    }
  };

  function read() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; } }
  function write(s) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {} }
  function seedState() {
    var sd = SEED[PERSONA] || SEED['default'];
    var locked = {};
    sd.locked.forEach(function (k) { locked[k] = true; });
    var rewards = {};
    Object.keys(sd.rewards).forEach(function (v) { rewards[v] = sd.rewards[v].slice(); });
    var vaults = {};
    VAULTS.forEach(function (v) { vaults[v.id] = { id: v.id, status: v.status, name: v.name, startAt: v.startAt || null, endAt: v.endAt || null }; });
    return { schema: SCHEMA, persona: PERSONA, locked: locked, rewards: rewards, vaults: vaults, order: VAULTS.map(function (v) { return v.id; }) };
  }
  /* schema 2（第 2 批）：多了示範的開始與結束時間；第 1 批留下的工作階段資料沒有時間，換成新的示範資料；schema 3（D634）：示範資料加了原聲黑膠與簽名會限定組；schema 4（D638）：未發行 Demo 拿掉開始時間 */
  var SCHEMA = 5;   /* 5（D639）：加上杯墊（coaster）——已下架的「後台茶水組」沒設這個條件，示範重新上架被擋下；已下架、零成交的「內部測試組」放在草稿庫房裡，示範刪除被擋下 */
  var S = read();
  if (!S || S.persona !== PERSONA || S.schema !== SCHEMA) { S = seedState(); }

  function emit(detail) {
    try { document.dispatchEvent(new CustomEvent('unlock:changed', { detail: detail || {} })); } catch (e) {}
  }
  function save(detail) { write(S); emit(detail); }

  function on() {
    var d = window.ztorDevState;
    return !(d && d.featOn) || d.featOn('S163');
  }
  function lang() {
    var l = (document.documentElement.lang || '').toLowerCase();
    return l.indexOf('zh') === 0 ? 'zh' : 'en';
  }
  function now() { return new Date(); }
  /* 時間到了自動上架與下架（D638）；開始與結束時間（S165）不在目前版本時不生效。讀庫房前都先過一次。 */
  function settle() {
    var d = window.ztorDevState;
    if (d && d.featOn && !d.featOn('S165')) return;
    var t = now(), changed = false;
    S.order.forEach(function (id) {
      var v = S.vaults[id];
      if (!v) return;
      if (v.status !== 'listed' && v.startAt && new Date(v.startAt) <= t) {
        /* 一件內容都沒有就不上架、排程失效、狀態不變（D641）；media＝媒體件數，媒體庫頁寫回，沒寫過（undefined）當作有內容 */
        if (v.media !== 0 || (S.rewards[id] || []).length) v.status = 'listed';
        v.startAt = null; changed = true;
      }
      if (v.status === 'listed' && v.endAt && new Date(v.endAt) <= t) { v.status = 'unlisted'; v.startAt = null; changed = true; }
    });
    if (changed) write(S);
  }
  function isLive(v) { return !!v && v.status === 'listed'; }
  function vaults() { settle(); return S.order.map(function (id) { return S.vaults[id]; }).filter(Boolean); }
  function vaultsOf(key) {
    return vaults().filter(function (v) { return (S.rewards[v.id] || []).indexOf(key) >= 0; });
  }

  window.UnlockStore = {
    on: on,
    keyOf: {
      product: function (id) { return 'p:' + id; },
      bundle: function (id) { return 'b:' + id; },
      ticket: function (eventId, tierId) { return 'et:' + eventId + ':' + tierId; },
      eventBundle: function (eventId, bundleId) { return 'eb:' + eventId + ':' + bundleId; }
    },
    isLocked: function (key) { return on() && !!S.locked[key]; },
    seedLocked: function (key) { return (SEED[PERSONA] || SEED['default']).locked.indexOf(key) >= 0; },   /* 示範資料一開始就鎖定的（項目方案種子避開它們） */
    setLocked: function (key, v) {
      if (v) S.locked[key] = true; else delete S.locked[key];
      save({ key: key });
    },
    vaults: vaults,
    vaultById: function (id) { settle(); return S.vaults[id] || null; },
    vaultsOf: function (key) { return on() ? vaultsOf(key) : []; },
    liveVaultsOf: function (key) { return on() ? vaultsOf(key).filter(isLive) : []; },
    hiddenFromAll: function (key) { return on() && !!S.locked[key] && !vaultsOf(key).some(isLive); },
    isLiveVault: isLive,
    vaultName: function (v) { return v && v.name ? (v.name[lang()] || v.name.en || v.id) : ''; },
    vaultHref: function (v) { return 'media-vault.html?vault=' + encodeURIComponent(v && v.id ? v.id : v); },
    rewardsOf: function (vaultId) { return (S.rewards[vaultId] || []).slice(); },
    addReward: function (vaultId, key) {
      var list = S.rewards[vaultId] || (S.rewards[vaultId] = []);
      if (list.indexOf(key) < 0) list.push(key);
      save({ vaultId: vaultId, key: key });
    },
    removeReward: function (vaultId, key) {
      var list = S.rewards[vaultId] || [];
      var i = list.indexOf(key);
      if (i >= 0) list.splice(i, 1);
      save({ vaultId: vaultId, key: key });
    },
    setVaultMeta: function (vaultId, meta) {
      var v = S.vaults[vaultId];
      if (!v) { v = S.vaults[vaultId] = { id: vaultId, status: 'draft', name: { en: vaultId, zh: vaultId }, startAt: null, endAt: null }; S.order.push(vaultId); }
      Object.keys(meta || {}).forEach(function (k) { v[k] = meta[k]; });
      save({ vaultId: vaultId });
    },
    removeVault: function (vaultId) {
      delete S.vaults[vaultId];
      delete S.rewards[vaultId];
      S.order = S.order.filter(function (id) { return id !== vaultId; });
      save({ vaultId: vaultId });
    },
    forget: function () {
      try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
      S = seedState();
      emit({});
    }
  };
})();
