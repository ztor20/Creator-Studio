/* settlement-report.js — Admin 結算報表與物流對帳表（2026-12-17 · D572；2026-12-28 D609、D610、D611，規格 §7.18）
   ---------------------------------------------------------------------------
   產生財務範本格式的 Excel：一檔兩個工作表「Settlement」「Transaction details」。
     · ticketWorkbook(ev, txList, range)：活動詳情交易明細的門票報表（這場活動＋目前的訂單日期區間）。
     · merchWorkbook(orders, range)：訂單管理的周邊報表（電子商店商品與純商品組合包）。
     · shippingWorkbook(orders, range)：Ztor 內部物流對帳表（§7.18「物流對帳表」，O48），一張出貨單一列。
   資料一律取既有的訂單資料，不另算一套（§7.18「報表只讀既有的訂單、收入事件與撤銷紀錄」）：
     · 每列品項的品項實付、平台費、支付費、信用卡退單準備金都取 js/orders-store.js 的 feeSplit()（D610：整張訂單算一次再拆到每列，
       最後一列吸收差額），門票、周邊兩份各自加總自己那幾列；運費那部分的支付費歸 Ztor，不進藝人扣項。
     · 撤銷列照 deductOf().voidLines 的口徑（D611）：平台費、準備金退回藝人；支付費依「支付手續費」誰負擔，藝人負擔＝不退回、
       照樣算在支付費那一列；退款服務費選 Ztor 負擔時免收（寫 0）；藝人負擔的換匯手續費與運費另列一個扣項
       「Void costs borne by creator」，有值才列（D619，§7.18 結算摘要）。
     · 免運出貨單成本（O47，只有周邊報表）＝labelByParcel()：orders-store deductOf().label.byParcel（撤銷退回藝人的不算），加上期間結束後才退回的；
       交易明細最後一欄逐包裹寫出（D629），一個包裹寫一次，整欄加總＝摘要那一列。
     · 期間（D624）：呼叫端傳 opts.from／to（訂單日期區間，可空）與 opts.all（全部訂單或交易）。
       期間內成交、期間結束後才撤銷 → 照成交列（已結算的報表不改）；以前的期間成交、本期撤銷 → 本期列一筆負數，
       摘要多一行「Voids of earlier-period sales」，有值才列。沒給日期＝全部，撤銷照當下狀態列。
     · 準備金釋出（D625）：摘要一行「Chargeback reserve released」（正數，沒有就 0），列在釋出日（付款日＋釋出天數）所在的那一期，
       只算到報表產生那天為止；釋出前已撤銷的品項不列。釋出後才撤銷的，預扣與釋出都留著、撤銷不再退，三種情況每張訂單只算一次。
       訂單管理匯出的淨額是單張訂單的成交結果、不含釋出，所以報表淨額＝匯出淨額＋期間內釋出的準備金（沒有撤銷的那些列）。
     · 撤銷退的運費（D616）以包裹為單位：deductOf().voidShip（藝人負擔的那部分併進扣項）。
     所以藝人實收（不看準備金釋出那一行）＝收入管理同範圍淨額：周邊訂單＝deductOf(o).takeC（同訂單管理匯出的「淨額」欄）。運費歸 Ztor，不進報表（D622）。
   欄名與狀態值照範本用英文（§7.18），不隨介面語言切換。
   需要先載入：xlsx-lite.js、platform-fees.js、orders-store.js（門票報表另需 events-store.js；寄送欄與物流對帳表另需 order-parcels.js）。
   ⚠ 原型示範：真實報表由後端依收入事件產生。
   --------------------------------------------------------------------------- */
