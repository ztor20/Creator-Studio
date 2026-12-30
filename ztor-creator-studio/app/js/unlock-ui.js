/* ============================================================
   UnlockUI — 解鎖後購買（S163，D630）在 Creator Studio 各頁共用的畫面片段與擋下訊息（2026-12-29，第 1 批；2026-12-30 D634：獨立開關退場，改成購買條件「限庫房解鎖購買」）
   資料一律問 js/unlock-store.js（UnlockStore），本檔只負責「畫出來」與「跳哪一種彈窗」。
   彈窗走 js/ztor-dialog.js（pattern 5.1.8：擋下＝第 7 類提示告知、改鎖定前提醒＝第 2 類確認後執行）。

     UnlockUI.badgeHtml()                 → 鎖定標示（.badge--locked，掛 data-feat="S163"）
     UnlockUI.panelHtml(key)              → 條件卡裡的內容：隱藏提醒＋所在庫房清單（含空狀態）
     UnlockUI.condBody(key)               → 購買條件「限庫房解鎖購買」卡片（js/purchase-conds.js ctx.vault.body）要的內容：已存＝panelHtml、還沒存＝下一步提示
     UnlockUI.blockOff(name, key, members)→ 「『{商品}』還在庫房裡」告知（需求 八.1）；members＝組合包的鎖定成員名稱（可省略）
     UnlockUI.blockMembers(name, members) → 組合包含鎖定成員、不能關閉（需求 六.4）
     UnlockUI.blockOn(name, bundles)      → 商品在未鎖定組合包裡、不能改鎖定（需求 六.4）；bundles＝[{ name, href }]
     UnlockUI.confirmSelling(ticket, asSave) → 販售中改成鎖定前的提醒（規格〔推導；呈現參考〕）→ Promise<boolean>；asSave＝細節頁按儲存時跳，主鈕寫「儲存」
     UnlockUI.pendingSwitch(opts)         → 細節頁「編輯 → 儲存」用的待存開關（5.1.5.1 §2.22、5.1.5.9 §2.9；2026-12-29 使用者裁決）：
                                             切換只改待存值、按儲存才寫進 UnlockStore。opts＝{ key(), canOn(), canOff(), selling(), paint(), editable() }，
                                             canOn／canOff 回 Promise<boolean>（擋下時自己跳訊息）。回傳 { current, committed, flip, reset, needsConfirm, commit }
     UnlockUI.unlockedBundlesWith(pid)    → 含這件商品、沒設這個條件、而且上架中或已排定上架的電子商店組合包（D639；草稿、已下架、已封存不擋）
     UnlockUI.projectPlansWith(pid)       → 含這件商品、販售中或已發布還沒開賣的項目方案 [{ label, href }]（D639；草稿與已結束的項目不算）
     UnlockUI.blockPlans(name, plans)     → 商品在項目方案裡、不能加上這個條件
     UnlockUI.bundleLockIssues(bundle)    → 沒設這個條件的組合包裡，設了這個條件的成員（商品與門票）；有就不能上架、重新上架或排定上架（D639）
     UnlockUI.blockBundleList(name, ms)   → 上面那種情況的擋下告知
     UnlockUI.blockDelete(name, keys)     → 還在庫房裡、不能刪除；有擋下回 true（keys 可以是一個或多個引用鍵）
     UnlockUI.blockSession(name, rows)    → 場次的門票還在庫房裡、不能移除該場次；rows＝[{ name, key }]，有擋下回 true
     UnlockUI.pickLocked(pid)             → 這件商品設了這個條件（方案與未設條件的組合包不能加入）
     UnlockUI.lockedMembersOf(bundle)     → 組合包裡設了限庫房解鎖購買的商品成員
     UnlockUI.describe(key)               → 商品獎勵一列要的唯讀資訊（第 2 批，媒體庫 F5）：
                                             { key, kind:'product'|'bundle'|'ticket', name, img, price, status, tone, hidden, href, gone }
                                             gone＝草稿、已封存或已刪除（不在選擇清單裡）；找不到資料回 null
     UnlockUI.lockedCatalog()             → 這位創作者全部的鎖定商品（一般商品、組合包、門票），不含 gone 的（需求 二.3）
   ============================================================ */
