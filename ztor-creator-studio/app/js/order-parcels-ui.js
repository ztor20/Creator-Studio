/* ============================================================
   order-parcels-ui.js · 訂單詳情的包裹區塊與建立出貨單流程（畫面）
   規格 5.1.5.3.1 §2.5、5.1.5.3.1.1 F1–F8；資料與規則在 js/order-parcels.js。功能標記 O44。
   ------------------------------------------------------------
   只服務 order-detail.html，元件全用既有的：
     包裹區塊＝card--muted ＋ kv ＋ data-list ＋ ptl（時間軸，軸點 pmark）
     建立出貨單＝pattern 5.1.8 第 1 類「填寫送出」：payout-dialog--wide ＋ __head--steps（標題列放三步驟）
     選包裹＝pattern 5.1.8 第 9 類「選擇做法」（selection-card）：頁首按鈕按下時可處理的包裹有兩個以上才出現
     出貨單與交寄（建好之後再打開）＝同一個彈窗的步驟 3，不放步驟條
     取消出貨單＝ztorDialog.confirm（5.1.11 破壞性確認）
   字都帶變數或依狀態換，整段用 T() 畫，換語言時（i18n:applied）整段重畫；重畫裡不可呼叫 applyI18n（會無限迴圈）。

   window.ztorParcelUI
     mount(order, onChange)    掛上；onChange＝包裹狀態變了，請頁面重畫品項表、頁首狀態、金額
     render()                  重畫包裹區塊
   ============================================================ */
