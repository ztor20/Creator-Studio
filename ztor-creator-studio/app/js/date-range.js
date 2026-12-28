/* ============================================================
   js/date-range.js — 全站日期篩選的「天」（D614，2026-12-28）
   ------------------------------------------------------------
   規則：全站日期篩選一律以 UTC+8 的自然日計、含今天——「近 7 天」＝今天與往前 6 天（30、90 天同理）。
   原型原本用瀏覽器本地時間切天（ASSUMPTIONS UIA-360），人在別的時區看會差一天；
   這裡把任何時間戳先加 8 小時、再用 UTC 的年月日取值，結果跟瀏覽器時區無關。

   window.ztorDay：
     OFFSET              8 小時（毫秒）
     dayIndex(t)         t 落在 UTC+8 的第幾個自然日（整數，可相減）
     dayStart(t)         t 那一天 UTC+8 00:00 的時間戳
     daysAgo(t, now)     t 距 now 幾個自然日（今天＝0、昨天＝1）；now 省略＝Date.now()
     inLastDays(t, n, now)  t 是否在「近 n 天」內（今天與往前 n−1 天；未來的時間不算）
     rangeStart(n, now)  「近 n 天」的起點：今天往前 n−1 天的 UTC+8 00:00
     at(y, m, d, hh, mm) UTC+8 的某年某月某日幾點幾分 → 時間戳（m 是 1–12）
     parts(t)            { y, m, d, hh, mm }（UTC+8）
     stamp(t, sep)       'YYYY/MM/DD HH:mm'（sep 預設 '/'）
     isoDate(t)          'YYYY-MM-DD'（UTC+8）
   ============================================================ */
(function () {
  'use strict';
  var DAY = 86400000, OFFSET = 8 * 3600000;
  function ms(t) { return t instanceof Date ? t.getTime() : +t; }
  function nowMs(now) { return now == null ? Date.now() : ms(now); }
  function dayIndex(t) { return Math.floor((ms(t) + OFFSET) / DAY); }
  function dayStart(t) { return dayIndex(t) * DAY - OFFSET; }
  function daysAgo(t, now) { return dayIndex(nowMs(now)) - dayIndex(t); }
  function inLastDays(t, n, now) { var d = daysAgo(t, now); return d >= 0 && d < n; }
  function rangeStart(n, now) { return dayStart(nowMs(now)) - (n - 1) * DAY; }
  function at(y, m, d, hh, mm) { return Date.UTC(y, m - 1, d, hh || 0, mm || 0) - OFFSET; }
  function parts(t) {
    var x = new Date(ms(t) + OFFSET);
    return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function stamp(t, sep) {
    var p = parts(t), s = sep == null ? '/' : sep;
    return p.y + s + p2(p.m) + s + p2(p.d) + ' ' + p2(p.hh) + ':' + p2(p.mm);
  }
  function isoDate(t) { var p = parts(t); return p.y + '-' + p2(p.m) + '-' + p2(p.d); }
  window.ztorDay = { OFFSET: OFFSET, DAY: DAY, dayIndex: dayIndex, dayStart: dayStart, daysAgo: daysAgo, inLastDays: inLastDays,
    rangeStart: rangeStart, at: at, parts: parts, stamp: stamp, isoDate: isoDate };
})();
