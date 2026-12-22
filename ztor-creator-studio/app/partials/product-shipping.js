/* ============================================================
   product-shipping.js · 商品的寄送資料欄位（建立商品與商品詳情共用）
   規格 5.1.5.2 F15（物流資料）、F16（海關資料）、F4（寄送國家）與 5.1.5.1 §2.11（D582）。功能標記 O44。
   規則與示範值在 js/store-shipping.js，這支只畫欄位、收值、報錯。
   ------------------------------------------------------------
   ZTOR_PARTIALS.mountProductShipping({
     details, customs, countries   三個掛載點（元素）
     shipNote                      沒有寄件地址時的提示位置（元素，選填）
     data                          起始資料（ztorShipping.blank() 或 ofProduct()）
     multi() / price() / ship()    是否多選項／單件售價數字／有沒有勾物流配送
     onChange(key)
   }) → { get, set, paint, setReadonly, okBasics, okCustoms, okCountries, valid(show), needCustoms }
   出貨地址選單最後一列「新增出貨地址」開 partials/ship-address-modal.js（與商店設定同一份表單與清單，D597）。
   每個輸入都帶 data-ps（商品詳情的快照靠它跳過這一組，改用 get／set 整組還原）。
   ============================================================ */
(function () {
  'use strict';
  window.ZTOR_PARTIALS = window.ZTOR_PARTIALS || {};
  var T = function (k, f) { return (window.i18nT && window.i18nT(k)) || f; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var REQ = ' <span class="field__req" data-ps-req>*</span>';
  var label = function (k, t, req) { return '<div class="field__label"><span data-i18n="' + k + '">' + t + '</span>' + (req ? REQ : '') + '</div>'; };
  var hint = function (k, t) { return '<div class="field__hint" data-i18n="' + k + '">' + t + '</div>'; };
  var err = function (key, k, t) { return '<p class="field__error" data-ps-err="' + key + '" hidden data-i18n="' + k + '">' + t + '</p>'; };
  var input = function (key, k, t, attrs) { return '<input class="input" data-ps="' + key + '" data-i18n-aria-label="' + k + '" aria-label="' + t + '" ' + (attrs || '') + '>'; };

  window.ZTOR_PARTIALS.mountProductShipping = function (o) {
    var S = window.ztorShipping;
    if (!S || !o.details) return null;
    var d = JSON.parse(JSON.stringify(o.data || S.blank()));
    var shown = false;   /* 按過儲存才把沒填的欄位標紅；之後跟著輸入更新 */
    var hosts = [o.details, o.customs, o.countries].filter(Boolean);

    var category = '<div class="field">' + label('cp.delivery.shipcat', 'Shipping category') +
      '<select class="select" data-ps="category"><option value="" data-i18n="cp.delivery.shipcat.ph">Select cargo type</option><option value="standard" data-i18n="cp.delivery.shipcat.standard">Standard parcel</option><option value="bulky" data-i18n="cp.delivery.shipcat.bulky">Bulky / oversized</option><option value="fragile" data-i18n="cp.delivery.shipcat.fragile">Fragile</option></select></div>';
    var perVariant = '<div class="control-row" data-ps-pv hidden><div><div class="control-row__main" data-i18n="ps.pv">Different weight per option</div>' +
      '<div class="control-row__sub" data-i18n="ps.pv.sub">Adds a weight column to the variations table. Blank rows use the weight above.</div></div>' +
      '<div class="switch" role="switch" tabindex="0" data-ps="perVariant" data-i18n-aria-label="ps.pv" aria-label="Different weight per option"></div></div>';

    o.details.innerHTML =
      '<div class="field">' + label('ps.from', 'Ships from', true) +
        hint('ps.from.hint', 'Items from another address go in a separate parcel, and fans pay shipping on each one.') +
        '<select class="select" data-ps="from" data-zselect-action-i18n="ps.from.add" data-zselect-action-label="Add ship-from address" data-zselect-action-icon="plus"></select>' + err('from', 'ps.from.err', 'Pick an address.') +
        '<p class="field__error" data-ps-nocourier hidden data-i18n="ship.from.nocourier">No courier can collect here yet, so products at this address can’t be shipped.</p></div>' +
      '<div class="field">' + label('ps.kg.ph', 'Weight (KG)', true) + input('kg', 'cp.delivery.weight', 'Weight', 'inputmode="decimal" placeholder="0.0" style="max-width:var(--w-220)"') + err('kg', 'ps.kg.err', 'Enter a weight above 0.') + '</div>' +
      '<div class="field">' + label('ps.dim', 'Length × width × height (CM)', true) + '<div class="form-grid form-grid--3">' +
        ['l', 'w', 'h'].map(function (k, i) { return input('dim' + i, 'cp.delivery.dim.' + k, k.toUpperCase() + ' (CM)', 'inputmode="decimal" placeholder="' + k.toUpperCase() + ' (CM)" data-i18n-placeholder="cp.delivery.dim.' + k + '"'); }).join('') +
        '</div>' + err('dim', 'ps.dim.err', 'Enter all three sides.') + '</div>' +
      category + perVariant;   /* 選填欄位也直接顯示（D597） */

    if (o.customs) o.customs.innerHTML =
      '<div class="field">' + label('ps.origin', 'Country of origin', true) + '<select class="select" data-ps="origin"></select>' + err('origin', 'ps.origin.err', 'Pick where it was made.') + '</div>' +
      '<div class="field">' + label('ps.desc', 'Item description', true) + hint('ps.desc.hint', 'In English — customs reads this on the parcel. Say what it is, like “Cotton T-shirt”.') +
        input('desc', 'ps.desc', 'Item description', 'maxlength="200"') + err('desc', 'ps.desc.err', 'Describe the item in English.') + '</div>' +
      '<div class="field">' + label('ps.value', 'Declared value', true) + hint('ps.value.hint', 'Per item. Follows your price until you change it.') +
        '<span class="amount-field amount-field--readonly amount-field--code" style="max-width:var(--w-220)"><span class="amount-field__unit" data-currency-code>TWD</span>' + input('value', 'ps.value', 'Declared value', 'inputmode="decimal"').replace('class="input"', 'class="input amount-field__input"') + '</span>' + err('value', 'ps.value.err', 'Enter a value above 0.') + '</div>' +
      '<div class="field">' + label('ps.hs', 'HS code (optional)') + hint('ps.hs.hint', 'Leave blank if you don’t know it. The courier works it out from the description.') + input('hs', 'ps.hs', 'HS code', 'inputmode="numeric" maxlength="13" style="max-width:var(--w-220)"') + '</div>';

    if (o.countries) o.countries.innerHTML =
      '<div class="field">' + label('ship.to.title', 'Ships to', true) + hint('ps.to.hint', 'Starts with every country in your store settings. Untick any this product shouldn’t go to.') +
      '<div class="zcheck-set" role="group" data-ps-countries data-i18n-aria-label="ship.to.title" aria-label="Ships to"></div>' + err('countries', 'ps.to.err', 'Tick at least one country.') + '</div>';

    var q = function (sel) { for (var i = 0; i < hosts.length; i++) { var n = hosts[i].querySelector(sel); if (n) return n; } return null; };
    var f = function (k) { return q('[data-ps="' + k + '"]'); };
    var num = function (v) { return Number(String(v == null ? '' : v).replace(/[^\d.]/g, '')) || 0; };
    var price = function () { return o.price ? num(o.price()) : 0; };
    var value = function () { return d.value == null ? price() : num(d.value); };

    var check = {
      from: function () { var a = S.get(d.from); return !!a && !S.missing(a).length; },
      kg: function () { return num(d.kg) > 0; },
      dim: function () { return d.dim.every(function (x) { return num(x) > 0; }); },
      origin: function () { return !!d.origin; },
      desc: function () { return /^[\x20-\x7E]*[A-Za-z][\x20-\x7E]*$/.test(String(d.desc || '').trim()); },
      value: function () { return value() > 0; },
      countries: function () { return S.shipsTo(d).length > 0; }
    };
    var customsKeys = ['origin', 'desc', 'value'];
    function ship() { return !o.ship || o.ship(); }
    function needCustoms() { return ship() && S.needCustoms(d); }
    function needed(k) { return customsKeys.indexOf(k) >= 0 ? needCustoms() : ship(); }

    function paintState() {
      hosts.forEach(function (h) { h.querySelectorAll('[data-ps-req]').forEach(function (r) { r.hidden = h === o.customs ? !needCustoms() : !ship(); }); });
      Object.keys(check).forEach(function (k) {
        var bad = needed(k) && !check[k]() && (shown || k === 'countries');
        var e = q('[data-ps-err="' + k + '"]'); if (e) e.hidden = !bad;
        (k === 'dim' ? ['dim0', 'dim1', 'dim2'] : [k]).forEach(function (n, i) {
          var x = f(n); if (!x) return;
          if (bad && (k !== 'dim' || !(num(d.dim[i]) > 0))) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid');
        });
      });
      var a = S.get(d.from), nc = q('[data-ps-nocourier]');
      if (nc) nc.hidden = !(a && S.noCourier(a.cc));
      var pv = q('[data-ps-pv]'), sw = f('perVariant');
      if (pv) pv.hidden = !(o.multi && o.multi());
      if (sw) { sw.classList.toggle('switch--on', !!d.perVariant); sw.setAttribute('aria-checked', d.perVariant ? 'true' : 'false'); }
      var v = f('value');
      if (v && d.value == null && document.activeElement !== v) v.value = price() || '';
      if (o.shipNote) o.shipNote.hidden = S.ready();
    }
    function options(sel, list, ph, cur) {
      sel.innerHTML = (ph ? '<option value="">' + esc(ph) + '</option>' : '') + list.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join('');
      sel.value = cur || '';
    }
    function paint() {
      var s = S.read();
      options(f('from'), s.addresses.map(function (a) { return [a.id, S.nameOf(a) + ' · ' + S.country(a.cc) + (a.id === s.defaultId ? ' · ' + T('ship.from.default', 'Default') : '')]; }), d.from && S.get(d.from) ? '' : T('ps.from.ph', 'Select an address'), d.from);
      /* 選單最後一列「新增出貨地址」（D597）；滿 5 個就不出現 */
      if (s.addresses.length < S.MAX) f('from').setAttribute('data-zselect-action', 'new-address'); else f('from').removeAttribute('data-zselect-action');
      if (o.customs) options(f('origin'), S.ORIGINS.map(function (c) { return [c, S.country(c)]; }), T('ps.origin.ph', 'Select a country'), d.origin);
      ['kg', 'category', 'desc', 'hs'].forEach(function (k) { var x = f(k); if (x) x.value = d[k] == null ? '' : d[k]; });
      [0, 1, 2].forEach(function (i) { f('dim' + i).value = d.dim[i]; });
      if (d.value != null && f('value')) f('value').value = d.value;
      var box = q('[data-ps-countries]'), on = S.shipsTo(d);
      if (box) box.innerHTML = s.countries.map(function (c) {
        return '<label class="zcheck"><span class="zcheck__control"><input class="zcheck__input" type="checkbox" data-ps="country" value="' + c + '"' + (on.indexOf(c) >= 0 ? ' checked' : '') + '><span class="zcheck__box"></span></span><span class="zcheck__label">' + esc(S.country(c)) + '</span></label>';
      }).join('');
      paintState();
    }
    function changed(k) { paintState(); if (o.onChange) o.onChange(k); }
    function onEdit(e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-ps'); if (!k || k === 'perVariant') return;
      if (k === 'country') {
        var on = [].slice.call(q('[data-ps-countries]').querySelectorAll('input:checked')).map(function (x) { return x.value; });
        d.countries = on.length === S.read().countries.length ? null : on;   /* 全勾＝跟著商店設定走 */
      } else if (k.indexOf('dim') === 0) d.dim[Number(k.slice(3))] = e.target.value;
      else if (k === 'value') d.value = e.target.value.trim() === '' ? null : e.target.value.replace(/[^\d.]/g, '');
      else d[k] = e.target.value;
      changed(k);
    }
    function flip(e) {
      var sw = e.target.closest('[data-ps="perVariant"]'); if (!sw || sw.closest('[data-mode="view"]')) return;
      if (e.type === 'keydown') { if (e.key !== ' ' && e.key !== 'Enter') return; e.preventDefault(); }
      d.perVariant = !d.perVariant; changed('perVariant');
    }
    hosts.forEach(function (h) {
      h.addEventListener('input', onEdit);
      h.addEventListener('change', onEdit);
      h.addEventListener('click', flip);
      h.addEventListener('keydown', flip);
      if (window.applyI18n) window.applyI18n(h);
      if (window.ztorIcons) window.ztorIcons.applyIcons(h);
    });
    f('from').addEventListener('zselect:action', function (e) {
      if (!e.detail || e.detail.action !== 'new-address') return;
      window.ZTOR_PARTIALS.openShipAddress(null, { onSaved: function (a) { d.from = a.id; paint(); changed('from'); } });
    });
    paint();
    document.addEventListener('i18n:applied', paint);
    window.addEventListener(S.EVENT, paint);
    var api = {
      get: function () { return JSON.parse(JSON.stringify(d)); },
      set: function (v) { d = JSON.parse(JSON.stringify(v)); shown = false; paint(); if (o.onChange) o.onChange('*'); },
      paint: paint, paintState: paintState, needCustoms: needCustoms,
      setReadonly: function (ro) {   /* 欄位比頁面的唯讀設定晚畫上去，所以自己停用，鍵盤也打不開 */
        hosts.forEach(function (h) {
          h.querySelectorAll('input').forEach(function (x) { x.readOnly = ro; });
          h.querySelectorAll('select').forEach(function (x) { x.disabled = ro; });
        });
        var b = q('[data-ps-countries]'), sw = f('perVariant');
        if (b) b.inert = ro;
        if (sw) sw.tabIndex = ro ? -1 : 0;
      },
      okBasics: function () { return check.from() && check.kg() && check.dim(); },
      okCustoms: function () { return !needCustoms() || customsKeys.every(function (k) { return check[k](); }); },
      okCountries: check.countries,
      valid: function (show) {
        if (!ship()) return true;
        var bad = Object.keys(check).filter(function (k) { return needed(k) && !check[k](); });
        if (show) { shown = true; paintState(); var x = bad.length && (f(bad[0] === 'dim' ? 'dim0' : bad[0]) || q('[data-ps-countries]')); if (x && x.scrollIntoView) x.scrollIntoView({ block: 'center' }); }
        return !bad.length;
      }
    };
    return api;
  };
})();
