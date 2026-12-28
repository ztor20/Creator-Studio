/* ============================================================
   order-parcels.js · 訂單的寄送包裹（資料與規則，無畫面）
   規格 5.1.5.3.1 §2.4／§2.5／§2.8、5.1.5.3.1.1（建立出貨單流程）、§7.2「包裹狀態」、§7.6「運費與出貨單成本」
   （D580–D586）。功能標記 O44；版本不含 O44 時 enabled() 回 false，全站照舊（整單標記出貨）。
   ------------------------------------------------------------
   這支只回答「有哪些包裹、什麼狀態、能做什麼」，畫面在 js/order-parcels-ui.js。
   orders-store.js 的 voidState 會來問 stageOf()（品項所在包裹出貨了沒）；沒載入這支的頁面照舊看整單的 fulfil。
   真實系統由後端串物流服務；這裡全是示範資料，只存在這一頁的記憶體（重新整理就還原）。

   window.ztorParcels
     enabled(order)            版本含 O44、且這張訂單有寄送品項
     of(order)                 包裹陣列（全部撤銷的包裹不列；硬撤銷、出貨單還在的照列）
     items(order, parcel)      這個包裹還要寄的品項 [{ i, m, src, name, nameKey, qty, variant }]
     stageOf(order, i, m)      第 i 個品項（組合成員 m）所在包裹的狀態
     shippedAny(order, i)      品項裡有任何一件已出貨（含之後）
     orderStage(order)         { stage, shipped, total }：最慢的包裹；任何一個異常就是異常
     money(order)              { shippingC, dutiesC, labelC, labelReady, free }（分）
     address(order)            分欄地址；舊訂單沒有就回 null
     quote(parcel, w, d)       依重量尺寸報價
     buy(order, parcel, spec)  建立出貨單 → { ok } 或 { ok:false, code }
     cancelLabel(order, parcel)→ { ok } 或 { ok:false, code:'collected' }
     mailDocs(order, parcel)   → { ok }：把出貨單與商業發票寄到藝人的帳號信箱（D606），成功時記 parcel.mailedAt
     setPickup(parcel, value)  { type:'pickup', slot } 或 { type:'dropoff' } 或 null
     all(order)                全部包裹（含品項都撤銷、已不列出的；撤銷算運費用）
     voidBlocked(order, i)     第 i 個品項有包裹到「已出貨」以後，或物流商已收件（D617：不能撤銷）
     blockWhy(order, i)        擋住撤銷的原因 'shipped'｜'collected'｜'oldlabel'｜''
     dutySplit(order)          { 包裹編號: 預付關稅（分） }
     shipSplit(order)          { 包裹編號: 運費（分） }：有逐包裹運費就用，只有整單運費時依各包裹運費報價比例拆（D616〔推導〕）
     bill(parcel)              { cur, c, dec }：出貨單成本在物流商帳單上的幣別與金額（D618；p.costC 是 Ztor 換匯後實際扣款的藝人幣別金額）
     parcel.adjust             物流商事後加收 { billC, costC, at, reason } 或 null（D619；示範 10482、10470，只進物流對帳表）

   示範情境（id → 看什麼）
     10485 兩個包裹、兩個出貨地　10482 一個已送達＋一個待出貨、原物流商停用要換　10489 組合成員也進包裹；第一次建立失敗、再試成功
     10479 出貨單已建立、已約收件，但物流商其實已收到（取消出貨單會失敗；D617 起撤銷比照已出貨、停用）　10476 收件電話被退
     10490 用了免運，出貨單成本從淨額扣　10470 美國、配送異常、有預付關稅；第一次寄到信箱會失敗、再按成功　10472 配送中＋現場領取　10477 已出貨、舊的一行地址
   ============================================================ */
