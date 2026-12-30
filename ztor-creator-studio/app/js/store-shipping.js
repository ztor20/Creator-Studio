/* ============================================================
   store-shipping.js · 商店的寄送設定與商品的寄送資料（資料與規則，無畫面）
   規格 5.1.5.5 F5（D581）、5.1.5.2 F15／F16／F4（D582）。功能標記 O44；版本不含 O44 時各頁照舊。
   ------------------------------------------------------------
   消費頁：store-settings.html（編輯）、create-product.html／product-detail.html（partials/product-shipping.js）、
   create-bundle.html／bundle-detail.html（分包提示）、orders.html（出貨地址篩選、逾期）。
   原型無後端：商店設定存 localStorage（依人格分開），改了在 window 發 'storeshipping:changed'；
   商品的寄送資料寫在商品記錄的 shipping 欄，沒寫就用下面的示範值。

   一筆地址：{ id, name 或 nameKey, contact, phone, cc, addr1, addr2, city, state, zip }
   一份設定：{ addresses:[…], defaultId, countries:['TW',…], prep:3, freeOn:true, free:'1500' }   freeOn＝免運開關（D628）；關掉時 free 照留
   商品寄送資料：{ from, kg, dim:[長,寬,高], perVariant, category, origin, desc, value（null＝跟售價）, hs, countries（null＝商店全部） }
   ============================================================ */