(function () {
  'use strict';
  function U() { return window.UnlockStore; }
  function T(key, fb) { var v = window.i18nT && window.i18nT(key); return (v && v !== key) ? v : fb; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fill(s, map) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return map[k] != null ? map[k] : m; }); }

  function statusText(v) {
    return T('vault.status.' + v.status, v.status);
  }
  function vaultRows(list) {
    return list.map(function (v) {
      return '<a class="data-list__row data-list__row--go" href="' + esc(U().vaultHref(v)) + '">' +
        '<div class="data-list__row-main"><div class="data-list__body">' +
          '<div class="data-list__title">' + esc(U().vaultName(v)) + '</div>' +
          '<div class="data-list__meta">' + esc(statusText(v)) + '</div>' +
        '</div></div>' +
        '<span class="data-list__go" aria-hidden="true"><i data-lucide="chevron-right" class="ztor-icon"></i></span>' +
      '</a>';
    }).join('');
  }
  function listHtml(items, icon) {
    return '<ul class="payout-dialog__list">' + items.map(function (n) {
      var lbl = (n && typeof n === 'object') ? n.label : n;
      var txt = (n && typeof n === 'object' && n.href) ? '<a class="payout-dialog__list-link" href="' + esc(n.href) + '">' + esc(lbl) + '</a>' : '<span>' + esc(lbl) + '</span>';
      return '<li class="payout-dialog__list-item"><i data-lucide="' + icon + '" class="ztor-icon"></i>' + txt + '</li>';
    }).join('') + '</ul>';
  }
  function notice(o) {
    if (window.ztorDialog) return window.ztorDialog.notice(o);
    return Promise.resolve();
  }

  window.UnlockUI = {
    badgeHtml: function () {
      return '<span class="badge badge--locked" data-feat="S163" data-unlock-badge><span data-i18n="unlock.badge">' + esc(T('unlock.badge', 'Vault unlock')) + '</span></span>';
    },
    /* 購買條件「限庫房解鎖購買」卡片裡、說明句以下的內容（D634）：已存＝隱藏提醒＋所在庫房；還沒存＝下一步提示 */
    condBody: function (key) {
      var S = U();
      if (key && S && S.isLocked(key)) return this.panelHtml(key);
      return '<p class="cond-list__note" data-unlock-next>' + esc(T('unlock.card.next', 'Once it’s saved, add it as a reward under a vault’s Contents in Media Vault.')) + '</p>';
    },
    panelHtml: function (key) {
      var S = U();
      if (!S || !S.isLocked(key)) return '';
      var list = S.vaultsOf(key);
      var html = '';
      if (S.hiddenFromAll(key)) {
        html += '<div class="info-banner" data-unlock-hidden>' +
          '<i data-lucide="eye-off" class="ztor-icon info-banner__icon"></i>' +
          '<span class="info-banner__text"><span class="info-banner__title" data-i18n="unlock.hidden.title">' + esc(T('unlock.hidden.title', 'Hidden from all fans for now')) + '</span>' +
          '<span class="info-banner__desc" data-i18n="unlock.hidden.desc">' + esc(T('unlock.hidden.desc', 'Fans can only unlock it through a listed vault.')) + '</span></span>' +
        '</div>';
      }
      html += '<p class="cond-list__note" data-i18n="unlock.vaults.h">' + esc(T('unlock.vaults.h', 'In vaults')) + '</p>';
      html += list.length
        ? '<div class="data-list" data-unlock-vaults>' + vaultRows(list) + '</div>'
        : '<p class="cond-list__note" data-unlock-vaults-empty data-i18n="unlock.vaults.empty">' + esc(T('unlock.vaults.empty', 'Not in any vault yet. Add it as a reward in a vault’s Contents in Media Vault.')) + '</p>';
      return html;
    },
    blockOff: function (name, key, members) {
      var S = U();
      var vs = S.vaultsOf(key);
      var names = vs.map(function (v) { return S.vaultName(v); }).join(T('unlock.sep', ', '));
      var html = '<p>' + esc(fill(T('unlock.off.body', 'This item is in these vaults: {vaults}. Remove it from each vault before you remove Vault unlock only.'), { vaults: names })) + '</p>' +
        listHtml(vs.map(function (v) { return { label: S.vaultName(v), href: S.vaultHref(v) }; }), 'lock');
      if (members && members.length) {
        html += '<p>' + esc(T('unlock.members.also', 'It also has items set to Vault unlock only. Remove them, or remove the condition from each of them, too.')) + '</p>' + listHtml(members, 'package');
      }
      return notice({
        title: fill(T('unlock.off.title', '“{name}” is still in a vault'), { name: name }),
        body: { html: html },
        okLabel: T('dlg.ok', 'Got it')
      });
    },
    blockMembers: function (name, members) {
      return notice({
        title: fill(T('unlock.members.title', '“{name}” has items set to Vault unlock only'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.members.body', 'Remove these items, or remove Vault unlock only from each of them, before you remove it from this bundle.')) + '</p>' + listHtml(members, 'package') },
        okLabel: T('dlg.ok', 'Got it')
      });
    },
    blockOn: function (name, bundles) {
      return notice({
        title: fill(T('unlock.on.title', '“{name}” is in bundles without Vault unlock only'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.on.body', 'Unlist these bundles, remove it from them, or add Vault unlock only to them first.')) + '</p>' + listHtml(bundles, 'package') },
        okLabel: T('dlg.ok', 'Got it')
      });
    },
    blockPlans: function (name, plans) {
      return notice({
        title: fill(T('unlock.plans.title', '“{name}” is in project plans'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.plans.body', 'These plans are on sale or already published. Remove it from them before you add Vault unlock only.')) + '</p>' + listHtml(plans, 'rocket') },
        okLabel: T('dlg.ok', 'Got it')
      });
    },
    blockBundleList: function (name, members) {
      return notice({
        title: fill(T('unlock.list.title', '“{name}” can’t be listed yet'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.list.body', 'These items are set to Vault unlock only, but the bundle isn’t. Add the condition to the bundle first:')) + '</p>' + listHtml(members, 'lock') },
        okLabel: T('dlg.ok', 'Got it')
      });
    },
    blockDelete: function (name, keys) {
      var S = U(), seen = {}, vs = [];
      if (!S || !S.on()) return false;
      [].concat(keys || []).forEach(function (k) { S.vaultsOf(k).forEach(function (v) { if (!seen[v.id]) { seen[v.id] = 1; vs.push(v); } }); });
      if (!vs.length) return false;
      notice({
        title: fill(T('unlock.off.title', '“{name}” is still in a vault'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.del.body', 'Remove it from these vaults before you delete it:')) + '</p>' + listHtml(vs.map(function (v) { return { label: S.vaultName(v), href: S.vaultHref(v) }; }), 'lock') },
        okLabel: T('dlg.ok', 'Got it')
      });
      return true;
    },
    blockSession: function (name, rows) {
      var S = U();
      if (!S || !S.on()) return false;
      var out = [];
      (rows || []).forEach(function (r) { S.vaultsOf(r.key).forEach(function (v) { out.push({ label: fill(T('unlock.sess.row', '{ticket} · {vault}'), { ticket: r.name, vault: S.vaultName(v) }), href: S.vaultHref(v) }); }); });
      if (!out.length) return false;
      notice({
        title: fill(T('unlock.sess.title', '“{name}” has tickets in a vault'), { name: name }),
        body: { html: '<p>' + esc(T('unlock.sess.body', 'Remove these tickets from their vaults before you remove this date:')) + '</p>' + listHtml(out, 'ticket') },
        okLabel: T('dlg.ok', 'Got it')
      });
      return true;
    },
    confirmSelling: function (ticket, asSave) {
      if (!window.ztorDialog) return Promise.resolve(true);
      return window.ztorDialog.confirm({
        title: T('unlock.sell.title', 'Limit this to fans who unlock a vault?'),
        body: ticket ? T('unlock.sell.body.ticket', 'Fans who haven’t unlocked it can’t buy it from now on. Unlocked fans still wait for its sale period.')
                     : T('unlock.sell.body', 'Fans who haven’t unlocked it can’t buy it from now on, and it stops working in their carts.'),
        okLabel: asSave ? T('product-detail.btn.save-changes', 'Save') : T('unlock.sell.ok', 'Switch now')
      });
    },
    pendingSwitch: function (opts) {
      var pending = null;
      function committed() { var k = opts.key(), S = U(); return !!(k && S && S.isLocked(k)); }
      function current() { return pending === null ? committed() : pending; }
      var api = {
        confirmed: false,
        current: current,
        committed: committed,
        /* 回到已存的狀態一律放行（取消編輯時快照還原也會點這顆開關，不能被擋下或跳提醒） */
        flip: function () {
          if (opts.editable && !opts.editable()) return Promise.resolve();   /* 檢視態不能切（鍵盤或程式點擊也擋） */
          var next = !current();
          var gate = next === committed() ? Promise.resolve(true) : (next ? opts.canOn() : opts.canOff());
          return Promise.resolve(gate).then(function (ok) {
            if (!ok) return;
            pending = next === committed() ? null : next;
            opts.paint();
          });
        },
        reset: function () { pending = null; api.confirmed = false; opts.paint(); },
        /* 販售中、這次儲存要改成鎖定：儲存前提醒（5.1.5.1 §2.22「儲存前提醒」） */
        needsConfirm: function () { return pending === true && !api.confirmed && !!opts.selling(); },
        commit: function () {
          var k = opts.key(), S = U();
          if (pending !== null && k && S) S.setLocked(k, pending);
          pending = null; api.confirmed = false;
          opts.paint();
        }
      };
      return api;
    },
    unlockedBundlesWith: function (pid) {
      var S = U(), P = window.ProductsStore;
      if (!S || !S.on() || !P || !P.bundlesUsing) return [];
      var L = window.ListingState;
      var own = (P.bundlesUsing(pid) || []).filter(function (b) {
        if (S.isLocked(S.keyOf.bundle(b.id)) || b.archived || b.draft || b.deleted) return false;
        return L ? (!L.isUnlisted(b) || !!b.listAt) : b.listed !== false;
      });
      /* 活動組合包（events-store）：活動發布後就算上架中或已排定（D639）；商品成員只有名稱時用名稱對 */
      var E = window.ztorEvents, p = P.get(pid), seen = {};
      own.forEach(function (b) { seen[b.id] = 1; });
      if (E) (E.list() || []).forEach(function (ev) {
        if (ev.status === 'draft' || ev.status === 'ended' || ev.status === 'cancelled' || ev.unlisted || ev.archived || (E.isRemoved && E.isRemoved(ev.id))) return;
        (ev.bundles || []).forEach(function (b) {
          if (seen[b.id] || b.listed === false || b.archived || b.deleted || S.isLocked(S.keyOf.eventBundle(ev.id, b.id))) return;
          if (!(b.products || []).some(function (x) { return x.productId ? x.productId === pid : !!(p && x.name === p.name); })) return;
          seen[b.id] = 1;
          own.push({ id: b.id, name: txt(b.name) });
        });
      });
      return own;
    },
    /* 項目方案的示範資料只有一份、每個項目共用（project-detail.html 的種子方案依商品目錄順序取件），這裡照同一份順序推；ASSUMPTIONS UIA-381 */
    projectPlansWith: function (pid) {
      var S = U(), PR = window.ztorProjects, P = window.ProductsStore;
      if (!S || !S.on() || !PR || !P) return [];
      var ids = this.planProducts(), i = -1, p = P.get(pid);
      ids.forEach(function (id, n) { var q = P.get(id); if (id === pid || (p && q && (q.id || id) === (p.id || pid))) i = n; });
      if (i < 0) return [];
      var zh = (document.documentElement.lang || '').indexOf('zh') === 0;
      var PLANS = { fund: [[zh ? '入門支持' : 'Supporter', [0]], [zh ? '標準組合' : 'Standard bundle', [0, 1, 2]], [zh ? '典藏支持者' : 'Collector’s edition', [0, 3, 4]]],
        preorder: [[zh ? '標準版' : 'Standard', [0, 1]], [zh ? '雙人典藏版' : 'Two-copy edition', [0, 2, 3]]] };
      return PR.list().filter(function (x) { return PLANS[x.type] && (x.status === 'published' || x.status === 'scheduled'); }).map(function (x) {
        var hit = PLANS[x.type].filter(function (pl) { return pl[1].indexOf(i) >= 0; }).map(function (pl) { return pl[0]; });
        return hit.length ? { label: (zh ? x.name : (x.nameEn || x.name)) + (zh ? '：' : ': ') + hit.join(T('unlock.sep', ', ')), href: 'project-detail.html?id=' + encodeURIComponent(x.id) } : null;
      }).filter(Boolean);
    },
    /* 種子方案能用的商品：目錄依名稱去重、去掉示範資料一開始就鎖定的（鎖定商品不能進方案，D639） */
    planProducts: function () {
      var S = U(), P = window.ZTOR_PRODUCTS || {}, seen = {};
      return Object.keys(P).filter(function (k) {
        var n = P[k].name;
        if (!n || seen[n]) return false;
        seen[n] = 1;
        return !(S && S.on() && S.seedLocked('p:' + (P[k].id || k)));
      });
    },
    pickLocked: function (pid) {
      var S = U(), P = window.ProductsStore; if (!S || !pid) return false;
      var p = P && P.get ? P.get(pid) : null;
      return S.isLocked(S.keyOf.product((p && p.id) || pid));
    },
    /* 含票券的組合包：成員帶 eventId＋tierIds（bundle-detail、電子商店）；活動組合包的引用鍵帶活動 id */
    bundleLockIssues: function (bundle) {
      var S = U(), E = window.ztorEvents, out = [];
      if (!S || !S.on() || !bundle) return out;
      var ms = bundle.members || [], tk = ms.filter(function (m) { return m.eventId; })[0];
      if (S.isLocked(S.keyOf.bundle(bundle.id)) || (tk && S.isLocked(S.keyOf.eventBundle(tk.eventId, bundle.id)))) return out;
      ms.forEach(function (m) {
        if (!m.eventId) return;
        var ev = E && E.get(m.eventId);
        (m.tierIds || []).forEach(function (tid) {
          if (!S.isLocked(S.keyOf.ticket(m.eventId, tid))) return;
          var t = ev && (ev.tiers || []).filter(function (x) { return x.id === tid; })[0];
          out.push({ label: (t && txt(t.name)) || tid, href: 'event-detail.html?id=' + encodeURIComponent(m.eventId) });
        });
      });
      return out.concat(this.lockedMembersOf({ members: ms.filter(function (m) { return !m.eventId; }) }));
    },
    lockedMembersOf: function (bundle) {
      var S = U(), P = window.ProductsStore;
      if (!S || !bundle) return [];
      return (bundle.members || []).filter(function (m) { return m.productId && S.isLocked(S.keyOf.product(m.productId)); })
        .map(function (m) { var p = P && P.get ? P.get(m.productId) : null; return { label: (p && p.name) || m.productId, href: 'product-detail.html?id=' + encodeURIComponent(m.productId) }; });
    },
    bundleLink: function (b) { return { label: b.name || b.id, href: 'bundle-detail.html?id=' + encodeURIComponent(b.id) }; },
    describe: describe,
    lockedCatalog: function () {
      var S = U();
      if (!S || !S.on()) return [];
      return allKeys().filter(function (k) { return S.isLocked(k); }).map(describe).filter(function (d) { return d && !d.gone; });
    }
  };

  /* ── 商品獎勵的唯讀資訊（第 2 批）──────────────────────────────────────
     資料取自商城：一般商品與電子商店組合包問 ProductsStore（js/products-store.js），門票與活動組合包問 ztorEvents（js/events-store.js）。
     販售狀態沿用電子商店的徽章字（shop.status.*）與色調（ListingState.STATUS_META）；門票沒有自己的狀態欄，
     依活動狀態推（開賣中＝販售中、排定＝即將開賣、結束＝販售結束；張數賣完＝售罄）〔呈現假設 UIA-382〕。 */
  function tone(st) {
    var L = window.ListingState, m = L && L.STATUS_META && L.STATUS_META[st];
    return (m && m.tone) || 'neutral';
  }
  function img(src, base) {
    if (!src) return '';
    return /^(data:|blob:|https?:|\/|images\/)/.test(src) ? src : base + src;
  }
  function txt(v) { if (v && typeof v === 'object') { var l = (document.documentElement.lang || '').indexOf('zh') === 0 ? 'zh' : 'en'; return v[l] || v.en || ''; } return v == null ? '' : String(v); }
  function priceText(p) {
    var n = Number(String(p && p.price != null ? p.price : '').replace(/[^0-9.]/g, ''));
    if (!isFinite(n) || p.price === '' || p.price == null) return '—';
    var nick = p.currency === 'TWD' || (function () { try { return localStorage.getItem('ztor.persona') === 'nick'; } catch (e) { return false; } })();
    return (nick ? 'NT$' + Math.round(n).toLocaleString('en-US') : '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2)));
  }
  function allKeys() {
    var P = window.ProductsStore, E = window.ztorEvents, out = [], seen = {};
    function add(k) { if (!seen[k]) { seen[k] = 1; out.push(k); } }
    if (P) {
      var all = P.all() || {};
      Object.keys(all).forEach(function (id) { var p = all[id]; add('p:' + ((p && p.id) || id)); });   /* 別名（同一份商品兩個 id）只算一次 */
      (P.bundles() || []).forEach(function (b) { add('b:' + b.id); });
    }
    if (E) (E.list() || []).forEach(function (ev) {
      (ev.tiers || []).forEach(function (t) { add('et:' + ev.id + ':' + t.id); });
      (ev.bundles || []).forEach(function (b) { add('eb:' + ev.id + ':' + b.id); });
    });
    return out;
  }
  function describe(key) {
    var m = String(key || '').split(':'), P = window.ProductsStore, E = window.ztorEvents;
    if (m[0] === 'p' && P) {
      var p = P.get(m[1]);
      if (!p) return null;
      var st = P.statusOf(p);
      return { key: key, kind: 'product', name: txt(p.name), img: img(p.img, 'images/products/'), price: priceText(p), status: st, tone: tone(st),
        hidden: p.shown === false, href: 'product-detail.html?id=' + encodeURIComponent(p.id || m[1]), gone: !!(p.draft || p.isDraft || p.deleted || p.archived || st === 'draft') };
    }
    if (m[0] === 'b' && P) {
      var seed = P.getBundle(m[1]), b = window.ztorGetBundle ? window.ztorGetBundle(m[1]) : null;
      if (!seed || !b) return null;
      var bs = P.bundleStatusOf(seed);
      return { key: key, kind: 'bundle', name: txt(b.name), img: img(b.img, 'images/products/'), price: b.price || '—', status: bs, tone: tone(bs),
        hidden: seed.shown === false, href: 'bundle-detail.html?id=' + encodeURIComponent(m[1]), gone: !!(seed.draft || seed.archived || seed.deleted || bs === 'draft') };
    }
    if ((m[0] === 'et' || m[0] === 'eb') && E) {
      var ev = E.get(m[1]);
      if (!ev) return null;
      var list = m[0] === 'et' ? ev.tiers : ev.bundles;
      var t = (list || []).filter(function (x) { return x.id === m[2]; })[0];
      if (!t) return null;
      var es = ev.status === 'scheduled' ? 'coming' : ev.status === 'ended' ? 'ended' : (ev.status === 'on-sale' || ev.status === 'live') ? 'live' : 'unlisted';
      if (m[0] === 'et' && es === 'live' && t.qty && (t.sold || 0) >= t.qty) es = 'soldout';
      var po = m[0] === 'et' ? E.priceOf(ev, t) : E.bundlePriceOf(ev, t);
      var evImg = (ev.images && ev.images.keyvisual) || '';
      var pic = m[0] === 'eb' && t.products && t.products[0] && t.products[0].img ? t.products[0].img : (t.img || evImg);
      return { key: key, kind: m[0] === 'et' ? 'ticket' : 'bundle', name: txt(ev.name) + ' · ' + txt(t.name), img: typeof pic === 'string' ? img(pic, 'images/products/') : '',
        price: E.moneyIn(po), status: es, tone: tone(es), hidden: m[0] === 'et' ? !!t.hidden : t.shown === false,
        href: 'event-detail.html?id=' + encodeURIComponent(ev.id), gone: !!(ev.status === 'draft' || ev.archived || (E.isRemoved && E.isRemoved(ev.id))) };
    }
    return null;
  }
})();
