/* ============================================================
   loyalty-behaviours.js — 忠誠點數「各幣別基礎比率」與「行為與給分」表（D595，2026-12-21）
   平台忠誠點數設定 ▸ 賺分事件（Admin）與粉絲分級設定 ▸ 計分設定（藝人）共用這一份：
   項目、名稱、順序、欄位只在這裡定義一次，兩頁只差誰能改。增減行為只改下面的 CATS。

   用法（原位插入，script 放在要出現的位置）：
     <script src="partials/loyalty-behaviours.js" data-part="rates|table|hold" data-mode="admin|artist|view"></script>
     admin ＝每格都有編輯面，輸入框掛 data-ploy*，沿用平台忠誠點數設定的儲存確認與修改紀錄
     artist＝只有整類倍數、購買倍數有編輯面（期間上限只有 Admin 能改，D598），格子標「跟隨全域／已自訂」；全域值讀 js/loyalty-settings.js
     view  ＝全部唯讀（退出導覽的 tier-settings.html）
   API（window.ztorLoyaltyTable）：
     paint(root)        依目前的值重畫唯讀面、粉絲實得、來源小字
     syncGlobals(root)  重讀全域值；跟隨中的格子一起換，已自訂的保留
     validate(root)     有不合格的格子就標出來、聚焦第一格並回 false
   樣式：ds-components/benefit-matrix.css 的 .bmx--grouped、.bmx--rates。
   ============================================================ */
