/* venue-map.js — 依場地名稱搜尋位置的活動地點地圖（D369 決定二，2026-10-07 建；D591、D592 2026-12-21 改）
 *
 * 產品規則：地圖不另設欄位、不可手動拖動定位，依活動的「場地名稱」自動搜尋位置；bookyay 帶入與自建同一套。
 * 呈現（UIA-362）：嵌入 Google 地圖（免金鑰的 output=embed 網址，<iframe>），把場地名稱原文當搜尋字。
 * 需要連網；正式版改用官方 Maps Embed API（要金鑰）時只換 embed()。
 * 樣式：ds-components/venue-map.css。
 *
 * 用法：
 *   window.ztorVenueMap.html({ place, caption, alt, strip, now })   // → markup 字串；place 空白或是線上活動時回 ''
 *     place：  場地名稱原文（必填，空白不畫；「線上／Online」沒有實體地點，也不畫）
 *     caption：說明列與替代文字顯示的名稱（選填，例如譯文；預設同 place）
 *     alt：    地圖的替代文字（預設 i18n 'vmap.alt'，{a} 換成場地名稱）
 *     strip：  true＝表單裡的扁長預覽（.venue-map--strip；場地名稱已在上方欄位，不重述）
 *     now：    true＝立刻載入。預設等畫面靜止 0.7 秒才載入——預覽在使用者打字時每個字都會重畫，不能每個字都搜一次
 *   window.ztorVenueMap.embed(place)                     // → 嵌入用網址（語言跟著介面）
 * 墓碑 2026-12-21（D592）：自繪街道底圖與中央定位針（__streets／__pin）退場，它不代表真實位置；「在地圖中開啟」連結也退場，嵌入的地圖左上角自帶同一顆。
 */
(function () {
  'use strict';

  function T(k, fb) { return (window.i18nT && window.i18nT(k)) || fb; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var HL = { 'en': 'en', 'zh-Hant': 'zh-TW', 'zh-Hans': 'zh-CN', 'id': 'id' };
  function embed(place) {
    var lang = document.documentElement.lang;
    return 'https://www.google.com/maps?q=' + encodeURIComponent(String(place || '').trim()) + '&hl=' + (HL[lang] || 'en') + '&output=embed';
  }

  function html(opts) {
    var o = opts || {};
    var a = String(o.place || '').trim();
    if (!a || /^(線上|online)$/i.test(a)) return '';
    var cap = String(o.caption || '').trim() || a;
    var alt = (o.alt || T('vmap.alt', 'Map: {a}')).replace('{a}', cap);
    return '<figure class="venue-map' + (o.strip ? ' venue-map--strip' : '') + '" data-venue-map>' +
      '<div class="venue-map__canvas">' +
        '<iframe class="venue-map__frame" title="' + esc(alt) + '" ' + (o.now ? 'src' : 'data-vm-src') + '="' + esc(embed(a)) + '" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>' +
      '</div>' +
      /* strip（表單預覽）：場地名稱就在正上方的欄位裡，不再重述 */
      (o.strip ? '' : '<figcaption class="venue-map__address">' + esc(cap) + '</figcaption>') +
    '</figure>';
  }

  /* 還沒載入的地圖（data-vm-src）：畫面 0.7 秒沒有再變動才補上 src */
  var timer = 0;
  function load() {
    document.querySelectorAll('iframe[data-vm-src]').forEach(function (f) {
      f.src = f.getAttribute('data-vm-src');
      f.removeAttribute('data-vm-src');
    });
  }
  new MutationObserver(function () {
    if (!document.querySelector('iframe[data-vm-src]')) return;
    clearTimeout(timer);
    timer = setTimeout(load, 700);
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.ztorVenueMap = { html: html, embed: embed };
})();
