/* settlement-report.js — Admin 結算報表（2026-12-17 · D572，規格 §7.18）
   ---------------------------------------------------------------------------
   產生財務範本格式的 Excel：一檔兩個工作表「Settlement」「Transaction details」。
     · ticketWorkbook(ev, txList, range)：活動詳情交易明細的門票報表（這場活動＋目前的訂單日期區間）。
     · merchWorkbook(orders, range)：訂單管理的周邊報表（電子商店商品與純商品組合包）。
   資料一律取既有的訂單資料（js/orders-store.js 的 get／deductOf／platformLines）與活動交易
   （js/events-store.js），不另算一套：平台費、支付費照訂單記下的數字，信用卡退單準備金與
   退款服務費照 js/platform-fees.js 的 DEDUCT（D572）。欄名與狀態值照範本用英文（§7.18）。
   需要先載入：xlsx-lite.js、platform-fees.js、orders-store.js（門票報表另需 events-store.js）。
   ⚠ 原型示範：真實報表由後端依收入事件產生。
   --------------------------------------------------------------------------- */
(function () {
  "use strict";

  var B = function (v) { return { v: v, b: true }; };
  var round2 = function (n) { return Math.round(n * 100) / 100; };
  var CUR = { '$': 'USD', 'NT$': 'TWD', 'HK$': 'HKD' };
  function curCode(c) { c = String(c || '').trim(); return CUR[c] || c || 'USD'; }
  function creatorName(fallback) {
    var C = window.ztorCreator, c = C && C.get ? C.get() : null;
    return (c && (c.name || c.displayName || c.handle)) || fallback || 'Creator';
  }
  function nowText() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function methodText(m) { var O = window.ztorOrders; return O && O.methodText ? O.methodText(m) : (m || ''); }
  /* 狀態對照（§7.18「狀態對照」）：門票 valid/in/void、領取單位 pending/done/void、品項撤銷與履約 */
  var TK_STATUS = { valid: 'Actived', in: 'Redeemed', void: 'Revoked' };
  var PU_STATUS = { pending: 'Actived', unset: 'Actived', done: 'Redeemed', void: 'Revoked' };
  function itemStatus(it, o) {
    var vs = window.ztorOrders.voidState(it, o);
    return vs === 'voided' ? 'Revoked' : vs === 'redeemed' ? 'Redeemed' : 'Actived';
  }

  /* 組合包裡寄送的成員沒有領取單位，看所在包裹：已出貨以後算 Redeemed（§7.18 狀態對照，D584 · O44） */
  function memberStatus(o, i, j, voided) {
    if (voided) return 'Revoked';
    var P = window.ztorParcels, st = P && P.enabled(o) ? P.stageOf(o, i, j) : '';
    return st && st !== 'toship' && st !== 'label' ? 'Redeemed' : 'Actived';
  }

  /* 結算摘要（§7.18 工作表一）：銷售表＋扣項；sales＝[{name, qty, amount, price}] */
  function settlementSheet(head, itemHead, cur, sales, fees) {
    var rows = head.slice();
    rows.push([], [B(itemHead), B('Currency'), B('Unit Price'), B('Quantity Sold'), B('Transaction Amount')]);
    var total = 0;
    sales.sort(function (a, b) { return b.qty - a.qty; }).forEach(function (s) {
      rows.push([s.name, cur, s.price, s.qty, round2(s.amount)]); total += s.amount;
    });
    total = round2(total);
    rows.push(['', '', '', B('Total'), B(total)], []);
    var F = window.ztorFees.DEDUCT;
    /* 列名括號寫費率；期間內有不同費率時寫「per-item rates」（§7.18） */
    var rateOf = function (set) {
      var k = Object.keys(set || {});
      return k.length === 1 ? ' (' + k[0] + '%)' : k.length > 1 ? ' (per-item rates)' : '';
    };
    var less = [
      ['Credit Card Charge Back (' + F.reserve + '%)', fees.reserve],
      ['Payment Gateway Fee' + rateOf(fees.payRates), fees.payment],
      ['Ztor Service Fee' + rateOf(fees.platRates), fees.platform],
      ['Refund Service Fee (' + F.refund + '%)', fees.refund]
    ];
    rows.push([B('Settlement Summary'), B('Currency'), B('Amount')]);
    rows.push(['Total Transaction Amount', cur, total]);
    rows.push([B('Less:')]);
    var net = total;
    less.forEach(function (l) { rows.push([l[0], cur, -round2(l[1])]); net -= l[1]; });
    rows.push([B(fees.netLabel), cur, B(round2(net))]);
    return { name: 'Settlement', cols: [44, 10, 12, 14, 18], rows: rows };
  }

  /* ── 門票報表 ─────────────────────────────────────────── */
  function ticketWorkbook(ev, txList, range) {
    var O = window.ztorOrders, F = window.ztorFees;
    var cur = ev.currency || 'TWD', artist = creatorName((ev.lineup || [])[0]);
    var sales = {}, fees = { platform: 0, payment: 0, reserve: 0, refund: 0, platRates: {}, payRates: {}, netLabel: 'Net Ticket Sales to be received from Ztor' };
    var H = ['Order Number', 'Updated Time', 'Order Time', 'Organizer/Artist Name', 'Type', 'Event Name', 'Event Date & Time',
      'Ticket Category / Bundle Name', 'Ticket OID', 'Quantity', 'Event Seat', 'Product Sku Name', 'Product OID', 'Applied Promo Code',
      'Currency', 'Unit Price', 'Discount', 'Final Transaction Amount', 'Revoked Transaction Amount', 'Revoke Reason', 'Status',
      'Payment Type', 'Payment Method', 'Payment ID', 'Payment Reference ID', 'Payment Reference State',
      'Member Last Name', 'Member First Name', 'Member Phone No.', 'Member Email'];
    var detail = [H.map(B)];
    (txList || []).forEach(function (tx) {
      var o = O.get(tx.orderId);
      if (!o) return;
      var voided = tx.status === 'voided', isB = tx.kind === 'bundle';
      var per = tx.qty || 1, unit = round2(tx.gross / per);
      var updated = voided ? (tx.voidedAt || '') : (tx.paidAt || '');
      var orderAt = tx.paidAt || tx.orderDate || '';
      var pm = o.payment || {};
      var tail = function () {
        return [pm.provider || '', methodText(pm.method), pm.paymentId || '', '', 'Succeeded',
          '', tx.buyer || '', '', (o.buyer && o.buyer.contact) || ''];
      };
      var common = function (type, name, oid, qty, sku, pOid, price, final, status) {
        return [tx.orderId, updated, orderAt, artist, type, ev.name, (o.tickets[0] || {}).when || ev.date,
          name, oid, qty, '-', sku, pOid, '', cur, price, price === '-' ? '-' : 0, final,
          final === '-' ? '-' : voided ? final : '', final === '-' ? '-' : voided ? (tx.voidReason || '') : '', status].concat(tail());
      };
      if (!isB) {
        o.tickets.forEach(function (tk) {
          detail.push(common('Ticket', tx.tier, tk.code, 1, '', '', unit, unit, TK_STATUS[tk.status] || 'Actived'));
        });
      } else {
        var it = o.items[0] || {}, tPer = Math.max(1, Math.round(o.tickets.length / per));
        /* 組合包裡每個商品成員都列（現場領取一個領取單位一列；物流配送沒有單位，一個成員一列） */
        var pickups = (it.members || []).filter(function (m) { return m.mode !== 'ticket'; });
        for (var g = 0; g < per; g++) {
          var tks = o.tickets.slice(g * tPer, (g + 1) * tPer);
          detail.push(common('Bundle', tx.tier, tks.map(function (t) { return t.code; }).join(' / '), 1, '', '', unit, unit,
            voided ? 'Revoked' : (tks[0] && tks[0].status === 'in' ? 'Redeemed' : 'Actived')));
          pickups.forEach(function (m) {
            if (!(m.units && m.units.length)) {
              detail.push(common('Bundle', tx.tier, '', Math.max(1, Math.round((m.qty || 1) / per)), m.name, '', '-', '-', memberStatus(o, 0, it.members.indexOf(m), voided)));
              return;
            }
            var n = Math.max(1, Math.round(m.units.length / per));
            m.units.slice(g * n, (g + 1) * n).forEach(function (u) {
              detail.push(common('Bundle', tx.tier, '', 1, m.name, u.code, '-', '-', PU_STATUS[u.status] || 'Actived'));
            });
          });
        }
      }
      /* 結算：已撤銷不計入售出與成交；平台費、支付費、準備金只算已付款；退款服務費只算已撤銷 */
      if (voided) { fees.refund += Math.round(tx.gross * F.DEDUCT.refund / 100); return; }
      var key = (isB ? 'B:' : 'T:') + tx.tier;
      var s = sales[key] || (sales[key] = { name: tx.tier, qty: 0, amount: 0, price: unit });
      s.qty += per; s.amount += tx.gross; s.price = unit;
      fees.platform += tx.fee || 0;
      fees.payment += O.payFee ? O.payFee(tx.gross) : 0;
      if (tx.gross > 0) {
        fees.platRates[Math.round((tx.fee || 0) / tx.gross * 1000) / 10] = 1;
        fees.payRates[Math.round((O.payFee ? O.payFee(tx.gross) : 0) / tx.gross * 1000) / 10] = 1;
      }
      fees.reserve += Math.round(tx.gross * F.DEDUCT.reserve / 100);
    });
    var dates = (ev.sessions && ev.sessions.length)
      ? ev.sessions.map(function (x) { return x.date; }).filter(Boolean).sort()
      : [ev.date];
    var showDate = dates.length > 1 ? dates[0] + ' – ' + dates[dates.length - 1] : (dates[0] || '');
    var head = [
      [B('Show Name'), ev.name], [B('Show Date'), showDate], [B('Venue'), ev.venue || 'Online'],
      [B('Organizer/Artist'), artist], [B('Order period'), range || 'All'], [B('Reported date as of'), nowText()]
    ];
    var sheets = [
      settlementSheet(head, 'Ticket Category / Bundle Name', cur, Object.keys(sales).map(function (k) { return sales[k]; }), fees),
      { name: 'Transaction details', cols: H.map(function (h) { return Math.max(12, h.length + 2); }), rows: detail }
    ];
    return { sheets: sheets, count: Math.max(0, detail.length - 1) };
  }

  /* ── 周邊報表 ─────────────────────────────────────────── */
  function merchWorkbook(orders, range) {
    var O = window.ztorOrders;
    var artist = creatorName(), cur = 'USD';
    var sales = {}, fees = { platform: 0, payment: 0, reserve: 0, refund: 0, platRates: {}, payRates: {}, netLabel: 'Net Product Sales to be received from Ztor' };
    var H = ['Order Number', 'Updated Time', 'Order Time', 'Organizer/Artist Name', 'Type', 'Campaign Name', 'Campaign Date',
      'Bundle Name', 'Product Sku Name', 'Product OID', 'Quantity', 'Applied Promo Code', 'Currency', 'Unit Price', 'Discount',
      'Final Transaction Amount', 'Revoked Transaction Amount', 'Revoke Reason', 'Status', 'Payment Type', 'Payment Method',
      'Payment ID', 'Payment Reference ID', 'Payment Reference State', 'Member Last Name', 'Member First Name',
      'Member Phone No.', 'Member Email'];
    var detail = [H.map(B)];
    var hasTicket = function (it) {
      return it.mode === 'ticket' || (it.mode === 'bundle' && (it.members || []).some(function (m) { return m.mode === 'ticket'; }));
    };
    (orders || []).forEach(function (o) {
      /* 含門票的品項（門票、含門票的組合包）在門票報表；同一張單其餘的商品與純商品組合包留在這裡（§7.18） */
      if (o.pay === 'unpaid' || o.pay === 'expired') return;
      var items = (o.items || []).filter(function (it) { return !hasTicket(it); });
      if (!items.length) return;
      cur = curCode(o.cur || '$');
      var dec = o.dec != null ? o.dec : 2;
      var A = o.amounts || {}, d = o.discount || {}, pm = o.payment || {};
      var goodsC = O.toCents(A.goods) || 1;
      var discC = O.toCents(d.tierAmount) + O.toCents(d.codeAmount) + O.toCents(d.thresholdAmount);
      var orderAt = pm.paidAt || o.date || '';
      var tail = [pm.provider || '', methodText(pm.method), pm.paymentId || '', '', o.pay === 'paid' || o.pay === 'cancelled' ? 'Succeeded' : '',
        '', (o.buyer && o.buyer.name) || '', '', (o.buyer && o.buyer.contact) || ''];
      /* 這張單在周邊報表裡的品項實付占全單多少——同一張單有門票時，平台費、支付費、準備金依此分攤（§7.18 推導） */
      var shareC = 0;
      items.forEach(function (it) {
        var amtC = Math.round(Number(it.amt || 0) * 100);
        var discShare = Math.round(discC * amtC / goodsC);
        var final = round2((amtC - discShare) / 100), voided = O.voidState(it, o) === 'voided';
        var unit = round2(amtC / 100 / (it.qty || 1));
        var name = it.nameKey && window.i18nT ? window.i18nT(it.nameKey) : it.name;
        var oid = (it.units && it.units[0] && it.units[0].code) || (o.id + '-' + String(o.items.indexOf(it) + 1).padStart(2, '0'));
        var updated = voided ? (it.voidedAt || '') : orderAt;
        var row = [o.id, updated, orderAt, artist, it.mode === 'bundle' ? 'Bundle' : 'Product', '', '',
          it.mode === 'bundle' ? name : '', it.mode === 'bundle' ? '' : name,
          it.mode === 'bundle' ? '' : oid, it.qty, d.code || '', cur, unit, round2(discShare / 100), final,
          voided ? final : '', voided ? (it.voidReason || '') : '', itemStatus(it, o)].concat(tail);
        detail.push(row);
        if (it.mode === 'bundle') {
          (it.members || []).forEach(function (m, j) {
            var units = m.units && m.units.length ? m.units : [{ code: '', is: memberStatus(o, o.items.indexOf(it), j, voided) }];
            units.forEach(function (u) {
              detail.push([o.id, updated, orderAt, artist, 'Bundle', '', '', name, m.nameKey && window.i18nT ? window.i18nT(m.nameKey) : m.name,
                u.code, m.units && m.units.length ? 1 : m.qty, d.code || '', '-', '-', '-', '-', '-', '-', u.is || PU_STATUS[u.status] || 'Actived'].concat(tail));
            });
          });
        }
        if (voided) { fees.refund += round2((amtC - discShare) / 100 * window.ztorFees.DEDUCT.refund / 100); return; }
        shareC += amtC;
        fees.reserve += final * window.ztorFees.DEDUCT.reserve / 100;   /* 準備金＝未撤銷品項的折後實付 × 比例（同 deductOf） */
        var s = sales[name] || (sales[name] = { name: name, qty: 0, amount: 0, price: unit });
        s.qty += it.qty || 1; s.amount += final;
      });
      var ratio = shareC / goodsC;
      if (shareC > 0) {
        items.forEach(function (it) { if (it.feePct != null && O.voidState(it, o) !== 'voided') fees.platRates[it.feePct] = 1; });
        /* 支付費率：全站同一個（§7.6，訂單詳情也寫 2.4%）；示範訂單的支付費是手寫數字，不從金額反推 */
        if (O.toCents(A.payment)) fees.payRates['2.4'] = 1;
      }
      fees.platform += O.toCents(A.platform) / 100 * ratio;
      fees.payment += O.toCents(A.payment) / 100 * ratio;
    });
    var head = [
      [B('Campaign Name'), artist + ' E-Shop'], [B('Order period'), range || 'All'],
      [B('Organizer/Artist'), artist], [B('Reported date as of'), nowText()]
    ];
    var sheets = [
      settlementSheet(head, 'Product Sku / Bundle Name', cur, Object.keys(sales).map(function (k) { return sales[k]; }), fees),
      { name: 'Transaction details', cols: H.map(function (h) { return Math.max(12, h.length + 2); }), rows: detail }
    ];
    return { sheets: sheets, count: Math.max(0, detail.length - 1) };
  }

  window.ztorSettlement = { ticketWorkbook: ticketWorkbook, merchWorkbook: merchWorkbook };
})();