(function () {
  "use strict";

  var B = function (v) { return { v: v, b: true }; };
  var round2 = function (n) { return Math.round(n * 100) / 100; };
  var money = function (c) { return round2(c / 100); };      /* 分 → 金額（數字） */
  var CUR = { '$': 'USD', 'NT$': 'TWD', 'HK$': 'HKD' };
  var PAY_RATE = '2.4';   /* §7.6 全站支付費率（orders-store 的 EVENT_PAY_RATE、訂單詳情都寫 2.4%）；示範訂單的支付費是手寫數字，不從金額反推 */
  function curCode(c) { c = String(c || '').trim(); return CUR[c] || c || 'USD'; }
  function feat(id) { var d = window.ztorDevState; return !d || !d.featOn || d.featOn(id); }
  function creatorName(fallback) {
    var C = window.ztorCreator, c = C && C.get ? C.get() : null;
    return (c && (c.name || c.displayName || c.handle)) || fallback || 'Creator';
  }
  /* 產生時間照台灣時間（D614） */
  function nowText() { var t = window.ztorOrders.nowTw(); return t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4) + ' ' + t.slice(11); }

  /* ── 期間（D624、D625）── from／to＝'YYYY-MM-DD'，空白＝不限；日期都是 UTC+8 自然日 */
  function periodOf(opts) {
    opts = opts || {};
    var today = window.ztorOrders.nowTw().slice(0, 10), from = opts.from || '', to = opts.to || '';
    var day = function (d) { return String(d || '').slice(0, 10); };
    return {
      has: function (d) { d = day(d); return !!d && (!from || d >= from) && (!to || d <= to); },
      after: function (d) { return !!to && day(d) > to; },
      /* 已經釋出、而且釋出日在期間內 */
      released: function (d) { return !!d && d <= today && (!from || d >= from) && (!to || d <= to); },
      before: function (d) { return !!from && day(d) < from; }
    };
  }
  function methodText(m) { var O = window.ztorOrders; return O && O.methodText ? O.methodText(m) : (m || ''); }

  /* ── 狀態對照（§7.18「狀態對照」，D609）──────────────────────────
     範本只修拼字（Actived → Active）。門票、現場 QR 領取看自己的狀態；物流配送看品項所在包裹：
     送達前 Active、已送達／已完成 Redeemed。組合包的商品成員跟單售品項用同一條規則。數位商品一律 Active〔推導〕。 */
  var TK_STATUS = { valid: 'Active', in: 'Redeemed', void: 'Revoked' };
  var PU_STATUS = { pending: 'Active', unset: 'Active', done: 'Redeemed', void: 'Revoked' };
  function parcelOf(o, i, m) {
    var P = window.ztorParcels;
    if (!(P && P.enabled(o))) return null;
    var hit = null;
    P.of(o).forEach(function (p) { if (p.refs.some(function (r) { return r.i === i && (r.m == null ? m == null : r.m === m); })) hit = p; });
    return hit;
  }
  /* 寄送品項（單售 i,null；組合成員 i,j）：有包裹資料（O44）看包裹，送達才算；沒有（release2.4）沒有送達資訊，
     整張訂單已出貨或已完成就算（D623） */
  function shipStatus(o, i, m, voided) {
    if (voided) return 'Revoked';
    var P = window.ztorParcels;
    if (P && P.enabled(o)) return P.stageOf(o, i, m) === 'delivered' ? 'Redeemed' : 'Active';
    return (o.fulfil || []).some(function (f) { return f === 'shipped' || f === 'completed'; }) ? 'Redeemed' : 'Active';
  }
  /* 一個組合成員的狀態（現場領取的成員一個領取單位一個狀態，傳 u） */
  function memberStatus(o, i, j, mb, voided, u) {
    if (voided) return 'Revoked';
    if (mb.mode === 'ship') return shipStatus(o, i, j, false);
    if (u) return PU_STATUS[u.status] || 'Active';
    return 'Active';   /* 數位成員 */
  }
  function itemStatus(it, o, i, voided) {
    var O = window.ztorOrders;
    if (voided) return 'Revoked';
    if (it.mode === 'ship') return shipStatus(o, i, null, false);
    if (it.mode === 'pickup') return O.voidState(it, o) === 'redeemed' ? 'Redeemed' : 'Active';
    if (it.mode === 'bundle') {
      /* 組合包那一列：全部成員都 Redeemed 才算 Redeemed（UIA-371 呈現假設） */
      var all = [];
      (it.members || []).forEach(function (mb, j) {
        if (mb.units && mb.units.length) mb.units.forEach(function (u) { all.push(memberStatus(o, i, j, mb, false, u)); });
        else all.push(memberStatus(o, i, j, mb, false));
      });
      return all.length && all.every(function (s) { return s === 'Redeemed'; }) ? 'Redeemed' : 'Active';
    }
    return 'Active';   /* 數位 */
  }

  /* ── 寄送欄（D609 · O47，只有周邊報表）──────────────────────────
     寄送方式、包裹狀態、出貨日期、送達日期，Admin 版另加物流商、物流單號。結算報表本身只有 Admin 能匯出，
     「給藝人的版本」怎麼拿掉後兩欄〔§7.18 產品待確認〕，所以目前只出一版（含兩欄）。
     位置排在範本欄位之後（§7.18「不插進範本欄位中間」）。現場領取只寫寄送方式，數位商品四欄都空白（UIA-371）。 */
  var SHIP_H = ['Delivery Method', 'Shipment Status', 'Shipped Date', 'Delivered Date', 'Carrier', 'Tracking Number'];
  var LABEL_H = 'Free shipping label cost';   /* D629：最後一欄，跟結算摘要的扣項同名 */
  function evAt(p, key) {
    var e = (p.events || []).filter(function (x) { return x.key === key; })[0];
    return e ? e.at : '';
  }
  function shipCells(o, i, m, mode) {
    if (mode === 'pickup') return ['Pickup', '', '', '', '', ''];
    if (mode !== 'ship') return ['', '', '', '', '', ''];
    var P = window.ztorParcels, p = parcelOf(o, i, m);
    if (!p) return ['Shipping', '', o.shippedAt || '', '', (o.shipment && o.shipment.carrier) || '', (o.shipment && o.shipment.tracking) || ''];
    var badge = P.badge(p.stage), c = P.courier(p.courier);
    var shipped = evAt(p, 'od.pc.ev.picked') || (p.stage === 'shipped' || p.stage === 'out' || p.stage === 'delivered' || p.stage === 'exception' ? o.shippedAt || '' : '');
    return ['Shipping', badge ? badge.text : p.stage, shipped, evAt(p, 'od.pc.ev.done'), p.tracking && c ? c.name : '', p.tracking || ''];
  }

  /* ── 一張訂單在某一份報表分到的費用（D610、D611）──────────────────
     keep(item)＝這一列算不算這份報表。回傳 { rows: [{ r, voided, line }], 各項（分） }，不改傳入的 fees。 */
  function shareOf(o, keep, per) {
    var O = window.ztorOrders, DX = O.deductOf(o), S = DX.split;
    per = per || periodOf();
    var out = { rows: [], salesC: 0, platformC: 0, paymentC: 0, reserveC: 0, refundC: 0, chargeC: 0, clawC: 0, releaseC: 0, waived: false, DX: DX };
    S.rows.forEach(function (r) {
      if (!keep(r.item)) return;
      var line = DX.voidLines.filter(function (l) { return l.item === r.item; })[0] || null;
      if (line && per.after(line.day)) line = null;   /* D624：期間結束後才撤銷，這一期照成交列 */
      out.rows.push({ r: r, voided: !!line, line: line });
      if (!S.charged) return;
      if (!line) {
        out.salesC += r.paidC; out.platformC += r.platformC; out.paymentC += r.paymentC;
        if (DX.has) out.reserveC += r.reserveC;
        return;
      }
      var q = line.q;
      /* 撤銷列：平台費、準備金退回藝人（不計）；支付費藝人負擔＝不退回，照樣算進支付費；退款服務費免收時 0 */
      out.paymentC += q.paymentC - q.paymentBackC;
      if (DX.has) out.refundC += q.refundFeeC;
      if (DX.has && line.released) out.reserveC += r.reserveC;   /* D625：早就釋出，預扣留著（釋出另列一行），撤銷不再退 */
      out.chargeC += q.fxChargeC;
      out.clawC += q.clawC;   /* D633：扣回的滿額折抵還給藝人 */
      if (q.refundWaived) out.waived = true;
    });
    return out;
  }
  /* 這張訂單在期間內釋出的準備金（分，D625）：釋出前已撤銷的品項不算 */
  function releaseOf(o, keep, per) {
    var O = window.ztorOrders, DX = O.deductOf(o);
    if (!DX.has || !per.released(DX.releaseDay)) return 0;
    return DX.split.rows.reduce(function (a, r) {
      var line = DX.voidLines.filter(function (l) { return l.item === r.item; })[0];
      return a + (keep(r.item) && (!line || line.released) ? r.reserveC : 0);
    }, 0);
  }
  /* 以前的期間成交、本期才撤銷的品項（D624）。金額＝對藝人收入的影響：
     −撤銷金額 ＋ 退回的平台費、準備金（已釋出的不退）、支付費 − 藝人負擔的換匯手續費與運費 − 退款服務費 ＋ 退回的免運出貨單成本 ＋ 退回的滿額折抵（D633）。
     withShip＝這份報表負責這張訂單的運費與出貨單成本。回傳 { rows: [同 shareOf], adjC } */
  function lateVoids(o, keep, per, withShip) {
    var out = { rows: [], adjC: 0 };
    if (!per.before(o.date)) return out;
    var DX = window.ztorOrders.deductOf(o);
    DX.voidLines.forEach(function (l) {
      if (!keep(l.item) || !per.has(l.day)) return;
      var r = DX.split.rows.filter(function (x) { return x.item === l.item; })[0], q = l.q;
      out.rows.push({ r: r, voided: true, line: l });
      if (!DX.split.charged) return;
      out.adjC += -q.paidC + q.platformC + q.paymentBackC - q.fxChargeC + q.clawC + (DX.has ? (l.released ? 0 : q.reserveC) - q.refundFeeC : 0);
    });
    if (withShip) out.adjC -= shipChargeOf(DX, per.has);
    if (withShip && feat('O47')) out.adjC += wipedLabel(o, DX, per.has);
    return out;
  }
  /* 撤銷時藝人負擔的運費，只算撤銷日符合 inDay 的（D616、D624） */
  function shipChargeOf(DX, inDay) {
    return (DX.voidShip ? DX.voidShip.lines : []).reduce(function (a, l) { return a + (inDay(l.day) ? l.shipChargeC : 0); }, 0);
  }
  /* 撤銷時退回藝人的免運出貨單成本，只算退回日符合 inDay 的（order-parcels cancelLabel 記的 p.wiped） */
  function wipedLabel(o, DX, inDay) {
    var P = window.ztorParcels;
    if (!(P && P.enabled(o)) || !DX.label.free || !DX.voidLines.length) return 0;
    return P.all(o).reduce(function (a, p) { return a + wipedOf(p, DX, inDay); }, 0);
  }
  function wipedOf(p, DX, inDay) { return DX.voidLines.length && p.wiped && !p.costC && inDay(p.wiped.day) ? p.wiped.c : 0; }
  /* 這張訂單每個包裹向藝人收的免運出貨單成本 { 包裹編號: 分 }（D629）：labelEffect 的 byParcel，
     加上期間結束後才退回的（結算過的期間仍照當時的金額）。摘要與明細都從這一份取，兩邊一定對得起來 */
  function labelByParcel(o, DX, per) {
    var P = window.ztorParcels, LB = DX.label || {}, out = {};
    if (!LB.on || !LB.free) return out;
    P.all(o).forEach(function (p) {
      var c = (LB.byParcel || {})[p.no] || 0;
      if (!c) c = wipedOf(p, DX, per.after);
      if (c) out[p.no] = c;
    });
    return out;
  }
  /* 報表裡有幾張訂單：明細列＋只在結算摘要有金額的訂單（準備金釋出、只有運費的跨期撤銷，D624、D625），同一張只算一次。
     匯出視窗用這個數字決定能不能匯出 */
  function orderCount(detail, feesList) {
    var ids = {};
    detail.slice(1).forEach(function (r) { ids[r[0]] = 1; });
    feesList.forEach(function (f) { Object.keys(f.byOrder).forEach(function (k) { ids[k] = 1; }); });
    return Object.keys(ids).length;
  }
  function lineFor(fees, o) {
    return fees.byOrder[o.id] || (fees.byOrder[o.id] = { salesC: 0, platformC: 0, paymentC: 0, reserveC: 0, refundC: 0, chargeC: 0, clawC: 0, labelC: 0, releaseC: 0, lateC: 0, waived: false, netC: 0 });
  }
  function newFees(netLabel) {
    return { platform: 0, payment: 0, reserve: 0, refund: 0, label: 0, charge: 0, claw: 0, release: 0, late: 0, platRates: {}, payRates: {}, netLabel: netLabel, byOrder: {} };
  }
  function addShare(fees, o, sh, extra) {
    extra = extra || {};
    fees.platform += sh.platformC; fees.payment += sh.paymentC; fees.reserve += sh.reserveC;
    fees.refund += sh.refundC; fees.charge += sh.chargeC + (extra.chargeC || 0); fees.label += extra.labelC || 0; fees.claw += sh.clawC;
    sh.rows.forEach(function (x) { if (!x.voided && x.r.item.feePct != null && x.r.paidC > 0) fees.platRates[x.r.item.feePct] = 1; });
    if (sh.paymentC) fees.payRates[PAY_RATE] = 1;
    /* 逐張訂單的組成（驗收與除錯用；不進 Excel） */
    var b = lineFor(fees, o);
    b.salesC += sh.salesC; b.platformC += sh.platformC; b.paymentC += sh.paymentC; b.reserveC += sh.reserveC;
    b.refundC += sh.refundC; b.chargeC += sh.chargeC + (extra.chargeC || 0); b.labelC += extra.labelC || 0; b.clawC += sh.clawC; b.waived = b.waived || sh.waived;
    b.netC = b.salesC - b.platformC - b.paymentC - b.reserveC - b.refundC - b.chargeC - b.labelC + b.clawC + b.releaseC + b.lateC;
  }
  function addPlus(fees, o, releaseC, lateC) {
    if (!releaseC && !lateC) return;
    fees.release += releaseC; fees.late += lateC;
    var b = lineFor(fees, o); b.releaseC += releaseC; b.lateC += lateC; b.netC += releaseC + lateC;
  }

  /* 結算摘要（§7.18 工作表一）：銷售表＋扣項；sales＝[{name, qty, amount, price}]；fees 的金額是「分」 */
  function settlementSheet(head, itemHead, cur, sales, fees, opts) {
    opts = opts || {};
    var rows = head.slice();
    rows.push([], [B(itemHead), B('Currency'), B('Unit Price'), B('Quantity Sold'), B('Transaction Amount')]);
    var totalC = 0;
    sales.sort(function (a, b) { return b.qty - a.qty; }).forEach(function (s) {
      rows.push([s.name, cur, s.price, s.qty, money(s.amountC)]); totalC += s.amountC;
    });
    rows.push(['', '', '', B('Total'), B(money(totalC))], []);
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
      [(opts.refundLabel || 'Refund Service Fee') + ' (' + F.refund + '%)', fees.refund]
    ];
    /* D609 · O47：免運出貨單成本，只有周邊報表；沒有寫 0 */
    if (opts.label) less.push(['Free shipping label cost', fees.label]);
    /* D611、D619：撤銷時藝人負擔的換匯手續費與運費（§7.18 結算摘要），有值才列；名稱跟訂單匯出、活動交易明細匯出的同名欄一致 */
    if (fees.charge) less.push(['Void costs borne by creator', fees.charge]);
    rows.push([B('Settlement Summary'), B('Currency'), B('Amount')]);
    rows.push(['Total Transaction Amount', cur, money(totalC)]);
    rows.push([B('Less:')]);
    var netC = totalC;
    less.forEach(function (l) { rows.push([l[0], cur, -money(l[1])]); netC -= l[1]; });
    /* D633：期間內成交又撤銷，扣回的滿額折抵還給藝人；有值才列 */
    if (fees.claw) { rows.push(['Threshold discount returned', cur, money(fees.claw)]); netC += fees.claw; }
    /* D624：以前的期間成交、本期撤銷的影響合計，有值才列；D625：期間內釋出的準備金，沒有寫 0 */
    if (fees.late || fees.hasLate) { rows.push(['Voids of earlier-period sales', cur, money(fees.late)]); netC += fees.late; }
    if (feat('S162')) { rows.push(['Chargeback reserve released', cur, money(fees.release)]); netC += fees.release; }
    rows.push([B(fees.netLabel), cur, B(money(netC))]);
    return { name: 'Settlement', cols: [52, 10, 12, 14, 18], rows: rows, totalC: totalC, netC: netC };
  }

  /* ── 門票報表 ─────────────────────────────────────────── */
  /* opts.from／to＝訂單日期區間；opts.all＝這場活動全部的交易（找以前成交、本期撤銷或釋出的，D624、D625） */
  function ticketWorkbook(ev, txList, range, opts) {
    var O = window.ztorOrders, per = periodOf(opts), every = function () { return true; };
    var cur = ev.currency || 'TWD', artist = creatorName((ev.lineup || [])[0]);
    var NET = 'Net Ticket Sales to be received from Ztor';
    /* 一種幣別一組小計：活動幣別那一組一定有；含這場門票的電子商店訂單幣別不同時另起一組，不互相換算 */
    var groups = {}, order = [];
    var groupOf = function (c) {
      if (!groups[c]) { groups[c] = { cur: c, sales: {}, fees: newFees(NET) }; order.push(c); }
      return groups[c];
    };
    groupOf(cur);
    var H = ['Order Number', 'Updated Time', 'Order Time', 'Organizer/Artist Name', 'Type', 'Event Name', 'Event Date & Time',
      'Ticket Category / Bundle Name', 'Ticket OID', 'Quantity', 'Event Seat', 'Product Sku Name', 'Product OID', 'Applied Promo Code',
      'Currency', 'Unit Price', 'Discount', 'Final Transaction Amount', 'Revoked Transaction Amount', 'Revoke Reason', 'Status',
      'Payment Type', 'Payment Method', 'Payment ID', 'Payment Reference ID', 'Payment Reference State',
      'Member Last Name', 'Member First Name', 'Member Phone No.', 'Member Email'];
    var detail = [H.map(B)];
    /* 一列明細。late＝以前成交、本期撤銷：成交金額寫負數 */
    var line = function (c, type, name, oid, qty, sku, pOid, price, disc, final, status) {
      var pm = c.o.payment || {}, amt = final !== '-';
      return [c.o.id, c.voided ? c.voidedAt : c.orderAt, c.orderAt, artist, type, ev.name, (c.o.tickets && c.o.tickets[0] || {}).when || ev.date,
        name, oid, qty, '-', sku, pOid, amt ? c.promo || '' : '', c.cur, price, disc, amt && c.late ? -final : final,
        amt ? (c.voided ? final : '') : '-', amt ? (c.voided ? c.reason : '') : '-', status,
        pm.provider || '', methodText(pm.method), pm.paymentId || '', '', 'Succeeded',
        '', (c.o.buyer && c.o.buyer.name) || '', '', (c.o.buyer && c.o.buyer.contact) || ''];
    };
    /* 組合包：每組一列＋每個商品成員各自一列（現場領取一個領取單位一列；物流配送沒有單位，一個成員一列）；狀態跟單售品項同一條規則（D609） */
    var bundleRows = function (c, it, i, codes, per1, unit, disc, final, stOf) {
      var tPer = Math.max(1, Math.round(codes.length / per1));
      var goods = (it.members || []).filter(function (m) { return m.mode !== 'ticket'; });
      var nameOf = function (m) { return m.nameKey && window.i18nT ? window.i18nT(m.nameKey) : m.name; };
      for (var g = 0; g < per1; g++) {
        var mine = codes.slice(g * tPer, (g + 1) * tPer);
        detail.push(line(c, 'Bundle', c.name, mine.join(' / '), 1, '', '', unit, disc, final, stOf(g * tPer)));
        goods.forEach(function (m) {
          var j = it.members.indexOf(m);
          if (!(m.units && m.units.length)) {
            detail.push(line(c, 'Bundle', c.name, '', Math.max(1, Math.round((m.qty || 1) / per1)), nameOf(m), '', '-', '-', '-', memberStatus(c.o, i, j, m, c.voided)));
            return;
          }
          var n = Math.max(1, Math.round(m.units.length / per1));
          m.units.slice(g * n, (g + 1) * n).forEach(function (u) {
            detail.push(line(c, 'Bundle', c.name, '', 1, nameOf(m), u.code, '-', '-', '-', memberStatus(c.o, i, j, m, c.voided, u.status === 'void' && !c.voided ? { status: 'pending' } : u)));
          });
        });
      }
    };
    var txDetail = function (tx, o, voided, late) {
      var isB = tx.kind === 'bundle', n = tx.qty || 1, unit = round2(tx.gross / n);
      var c = { o: o, cur: cur, voided: voided, late: late, name: tx.tier, orderAt: tx.paidAt || tx.orderDate || '', voidedAt: tx.voidedAt || '', reason: tx.voidReason || '' };
      var st = function (t) { return voided ? 'Revoked' : t && t.status !== 'void' ? TK_STATUS[t.status] || 'Active' : 'Active'; };   /* 期間後才撤銷的，這一期照成交時的狀態 */
      if (!isB) o.tickets.forEach(function (tk) { detail.push(line(c, 'Ticket', tx.tier, tk.code, 1, '', '', unit, 0, unit, st(tk))); });
      else bundleRows(c, o.items[0] || {}, 0, o.tickets.map(function (t) { return t.code; }), n, unit, 0, unit, function (k) { return st(o.tickets[k]); });
      return unit;
    };
    var inList = {};
    (txList || []).forEach(function (tx) {
      var o = O.get(tx.orderId);
      if (!o) return;
      inList[tx.orderId] = true;
      /* 結算：費用取 feeSplit 每列分到的金額（D610）；已撤銷不計入售出與成交，退款服務費與藝人負擔的費用照 D611 */
      var G = groups[cur], sh = shareOf(o, every, per), voided = sh.rows.some(function (x) { return x.voided; });
      var unit = txDetail(tx, o, voided, false);
      addShare(G.fees, o, sh);
      addPlus(G.fees, o, releaseOf(o, every, per), 0);
      if (voided) return;
      var key = (tx.kind === 'bundle' ? 'B:' : 'T:') + tx.tier;
      var s = G.sales[key] || (G.sales[key] = { name: tx.tier, qty: 0, amountC: 0, price: unit });
      s.qty += tx.qty || 1; s.amountC += sh.salesC; s.price = unit;
    });
    /* 以前的期間成交的交易：本期撤銷的列負數、本期釋出的準備金 */
    ((opts && opts.all) || []).forEach(function (tx) {
      if (inList[tx.orderId] || !per.before(tx.orderDate)) return;
      var o = O.get(tx.orderId);
      if (!o) return;
      var L = lateVoids(o, every, per, true), F = groups[cur].fees;
      if (L.rows.length) { F.hasLate = true; txDetail(tx, o, true, true); }
      addPlus(F, o, releaseOf(o, every, per), L.adjC);
    });
    /* 電子商店訂單裡、含這場活動門票的組合包（例 ZT-10489）：§7.18 含門票的組合包一律在門票報表，同一張單其餘品項在周邊報表 */
    O.list().forEach(function (o) {
      if (o.pay === 'unpaid' || o.pay === 'expired' || o.event) return;
      var mine = function (it) { return hasTicket(it) && it.ticketEvent === ev.id; };
      if (!(o.items || []).some(mine)) return;
      var cc = curCode(o.cur || '$'), own = !(o.items || []).some(function (it) { return !hasTicket(it); });   /* 整張都是含門票的品項時，運費負擔記在這份 */
      var G = groupOf(cc), orderAt = (o.payment || {}).paidAt || o.date || '';
      var put = function (x, late) {
        var it = x.r.item, n = it.qty || 1, gross = Math.round(Number(it.amt || 0) * 100), name = it.nameKey && window.i18nT ? window.i18nT(it.nameKey) : it.name;
        var tkN = (it.members || []).reduce(function (a, m) { return a + (m.mode === 'ticket' ? m.qty || 1 : 0); }, 0), codes = [];
        for (var k = 0; k < tkN; k++) codes.push('TK-' + o.id.replace(/^ZT-/, '') + '-' + String(k + 1).padStart(2, '0'));   /* 資料沒有逐張票號，同訂單詳情的推導 */
        var c = { o: o, cur: cc, voided: x.voided, late: late, name: name, orderAt: orderAt, voidedAt: it.voidedAt || '', reason: it.voidReason || '', promo: (o.discount || {}).code || '' };
        bundleRows(c, it, x.r.i, codes, n, round2(gross / 100 / n), round2((gross - x.r.paidC) / 100 / n), round2(x.r.paidC / 100 / n),
          function () { return x.voided ? 'Revoked' : it.redeemed ? 'Redeemed' : 'Active'; });
        return name;
      };
      if (per.has(o.date)) {
        var sh = shareOf(o, mine, per);
        sh.rows.forEach(function (x) {
          var name = put(x, false);
          if (x.voided) return;
          var s = G.sales['B:' + name] || (G.sales['B:' + name] = { name: name, qty: 0, amountC: 0, price: 0 });
          s.qty += x.r.item.qty || 1; s.amountC += x.r.paidC; s.price = round2(Number(x.r.item.amt || 0) / (x.r.item.qty || 1));
        });
        addShare(G.fees, o, sh, { chargeC: own ? shipChargeOf(sh.DX, function (d) { return !per.after(d); }) : 0 });
      }
      var L = lateVoids(o, mine, per, own);
      if (L.rows.length) { G.fees.hasLate = true; L.rows.forEach(function (x) { put(x, true); }); }
      addPlus(G.fees, o, releaseOf(o, mine, per), L.adjC);
    });
    var dates = (ev.sessions && ev.sessions.length)
      ? ev.sessions.map(function (x) { return x.date; }).filter(Boolean).sort()
      : [ev.date];
    var showDate = dates.length > 1 ? dates[0] + ' – ' + dates[dates.length - 1] : (dates[0] || '');
    var head = [
      [B('Show Name'), ev.name], [B('Show Date'), showDate], [B('Venue'), ev.venue || 'Online'],
      [B('Organizer/Artist'), artist], [B('Order period'), range || 'All'], [B('Reported date as of'), nowText()]
    ];
    var st = null, other = [];
    order.forEach(function (c) {
      var G = groups[c], one = settlementSheet(st ? [[]] : head, 'Ticket Category / Bundle Name', c, Object.keys(G.sales).map(function (k) { return G.sales[k]; }), G.fees,
        { refundLabel: 'Refund Tickets Service Fee' });
      if (!st) st = one;
      else if (Object.keys(G.fees.byOrder).length) { st.rows = st.rows.concat(one.rows); other.push({ cur: c, netC: one.netC, totalC: one.totalC, fees: G.fees }); }
    });
    var sheets = [st, { name: 'Transaction details', cols: H.map(function (h) { return Math.max(12, h.length + 2); }), rows: detail }];
    return { sheets: sheets, count: Math.max(0, detail.length - 1), orders: orderCount(detail, order.map(function (c) { return groups[c].fees; })), fees: groups[cur].fees, totalC: st.totalC, netC: st.netC, other: other };
  }

  /* ── 周邊報表 ─────────────────────────────────────────── */
  var hasTicket = function (it) {
    return it.mode === 'ticket' || (it.mode === 'bundle' && (it.members || []).some(function (m) { return m.mode === 'ticket'; }));
  };
  /* opts 同門票報表：from／to 與 all＝全部訂單 */
  function merchWorkbook(orders, range, opts) {
    var O = window.ztorOrders, per = periodOf(opts), goods = function (it) { return !hasTicket(it); };
    var shipOn = feat('O47');
    var artist = creatorName(), cur = 'USD';
    var sales = {}, fees = newFees('Net Product Sales to be received from Ztor');
    var H = ['Order Number', 'Updated Time', 'Order Time', 'Organizer/Artist Name', 'Type', 'Campaign Name', 'Campaign Date',
      'Bundle Name', 'Product Sku Name', 'Product OID', 'Quantity', 'Applied Promo Code', 'Currency', 'Unit Price', 'Discount',
      'Final Transaction Amount', 'Revoked Transaction Amount', 'Revoke Reason', 'Status', 'Payment Type', 'Payment Method',
      'Payment ID', 'Payment Reference ID', 'Payment Reference State', 'Member Last Name', 'Member First Name',
      'Member Phone No.', 'Member Email'].concat(shipOn ? SHIP_H.concat(LABEL_H) : []);
    var detail = [H.map(B)];
    var inList = {};
    (orders || []).forEach(function (o) { inList[o.id] = true; });
    var one = function (o, late) {
      /* 含門票的品項（門票、含門票的組合包）在門票報表；同一張單其餘的商品與純商品組合包留在這裡（§7.18） */
      if (o.pay === 'unpaid' || o.pay === 'expired') return;
      if (!(o.items || []).some(goods)) return;
      var L = late ? lateVoids(o, goods, per, true) : null, relC = releaseOf(o, goods, per);
      if (late && !L.rows.length && !L.adjC && !relC) return;   /* 本期只撤了含門票的組合包、但整單運費由藝人負擔時，運費仍要在這裡列（D624） */
      cur = curCode(o.cur || '$');
      var d = o.discount || {}, pm = o.payment || {};
      var orderAt = pm.paidAt || o.date || '';
      var tail = [pm.provider || '', methodText(pm.method), pm.paymentId || '', '', o.pay === 'paid' || o.pay === 'cancelled' ? 'Succeeded' : '',
        '', (o.buyer && o.buyer.name) || '', '', (o.buyer && o.buyer.contact) || ''];
      var sh = late ? L : shareOf(o, goods, per);
      if (late && L.rows.length) fees.hasLate = true;
      /* D629：每個包裹的出貨單成本寫在該包裹第一個品項那一列，其他列空白；跨期撤銷的列不寫（已併進「前期成交的撤銷」） */
      var labels = shipOn && !late ? labelByParcel(o, sh.DX, per) : {}, labelC = 0, firstRow = detail.length;
      Object.keys(labels).forEach(function (no) { labelC += labels[no]; });
      var labelCell = function (i, m) {
        var p = window.ztorParcels && Object.keys(labels).length ? window.ztorParcels.all(o).filter(function (p) {
          return p.refs.some(function (r) { return r.i === i && (r.m == null ? m == null : r.m === m); }); })[0] : null;
        var c = p && labels[p.no];
        if (!c) return '';
        delete labels[p.no];
        return money(c);
      };
      sh.rows.forEach(function (x) {
        var it = x.r.item, i = x.r.i, voided = x.voided;
        var amtC = Math.round(Number(it.amt || 0) * 100), paidC = x.r.paidC;
        var final = money(paidC), unit = round2(amtC / 100 / (it.qty || 1));
        var name = it.nameKey && window.i18nT ? window.i18nT(it.nameKey) : it.name;
        var oid = (it.units && it.units[0] && it.units[0].code) || (o.id + '-' + String(i + 1).padStart(2, '0'));
        var updated = voided ? (it.voidedAt || '') : orderAt;
        var row = [o.id, updated, orderAt, artist, it.mode === 'bundle' ? 'Bundle' : 'Product', '', '',
          it.mode === 'bundle' ? name : '', it.mode === 'bundle' ? '' : name,
          it.mode === 'bundle' ? '' : oid, it.qty, d.code || '', cur, unit, money(amtC - paidC), late ? -final : final,
          voided ? final : '', voided ? (it.voidReason || '') : '', itemStatus(it, o, i, voided)].concat(tail);
        if (shipOn) row = row.concat(it.mode === 'bundle' ? ['', '', '', '', '', '', ''] : shipCells(o, i, null, it.mode).concat(labelCell(i, null)));
        detail.push(row);
        if (it.mode === 'bundle') {
          (it.members || []).forEach(function (m, j) {
            var units = m.units && m.units.length ? m.units : [null];
            units.forEach(function (u) {
              var mr = [o.id, updated, orderAt, artist, 'Bundle', '', '', name, m.nameKey && window.i18nT ? window.i18nT(m.nameKey) : m.name,
                u ? u.code : '', u ? 1 : m.qty, d.code || '', '-', '-', '-', '-', '-', '-', memberStatus(o, i, j, m, voided, u && u.status === 'void' && !voided ? { status: 'pending' } : u)].concat(tail);
              if (shipOn) mr = mr.concat(shipCells(o, i, j, m.mode)).concat(labelCell(i, j));
              detail.push(mr);
            });
          });
        }
        if (voided) return;
        var s = sales[name] || (sales[name] = { name: name, qty: 0, amountC: 0, price: unit });
        s.qty += it.qty || 1; s.amountC += paidC;
      });
      /* 包裹的品項都不在這份報表（含門票的組合包成員）：寫在這張訂單的第一列（D629） */
      var restC = Object.keys(labels).reduce(function (a, no) { return a + labels[no]; }, 0);
      if (restC && detail[firstRow]) {
        var fr = detail[firstRow], at = H.length - 1;
        fr[at] = money(Math.round((Number(fr[at]) || 0) * 100) + restC);
      }
      /* D611、D616：撤銷時藝人負擔的運費（以包裹為單位，O46）；D609 · O47：免運出貨單成本（每個包裹一筆，§7.6）。
         免費訂單（金額 0）用了免運照樣要付出貨單，所以不看 charged（同訂單管理匯出的「出貨單成本」欄） */
      /* 出貨單成本走 orders-store 的 labelEffect（deductOf().label）：撤銷退回藝人的免運出貨單成本不再算；
         D617 起出貨單一定取消得了，labelChargeC 固定 0 */
      if (late) { addPlus(fees, o, relC, L.adjC); return; }
      var extra = { chargeC: shipChargeOf(sh.DX, function (d) { return !per.after(d); }),
                    labelC: labelC };
      addShare(fees, o, sh, extra);
      addPlus(fees, o, relC, 0);
    };
    (orders || []).forEach(function (o) { one(o, false); });
    ((opts && opts.all) || []).forEach(function (o) { if (!inList[o.id] && per.before(o.date)) one(o, true); });
    var head = [
      [B('Campaign Name'), artist + ' E-Shop'], [B('Order period'), range || 'All'],
      [B('Organizer/Artist'), artist], [B('Reported date as of'), nowText()]
    ];
    var st = settlementSheet(head, 'Product Sku / Bundle Name', cur, Object.keys(sales).map(function (k) { return sales[k]; }), fees, { label: shipOn });
    var sheets = [st, { name: 'Transaction details', cols: H.map(function (h) { return Math.max(12, h.length + 2); }), rows: detail }];
    return { sheets: sheets, count: Math.max(0, detail.length - 1), orders: orderCount(detail, [fees]), fees: fees, totalC: st.totalC, netC: st.netC };
  }

  /* ── 物流對帳表（§7.18「物流對帳表」，D609 · O48；2026-12-28 D616、D618）──────────────────
     Ztor 內部、只有 Admin；範圍跟周邊結算報表同一個訂單日期區間；一張出貨單一列（還沒建立出貨單的包裹不列）。
     幣別（D618）：出貨單成本、取消退回用物流商帳單的幣別列示（js/order-parcels.js bill()）；另一欄寫藝人幣別的
       「換匯後實際支付」＝Ztor 實際扣款的換匯金額（p.costC，示範值），不用當日匯率重算。
     粉絲付的運費（D616）照包裹的運費（orders-store shipSplitOf()，跟撤銷退運費同一份拆法）；預付關稅照包裹數平均拆，最後一個吸收差額（UIA-372）；
     兩欄都是藝人幣別（粉絲結帳的訂單幣別）。
     出貨單取消退回金額：原型取消出貨單後不留紀錄（js/order-parcels.js cancelLabel 直接清空），一律空白。
     事後加收（D619）：記在包裹上（order-parcels.js p.adjust：billC＝物流商幣別、costC＝換匯後實際支付、at＝加收日期），
       跟原出貨單同一列、算進差額；加收日期在報表期間之後的，這一期留空、列在加收發生的那一期——那一期另起一列，
       只寫識別欄、加收兩欄與差額（＝−加收），其餘金額空白（UIA-375〔呈現假設〕）。
     差額以藝人幣別算＝粉絲付的運費＋預付關稅＋向藝人收的免運出貨單成本＋出貨單取消退回金額 − 出貨單成本（換匯後實際支付）
       − 事後加收（換匯後實際支付）（§7.18〔推導〕；幣別口徑 ASSUMPTIONS UIA-374〔推導〕）。 */
  var REC_H = ['Order Number', 'Shipment ID', 'Carrier', 'Tracking Number', 'Shipped Date', 'Carrier currency', 'Label cost', 'Label refund', 'Carrier adjustment',
    'Artist currency', 'Label cost paid (artist currency, after exchange)', 'Carrier adjustment paid (artist currency, after exchange)',
    'Shipping paid by fan', 'Prepaid duties', 'Free shipping label cost charged to artist', 'Net'];
  function splitEven(totalC, n) {
    var out = [], used = 0, each = n ? Math.round(totalC / n) : 0;
    for (var k = 0; k < n; k++) { var v = k === n - 1 ? totalC - used : each; out.push(v); used += v; }
    return out;
  }
  /* opts.from／opts.to＝訂單日期區間（YYYY-MM-DD，可空）；opts.all＝全部訂單（找期間外的訂單在本期發生的事後加收） */
  function shippingWorkbook(orders, range, opts) {
    opts = opts || {};
    var P = window.ztorParcels, O = window.ztorOrders, artist = creatorName();
    var rows = [REC_H.map(B)], list = [];
    var sum = { labelC: 0, shipC: 0, dutiesC: 0, freeC: 0, netC: 0, billC: 0, adjBillC: 0, adjC: 0 }, billCurs = {};
    var inPeriod = function (at) { var d = String(at || '').slice(0, 10); return (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to); };
    var after = function (at) { return !!opts.to && String(at || '').slice(0, 10) > opts.to; };
    (orders || []).forEach(function (o) {
      if (o.pay === 'unpaid' || o.pay === 'expired') return;
      if (!(P && P.enabled(o))) return;
      var ps = P.of(o);
      if (!ps.length) return;
      var M = P.money(o), cur = curCode(o.cur || '$');
      var LB = (O.deductOf(o).label || {}).byParcel || {};   /* 向藝人收的出貨單成本：撤銷退回的不算（labelEffect） */
      var shipBy = O.shipSplitOf ? O.shipSplitOf(o) : {}, dutyS = splitEven(M.dutiesC, ps.length);
      ps.forEach(function (p, k) {
        if (p.stage === 'toship') return;   /* 還沒建立出貨單 */
        var c = P.courier(p.courier) || {}, bl = P.bill ? P.bill(p) : { cur: cur, c: p.costC || 0, dec: 2 };
        var shipC = shipBy[p.no] != null ? shipBy[p.no] : 0;
        var freeC = LB[p.no] != null ? LB[p.no] : M.free ? (p.costC || 0) : 0;
        /* D619：事後加收跟原出貨單同一列；加收發生在報表期間之後的留給那一期 */
        var ad = p.adjust && !after(p.adjust.at) ? p.adjust : null;
        var netC = shipC + dutyS[k] + freeC - (p.costC || 0) - (ad ? ad.costC : 0);
        var shipped = evAt(p, 'od.pc.ev.picked') || (p.stage !== 'label' ? o.shippedAt || '' : '');
        rows.push([o.id, o.id + '-P' + p.no, c.name || '', p.tracking || '', shipped, bl.cur, money(bl.c), '', ad ? money(ad.billC) : '',
          cur, money(p.costC || 0), ad ? money(ad.costC) : '', money(shipC), dutyS[k] ? money(dutyS[k]) : '', freeC ? money(freeC) : '', money(netC)]);
        list.push({ order: o.id, parcel: p.no, billCur: bl.cur, billC: bl.c, labelC: p.costC || 0, adjBillC: ad ? ad.billC : 0, adjC: ad ? ad.costC : 0,
          shipC: shipC, dutiesC: dutyS[k], freeC: freeC, netC: netC });
        billCurs[bl.cur] = true;
        sum.billC += bl.c; sum.labelC += p.costC || 0; sum.shipC += shipC; sum.dutiesC += dutyS[k]; sum.freeC += freeC; sum.netC += netC;
        if (ad) { sum.adjBillC += ad.billC; sum.adjC += ad.costC; }
      });
    });
    /* 期間外的訂單、事後加收發生在本期：另起一列，只寫加收（D619「列在加收發生的那一期」；UIA-375） */
    var mine = {};
    (orders || []).forEach(function (o) { mine[o.id] = true; });
    if (opts.all && (opts.from || opts.to)) (opts.all || []).forEach(function (o) {
      if (mine[o.id] || o.pay === 'unpaid' || o.pay === 'expired' || !(P && P.enabled(o))) return;
      var cur = curCode(o.cur || '$');
      P.of(o).forEach(function (p) {
        if (!p.adjust || !inPeriod(p.adjust.at)) return;
        var c = P.courier(p.courier) || {}, bl = P.bill ? P.bill(p) : { cur: cur, c: 0, dec: 2 }, ad = p.adjust;
        rows.push([o.id, o.id + '-P' + p.no, c.name || '', p.tracking || '', '', bl.cur, '', '', money(ad.billC),
          cur, '', money(ad.costC), '', '', '', money(-ad.costC)]);
        list.push({ order: o.id, parcel: p.no, billCur: bl.cur, billC: 0, labelC: 0, adjBillC: ad.billC, adjC: ad.costC,
          shipC: 0, dutiesC: 0, freeC: 0, netC: -ad.costC, adjustOnly: true });
        billCurs[bl.cur] = true;
        sum.adjBillC += ad.billC; sum.adjC += ad.costC; sum.netC -= ad.costC;
      });
    });
    if (list.length) {
      /* 物流商幣別混在一起時不加總（不同幣別相加沒有意義），藝人幣別的欄照加 */
      var one = Object.keys(billCurs).length === 1;
      rows.push([B('Total'), '', '', '', '', one ? Object.keys(billCurs)[0] : '', one ? B(money(sum.billC)) : '', '', one ? B(money(sum.adjBillC)) : '', '',
        B(money(sum.labelC)), B(money(sum.adjC)), B(money(sum.shipC)), B(money(sum.dutiesC)), B(money(sum.freeC)), B(money(sum.netC))]);
    }
    var head = [[B('Shipping reconciliation')], [B('Organizer/Artist'), artist], [B('Order period'), range || 'All'], [B('Reported date as of'), nowText()], []];
    return {
      sheets: [{ name: 'Shipping reconciliation', cols: REC_H.map(function (h) { return Math.max(14, h.length + 2); }), rows: head.concat(rows) }],
      count: list.length, list: list, sum: sum
    };
  }

  window.ztorSettlement = { ticketWorkbook: ticketWorkbook, merchWorkbook: merchWorkbook, shippingWorkbook: shippingWorkbook };
})();