(function () {
  'use strict';
  var me = document.currentScript;

  if (!window.ztorLoyaltyTable) {
    /* feat：整組的功能標記。later：之後開放的行為，只寫名稱、沒有給分欄位。 */
    var CATS = [
      { id: 'buy', key: 'ploy.ev.cat.buy', name: 'Purchase', later: ['loy.later.buy', 'project backing, auction wins, paid film rentals'],
        items: [{ id: 'a3', name: 'Event tickets', type: 'mult' }, { id: 'a4', name: 'E-Shop products', type: 'mult' }] },
      { id: 'check', key: 'ploy.ev.cat.check', name: 'Event check-in', later: ['loy.later.check', 'checking in at an event'], items: [] },
      { id: 'int', key: 'ploy.ev.cat.int', name: 'Interaction', later: ['loy.later.int', 'comments, reactions, DMs, co-create votes'],
        items: [{ id: 'b4', name: 'Like', type: 'pts' }, { id: 'b5', name: 'Save', type: 'pts', note: ['loy.note.save', 'Counts once kept for 7 days'] }] },
      { id: 'ref', key: 'ploy.ev.cat.ref', name: 'Referral', later: ['loy.later.ref', 'bringing in new fans, tastemaker sales'],
        items: [{ id: 'b3', name: 'Invite to follow', type: 'pts' }] },
      { id: 'off', key: 'ploy.ev.cat.off', name: 'Offline', noMult: true, feat: 'S143',
        items: [{ id: 'a6', name: 'Offline scan to earn', type: 'session' }] }
    ];
    var CUR = ['TWD', 'HKD', 'SGD', 'USD'];
    /* 格子種類 → 欄名鍵（修改紀錄用同一組）、單位、最小值、步進、藝人能不能改 */
    var KIND = {
      cat:   { field: 'ploy.ev.cat-mult',   unit: '×', step: '0.01', own: true },
      gamma: { field: 'ploy.ev.col.points', unit: '×', step: '0.01', own: true },
      pts:   { field: 'ploy.ev.col.points', unit: 'fans.unit.points', step: '1' },
      win:   { field: 'ploy.ev.cap-window', unit: 'ploy.unit.days', step: '1', min: 1 },
      cap:   { field: 'ploy.ev.cap-max',    unit: 'fans.unit.points', step: '1' },
      KC:    { field: '',                   unit: 'fans.unit.points', step: '0.01' },
      hold:  { field: 'ploy.b3.hold-field', unit: 'ploy.unit.days', step: '1' }
    };
    var UNIT_EN = { 'fans.unit.points': 'pts', 'ploy.unit.days': 'days' };

    var T = function (k, fb) { return (window.i18nT && window.i18nT(k)) || fb || k; };
    var tag = function (el, key, text, cls) { return '<' + el + (cls ? ' class="' + cls + '"' : '') + ' data-i18n="' + key + '">' + text + '</' + el + '>'; };
    var settings = function () { return window.ztorLoyalty.get(); };
    var globalOf = function (path, s) { var p = path.split('.'); return (s || settings())[p[0]][p[1]]; };
    var text = function (v, kind) {      /* 倍數至少一位小數；其餘千分位 */
      if (v === '' || v == null || !isFinite(v)) return '—';
      var u = KIND[kind].unit, d = u === '×' ? 1 : 0;
      return Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: 4 }) + ' ' + (u === '×' ? u : T(u, UNIT_EN[u]));
    };

    /* path＝js/loyalty-settings.js get() 的路徑；label＝修改紀錄與存檔用的名稱鍵 */
    var cell = function (mode, path, label, el, cls) {
      var kind = path.split('.')[0], k = KIND[kind], field = kind === 'KC' ? 'ploy.kc.' + path.slice(3).toLowerCase() : k.field;
      var editable = mode === 'admin' || (mode === 'artist' && k.own), v = globalOf(path, window.ztorLoyalty.DEFAULTS);
      if (k.unit === '×') v = v.toFixed(1);
      var html = '<' + (el || 'span') + ' class="bmx__cell' + (cls ? ' ' + cls : '') + '" data-loy-cell="' + path + '" data-loy-field="' + field + '" data-loy-label="' + label + '"><span class="bmx__read"></span>';
      if (editable) {
        html += '<span class="bmx__edit"><span class="amount-field amount-field--suffix"><input class="input amount-field__input" type="number" inputmode="decimal" min="' + (k.min || 0) + '" step="' + k.step + '" value="' + v + '"' +
          (mode === 'admin' ? ' data-ploy data-ploy-kind="event" data-ploy-label="' + label + '" data-ploy-field="' + field + '" data-ploy-unit="' + k.unit + '"' : ' required') + '>' +
          (k.unit === '×' ? '<span class="amount-field__unit">×</span>' : tag('span', k.unit, UNIT_EN[k.unit], 'amount-field__unit')) + '</span></span>';
      }
      if (mode === 'artist' && k.own) html += '<span class="bmx__src"><span data-loy-src></span> <button class="bmx__reset" type="button" data-loy-reset data-i18n="loy.src.reset">Use platform value</button></span>';
      return html + '</' + (el || 'span') + '>';
    };
    var none = '<span class="bmx__cell bmx__no">—</span>';
    var plain = function (key, en) { return tag('span', key, en, 'bmx__cell'); };

    var itemRow = function (mode, c, it) {
      var key = 'ploy.ev.' + it.id, feat = c.feat ? ' data-feat="' + c.feat + '"' : '';
      return '<div class="bmx__row" data-loy-item="' + it.id + '" data-loy-cat="' + c.id + '" data-loy-type="' + it.type + '"' + feat + '>' +
        '<span class="bmx__label">' + tag('span', key, it.name) + (it.note ? tag('small', it.note[0], it.note[1]) : '') + '</span>' +
        (it.type === 'session' ? plain('ploy.ev.a6-short', 'Set per session') + none + none
          : it.type === 'mult' ? cell(mode, 'gamma.' + it.id, key) + none + plain('ploy.ev.nocap', 'No cap')
          : cell(mode, 'pts.' + it.id, key) + cell(mode, 'win.' + it.id, key) + cell(mode, 'cap.' + it.id, key)) +
        '<span class="bmx__cell"><span data-loy-earn></span><small class="bmx__math" data-loy-math></small></span>' +
        (mode === 'admin'
          ? '<span class="bmx__cell"><span class="bmx__read"><span class="badge badge--success" data-ploy-sw-badge="' + key + '" data-i18n="ploy.ev.badge-on">Earning</span></span><span class="bmx__edit"><div class="switch switch--on" role="switch" aria-checked="true" tabindex="0" data-ploy-switch="' + key + '" aria-label="' + it.name + '" data-i18n-aria-label="' + key + '"></div></span></span>'
          : '<span class="bmx__cell"><span class="badge badge--success" data-loy-state data-i18n="ploy.ev.badge-on">Earning</span></span>') + '</div>';
    };
    var PARTS = {
      rates: function (mode) {
        return '<div class="bmx-scroll"><div class="bmx bmx--readonly bmx--rates" data-loy-root="' + mode + '"><div class="bmx__head">' +
          CUR.map(function (c) { return '<span class="bmx__cell text-sub">' + c + (c === 'USD' ? ' ' + tag('span', 'ploy.kc.sample', 'Sample value', 'badge badge--neutral') : '') + '</span>'; }).join('') +
          '</div><div class="bmx__row">' + CUR.map(function (c) { return cell(mode, 'KC.' + c, 'ploy.kc.title'); }).join('') + '</div></div></div>';
      },
      table: function (mode) {
        return '<div class="bmx-scroll" tabindex="0" role="region" aria-label="Behaviours and points" data-i18n-aria-label="loy.title"><div class="bmx bmx--readonly bmx--grouped" data-loy-root="' + mode + '"><div class="bmx__head">' +
          tag('span', 'loy.col.item', 'Behaviour', 'text-sub') + tag('span', 'loy.col.points', 'Points / multiplier', 'bmx__cell text-sub') + tag('span', 'loy.col.window', 'Counted over', 'bmx__cell text-sub') +
          tag('span', 'loy.col.cap', 'Cap in that period', 'bmx__cell text-sub') + tag('span', 'loy.col.earn', 'Fan earns', 'bmx__cell text-sub') + tag('span', 'loy.col.state', 'Status', 'bmx__cell text-sub') + '</div>' +
          CATS.map(function (c) {
            var feat = c.feat ? ' data-feat="' + c.feat + '"' : '';
            return '<div class="bmx__row bmx__row--group"' + feat + '><span class="bmx__label">' + tag('span', c.key, c.name) + (c.noMult ? '' : c.items.length ? tag('small', 'loy.cat-hint', 'Category multiplier, applied to every item below') : tag('small', 'ploy.ev.cat-mult', 'Category multiplier')) + '</span>' +
              (c.noMult ? plain('loy.nomult', 'No multiplier') : cell(mode, 'cat.' + c.id, c.key)) + '</div>' +
              c.items.map(function (i) { return itemRow(mode, c, i); }).join('') +
              (c.later ? '<p class="bmx__later">' + tag('span', 'loy.later', 'Coming later:') + ' ' + tag('span', c.later[0], c.later[1]) + '</p>' : '');
          }).join('') + '</div></div>' +
          '<p class="field__error mt-8" role="alert" data-loy-err hidden data-i18n="loy.err">Enter 0 or more. Points, days and caps must be whole numbers, and days must be at least 1.</p>';
      },
      /* 邀請朋友的扣回期間（B3，5.1.0.8 F9）：兩頁都看得到，只有 Admin 能改 */
      hold: function (mode) {
        return '<div class="settings-row mt-16" style="border-bottom:0" data-loy-root="' + mode + '"><div>' + tag('div', 'ploy.b3.hold', 'Invite: points reversed if the friend leaves within', 'settings-row__label') +
          tag('div', 'ploy.b3.hold-hint', 'Also reversed if the friend’s account is banned. One reward per invited account per creator, never re-earned; inviting yourself earns nothing.', 'settings-row__hint') + '</div>' +
          cell(mode, 'hold.b3', 'ploy.ev.b3', 'div', 'settings-row__value') + '</div>';
      }
    };

    var roots = function (root) { root = root || document; return Array.prototype.slice.call(root.querySelectorAll('[data-loy-root]')); };
    var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };
    var paint = function (root) {
      var s = settings();
      roots(root).forEach(function (r) {
        var mode = r.getAttribute('data-loy-root'), now = {};
        each(r.querySelectorAll('[data-loy-cell]'), function (c) {
          var path = c.getAttribute('data-loy-cell'), kind = path.split('.')[0], inp = c.querySelector('input'), g = globalOf(path, s);
          var v = inp ? inp.value.trim() : g;
          now[path] = v === '' ? NaN : Number(v);
          /* Admin 的唯讀面寫已儲存的值（data-saved），編輯中的值只進粉絲實得 */
          c.querySelector('.bmx__read').textContent = text(inp && inp.hasAttribute('data-saved') ? inp.getAttribute('data-saved') : v, kind);
          if (inp) inp.setAttribute('aria-label', T(c.getAttribute('data-loy-label')) + ' ' + T(c.getAttribute('data-loy-field')));
          var src = c.querySelector('[data-loy-src]');
          if (src) {
            var own = now[path] !== g;
            src.textContent = own ? T('loy.src.own', 'Customised, platform value {v}').replace('{v}', text(g, kind)) : T('tier-settings.ovr.global', 'Following platform');
            c.querySelector('.bmx__src').classList.toggle('bmx__src--own', own);
            c.querySelector('[data-loy-reset]').hidden = !own;
          }
        });
        each(r.querySelectorAll('[data-loy-item]'), function (row) {
          var id = row.getAttribute('data-loy-item'), type = row.getAttribute('data-loy-type'), sw = row.querySelector('[data-ploy-switch]');
          var on = sw ? sw.classList.contains('switch--on') : s.switches['ploy.ev.' + id] !== false;
          var cat = row.getAttribute('data-loy-cat'), m = now['cat.' + cat], out = row.querySelector('[data-loy-earn]'), math = row.querySelector('[data-loy-math]'), n, key;
          math.textContent = '';
          if (!on) out.textContent = T('ploy.ev.stopped', 'Stopped');
          else if (type === 'session') out.textContent = T('loy.earn.session', 'Depends on the session');
          else {
            /* 跟規格 §7.5 一致：每筆乘完才四捨五入；購買是比率，不先取整 */
            n = type === 'mult' ? Number((s.KC.TWD * now['gamma.' + id] * m).toFixed(4)) : Math.round(Number((now['pts.' + id] * m).toFixed(6)));
            key = type === 'mult' ? T('loy.earn.per', '{n} pts per TWD 1') : T('loy.earn.each', '{n} pts each time');
            out.textContent = isFinite(n) ? key.replace('{n}', n.toLocaleString('en-US', { maximumFractionDigits: 4 })) : '—';
            /* 算式寫出整類倍數乘在哪：購買＝幣別比率 × 品項倍數 × 整類倍數；其他＝給分 × 整類倍數 */
            if (isFinite(n)) {
              var num = function (v, x) { return Number(v).toLocaleString('en-US', { minimumFractionDigits: x ? 1 : 0, maximumFractionDigits: 4 }); };
              math.textContent = (type === 'mult' ? num(s.KC.TWD) + ' × ' + num(now['gamma.' + id], 1) : num(now['pts.' + id])) +
                ' × ' + T('ploy.ev.cat.' + cat) + ' ' + num(m, 1);
            }
          }
          var b = row.querySelector('[data-loy-state]');
          if (b) {
            b.className = 'badge ' + (on ? 'badge--success' : 'badge--neutral');
            b.setAttribute('data-i18n', on ? 'ploy.ev.badge-on' : 'ploy.ev.stopped');
            b.textContent = T(on ? 'ploy.ev.badge-on' : 'ploy.ev.stopped', on ? 'Earning' : 'Stopped');
          }
        });
      });
    };
    var clearErr = function (root) {
      each((root || document).querySelectorAll('[data-loy-cell] input[aria-invalid]'), function (i) { i.removeAttribute('aria-invalid'); });
      each((root || document).querySelectorAll('[data-loy-err]'), function (e) { e.hidden = true; });
    };
    var validate = function (root) {
      clearErr(root);
      var bad = Array.prototype.filter.call(root.querySelectorAll('[data-loy-cell] input'), function (i) { return !i.checkValidity(); });
      if (!bad.length) return true;
      bad.forEach(function (i) { i.setAttribute('aria-invalid', 'true'); });
      var err = root.querySelector('[data-loy-err]');
      if (err) err.hidden = false;
      bad[0].focus();
      return false;
    };
    var syncGlobals = function (root) {
      var s = settings();
      roots(root).forEach(function (r) {
        if (r.getAttribute('data-loy-root') !== 'artist') return;
        each(r.querySelectorAll('[data-loy-cell] input'), function (inp) {
          var path = inp.closest('[data-loy-cell]').getAttribute('data-loy-cell'), g = globalOf(path, s);
          var own = Number(inp.value) !== Number(inp.defaultValue), v = KIND[path.split('.')[0]].unit === '×' && Number.isInteger(g) ? g.toFixed(1) : String(g), keep = inp.value;
          inp.defaultValue = v;                       /* defaultValue＝全域值 */
          inp.value = own ? keep : v;
        });
      });
      paint(root);
    };
    var api = window.ztorLoyaltyTable = { paint: paint, syncGlobals: syncGlobals, validate: validate, clearErr: clearErr, html: function (part, mode) { return PARTS[part](mode); } };

    document.addEventListener('input', function (e) {
      if (!e.target.closest || !e.target.closest('[data-loy-cell]')) return;
      e.target.removeAttribute('aria-invalid');
      paint();
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-loy-reset]') : null;
      if (!b) return;
      var inp = b.closest('[data-loy-cell]').querySelector('input');
      inp.value = inp.defaultValue; inp.removeAttribute('aria-invalid');
      paint(); inp.focus();
    });
    document.addEventListener('i18n:applied', function () { paint(); });
    /* 別的分頁存了平台設定：編輯中的卡先不動，離開編輯時由頁面再叫一次 syncGlobals */
    document.addEventListener('ztor:loyalty-changed', function () {
      roots().forEach(function (r) { var host = r.closest('.is-editing'); if (!host) api.syncGlobals(r.parentElement); });
    });
  }

  if (me && me.getAttribute('data-part')) {
    var host = document.createElement('div');
    host.innerHTML = window.ztorLoyaltyTable.html(me.getAttribute('data-part'), me.getAttribute('data-mode'));
    while (host.firstChild) me.parentNode.insertBefore(host.firstChild, me);
    window.ztorLoyaltyTable.syncGlobals(me.parentNode);
  }
})();