(function () {
  'use strict';
  var EVT = 'storeshipping:changed', FEAT = 'O44';
  var MAX = 5;
  /* 物流服務的硬限制（D581）；name 的上限規格待確認，暫用 30（ASSUMPTIONS UIA-366） */
  var LIMIT = { name: 30, contact: 22, phone: 20, addr1: 35, addr2: 35, city: 35, state: 35, zip: 10 };
  /* Ztor 開放的寄送國家＝可建地址的國家（規格建議值，待確認） */
  var OPEN = ['HK', 'TW', 'SG', 'MY'];
  /* 依國家增減的欄位：香港沒有郵遞區號、馬來西亞需要州、新加坡只有郵遞區號 */
  var FIELDS = { HK: ['city'], TW: ['city', 'zip'], SG: ['zip'], MY: ['city', 'state', 'zip'] };
  /* 還沒有物流商能收件的國家（示範：只有馬來西亞；台灣在示範訂單裡已能出貨） */
  var NO_COURIER = { MY: true };
  var ORIGINS = ['TW', 'HK', 'CN', 'JP', 'KR', 'SG', 'MY', 'TH', 'VN', 'ID', 'IN', 'US', 'GB', 'DE', 'FR', 'IT'];

  var SEED = {
    addresses: [
      { id: 'tpe', nameKey: 'od.pc.origin.tpe', contact: 'Lin Yu-chen', phone: '+886 2 2555 0142', cc: 'TW', addr1: '2F, No. 18, Ln 60, Xingshan Rd', addr2: '', city: 'Neihu Dist., Taipei', state: '', zip: '114' },
      { id: 'hkg', nameKey: 'od.pc.origin.hkg', contact: 'Chan Ka-ho', phone: '+852 2555 0186', cc: 'HK', addr1: 'Unit 7, 11/F, 28 Kwai Cheong Rd', addr2: '', city: 'Kwai Chung', state: '', zip: '' }
    ],
    defaultId: 'tpe', countries: ['HK', 'TW', 'SG', 'MY'], prep: 3, freeOn: true, free: '50'
  };
  /* 商品示範值：沒列到的用 FALLBACK。徽章、海報、黑膠與低筒球鞋放香港倉庫，用來示範一個組合包分成兩個包裹 */
  var FALLBACK = { from: 'tpe', kg: 0.3, dim: [25, 20, 4], origin: 'TW', desc: 'Printed merchandise' };
  var GOODS = {
    zine:    { kg: 0.25, dim: [24, 18, 1], desc: 'Printed photo booklet' },
    tee:     { kg: 0.22, dim: [30, 24, 2], desc: 'Cotton T-shirt' },
    hoodie:  { kg: 0.7, dim: [36, 30, 6], desc: 'Cotton hooded sweatshirt' },
    acetate: { kg: 0.35, dim: [32, 32, 1], origin: 'JP', desc: 'Vinyl record' },
    pin:     { from: 'hkg', kg: 0.03, dim: [8, 6, 2], origin: 'CN', desc: 'Metal enamel pin' },
    poster:  { from: 'hkg', kg: 0.2, dim: [62, 8, 8], origin: 'HK', desc: 'Printed paper poster' },
    cap:     { kg: 0.12, dim: [26, 20, 10], origin: 'CN', desc: 'Cotton cap' },
    shoes:   { kg: 1.1, dim: [33, 21, 12], origin: 'CN', desc: 'Canvas shoes' },
    'nick-vinyl': { from: 'hkg', kg: 0.35, dim: [32, 32, 1], origin: 'JP', desc: 'Vinyl record' },
    'wy-bundle-lowtop-sneakers': { from: 'hkg', kg: 1.1, dim: [33, 21, 12], origin: 'CN', desc: 'Canvas shoes' },
    sticker: { kg: 0.05, dim: [16, 11, 1], desc: 'Paper stickers' }
  };

  function on() {
    var d = window.ztorDevState;
    return !d || !d.featInVersion || d.featInVersion(FEAT);
  }
  function persona() {
    try { if (typeof window.ztorPersonaId === 'function') return window.ztorPersonaId(); } catch (e) {}
    return 'default';
  }
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  function read() {
    try {
      var o = JSON.parse(localStorage.getItem('ztor.storeShipping.' + persona()));
      if (o && Array.isArray(o.addresses) && Array.isArray(o.countries)) {
        if (o.freeOn == null) o.freeOn = Number(o.free) > 0;   /* D628 以前存的沒有開關：有門檻＝開 */
        return o;
      }
    } catch (e) {}
    var d = clone(SEED); if (persona() === 'nick') d.free = '1500';   /* 免運門檻用商店幣別：nick 是 TWD，其他是 USD */
    return d;
  }
  function write(s) {
    try { localStorage.setItem('ztor.storeShipping.' + persona(), JSON.stringify(s)); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent(EVT)); } catch (e) {}
    return s;
  }
  /* 別的瀏覽器分頁改了商店設定，這一頁也跟著重畫 */
  window.addEventListener('storage', function (e) {
    if (e.key === 'ztor.storeShipping.' + persona()) try { window.dispatchEvent(new CustomEvent(EVT)); } catch (x) {}
  });
  function set(patch) { return write(Object.assign(read(), patch)); }

  var trim = function (v) { return String(v == null ? '' : v).trim(); };
  function required(cc) { return ['name', 'contact', 'phone', 'cc', 'addr1'].concat(FIELDS[cc] || FIELDS.TW); }
  /* 回傳沒填好的欄位名；示範地址的名稱走 nameKey */
  function missing(a) {
    if (!a) return ['cc'];
    return required(a.cc).filter(function (k) { return !(k === 'name' ? trim(a.name) || a.nameKey : trim(a[k])); });
  }
  function get(id) { return read().addresses.filter(function (a) { return a.id === id; })[0] || null; }
  function lang() { return String(document.documentElement.lang || 'en').indexOf('zh') === 0 ? 'zh' : 'en'; }
  var ZH = { TW: '台灣', HK: '香港', CN: '中國' };   /* 瀏覽器內建名稱會寫成「中國香港特別行政區」這類長名 */
  var EN = { HK: 'Hong Kong', CN: 'China' };
  function country(cc) {
    if (!cc) return '';
    var short = (lang() === 'zh' ? ZH : EN)[cc];
    if (short) return short;
    try { return new Intl.DisplayNames([lang() === 'zh' ? 'zh-Hant' : 'en'], { type: 'region' }).of(cc); } catch (e) { return cc; }
  }
  function nameOf(a) { return !a ? '' : (a.name || (a.nameKey && window.i18nT && window.i18nT(a.nameKey)) || a.id); }
  function line(a) {
    return [a.addr1, a.addr2, a.city, a.state].filter(Boolean).join(', ') + (a.zip ? ' ' + a.zip : '');
  }

  function save(a, asDefault) {
    var s = read(), i = s.addresses.map(function (x) { return x.id; }).indexOf(a.id);
    if (i < 0) {
      if (s.addresses.length >= MAX) return null;
      a.id = a.id || 'addr-' + Date.now().toString(36);
      s.addresses.push(a);
    } else s.addresses[i] = a;
    if (asDefault || !s.defaultId) s.defaultId = a.id;
    write(s);
    return a;
  }

  /* 商品的寄送資料：記錄上寫過的優先，其次示範值 */
  function productIsShip(p) {
    if (!p || p.cat !== 'physical') return false;
    return window.ztorDelivery ? window.ztorDelivery.of(p).ship : true;
  }
  function ofProduct(p, id) {
    var s = read(), g = Object.assign({}, FALLBACK, GOODS[id || (p && p.id)] || {}, (p && p.shipping) || {});
    if (!get(g.from)) g.from = s.defaultId || '';
    return Object.assign({ perVariant: false, category: '', value: null, hs: '', countries: null }, clone(g));
  }
  function blank() {
    return { from: read().defaultId || '', kg: '', dim: ['', '', ''], perVariant: false, category: '', origin: '', desc: '', value: null, hs: '', countries: null };
  }
  function shipsTo(d) {
    var store = read().countries;
    return d.countries ? d.countries.filter(function (c) { return store.indexOf(c) >= 0; }) : store.slice();
  }
  function needCustoms(d) {
    var a = get(d.from);
    return !!a && shipsTo(d).some(function (c) { return c !== a.cc; });
  }

  /* 地址還被誰用著：商品（取貨方式是物流配送的實體商品）與未完成的包裹 */
  function usage(id) {
    var all = (window.ProductsStore && window.ProductsStore.all && window.ProductsStore.all()) || {};
    var products = Object.keys(all).filter(function (k) {
      return !all[k].deleted && productIsShip(all[k]) && ofProduct(all[k], k).from === id;
    }).length;
    var parcels = 0, P = window.ztorParcels, O = window.ztorOrders;
    if (P && O) O.list().forEach(function (o) {
      if (o.cancelled || o.pay === 'expired' || !P.enabled(o)) return;
      P.of(o).forEach(function (p) { if (p.from.id === id && p.stage !== 'delivered') parcels++; });
    });
    return { products: products, parcels: parcels };
  }
  function removable(id) {
    var u = usage(id), s = read();
    if (u.products || u.parcels) return 'used';
    if (s.defaultId === id && s.addresses.length > 1) return 'default';
    return 'ok';
  }
  function remove(id) {
    if (removable(id) !== 'ok') return false;
    var s = read();
    s.addresses = s.addresses.filter(function (a) { return a.id !== id; });
    if (s.defaultId === id) s.defaultId = '';
    write(s);
    return true;
  }

  /* 組合包：物流成員來自哪些出貨地址、能寄到哪些國家（成員交集）。products＝商品記錄陣列 */
  function bundle(products) {
    var ship = (products || []).filter(productIsShip).map(function (p) { return ofProduct(p, p.id); });
    var from = ship.map(function (d) { return d.from; }).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
    return {
      parcels: from.length,
      from: from,   /* 出貨地址 id：判斷出貨地點的組合有沒有變，不受語言影響（D601） */
      names: from.map(function (id) { return nameOf(get(id)) || id; }),   /* 出貨地點顯示名稱，分包通知列出（D601） */
      countries: ship.length ? ship.map(shipsTo).reduce(function (a, b) { return a.filter(function (c) { return b.indexOf(c) >= 0; }); }) : []
    };
  }

  /* 一件商品從哪個出貨地址出貨（顯示名稱）；不走物流配送的商品回空字串。組合物列在分包時標出（D600） */
  function fromName(p) {
    if (!p || !productIsShip(p)) return '';
    var id = ofProduct(p, p.id).from;
    return id ? (nameOf(get(id)) || id) : '';
  }

  /* 逾期：付款日起算超過 prep 個工作天（週一到週五）。date、now＝'YYYY-MM-DD…' */
  function overdue(paidAt, now) {
    if (!paidAt) return false;
    var d = new Date(paidAt.slice(0, 10) + 'T00:00:00Z'), end = new Date(now.slice(0, 10) + 'T00:00:00Z'), n = 0;
    while (d < end) {
      d.setUTCDate(d.getUTCDate() + 1);
      if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) n++;
    }
    return n > Number(read().prep || 0);
  }

  window.ztorShipping = {
    EVENT: EVT, MAX: MAX, LIMIT: LIMIT, OPEN: OPEN, ORIGINS: ORIGINS,
    on: on, read: read, set: set, get: get, save: save, remove: remove, removable: removable, usage: usage,
    fields: function (cc) { return (FIELDS[cc] || FIELDS.TW).slice(); },
    missing: missing,
    noCourier: function (cc) { return !!NO_COURIER[cc]; },
    ready: function () { return read().addresses.some(function (a) { return !missing(a).length; }); },
    country: country, nameOf: nameOf, line: line,
    ofProduct: ofProduct, blank: blank, shipsTo: shipsTo, needCustoms: needCustoms,
    bundle: bundle, fromName: fromName, overdue: overdue
  };
})();