(function () {
  'use strict';

  var FEAT = 'O44';
  /* 狀態順序（§7.2）；異常不在順序裡，任何時候發生都優先顯示 */
  var RANK = { toship: 0, label: 1, shipped: 2, out: 3, exception: 3, delivered: 4 };
  var BADGE = {
    toship:    { key: 'orders.status.toship',    text: 'To ship',            cls: 'badge--warning' },
    label:     { key: 'orders.status.label',     text: 'Label created',      cls: 'badge--info' },
    shipped:   { key: 'orders.status.shipped',   text: 'Shipped',            cls: 'badge--neutral' },
    out:       { key: 'orders.status.out',       text: 'Out for delivery',   cls: 'badge--info' },
    delivered: { key: 'orders.status.delivered', text: 'Delivered',          cls: 'badge--success' },
    exception: { key: 'orders.status.exception', text: 'Delivery exception', cls: 'badge--error' }
  };

  /* 出貨地址（商店設定 F5；這裡是訂單成立當時的版本） */
  var ORIGINS = {
    tpe: { id: 'tpe', key: 'od.pc.origin.tpe', name: 'Taipei warehouse', contact: 'Lin Yu-chen', phone: '+886 2 2555 0142', address: '2F, No. 18, Ln 60, Xingshan Rd, Neihu Dist., Taipei 114, Taiwan' },
    hkg: { id: 'hkg', key: 'od.pc.origin.hkg', name: 'Hong Kong warehouse', contact: 'Chan Ka-ho', phone: '+852 2555 0186', address: 'Unit 7, 11/F, 28 Kwai Cheong Rd, Kwai Chung, Hong Kong' }
  };

  /* 物流商：base＝起價、step＝每多 0.5 kg（藝人幣別報價）；pickup／dropoff＝有沒有提供；maxKg＝單件上限；
     cur＝物流商帳單的幣別（D618，示範值：台灣的物流商 TWD、香港的 HKD、DHL USD） */
  var COURIERS = {
    tcat:   { name: 'T-Cat', service: 'Home Delivery', base: 3.6, step: 0.4, pickup: { fee: 0 }, dropoff: true, maxKg: 20, cur: 'TWD', days: [1, 2] },
    sf:     { name: 'SF Express', service: 'Standard Express', base: 6.2, step: 1.1, pickup: { fee: 0 }, dropoff: true, maxKg: 30, cur: 'HKD', days: [2, 4] },
    hkpost: { name: 'Hongkong Post', service: 'e-Express', base: 5.4, step: 0.9, pickup: null, dropoff: true, maxKg: 20, cur: 'HKD', days: [4, 7] },
    dhl:    { name: 'DHL', service: 'Express Worldwide', base: 14.5, step: 3.2, pickup: { fee: 3 }, dropoff: true, maxKg: 30, cur: 'USD', days: [3, 5] },
    cpost:  { name: 'Chunghwa Post', service: 'Registered Parcel', base: 2.9, step: 0.3, pickup: null, dropoff: false, maxKg: 20, cur: 'TWD', days: [2, 3] }
  };

  /* 商品的寄送資料（建立商品 F15：重量、尺寸、海關資料），以品名 key 對應；尺寸 長×寬×高 cm */
  var GOODS = {
    'od.item1.name':  { kg: 0.25, dim: [24, 18, 1],  origin: 'TW', customs: 'Printed photo booklet', value: 24 },
    'od.item2.name':  { kg: 0.22, dim: [30, 24, 2],  origin: 'TW', customs: 'Cotton T-shirt', value: 32 },
    'od.item4.name':  { kg: 0.35, dim: [32, 32, 1],  origin: 'JP', customs: 'Vinyl record', value: 180 },
    'od.item5.name':  { kg: 0.7,  dim: [36, 30, 6],  origin: 'TW', customs: 'Cotton hooded sweatshirt', value: 58 },
    'od.item6.name':  { kg: 0.12, dim: [26, 20, 10], origin: 'CN', customs: 'Cotton cap', value: 26 },
    'od.item7.name':  { kg: 0.03, dim: [8, 6, 2],    origin: 'CN', customs: 'Metal enamel pin', value: 12 },
    'od.item8.name':  { kg: 1.1,  dim: [33, 21, 12], origin: 'CN', customs: 'Canvas shoes', value: 64 },
    'od.item17.name': { kg: 0.05, dim: [16, 11, 1],  origin: 'TW', customs: 'Paper stickers', value: 2 }
  };
  var GOODS_FALLBACK = { kg: 0.3, dim: [25, 20, 4], origin: 'TW', customs: 'Merchandise', value: 10 };

  /* 收件資料分欄（§2.4）。沒列到的訂單＝分欄上線前的舊訂單，畫面照原本那一行顯示。 */
  var ADDRESS = {
    'ZT-10489': { phone: '+886 912 555 018', line1: 'No. 88, Sec. 2, Zhongshan N. Rd', line2: '5F', city: 'Zhongshan Dist., Taipei', post: '104' },
    'ZT-10486': { phone: '+886 921 555 027', line1: 'No. 45, Ln 8, Sec. 1, Xinsheng S. Rd', line2: '', city: 'Daan Dist., Taipei', post: '106' },
    'ZT-10485': { phone: '+886 933 555 031', line1: 'No. 210, Sec. 3, Roosevelt Rd', line2: '3F', city: 'Zhongzheng Dist., Taipei', post: '100' },
    'ZT-10484': { phone: '+886 910 555 043', line1: 'No. 7, Sec. 5, Xinyi Rd', line2: '12F', city: 'Xinyi Dist., Taipei', post: '110' },
    'ZT-10482': { phone: '+886 928 555 054', line1: 'No. 12, Ln 3, Dadaocheng', line2: '', city: 'Datong Dist., Taipei', post: '103' },
    'ZT-10479': { phone: '+886 955 555 066', line1: 'No. 66, Sec. 4, Ren’ai Rd', line2: '7F-2', city: 'Daan Dist., Taipei', post: '106' },
    'ZT-10476': { phone: '0987-55', line1: 'No. 5, Ln 24, Sec. 2, Fuxing S. Rd', line2: '', city: 'Daan Dist., Taipei', post: '106' },
    'ZT-10472': { phone: '+886 975 555 082', line1: 'No. 133, Sec. 1, Nanjing E. Rd', line2: '', city: 'Zhongshan Dist., Taipei', post: '104' },
    'ZT-10470': { phone: '+1 415 555 0164', line1: '1042 Valencia St', line2: '', city: 'San Francisco', region: 'California', post: '94110' },
    'ZT-10490': { phone: '+886 988 555 093', line1: 'No. 21, Sec. 2, Zhongshan N Rd', line2: '', city: 'Zhongshan Dist., Taipei', post: '104' },
    'ZT-10495': { phone: '+886 917 555 102', line1: 'No. 7, Ln 52, Sec. 4, Ren’ai Rd', line2: '', city: 'Daan Dist., Taipei', post: '106' },
    'ZT-10494': { phone: '+886 919 555 113', line1: 'No. 15, Fuxing S. Rd', line2: '3F', city: 'Songshan Dist., Taipei', post: '105' }
  };

  /* 包裹示範。pick＝放進這個包裹的品項（'品項' 或 '品項.成員'），缺席＝剩下的全部。
     events 由新到舊；k＝事件字樣 key，en＝英文預設。 */
  var EV = {
    created: ['od.pc.ev.created', 'Label created'],
    picked:  ['od.pc.ev.picked', 'Courier has the parcel'],
    leftTw:  ['od.pc.ev.left-tw', 'Left Taiwan'],
    arrUs:   ['od.pc.ev.arrive-us', 'Arrived in the United States'],
    customs: ['od.pc.ev.customs', 'Cleared customs'],
    depot:   ['od.pc.ev.depot', 'Arrived at the local depot'],
    out:     ['od.pc.ev.out', 'Out for delivery'],
    nobody:  ['od.pc.ev.nobody', 'Nobody was home. The courier will try again.'],
    done:    ['od.pc.ev.done', 'Delivered']
  };
  var SEED = {
    'ZT-10489': [{ from: 'tpe', courier: 'tcat', fail: 'later' }],
    'ZT-10485': [{ from: 'tpe', courier: 'tcat', pick: ['0', '2'] }, { from: 'hkg', courier: 'sf' }],
    'ZT-10482': [
      { from: 'tpe', courier: 'tcat', pick: ['0'], stage: 'delivered', tracking: '9021-4478-3502', cost: 3.6, bill: 115,
        adjust: { bill: 40, cost: 1.27, at: '2026-06-11 09:30', reason: 'oversize' },   /* D619：送達後的事後加收（示範：訂單 6/8，加收 6/11） */
        events: [['done', '2026-06-10 14:22'], ['out', '2026-06-10 09:05'], ['picked', '2026-06-09 16:40'], ['created', '2026-06-09 10:12']] },
      { from: 'hkg', courier: 'hkpost', was: 'sf' }
    ],
    'ZT-10479': [{ from: 'tpe', courier: 'tcat', stage: 'label', tracking: '9021-4478-3627', cost: 4.0, bill: 125, collected: true,
      pickup: { type: 'pickup', slot: '2026-06-12 14:00–18:00' }, events: [['created', '2026-06-11 11:30']] }],
    'ZT-10476': [{ from: 'tpe', courier: 'tcat', fail: 'phone' }],
    'ZT-10490': [{ from: 'hkg', courier: 'sf', stage: 'label', tracking: '9021-4478-3704', cost: 5.2, bill: 40.5, events: [['created', '2026-06-12 09:40']] }],   /* D607：批量寄出貨單要有兩張已建立的、出自兩個地址 */
    'ZT-10472': [{ from: 'tpe', courier: 'tcat', stage: 'out', tracking: '9021-4478-3418', cost: 3.6, bill: 115,
      events: [['out', '2026-06-07 08:50'], ['depot', '2026-06-07 06:15'], ['picked', '2026-06-06 17:20'], ['created', '2026-06-06 10:02']] }],
    'ZT-10470': [{ from: 'tpe', courier: 'dhl', stage: 'exception', tracking: 'JD0140126390', cost: 14.5, bill: 14.5,
      adjust: { bill: 6.2, cost: 6.2, at: '2026-06-09 08:00', reason: 'weight' },   /* D619：重量不符的事後加收（同幣別） */
      events: [['nobody', '2026-06-11 15:36', true], ['out', '2026-06-11 09:10'], ['customs', '2026-06-10 13:44'], ['arrUs', '2026-06-09 22:18'], ['leftTw', '2026-06-08 23:55'], ['picked', '2026-06-08 16:05'], ['created', '2026-06-08 11:20']] }],
    'ZT-10477': [{ from: 'tpe', courier: 'dhl', stage: 'shipped', tracking: 'JD0140126548', cost: 14.5, bill: 14.5,
      events: [['picked', '2026-06-08 15:30'], ['created', '2026-06-08 10:41']] }]
  };
  /* 包裹示範的 cost＝Ztor 換匯後實際扣款（藝人幣別），bill＝物流商帳單金額（物流商幣別，D618 示範值）；
     adjust＝物流商事後加收（D619：bill 物流商幣別、cost 換匯後實際支付、at 加收日期），只進物流對帳表；
     ship＝這個包裹的運費（藝人幣別），沒寫就依運費報價比例從整單運費拆（D616） */
  var FX_DEMO = { TWD: 31.5, HKD: 7.8, USD: 1 };   /* 1 USD 換多少；只用在原型新建的出貨單推一個帳單金額（示範） */
  var CUR_DEC = { TWD: 0 };
  var DUTIES = { 'ZT-10470': 480 };            /* 粉絲結帳時預付的關稅（分） */
  var FREE = { 'ZT-10490': true };             /* 用了商店的免運門檻 */
  var NOW = '2026-06-12 10:20';                /* 示範資料的「現在」：新建的出貨單與可約時段都從這裡起算 */

  var cache = {};

  function on() {
    var d = window.ztorDevState;
    return !d || !d.featInVersion || d.featInVersion(FEAT);
  }
  function refsOf(order) {
    var out = [];
    (order.items || []).forEach(function (it, i) {
      if (it.mode === 'ship') out.push({ i: i, m: null });
      (it.members || []).forEach(function (m, j) { if (m.mode === 'ship') out.push({ i: i, m: j }); });
    });
    return out;
  }
  var keyOf = function (r) { return r.m == null ? String(r.i) : r.i + '.' + r.m; };

  function build(order) {
    var refs = refsOf(order);
    if (!refs.length) return [];
    var f = order.fulfil || [];
    var seed = SEED[order.id] || [{ from: 'tpe', courier: 'tcat', stage: f.indexOf('completed') >= 0 ? 'delivered' : f.indexOf('shipped') >= 0 ? 'shipped' : 'toship',
      tracking: order.shipment ? order.shipment.tracking : '' }];
    var left = refs.slice();
    return seed.map(function (s, n) {
      var mine = s.pick ? left.filter(function (r) { return s.pick.indexOf(keyOf(r)) >= 0; }) : left;
      left = left.filter(function (r) { return mine.indexOf(r) < 0; });
      return {
        no: n + 1, refs: mine, from: ORIGINS[s.from], courier: s.courier, was: s.was || null,
        stage: s.stage || 'toship', tracking: s.tracking || '', costC: s.cost ? Math.round(s.cost * 100) : 0,
        billC: s.bill != null ? Math.round(s.bill * 100) : s.cost ? billFrom(s.courier, Math.round(s.cost * 100)) : 0,
        shipC: s.ship != null ? Math.round(s.ship * 100) : null,
        adjust: s.adjust ? { billC: Math.round(s.adjust.bill * 100), costC: Math.round(s.adjust.cost * 100), at: s.adjust.at, reason: s.adjust.reason || '' } : null,
        pickup: s.pickup || null, collected: !!s.collected, fail: s.fail || '',
        events: (s.events || []).map(function (e) { return { key: EV[e[0]][0], text: EV[e[0]][1], at: e[1], alert: !!e[2] }; })
      };
    });
  }
  function raw(order) {
    if (!order) return [];
    if (!cache[order.id]) cache[order.id] = build(order);
    return cache[order.id];
  }
  function enabled(order) { return on() && order && raw(order).length > 0; }

  function isVoided(order, i) {
    var S = window.ztorOrders;
    return !!S && S.voidState(order.items[i], order) === 'voided';
  }
  function items(order, p, all) {
    return p.refs.filter(function (r) { return all || !isVoided(order, r.i); }).map(function (r) {
      var it = order.items[r.i], src = r.m == null ? it : it.members[r.m];
      return { i: r.i, m: r.m, src: src, name: src.name, nameKey: src.nameKey, qty: src.qty,
               variant: src.snap ? src.snap.variant : '', inBundle: r.m == null ? null : it, goods: GOODS[src.nameKey] || GOODS_FALLBACK };
    });
  }
  /* 包裹裡的品項都撤銷了就不再出現；出貨單沒取消成功的例外（箱子可能真的在路上，要看得到追蹤） */
  function of(order) {
    return raw(order).filter(function (p) { return p.stage !== 'toship' || items(order, p).length; });
  }
  function parcelOf(order, i, m) {
    var k = m == null ? String(i) : i + '.' + m, hit = null;
    raw(order).forEach(function (p) { if (p.refs.some(function (r) { return keyOf(r) === k; })) hit = p; });
    return hit;
  }
  function stageOf(order, i, m) { var p = parcelOf(order, i, m); return p ? p.stage : ''; }
  function parcelsOfItem(order, i) {
    return raw(order).filter(function (p) { return p.refs.some(function (r) { return r.i === i; }); });
  }
  function shippedAny(order, i) {
    return parcelsOfItem(order, i).some(function (p) { return RANK[p.stage] >= RANK.shipped; });
  }
  /* D617：包裹到「已出貨」以後（已出貨、配送中、配送異常、已送達）裡面的品項不能撤銷。
     出貨單已建立但物流商其實已收件（collected，取消出貨單會失敗）比照已出貨——
     D617「出貨單取消不了的情況不再出現」，箱子已在物流商手上（ASSUMPTIONS UIA-374〔推導〕） */
  function voidBlocked(order, i) { return !!blockWhy(order, i); }
  /* 擋住撤銷的原因：'shipped' 已出貨以後、'collected' 物流商已收件、'oldlabel' 出貨單建立超過 6 個月（UIA-378〔推導〕）、'' 沒有被擋 */
  function blockWhy(order, i) {
    var why = parcelsOfItem(order, i).map(function (p) {
      return RANK[p.stage] >= RANK.shipped ? 'shipped' : p.stage !== 'label' ? '' : p.collected ? 'collected' : labelOld(p) ? 'oldlabel' : '';
    });
    return ['shipped', 'collected', 'oldlabel'].filter(function (w) { return why.indexOf(w) >= 0; })[0] || '';
  }
  function labelOld(p) {
    var e = p.events.filter(function (x) { return x.key === EV.created[0]; })[0];
    if (!e) return false;
    var d = new Date(e.at.slice(0, 10) + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + 6);
    return d.toISOString().slice(0, 10) < NOW.slice(0, 10);
  }
  /* 預付關稅照包裹數平均拆，最後一包吸收差額（UIA-372；物流對帳表、撤銷退款同一份） */
  function dutySplit(order) {
    var ps = raw(order), total = DUTIES[order.id] || 0, out = {}, used = 0;
    ps.forEach(function (p, k) { var v = k === ps.length - 1 ? total - used : Math.round(total / ps.length); out[p.no] = v; used += v; });
    return out;
  }
  /* D616：運費以包裹為單位。包裹有自己的運費（shipC）就用；只有整單運費時依各包裹的運費報價（品項全部計入、含已撤銷的）比例拆，
     用藝人幣別的小數位四捨五入、最後一包吸收差額（ASSUMPTIONS UIA-374〔推導〕）。回傳 { 包裹編號: 分 } */
  function shipSplit(order) {
    var S = window.ztorOrders, ps = raw(order), out = {};
    if (!ps.length) return out;
    if (ps.every(function (p) { return p.shipC != null; })) { ps.forEach(function (p) { out[p.no] = p.shipC; }); return out; }
    var total = S.toCents(order.amounts && order.amounts.shipping), unit = order.dec === 0 ? 100 : 1;
    var w = ps.map(function (p) { var d = defaults(order, p, true); return quote(p, d.kg, d.dim); });
    var W = w.reduce(function (a, v) { return a + v; }, 0), used = 0;
    ps.forEach(function (p, k) {
      var v = k === ps.length - 1 ? total - used : Math.round((W ? total * w[k] / W : total / ps.length) / unit) * unit;
      out[p.no] = v; used += v;
    });
    return out;
  }
  /* D618：出貨單成本在物流商帳單上的幣別與金額。原型新建的出貨單沒有帳單，用示範匯率從報價推（billFrom） */
  function billFrom(courier, costC) {
    var cur = (COURIERS[courier] || {}).cur || 'USD', unit = CUR_DEC[cur] === 0 ? 100 : 1;
    return Math.round(costC * (FX_DEMO[cur] || 1) / unit) * unit;
  }
  function bill(p) {
    var cur = (COURIERS[p.courier] || {}).cur || 'USD';
    return { cur: cur, c: p.billC || 0, dec: CUR_DEC[cur] != null ? CUR_DEC[cur] : 2 };
  }

  function orderStage(order) {
    var list = of(order).filter(function (p) { return items(order, p).length; });
    if (!list.length) return null;
    var slow = list.reduce(function (a, p) { return RANK[p.stage] < RANK[a.stage] ? p : a; });
    var bad = list.some(function (p) { return p.stage === 'exception'; });
    return { stage: bad ? 'exception' : slow.stage, total: list.length,
             shipped: list.filter(function (p) { return RANK[p.stage] >= RANK.shipped; }).length };
  }

  /* 訂單列表要的一次算完（5.1.5.3 F2／F3，D583）。originId 有值＝只看那個出貨地址的包裹。
     stage 是最慢的包裹（任一包裹異常就是 exception）；tabs＝履約那一軸落在哪些分頁；overdue＝有包裹超過備貨天數還沒寄出。
     還沒付款、已過期或已取消的訂單只有出貨地與寄送地，沒有履約狀態。 */
  function view(order, originId) {
    if (!enabled(order)) return null;
    var S = window.ztorShipping, all = of(order).filter(function (p) { return items(order, p).length; });
    var list = originId ? all.filter(function (p) { return p.from.id === originId; }) : all;
    var origins = [];
    all.forEach(function (p) { if (origins.indexOf(p.from) < 0) origins.push(p.from); });
    var v = { list: list, origins: origins, dest: (order.buyer && order.buyer.country) || '', total: list.length, shipped: 0,
              stage: '', pickup: false, tabs: [], overdue: false, shippedAt: '', deliveredAt: [] };
    if (!list.length || order.cancelled || order.pay === 'unpaid' || order.pay === 'expired') return v;
    var slow = list.reduce(function (a, p) { return RANK[p.stage] < RANK[a.stage] ? p : a; });
    v.stage = list.some(function (p) { return p.stage === 'exception'; }) ? 'exception' : slow.stage;
    v.shipped = list.filter(function (p) { return RANK[p.stage] >= RANK.shipped; }).length;
    v.pickup = !originId && (order.fulfil || []).indexOf('pickup') >= 0;
    if (v.stage === 'delivered' && !v.pickup) v.stage = 'completed';
    v.tabs = [{ out: 'shipped', delivered: 'shipped' }[v.stage] || v.stage];
    if (v.tabs[0] !== 'toship' && list.some(function (p) { return p.stage === 'toship'; })) v.tabs.push('toship');
    var late = !!S && !!order.payment && S.overdue(order.payment.paidAt, NOW);
    v.overdue = late && list.some(function (p) { return p.stage === 'toship' || p.stage === 'label'; });
    list.forEach(function (p) {
      var got = p.events.filter(function (e) { return e.key === EV.picked[0]; })[0], end = p.events.filter(function (e) { return e.key === EV.done[0]; })[0];
      if (got && (!v.shippedAt || got.at < v.shippedAt)) v.shippedAt = got.at;
      v.deliveredAt.push(end ? end.at : '');
    });
    v.shippedAt = v.shippedAt || (v.shipped ? order.shippedAt || '' : '');
    return v;
  }

  /* 預設重量＝品項加總；箱子＝最長、最寬、高度疊加（多件怎麼帶由後端決定，這裡是示範算法） */
  function defaults(order, p, all) {
    var kg = 0, d = [0, 0, 0];
    items(order, p, all).forEach(function (x) {
      kg += x.goods.kg * x.qty;
      d[0] = Math.max(d[0], x.goods.dim[0]); d[1] = Math.max(d[1], x.goods.dim[1]); d[2] += x.goods.dim[2] * x.qty;
    });
    return { kg: Math.round(kg * 100) / 100, dim: d };
  }
  /* 計費重＝實重與材積重（長×寬×高÷5000）取大，每 0.5 kg 一級。回傳「分」。 */
  function quote(p, kg, dim) {
    var c = COURIERS[p.courier];
    var bill = Math.max(kg, dim[0] * dim[1] * dim[2] / 5000);
    return Math.round((c.base + c.step * Math.max(0, Math.ceil(bill / 0.5) - 1)) * 100);
  }

  function money(order) {
    var S = window.ztorOrders, free = !!FREE[order.id], labelC = 0, ready = true;
    if (free) of(order).forEach(function (p) { if (p.costC) labelC += p.costC; else ready = false; });
    return { shippingC: S.toCents(order.amounts.shipping), dutiesC: DUTIES[order.id] || 0, free: free, labelC: labelC, labelReady: ready };
  }

  /* 建立出貨單。真實系統從 Ztor 的預付餘額扣款；餘額不足對創作者只回「請稍後再試」（code: later） */
  function buy(order, p, spec) {
    if (p.stage !== 'toship') return { ok: false, code: 'later' };
    if (spec.kg > COURIERS[p.courier].maxKg) return { ok: false, code: 'weight', max: COURIERS[p.courier].maxKg };
    if (p.fail === 'phone') return { ok: false, code: 'phone' };
    if (p.fail === 'later') { p.fail = ''; return { ok: false, code: 'later' }; }
    p.stage = 'label';
    p.costC = quote(p, spec.kg, spec.dim);
    p.billC = billFrom(p.courier, p.costC);
    p.kg = spec.kg; p.dim = spec.dim.slice();
    p.tracking = '9021-4478-' + String(4000 + Number(order.id.slice(-3)) * 7 + p.no);
    p.events = [{ key: EV.created[0], text: EV.created[1], at: NOW, alert: false }];
    p.pickup = null;
    return { ok: true };
  }
  function cancelLabel(order, p) {
    if (p.stage !== 'label') return { ok: false, code: 'collected' };
    if (p.collected) return { ok: false, code: 'collected' };
    p.wiped = { c: p.costC, day: window.ztorOrders.nowTw().slice(0, 10) };   /* D624：結算過的期間仍要看得到當時的出貨單成本 */
    p.stage = 'toship'; p.mailedAt = ''; p.mailFail = p.mailing = false; p.tracking = ''; p.costC = 0; p.billC = 0; p.adjust = null; p.pickup = null; p.events = []; p.kg = 0; p.dim = null;
    return { ok: true };
  }

  /* 寄到信箱（D606）：收件固定是藝人的帳號 Email（設定頁 F1，與 settings.html 同一筆示範值），Admin 代管時也一樣 */
  var ACCOUNT_EMAIL = 'maya@九龍夜行.studio', mailFailed = {};
  function mailDocs(order, p) {
    if (order.id === 'ZT-10470' && !mailFailed[p.no]) { mailFailed[p.no] = true; return { ok: false }; }
    p.mailedAt = NOW;
    return { ok: true };
  }

  /* 批量寄（D607）：多個包裹的文件合成一封信，整封成功或整封沒寄 */
  function mailBatch(ps) { ps.forEach(function (p) { p.mailedAt = NOW; p.mailFail = false; }); }

  /* 日期一律用示範的「現在」推；回 'YYYY-MM-DD' */
  function dayPlus(n) {
    var d = new Date(NOW.slice(0, 10) + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function slots() {
    var out = [];
    for (var n = 1; n <= 7; n++) {
      var day = dayPlus(n);
      if (new Date(day + 'T00:00:00Z').getUTCDay() === 0) continue;   /* 週日不收件 */
      out.push(day + ' 09:00–13:00', day + ' 14:00–18:00');
    }
    return out;
  }
  function expected(p) {
    var c = COURIERS[p.courier];
    return { collect: [dayPlus(1), dayPlus(2)], deliver: [dayPlus(1 + c.days[0]), dayPlus(2 + c.days[1])] };
  }

  window.ztorParcels = {
    enabled: enabled, of: of, items: items, stageOf: stageOf, shippedAny: shippedAny, parcelsOfItem: parcelsOfItem,
    all: raw, voidBlocked: voidBlocked, blockWhy: blockWhy, dutySplit: dutySplit, shipSplit: shipSplit, bill: bill,
    orderStage: orderStage, view: view, money: money, defaults: defaults, quote: quote, buy: buy, cancelLabel: cancelLabel, mailDocs: mailDocs, mailBatch: mailBatch, accountEmail: ACCOUNT_EMAIL,
    setPickup: function (p, v) { p.pickup = v; },
    slots: slots, expected: expected,
    address: function (order) { return ADDRESS[order.id] || null; },
    badge: function (s) { return BADGE[s] || null; },
    courier: function (id) { return COURIERS[id]; }
  };
})();
