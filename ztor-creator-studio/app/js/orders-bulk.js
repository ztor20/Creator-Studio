/* ============================================================
   訂單管理的批量處理（D607、D608，5.1.5.3 F5；功能 O45）
   ------------------------------------------------------------
   按篩選列的「批量編輯」→ 清單出現勾選框、底部出現批量列（還不能按）→ 勾選清單列 → 批量列（.sticky-actions--bulk）→ 確認彈窗 → 結果。
   處理完留在編輯中；按「完成」或批量列的 ✕ 離開，勾選清空。
   資料與規則都用單筆那一套：整單撤銷＝orders-store 的 wholeVoidState()／voidWholeOrder()，
   出貨單＝order-parcels 的 of()／cancelLabel()／mailBatch()，這裡只負責挑訂單、列原因、逐筆跑。

   頁面（orders.html）要先給 window.ztorOrdersPage：
     visible()      → 目前篩選結果的訂單編號
     origin()       → 篩選選到的出貨地址 id（沒選＝空字串）
     refresh(ids)   → 這些訂單的資料變了，重畫那幾列、數量與清單
     exportPicked(ids) → 用勾選的訂單開匯出視窗
   清單重新篩選後發 document 事件 'orders:filtered'，不在結果裡的自動取消勾選。

   示範用的失敗（重新整理就重來）：
     重寄訂單信：#ZT-10484 第一次寄不出去
     出貨單寄到信箱：只選 #ZT-10479 時第一次寄不出去
     （撤銷：#ZT-10479 的物流商已收走包裹——D617 起比照已出貨，列在「不會撤銷」，不再有出貨單取消不了的失敗）
   撤銷的費用負擔（D615）：確認視窗整批選一次（支付手續費、換匯手續費、運費），套用到每張訂單的 voidCost；
   實際退款金額每筆記為應退金額（整批沒有逐筆輸入欄）。版本不含 S161 時整段不出現；運費那一選另看 O46。
   D620：待付款的訂單撤銷＝直接取消（沒有產生金流），不套整批選的費用負擔、不記 voidCost；清單那一列寫「待付款，直接取消」，
   這批全是待付款訂單時不出現「費用由誰負擔」。
   ============================================================ */
