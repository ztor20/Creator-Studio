/* ============================================================
   ship-address-modal.js · 新增／編輯出貨地址的彈窗（商店設定與商品頁共用）
   規格 5.1.5.5 F5.1（D581）、5.1.5.2 F15（D597）。功能標記 O44；資料與檢核在 js/store-shipping.js。
   ------------------------------------------------------------
   ZTOR_PARTIALS.openShipAddress(address, { onSaved, fallback })
     address   要編輯的地址；不給＝新增
     onSaved   存好後呼叫，參數是存好的那筆（商品頁用它自動選用新地址）
     fallback  原本的焦點元素已經不在時，關閉後改聚焦到這裡
   存進商店的同一份地址清單，存好會發 'storeshipping:changed'，各頁自己重畫。
   消費頁：store-settings.html（partials/store-shipping-settings.js）、create-product.html／product-detail.html（partials/product-shipping.js）。
   pattern 5.1.8 第 1 類「填寫送出」（payout-dialog）；頁面要連 payout-modal、alert、checkbox、form-grid、toast 的 CSS。
   ============================================================ */
(function () {
  'use strict';
  var S = window.ztorShipping;
  if (!S) return;
  window.ZTOR_PARTIALS = window.ZTOR_PARTIALS || {};
  var T = function (k, f) { return (window.i18nT && window.i18nT(k)) || f; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var icon = function (n) { return '<i data-lucide="' + n + '" class="ztor-icon"></i>'; };

  var modal = null, cur = null, back = null, opt = {};
  var FIELD = {
    name:    ['ship.f.name', 'Address name'], contact: ['ship.f.contact', 'Contact name'], phone: ['ship.f.phone', 'Phone'],
    addr1:   ['ship.f.addr1', 'Address line 1'], addr2: ['ship.f.addr2', 'Address line 2 (optional)'],
    city:    ['ship.f.city', 'City or district'], state: ['ship.f.state', 'State'], zip: ['ship.f.zip', 'Postal code']
  };
  var HINT = { name: ['ship.f.name.hint', 'Only you see this. You pick it on products and filter orders by it.'], contact: ['ship.f.contact.hint', 'Who the courier asks for at pickup.'] };
  function field(k, a) {
    var f = FIELD[k], h = HINT[k], v = k === 'name' ? S.nameOf(a) : a[k];
    if (k === 'name' && !a.name && !a.nameKey) v = '';
    return '<div class="field"><label class="field__label" for="ship-f-' + k + '"><span>' + esc(T(f[0], f[1])) + '</span>' + (k === 'addr2' ? '' : ' <span class="field__req">*</span>') + '</label>' +
      (h ? '<div class="field__hint">' + esc(T(h[0], h[1])) + '</div>' : '') +
      '<input class="input" id="ship-f-' + k + '" data-ship-f="' + k + '" maxlength="' + S.LIMIT[k] + '" value="' + esc(v || '') + '">' +
      '<p class="field__error" data-ship-e="' + k + '" hidden>' + esc(T('ship.f.required', 'Fill this in.')) + '</p></div>';
  }
  function draw() {
    var s = S.read(), isNew = !cur.id, a = cur, loc = S.fields(a.cc);
    modal.innerHTML = '<section class="payout-dialog" role="dialog" aria-modal="true" aria-labelledby="ship-addr-title">' +
      '<div class="payout-dialog__head"><h2 class="payout-dialog__title" id="ship-addr-title">' + esc(isNew ? T('ship.from.new-title', 'Add ship-from address') : T('ship.from.edit-title', 'Edit address')) + '</h2>' +
      '<button class="btn btn--icon" type="button" data-ship-x aria-label="' + esc(T('dlg.close', 'Close')) + '">' + icon('x') + '</button></div>' +
      '<div class="payout-dialog__body">' +
      (isNew && s.addresses.length ? '<div class="alert alert--row mb-16 alert--info" role="note"><span class="alert__icon">' + icon('info') + '</span><div class="alert__body"><div class="alert__title">' + esc(T('ship.from.second.title', 'Shipping from one address costs less')) + '</div><div class="alert__meta">' + esc(T('ship.from.second', 'Items from different addresses go out as separate parcels, and fans pay shipping on each one.')) + '</div></div></div>' : '') +
      (!isNew ? '<p class="field__hint">' + esc(T('ship.from.edit-note', 'Changes apply to new orders. Orders already paid keep the old address.')) + '</p>' : '') +
      field('name', a) +
      '<div class="form-grid mb-16">' + field('contact', a) + field('phone', a) + '</div>' +
      '<div class="field"><label class="field__label" for="ship-f-cc"><span>' + esc(T('ship.f.cc', 'Country or region')) + '</span> <span class="field__req">*</span></label>' +
      '<select class="select" id="ship-f-cc" data-ship-cc>' + S.OPEN.map(function (c) { return '<option value="' + c + '"' + (c === a.cc ? ' selected' : '') + '>' + esc(S.country(c)) + '</option>'; }).join('') + '</select></div>' +
      (S.noCourier(a.cc) ? '<div class="alert alert--row mb-16 alert--warning" role="note"><span class="alert__icon">' + icon('alert-triangle') + '</span><div class="alert__body"><div class="alert__title">' + esc(T('ship.from.nocourier', 'No courier can collect here yet, so products at this address can’t be shipped.')) + '</div><div class="alert__meta">' + esc(T('ship.from.nocourier.sub', 'You can still sell them with on-site pickup.')) + '</div></div></div>' : '') +
      field('addr1', a) + field('addr2', a) +
      '<div class="form-grid mb-16">' + loc.map(function (k) { return field(k, a); }).join('') + '</div>' +
      '<label class="zcheck"><span class="zcheck__control"><input class="zcheck__input" type="checkbox" data-ship-default' + (a.asDefault || s.defaultId === a.id || !s.addresses.length ? ' checked' : '') + (s.defaultId === a.id || !s.addresses.length ? ' disabled' : '') + '><span class="zcheck__box"></span></span><span class="zcheck__label">' + esc(T('ship.f.default', 'Use as the default address')) + '</span></label>' +
      '</div><div class="payout-dialog__foot"><button class="btn btn--outline" type="button" data-ship-x>' + esc(T('ship.cancel', 'Cancel')) + '</button><button class="btn btn--primary" type="button" data-ship-save>' + esc(T('ship.save', 'Save')) + '</button></div></section>';
    if (window.ztorIcons) window.ztorIcons.applyIcons(modal);
    if (window.ztorSelect) window.ztorSelect.mount(modal);
  }
  function collect() {
    modal.querySelectorAll('[data-ship-f]').forEach(function (x) {
      var k = x.getAttribute('data-ship-f'), v = x.value.trim();
      if (k === 'name') { if (cur.nameKey && v === S.nameOf({ id: cur.id, nameKey: cur.nameKey })) return; cur.name = v; if (v) delete cur.nameKey; else if (cur.nameKey) delete cur.nameKey; }
      else cur[k] = v;
    });
    cur.asDefault = modal.querySelector('[data-ship-default]').checked;
  }
  function open(a, o) {
    opt = o || {};
    cur = a ? JSON.parse(JSON.stringify(a)) : { cc: 'TW' };
    back = document.activeElement;
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'payout-modal'; modal.id = 'ship-addr-modal';
      document.body.appendChild(modal);
      modal.addEventListener('click', onClick);
      modal.addEventListener('change', function (e) {
        if (!e.target.closest('[data-ship-cc]')) return;
        collect(); cur.cc = e.target.value; draw();
        var t = modal.querySelector('.zselect__trigger') || modal.querySelector('#ship-f-cc'); if (t) t.focus();
      });
      modal.addEventListener('input', function (e) {
        var k = e.target.getAttribute('data-ship-f'); if (!k) return;
        e.target.removeAttribute('aria-invalid');
        var er = modal.querySelector('[data-ship-e="' + k + '"]'); if (er) er.hidden = true;
      });
    }
    modal.hidden = false; draw();
    var first = modal.querySelector('#ship-f-name'); if (first) first.focus();
  }
  function close() { modal.hidden = true; cur = null; var to = back && back.isConnected && back !== document.body ? back : opt.fallback; if (to) to.focus(); }
  function onClick(e) {
    if (e.target.closest('[data-ship-x]')) { close(); return; }
    if (!e.target.closest('[data-ship-save]')) return;
    collect();
    var miss = S.missing(cur);
    modal.querySelectorAll('[data-ship-f]').forEach(function (x) {
      var k = x.getAttribute('data-ship-f'), bad = miss.indexOf(k) >= 0;
      if (bad) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid');
      modal.querySelector('[data-ship-e="' + k + '"]').hidden = !bad;
    });
    if (miss.length) { modal.querySelector('[aria-invalid="true"]').focus(); return; }
    /* 換了國家後，新國家沒有的欄位不留舊值 */
    ['city', 'state', 'zip'].forEach(function (k) { if (S.fields(cur.cc).indexOf(k) < 0) cur[k] = ''; });
    var def = cur.asDefault, warn = S.noCourier(cur.cc); delete cur.asDefault;
    var saved = S.save(cur, def), done = opt.onSaved; close();
    if (saved && done) done(saved);
    if (window.ztorToast) window.ztorToast.show(warn ? T('ship.from.saved-warn', 'Address saved. No courier can collect there yet.') : T('ship.from.saved', 'Address saved'));
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal && !modal.hidden) close(); });

  window.ZTOR_PARTIALS.openShipAddress = open;
})();
