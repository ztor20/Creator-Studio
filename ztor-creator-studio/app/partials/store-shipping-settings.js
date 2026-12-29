/* ============================================================
   store-shipping-settings.js · 商店設定「物流」的寄送設定（畫面）
   規格 5.1.5.5 F5.1–F5.4（D581）；資料與規則在 js/store-shipping.js。功能標記 O44。
   ------------------------------------------------------------
   掛載點 [data-ship-settings]（store-settings.html #sec-shipping）。元件全用既有的：
     出貨地址清單＝data-list＋⋯選單，一個地址一個線框盒（control-group--plain，5.1.16 第 2 層），新增／編輯／刪除即時生效（不跟分頁的「編輯」走，同尺寸指南）
     新增／編輯＝partials/ship-address-modal.js（與商品頁共用）；刪除＝ztorDialog.confirm
     寄送國家、備貨天數、免運＝設定列，跟分頁的兩段式編輯：window.ssShipping.setEditing／commit
     免運＝開關＋門檻列（D628）：關著時門檻列不在畫面上；開著而門檻沒填好時 commit() 回 false、不儲存
   ============================================================ */
(function () {
  'use strict';
  var host = document.querySelector('[data-ship-settings]'), S = window.ztorShipping;
  if (!host || !S) return;
  var T = function (k, f) { return (window.i18nT && window.i18nT(k)) || f; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var icon = function (n) { return '<i data-lucide="' + n + '" class="ztor-icon"></i>'; };
  var row = function (key, label, hintKey, hint, control, sub, joined) {
    return '<div class="settings-row' + (joined ? ' settings-row--joined' : '') + '"><div><div class="settings-row__label" data-i18n="' + key + '">' + label + '</div>' +
      '<div class="settings-row__hint" data-i18n="' + hintKey + '">' + hint + '</div>' + (sub || '') + '</div>' + control + '</div>';
  };

  host.innerHTML =
    '<div class="ss-group ss-ship-from">' +
      '<div><div class="settings-row__label" data-i18n="ship.from.title">Ships from</div>' +
      '<div class="settings-row__hint" data-i18n="ship.from.hint">Up to 5 addresses. Every physical product ships from one of them.</div></div>' +
      '<div class="data-list" data-ship-rows></div>' +
      '<div class="empty-card" data-ship-empty hidden><div class="empty-card__icon">' + icon('map-pin') + '</div>' +
        '<h2 class="empty-card__title" data-i18n="ship.from.empty.title">No ship-from address yet</h2>' +
        '<p class="empty-card__text" data-i18n="ship.from.empty.text">Products can’t offer shipping until you add one. On-site pickup still works.</p></div>' +
      '<div><button class="btn btn--outline" type="button" data-ship-new data-view-safe>' + icon('plus') + '<span data-i18n="ship.from.add">Add address</span></button>' +
      '<p class="settings-row__hint" data-ship-full hidden data-i18n="ship.from.full">You’ve reached 5 addresses. Delete one to add another.</p></div>' +
    '</div>' +
    row('ship.to.title', 'Ships to', 'ship.to.hint', 'Every product ships to all of these unless you narrow it on the product.', '<div class="zcheck-set settings-row__control" role="group" data-ship-countries></div>') +
    row('ship.prep.title', 'Handling time', 'ship.prep.hint', 'Working days you need to get a paid order ready. Orders past this are marked overdue.',
      '<span class="amount-field amount-field--readonly amount-field--code settings-row__control"><span class="amount-field__unit" data-i18n="ship.prep.unit">Days</span><input class="input amount-field__input" type="text" inputmode="numeric" maxlength="2" data-ship-prep data-i18n-aria-label="ship.prep.title" aria-label="Handling time"></span>') +
    row('ship.free.title', 'Free shipping', 'ship.free.cost', 'You cover the postage: label costs on free-shipping orders come out of your earnings.',
      '<div class="switch" role="switch" tabindex="0" aria-checked="false" data-ship-free-on data-i18n-aria-label="ship.free.title" aria-label="Free shipping"></div>', '', true) +
    row('store-settings.field.freeship', 'Free shipping on orders over', 'ship.free.hint', 'Counts everything a fan buys from your store, across all parcels.',
      '<div class="settings-row__control"><span class="amount-field amount-field--readonly amount-field--code"><span class="amount-field__unit" data-currency-code>TWD</span><input class="input amount-field__input" type="text" inputmode="decimal" data-ship-free data-i18n-aria-label="store-settings.field.freeship" aria-label="Free shipping on orders over" aria-describedby="ship-free-err"></span>' +
      '<div class="field__error" id="ship-free-err" role="alert" data-ship-free-err hidden data-i18n="ship.free.err">Enter an amount above 0.</div></div>');

  var rows = host.querySelector('[data-ship-rows]'), empty = host.querySelector('[data-ship-empty]');
  var add = host.querySelector('[data-ship-new]'), full = host.querySelector('[data-ship-full]');
  var ctry = host.querySelector('[data-ship-countries]'), prep = host.querySelector('[data-ship-prep]'), free = host.querySelector('[data-ship-free]');
  var freeSw = host.querySelector('[data-ship-free-on]'), freeRow = free.closest('.settings-row'), freeErr = host.querySelector('[data-ship-free-err]');
  var editing = false;

  function item(act, ic, key, text, danger, off) {
    return '<button class="dropdown__item' + (danger ? ' dropdown__item--danger' : '') + '" type="button" role="menuitem" data-view-safe data-ship-act="' + act + '"' + (off ? ' disabled' : '') + '>' + icon(ic) + '<span>' + esc(T(key, text)) + '</span></button>';
  }
  function paintList() {
    var s = S.read();
    rows.innerHTML = s.addresses.map(function (a) {
      var u = S.usage(a.id), def = s.defaultId === a.id;
      var meta = [S.country(a.cc) + ' · ' + S.line(a), a.contact + ' · ' + a.phone,
        T('ship.from.used', 'Used by {n} products').replace('{n}', u.products)];
      return '<div class="data-list__row control-group control-group--plain" data-ship-id="' + esc(a.id) + '"><div class="data-list__row-main"><div class="data-list__body">' +
        '<div class="data-list__title">' + esc(S.nameOf(a)) + (def ? ' <span class="badge badge--neutral"><span>' + esc(T('ship.from.default', 'Default')) + '</span></span>' : '') + '</div>' +
        meta.map(function (m) { return '<div class="data-list__meta">' + esc(m) + '</div>'; }).join('') +
        (S.noCourier(a.cc) ? '<div class="field__error">' + esc(T('ship.from.nocourier', 'No courier can collect here yet, so products at this address can’t be shipped.')) + '</div>' : '') +
        '</div></div><details class="dropdown"><summary class="btn btn--ghost btn--icon btn--sm" aria-label="' + esc(T('ship.from.more', 'More actions')) + '">' + icon('more-horizontal') + '</summary><div class="dropdown__menu" role="menu">' +
        item('edit', 'pencil', 'ship.from.edit', 'Edit') + (def ? '' : item('default', 'check', 'ship.from.set-default', 'Set as default')) +
        item('delete', 'trash-2', 'ship.from.delete', 'Delete', true) + '</div></details></div>';
    }).join('');
    rows.hidden = !s.addresses.length;
    empty.hidden = !!s.addresses.length;
    add.hidden = s.addresses.length >= S.MAX;
    full.hidden = s.addresses.length < S.MAX;
    if (window.ztorIcons) window.ztorIcons.applyIcons(rows);
  }
  function paintRules() {
    var s = S.read();
    ctry.setAttribute('aria-label', T('ship.to.title', 'Ships to'));
    ctry.innerHTML = S.OPEN.map(function (c) {
      return '<label class="zcheck"><span class="zcheck__control"><input class="zcheck__input" type="checkbox" value="' + c + '"' + (s.countries.indexOf(c) >= 0 ? ' checked' : '') + '><span class="zcheck__box"></span></span><span class="zcheck__label">' + esc(S.country(c)) + '</span></label>';
    }).join('');
    ctry.inert = !editing;
    prep.value = s.prep; free.value = s.free;
    paintFree(s.freeOn);
  }
  /* 關著時門檻列藏起來、排到開關列前面：留在頁面上語言與幣別才會一起更新，開關列也才是最後一列（最後一列不畫底線） */
  function paintFree(on) {
    freeSw.classList.toggle('switch--on', on);
    freeSw.setAttribute('aria-checked', String(on));
    freeSw.setAttribute('aria-disabled', String(!editing));
    free.readOnly = !editing;
    markFree(false);
    freeRow.hidden = !on;
    host.insertBefore(freeRow, on ? null : freeSw.closest('.settings-row'));
  }
  function markFree(bad) {
    freeErr.hidden = !bad;
    free.setAttribute('aria-invalid', String(bad));
  }
  var freeIsOn = function () { return freeSw.getAttribute('aria-checked') === 'true'; };
  function paint() { paintList(); if (!editing) paintRules(); }

  prep.addEventListener('input', function () { prep.value = prep.value.replace(/\D/g, ''); });
  free.addEventListener('input', function () { free.value = free.value.replace(/[^\d.]/g, ''); if (!freeErr.hidden) markFree(!(Number(free.value) > 0)); });
  freeSw.addEventListener('click', function () { if (editing) paintFree(!freeIsOn()); });
  freeSw.addEventListener('keydown', function (e) {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (editing) paintFree(!freeIsOn());
  });
  window.ssShipping = {
    setEditing: function (v) { editing = v; paintRules(); },
    /* 回傳 false＝沒存：免運開著但門檻沒填或是 0 */
    commit: function () {
      var on = freeIsOn();
      if (on && !(Number(free.value) > 0)) { markFree(true); free.focus(); return false; }
      S.set({ countries: [].slice.call(ctry.querySelectorAll('input:checked')).map(function (x) { return x.value; }),
        prep: prep.value === '' ? S.read().prep : Number(prep.value), freeOn: on, free: Number(free.value) > 0 ? free.value : S.read().free });
      return true;
    }
  };

  /* 新增／編輯彈窗在 partials/ship-address-modal.js（與商品頁的出貨地址選單共用） */
  var open = function (a) { window.ZTOR_PARTIALS.openShipAddress(a, { fallback: add }); };

  host.addEventListener('click', function (e) {
    if (e.target.closest('[data-ship-new]')) { open(null); return; }
    var act = e.target.closest('[data-ship-act]'); if (!act) return;
    var id = act.closest('[data-ship-id]').getAttribute('data-ship-id'), a = S.get(id), D = window.ztorDialog, nm = S.nameOf(a);
    var menu = act.closest('details'); if (menu) menu.open = false;
    var kind = act.getAttribute('data-ship-act');
    if (kind === 'edit') open(a);
    if (kind === 'default') { S.set({ defaultId: id }); if (window.ztorToast) window.ztorToast.show(T('ship.from.default-saved', 'Default address changed')); }
    if (kind === 'delete') {
      var why = S.removable(id), u = S.usage(id);
      if (why === 'used') {
        D.notice({ title: T('ship.from.del.used', '“{name}” is still in use').replace('{name}', nm),
          body: T('ship.from.del.used.body', '{p} products and {o} unfinished parcels ship from here. Move the products to another address and finish those parcels first.').replace('{p}', u.products).replace('{o}', u.parcels) });
      } else if (why === 'default') {
        D.notice({ title: T('ship.from.del.default', '“{name}” is your default address').replace('{name}', nm), body: T('ship.from.del.default.body', 'Set another address as the default first.') });
      } else {
        D.confirm({ title: T('ship.from.del.ask', 'Delete “{name}”?').replace('{name}', nm), okLabel: T('ship.from.delete', 'Delete'), cancelLabel: T('ship.cancel', 'Cancel'), danger: true })
          .then(function (ok) { if (ok && S.remove(id) && window.ztorToast) window.ztorToast.show(T('ship.from.deleted', 'Address deleted')); });
      }
    }
  });
  document.addEventListener('click', function (e) {
    rows.querySelectorAll('details[open]').forEach(function (d) { if (!d.contains(e.target)) d.open = false; });
  });

  window.addEventListener(S.EVENT, paint);
  document.addEventListener('i18n:applied', paint);
  window.addEventListener('load', paint);
  paint();
})();