(function () {
  'use strict';
  var page = window.ztorOrdersPage, S = window.ztorOrders, P = window.ztorParcels, SH = window.ztorShipping;
  var list = document.querySelector('[data-orders-list]');
  if (!page || !S || !list) return;

  var editBtn = document.querySelector('[data-orders-edit]'), exportBtn = document.querySelector('[data-orders-export]');
  var editing = false, picked = new Set(), bar = null, modal = null, W = null, opener = null, failedOnce = {};
  var T = function (k, f) { return (window.i18nT && window.i18nT(k)) || f; };
  var fill = function (s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : o[k]; }); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var icon = function (n) { return '<i data-lucide="' + n + '" class="ztor-icon"></i>'; };
  var feat = function (id) { var d = window.ztorDevState; return !(d && d.featOn) || d.featOn(id); };
  var on = function () { return feat('O45'); };
  var isAdmin = function () { return !!(window.ztorCreator && window.ztorCreator.adminScope && window.ztorCreator.adminScope()); };
  var labelsOn = function () { return !!P && !!SH && SH.on(); };
  var orders = function () { return page.visible().filter(function (id) { return picked.has(id); }).map(S.get).filter(Boolean); };
  var toast = function (s, tone) { if (window.ztorToast) window.ztorToast.show(s, { tone: tone || 'success' }); };
  var paint = function (el) {
    if (window.ztorIcons) window.ztorIcons.applyIcons(el);
  };

  /* ── 勾選 ───────────────────────────────────────── */
  function sync() {
    if (!on()) editing = false;
    if (!editing) picked.clear();
    var ids = page.visible();
    var inView = new Set(ids);
    picked.forEach(function (id) { if (!inView.has(id)) picked.delete(id); });
    list.classList.toggle('product-list--select', editing);
    editBtn.textContent = editing ? T('orders.bulk.done', 'Done') : T('orders.bulk.edit', 'Bulk edit');
    exportBtn.hidden = editing;
    if (!editing) editBtn.parentNode.style.minWidth = '';
    list.querySelectorAll('[data-order-pick]').forEach(function (c) { c.checked = picked.has(c.value); });
    document.querySelectorAll('[data-orders-pickall]').forEach(function (c) {
      c.checked = ids.length > 0 && picked.size === ids.length;
      c.indeterminate = picked.size > 0 && picked.size < ids.length;
    });
    var narrow = document.querySelector('[data-orders-pickall-row]');
    if (narrow) {
      narrow.hidden = !editing || !ids.length;
      narrow.querySelector('.zcheck__label').textContent = fill(T('orders.bulk.all', 'Select all {n}'), { n: ids.length });
    }
    drawBar();
  }
  /* 焦點留在批量列：有勾選時放「取消選取」，沒有時放 ✕。不放回清單的全選——那會把畫面捲回頂端，按一下空白鍵就變成全選 */
  function focusBar() { bar.querySelector(picked.size ? '[data-bulk="clear"]' : '[data-bulk="exit"]').focus({ preventScroll: true }); }
  function setEditing(v) {
    /* 匯出收起後動作群保留原本的寬度：中等寬度下工作列才不會從兩排縮成一排、按鈕從游標下跑掉 */
    var acts = editBtn.parentNode;
    if (v) acts.style.minWidth = Math.ceil(acts.getBoundingClientRect().width) + 'px';
    editing = v;
    document.querySelectorAll('details.dropdown[open]').forEach(function (d) { d.removeAttribute('open'); });
    sync();
    editBtn.focus({ preventScroll: true });
  }
  editBtn.addEventListener('click', function () { setEditing(!editing); });
  list.addEventListener('change', function (e) {
    var c = e.target.closest('[data-order-pick]');
    if (!c) return;
    if (c.checked) picked.add(c.value); else picked.delete(c.value);
    sync();
  });
  document.addEventListener('change', function (e) {
    if (!e.target.matches('[data-orders-pickall]')) return;
    picked.clear();
    if (e.target.checked) page.visible().forEach(function (id) { picked.add(id); });
    sync();
  });

  /* ── 批量列 ─────────────────────────────────────── */
  function actions() {
    var why = function (k, f) { return isAdmin() ? '' : T(k, f); };
    var out = [];
    if (labelsOn()) {
      out.push({ act: 'mail', ic: 'mail', text: T('orders.bulk.mail', 'Email to me'), full: T('orders.bulk.mail.full', 'Email labels to me'), doc: true });
      out.push({ act: 'print', ic: 'printer', text: T('orders.bulk.print', 'Print'), full: T('orders.bulk.print.full', 'Print labels'), doc: true });
      out.push({ act: 'download', ic: 'download', text: T('orders.bulk.download', 'Download'), full: T('orders.bulk.download.full', 'Download labels'), doc: true });
    }
    out.push({ act: 'export', ic: 'upload', text: T('orders.btn.export', 'Export') });
    if (feat('O37')) out.push({ act: 'resend', ic: 'mail', text: T('od.resend.btn', 'Resend order email'), why: why('od.resend.why.admin', 'Only an Admin can resend order emails. Contact an Admin.') });
    if (feat('O38')) out.push({ act: 'void', ic: 'ban', text: T('orders.bulk.void', 'Void orders'), danger: true, why: why('od.void.why.admin', 'Requires the Admin role') });
    return out;
  }
  function menuItem(a, note) {
    return '<button class="dropdown__item' + (a.danger ? ' dropdown__item--danger' : '') + '" type="button" role="menuitem" data-bulk="' + a.act + '"' + (a.why ? ' disabled title="' + esc(a.why) + '"' : '') + '>' +
      icon(a.ic) + '<span>' + esc(note && a.full || a.text) + '</span></button>' + (note && a.why ? '<div class="dropdown__note">' + esc(a.why) + '</div>' : '');
  }
  /* 一筆都沒勾時全部停用，原因寫「先勾選訂單」；有勾時只停用沒有權限的 */
  function off(why, n) { var s = why || (n ? '' : T('orders.bulk.first', 'Select orders first')); return s ? ' disabled title="' + esc(s) + '"' : ''; }
  function menu(cls, label, items, note, empty) {
    if (empty) return '<button class="btn btn--outline' + (cls ? ' ' + cls : '') + '" type="button"' + off('', 0) + '><span>' + esc(label) + '</span>' + icon('chevron-up') + '</button>';
    return '<details class="dropdown dropdown--up ' + cls + '"><summary class="btn btn--outline">' + '<span>' + esc(label) + '</span>' + icon('chevron-up') + '</summary>' +
      '<div class="dropdown__menu" role="menu">' + items.map(function (a) { return menuItem(a, note); }).join('') + '</div></details>';
  }
  function drawBar() {
    var n = picked.size, total = page.visible().length, main = document.querySelector('.main');
    if (!editing) {
      if (bar && !bar.hidden) { bar.hidden = true; main.removeAttribute('data-sticky-pad'); main.style.removeProperty('--sticky-actions-pad'); }
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'sticky-actions sticky-actions--bulk';
      bar.hidden = true;
      bar.setAttribute('role', 'region');
      bar.innerHTML = '<div class="sticky-actions__inner"><div class="sticky-actions__lead"><button class="btn btn--ghost btn--icon" type="button" data-bulk="exit">' + icon('x') + '</button><span class="sticky-actions__count" role="status"></span>' +
        '<button class="btn btn--ghost" type="button" data-bulk="clear"></button><button class="btn btn--ghost sticky-actions__all" type="button" data-bulk="all"></button></div><div class="sticky-actions__set"></div></div>';
      document.body.appendChild(bar);
    }
    bar.setAttribute('aria-label', T('orders.bulk.bar', 'Bulk actions'));
    bar.querySelector('.sticky-actions__count').textContent = n ? fill(T('orders.bulk.n', '{n} selected'), { n: n }) : T('orders.bulk.n0', 'None selected');
    var exit = bar.querySelector('[data-bulk="exit"]'), clear = bar.querySelector('[data-bulk="clear"]'), all = bar.querySelector('[data-bulk="all"]');
    exit.title = T('orders.bulk.exit', 'Exit bulk edit');
    exit.setAttribute('aria-label', exit.title);
    clear.textContent = T('orders.bulk.clear', 'Clear');
    clear.hidden = !n;
    all.textContent = fill(T('orders.bulk.all', 'Select all {n}'), { n: total });
    all.hidden = !!n || !total;
    /* 只有身分、版本、語言，或「有沒有勾選」變了才重畫按鈕：連續勾選時不會關掉打開中的選單 */
    var list = actions(), key = JSON.stringify([list, !n]), set = bar.querySelector('.sticky-actions__set');
    if (bar.dataset.key !== key) {
      bar.dataset.key = key;
      var docs = list.filter(function (a) { return a.doc; });
      set.innerHTML = '<div class="sticky-actions__wide">' +
        (docs.length ? menu('', T('od.lb.label', 'Shipping label'), docs, false, !n) : '') +
        list.filter(function (a) { return !a.doc; }).map(function (a) {
          return '<button class="btn ' + (a.danger ? 'btn--soft btn--destructive' : 'btn--outline') + '" type="button" data-bulk="' + a.act + '"' + off(a.why, n) + '>' + icon(a.ic) + '<span>' + esc(a.text) + '</span></button>';
        }).join('') + '</div>' +
        menu('sticky-actions__narrow', T('orders.bulk.menu', 'Actions'), list, true, !n);
      paint(bar);
    }
    if (bar.hidden) {
      bar.hidden = false;
      bar.setAttribute('data-enter', '');
      requestAnimationFrame(function () { bar.removeAttribute('data-enter'); });
    }
    place();
  }
  /* 左右貼齊主內容區（避開側欄），並把清單底部墊高，最後一列不會被批量列蓋住；算法同 js/sticky-actions.js */
  function place() {
    if (!bar || bar.hidden) return;
    var main = document.querySelector('.main'), box = main.getBoundingClientRect();
    var inner = /auto|scroll/.test(getComputedStyle(main).overflowY) && main.scrollHeight > main.clientHeight;
    bar.style.left = Math.max(0, Math.round(box.left)) + 'px';
    bar.style.right = Math.max(0, Math.round(window.innerWidth - box.right)) + 'px';
    bar.style.bottom = inner ? Math.max(0, Math.round(window.innerHeight - box.bottom)) + 'px' : '0px';
    main.setAttribute('data-sticky-pad', '');
    main.style.setProperty('--sticky-actions-pad', bar.offsetHeight + 'px');
  }
  window.addEventListener('resize', place, { passive: true });
  document.addEventListener('ztor:navmode-changed', function () { setTimeout(place, 0); });

  /* ── 挑出會處理與不會處理的 ─────────────────────── */
  var WHY = {
    unpaid:    ['orders.bulk.why.unpaid', 'Not paid yet'],
    expired:   ['orders.bulk.why.expired', 'Expired'],
    cancelled: ['orders.bulk.why.cancelled', 'Already cancelled'],
    nomail:    ['orders.bulk.why.nomail', 'No buyer email'],
    nolabel:   ['orders.bulk.why.nolabel', 'No label created yet'],
    gone:      ['orders.bulk.why.gone', 'Already shipped'],
    noparcel:  ['orders.bulk.why.noparcel', 'Nothing to ship'],
    fulfilled: ['orders.bulk.why.fulfilled', 'An item is already fulfilled'],
    voided:    ['orders.bulk.why.voided', 'Some items are already voided. Void the rest in the order.'],
    ticket:    ['orders.bulk.why.ticket', 'Has tickets. Void them in the event.'],
    done:      ['orders.bulk.why.done', 'Nothing left to void'],
    collected: ['orders.bulk.why.collected', 'Already collected by the courier'],
    oldlabel:  ['orders.bulk.why.oldlabel', 'Label created over 6 months ago'],   /* UIA-378〔推導〕 */
    shipped:   ['orders.bulk.why.shipped', 'Already shipped'],   /* D617：有包裹已出貨（物流商已收件比照）的訂單不能撤銷 */
    bounce:    ['orders.bulk.why.bounce', 'Email not sent']
  };
  var parcelTag = function (o, p, many) { return '#' + o.id + (many ? ' · ' + fill(T('od.pc.name', 'Parcel {n}'), { n: p.no }) : ''); };
  function split(act) {
    var go = [], skip = [], add = function (why, tag) { skip.push({ why: why, tag: tag }); };
    orders().forEach(function (o) {
      var tag = '#' + o.id;
      if (act === 'void') { var st = S.wholeVoidState(o); return st === 'ok' ? go.push({ o: o }) : add(st, tag); }
      if (o.pay === 'expired') return add('expired', tag);
      if (S.isCancelled(o)) return add('cancelled', tag);
      if (o.pay === 'unpaid') return add('unpaid', tag);
      if (act === 'resend') {
        return o.buyer && o.buyer.contact ? go.push({ o: o }) : add('nomail', tag);
      }
      var from = page.origin();
      var all = P.enabled(o) ? P.of(o).filter(function (p) { return P.items(o, p).length; }) : [];
      var mine = all.filter(function (p) { return !from || p.from.id === from; });
      if (!mine.length) return add('noparcel', tag);
      mine.forEach(function (p) {
        var t = parcelTag(o, p, all.length > 1);
        if (p.stage === 'label') go.push({ o: o, p: p, tag: t }); else add(p.stage === 'toship' ? 'nolabel' : 'gone', t);
      });
    });
    if (act !== 'void' && act !== 'resend') go.sort(function (a, b) { return a.p.from.id === b.p.from.id ? 0 : a.p.from.id < b.p.from.id ? 1 : -1; });
    return { go: go, skip: skip };
  }
  /* 要在 Stripe 退款的只有真的收過錢的訂單：免費與未付款不算 */
  var needRefund = function () { return W.go.filter(function (x) { return !x.o.free && x.o.pay !== 'unpaid'; }).length; };
  var labelsOf = function (o) { return labelsOn() && P.enabled(o) ? P.of(o).filter(function (p) { return p.stage === 'label' && P.items(o, p).length; }) : []; };

  /* ── 費用由誰負擔（D615）：整批選一次，套用到每張訂單；選項與預設同訂單詳情的撤銷彈窗（D611） ── */
  var WHO = ['artist', 'fan', 'ztor'], WHO_FB = { artist: 'Creator', fan: 'Buyer', ztor: 'Ztor' };
  var COST_KEY = { payment: 'od.void.cost.payment', fx: 'od.void.cost.fx', shipping: 'od.void.cost.ship' };
  var COST_FB = { payment: 'Payment fee', fx: 'Currency swap fee', shipping: 'Shipping' };
  var HINT_KEY = { payment: 'od.void.cost.payment.', fx: 'od.void.cost.fx.', shipping: 'od.void.cost.ship.' };
  var HINT_FB = {
    payment: { artist: 'The creator doesn\u2019t get the payment fee back. The buyer gets a full refund.', fan: 'The payment fee goes back to the creator and comes out of the buyer\u2019s refund.', ztor: 'The payment fee goes back to the creator and the buyer gets a full refund \u2014 Ztor absorbs it. No refund service fee.' },
    fx: { artist: 'The buyer gets the swap fee back. It comes out of the creator\u2019s earnings at the order\u2019s locked rate.', fan: 'The buyer doesn\u2019t get the swap fee back.', ztor: 'The buyer gets the swap fee back. Ztor absorbs it.' },
    shipping: { artist: 'Shipping is refunded to the buyer and comes out of the creator\u2019s earnings.', fan: 'Shipping isn\u2019t refunded.', ztor: 'Shipping is refunded to the buyer. Ztor absorbs it.' }
  };
  var costOn = function () { return feat('S161'); };
  var hasFx = function (o) { return !!(o.fx && o.fx.swap && o.fx.swap.n > 0); };
  /* 這張訂單整單撤銷要退的運費（D616：每個包裹都會全部撤銷，金額＝各包裹運費加總）；版本不含 O46 時不算；release2.4 沒有包裹資料，整單撤銷＝全部寄送品項都撤，算整張訂單的運費（D622） */
  var shipOf = function (o) { return feat('O46') ? S.voidShipOf(o, o.items) : { c: 0, parcels: [] }; };
  var moneyOf = function (o, c) { var d = o.dec != null ? o.dec : 2; return (c < 0 ? '\u2212' : '') + (o.cur || '$') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  function costFor(o) {
    var sv = shipOf(o), ship = sv.c > 0;
    return { sv: sv, cost: { payment: W.cost.payment, fx: hasFx(o) ? W.cost.fx : null, shipping: ship ? W.cost.shipping : null } };
  }
  /* 撤銷前算好、撤銷後寫進每個品項（同訂單詳情 costRecord；實際退款＝應退金額） */
  var noMoney = function (o) { return !!(S.voidNoMoney && S.voidNoMoney(o)); };   /* D620 */
  function costRecord(o) {
    if (!costOn() || noMoney(o)) return null;
    var f = costFor(o), c = f.cost, parcels = c.shipping ? f.sv.parcels.slice() : null;
    if (o.free) return c.shipping ? { payment: 'artist', fx: null, shipping: c.shipping, shipParcels: parcels, refundWaived: false, dueRefund: '', actualRefund: '', whole: true } : null;
    var due = moneyOf(o, S.voidQuote(o, o.items, c, { ship: !!c.shipping }).dueRefundC);
    return { payment: c.payment, fx: c.fx, shipping: c.shipping, shipParcels: parcels, refundWaived: c.payment === 'ztor', dueRefund: due, actualRefund: due, dutiesC: S.voidShipOf(o, o.items).dutiesC, whole: true };
  }
  function dueText(o) {
    if (!costOn() || o.free || noMoney(o)) return '';
    var f = costFor(o);
    return fill(T('od.void.rec.due', 'Due {amt}'), { amt: moneyOf(o, S.voidQuote(o, o.items, f.cost, { ship: !!f.cost.shipping }).dueRefundC) });
  }
  function costPick() {
    var go = W.go.filter(function (x) { return !noMoney(x.o); });   /* D620：待付款訂單直接取消，不算進費用負擔 */
    if (!go.length) return '';
    var kinds = ['payment'];
    if (go.some(function (x) { return hasFx(x.o); })) kinds.push('fx');
    if (go.some(function (x) { return shipOf(x.o).c > 0; })) kinds.push('shipping');
    if (go.every(function (x) { return x.o.free; })) kinds = kinds.filter(function (k) { return k === 'shipping'; });   /* 免費訂單只剩運費一選 */
    if (!kinds.length) return '';
    return block(T('od.void.cost.title', 'Who covers the fees'), kinds.map(function (k) {
      var lab = T(COST_KEY[k], COST_FB[k]);
      return '<div class="field"><span class="field__label">' + esc(lab) + '</span>' +
        '<div class="segmented" role="radiogroup" aria-label="' + esc(lab) + '">' + WHO.map(function (w) {
          var sel = W.cost[k] === w;
          return '<button type="button" class="segmented__btn' + (sel ? ' segmented__btn--active' : '') + '" role="radio" aria-checked="' + sel + '" data-bulk-cost="' + k + '" data-bulk-who="' + w + '">' + esc(T('od.void.cost.who.' + w, WHO_FB[w])) + '</button>';
        }).join('') + '</div>' +
        '<div class="field__hint">' + esc(T(HINT_KEY[k] + W.cost[k], HINT_FB[k][W.cost[k]])) + '</div></div>';
    }).join('') + '<div class="field__hint">' + esc(T('orders.bulk.void.cost.note', 'Applies to every order here. Each refund is recorded as the amount due.')) + '</div>');
  }

  /* ── 彈窗 ───────────────────────────────────────── */
  var PEEK = 5, PRESETS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
  var PRESET_EN = ['Buyer requested cancellation by email', "Out of stock — can't be supplied", 'Duplicate order', 'Payment issue or suspected fraud', 'Listing or price error', 'Redemption session cancelled or changed', 'Not collected by the pickup deadline', 'Ticket exchange'];
  var row = function (title, meta) { return '<div class="data-list__row"><div class="data-list__row-main"><div class="data-list__body"><div class="data-list__title">' + esc(title) + '</div>' + (meta ? '<div class="data-list__meta">' + esc(meta) + '</div>' : '') + '</div></div></div>'; };
  var block = function (label, html) { return '<div class="field">' + (label ? '<div class="field__label">' + esc(label) + '</div>' : '') + html + '</div>'; };
  var alertRow = function (tone, ic, text) { return '<div class="alert alert--row alert--' + tone + '" role="note"><span class="alert__icon">' + icon(ic) + '</span><div class="alert__body"><div class="alert__title">' + esc(text) + '</div></div></div>'; };
  /* 同一個原因的訂單收成一列，選很多筆時也不會把確認內容推得很遠 */
  function grouped(items) {
    var by = {};
    items.forEach(function (x) { (by[x.why] = by[x.why] || []).push(x.tag); });
    return '<div class="data-list">' + Object.keys(by).map(function (k) { return row(T(WHY[k][0], WHY[k][1]), by[k].join(', ')); }).join('') + '</div>';
  }
  function goList() {
    var rows = W.go.map(function (x) {
      if (W.act === 'void') {
        var due = noMoney(x.o) && costOn() ? T('orders.bulk.void.unpaid', 'Unpaid — cancelled directly, no fees') : dueText(x.o);
        return row('#' + x.o.id + ' · ' + x.o.buyer.name, x.o.total + (due ? ' · ' + due : ''));
      }
      if (W.act === 'resend') return row('#' + x.o.id + ' · ' + x.o.buyer.name, x.o.buyer.contact);
      return row(x.tag, T(x.p.from.key, x.p.from.name) + ' · ' + P.courier(x.p.courier).name);
    });
    var cut = !W.all && rows.length > PEEK;
    return '<div class="data-list" data-bulk-go tabindex="-1">' + (cut ? rows.slice(0, PEEK) : rows).join('') + '</div>' +
      (cut ? '<button class="btn btn--ghost btn--sm" type="button" data-bulk="more">' + esc(fill(T('csv.log.all', 'Show all {n}'), { n: rows.length })) + '</button>' : '');
  }
  function text() {
    var n = W.go.length, a = W.act, k = a === 'void' ? 'void' : a === 'resend' ? 'resend' : a;
    var t = {
      void:     [T('orders.bulk.void.title', 'Void orders ({n})'), T('orders.bulk.void.go', 'Void {n}'), T('orders.bulk.void.what', 'Orders to void'), T('orders.bulk.void.skip', 'Won’t be voided')],
      resend:   [T('orders.bulk.resend.title', 'Resend order emails ({n})'), T('od.resend.send', 'Send'), T('orders.bulk.resend.what', 'Sends to'), T('orders.bulk.resend.skip', 'Won’t be sent')],
      mail:     [T('orders.bulk.mail.title', 'Email labels ({n})'), T('od.resend.send', 'Send'), T('orders.bulk.docs.what', 'Labels'), T('orders.bulk.docs.skip', 'Not included')],
      print:    [T('orders.bulk.print.title', 'Print labels ({n})'), T('od.lb.print', 'Print'), T('orders.bulk.docs.what', 'Labels'), T('orders.bulk.docs.skip', 'Not included')],
      download: [T('orders.bulk.download.title', 'Download labels ({n})'), T('od.lb.download', 'Download'), T('orders.bulk.docs.what', 'Labels'), T('orders.bulk.docs.skip', 'Not included')]
    }[k];
    return t.map(function (s) { return fill(s, { n: n }); });
  }
  function paperPick() {
    return block(T('od.lb.paper', 'Label paper size'), '<div class="segmented" role="radiogroup" aria-label="' + esc(T('od.lb.paper', 'Label paper size')) + '">' + [['a4', 'A4'], ['4x6', '4 × 6 in']].map(function (o) {
      var sel = W.paper === o[0];
      return '<button type="button" class="segmented__btn' + (sel ? ' segmented__btn--active' : '') + '" role="radio" aria-checked="' + sel + '" data-bulk-paper="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>');
  }
  function voidBody() {
    var hint = function (s) { return '<div class="field__hint">' + esc(s) + '</div>'; };
    var labels = [], codes = false, stock = false, bky = false;
    W.go.forEach(function (x) {
      labels = labels.concat(labelsOf(x.o));
      x.o.items.forEach(function (it) {
        if ((it.mode === 'pickup' && it.units && it.units.length) || (it.mode === 'bundle' && S.unitSummary(it).total > 0)) codes = true;
        if (it.mode !== 'digital') stock = true;
        if (it.mode === 'bundle' && x.o.event && x.o.event.bky) bky = true;
      });
    });
    var refund = needRefund();
    return block(T('od.void.effects', 'What voiding does'),
        hint(T('orders.bulk.void.e.status', 'These orders become Cancelled. Buyers aren’t emailed.')) +
        (labels.length ? hint(T('orders.bulk.void.e.label', 'Labels are cancelled first.') + (labels.some(function (p) { return p.mailedAt; }) ? ' ' + T('od.pc.cancel.mailed', 'The label already emailed stops working. Don’t use it.') : '')) : '') +
        (codes ? hint(T('orders.bulk.void.e.codes', 'Pickup codes stop working immediately.')) : '') +
        (stock ? hint(T('od.void.effect.stock', 'Stock goes back to the lock it was sold from, or to unlocked stock if that lock is gone.')) : '') +
        (bky ? hint(T('orders.bulk.void.e.bky', 'Bundle tickets are voided in bookyay too. If one can’t be voided there, that order isn’t voided.')) : '')) +
      (costOn() ? costPick() : '') +
      '<div>' + (refund ? alertRow('warning', 'banknote', costOn() ? T('orders.bulk.void.stripe', 'Refund the buyers in Stripe first. The amount due is listed next to each order above. Voiding moves no money and never calls Stripe.') : T('orders.bulk.void.stripe.old', 'Refund the buyers in Stripe first. Voiding moves no money and never calls Stripe.')) : '') +
        alertRow('error', 'alert-triangle', T('orders.bulk.void.irrev', 'There’s no undo. Voided orders can’t be reinstated.')) + '</div>' +
      '<div class="field"><label class="field__label" for="ord-bulk-reason">' + esc(T('od.void.reason.label', 'Reason')) + '</label>' +
        '<textarea class="textarea" id="ord-bulk-reason" rows="2" placeholder="' + esc(T('orders.bulk.void.reason.ph', 'Saved on every order here, for Admin only.')) + '">' + esc(W.reason) + '</textarea>' +
        '<div class="field__hint">' + esc(T('od.void.reason.hint', 'Or pick a preset — you can still edit it.')) + '</div>' +
        '<div class="chip-group">' + PRESETS.map(function (p, i) { return '<button class="chip' + (W.preset === p ? ' chip--active' : '') + '" type="button" data-bulk-preset="' + p + '">' + esc(T('od.void.reason.' + p, PRESET_EN[i])) + '</button>'; }).join('') + '</div></div>' +
      (refund ? '<div class="field"><label class="zcheck"><span class="zcheck__control"><input class="zcheck__input" type="checkbox" id="ord-bulk-refund" aria-describedby="ord-bulk-refund-err"' + (W.refund ? ' checked' : '') + (W.err ? ' aria-invalid="true"' : '') + '><span class="zcheck__box"></span></span>' +
        '<span class="zcheck__label">' + esc(fill(T('orders.bulk.void.refund', 'Refunds are done in Stripe for every paid order here ({n})'), { n: refund })) + '</span></label>' +
        '<div class="field__error" id="ord-bulk-refund-err"' + (W.err ? '' : ' hidden') + '>' + esc(T('orders.bulk.void.refund.err', 'Finish the refunds, then tick this.')) + '</div></div>' : '');
  }
  function body() {
    if (W.fails) return grouped(W.fails);
    var t = text(), a = W.act, html = '';
    if (!W.go.length) return '<p class="field__hint">' + esc(T('orders.bulk.none', 'None of the selected orders can be processed.')) + '</p>' + grouped(W.skip);
    if (a === 'mail') html += block(T('od.lb.mail', 'Account email'), '<div class="data-list__title ord-bulk__mail">' + esc(P.accountEmail) + '</div><div class="field__hint">' + esc(T('orders.bulk.mail.what', 'One email with two PDFs: labels and commercial invoices.')) + '</div>');
    if (a === 'resend') html += '<p class="field__hint">' + esc(T('orders.bulk.resend.note', 'Sends the order confirmation. Orders with tickets also get their e-tickets.')) + '</p>';
    html += block(t[2], goList());
    if (W.skip.length) html += block(t[3], grouped(W.skip));
    if (a === 'mail' || a === 'print' || a === 'download') html += paperPick();
    if (a === 'void') html += voidBody();
    if (W.mailFail) html += '<div role="alert">' + alertRow('error', 'alert-triangle', T('od.lb.mail.fail', 'Email not sent. Try again.')) + '</div>';
    return html;
  }
  function draw() {
    var none = !W.go.length, t = text(), res = !!W.fails;
    var title = res ? fill(W.done ? T('orders.bulk.res.some', '{ok} done, {no} not done') : T('orders.bulk.res.none', '{no} not done'), { ok: W.done, no: W.fails.length }) : none ? T('orders.bulk.none.title', 'Nothing to process') : t[0];
    var close = '<button class="btn btn--ghost btn--sm" type="button" data-bulk="close"' + (W.busy ? ' disabled' : '') + '>' + esc(res || none ? T('csv.close', 'Close') : T('od.void.cancel', 'Cancel')) + '</button>';
    var go = none ? '' : res ? '<button class="btn btn--primary btn--sm" type="button" data-bulk="failed">' + esc(T('orders.bulk.res.pick', 'Select these orders')) + '</button>'
      : '<button class="btn ' + (W.act === 'void' ? 'btn--soft btn--destructive' : 'btn--primary') + ' btn--sm" type="button" data-bulk="run"' + (W.busy ? ' disabled aria-busy="true"' : '') + '>' + esc(W.busy ? T('orders.bulk.busy', 'Working…') : t[1]) + '</button>';
    var scroll = modal.querySelector('.payout-dialog__body'), top = scroll.scrollTop;
    modal.querySelector('.payout-dialog__title').textContent = title;
    modal.querySelector('.payout-dialog__head .btn').disabled = !!W.busy;
    modal.querySelector('.payout-dialog__head .btn').setAttribute('aria-label', T('csv.close', 'Close'));
    scroll.innerHTML = '<div class="ord-bulk">' + body() + '</div>';
    scroll.querySelectorAll('input, textarea, .ord-bulk button').forEach(function (el) { if (W.busy) el.disabled = true; });
    modal.querySelector('.payout-dialog__foot').innerHTML = close + go;
    paint(modal);
    scroll.scrollTop = top;
  }
  var focusOn = function (sel) { var el = modal.querySelector(sel); if (el) el.focus(); };
  function open(act, from) {
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'payout-modal';
      modal.id = 'ord-bulk-modal';
      modal.hidden = true;
      modal.innerHTML = '<div class="payout-dialog payout-dialog--narrow" role="dialog" aria-modal="true" aria-labelledby="ord-bulk-title"><div class="payout-dialog__head"><h3 class="payout-dialog__title" id="ord-bulk-title"></h3>' +
        '<button class="btn btn--icon btn--sm" type="button" data-bulk="close">' + icon('x') + '</button></div><div class="payout-dialog__body"></div><div class="payout-dialog__foot"></div></div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    }
    var s = split(act);
    opener = from;
    W = { act: act, go: s.go, skip: s.skip, paper: 'a4', reason: '', preset: '', refund: false, err: false, busy: false, all: false, mailFail: false, fails: null, done: 0,
          cost: { payment: 'artist', fx: 'fan', shipping: 'ztor' } };   /* D615 預設同訂單詳情（D611；運費 Ztor，D622 定案） */
    modal.hidden = false;
    document.body.classList.add('is-modal-open');
    draw();
    modal.querySelector('.payout-dialog__body').scrollTop = 0;
    focusOn(W.go.length && act !== 'void' ? '[data-bulk="run"]' : '.payout-dialog__foot [data-bulk="close"]');
  }
  function close() {
    if (!W || W.busy) return;
    modal.hidden = true;
    document.body.classList.remove('is-modal-open');
    W = null;
    /* 焦點回到開啟的地方；勾選已清空、動作停用時留在批量列 */
    var back = opener && opener.isConnected && opener.offsetParent !== null && !opener.disabled ? opener : [].filter.call(bar.querySelectorAll('summary'), function (s) { return s.offsetParent !== null; })[0];
    if (back) back.focus({ preventScroll: true }); else focusBar();
  }

  /* ── 執行 ───────────────────────────────────────── */
  function runOne(x) {
    var o = x.o;
    if (W.act === 'void') {
      /* D617：已出貨、物流商已收件的訂單在 split() 就列進「不會撤銷」，這裡的出貨單一定取消得了 */
      var rec = costRecord(o);   /* 撤銷前算：voidShipOf 要看撤銷前的狀態 */
      labelsOf(o).forEach(function (p) { P.cancelLabel(o, p); });
      if (!S.voidWholeOrder(o, W.reason.trim())) return 'fulfilled';
      if (rec) o.items.forEach(function (it) { it.voidCost = Object.assign({}, rec); });
      return '';
    }
    if (o.id === 'ZT-10484' && !failedOnce.resend) { failedOnce.resend = true; return 'bounce'; }
    (o.mailLog = o.mailLog || []).push({ at: S.nowTw(), by: 'admin', to: o.buyer.contact });
    return '';
  }
  function run() {
    var a = W.act, n = W.go.length;
    if (W.busy) return;
    if (a === 'print' || a === 'download') {
      W.busy = false; close();
      toast(fill(a === 'print' ? T('orders.bulk.print.toast', 'Labels sent to print ({n}).') : T('orders.bulk.download.toast', 'Labels downloaded ({n}).'), { n: n }));
      return;
    }
    if (a === 'void' && needRefund() && !W.refund) { W.err = true; draw(); focusOn('#ord-bulk-refund'); return; }
    W.busy = true; W.mailFail = false; draw();
    setTimeout(function () {
      W.busy = false;
      if (a === 'mail') {
        if (n === 1 && W.go[0].o.id === 'ZT-10479' && !failedOnce.mail) { failedOnce.mail = true; W.mailFail = true; draw(); focusOn('[data-bulk="run"]'); return; }
        P.mailBatch(W.go.map(function (x) { return x.p; }));
        close();
        toast(fill(T('orders.bulk.mail.toast', 'Labels sent to {mail} ({n}).'), { n: n, mail: P.accountEmail }));
        return;
      }
      var ids = W.go.map(function (x) { return x.o.id; }), fails = [];
      W.go.forEach(function (x) { var why = runOne(x); if (why) fails.push({ why: why, tag: '#' + x.o.id, id: x.o.id }); });
      picked.clear();
      page.refresh(ids);
      if (fails.length) { W.fails = fails; W.done = n - fails.length; draw(); focusOn('[data-bulk="failed"]'); return; }
      close();
      toast(fill(a === 'void' ? T('orders.bulk.void.toast', 'Orders voided ({n}).') : T('orders.bulk.resend.toast', 'Order emails resent ({n}).'), { n: n }));
    }, 900);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-bulk]');
    if (b && !b.disabled) {
      var act = b.dataset.bulk, menuEl = b.closest('details.dropdown');
      if (act === 'exit') setEditing(false);
      else if (act === 'all') { page.visible().forEach(function (id) { picked.add(id); }); sync(); focusBar(); }
      else if (act === 'clear') { picked.clear(); sync(); focusBar(); }
      else if (act === 'close') close();
      else if (act === 'run') run();
      else if (act === 'more') { W.all = true; draw(); focusOn('[data-bulk-go]'); }
      else if (act === 'failed') { var ids = W.fails.map(function (f) { return f.id; }); close(); page.visible().forEach(function (id) { if (ids.indexOf(id) >= 0) picked.add(id); }); sync(); focusBar(); }
      else if (act === 'export') page.exportPicked(orders().map(function (o) { return o.id; }));
      else open(act, menuEl ? menuEl.querySelector('summary') : b);
      return;
    }
    var pp = e.target.closest && e.target.closest('[data-bulk-paper]');
    if (pp && W) { W.paper = pp.dataset.bulkPaper; draw(); focusOn('[data-bulk-paper="' + W.paper + '"]'); return; }
    var cb = e.target.closest && e.target.closest('[data-bulk-cost]');
    if (cb && W) { W.cost[cb.dataset.bulkCost] = cb.dataset.bulkWho; draw(); focusOn('[data-bulk-cost="' + cb.dataset.bulkCost + '"][data-bulk-who="' + cb.dataset.bulkWho + '"]'); return; }
    var pr = e.target.closest && e.target.closest('[data-bulk-preset]');
    if (pr && W) { W.preset = pr.dataset.bulkPreset; W.reason = pr.textContent.trim(); draw(); focusOn('#ord-bulk-reason'); }
  });
  document.addEventListener('input', function (e) {
    if (!W || e.target.id !== 'ord-bulk-reason') return;
    W.reason = e.target.value; W.preset = '';
    modal.querySelectorAll('.chip--active').forEach(function (c) { c.classList.remove('chip--active'); });
  });
  document.addEventListener('change', function (e) {
    if (!W || e.target.id !== 'ord-bulk-refund') return;
    W.refund = e.target.checked;
    if (W.refund && W.err) { W.err = false; e.target.removeAttribute('aria-invalid'); modal.querySelector('#ord-bulk-refund-err').hidden = true; }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && W) close(); });

  document.addEventListener('orders:filtered', sync);
  document.addEventListener('ztor:creator-changed', sync);
  document.addEventListener('i18n:applied', function () { sync(); if (W) draw(); });
  sync();
})();