(function () {
  'use strict';
  var P = window.ztorParcels;
  if (!P) return;
  var order = null, onChange = function () {}, host = null, modal = null;
  var W = null;   /* 開著的流程：{ p, step（0＝選包裹）, picked, kg, dim, start, errs, fail, busy, docsOnly, paper, ship, slot } */

  var T = function (k, f) { return (window.i18nT && window.i18nT(k)) || f; };
  var fill = function (s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : o[k]; }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var usd = function (c) { return '$' + (c / 100).toFixed(2); };
  var icon = function (n) { return '<i data-lucide="' + n + '" class="ztor-icon"></i>'; };
  var lang = function () { return String(document.documentElement.lang || 'en').indexOf('zh') === 0 ? 'zh' : 'en'; };
  var country = function (cc) {
    var n = !cc ? '' : window.ztorDemand ? window.ztorDemand.countryName(cc, lang()) : cc;
    if (n !== cc || !cc) return n;   /* 需求看板的國家表沒收的（例：原產國 CN），用瀏覽器內建的國家名稱 */
    try { return new Intl.DisplayNames([lang() === 'zh' ? 'zh-Hant' : 'en'], { type: 'region' }).of(cc); } catch (e) { return cc; }
  };
  var originName = function (p) { return T(p.from.key, p.from.name); };
  var courierName = function (id) { var c = P.courier(id); return c.name + ' · ' + c.service; };
  var kv = function (k, v, lead) { return '<div class="kv' + (lead ? ' kv--lead' : '') + '"><span class="kv__k">' + esc(k) + '</span><span class="kv__v">' + v + '</span></div>'; };
  var badge = function (s) { var b = P.badge(s); return '<span class="badge ' + b.cls + '"><span>' + esc(T(b.key, b.text)) + '</span></span>'; };
  var parcelName = function (p) { return fill(T('od.pc.name', 'Parcel {n}'), { n: p.no }); };
  var itemName = function (x) { return T(x.nameKey, x.name); };
  var alertBox = function (tone, ic, title, sub, id) {
    return '<div class="alert alert--row alert--' + tone + '"' + (tone === 'error' ? ' role="alert"' : ' role="note"') + (id ? ' id="' + id + '" tabindex="-1"' : '') + '>' +
      '<span class="alert__icon">' + icon(ic) + '</span><div class="alert__body"><div class="alert__title">' + esc(title) + '</div>' +
      (sub ? '<div class="alert__meta">' + sub + '</div>' : '') + '</div></div>';
  };
  var toast = function (s) { if (window.ztorToast) window.ztorToast.show(s, { tone: 'success' }); };

  function itemRows(p, all) {
    return '<div class="data-list">' + P.items(order, p, all).map(function (x) {
      var meta = [];
      if (x.variant) meta.push(esc(x.variant));
      if (x.inBundle) meta.push(esc(fill(T('od.pc.in-bundle', 'From {bundle}'), { bundle: T(x.inBundle.nameKey, x.inBundle.name) })));
      return '<div class="data-list__row"><div class="data-list__row-main"><div class="data-list__body">' +
        '<div class="data-list__title">' + esc(itemName(x)) + '</div>' + (meta.length ? '<div class="data-list__meta">' + meta.join(' · ') + '</div>' : '') +
        '</div></div><span class="od-cell">× ' + x.qty + '</span></div>';
    }).join('') + '</div>';
  }
  function trackingField(p) {
    return '<div class="linkf" data-linkf><span class="linkf__label">' + esc(T('od.pc.tracking', 'Tracking number')) + '</span><div class="linkf__row">' +
      '<input class="input linkf__input" readonly value="' + esc(p.tracking) + '" aria-label="' + esc(T('od.pc.tracking', 'Tracking number')) + '">' +
      '<button class="btn btn--outline btn--sm linkf__act linkf__act--copy" type="button" data-linkf-copy><span>' + esc(T('link.copy', 'Copy')) + '</span></button></div></div>';
  }
  function handoverText(p) {
    if (!p.pickup) return T('od.pc.handover.none', 'Not arranged yet');
    if (p.pickup.type === 'dropoff') return T('od.pc.handover.dropoff', 'Drop off yourself');
    return fill(T('od.pc.handover.pickup', 'Pickup {slot}'), { slot: p.pickup.slot });
  }
  var canArrange = function (p) { var c = P.courier(p.courier); return !!(c.pickup || c.dropoff); };

  function timeline(p) {
    if (!p.events.length) return '';
    return '<div class="ptl od-pc__ptl">' + p.events.map(function (e, i) {
      var done = p.stage === 'delivered' && i === 0;
      return '<div class="ptl__node' + (e.alert ? ' ptl__node--alert' : '') + '">' +
        '<span class="ptl__date"><span class="ptl__date-part">' + esc(e.at.slice(5, 10).replace('-', '/')) + '</span><span class="ptl__date-part">' + esc(e.at.slice(11)) + '</span></span>' +
        '<span class="ptl__dot pmark ' + (e.alert ? 'pmark--alert' : done ? 'pmark--done' : 'pmark--ghost') + '">' + (e.alert ? icon('alert-circle') : done ? icon('check') : '') + '</span>' +
        '<div class="ptl__body"><div class="ptl__head"><h4 class="ptl__name">' + esc(T(e.key, e.text)) + '</h4></div></div></div>';
    }).join('') + '</div>';
  }

  /* ── §2.5 包裹清單 ── */
  function parcelCard(p) {
    var paid = order.pay !== 'unpaid', live = P.items(order, p).length > 0, acts = '';
    if (p.stage === 'toship') {
      acts = '<button class="btn btn--primary btn--sm" type="button" data-pc-act="create" data-pc="' + p.no + '"' + (paid ? '' : ' disabled aria-describedby="od-pc-unpaid"') + '>' + esc(T('od.pc.create', 'Create label')) + '</button>';
    } else if (p.stage === 'label') {
      acts = '<button class="btn btn--ghost btn--sm" type="button" data-pc-act="cancel" data-pc="' + p.no + '">' + esc(T('od.pc.cancel', 'Cancel label')) + '</button>' +
        '<button class="btn btn--primary btn--sm" type="button" data-pc-act="docs" data-pc="' + p.no + '">' + esc(canArrange(p) ? T('od.pc.docs-handover', 'Print & hand over') : T('od.pc.docs', 'Documents')) + '</button>';
    } else {
      acts = '<button class="btn btn--outline btn--sm" type="button" data-pc-act="docs" data-pc="' + p.no + '">' + esc(T('od.pc.docs', 'Documents')) + '</button>';
    }
    var facts = kv(T('od.pc.from', 'Ships from'), esc(originName(p)), true) + kv(T('od.pc.courier', 'Courier'), esc(courierName(p.stage === 'toship' && p.was ? p.was : p.courier)));
    if (p.stage === 'label' && canArrange(p)) facts += kv(T('od.pc.handover', 'Hand-over'), esc(handoverText(p)));
    if (p.stage === 'delivered' && p.events[0]) facts += kv(T('od.pc.delivered-on', 'Delivered on'), esc(p.events[0].at.slice(0, 10)));
    return '<article class="card card--muted od-pc" data-pc-card="' + p.no + '" aria-label="' + esc(parcelName(p)) + '">' +
      '<div class="od-pc__head"><h4 class="od-pc__title">' + esc(parcelName(p)) + '</h4>' + (paid ? badge(p.stage) : '') + '<span class="od-pc__acts">' + acts + '</span></div>' +
      (live ? '' : alertBox('warning', 'alert-triangle', T('od.pc.voided', 'Everything in this parcel was voided, but the label couldn’t be cancelled. The parcel may still arrive.'))) +
      itemRows(p, !live) + '<div>' + facts + '</div>' +
      (p.tracking ? trackingField(p) : '') + timeline(p) + '</article>';
  }
  /* 頁首按鈕（D604、D605）：跟著包裹走到哪一步換字與動作，與包裹卡上的按鈕同一組字。
     有待出貨 → 建立出貨單；都建好、還沒寄出 → 列印與交寄；都寄出了 → 出貨文件（次要樣式）。未付款時停用並說明原因 */
  function headStep() {
    var all = P.enabled(order) && order.pay !== 'expired' ? P.of(order) : [];
    var at = function (st) { return all.filter(function (p) { return p.stage === st && P.items(order, p).length; }); };
    var ship = at('toship'), label = at('label');
    if (ship.length) return { act: 'create', list: ship, key: 'od.pc.create', text: 'Create label', icon: 'truck' };
    if (label.length) return label.some(canArrange)
      ? { act: 'docs', list: label, key: 'od.pc.docs-handover', text: 'Print & hand over', icon: 'file-text' }
      : { act: 'docs', list: label, key: 'od.pc.docs', text: 'Documents', icon: 'file-text' };
    return { act: 'docs', list: all, key: 'od.pc.docs', text: 'Documents', icon: 'file-text', quiet: true };
  }
  function renderHead() {
    var b = document.getElementById('od-label-open'); if (!b) return;
    var h = headStep(), unpaid = order.pay === 'unpaid';
    b.hidden = !h.list.length; b.disabled = unpaid;
    b.classList.toggle('btn--primary', !h.quiet); b.classList.toggle('btn--outline', !!h.quiet);
    b.innerHTML = icon(h.icon) + '<span data-i18n="' + h.key + '">' + esc(T(h.key, h.text)) + '</span>';
    if (window.ztorIcons) window.ztorIcons.applyIcons(b);
    if (unpaid) b.title = T('od.pc.unpaid', 'You can create labels once the buyer has paid.'); else b.removeAttribute('title');
    if (window.ZtorDetailTopbar && window.ZtorDetailTopbar.fit) window.ZtorDetailTopbar.fit();   /* 字長變了，懸浮列重量一次 */
  }
  function render() {
    if (!host) return;
    renderHead();
    var show = P.enabled(order) && order.pay !== 'expired', list = show ? P.of(order) : [];
    host.hidden = !list.length;
    if (!list.length) { host.innerHTML = ''; return; }
    host.innerHTML = '<div class="form-section__head form-section__head--actions"><div class="form-section__head-titles">' +
      '<h3 class="form-section__title">' + esc(T('od.pc.title', 'Parcels')) + '</h3>' +
      '<p class="form-section__sub">' + esc(T('od.pc.sub', 'Items that ship from the same address go in one parcel, with one label.')) + '</p></div>' +
      '<span class="chip chip--static">' + esc(fill(list.length === 1 ? T('od.pc.count1', '1 parcel') : T('od.pc.count', '{n} parcels'), { n: list.length })) + '</span></div>' +
      '<div class="stack stack--tight">' +
      (order.pay === 'unpaid' ? '<p class="field__hint" id="od-pc-unpaid">' + esc(T('od.pc.unpaid', 'You can create labels once the buyer has paid.')) + '</p>' : '') +
      list.map(parcelCard).join('') + '</div>';
    if (window.ztorIcons) window.ztorIcons.applyIcons(host);
  }
  var byNo = function (n) { return P.of(order).filter(function (p) { return String(p.no) === String(n); })[0]; };

  /* ── 建立出貨單（5.1.5.3.1.1）── */
  function stepper() {
    var names = [T('od.lb.step1', 'Check parcel'), T('od.lb.step2', 'Confirm'), T('od.lb.step3', 'Print & hand over')];
    return '<div class="progress-stepper progress-stepper--segmented" style="--steps:3;--at:' + W.step + ';--progress:' + Math.round((W.step - 1) / 3 * 100) + '%">' +
      '<div class="progress-stepper__track"><div class="progress-stepper__fill"></div></div><div class="progress-stepper__labels">' +
      names.map(function (n, i) {
        var s = i + 1;
        return '<span class="progress-stepper__label' + (s === W.step ? ' progress-stepper__label--current' : s < W.step ? ' progress-stepper__label--done' : '') + '"' + (s === W.step ? ' aria-current="step"' : '') + '><span>' + esc(n) + '</span></span>';
      }).join('') + '</div></div>';
  }
  var free = function () { return P.money(order).free; };
  var valid = function () { return W.kg > 0 && W.dim.every(function (n) { return n > 0; }); };
  function costHtml() {
    if (!valid()) return '—';
    var now = P.quote(W.p, W.kg, W.dim);
    return esc(usd(now)) + (now !== W.start ? '<span class="kv__sub">' + esc(fill(T('od.lb.cost.was', 'Was {amt} before your changes'), { amt: usd(W.start) })) + '</span>' : '');
  }
  function costNote() {
    return free() ? alertBox('warning', 'info', T('od.lb.cost.free', 'This order used free shipping, so the label cost comes out of your net.')) : '';
  }
  function secHead(t) { return '<div class="form-section__head"><h3 class="form-section__title">' + esc(t) + '</h3></div>'; }
  /* 第一個參數是標題，其餘每個參數是一塊內容；塊與塊的間距由 --dense 的容器 gap 給 */
  var section = function (t) {
    return '<section class="form-section form-section--dense">' + secHead(t) + [].slice.call(arguments, 1).filter(Boolean).map(function (x) { return '<div>' + x + '</div>'; }).join('') + '</section>';
  };
  var errLine = function (id, on, text) { return '<div class="field__error" id="' + id + '"' + (on ? '' : ' hidden') + '>' + esc(text) + '</div>'; };

  function step0() {
    return '<div class="selection-grid">' + headStep().list.map(function (p) {
      var b = P.badge(p.stage);
      return '<button class="selection-card" type="button" data-lb-pick="' + p.no + '"><span class="selection-card__title">' + esc(parcelName(p)) + '</span>' +
        '<span class="selection-card__sub">' + esc(fill(T('od.lb.pick.from', 'Ships from {place}'), { place: originName(p) }) + (p.stage === 'toship' ? '' : ' · ' + T(b.key, b.text))) + '</span>' +
        P.items(order, p).map(function (x) { return '<span class="selection-card__sub">' + esc(itemName(x) + ' × ' + x.qty) + '</span>'; }).join('') + '</button>';
    }).join('') + '</div>';
  }
  function step1() {
    var e = W.errs, DL = [T('od.lb.dim.l', 'Length'), T('od.lb.dim.w', 'Width'), T('od.lb.dim.h', 'Height')];
    return section(parcelName(W.p), itemRows(W.p)) +
      '<section class="form-section form-section--dense">' + secHead(T('od.lb.box', 'Packed box')) +
        '<div class="field"><label class="field__label" for="od-lb-kg">' + esc(T('od.lb.weight', 'Total weight')) + ' <span class="field__req">*</span></label>' +
          '<span class="amount-field amount-field--suffix od-lb__weight"><input class="input amount-field__input" id="od-lb-kg" type="number" inputmode="decimal" min="0" step="0.01" value="' + esc(W.kgText) + '" aria-describedby="od-lb-kg-err"' + (e.kg ? ' aria-invalid="true"' : '') + '><span class="amount-field__unit">kg</span></span>' +
          errLine('od-lb-kg-err', e.kg, e.max ? fill(T('od.lb.err.max', '{courier} takes up to {max} kg per parcel.'), { courier: P.courier(W.p.courier).name, max: e.max }) : T('od.lb.err.weight', 'Enter a weight above 0.')) + '</div>' +
        '<div class="field" role="group" aria-label="' + esc(T('od.lb.dims', 'Box size')) + '"><div class="form-grid form-grid--3">' +
          DL.map(function (l, i) {
            return '<div class="field"><label class="field__label" for="od-lb-dim-' + i + '">' + esc(l) + ' <span class="field__req">*</span></label><span class="amount-field amount-field--suffix"><input class="input amount-field__input" id="od-lb-dim-' + i + '" data-lb-dim="' + i + '" type="number" inputmode="decimal" min="0" step="0.5" value="' + esc(W.dimText[i]) + '" aria-describedby="od-lb-dim-err"' + (e.dim && !(W.dim[i] > 0) ? ' aria-invalid="true"' : '') + '><span class="amount-field__unit">cm</span></span></div>';
          }).join('') + '</div>' +
          errLine('od-lb-dim-err', e.dim, T('od.lb.err.dims', 'Enter length, width and height above 0.')) +
          '<div class="field__hint">' + esc(T('od.lb.box.hint', 'Filled in from your products. Changes apply to this label only.')) + '</div></div>' +
      '</section>' +
      /* 只留金額（2026-12-23 使用者：「只需要有費用金額」）：標題右邊就是費用，物流商在步驟 2 看；免運才多一句「從淨額扣」 */
      '<section class="form-section form-section--dense"><div class="form-section__head form-section__head--actions"><h3 class="form-section__title">' + esc(T('od.lb.cost', 'Label cost')) + '</h3><span class="kv__v" data-lb-cost>' + costHtml() + '</span></div>' + (costNote() && '<div>' + costNote() + '</div>') + '</section>';
  }
  function addressLines() {
    var b = order.buyer, a = P.address(order);
    if (!a) return esc(b.shipTo);
    return [a.line2 ? a.line1 + ', ' + a.line2 : a.line1, [a.city, a.region, a.post].filter(Boolean).join(', '), country(b.country)].map(esc).join('<br>');
  }
  function failBox() {
    var f = W.fail; if (!f) return '';
    if (f === 'phone') return alertBox('error', 'alert-circle', T('od.lb.fail.phone', 'Label not created: the recipient’s phone number isn’t valid.'),
      esc(fill(T('od.lb.fail.phone.fix', 'It can’t be changed here. Email the buyer at {mail} for the right number.'), { mail: order.buyer.contact })), 'od-lb-fail');
    return alertBox('error', 'alert-circle', T('od.lb.fail.later', 'Label not created. Try again later.'), '', 'od-lb-fail');
  }
  function step2() {
    var p = W.p, a = P.address(order), ex = P.expected(p), items = P.items(order, p);
    var range = function (r) { return esc(r[0] === r[1] ? r[0] : r[0] + ' – ' + r[1].slice(5)); };
    return failBox() +
      (p.was ? alertBox('info', 'info', fill(T('od.lb.swap', '{old} is no longer available. {now} is the closest option at the same price or less.'), { old: courierName(p.was), now: courierName(p.courier) })) : '') +
      section(T('od.lb.route', 'Route'), '<div class="form-grid">' +
        '<div class="field"><div class="field__label">' + esc(T('od.pc.from', 'Ships from')) + '</div><div class="field-readout od-lb__addr">' + esc(originName(p)) + '<br>' + esc(p.from.contact) + ' · ' + esc(p.from.phone) + '<br>' + esc(p.from.address) + '</div></div>' +
        '<div class="field"><div class="field__label">' + esc(T('od.buyer.ship-to', 'Ship to')) + '</div><div class="field-readout od-lb__addr">' + esc(order.buyer.name) + (a ? '<br>' + esc(a.phone) : '') + '<br>' + addressLines() + '</div></div></div>') +
      section(T('od.pc.courier', 'Courier'), kv(T('od.lb.service', 'Service'), esc(courierName(p.courier)), true) +
        kv(T('od.lb.collect', 'Expected collection'), range(ex.collect)) + kv(T('od.lb.deliver', 'Expected delivery'), range(ex.deliver))) +
      section(parcelName(p), kv(T('od.lb.weight', 'Total weight'), W.kg + ' kg', true) + kv(T('od.lb.dims', 'Box size'), W.dim.join(' × ') + ' cm') +
        kv(T('od.lb.cost', 'Label cost'), esc(usd(P.quote(p, W.kg, W.dim)))), costNote()) +
      section(T('od.lb.invoice', 'Commercial invoice'), '<div style="overflow-x:auto"><table class="ztor-table"><thead><tr><th>' + [T('od.lb.inv.name', 'Customs name'), T('od.lb.inv.origin', 'Made in'), T('od.col.qty', 'Qty'), T('od.lb.inv.value', 'Declared value')].map(esc).join('</th><th>') + '</th></tr></thead><tbody>' +
        items.map(function (x) { return '<tr class="ztor-table__row"><td>' + esc(x.goods.customs) + '<div class="text-sub">' + esc(itemName(x)) + '</div></td><td>' + esc(country(x.goods.origin)) + '</td><td>' + x.qty + '</td><td>' + usd(x.goods.value * x.qty * 100) + '</td></tr>'; }).join('') +
        '</tbody></table></div>', '<p class="field__hint">' + esc(T('od.lb.invoice.hint', 'To change these, edit the product’s customs details.')) + '</p>');
  }
  function docRow(title, sub, id) {
    return '<div class="data-list__row"><div class="data-list__row-main"><div class="data-list__body"><div class="data-list__title">' + esc(title) + '</div>' + (sub ? '<div class="data-list__meta">' + esc(sub) + '</div>' : '') + '</div></div>' +
      '<span class="od-pc__acts"><button class="btn btn--ghost btn--sm" type="button" data-lb-doc="print:' + id + '">' + esc(T('od.lb.print', 'Print')) + '</button><button class="btn btn--outline btn--sm" type="button" data-lb-doc="download:' + id + '">' + icon('download') + '<span>' + esc(T('od.lb.download', 'Download')) + '</span></button></span></div>';
  }
  /* 寄到信箱（D606）：這個包裹的兩份文件一起寄。寄送中與結果記在包裹上，關掉彈窗再打開仍看得到；只換這一列，不動還沒存的交寄選擇 */
  function mailRow(p) {
    return '<div class="data-list__row" data-lb-mailrow><div class="data-list__row-main"><div class="data-list__body"><div class="data-list__title">' + esc(T('od.lb.mail', 'Account email')) + '</div>' +
      '<div class="data-list__meta od-lb__mail">' + esc(P.accountEmail) + '</div>' +
      '<div class="data-list__meta od-lb__mail">' + esc(p.mailedAt ? fill(T('od.lb.mail.sent', 'Sent {at}'), { at: p.mailedAt }) : T('od.lb.mail.what', 'Label and invoice in one email')) + '</div>' +
      (p.mailFail ? '<div class="field__error" role="alert">' + esc(T('od.lb.mail.fail', 'Email not sent. Try again.')) + '</div>' : '') + '</div></div>' +
      '<span class="od-pc__acts"><button class="btn btn--outline btn--sm" type="button" data-lb="mail"' + (p.mailing ? ' disabled aria-busy="true"' : '') + '>' + icon('mail') + '<span>' +
      esc(p.mailing ? T('od.lb.mail.sending', 'Sending…') : p.mailedAt ? T('od.lb.mail.again', 'Send again') : T('od.lb.mail.send', 'Send by email')) + '</span></button></span></div>';
  }
  function redrawMail(p) {
    var row = W && W.p === p && modal.querySelector('[data-lb-mailrow]'); if (!row) return;
    var now = document.activeElement, keep = row.contains(now) || now === document.body;
    row.outerHTML = mailRow(p);
    if (window.ztorIcons) window.ztorIcons.applyIcons(modal);
    if (keep) focusOn('[data-lb="mail"]');
  }
  function mail(p) {
    if (p.mailing) return;
    var label = p.events;   /* 每張出貨單各有一份紀錄；取消會換掉，重建後追蹤編號可能相同，所以不比編號 */
    p.mailing = true; p.mailFail = false; redrawMail(p);
    setTimeout(function () {
      if (p.events !== label) return;   /* 寄送途中出貨單被取消：不留寄出紀錄 */
      p.mailing = false;
      p.mailFail = !P.mailDocs(order, p).ok;
      redrawMail(p);
      if (!p.mailFail) toast(fill(T('od.lb.toast.mail', 'Documents sent to {mail}.'), { mail: P.accountEmail }));
    }, 900);
  }
  function step3() {
    var p = W.p, c = P.courier(p.courier), papers = [['a4', 'A4'], ['4x6', '4 × 6 in']], way = '';
    if (p.stage === 'label') {
      if (!c.pickup && !c.dropoff) way = section(T('od.pc.handover', 'Hand-over'), '<p class="field__hint">' + esc(fill(T('od.lb.way.none', 'Hand the parcel over the way {courier} asks.'), { courier: c.name })) + '</p>');
      else {
        var opts = [];
        if (c.pickup) opts.push(['pickup', T('od.lb.way.pickup', 'Schedule a pickup'), c.pickup.fee ? fill(T('od.lb.way.fee', 'Pickup fee {amt}'), { amt: usd(c.pickup.fee * 100) }) : T('od.lb.way.nofee', 'No pickup fee')]);
        if (c.dropoff) opts.push(['dropoff', T('od.pc.handover.dropoff', 'Drop off yourself'), fill(T('od.lb.way.dropoff.sub', 'Take it to a {courier} drop-off point'), { courier: c.name })]);
        way = section(T('od.pc.handover', 'Hand-over'), '<div class="segmented radio-cards" role="radiogroup" aria-label="' + esc(T('od.pc.handover', 'Hand-over')) + '">' + opts.map(function (o) {
          var sel = W.ship === o[0];
          return '<button type="button" class="segmented__btn' + (sel ? ' segmented__btn--active' : '') + '" role="radio" aria-checked="' + sel + '" data-lb-way="' + o[0] + '"><span class="radio-card__text"><span class="radio-card__title">' + esc(o[1]) + '</span><span class="radio-card__sub">' + esc(o[2]) + '</span></span></button>';
        }).join('') + '</div>',
          (W.ship === 'pickup' ? '<div class="field"><label class="field__label" for="od-lb-slot">' + esc(T('od.lb.slot', 'Pickup time')) + ' <span class="field__req">*</span></label><select class="select" id="od-lb-slot" aria-describedby="od-lb-slot-err"' + (W.errs.slot ? ' aria-invalid="true"' : '') + '><option value="">' + esc(T('od.lb.slot.ph', 'Choose a time')) + '</option>' +
            P.slots().map(function (s) { return '<option' + (s === W.slot ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' + errLine('od-lb-slot-err', W.errs.slot, T('od.lb.err.slot', 'Choose a pickup time.')) + '</div>' : ''),
          (p.pickup && p.pickup.type === 'pickup' ? '<button class="btn btn--ghost btn--sm" type="button" data-lb="nopickup">' + esc(T('od.lb.pickup.cancel', 'Cancel pickup')) + '</button>' : ''));
      }
    }
    return (W.docsOnly ? '' : alertBox('success', 'check', T('od.lb.done', 'Label created. Stick it on the box before you hand it over.'))) +
      section(T('od.pc.docs', 'Documents'), '<div class="segmented" role="radiogroup" aria-label="' + esc(T('od.lb.paper', 'Label paper size')) + '">' + papers.map(function (o) {
          var sel = W.paper === o[0];
          return '<button type="button" class="segmented__btn' + (sel ? ' segmented__btn--active' : '') + '" role="radio" aria-checked="' + sel + '" data-lb-paper="' + o[0] + '">' + o[1] + '</button>';
        }).join('') + '</div>', '<div class="data-list">' + docRow(T('od.lb.label', 'Shipping label'), W.paper === 'a4' ? 'A4' : '4 × 6 in', 'label') + docRow(T('od.lb.invoice', 'Commercial invoice'), 'A4', 'invoice') + mailRow(p) + '</div>', trackingField(p)) + way;
  }
  function draw(keep) {
    if (!W) return;
    var body = modal && modal.querySelector('.payout-dialog__body'), top = keep && body ? body.scrollTop : 0;
    var bare = W.docsOnly || W.step === 0;
    var title = W.step === 0 ? (headStep().act === 'create' ? T('od.lb.pick.title', 'Which parcel is this label for?') : T('od.lb.pick.docs', 'Which parcel do you want to open?')) : W.docsOnly ? parcelName(W.p) : T('od.pc.create', 'Create label');
    var quit = '<button class="btn btn--ghost btn--sm" type="button" data-lb="close">' + esc(T('dlg.cancel', 'Cancel')) + '</button>';
    var foot = W.step === 0 ? quit : W.step === 1
      ? (W.picked ? '<button class="btn btn--ghost btn--sm" type="button" data-lb="repick">' + esc(T('od.lb.back', 'Back')) + '</button>' : quit) + '<button class="btn btn--primary btn--sm" type="button" data-lb="next">' + esc(T('wiz.next', 'Next')) + '</button>'
      : W.step === 2
        ? '<button class="btn btn--ghost btn--sm" type="button" data-lb="back"' + (W.busy ? ' disabled' : '') + '>' + esc(T('od.lb.back', 'Back')) + '</button><button class="btn btn--primary btn--sm" type="button" data-lb="buy"' + (W.busy ? ' disabled aria-busy="true"' : '') + '>' + esc(W.busy ? T('od.lb.buying', 'Creating label…') : T('od.pc.create', 'Create label')) + '</button>'
        : '<button class="btn btn--primary btn--sm" type="button" data-lb="done">' + esc(T('od.lb.finish', 'Done')) + '</button>';
    modal.innerHTML = '<div class="payout-dialog' + (W.step === 0 ? '' : ' payout-dialog--wide') + '" role="dialog" aria-modal="true" aria-labelledby="od-lb-title">' +
      '<div class="payout-dialog__head' + (bare ? '' : ' payout-dialog__head--steps') + '"><h3 class="payout-dialog__title" id="od-lb-title">' + esc(title) + '</h3>' + (bare ? '' : stepper()) +
        '<button class="btn btn--icon btn--sm" type="button" data-lb="close" aria-label="' + esc(T('dlg.close', 'Close')) + '"' + (W.busy ? ' disabled' : '') + '>' + icon('x') + '</button></div>' +
      '<div class="payout-dialog__body">' + (W.step === 0 ? step0() : W.step === 1 ? step1() : W.step === 2 ? step2() : step3()) + '</div>' +
      '<div class="payout-dialog__foot"><span class="payout-dialog__foot-actions">' + foot + '</span></div></div>';
    if (window.ztorIcons) window.ztorIcons.applyIcons(modal);
    modal.querySelector('.payout-dialog__body').scrollTop = top;
  }
  var focusOn = function (sel) { var el = modal.querySelector(sel); if (el) el.focus(); };
  function show() { modal.hidden = false; document.body.classList.add('is-modal-open'); }
  function openHead() {
    var h = headStep();
    if (h.list.length > 1) openPick(); else if (h.list.length) (h.act === 'create' ? openCreate : openDocs)(h.list[0], 'head');
  }
  function openPick(no) {
    W = { back: 'head', step: 0, errs: {} };
    draw(); show(); focusOn(no ? '[data-lb-pick="' + no + '"]' : '[data-lb-pick]');
  }
  function openCreate(p, back, picked) {
    var d = P.defaults(order, p);
    W = { p: p, back: back, picked: !!picked, step: 1, kg: d.kg, dim: d.dim.slice(), kgText: String(d.kg), dimText: d.dim.map(String), start: P.quote(p, d.kg, d.dim), errs: {}, fail: '', busy: false, paper: 'a4', ship: '', slot: '' };
    draw(); show(); focusOn('#od-lb-kg');
  }
  function setHandover(p) {
    W.ship = p.pickup ? p.pickup.type : '';   /* 剛建好時兩張都不選：可以先列印、之後再回來安排 */
    W.slot = p.pickup && p.pickup.slot || '';
  }
  function openDocs(p, back) {
    W = { p: p, back: back, step: 3, docsOnly: true, errs: {}, paper: 'a4', ship: '', slot: '' };
    setHandover(p); draw(); show(); focusOn('[data-lb="done"]');
  }
  /* 步驟 1、2 關掉＝不購買、草稿不留（F7）；步驟 3 關掉只是不存交寄方式，出貨單已經建好 */
  function close() {
    if (!W || W.busy) return;
    var no = W.back; W = null;
    modal.hidden = true; modal.innerHTML = ''; document.body.classList.remove('is-modal-open');
    var head = no === 'head' && document.getElementById('od-label-open');
    var btn = head ? (head.hidden ? host.querySelector('[data-pc].btn--primary') || host.querySelector('[data-pc]') : head) : host.querySelector('[data-pc="' + no + '"].btn--primary') || host.querySelector('[data-pc="' + no + '"]');
    /* 頁首按鈕收起時（例：品項都撤銷）；包裹卡若在沒打開的分頁裡也接不到焦點，改落在目前的分頁鈕 */
    if (!btn || !btn.offsetParent) btn = document.querySelector('[role="tab"][data-od-tab-for][aria-selected="true"], [role="tab"][aria-controls^="od-"][aria-selected="true"]');
    if (btn) btn.focus();
  }
  function changed() { render(); onChange(); }

  function next() {
    W.errs = { kg: !(W.kg > 0), dim: !W.dim.every(function (n) { return n > 0; }) };
    if (W.errs.kg || W.errs.dim) { draw(true); focusOn('[aria-invalid="true"]'); return; }
    W.step = 2; W.fail = ''; draw(); focusOn('[data-lb="buy"]');
  }
  function buy() {
    if (W.busy) return;            /* 第一下就鎖住，不會重複購買（F3） */
    W.busy = true; W.fail = ''; draw(true);
    setTimeout(function () {
      var r = P.buy(order, W.p, { kg: W.kg, dim: W.dim });
      W.busy = false;
      if (r.ok) { W.step = 3; setHandover(W.p); changed(); draw(); focusOn('[data-lb-doc="download:label"]'); return; }
      if (r.code === 'weight') { W.step = 1; W.errs = { kg: true, max: r.max }; draw(); focusOn('#od-lb-kg'); return; }
      W.fail = r.code; draw(); focusOn('#od-lb-fail');
    }, 900);
  }
  function done() {
    var p = W.p, c = P.courier(p.courier);
    if (p.stage === 'label' && W.ship && (c.pickup || c.dropoff)) {
      if (W.ship === 'pickup' && !W.slot) { W.errs.slot = true; draw(true); focusOn('#od-lb-slot'); return; }
      var had = JSON.stringify(p.pickup), val = W.ship === 'pickup' ? { type: 'pickup', slot: W.slot } : { type: 'dropoff' };
      P.setPickup(p, val);
      if (JSON.stringify(val) !== had) toast(val.type === 'pickup' ? fill(T('od.lb.toast.pickup', 'Pickup booked for {slot}.'), { slot: val.slot }) : T('od.lb.toast.dropoff', 'Marked as drop off.'));
      changed();
    }
    close();
  }
  function cancel(p) {
    var D = window.ztorDialog;
    D.confirm({
      title: fill(T('od.pc.cancel.title', 'Cancel the label for {parcel}?'), { parcel: parcelName(p) }),
      body: T('od.pc.cancel.body', 'The parcel goes back to To ship and needs a new label.') + (p.pickup && p.pickup.type === 'pickup' ? '\n' + T('od.pc.cancel.pickup', 'The booked pickup is cancelled too.') : '') +
        (p.mailedAt || p.mailing ? '\n' + T('od.pc.cancel.mailed', 'The label already emailed stops working. Don’t use it.') : ''),
      okLabel: T('od.pc.cancel', 'Cancel label'), cancelLabel: T('od.pc.cancel.keep', 'Keep label'), danger: true
    }).then(function (yes) {
      if (!yes) return;
      if (!P.cancelLabel(order, p).ok) {
        D.notice({ title: T('od.pc.cancel.fail', 'This label can’t be cancelled'), body: T('od.pc.cancel.fail.body', 'The courier already has the parcel. Its status here will update soon.') });
        return;
      }
      changed(); toast(T('od.pc.cancel.toast', 'Label cancelled.'));
    });
  }

  document.addEventListener('click', function (e) {
    if (order && e.target.closest('#od-label-open')) { openHead(); return; }
    var a = e.target.closest('[data-pc-act]');
    if (a && host && host.contains(a) && !a.disabled) {
      var p = byNo(a.dataset.pc); if (!p) return;
      if (a.dataset.pcAct === 'create') openCreate(p, p.no);
      else if (a.dataset.pcAct === 'docs') openDocs(p, p.no);
      else cancel(p);
      return;
    }
    if (!W || !modal.contains(e.target)) return;
    if (e.target === modal) { close(); return; }
    var b = e.target.closest('[data-lb]');
    if (b) {
      var act = b.dataset.lb;
      if (act === 'close') close(); else if (act === 'repick') openPick(W.p.no); else if (act === 'next') next(); else if (act === 'buy') buy(); else if (act === 'done') done(); else if (act === 'mail') mail(W.p);
      else if (act === 'nopickup') { P.setPickup(W.p, null); setHandover(W.p); W.errs = {}; changed(); draw(true); focusOn('[data-lb-way]'); toast(T('od.lb.toast.nopickup', 'Pickup cancelled.')); }
      else if (act === 'back') { W.step = 1; W.errs = {}; draw(); focusOn('#od-lb-kg'); }
      return;
    }
    var pick = e.target.closest('[data-lb-pick]');
    if (pick) { (headStep().act === 'create' ? openCreate : openDocs)(byNo(pick.dataset.lbPick), 'head', true); return; }
    var paper = e.target.closest('[data-lb-paper]');
    if (paper) { W.paper = paper.dataset.lbPaper; draw(true); focusOn('[data-lb-paper="' + W.paper + '"]'); return; }
    var way = e.target.closest('[data-lb-way]');
    if (way) { W.ship = way.dataset.lbWay; W.errs.slot = false; draw(true); focusOn('[data-lb-way="' + W.ship + '"]'); return; }
    var doc = e.target.closest('[data-lb-doc]');
    if (doc) {
      var d = doc.dataset.lbDoc.split(':'), name = d[1] === 'label' ? T('od.lb.label', 'Shipping label') : T('od.lb.invoice', 'Commercial invoice');
      toast(fill(d[0] === 'print' ? T('od.lb.toast.print', '{doc} sent to print.') : T('od.lb.toast.download', '{doc} downloaded.'), { doc: name }));
    }
  });
  document.addEventListener('input', function (e) {
    if (!W || W.step !== 1 || !modal.contains(e.target)) return;
    if (e.target.id === 'od-lb-kg') { W.kgText = e.target.value; W.kg = parseFloat(e.target.value) || 0; }
    else if (e.target.dataset.lbDim) { var i = Number(e.target.dataset.lbDim); W.dimText[i] = e.target.value; W.dim[i] = parseFloat(e.target.value) || 0; }
    else return;
    e.target.removeAttribute('aria-invalid');
    var err = document.getElementById(e.target.id === 'od-lb-kg' ? 'od-lb-kg-err' : 'od-lb-dim-err');
    if (e.target.id === 'od-lb-kg' || W.dim.every(function (n) { return n > 0; })) err.hidden = true;
    modal.querySelector('[data-lb-cost]').innerHTML = costHtml();
  });
  document.addEventListener('change', function (e) {
    if (W && e.target.id === 'od-lb-slot') { W.slot = e.target.value; W.errs.slot = false; e.target.removeAttribute('aria-invalid'); document.getElementById('od-lb-slot-err').hidden = true; }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && W && !document.querySelector('.payout-modal--top')) close();
  });

  window.ztorParcelUI = {
    mount: function (o, cb) {
      order = o; onChange = cb || onChange; host = document.getElementById('od-parcels'); modal = document.getElementById('od-label-modal');
      render();
      document.addEventListener('i18n:applied', function () { render(); if (W) draw(true); });
    },
    render: render, name: parcelName
  };
})();
