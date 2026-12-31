/* media-vault.js — Media Vault 的渲染與互動。
   ============================================================
   版面契約（見 ds-components/media-vault.css 的檔頭）：
     側欄＝庫房清單，每列掛一個鑰匙數；主欄＝門條 ＋ 內容格。
     所有人數都向 vault-store.js 要，本檔一個數字都不自己算，
     也不快取——條件一改就重問，畫面上不會有算過一次就過期的數。

   三個刻意的行為決定：
     · 新增庫房就地做，不開 modal。只有一個必填欄位（名稱），為了問
       一個字把整個畫面蓋掉，是把中斷當成儀式。
     · 剛建立的庫房一種進庫方法都沒有＝「無條件」，開始後所有粉絲都能解鎖
       （D497，2026-11-02 取代原本「沒有條件就沒有人進得來」）。畫面直接寫出
       無條件，發布前再提醒一次「發布後所有粉絲都能解鎖」，只提醒、不擋。
     · 條件選單裡每一項都附上「這條規則本身觸及幾人」。創作者要選的不是
       一個名詞，是一群人。
   ============================================================ */
(function () {
  "use strict";

  var V = window.ztorVault;
  if (!V) return;

  function isZh() { return document.documentElement.lang === "zh-Hant"; }
  function tx(en, zh) { return isZh() ? zh : en; }
  /* 2026-10-09 三分頁起新寫的字一律進 i18n.js 的 vault.*，這裡只負責查表與代入佔位
     （{n}、{tier}…）。代入的值由呼叫端先 esc／num 過；字串本身可以帶 <b>，因為兩種
     語言的數字位置不同。舊的 tx(en, zh) 內嵌雙語是本檔既有慣例，沒動到的字維持原樣。 */
  function L(key, vars) {
    var s = window.i18nT ? window.i18nT(key) : null;
    if (s == null) s = key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(vars[k]); });
    return s;
  }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]; }); }
  function icon(name, cls) { return '<i data-lucide="' + name + '" class="ztor-icon' + (cls ? " " + cls : "") + '"></i>'; }
  function reduced() { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  /* 英文要單複數，中文不用。「1 clips」是那種一眼就看得出是機器寫的字。 */
  function plural(n, one, many, zh) { return isZh() ? n + " " + zh : n + " " + (n === 1 ? one : many); }
  /* 站內日期一律 YYYY/MM/DD（同 projects-store／events-store 的既有格式）。 */
  function todayStr() {
    var d = new Date(), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "/" + p(d.getMonth() + 1) + "/" + p(d.getDate());
  }

  var KIND = {
    image: { icon: "image",  label: { en: "Photo", zh: "圖片" } },
    clip:  { icon: "film",   label: { en: "Clip",  zh: "影片" } },
    audio: { icon: "music",  label: { en: "Audio", zh: "音檔" } }
  };

  /* 2026-12-15（D560）：現行做法是內容不分組、可拖曳排序、每張卡標型別小圖示；
     下面兩段是分區做法的沿革，已不適用。 */
  /* 2026-07-29 使用者裁示：同一顆上傳鈕收所有媒體，但畫面要分三區。
     一顆按鈕丟進來的檔案，落地時已經知道自己該站哪一區；創作者不用先
     決定「這是要放哪一區」再上傳，分類是 MIME 幫他做的，不是他的操作。

     2026-07-31 使用者裁決修正：分區改成「有東西才長出來」。原本三區固定存在、
     空的印一句「尚無照片——拖進上面的上傳格」，理由是讓人知道東西會被分到哪；
     但一座新庫房因此會連續印出四塊「這裡沒有東西」（上傳格＋三個空分區），整頁
     都在宣告空白。那句教學改由空狀態講一次就好，講完就讓位給真的內容。 */
  var GROUPS = [
    { kind: "image", icon: "image", title: { en: "Photos", zh: "照片" } },
    { kind: "clip",  icon: "film",  title: { en: "Clips",  zh: "影片" } },
    { kind: "audio", icon: "music", title: { en: "Audio",  zh: "音檔" } }
  ];

  /* 版型旗標：<html data-vault-view="popup"> ＝ 總覽卡片牆＋單一庫房彈窗（保存在
     media-vault-popup.html）；沒有這個屬性＝清單與詳情並排，可以直接切換與編輯
     （正式頁，2026-08-01 使用者裁示改回這一種）。兩種版型共用這一支 JS。 */
  var POPUP = document.documentElement.getAttribute("data-vault-view") === "popup";

  /* viewer ＝ "" 創作者本人｜分級 key｜"person" 指定一位粉絲（F6，D477；person 是選中的那一位） */
  var state = { vaultId: V.vaults[0].id, viewer: "", person: null, itemId: null, wayOpen: {}, rulesOff: {}, renaming: false, editing: null, view: "grid", wiz: null };
  var lastReach = null;
  var lastFocus = null;        /* 抽屜關掉之後焦點要回到打開它的那顆鈕 */
  var els = {};

  function vault() {
    var hit = V.vaults.filter(function (v) { return v.id === state.vaultId; })[0];
    return hit || V.vaults[0];
  }

  /* ── 檢視身分的三種角度（F6，D477）────────────────────────────
     tier：以某個分級；person：指定一位粉絲（還沒選人時等同創作者本人）。 */
  function lens() {
    if (state.viewer === "person") return state.person ? { kind: "person", fan: state.person } : { kind: "none" };
    if (state.viewer) return { kind: "tier", tier: state.viewer };
    return { kind: "none" };
  }
  /* 這個角度進不進得了這座庫房。分級＝那一級有沒有人進得來（人數會說真話，布林值不會）。 */
  function lensLocked(f, lz) {
    lz = lz || lens();
    if (lz.kind === "tier") return V.reachInTierAll(f, lz.tier) === 0;
    if (lz.kind === "person") return !V.fanWays(f, lz.fan.idx).inVault;
    return false;
  }
  /* 一件內容在這個角度下的結果：unlocked／condition／notyet（＋差哪一級、是否判定待確認）。 */
  function lensItem(f, it, lz) {
    lz = lz || lens();
    if (lz.kind === "tier") {
      var st = V.itemStatusForTier(it, lz.tier);
      return { st: st, tier: st === "condition" ? V.taskOf(it).tier : null };
    }
    if (lz.kind === "person") return V.itemStatusForFan(f, it, lz.fan.idx);
    return null;
  }
  function lensName(lz) { return lz.kind === "tier" ? tierName(lz.tier) : lz.kind === "person" ? lz.fan.name : ""; }

  /* ── 庫房狀態（F10，D477）──────────────────────────────────── */
  var STATUS_TONE = { draft: "neutral", listed: "success", unlisted: "neutral" };
  function statusBadge(v) {
    return '<span class="badge badge--' + (STATUS_TONE[v.status] || "neutral") + '">' + esc(L("vault.status." + v.status)) + "</span>";
  }
  /* datetime-local 字串 → 站內格式 YYYY/MM/DD HH:mm（時區 UTC+8，D638；時間粒度〔產品待確認〕）。 */
  function fmtWhen(s) {
    if (!s) return "";
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    return m ? m[1] + "/" + m[2] + "/" + m[3] + " " + m[4] + ":" + m[5] : String(s);
  }
  /* 狀態列（D650，S165）：狀態徽章後面那一句。有時間寫時間，沒有時間補一句現況。
     已排定但現在沒有內容：接著說時間到不會開始（D641）。已結束而保留的結束時間寫成「原定」；已過就說要先修改（D638），草稿同樣。 */
  function timesText(v) {
    if (!V.timesOn()) return "";
    var gone = V.endPassed(v), end = v.endAt ? L(gone ? "vault.times.end.passed" : "vault.times.end.at", { t: fmtWhen(v.endAt) }) : "";
    if (V.isScheduled(v)) return [L("vault.times.start.at", { t: fmtWhen(v.startAt) }), V.publishCheck(v, rewardKeys(v).length).empty ? L("vault.times.start.empty") : "", end].filter(Boolean).join(" · ");
    if (v.status === "listed") return end || L("vault.line.live");
    if (v.status === "draft") return [L("vault.line.draft"), end].filter(Boolean).join(" · ");
    return [L("vault.line.ended"), !v.endAt ? "" : gone ? end : L("vault.times.end.kept", { t: fmtWhen(v.endAt) })].filter(Boolean).join(" · ");
  }
  /* 左側清單用的短時間（D650）：已排定寫開始的月日與時間，有結束時間寫結束的月日（已結束寫成「原定」，已過寫已過）；其餘不寫。 */
  function timesShort(v) {
    if (!V.timesOn()) return "";
    var md = function (s, withTime) { var w = fmtWhen(s).slice(5); return withTime ? w : w.slice(0, 5); };
    if (V.isScheduled(v)) return L("vault.rail.start", { t: md(v.startAt, true) });
    if (!v.endAt) return "";
    return L(V.endPassed(v) ? "vault.rail.passed" : v.status === "unlisted" ? "vault.rail.kept" : "vault.rail.end", { t: md(v.endAt) });
  }
  function tierName(key) {
    var el = document.querySelector('[data-tier-name="' + key + '"]');
    return el ? el.textContent.trim() : key;
  }
  function vaultName(v) { return v.custom ? v.custom : V.t(v.name); }

  /* ── 商品獎勵（F5，D630，S164）與 js/unlock-store.js 的連接（2026-12-29，第 2 批）──────────────
     商品獎勵存在 UnlockStore（換頁保留，商品頁要列出「放在哪些庫房」），不放進 vault.items：
     媒體的人數、封面、查看與排序都不受影響。庫房的名稱、狀態、開始與結束時間以 UnlockStore 為準——
     載入時抄進 vault-store（syncFromUnlock），之後每次重畫比對有沒有變、有變才寫回（pushMeta）。 */
  function US() { return window.UnlockStore || null; }
  function rewardsOn() { var u = US(); return !!(u && window.UnlockUI && u.on() && V.featOn("S164")); }
  function rewardKeys(f) { var u = US(); return rewardsOn() && f ? u.rewardsOf(f.id) : []; }
  function rewardsOf(f) { return rewardKeys(f).map(function (k) { return window.UnlockUI.describe(k); }).filter(Boolean); }
  function pushMeta(f) {
    var u = US();
    if (!u || !f) return;
    var cur = u.vaultById(f.id) || {};
    var nm = f.custom ? { en: f.custom, zh: f.custom } : f.name;
    var meta = { name: nm, custom: f.custom || null, status: f.status, startAt: f.startAt || null, endAt: f.endAt || null, media: (f.items || []).length };
    var same = JSON.stringify([cur.name, cur.custom || null, cur.status, cur.startAt || null, cur.endAt || null, cur.media]) ===
      JSON.stringify([meta.name, meta.custom, meta.status, meta.startAt, meta.endAt, meta.media]);
    if (!same) u.setVaultMeta(f.id, meta);
  }
  function syncFromUnlock() {
    var u = US();
    if (!u) return;
    var keep = {};
    V.vaults.slice().forEach(function (v) {
      var m = u.vaultById(v.id);
      if (!m) { V.removeVault(v.id); return; }   /* 這個工作階段稍早刪掉的庫房 */
      keep[v.id] = 1;
      if (m.status) v.status = m.status;
      v.startAt = m.startAt || null;
      v.endAt = m.endAt || null;
      if (m.custom) v.custom = m.custom;
    });
    /* 稍早在這一頁新建的庫房：原型的媒體與條件沒有保存，重新載入就不在了，鏡像也跟著拿掉（UIA-382） */
    u.vaults().forEach(function (m) { if (!keep[m.id]) u.removeVault(m.id); });
  }
  /* 「購買過」的商品對到商城的引用鍵（D630：本庫房的商品獎勵與「購買過」條件互斥）。
     票券選項以活動為單位（「票券 · 某場活動」），對到那場活動的每一種門票 'et:<活動>:'（UIA-382）。 */
  function boughtKey(o) {
    var P = window.ProductsStore;
    if (o && o.ticket) return o.event ? "et:" + o.event + ":" : null;
    if (!o || !P || !P.get) return null;
    var p = P.get(o.id);
    return p ? "p:" + (p.id || o.id) : null;
  }
  function boughtKeysIn(f) {
    var set = {};
    (f.rules || []).forEach(function (g) {
      (g.items || []).forEach(function (r) {
        if (r.t !== "bought") return;
        var o = V.catalogue.bought.opts.filter(function (x) { return x.id === r.v; })[0];
        var k = boughtKey(o);
        if (k) set[k] = 1;
      });
    });
    return set;
  }
  /* 商品獎勵的引用鍵 key 是不是「購買過」選項 bk 那一件；bk 結尾是冒號＝整場活動的門票 */
  function sameBought(bk, key) { return !!bk && (bk === key || (bk.slice(-1) === ":" && key.indexOf(bk) === 0)); }
  var REWARD_KIND = { product: "shopping-bag", bundle: "package", ticket: "ticket" };
  /* D569（2026-12-17）：副標題與描述——創作者填過就用填的字（字串），沒填過就用示範資料的雙語值（vault-store.js 的 sub／note）。 */
  function vaultSub(v) { return v.subtitle != null ? v.subtitle : V.t(v.sub || { en: "", zh: "" }); }
  function vaultDesc(v) { return v.desc != null ? v.desc : V.t(v.note || { en: "", zh: "" }); }

  /* ── 第二層：每件內容的任務（D377，2026-10-08）──────────────────
     命名規則：「鑰匙」只指第一層的進庫憑證；第二層一律叫「任務」。本檔所有第二層文案
     都照這條寫——任務、行動任務、等級任務、解開。 */
  function tierAtLeast(key) { return tx(tierName(key) + " and up", tierName(key) + "以上"); }
  /* 一個任務的白話：圖示＋短句（格子上的小標用）＋完整句（title／抽屜用）。 */
  function taskInfo(task) {
    if (!task) return null;
    if (task.type === "tier") {
      return { icon: "chart-column", text: tierAtLeast(task.tier),
               full: tx("Tier task · ", "等級任務・") + tierAtLeast(task.tier) };
    }
    var d = V.actionDef(task.kind);
    if (!d) return null;
    var text = (d.labelN && task.n) ? V.t(d.labelN).replace("{n}", num(task.n)) : V.t(d.label);
    if (d.id === "shop") {
      var tl = task.scope === "item" ? V.targetLabel(task) : null;
      text += " · " + (task.scope === "item" ? (tl ? V.t(tl) : tx("pick a product", "未選商品")) : tx("any product", "任一商品"));
    } else {
      var tg = V.targetLabel(task);
      if (tg) text += " · " + V.t(tg);
    }
    return { icon: d.icon, text: text, full: tx("Action task · ", "行動任務・") + text };
  }
  /* 一顆小標。tone：media＝壓在影像上；plain＝坐在薄膜／列上。 */
  function tagHtml(tone, mod, iconName, text, title, feat) {
    return '<span class="vault-tag vault-tag--' + tone + (mod ? " vault-tag--" + mod : "") + '"' +
      (title ? ' title="' + esc(title) + '"' : "") + (feat ? ' data-feat="' + feat + '"' : "") + ">" +
      (iconName ? icon(iconName) : "") + '<span class="vault-tag__text">' + esc(text) + "</span></span>";
  }
  /* 檢視身分下一件內容的狀態小標（F6，D477 三種用詞＋整座上鎖）。 */
  function lensTag(tone, f, it, lz) {
    var who = lensName(lz);
    if (lensLocked(f, lz)) return tagHtml(tone, "low", "lock", L("vault.st.locked"), L("vault.st.locked.title", { who: who }), "S113");
    var r = lensItem(f, it, lz);
    var info = taskInfo(V.taskOf(it));
    if (r.st === "unlocked") return tagHtml(tone, "ok", "check", L("vault.st.unlocked"), L("vault.st.unlocked.title", { who: who }), "S86");
    if (r.st === "condition") {
      var tn = tierName(r.tier);
      return tagHtml(tone, "low", "lock", L("vault.st.condition", { tier: tn }), L("vault.st.condition.title", { who: who, tier: tn }), "S86");
    }
    var task = info ? info.text : "";
    var title = lz.kind === "tier"
      ? L("vault.st.notyet.title.tier", { who: who, task: task })
      : L(r.pending ? "vault.st.notyet.title.pending" : "vault.st.notyet.title.person", { who: who, task: task });
    return tagHtml(tone, "action", "flag", L("vault.st.notyet"), title, "S86");
  }
  /* 一件內容的小標組：任務（左）／大彩蛋＋幾人看得到（右）。檢視身分開著時，右邊那顆換成
     那個角度的結果（已解開／需要條件／未解開；整座進不了是上鎖）。 */
  function itemTags(it, tone) {
    var f = vault();
    var info = taskInfo(V.taskOf(it));
    var start = info ? tagHtml(tone, null, info.icon, info.text, info.full, "S86") : "";
    /* 大彩蛋屬 S121（⚪，release2.4 不放）：小標掛 S121，畫完 regate 收起。 */
    var end = it.grand ? tagHtml(tone, "grand", "sparkles", tx("Grand surprise", "大彩蛋"), tx("Marked as a grand surprise — it does not change how this item unlocks", "標為大彩蛋——只是標記，不影響解開"), "S121") : "";
    var lz = lens();
    if (lz.kind !== "none") {
      end += lensTag(tone, f, it, lz);
    } else {
      var n = V.itemViewers(f, it), e = V.itemEver(f, it);
      var listed = V.isListed(f);
      end += n == null
        ? tagHtml(tone, "pending", "eye", L("vault.ov.tbc"), L("vault.tag.viewers.tbc"), "S86")
        : tagHtml(tone, null, "eye", num(n),
            L(listed ? "vault.tag.viewers" : "vault.tag.viewers.trial", { n: num(n), e: num(e || 0) }), "S86");
    }
    return { start: start, end: end };
  }

  /* ── 側欄 ───────────────────────────────────────────────── */
  /* ── 保存檔 media-vault-popup.html：庫房總覽卡片牆 ────────────────
     側欄 276px 擠著的封面在這裡放得大，「哪座門開得最大」比清單更一眼看得出來。
     （正式頁沒有 [data-vault-overview]，這支直接返回。與正式頁「總覽」分頁無關，
     該分頁 2026-11-02 已撤除。） */
  function renderWall() {
    if (!els.overview) return;
    var html = V.vaults.map(function (v) {
      var cover = V.cover(v);
      var reach = state.viewer ? V.reachInTierAll(v, state.viewer) : V.reachAll(v);
      var locked = !!state.viewer && reach === 0;
      var c = V.counts(v), parts = [];
      if (c.image) parts.push(plural(c.image, "photo", "photos", "圖"));
      if (c.clip)  parts.push(plural(c.clip,  "clip",  "clips",  "片"));
      if (c.audio) parts.push(plural(c.audio, "audio", "audio",  "音"));
      return '<button type="button" class="vault-ovcard' + (locked ? " is-locked" : "") +
          '" data-vault="' + v.id + '">' +
          '<span class="vault-ovcard__cover">' +
            (cover ? '<img src="' + cover + '" alt="" loading="lazy">' : icon(V.coverIcon(v))) +
          "</span>" +
          '<span class="vault-ovcard__body">' +
            '<span class="vault-ovcard__name">' + esc(vaultName(v)) + "</span>" +
            '<span class="vault-ovcard__meta">' + (parts.join(" · ") || tx("Empty", "尚無內容")) + "</span>" +
            '<span class="vault-ovcard__reach">' +
              (locked
                ? icon("lock") + esc(L("vault.st.locked"))
                : '<span class="vault-ovcard__num">' + num(reach) + "</span>" +
                  tx("fans can open it", "位粉絲打得開")) +
            "</span>" +
          "</span>" +
        "</button>";
    }).join("");
    els.overview.innerHTML = html +
      '<button type="button" class="vault-ovcard vault-ovcard--new" data-vault-new-ov>' +
        icon("plus") + tx("New vault", "新增庫房") + "</button>";
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.overview);
  }

  /* ── 單一庫房彈窗 ─────────────────────────────────────────
     開／關只動 hidden 與焦點，不換網址：它是同一頁的下一層，不是另一個頁面。 */
  function openVault(id, from) {
    state.vaultId = id;
    if (!els.modal) { lastReach = null; render(); return; }
    lastReach = null;
    lastFocus = from || document.activeElement;
    render();
    els.modal.hidden = false;
    document.body.style.overflow = "hidden";
    var close = els.modal.querySelector("[data-vault-modal-close]");
    if (close) close.focus();
  }
  function closeVault() {
    if (!els.modal || els.modal.hidden) return;
    els.modal.hidden = true;
    document.body.style.overflow = "";
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  /* ── 單一內容的設定（2026-08-01 使用者裁示「點進去每個 media 設定裡」）──
     用抽屜不用第二層彈窗：庫房本身已經是一層彈窗，再疊一層會變成對話框中的對話框，
     而且會蓋掉剛才點的那一格；抽屜從右邊推進來，被編輯的東西還看得見。

     這裡只放規格有的東西：檔名、類型、大小、加入日期、長度、改名、刪除；2026-10-08 起
     加上第二層的任務與大彩蛋標記（5.1.7.3 F8、F5，D377）。有效期、浮水印這類還沒有
     上游規格的東西不擅自生出來——那會把「呈現探索」偷渡成產品功能。 */
  function itemById(id) {
    return vault().items.filter(function (i) { return i.id === id; })[0];
  }

  function renderItemSheet(it) {
    var k = KIND[it.kind];
    var rows = [
      [tx("Kind", "類型"), V.t(k.label)],
      [tx("Size", "檔案大小"), it.size || "—"],
      [tx("Added", "加入日期"), it.added || "—"],
      /* 查看／播放人數（F5，D497）：同一人重複不重複計；示範資料（UIA-323）。 */
      [L(it.kind === "image" ? "vault.plays.view" : "vault.plays.play"), L("vault.plays.n", { n: num(V.itemPlays(vault(), it)) })]
    ];
    if (it.dur) rows.splice(1, 0, [tx("Length", "長度"), it.dur]);

    stopPreview();
    els.itemBody.innerHTML =
      previewHtml(it) +
      /* 不提供下載（F5，D477）：一行講清楚粉絲端能做什麼。 */
      '<p class="vault-item__online" data-feat="S112">' + icon("eye") + "<span>" + esc(L("vault.item.online")) + "</span></p>" +
      '<label class="field">' +
        '<span class="field__label">' + tx("Name", "名稱") + "</span>" +
        '<input class="input" type="text" data-item-name value="' + esc(V.t(it.name)) + '">' +
      "</label>" +
      '<dl class="vault-item__facts">' +
        rows.map(function (r) {
          return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>";
        }).join("") +
      "</dl>" +
      taskSectionHtml(it) +
      grandRowHtml(it) +
"";   /* 刪除鈕 2026-11-09 移到抽屜頁尾 .drawer__foot（pattern 5.1.14 編輯設定），不再放在內容最底下 */
    afterSheetRender(els.itemBody);
    var pr = els.itemBody.querySelector("[data-preview]");
    if (pr) { preview.len = Number(pr.getAttribute("data-len")) || 0; paintPreview(pr); }
  }

  /* ── 單件預覽（5.1.7.3 F5，D475）─────────────────────────────
     照片看大圖、影片與音檔可以播放。純檢視：不改任何資料、不動任務與解開規則。
     原型沒有真的影音檔，影片用示範封面＋播放控制、音檔用播放條，按下播放只讓進度條
     照標示長度往前走（ASSUMPTIONS UIA-295）。樣式是 ds-components/media-preview.css。 */
  var preview = { timer: null, at: 0, len: 0 };
  function durSec(d) {
    var p = String(d || "").split(":").map(Number);
    if (p.some(isNaN) || !p.length) return 0;
    return p.reduce(function (acc, n) { return acc * 60 + n; }, 0);
  }
  function clock(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
    return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (r < 10 ? "0" : "") + r;
  }
  function previewHtml(it) {
    var k = KIND[it.kind];
    var cover = it.img ? '<img src="' + esc(it.img) + '" alt="">' : '<span class="mpreview__glyph">' + icon(k.icon) + "</span>";
    if (it.kind === "image") {
      return '<div class="mpreview mpreview--image mpreview--portrait vault-item__preview" data-feat="S106">' +
        '<div class="mpreview__stage">' + cover + "</div></div>";
    }
    var play = esc(L("vault.item.preview.play"));
    var len = durSec(it.dur);
    return '<div class="mpreview mpreview--' + it.kind + ' mpreview--portrait vault-item__preview" data-feat="S106" data-preview data-len="' + len + '">' +
      (it.kind === "clip"
        ? '<div class="mpreview__stage">' + cover +
            '<button type="button" class="mpreview__bigplay" data-preview-toggle aria-label="' + play + '">' + icon("play") + "</button></div>"
        : "") +
      '<div class="mpreview__bar">' +
        '<button type="button" class="mpreview__toggle" data-preview-toggle aria-label="' + play + '">' + icon("play") + "</button>" +
        '<span class="mpreview__track"><span class="mpreview__fill"></span></span>' +
        '<span class="mpreview__time" data-preview-time>' + clock(0) + " / " + (len ? clock(len) : "—") + "</span>" +
      "</div></div>";
  }
  function paintPreview(root) {
    var pct = preview.len ? Math.min(100, preview.at / preview.len * 100) : 0;
    root.style.setProperty("--mp-progress", pct + "%");
    var t = root.querySelector("[data-preview-time]");
    if (t) t.textContent = clock(preview.at) + " / " + (preview.len ? clock(preview.len) : "—");
  }
  function setPreviewPlaying(root, on) {
    root.classList.toggle("is-playing", on);
    var label = esc(L(on ? "vault.item.preview.pause" : "vault.item.preview.play"));
    var btn = root.querySelector(".mpreview__toggle");
    if (btn) {
      btn.setAttribute("aria-label", label);
      btn.innerHTML = icon(on ? "pause" : "play");
      if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(btn);
    }
  }
  function stopPreview() {
    if (preview.timer) clearInterval(preview.timer);
    preview.timer = null;
    var root = els.itemBody && els.itemBody.querySelector("[data-preview]");
    if (root) setPreviewPlaying(root, false);
  }
  function togglePreview(root) {
    if (preview.timer) { stopPreview(); return; }
    preview.len = Number(root.getAttribute("data-len")) || 0;
    if (!preview.len) return;
    if (preview.at >= preview.len) preview.at = 0;
    setPreviewPlaying(root, true);
    preview.timer = setInterval(function () {
      preview.at += 1;
      paintPreview(root);
      if (preview.at >= preview.len) stopPreview();
    }, 1000);
  }

  /* 抽屜內容是 JS 畫的：圖示、下拉（zselect 升級）、功能標記（data-feat）都要在畫完之後補一次。 */
  function afterSheetRender(root) {
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(root);
    if (window.ztorSelect && window.ztorSelect.mount) window.ztorSelect.mount(root);
    if (window.ztorDevState && window.ztorDevState.regate) window.ztorDevState.regate();
  }

  /* ── 抽屜裡的「任務」區（F8）───────────────────────────────
     三選一用 radio-list（互斥的資料選擇，Q17 的分工：窄欄直列）；選了行動任務才長出
     「種類」下拉與該種類的參數，選了等級任務才長出「等級」下拉。改了就生效，不設儲存鈕
     ——同名稱欄的做法，關掉抽屜就是收工。 */
  /* 數字參數 N 的欄位名稱與預設值（規格只要求正整數；範圍與上限〔產品待確認〕）。 */
  var N_FIELD = {
    shareVault: { label: { en: "Friends", zh: "朋友人數" },   dflt: 3 },
    sharePost:  { label: { en: "People", zh: "人數" },         dflt: 3 },
    invite:     { label: { en: "Friends", zh: "朋友人數" },   dflt: 3 },
    tip:        { label: { en: "Popcorn", zh: "爆米花數量" }, dflt: 100 }
  };
  function newActionTask(kind) {
    var d = V.actionDef(kind) || V.actionTasks[0];
    var t = { type: "action", kind: d.id };
    if (d.params.indexOf("n") >= 0) t.n = (N_FIELD[d.id] || {}).dflt || 1;
    if (d.params.indexOf("post") >= 0) t.target = V.taskTargets.post[0].id;
    if (d.params.indexOf("video") >= 0) t.target = V.taskTargets.video[0].id;
    if (d.params.indexOf("shop") >= 0) t.scope = "any";
    return t;
  }

  function taskSectionHtml(it) {
    var f = vault();
    var task = V.taskOf(it);   /* release2.4 下，用到不在版本內那六種行動任務的內容當成不設任務（UIA-300） */
    var type = task ? task.type : "none";
    var types = [
      ["none",   tx("No task", "不設任務"),       tx("Anyone who gets into the vault sees it.", "進得了庫就看得到。")],
      ["action", tx("Action task", "行動任務"),   tx("Fans do one thing to unlock it. Once done, it stays unlocked.", "粉絲去做一件事就解開，完成一次就永久解開。")],
      ["tier",   tx("Tier task", "等級任務"),     tx("Unlocks for fans at the tier or above, and stays unlocked even if they drop later.", "分級達到指定等級自動解開，之後掉級也不收回。")]
    ];
    var out = '<section class="vault-task" data-item-task data-feat="S86">' +
      '<div class="vault-task__head">' +
        '<h4 class="vault-task__title" id="vault-task-title">' + tx("Task", "任務") + "</h4>" +
        '<p class="vault-task__lead">' + (V.keysOn()
          ? tx("What a fan must do, after getting into the vault, to see this item. One task per item. Keys only get fans into the vault — key holders still finish the task.",
               "粉絲進庫之後，還要做到什麼才看得到這一件；一件只設一個。鑰匙只管進庫，持鑰匙的人一樣要完成任務。")
          /* 鑰匙（S123）不在版本內：不提鑰匙。 */
          : tx("What a fan must do, after getting into the vault, to see this item. One task per item.",
               "粉絲進庫之後，還要做到什麼才看得到這一件；一件只設一個。")) + "</p>" +
      "</div>" +
      '<div class="radio-list" role="radiogroup" aria-labelledby="vault-task-title">' +
        types.map(function (o) {
          var on = o[0] === type;
          return '<button type="button" class="radio-list__item' + (on ? " radio-list__item--active" : "") + '" role="radio" aria-checked="' + on + '" data-task-type="' + o[0] + '">' +
            '<span class="radio-list__dot"></span>' +
            '<span class="radio-list__text"><span class="radio-list__title">' + o[1] + "</span>" +
            '<span class="radio-list__sub">' + o[2] + "</span></span></button>";
        }).join("") +
      "</div>";

    if (type === "action") out += actionParamsHtml(task);
    if (type === "tier") out += tierParamsHtml(f, task);
    out += reachHtml(f, it);
    return out + "</section>";
  }

  function actionParamsHtml(task) {
    var d = V.actionDef(task.kind);
    var out = '<div class="vault-task__params">' +
      '<div class="field"><label class="field__label" for="vt-kind">' + tx("Type", "種類") + "</label>" +
        '<select class="select" id="vt-kind" data-task-kind>' +
          /* release2.4（S122 不在版本內）只列追蹤創作者、加入社群、分享庫房頁面三種。 */
          V.actionTaskList().map(function (a) {
            return '<option value="' + a.id + '"' + (a.id === task.kind ? " selected" : "") +
              (V.isMvpAction(a.id) ? "" : ' data-feat="S122"') + ">" + esc(V.t(a.label)) + "</option>";
          }).join("") +
        "</select></div>";

    if (d.params.indexOf("shop") >= 0) {
      var item = task.scope === "item";
      out += '<div class="field"><span class="field__label">' + tx("Products", "商品範圍") + "</span>" +
        '<div class="segmented" role="radiogroup" aria-label="' + esc(tx("Products", "商品範圍")) + '">' +
          '<button type="button" class="segmented__btn' + (!item ? " segmented__btn--active" : "") + '" role="radio" aria-checked="' + !item + '" data-task-scope="any">' + tx("Any product", "任一商品") + "</button>" +
          '<button type="button" class="segmented__btn' + (item ? " segmented__btn--active" : "") + '" role="radio" aria-checked="' + item + '" data-task-scope="item">' + tx("A specific product", "指定商品") + "</button>" +
        "</div></div>";
      if (item) out += targetFieldHtml("vt-product", tx("Product", "商品"), V.shopProducts(), task.target, null);
    }
    if (d.params.indexOf("post") >= 0) {
      out += targetFieldHtml("vt-post", tx("Post", "貼文"), V.taskTargets.post, task.target, tx("Sample posts", "示意選項"));
    }
    if (d.params.indexOf("video") >= 0) {
      out += targetFieldHtml("vt-video", tx("Video", "影片"), V.taskTargets.video, task.target, tx("Sample videos", "示意選項"));
    }
    if (d.params.indexOf("n") >= 0) {
      var nf = N_FIELD[d.id] || { label: { en: "N", zh: "N" } };
      out += '<div class="field"><label class="field__label" for="vt-n">' + esc(V.t(nf.label)) + "</label>" +
        '<input class="input" id="vt-n" type="number" min="1" step="1" inputmode="numeric" value="' + esc(task.n || "") + '" data-task-n>' +
        '<p class="field__hint">' + tx("A whole number from 1. The allowed range is still to be confirmed.", "1 以上的整數；可填範圍與上限尚待確認。") + "</p>" +
        '<p class="field__error" data-task-n-error hidden>' + tx("Enter a whole number of 1 or more.", "請填 1 以上的整數。") + "</p></div>";
    }
    out += "</div>";
    out += statusHtml(task);
    return out;
  }

  function targetFieldHtml(id, label, list, cur, hint) {
    return '<div class="field"><label class="field__label" for="' + id + '">' + esc(label) + "</label>" +
      '<select class="select" id="' + id + '" data-task-target>' +
        list.map(function (o) {
          return '<option value="' + o.id + '"' + (o.id === cur ? " selected" : "") + ">" + esc(V.t(o.label)) + "</option>";
        }).join("") +
      "</select>" + (hint ? '<p class="field__hint">' + esc(hint) + "</p>" : "") + "</div>";
  }

  /* 判定狀態（F8 目錄表的「狀態」欄）。判定方式〔產品待確認〕的任務照樣可選（D377 決定四），
     但這裡要讓人一眼看出來：黃色徽章＋逐條列出規格寫的「缺什麼」。 */
  function statusHtml(task) {
    var ready = V.taskStatus(task) === "ready";
    var miss = V.taskMissing(task);
    return '<div class="vault-task__status vault-task__status--' + (ready ? "ready" : "pending") + '">' +
      (ready
        ? '<span class="badge badge--success">' + tx("Can be judged", "可判定") + "</span>" +
          '<p class="vault-task__status-text">' + tx("Per-fan purchase data exists — the same data as the “Bought” condition.", "有逐人購買資料，與進庫條件「購買過」同一份。") + "</p>"
        : '<span class="badge badge--warning">' + tx("How it is judged is TBC", "判定方式待確認") + "</span>" +
          '<p class="vault-task__status-text">' + tx("You can set it now. Before it goes live the spec still needs:", "現在可以先設定；正式啟用前，規格還缺：") + "</p>") +
      (miss.length
        ? (ready ? '<p class="vault-task__status-text">' + tx("Also still to be confirmed:", "另待確認：") + "</p>" : "") +
          '<ul class="vault-task__missing">' + miss.map(function (m) { return "<li>" + esc(V.t(m)) + "</li>"; }).join("") + "</ul>"
        : "") +
    "</div>";
  }

  /* 等級任務：可選等級依第一層的下限過濾（D377 決定五）。低於下限的選項停用；若這一件
     既有的任務等級已經低於下限（創作者事後改了第一層），選項保留可見並提示——那種情況
     怎麼處理〔產品待確認〕，原型不自動改它。 */
  function tierParamsHtml(f, task) {
    var floor = V.tierFloor(f);
    var floorRank = V.tierRank[floor];
    var lowest = V.tiers[V.tiers.length - 1].key;
    var under = V.tierRank[task.tier] < floorRank;
    var hint = floor === lowest
      ? (V.keysOn()
        ? tx("Some way into this vault does not ask for a tier (or fans only get in with a key), so all four tiers are available.",
             "第一層有不看分級的進庫方法（或只靠鑰匙進庫），四級都能選。")
        : tx("Some way into this vault does not ask for a tier, so all four tiers are available.",
             "第一層有不看分級的進庫方法，四級都能選。"))
      : tx("Every way into this vault asks for " + tierAtLeast(floor) + ", so only that tier or higher is available.",
           "第一層每一種進庫方法都要求" + tierAtLeast(floor) + "，所以只能選這一級或更高。");
    return '<div class="vault-task__params">' +
      '<div class="field"><label class="field__label" for="vt-tier">' + tx("Tier", "等級") + "</label>" +
        '<select class="select" id="vt-tier" data-task-tier>' +
          V.tiers.map(function (t) {
            var below = V.tierRank[t.key] < floorRank;
            return '<option value="' + t.key + '"' + (t.key === task.tier ? " selected" : "") +
              (below && t.key !== task.tier ? " disabled" : "") + ">" + esc(tierAtLeast(t.key)) + "</option>";
          }).join("") +
        "</select>" +
        '<p class="field__hint">' + esc(hint) + "</p>" +
        (under ? '<p class="field__hint field__hint--warn">' + tx(
          "This tier is now below the vault's lowest tier. How existing tier tasks are handled after the vault changes is still to be confirmed.",
          "這一級已低於第一層目前的下限；第一層改動後既有的等級任務怎麼處理，尚待確認。") + "</p>" : "") +
        '<p class="field__hint">' + esc(L(V.keysOn() ? "vault.item.tier.below" : "vault.item.tier.below.nk")) + "</p>" +
      "</div></div>";
  }

  /* 這一件的兩個數字（F3，D477；取代 D377 的單一「每件可看人數」）：目前看得到、累計解開過，
     分開呈現、不相加。算不出來就明說待確認，不編數字。不在進行中＝開始後的試算，標明尚未開放。 */
  function reachHtml(f, it) {
    var n = V.itemViewers(f, it), e = V.itemEver(f, it);
    var total = V.reachAll(f);
    var listed = V.isListed(f);
    var sub = !V.taskOf(it)
      ? tx("Same as everyone who can get into the vault.", "等於進得了庫的全部人數。")
      : n == null
        ? tx("This task has no per-fan data yet, so the count is still to be confirmed.", "這種任務還沒有逐人資料，人數尚待確認。")
        : tx("Of the " + num(total) + " fans who can get into the vault.", "進得了庫的 " + num(total) + " 位之中。");
    /* 改任務時保留下來的已解開粉絲（F8，D477）：講出來，免得創作者以為新任務沒生效。 */
    var keptN = Object.keys(it.kept || {}).length;
    if (keptN && n != null) sub += " " + L(keptN === 1 ? "vault.item.kept.one" : "vault.item.kept", { n: num(keptN) });
    function cell(label, value, pending, note) {
      return '<div class="vault-task__reach-cell">' +
        '<span class="vault-task__reach-label">' + esc(label) + "</span>" +
        '<span class="vault-task__reach-num' + (pending ? " vault-task__reach-num--pending" : "") + '">' + value + "</span>" +
        (note ? '<span class="vault-task__reach-sub">' + esc(note) + "</span>" : "") +
      "</div>";
    }
    return '<div class="vault-task__reach vault-task__reach--pair">' +
      cell(L(listed ? "vault.ov.unlock.now" : "vault.ov.unlock.now.trial"), n == null ? esc(L("vault.ov.tbc")) : num(n), n == null, sub) +
      cell(L("vault.ov.unlock.ever"), e == null ? esc(L("vault.ov.tbc")) : num(e), e == null,
        e == null ? "" : L(f.status === "draft" ? "vault.item.ever.draft" : "vault.item.ever.sub")) +
    "</div>" +
    (listed ? "" : '<p class="vault-task__trial" data-feat="S112">' + esc(L("vault.ov.trial.note")) + "</p>");
  }

  /* 大彩蛋（F5，D377）：只是標記，不影響解開。 */
  function grandRowHtml(it) {
    var on = !!it.grand;
    return '<div class="control-row vault-task__flag" data-feat="S121">' +
      "<div>" +
        '<div class="control-row__main" id="vault-grand-label">' + tx("Grand surprise", "大彩蛋") + "</div>" +
        '<div class="control-row__sub">' + tx("Just a marker. It does not change how this item unlocks.", "只是標記，不影響這一件怎麼解開。") + "</div>" +
      "</div>" +
      '<button type="button" class="switch' + (on ? " switch--on" : "") + '" role="switch" aria-checked="' + on + '" aria-labelledby="vault-grand-label" data-item-grand></button>' +
    "</div>";
  }

  /* 任務改了：只重畫任務區（名稱欄不動，打到一半的字不會不見），再重畫格子上的小標。
     focusSel ＝ 重畫後要把焦點還給哪一個控制項。 */
  function refreshTask(it, focusSel) {
    var sec = els.itemBody.querySelector("[data-item-task]");
    if (sec) {
      var wrap = document.createElement("div");
      wrap.innerHTML = taskSectionHtml(it);
      sec.replaceWith(wrap.firstChild);
      afterSheetRender(els.itemBody);
    }
    renderMain();
    if (focusSel) {
      var el = els.itemBody.querySelector(focusSel);
      /* zselect 把原生 select 視覺隱藏，焦點要給插在它前面的那顆觸發鈕。 */
      if (el && el.tagName === "SELECT" && el.previousElementSibling && el.previousElementSibling.classList.contains("zselect__trigger")) el = el.previousElementSibling;
      if (el && el.focus) el.focus();
    }
  }

  function openItem(id) {
    var it = itemById(id);
    if (!it) return;
    state.itemId = id;
    state.rewardKey = null;
    sheetMode(false);
    preview.at = 0;
    renderItemSheet(it);
    els.itemSheet.classList.add("is-open");
    els.itemSheet.setAttribute("aria-hidden", "false");
    var input = els.itemBody.querySelector("[data-item-name]");
    if (input) input.focus();
  }
  function closeItem() {
    stopPreview();
    /* 名字即時生效，不設「儲存」鈕：這一格只有一個可改的欄位，關掉抽屜就是收工。 */
    var it = itemById(state.itemId);
    var input = els.itemBody.querySelector("[data-item-name]");
    if (it && input && input.value.trim()) {
      var v = input.value.trim();
      it.name = { en: v, zh: v };
      renderMain(); renderRail(); renderWall();
    }
    state.itemId = null;
    state.rewardKey = null;
    els.itemSheet.classList.remove("is-open");
    els.itemSheet.setAttribute("aria-hidden", "true");
  }

  function renderRail() {
    var lz = lens();
    var html = V.vaults.map(function (v) {
      var cover = V.cover(v);
      /* 縮圖只取自圖片或影片（D497）；只有音檔的庫房沒有縮圖、改放音檔圖示，空庫房放圖片圖示——庫房本身不另設圖示或徽章。 */
      var mix = V.counts(v);
      var fallback = mix.audio ? "music" : "image";
      /* D630：有商品獎勵時在後面加「・X 商品」；沒有時維持三項 */
      var np = rewardKeys(v).length;
      var mixText = v.items.length || np ? L(np ? "vault.mix.p" : "vault.mix", { i: mix.image, c: mix.clip, a: mix.audio, p: np }) : L("vault.mix.none");
      /* 檢視器開著時，人數改成「這一級裡有幾個人打得開」，不是全站人數（「以一般粉絲檢視」卻顯示 653，
         會讓人以為那 653 個都是一般粉絲）。打不開＝該級一個人都進不來；指定一位粉絲（D477）只剩兩種答案：進得了、上鎖。 */
      var reach = lz.kind === "tier" ? V.reachInTierAll(v, lz.tier) : V.reachAll(v);
      var locked = lensLocked(v, lz);
      /* 2026-12-15（D560）：兩種 0 人分開寫——「沒有路進來」（沒有放了條件的方法、沒有未撤銷鑰匙、也不是無條件）不寫人數，
         改寫「尚未設定進庫方法」；設了但沒人符合照舊「0 人」。只靠鑰匙（D515）有未撤銷鑰匙就算有路，沒人領也是「0 人」。 */
      var who = locked ? icon("lock", "ztor-icon--xs") + esc(L("vault.st.locked"))
        : lz.kind === "person" ? esc(L("vault.rail.in"))
        : lz.kind === "none" && !V.hasWayIn(v) ? esc(L("vault.rail.noway"))
        : "";   /* #639（2026-12-18）使用者框選「129 人」：「移除」——列表不再寫人數，人數看右側總覽三格（舊值：vault.rail.people／.trial） */
      var on = v.id === state.vaultId;
      return '<button type="button" class="vault-list__row' + (on ? " vault-list__row--active" : "") + (locked ? " vault-list__row--dim" : "") + '" data-vault="' + v.id + '"' + (on ? ' aria-current="true"' : "") + ">" +
        '<span class="vault-list__cover">' + (cover ? '<img src="' + esc(cover) + '" alt="" loading="lazy">' : icon(locked ? "lock" : fallback)) + "</span>" +
        '<span class="vault-list__text"><span class="vault-list__name">' + esc(vaultName(v)) + "</span>" +
          '<span class="vault-list__mix">' + esc(mixText) + "</span>" +
          /* 第二行一條龍：狀態圓點＋狀態字・人數。狀態屬 S112，不在版本內時只剩人數。 */
          '<span class="vault-list__meta"><span class="vault-list__st vault-list__st--' + v.status + '" data-feat="S112"><i class="vault-list__dot"></i>' +
            esc(L("vault.status." + v.status)) + "</span>" +
          (timesShort(v) ? '<span class="vault-list__sep" data-feat="S165">·</span><span class="vault-list__when" data-feat="S165" title="' + esc(timesText(v)) + '">' + esc(timesShort(v)) + "</span>" : "") +
          (who ? '<span class="vault-list__sep" data-feat="S112">·</span><span>' + who + "</span>" : "") + "</span></span></button>";
    }).join("");

    if (els.list) els.list.innerHTML = html;
    /* 標題列右側是「這些人數是對誰算的」的說明：沒開檢視器時是庫房數，開了就換成那一級的母體大小，否則人數沒有分母。 */
    if (els.count) {
      if (lz.kind === "tier") {
        var tier = V.tiers.filter(function (x) { return x.key === lz.tier; })[0];
        els.count.textContent = tierName(lz.tier) + " · " + num(tier.count);
      } else if (lz.kind === "person") {
        els.count.textContent = lz.fan.name + " · " + tierName(lz.fan.tier);
      } else {
        els.count.textContent = "";   /* #639 使用者框選「6 座」：「移除」（舊值：庫房數）；檢視身分切到某一級或某位粉絲時仍寫對象 */
      }
    }
    if (els.list && window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.list);
    else if (window.lucide && window.lucide.createIcons) window.lucide.createIcons({ nameAttr: "data-lucide" });
    if (window.ztorDevState && window.ztorDevState.regate) window.ztorDevState.regate();
  }

  /* ── 門條 ───────────────────────────────────────────────── */
  /* 一條條件晶片。移除鈕是每個 chip 自己的按鈕，不是列尾一個共用的垃圾桶
     ——刪掉「哪一條」必須在按下去之前就確定。座標是「第幾組:第幾條」。 */
  /* 一種進得來的方法的人數：同一支 reachAll，只餵「只有這一組、沒有鑰匙」的庫房。空的方法誰都不放行，不寫人數。 */
  function methodReach(g) {
    if (!g || !(g.items || []).length) return null;
    return V.reachAll({ rules: [g], keys: [] });
  }

  /* ── 開啟方式（2026-11-02 改版，note/媒體庫UX重新規劃.md 3.24–3.29）──────────
     只有兩種：條件開啟（符合任一種進庫方法就能開）｜鑰匙開啟（拿到鑰匙就能開，不看條件），各一個開關，開了才展開設定。
     頁面與建立流程第 3 步畫的是同一份（openHtml），所以事件一律掛在 document、靠 .vault-open 認出來。
     鑰匙（S123）不在版本內時只剩條件開啟一列。 */
  /* 一個條件一行（2026-11-05，UI-CHANGES 四百七十五）：類型｜內容｜移除。分級寫「分級 ≥」＋分級名；單獨成立的條件（如支持過）只有類型一欄，內容留空。 */
  function condRowHtml(r, gi, ri) {
    var l = V.ruleLabel(r), type, val = "", solo = false;
    if (r.t === "tier") { type = tx("Tier", "分級") + " ≥"; val = esc(tierName(r.v)); }
    else if (l.solo) { type = esc(V.t(l.text)); solo = true; }
    else { type = esc(V.t(l.verb)); val = esc(V.t(l.text)); }
    /* #631（2026-12-18）：「購買過」的商品已下架——提醒掛在這一條的內容底下（舊做法是方法卡最下面一行），一眼看出是哪個商品。 */
    if (!solo && V.ruleDelisted(r)) val = '<span class="vault-cond__name">' + val + '</span><span class="vault-cond__warn">' + icon("alert-triangle", "ztor-icon--xs") + "<span>" + esc(L("vault.ac.delisted")) + "</span></span>";
    return '<div class="vault-cond"><span class="vault-cond__type' + (solo ? " vault-cond__type--solo" : "") + '">' + icon(l.icon) + "<span>" + type + "</span></span>" +
      (solo ? "" : '<span class="vault-cond__val' + (V.ruleDelisted(r) ? " vault-cond__val--warn" : "") + '">' + val + "</span>") +
      '<button type="button" class="btn btn--icon btn--ghost btn--sm" data-rule-remove="' + gi + ":" + ri + '" aria-label="' + esc(tx("Remove condition", "移除條件")) + '">' + icon("x") + "</button></div>";
  }
  /* 一種方法一張橫卡：左欄窄（方法 N、符合人數），右欄是這種方法的條件列，最後一列「加條件」。 */
  function methodHtml(g, gi) {
    var items = g.items || [];
    var n = methodReach(g);
    /* 一種方法最多 10 個條件（D497）：到上限「加條件」停用，下面一句說明上限。 */
    var full = items.length >= V.limits.items;
    /* #628（2026-12-18）：使用者「新增方法後沒辦法刪除」——空的方法沒有條件可刪，原本只能靠「刪光條件自動消失」。左欄名稱旁加移除鈕，空的或有條件的方法都能整個拿掉。 */
    return '<div class="vault-way__card"><div class="vault-way__who"><div class="vault-way__head"><span class="vault-way__name">' + esc(L("vault.ac.method", { n: gi + 1 })) + "</span>" +
        '<button type="button" class="btn btn--icon btn--ghost btn--sm vault-way__rm" data-group-remove="' + gi + '" aria-label="' + esc(L("vault.ac.method.remove", { n: gi + 1 })) + '" title="' + esc(L("vault.ac.method.remove", { n: gi + 1 })) + '">' + icon("trash-2") + "</button></div>" +
        (n == null ? "" : '<span class="vault-way__count' + (n ? "" : " vault-way__count--zero") + '">' +
          L(n === 1 ? "vault.method.count.one" : "vault.method.count", { n: num(n) }) + "</span>") + "</div>" +
      '<div class="vault-way__conds">' +
        /* #630（2026-12-18）：使用者「這句話不用」——拿掉兩條以上時右欄頂端的「這些要一起達成」（規格 5.1.7.3 F2 只列為用語建議、非約束）。 */
        items.map(function (r, ri) { return condRowHtml(r, gi, ri); }).join("") +
        '<button type="button" class="vault-cond vault-cond--add"' + (full ? " disabled" : ' data-rule-add="' + gi + '"') + ' aria-label="' + esc(L("vault.ac.add.aria")) + '">' +
          icon("plus") + "<span>" + esc(L("vault.open.cond.add")) + "</span></button>" +
        (full ? '<p class="vault-way__hint">' + esc(L("vault.ac.limit.items", { n: V.limits.items })) + "</p>" : "") +
        /* 2026-12-14（B1；D557 改文案）：「購買過」的商品已下架——提醒「之後不會再有新的人符合」，方法的人數照實算已經符合的人（售罄不提醒）。#631 起改掛在該條條件裡（condRowHtml）。 */
        "</div></div>";
  }
  function condWayHtml(f) {
    var gs = f.rules || [];
    /* 無條件（D497）：一種進庫方法都沒設＝全員可解，這句寫在開關那一列；開關打開後這裡給一顆加條件的按鈕。 */
    if (!gs.length) {
      return '<div class="vault-way"><div class="vault-way__empty"><button type="button" class="btn btn--outline" data-rule-add="0">' +
        icon("plus") + "<span>" + esc(L("vault.open.cond.add")) + "</span></button></div></div>";
    }
    /* 一座庫房最多 5 種方法（D497）：到上限「再加一種方法」停用，旁邊一句說明上限。 */
    var full = gs.length >= V.limits.methods;
    return '<div class="vault-way"><div class="vault-way__list">' + gs.map(methodHtml).join("") +
      '<button type="button" class="vault-way__add"' + (full ? " disabled" : " data-group-add") + '><span class="vault-way__add-ico">' + icon("plus") + "</span><span>" + esc(L("vault.ac.addway")) + "</span></button></div>" +
      (full ? '<p class="vault-way__note">' + esc(L("vault.ac.limit.methods", { n: V.limits.methods })) + "</p>" : "") + "</div>";
  }
  /* 鑰匙狀態（D560）：已撤銷優先；沒撤銷、次數全被領取＝已用完；其餘有效。 */
  function keyState(k) {
    if (k.revoked) return "revoked";
    return (k.claimed || []).length >= k.uses ? "used" : "active";
  }
  function keyBadge(st) {
    var tone = st === "active" ? "success" : st === "used" ? "error" : "neutral";
    return '<span class="badge badge--' + tone + '">' + esc(L("vault.ac.keys." + st)) + "</span>";
  }
  function keyWayHtml(f) {
    var keys = (f.keys || []).slice().reverse();
    /* 一個入口方塊（滿版，同「再加一種方法」）：點開分享抽屜，在抽屜裡再選「送給一位粉絲」或「做成 NFC 商品」。 */
    var adds = '<button type="button" class="vault-way__add" data-vault-share="new"><span class="vault-way__add-ico">' + icon("plus") + "</span><span>" + esc(L("vault.ac.key.new")) + "</span></button>";
    /* 空的時候只有這個入口方塊；有鑰匙之後鑰匙一把一行放進外框卡，下面是入口方塊，最下面靠右「管理鑰匙」開抽屜看全部鑰匙與連結。 */
    if (!keys.length) return '<div class="vault-way">' + adds + "</div>";
    /* 2026-12-15（D560）：一把一行＝代碼・用途｜已領／總次數｜狀態徽章｜複製｜撤銷。狀態三種：有效（綠）、已用完（紅，Q156 賣完）、已撤銷（灰）。
       已用完不給複製（沒人領得到了），仍可撤銷（已領到的人靠它進庫）；已撤銷兩格留空。 */
    var list = keys.map(function (k) {
      var st = keyState(k);
      return '<div class="vault-key' + (st === "revoked" ? " vault-key--revoked" : "") + '"><span class="vault-key__main"><span class="vault-key__code">' + esc(k.code) + "</span>" +
        '<span class="vault-key__label">' + esc(V.t(k.label)) + "</span></span>" +
        '<span class="vault-key__uses">' + esc(L("vault.key.claimed", { c: num((k.claimed || []).length), u: num(k.uses) })) + "</span>" +
        keyBadge(st) +
        (st === "active"
          ? '<button type="button" class="btn btn--icon btn--ghost btn--sm" data-vkey-copy="' + esc(V.keyUrl(k.code)) + '" aria-label="' + esc(L("vault.ac.link.copy")) + '" title="' + esc(L("vault.ac.link.copy")) + '">' + icon("copy") + "</button>"
          : "<span></span>") +
        /* #635（2026-12-18）使用者「改成三個點點的 icon，下拉才看到撤銷」：撤銷收進更多選單（dropdown-menu，紅字危險項），舊值：列尾紅框撤銷鈕（#633）。 */
        (st === "revoked" ? "<span></span>"
          : '<details class="dropdown vault-key__more"><summary class="btn btn--icon btn--ghost btn--sm" aria-label="' + esc(L("vault.act.more")) + '" title="' + esc(L("vault.act.more")) + '">' + icon("more-vertical") + "</summary>" +   /* #636 改直立三點 */
            '<div class="dropdown__menu" role="menu"><button type="button" class="dropdown__item dropdown__item--danger" role="menuitem" data-vkey-revoke="' + esc(k.id) + '">' + icon("x-circle") + esc(L("vault.ac.keys.revoke")) + "</button></div></details>") +
        "</div>";
    }).join("");
    /* #632（2026-12-18）：拿掉「管理鑰匙」——它開的抽屜跟「發一把鑰匙」是同一個，下半段清單又跟這裡重複。 */
    return '<div class="vault-way"><div class="vault-way__keys">' + list + "</div>" + adds + "</div>";
  }
  /* 開關開著的條件：有進庫方法就一定開著；沒有方法時看創作者有沒有打開（開了才看得到「加條件」）。
     鑰匙開關是庫房設定 V.keyWay（D515）：還有有效鑰匙就鎖在開，規格沒有整批停用鑰匙，要關得先逐把撤銷。 */
  function condOn(f) { return (f.rules || []).length > 0 || !!state.wayOpen[f.id + ":cond"]; }
  function wayRowHtml(id, title, help, desc, n, on, locked, body) {
    return '<div class="vault-open__row"><div class="vault-open__rowhead"><div class="vault-open__rowtext">' +
        '<span class="vault-open__title">' + esc(title) + help + "</span>" + desc + "</div>" + n +
        '<button type="button" class="switch' + (on ? " switch--on" : "") + '" role="switch" aria-checked="' + on + '" aria-label="' + esc(title) + '"' +
          (locked ? ' aria-disabled="true" disabled' : "") + ' data-vault-way="' + id + '"></button></div>' +
      (on ? body : "") + "</div>";
  }
  /* 開關開著的條件：有進庫方法就一定開著；沒有方法時看創作者有沒有打開（開了才看得到「加條件」）。
     鑰匙開關是庫房設定 V.keyWay（D515）：還有有效鑰匙就鎖在開，規格沒有整批停用鑰匙，要關得先逐把撤銷。 */
  function condOn(f) { return (f.rules || []).length > 0 || !!state.wayOpen[f.id + ":cond"]; }
  function wayRowHtml(id, title, help, desc, n, on, locked, body) {
    return '<div class="vault-open__row"><div class="vault-open__rowhead"><div class="vault-open__rowtext">' +
        '<span class="vault-open__title">' + esc(title) + help + "</span>" + desc + "</div>" + n +
        '<button type="button" class="switch' + (on ? " switch--on" : "") + '" role="switch" aria-checked="' + on + '" aria-label="' + esc(title) + '"' +
          (locked ? ' aria-disabled="true" disabled' : "") + ' data-vault-way="' + id + '"></button></div>' +
      (on ? body : "") + "</div>";
  }
  function openHtml(f) {
    var help = '<button class="explain-btn" type="button" data-explain="explain-vault-rules" aria-label="' + esc(L("vault.ac.rules.help")) + '">' + icon("info") + "</button>";
    var hasRules = (f.rules || []).length > 0;
    var html = wayRowHtml("cond", L("vault.open.cond"), help,
      /* D589（2026-12-18）：有條件時說明句直接帶人數「N 人可使用任一方式開啟」，右側「N 人符合任一種」拿掉（舊值：固定句「達成任一種方法就進得來」＋右側人數）。只有空方法時仍寫固定句。 */
      '<p class="vault-way__desc">' + esc(V.ruleCount(f) ? L("vault.open.cond.desc.n", { n: num(V.reachSplit(f).byRule) }) : hasRules ? L("vault.open.cond.desc") : V.keyWay(f) ? L("vault.open.cond.keyonly") : L("vault.open.cond.none", { n: num(V.totalFans) })) + "</p>",
      "",
      condOn(f), false, condOn(f) ? condWayHtml(f) : "");
    if (!V.keysOn()) return html;
    var live = V.keyStats(f).live, on = V.keyWay(f);
    return html + wayRowHtml("key", L("vault.open.key"), "",
      '<p class="vault-way__desc">' + esc(L("vault.open.key.desc")) + "</p>" +
        (live ? '<p class="vault-way__desc">' + esc(L("vault.open.key.lock")) + "</p>" : ""),
      live ? '<span class="vault-way__n">' + esc(L("vault.open.key.n", { n: num(V.reachSplit(f).byKey) })) + "</span>" : "",
      on, !!live, on ? keyWayHtml(f) : "");
  }

  /* ── 內容：灰底容器＋固定三欄直式卡片，最後一張是「添加」 ─────────────────────
     卡片只回答兩件事：這是什麼、誰拿得到。整張卡就是按鈕（點開單件設定抽屜）；名稱、任務、大彩蛋、刪除都在那裡改。
     不分組、沒有篩選、沒有批次；影片與音檔靠縮圖上的時長標記分辨。 */
  function cardHtml(f, it, lz, isCover) {
    var task = V.taskOf(it);
    var info = taskInfo(task);
    var under = !!task && task.type === "tier" && V.tierRank[task.tier] < V.tierRank[V.tierFloor(f)];
    var low = lz.kind !== "none" && (lensLocked(f, lz) || lensItem(f, it, lz).st === "condition");
    var status;
    if (lz.kind !== "none") status = lensTag("plain", f, it, lz);
    else {
      /* 卡片上的人數＝查看／播放人數（F5，D497；👁 N，同一人不重複計）。目前看得到與累計解開過（D477）留在提示與單件設定裡。 */
      var n = V.itemViewers(f, it), e = V.itemEver(f, it) || 0, pv = V.itemPlays(f, it);
      var tip = L(it.kind === "image" ? "vault.tag.plays.view" : "vault.tag.plays.play", { n: num(pv) }) + " · " +
        (n == null ? L("vault.tag.viewers.tbc") : L(V.isListed(f) ? "vault.tag.viewers" : "vault.tag.viewers.trial", { n: num(n), e: num(e) }));
      status = '<span class="vault-card__n" title="' + esc(tip) + '">' + icon("eye", "ztor-icon--xs") + num(pv) + "</span>";
    }
    var taskLine = '<span class="vault-card__task' + (info ? " vault-card__task--set" : "") + (under ? " vault-card__task--warn" : "") + '" data-feat="S86">' +
      icon(info ? info.icon : "circle", "ztor-icon--xs") + '<span class="vault-card__task-t">' + esc(info ? info.text : L("vault.ov.task.none")) + "</span></span>";
    var thumb = it.img ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">' : icon(KIND[it.kind].icon, "ztor-icon--lg");
    var kindMeta = icon(KIND[it.kind].icon, "ztor-icon--xs") + esc(V.t(KIND[it.kind].label)) + (it.dur && it.kind !== "image" ? " · " + esc(it.dur) : "");
    /* #653（2026-12-18）使用者「這一條條的樣式改成電子商店的商品清單的樣式」：列表檢視直接用 product-list 元件
       （同 e-shop.html 商品清單：無框列＋分隔線、hover 浮起、最前面拖曳把手、60px 直式縮圖、名稱＋灰字說明）。
       取代 #647／#649／#652 自寫的卡片橫列。 */
    if (state.view === "list") {
      return '<div class="product-list__row product-list__row--link vault-row' + (low ? " is-locked" : "") + '" data-item="' + it.id + '" role="button" tabindex="0" aria-label="' + esc(V.t(it.name)) + '">' +
        '<div class="product-list__drag" aria-hidden="true">' + icon("grip-vertical") + "</div>" +
        '<div class="product-list__image-cell"><div class="product-list__image vault-row__img">' + (it.img ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">' : icon(KIND[it.kind].icon)) +
          (it.grand ? '<span class="vault-card__grand vault-row__grand" data-feat="S121" title="' + esc(tx("Grand surprise", "大彩蛋")) + '">' + icon("star", "ztor-icon--xs") + "</span>" : "") + "</div></div>" +
        '<div class="product-list__product"><div class="product-list__body"><div class="product-list__title">' + esc(V.t(it.name)) + "</div>" +
          (isCover ? '<div class="product-list__meta vault-row__meta"><span class="badge badge--neutral">' + esc(L("vault.cover.badge")) + "</span></div>" : "") + "</div></div>" +
        /* #655 使用者「類型獨立成一個欄位」：型別＋時長自成一欄（舊值：寫在名稱下的灰字） */
        '<div class="product-list__cell vault-row__kind">' + kindMeta + "</div>" +
        '<div class="product-list__cell vault-row__task" data-feat="S86">' + taskLine + "</div>" +
        '<div class="product-list__cell vault-row__n">' + status + "</div></div>";
    }
    /* 2026-12-14（Loyalty P0 採納清單 B1）：可拖曳排序（draggable）；排序裡第一張有圖的標「封面」。 */
    return '<div class="vault-card' + (low ? " is-locked" : "") + '" data-item="' + it.id + '" role="button" tabindex="0" draggable="true" aria-label="' + esc(V.t(it.name)) + '">' +
      '<div class="vault-card__thumb">' + thumb +
        (isCover ? '<span class="vault-card__cover">' + esc(L("vault.cover.badge")) + "</span>" : "") +
        /* 2026-12-15（D560）：內容不分組，每件右下角都標媒體型別（圖示＋影音接時長），不點開也分得出圖片、影片、音檔 */
        '<span class="vault-card__dur" title="' + esc(V.t(KIND[it.kind].label)) + '">' + icon(KIND[it.kind].icon, "ztor-icon--xs") +
          '<span class="u-visually-hidden">' + esc(V.t(KIND[it.kind].label)) + "</span>" + (it.dur && it.kind !== "image" ? esc(it.dur) : "") + "</span>" +
        (it.grand ? '<span class="vault-card__grand" data-feat="S121" title="' + esc(tx("Grand surprise", "大彩蛋")) + '">' + icon("star", "ztor-icon--xs") + "</span>" : "") + "</div>" +
      '<div class="vault-card__body"><div class="vault-card__name">' + esc(V.t(it.name)) + "</div>" +
        '<div class="vault-card__line">' + taskLine + status + "</div></div></div>";
  }
  /* 添加入口有兩種（2026-11-05 使用者）：
     空庫房＝一整塊投放區，沒有灰底容器，大加號加一行檔案類型，主動作是把第一批放進來；
     已有內容＝卡片牆最後一張，跟內容卡同尺寸，文字退到一行小字，不搶內容。
     規格沒定格式白名單與容量（F5 待確認），這裡只講三種類型，不寫副檔名。 */
  /* D634（2026-12-30）：「加入商品」併進「添加」。S164 在版本內時點一下先開小選單（上傳／選擇商品），
     不在版本內時照舊直接開檔案視窗。選單用 dropdown-menu，外層 .vault-add 只負責定位。 */
  function addWrap(inner, cls) {
    return '<div class="vault-add' + (cls ? " " + cls : "") + '">' + inner + '<div class="dropdown__menu vault-add__menu" role="menu" hidden>' +
      '<button type="button" class="dropdown__item" role="menuitem" data-vault-upload>' + icon("upload") + "<span>" + esc(L("vault.pool.menu.media")) + "</span></button>" +
      '<button type="button" class="dropdown__item" role="menuitem" data-vault-addprod>' + icon("shopping-bag") + "<span>" + esc(L("vault.pool.menu.product")) + "</span></button></div></div>";
  }
  function addAttrs() {
    return rewardsOn() ? ' data-vault-addmenu aria-haspopup="menu" aria-expanded="false" aria-label="' + esc(L("vault.pool.add.aria.all")) + '"' : ' data-vault-upload aria-label="' + esc(L("vault.pool.add.aria")) + '"';
  }
  function addCardHtml() {
    var h = '<div class="vault-card vault-card--add"' + addAttrs() + ' role="button" tabindex="0">' +
      '<div class="vault-card__thumb" aria-hidden="true"></div><div class="vault-card__body" aria-hidden="true"><div class="vault-card__name">&nbsp;</div><div class="vault-card__line">&nbsp;</div></div>' +
      '<div class="vault-card__addin"><span class="vault-card__addico">' + icon("plus") + '</span><span class="vault-card__addname">' + esc(L("vault.pool.add")) + '</span><span class="vault-card__addtypes">' + esc(L(rewardsOn() ? "vault.pool.add.types.all" : "vault.pool.add.types")) + "</span></div></div>";
    return rewardsOn() ? addWrap(h) : h;
  }
  /* 開關「添加」選單；next 省略＝切換 */
  function toggleAddMenu(btn, next) {
    var m = btn.parentNode.querySelector(".vault-add__menu"); if (!m) return;
    var open = next === undefined ? m.hidden : next;
    closeAddMenus();
    if (!open) return;
    m.hidden = false; btn.setAttribute("aria-expanded", "true");
    m.classList.toggle("vault-add__menu--up", m.getBoundingClientRect().bottom > window.innerHeight - 8);
    var first = m.querySelector("button"); if (first) first.focus({ preventScroll: true });
  }
  function closeAddMenus() {
    var had = false;
    document.querySelectorAll(".vault-add__menu:not([hidden])").forEach(function (m) {
      m.hidden = true; m.classList.remove("vault-add__menu--up"); had = true;
      var b = m.parentNode.querySelector("[data-vault-addmenu]"); if (b) b.setAttribute("aria-expanded", "false");
    });
    return had;
  }
  /* 商品獎勵的卡（F5，D630，S164）：跟內容卡同一種卡片，資訊取自商城（圖片、名稱、類型、價格、販售狀態），唯讀。
     不拖曳排序、不當封面、沒有任務與大彩蛋；點開是唯讀細節＋移出。檢視身分下：進不了庫＝上鎖、不能買；進得了＝照商城狀態。 */
  function rewardCardHtml(f, d, lz) {
    var locked = lz.kind !== "none" && lensLocked(f, lz);
    var st = locked ? '<span class="vault-card__n">' + icon("lock", "ztor-icon--xs") + esc(L("vault.reward.locked")) + "</span>"
      : '<span class="badge badge--' + d.tone + '">' + esc(L("shop.status." + d.status)) + "</span>";
    var kindT = esc(L("vault.reward.kind." + d.kind));
    var warn = d.hidden ? '<span class="vault-cond__warn">' + icon("eye-off", "ztor-icon--xs") + "<span>" + esc(L(d.kind === "ticket" ? "vault.reward.hidden" : "vault.reward.hidden.link")) + "</span></span>" : "";
    var thumbIn = d.img ? '<img src="' + esc(d.img) + '" alt="" loading="lazy">' : icon(REWARD_KIND[d.kind], "ztor-icon--lg");
    if (state.view === "list") {
      return '<div class="product-list__row product-list__row--link vault-row' + (locked ? " is-locked" : "") + '" data-vault-reward="' + esc(d.key) + '" data-feat="S164" role="button" tabindex="0" aria-label="' + esc(d.name) + '">' +
        '<div class="product-list__drag" aria-hidden="true"></div>' +
        '<div class="product-list__image-cell"><div class="product-list__image vault-row__img">' + (d.img ? '<img src="' + esc(d.img) + '" alt="" loading="lazy">' : icon(REWARD_KIND[d.kind])) + "</div></div>" +
        '<div class="product-list__product"><div class="product-list__body"><div class="product-list__title">' + esc(d.name) + "</div>" +
          '<div class="product-list__meta vault-row__meta">' + esc(d.price) + (warn ? " " + warn : "") + "</div></div></div>" +
        '<div class="product-list__cell vault-row__kind">' + icon(REWARD_KIND[d.kind], "ztor-icon--xs") + kindT + "</div>" +
        '<div class="product-list__cell vault-row__task" data-feat="S86"></div>' +
        '<div class="product-list__cell vault-row__n">' + st + "</div></div>";
    }
    return '<div class="vault-card' + (locked ? " is-locked" : "") + '" data-vault-reward="' + esc(d.key) + '" data-feat="S164" role="button" tabindex="0" aria-label="' + esc(d.name) + '">' +
      '<div class="vault-card__thumb">' + thumbIn +
        '<span class="vault-card__dur" title="' + kindT + '">' + icon(REWARD_KIND[d.kind], "ztor-icon--xs") + "<span>" + kindT + "</span></span></div>" +
      '<div class="vault-card__body"><div class="vault-card__name">' + esc(d.name) + "</div>" +
        '<div class="vault-card__line"><span class="vault-card__task">' + esc(d.price) + "</span>" + st + "</div>" +
        (warn ? '<div class="vault-card__line">' + warn + "</div>" : "") + "</div></div>";
  }
  function dropHtml() {
    var h = '<div class="upload-tile vault-drop"' + addAttrs() + ' role="button" tabindex="0">' +
      '<span class="vault-drop__plus">' + icon("plus") + "</span>" +
      '<span class="upload-tile__title vault-drop__title">' + esc(L("vault.pool.drop.title")) + "</span>" +
      '<span class="vault-drop__hint">' + esc(L(rewardsOn() ? "vault.pool.drop.hint.all" : "vault.pool.drop.hint")) + "</span></div>";
    return rewardsOn() ? addWrap(h, "vault-add--drop") : h;
  }
  /* 2026-12-14（B1）：卡片照 f.items 的順序排（可拖曳調整），不再依類型分組——順序決定封面（第一張有圖的）。
     第一次載入時 init() 先把示範資料依類型排一次（照片 → 影片 → 音檔），畫面跟改版前一樣。
     最上面一行說明＋「預覽封面」（粉絲解開前看到的模糊樣子）。 */
  function poolHtml(f) {
    var rw = rewardsOf(f);
    if (!f.items.length && !rw.length) return dropHtml();
    var lz = lens(), cv = V.coverItem(f);
    /* #640（2026-12-18）「預覽封面」搬到頁首動作列（分享左邊），這一行只留說明（舊值：說明右側 ghost 小按鈕） */
    /* #647（2026-12-18）使用者「新增列表視角，並且右上角可以切換列表或 grid」：右側格狀／列表切換（segmented 圖示版）。 */
    function vb(v, ic) {
      var on = state.view === v;
      return '<button type="button" class="segmented__btn segmented__btn--icon' + (on ? " segmented__btn--active" : "") + '" data-vault-viewmode="' + v + '" aria-pressed="' + on + '" aria-label="' + esc(L("vault.view." + v)) + '" title="' + esc(L("vault.view." + v)) + '">' + icon(ic) + "</button>";
    }
    /* #648 使用者「要有標題『內容物』」：說明句上面加標題（字級同「條件開啟」） */
    var head = '<div class="vault-pool__head"><div class="vault-pool__titles"><h3 class="vault-pool__title">' + esc(L("vault.pool.title")) + "</h3><span>" + esc(L(cv || !f.items.length ? "vault.cover.hint" : "vault.cover.hint.audio")) + "</span></div>" +
      /* 彈窗版（html[data-vault-view="popup"]）沒有載入列表樣式，不畫切換 */
      (document.documentElement.getAttribute("data-vault-view") === "popup" ? "" :
        '<div class="segmented vault-pool__view" role="group" data-feat="S159" aria-label="' + esc(L("vault.view.aria")) + '">' + vb("grid", "layout-grid") + vb("list", "list") + "</div>") + "</div>";
    var items = f.items.map(function (it) { return cardHtml(f, it, lz, !!cv && it === cv); }).join("") +
      rw.map(function (d) { return rewardCardHtml(f, d, lz); }).join("");
    var adds = addCardHtml();
    /* #652 欄位名稱（內容／任務／查看人數；檢視身分開著時最後一欄是狀態）＝ product-list__head（#653 起） */
    if (state.view === "list") return head + '<section class="product-list product-list--vault" aria-label="' + esc(L("vault.pool.title")) + '">' +
      '<div class="product-list__head" aria-hidden="true"><div></div><div></div><div>' + esc(L("vault.col.item")) + '</div><div class="vault-row__kind">' + esc(L("vault.col.kind")) + "</div>" +
      '<div class="vault-row__task" data-feat="S86">' + esc(L("vault.col.task")) + '</div><div class="vault-row__n">' + esc(L(lz.kind !== "none" ? "vault.col.status" : "vault.col.viewers")) + "</div></div>" +
      items + "</section>" + adds;
    return head + items + adds;
  }

  /* ── 標頭（F10，D477）──────────────────────────────────────────
     名稱點一下就地改名（輸入框與名稱同字級、寬度跟著字量，徽章不會換行）；狀態與排程；
     右側：分享（彈窗，F9）、依狀態的主要動作、⋯（只剩刪除）。
     草稿：發布｜排程中：取消排程｜進行中：結束｜已結束：重新開始。進行中的刪除按下去會說明要先結束。 */
  function fitRename(inp) {
    var m = document.createElement("span"), cs = getComputedStyle(inp);
    m.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:" + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    m.textContent = inp.value || " ";
    document.body.appendChild(m);
    inp.style.width = Math.ceil(m.getBoundingClientRect().width) + 2 + "px";
    document.body.removeChild(m);
  }
  function renderHead(f) {
    var times = timesText(f);
    var empty = !f.items.length && !rewardKeys(f).length;   /* D630：商品獎勵也算內容 */
    var name = state.renaming
      ? '<input class="input vault-bar__nameinput" data-vault-rename value="' + esc(vaultName(f)) + '" aria-label="' + esc(L("vault.name.aria")) + '">'
      : '<button type="button" class="vault-bar__name" data-vault-act="rename" title="' + esc(L("vault.name.rename")) + '">' + esc(vaultName(f)) + "</button>";
    function btn(cls, act, ic, key, disabled) {
      return '<button type="button" class="btn ' + cls + '" data-feat="S112" data-vault-act="' + act + '"' + (disabled ? ' disabled title="' + esc(L("vault.act.publish.need")) + '"' : "") + ">" + icon(ic) + "<span>" + esc(L(key)) + "</span></button>";
    }
    /* #642（2026-12-18）使用者「分享和下架放到點點下拉裡」：立即結束、分享收進 ⋯。 */
    function mi(act, ic, key, feat) {
      return '<button type="button" class="dropdown__item" role="menuitem"' + (feat ? ' data-feat="' + feat + '"' : "") + ' data-vault-act="' + act + '">' + icon(ic) + esc(L(key)) + "</button>";
    }
    /* D650：頁首只有一顆開始與結束的按鈕——還沒開始寫「開始」、已結束寫「重新開始」，其餘（已排定、進行中）寫「開始與結束設定」。
       三種都開同一個彈窗，時間相關的項目不再放進 ⋯ 選單。S165 不在版本內時沒有時間可設，進行中就沒有這顆。 */
    var primary = "", menuStatus = V.isListed(f) ? mi("unlist", "eye-off", "vault.act.unlist", "S112") : "";
    var timed = V.timesOn();
    if (timed && (V.isListed(f) || V.isScheduled(f))) primary = btn("btn--outline", "publish", "calendar-clock", "vault.act.settings");
    else if (f.status === "draft") primary = btn("btn--primary", "publish", "send", "vault.act.publish", empty && !timed);
    else if (f.status === "unlisted") primary = btn("btn--primary", "relist", "eye", "vault.act.relist", empty && !timed);
    /* 2026-12-14（B1）：名稱下一行是副標題（沒填就不畫）；⋯ 選單多一項「編輯副標題與描述」
       D569（2026-12-17）：副標題下面再顯示描述（沒填就不畫，需求第 266 行「標題區有名稱、狀態、說明」）。 */
    var subV = vaultSub(f), descV = vaultDesc(f);
    /* #641（2026-12-18）使用者「直接在這裡可以改」：副標題與描述就地點擊編輯（同名稱改名），⋯ 選單的「編輯副標題與描述」拿掉。
       沒填時顯示淡字「加副標題」「加描述」當入口。Enter 存、Esc 取消、點外面存；描述 Shift＋Enter 換行。 */
    function editable(kind, val, cls, addKey) {
      if (state.editing === kind) {
        return kind === "sub"
          ? '<input class="input vault-bar__subinput" data-vault-edit="sub" value="' + esc(val) + '" placeholder="' + esc(L("vault.det.sub.ph")) + '" aria-label="' + esc(L("vault.det.sub")) + '">'
          : '<textarea class="textarea vault-bar__descinput" rows="2" data-vault-edit="desc" placeholder="' + esc(L("vault.det.desc.ph")) + '" aria-label="' + esc(L("vault.det.desc")) + '">' + esc(val) + "</textarea>";
      }
      return '<p class="' + cls + ' vault-bar__editable' + (val ? "" : " vault-bar__editable--empty") + '" role="button" tabindex="0" data-vault-act="edit-' + kind + '" title="' + esc(L(kind === "sub" ? "vault.det.sub" : "vault.det.desc")) + '">' + esc(val || L(addKey)) + "</p>";
    }
    var subT = editable("sub", subV, "vault-bar__sub", "vault.det.sub.add") + editable("desc", descV, "vault-bar__desc", "vault.det.desc.add");
    var badge = statusBadge(f).replace("<span ", '<span data-feat="S112" ');
    els.head.innerHTML =
      '<div class="vault-bar__lead"><div class="vault-bar__title">' + name + (timed ? "" : badge) + "</div>" +
        /* 狀態列（D650）：名稱下方固定一列＝狀態徽章＋時間或現況 */
        (timed ? '<div class="vault-bar__sched" data-feat="S165">' + badge + '<span class="vault-bar__sched-t" title="' + esc(times) + '">' + esc(times) + "</span></div>" : "") + subT + "</div>" +
      '<div class="vault-bar__actions">' +
        /* #640 使用者箭頭：「預覽封面」放到分享左邊；沒有內容時沒有封面可看，不畫 */
        (f.items.length ? '<button type="button" class="btn btn--outline" data-vault-coverpv>' + icon("eye") + "<span>" + esc(L("vault.cover.preview")) + "</span></button>" : "") +
        primary +
        '<details class="dropdown"><summary class="btn btn--icon btn--outline" aria-label="' + esc(L("vault.act.more")) + '">' + icon("more-horizontal") + "</summary>" +
          '<div class="dropdown__menu" role="menu">' + mi("share", "share", "vault.act.share", "S106") + menuStatus +
          '<button type="button" class="dropdown__item dropdown__item--danger" role="menuitem" data-feat="S112" data-vault-act="delete">' + icon("trash-2") + esc(L("vault.act.delete")) + "</button></div></details>" +
      "</div>";
    var ri = els.head.querySelector("[data-vault-rename]");
    if (ri) { fitRename(ri); ri.focus(); ri.select(); }
  }

  /* ── 成效三格（F3）：現在打得開、累計解開過、目前看得到（未開始寫「開始後」）─────────
     檢視身分開著時第一格換成那個角度的結果。每件內容的兩個數字在各自的卡片與單件設定裡。 */
  function renderBento(f) {
    var lz = lens(), listed = V.isListed(f);
    var u = V.vaultUnlocks(f);
    var v1, l1, s1, extra = "", plays = false;
    if (lz.kind === "tier") {
      var tier = V.tiers.filter(function (x) { return x.key === lz.tier; })[0];
      /* D567：這一級 0 人時寫「0 位」，不寫「0 / 0」 */
      v1 = tier && tier.count ? num(V.reachInTierAll(f, lz.tier)) + '<span class="vault-bento__of"> / ' + num(tier.count) + "</span>"
        : esc(L("vault.ov.tier.zero"));
      l1 = L("vault.bento.tier", { who: tierName(lz.tier) });
    } else if (lz.kind === "person") {
      v1 = esc(L(lensLocked(f, lz) ? "vault.st.locked" : "vault.rail.in"));
      l1 = lz.fan.name;
    } else {
      /* 已解鎖人數（F3，D497）：格內常駐「N 位粉絲・佔全部 M 位的 X%」；標題依狀態。
         四分級「已／總」改成滑過或 focus 這一格才浮出的提示（D505，使用者裁決 2026-11-02：次要資訊不常駐），
         沿用站上的 .tip--anchored（與商店設定優惠碼「範圍」欄同一顆貼格浮卡）。
         四級的「已」加起來一定等於 N（同一份母體逐級算，見 vault-store reachInTierAll）。 */
      var N = V.reachAll(f), M = V.totalFans;
      v1 = num(N) + '<span class="vault-bento__of"> ' + esc(L("vault.ov.unlocked.unit")) + "</span>";
      l1 = L(listed ? "vault.ov.unlocked" : "vault.ov.unlocked.trial");
      /* D567：還沒有粉絲（M＝0）時不算百分比，改寫「還沒有粉絲」（示範 ?nofans=1） */
      s1 = M ? L("vault.ov.unlocked.of", { m: num(M), p: Math.round(N / M * 100) }) : L("vault.ov.unlocked.nofans");
      extra = '<div class="tip__card" role="tooltip" id="vault-tier-tip">' + V.tiers.map(function (t) {
        return '<div class="tip__row"><span class="tip__name">' + esc(tierName(t.key)) + '</span><span class="tip__qty">' + (t.count ? num(V.reachInTierAll(f, t.key)) + "/" + num(t.count) : esc(L("vault.ov.tier.zero"))) + "</span></div>";
      }).join("") + "</div>";
      /* 查看／播放（D506，使用者裁決 2026-11-02：次要資訊不常駐）：原本成效格下面那張常駐卡，改成點這一格開彈窗。
         掛在第一格是因為每件的百分比分母就是這格的已解鎖人數；滑過仍是上面的分級提示，點擊才開彈窗，兩者並存。
         只在預設檢視開放——檢視身分開著時這格換成那個角度的結果，跟全體的查看／播放對不上。 */
      plays = true;
    }
    function tile(feat, val, label, sub, more, open) {
      /* #646（2026-12-18）使用者「樣式要和粉絲管理頁的 bento 一樣，灰色標題小字在上面」：改用 KPI 元件（.kpi，同 fans-crm.html），
         灰色小標題在上、數字在下，可點的那格用 .kpi--tappable＋右上 .kpi__chevron（舊值：自訂 .vault-bento__v 數字在上、__l 標籤在下）。 */
      var cls = "kpi vault-bento__tile" + (more ? " tip--card tip--anchored tip--follow" : "") + (open ? " kpi--tappable vault-bento__tile--open" : "");
      var attrs = (more ? ' tabindex="0" aria-describedby="vault-tier-tip"' : "") +
        (open ? ' role="button" aria-haspopup="dialog" data-vault-plays-open' : "");
      return '<div class="' + cls + '"' + attrs + ' data-feat="' + feat + '">' + (open ? icon("chevron-right", "kpi__chevron") : "") +
        '<div class="kpi__label">' + esc(label) + '</div><div class="kpi__value">' + val + "</div>" +
        (more || "") + "</div>";   /* #643（2026-12-18，D590）使用者「小字都不要」：三格只留數字與標題（舊值：sub 小字一行 .vault-bento__s） */
    }
    els.bento.innerHTML = tile("S93", v1, l1, s1, extra, plays) +
      tile("S114", num(u.ever), L("vault.ov.unlock.ever"), L("vault.bento.ever.s")) +
      tile("S114", num(u.now), L(listed ? "vault.ov.unlock.now" : "vault.ov.unlock.now.trial"), L("vault.bento.now.s")) +
      /* D565：任務沒有逐人判定資料的件不算進後兩格（也不算進刪除時「將有 N 人失去」），這裡另寫一句件數。
         2026-11-02 改成三格時這句漏搬（原在舊解開紀錄卡），本輪補回。 */
      /* #639 使用者框選「另有 N 件的任務還沒有逐人資料，沒有算進來」：「移除」（D565 的件數說明不再顯示在總覽；刪除確認裡那句保留） */
      "";
    els.bento.querySelectorAll(".tip--card").forEach(wireTip);
    var go = els.bento.querySelector("[data-vault-plays-open]");
    if (go) {
      go.addEventListener("click", function () { openPlays(f); });
      go.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPlays(f); }
      });
    }
  }

  /* 成效格的滑過提示：滑鼠移入、鍵盤 focus（觸控點一下也會 focus）時打開，移出、失焦或按 Esc 收起。
     開向照商店設定那顆：觸發格在視窗下半就往上開（.tip--up）。 */
  /* 提示出現在滑鼠停留的位置（游標右下方 14／18px），靠右或靠下放不下就翻到另一側；座標相對觸發格，所以格子上浮也不會錯位。
     鍵盤聚焦沒有游標：清掉座標，退回貼著格子的位置（.tip--anchored，開向看格子在視窗上半或下半）。 */
  function wireTip(trigger) {
    var pop = trigger.querySelector(".tip__card");
    function place(e) {
      var r = trigger.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      var x = e.clientX + 14 + w > window.innerWidth - 8 ? e.clientX - w - 14 : e.clientX + 14;
      var y = e.clientY + 18 + h > window.innerHeight - 8 ? e.clientY - h - 12 : e.clientY + 18;
      pop.style.left = Math.max(8 - r.left, x - r.left) + "px";
      pop.style.top = (y - r.top) + "px";
      pop.style.bottom = "auto";
    }
    function open(e) {
      if (e && e.clientX != null && e.type !== "focusin") {
        trigger.classList.remove("tip--up");
        place(e);
      } else {
        if (trigger.matches(":hover")) return;
        pop.style.left = pop.style.top = pop.style.bottom = "";
        trigger.classList.toggle("tip--up", trigger.getBoundingClientRect().top > window.innerHeight / 2);
      }
      trigger.classList.add("is-open");
    }
    function close() { trigger.classList.remove("is-open"); }
    trigger.addEventListener("mouseenter", open);
    trigger.addEventListener("mousemove", function (e) { if (trigger.classList.contains("is-open")) place(e); });
    trigger.addEventListener("mouseleave", function () { if (document.activeElement !== trigger) close(); });
    trigger.addEventListener("focusin", open);
    trigger.addEventListener("focusout", close);
    trigger.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }

  /* 每件內容的查看／播放（F3，D497；D506 起改在彈窗裡）：每件一條量條（查看／播放過該件的人 ÷ 已解鎖本庫房的人）＋累計人數。
     沿用 meter-list（名稱｜量條｜數字一線）＋ stock-bar；彈窗沿用本頁的確認視窗殼（openConfirm，只留一顆關閉）。
     人數是示範資料（UIA-323）。庫房沒有內容時給空狀態，不留白。 */
  function playsBody(f) {
    var items = [];
    GROUPS.forEach(function (g) { f.items.forEach(function (it) { if (it.kind === g.kind) items.push(it); }); });
    if (!items.length) {
      return '<div class="empty-card"><span class="empty-card__icon">' + icon("eye") + "</span>" +
        '<p class="empty-card__title">' + esc(L("vault.plays.empty.title")) + "</p>" +
        '<p class="empty-card__text">' + esc(L("vault.plays.empty.text")) + "</p></div>";
    }
    var N = V.reachAll(f);
    return '<p class="vault-confirm__p">' + esc(L("vault.plays.total", { n: num(V.vaultPlays(f)) })) + "</p>" +
      '<div class="meter-list">' + items.map(function (it) {
        var pv = V.itemPlays(f, it);
        var pct = N ? Math.min(100, Math.round(pv / N * 100)) : 0;
        return '<div class="meter-list__row"><span class="meter-list__name"><span>' + esc(V.t(it.name)) + "</span></span>" +
          '<span class="stock-bar"><span class="stock-bar__fill" style="width:' + pct + '%"></span></span>' +
          '<span class="meter-list__num">' + L("vault.plays.row", { n: "<b>" + num(pv) + "</b>", p: pct }) + "</span></div>";
      }).join("") + "</div>";
  }
  function openPlays(f) {
    openConfirm({ title: L("vault.plays.title"), body: playsBody(f), ok: L("vault.plays.close"), noCancel: true, quiet: true, wide: true });
  }

  /* 帳號下沒有任何庫房（頁面狀態「無庫房」）：主欄退位，只留建立的引導。 */
  function renderNone() {
    var none = !V.vaults.length;
    if (els.none) els.none.hidden = !none;
    els.main.hidden = none;
    return none;
  }

  /* 主欄全部重畫。建立流程開著時，第 2、3 步也跟著重畫（上傳、改任務、改條件都從這裡走）。 */
  function renderMain() {
    /* D588：逐件任務（S86）不在版本內時，頁首說明換成不提任務的版本。 */
    var intro = document.querySelector(".page-intro__sub[data-i18n^='vault.sub']");
    if (intro) { var ik = V.featOn("S86") ? "vault.sub" : "vault.sub.nt"; if (intro.getAttribute("data-i18n") !== ik) { intro.setAttribute("data-i18n", ik); intro.textContent = L(ik); } }
    if (renderNone()) return;
    var f = vault();
    renderHead(f);
    renderBento(f);
    els.grid.innerHTML = poolHtml(f);
    els.grid.parentNode.classList.toggle("vault-pool--empty", !f.items.length && !rewardKeys(f).length);
    pushMeta(f);   /* 名稱、狀態、開始與結束時間有變就寫回 UnlockStore（商品頁讀得到） */
    els.grid.classList.toggle("vault-pool__grid--list", state.view === "list" && !!f.items.length);   // #647
    els.open.innerHTML = openHtml(f);
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.main);
    if (state.wiz) renderWizard(true);
    /* 卡片、成效格上的版本標記是畫完才出現的節點，要再跑一次版本閘。 */
    if (window.ztorDevState && window.ztorDevState.regate) window.ztorDevState.regate();
  }

  /* ── 分享連結彈窗（F9，D475）：標頭「分享」打開。網址格式是示範（UIA-295）。
     草稿與已結束不能分享（F9 其他狀態，D477 推導 2）：連結列停用，說明句換成原因。 */
  function paintSharePop(f) {
    var listed = V.isListed(f);
    if (els.shareLink && window.linkField) window.linkField.setValue(els.shareLink, "https://ztor.com/v/" + f.id);
    els.shareLink.classList.toggle("linkf--disabled", !listed);
    var copyBtn = els.shareLink.querySelector("[data-linkf-copy]");
    if (copyBtn) copyBtn.disabled = !listed;
    els.linkHint.hidden = !listed;
    /* 鑰匙（S123）不在版本內：說明句不提「持有鑰匙」。data-i18n 一起換，語言切換時才不會被蓋回去。 */
    var hintKey = V.keysOn() ? "vault.ac.link.hint" : "vault.ac.link.hint.nk";
    els.linkHint.setAttribute("data-i18n", hintKey);
    els.linkHint.textContent = L(hintKey);
    els.linkOff.hidden = listed;
    els.linkOff.textContent = listed ? "" : L(f.status === "draft" ? "vault.ac.link.off.draft" : "vault.ac.link.off.unlisted");
  }
  function openSharePop() {
    paintSharePop(vault());
    els.sp.hidden = false;
    document.body.classList.add("is-modal-open");
    lastFocus = document.activeElement;
    var b = els.sp.querySelector("[data-linkf-copy]");
    if (b && !b.disabled) b.focus();
  }
  function closeSharePop() {
    if (!els.sp || els.sp.hidden) return;
    els.sp.hidden = true;
    document.body.classList.remove("is-modal-open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  /* ── 新增庫房：四步建立流程（命名 → 放內容 → 誰能解鎖 → 開始與結束，F1／F10，D650）────────
     版型照站上的建立專案、建立活動（全畫面 .wizard）：頂列＝返回＋標題＋分段進度條＋已存草稿，
     中間內容，底列放上一步／下一步（草稿自動存，不另放按鈕）；不放粉絲預覽。
     第 1 步按「下一步」就建立草稿，之後隨時可以離開，庫房留在草稿。第 2、3 步畫的跟頁面是同一份，
     第 4 步的欄位跟頁首「開始與結束設定」彈窗是同一份（timingHtml）。
     開始與結束時間（S165）不在版本內（release2.4）時只有前三步，第 3 步按「開始…」開彈窗。 */
  function wizSteps() { return V.timesOn() ? 4 : 3; }
  function openWizard() {
    state.wiz = { step: 1, vid: null, tm: null };
    els.wiz.hidden = false;
    document.documentElement.classList.add("wizard-overlay-open");
    renderWizard();
  }
  function closeWizard(silent) {
    var had = state.wiz && state.wiz.vid;
    state.wiz = null;
    els.wiz.hidden = true;
    document.documentElement.classList.remove("wizard-overlay-open");
    renderRail(); renderMain();
    if (had && !silent && window.ztorToast) window.ztorToast.show(L("vault.wiz.toast.draft"), { tone: "success" });
  }
  function renderWizard(soft) {
    var w = state.wiz;
    if (!w) return;
    var total = wizSteps();
    if (w.step > total) w.step = total;   /* 切到沒有開始與結束時間的版本時，第 4 步退回第 3 步 */
    else if (soft && (w.step === 1 || w.step === 4)) return;   /* 有輸入框的步驟不重畫，打到一半的字才不會不見 */
    var f = w.vid ? vault() : null;
    var cur = w.step - 1;
    var wiz = els.wiz;
    var q = function (s) { return wiz.querySelector(s); };

    q("[data-wiz-sub]").textContent = f ? vaultName(f) : L("vault.wiz.sub.new");
    q("[data-wiz-saved]").hidden = !f;
    q("[data-wiz-progress]").innerHTML =
      '<div class="progress-stepper progress-stepper--segmented progress-stepper--anystep" style="--steps:' + total + ";--at:" + w.step + ";--progress:" + (cur / total * 100) + '%">' +
      '<div class="progress-stepper__track"><div class="progress-stepper__fill"></div></div><div class="progress-stepper__labels">' +
      ["1", "2", "3", "4"].slice(0, total).map(function (k, i) {
        var cls = i < cur ? " progress-stepper__label--done" : i === cur ? " progress-stepper__label--current" : "";
        var st = i < cur ? icon("check") + esc(L("vault.wiz.step.done")) : esc(L(i === cur ? "vault.wiz.step.cur" : "vault.wiz.step.todo"));
        return '<span class="progress-stepper__label' + cls + '"' + (f ? ' role="button" tabindex="0" data-wiz-go="' + (i + 1) + '"' : "") + (i === cur ? ' aria-current="step"' : "") + ">" +
          "<span>" + esc(L("vault.wiz.s" + (i + 1))) + '</span><span class="progress-stepper__state">' + st + "</span></span>";
      }).join("") + "</div></div>";

    var n = w.step;
    var sub = n === 3 ? (V.keysOn() ? "vault.wiz.sub3" : "vault.wiz.sub3.nk") : "vault.wiz.sub" + n;
    /* D588：逐件任務（S86）不在版本內時，第 2、3 步副標拿掉講任務的句子。 */
    if (!V.featOn("S86") && (sub === "vault.wiz.sub2" || sub === "vault.wiz.sub3.nk")) sub += ".nt";
    var head = '<div class="wizard__step-head"><div class="wizard__step-head-titles"><h1 class="wizard__step-title">' + esc(L("vault.wiz.h" + n)) +
      '</h1><p class="wizard__step-sub">' + esc(L(sub)) + "</p></div></div>";
    var body, np = f ? rewardKeys(f).length : 0;   /* 商品獎勵也算內容（D630） */
    if (n === 1) {
      body = head + '<section class="form-section form-section--outlined"><div class="field"><label class="field__label" for="vault-wiz-name">' + esc(L("vault.wiz.name")) +
        ' <span class="field__req">*</span></label><input class="input" id="vault-wiz-name" data-wiz-name value="' + esc(w.draftName != null ? w.draftName : (f ? vaultName(f) : "")) + '" placeholder="' + esc(L("vault.wiz.name.ph")) + '"></div>' +
        /* 2026-12-14（B1）：副標題、描述兩欄（選填） */
        '<div class="field mt-16"><label class="field__label" for="vault-wiz-subtitle">' + esc(L("vault.det.sub")) + '</label><input class="input" id="vault-wiz-subtitle" data-wiz-subtitle value="' + esc(f ? vaultSub(f) : "") + '" placeholder="' + esc(L("vault.det.sub.ph")) + '"></div>' +
        '<div class="field mt-16"><label class="field__label" for="vault-wiz-desc">' + esc(L("vault.det.desc")) + '</label><textarea class="textarea" rows="3" id="vault-wiz-desc" data-wiz-desc placeholder="' + esc(L("vault.det.desc.ph")) + '">' + esc(f ? vaultDesc(f) : "") + "</textarea></div></section>";
    } else if (n === 2) {
      body = head + '<section class="vault-pool' + (f.items.length || np ? "" : " vault-pool--empty") + '"><div class="vault-pool__grid' + (state.view === "list" && f.items.length ? " vault-pool__grid--list" : "") + '" data-wiz-grid>' + poolHtml(f) + "</div></section>";
    } else if (n === 3) {
      body = head + '<section class="vault-open" data-wiz-open>' + openHtml(f) + "</section>";
    } else {
      w.tm = syncTiming(f, w.tm || newTiming(f));
      body = head + '<section class="form-section form-section--outlined"><div class="form-section__head"><h3 class="form-section__title">' + esc(L("vault.start.check")) + "</h3></div>" + startCheckHtml(f) + "</section>" +
        '<section class="form-section form-section--outlined"><div class="form-section__head"><h3 class="form-section__title">' + esc(L("vault.start.when")) + "</h3></div>" + timingHtml(f, w.tm, true) + "</section>";
    }
    q("[data-wiz-body-wrap]").innerHTML = body;

    var hint = "", btns;
    function b(cls, attr, key, extra) { return '<button type="button" class="btn ' + cls + '" ' + attr + (extra || "") + ">" + esc(L(key)) + "</button>"; }
    if (n === 1) btns = b("btn--primary", 'data-wiz="next"', "wiz.next");
    else if (n === 2) btns = b("btn--outline", 'data-wiz-go="1"', "vault.wiz.prev") + (f.items.length || np ? b("btn--primary", 'data-wiz="next"', "wiz.next") : b("btn--outline", 'data-wiz="next"', "vault.wiz.skip"));
    else if (n === 4) btns = b("btn--outline", 'data-wiz-go="3"', "vault.wiz.prev") + b("btn--primary", 'data-wiz="finish"', timingOk(f, w.tm, true));
    else if (total === 4) btns = b("btn--outline", 'data-wiz-go="2"', "vault.wiz.prev") + b("btn--primary", 'data-wiz="next"', "wiz.next");
    else {
      var chk = V.publishCheck(f, np);
      if (chk.empty) hint = L("vault.wiz.hint.empty");
      else if (chk.noWay) hint = L(V.keysOn() ? "vault.wiz.hint.noway" : "vault.wiz.hint.noway.nk");
      else if (chk.open) hint = L("vault.wiz.hint.open");
      btns = b("btn--outline", 'data-wiz-go="2"', "vault.wiz.prev") +
        b("btn--primary", 'data-wiz="publish"', "vault.wiz.publish", chk.empty ? " disabled" : "");
    }
    q("[data-wiz-foot]").innerHTML = '<p class="wizard__bottom-hint' + (hint ? "" : " hidden") + '">' + esc(hint) + "</p>" + btns;

    if (n === 4) mountTiming(q("[data-tm]"), w.tm);
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(wiz);
    if (window.ztorDevState && window.ztorDevState.regate) window.ztorDevState.regate();
    var nm = q("[data-wiz-name]");
    if (nm && document.activeElement !== nm) nm.focus();
  }
  function wizSaveName() {
    var nm = els.wiz.querySelector("[data-wiz-name]"), name = nm ? nm.value.trim() : "";
    if (name && state.wiz.vid) vault().custom = name;
    wizSaveDetails();
    state.wiz.draftName = null;
  }
  function wizSaveDetails() {
    var sb = els.wiz.querySelector("[data-wiz-subtitle]"), ds = els.wiz.querySelector("[data-wiz-desc]");
    if (!state.wiz.vid || (!sb && !ds)) return;
    if (sb) vault().subtitle = sb.value.trim();
    if (ds) vault().desc = ds.value.trim();
  }
  function wizGo(step) {
    wizSaveName();
    state.wiz.step = step;
    renderRail();
    renderWizard();
    var sh = els.wiz.querySelector(".wizard__body"); if (sh) sh.scrollTop = 0;
  }
  function wizNext() {
    var w = state.wiz;
    if (w.step === 1) {
      var nm = els.wiz.querySelector("[data-wiz-name]"), name = nm ? nm.value.trim() : "";
      if (!name) {
        if (window.ztorToast) window.ztorToast.show(L("vault.wiz.name.req"), { tone: "error" });
        if (nm) nm.focus();
        return;
      }
      w.draftName = null;
      if (w.vid) vault().custom = name;
      else {
        var id = "f" + Date.now();
        /* 新庫房不帶任何進庫方法＝無條件，開始後全員可解（D497）；草稿，粉絲看不到（F1／F10，D477）。 */
        V.vaults.unshift({ id: id, icon: "package", status: "draft", custom: name, name: { en: name, zh: name }, note: { en: "", zh: "" }, rules: [], items: [] });
        state.vaultId = id; w.vid = id;
      }
      wizSaveDetails();
      lastReach = null;
      renderRail(); renderMain();
    }
    wizGo(Math.min(wizSteps(), w.step + 1));
  }

  /* 標頭的動作（F10，D477）：改名、分享、發布／重新開始、結束、取消排程、刪除。 */
  function headAct(b) {
    var act = b.getAttribute("data-vault-act"), f = vault();
    var dd = b.closest("details");
    if (dd) dd.removeAttribute("open");
    if (act === "edit-sub" || act === "edit-desc") {
      state.editing = act.slice(5);
      renderHead(f);
      if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.head);
      var ed = els.head.querySelector("[data-vault-edit]");
      if (ed) { ed.focus(); ed.setSelectionRange(ed.value.length, ed.value.length); }
      return;
    }
    if (act === "rename") {
      state.renaming = true;
      renderHead(f);
      if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.head);
    }
    else if (act === "share") openSharePop();
    else if (act === "publish" || act === "relist") openPublish();
    else if (act === "unlist") askUnlist();
    else if (act === "delete") askDeleteVault();
    else if (act === "details") openDetails();
  }

  /* ── 副標題與描述（2026-12-14，B1）：建立流程第 1 步填、之後從 ⋯ 選單改；選填。 ── */
  function openDetails() {
    var f = vault(), m = els.det;
    if (!m) return;
    m.querySelector("[data-det-sub]").value = vaultSub(f);
    m.querySelector("[data-det-desc]").value = vaultDesc(f);
    m.hidden = false; document.body.classList.add("is-modal-open");
    m.querySelector("[data-det-sub]").focus();
  }
  function closeDetails() { if (!els.det) return; els.det.hidden = true; document.body.classList.remove("is-modal-open"); }
  function saveDetails() {
    var f = vault(), m = els.det;
    f.subtitle = m.querySelector("[data-det-sub]").value.trim();
    f.desc = m.querySelector("[data-det-desc]").value.trim();
    closeDetails(); renderMain();
    if (window.ztorToast) window.ztorToast.show(L("vault.det.saved"), { tone: "success" });
  }

  /* ── 封面預覽（B1）：粉絲解開前看到的樣子＝封面模糊＋鎖頭＋名稱與副標題。只有音檔時是音符圖示。 ── */
  function openCoverPreview() {
    var f = vault(), m = els.cpv;
    if (!m) return;
    var cv = V.coverItem(f);
    m.querySelector("[data-cpv-stage]").innerHTML =
      (cv ? '<img src="' + esc(cv.img) + '" alt="">' : '<span class="vault-coverpv__glyph">' + icon("music", "ztor-icon--lg") + "</span>") +
      '<span class="vault-coverpv__lock">' + icon("lock") + "</span>" +
      '<span class="vault-coverpv__cap"><span class="vault-coverpv__name">' + esc(vaultName(f)) + "</span>" +
        (vaultSub(f) ? '<span class="vault-coverpv__sub">' + esc(vaultSub(f)) + "</span>" : "") + "</span>";
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(m);
    m.hidden = false; document.body.classList.add("is-modal-open");
  }
  function closeCoverPreview() { if (!els.cpv) return; els.cpv.hidden = true; document.body.classList.remove("is-modal-open"); }

  /* ── 上鎖狀態（F2 可見性，D477）─────────────────────────────────
     進行中的庫房對所有粉絲可見；進不了庫的粉絲看到「上鎖」，以及要符合哪一種進庫方法
     才進得來。2026-10-23 起不再把整個分頁打模糊蓋上遮罩：上鎖卡排在分頁內容最上面，
     下面的內容照常看得到（每件小標寫「上鎖」），創作者一眼看得到「粉絲那一側缺了什麼」。

     只在檢視身分開著時發生。創作者以自己的身分看，任何庫房都打得開。 */
  function ruleChipsRO(g) {
    return (g.items || []).map(function (r) {
      var l = V.ruleLabel(r);
      var text = r.t === "tier"
        ? '<span class="vault-gate__rule-verb">' + tx("Tier", "分級") + " ≥ </span>" + esc(tierName(r.v))
        : l.solo ? esc(V.t(l.text))
        : '<span class="vault-gate__rule-verb">' + esc(V.t(l.verb)) + " · </span>" + esc(V.t(l.text));
      return '<span class="chip chip--static">' + icon(l.icon) + text + "</span>";
    }).join('<span class="vault-gate__join">＋</span>');
  }
  function renderGate() {
    var f = vault();
    var lz = lens();
    var locked = lz.kind !== "none" && lensLocked(f, lz);

    els.body.classList.toggle("is-gated", locked);
    els.gate.hidden = !locked;
    renderViewAs(f, lz, locked);
    if (!locked) { els.gate.innerHTML = ""; return; }

    var who = lensName(lz);
    var liveKeys = V.keyStats(f).live;   /* 鑰匙（S123）不在版本內時是 0 */

    /* 進庫方法在這裡是唯讀的：粉絲看得到門上寫什麼，但門不是他能改的。一種方法一行
       （「方法 N」＋條件用「＋」串起來），行與行之間寫「或是」。 */
    var gs = (f.rules || []).filter(function (g) { return (g.items || []).length; });
    var rows = gs.map(function (g) {
      var gi = f.rules.indexOf(g);
      return '<div class="vault-gate__way"><span class="vault-gate__wayname">' + esc(L("vault.ac.method", { n: gi + 1 })) + "</span>" +
        '<span class="vault-gate__group">' + ruleChipsRO(g) + "</span></div>";
    }).join('<span class="vault-gate__join vault-gate__join--or">' + esc(L("vault.ac.or")) + "</span>");

    var foot = !gs.length
      ? L(liveKeys ? "vault.gate.nokey" : V.keysOn() ? "vault.gate.none" : "vault.gate.none.nk")
      : liveKeys ? L("vault.gate.keyline") : "";
    var sub = lz.kind === "tier"
      ? L("vault.gate.sub.tier", { tier: who })
      : L("vault.gate.sub.person", { who: who, tier: tierName(lz.fan.tier) });
    var trial = V.isListed(f) ? "" : L(f.status === "draft" ? "vault.vas.trial.draft" : "vault.vas.trial.unlisted");

    els.gate.innerHTML =
      '<div class="vault-gate__panel">' +
        '<div class="vault-gate__head">' +
          '<span class="vault-gate__icon">' + icon("lock") + "</span>" +
          '<div class="vault-gate__titles">' +
            '<h3 class="vault-gate__title">' + esc(L("vault.gate.title")) + "</h3>" +
            '<p class="vault-gate__sub">' + esc(sub) + "</p>" +
          "</div>" +
        "</div>" +
        (gs.length
          ? '<span class="vault-gate__label">' + esc(L("vault.gate.label")) + "</span>" +
            '<div class="vault-gate__rules">' + rows + "</div>"
          : "") +
        (foot ? '<p class="vault-gate__foot">' + esc(foot) + "</p>" : "") +
        (trial ? '<p class="vault-gate__foot">' + esc(trial) + "</p>" : "") +
      "</div>";

    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.gate);
  }

  /* 檢視身分那一列（F6，D477）：分頁內容最上面一條 Info banner（Q159，原 Alert row）。
       分級：這一級裡有幾人打得開（原本在總覽讀數卡底下的那一行，搬上來對三個分頁都有效）
       一位粉絲且進得了：他靠哪種方法或哪把鑰匙進來（可能不只一種）
       草稿／已結束：多一句「粉絲看不到；以下是開始後的樣子」
     上鎖時這一列讓位給上鎖卡（上鎖卡自己講）。 */
  function renderViewAs(f, lz, locked) {
    if (!els.viewAs) return;
    if (lz.kind === "none" && state.viewer !== "person") { els.viewAs.hidden = true; return; }
    if (locked) { els.viewAs.hidden = true; return; }
    var title, desc = [];
    if (state.viewer === "person" && !state.person) {
      title = L("vault.person.pick");
    } else if (lz.kind === "tier") {
      var tier = V.tiers.filter(function (x) { return x.key === lz.tier; })[0];
      title = tier && tier.count ? L("vault.ov.viewer", { tier: esc(tierName(lz.tier)), n: num(V.reachInTierAll(f, lz.tier)), total: num(tier.count) })
        : L("vault.ov.viewer.zero", { tier: esc(tierName(lz.tier)) });   /* D567：這一級 0 人 */
    } else {
      var w = V.fanWays(f, lz.fan.idx);
      title = L("vault.vas.in", { who: esc(lz.fan.name) });
      var by = (w.open ? ['<span class="vault-viewas__way">' + esc(L("vault.vas.open")) + "</span>"] : []).concat(w.methods.map(function (gi) {
        return '<span class="vault-viewas__way">' + esc(L("vault.ac.method", { n: gi + 1 })) + ruleChipsRO(f.rules[gi]) + "</span>";
      }).concat(w.keys.map(function (k) {
        return '<span class="vault-viewas__way">' + icon("key") + esc(L("vault.vas.key", { code: k.code })) + "</span>";
      })).concat(w.kept ? ['<span class="vault-viewas__way">' + icon("history") + esc(L("vault.vas.kept")) + "</span>"] : []));   /* D631 */
      desc.push('<span class="vault-viewas__by">' + esc(L("vault.vas.by")) + "</span>" + by.join(""));
    }
    if (!V.isListed(f) && !(state.viewer === "person" && !state.person)) {
      desc.push(esc(L(f.status === "draft" ? "vault.vas.trial.draft" : "vault.vas.trial.unlisted")));
    }
    els.viewAsTitle.innerHTML = title;
    els.viewAsDesc.innerHTML = desc.map(function (d) { return '<span class="vault-viewas__line">' + d + "</span>"; }).join("");
    els.viewAsDesc.hidden = !desc.length;
    els.viewAs.hidden = false;
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.viewAs);
  }

  /* ── 檢視器那一列 ───────────────────────────────────────────
     檢視中的狀態不另外寫成一句話（2026-07-31 使用者裁示撤掉）：側欄逐列標「打不開」、
     主欄蓋遮罩、下拉自己轉橘，畫面已經把狀態說完了。這裡只開關下拉的上色與離開鈕。 */
  function renderLens() {
    var on = !!state.viewer;
    els.viewerWrap.classList.toggle("is-on", on);
    if (els.lensReset) els.lensReset.hidden = !on;   // #645 主頁拿掉了這顆，彈窗版還有
    /* 指定一位粉絲（F6，D477）：選了這一項才長出搜尋欄；選定的人名留在欄裡，可以再搜換人。 */
    if (els.person) {
      els.person.hidden = state.viewer !== "person";
      if (state.viewer !== "person") closePersonResults();
    }
  }

  /* ── 指定一位粉絲的搜尋（owner-lookup 的版型：輸入框＋下拉候選）────────────
     名單是示範資料（粉絲列表那九位，UIA-298）；比對名稱與 email，選了就整頁換成他的角度。 */
  function closePersonResults() {
    if (!els.personResults) return;
    els.personResults.hidden = true;
    els.personResults.innerHTML = "";
    if (els.personInput) els.personInput.setAttribute("aria-expanded", "false");
  }
  function renderPersonResults() {
    var q = els.personInput.value.trim().toLowerCase();
    var list = V.fans.filter(function (d) {
      return !q || d.name.toLowerCase().indexOf(q) >= 0 || d.handle.toLowerCase().indexOf(q) >= 0;
    });
    els.personResults.innerHTML = list.length
      ? list.map(function (d) {
          var on = state.person && state.person.id === d.id;
          return '<button type="button" class="owner-lookup__result" role="option" aria-selected="' + !!on + '" data-person="' + d.id + '">' +
            '<span class="owner-lookup__avatar">' + esc(d.name.slice(0, 1)) + "</span>" +
            '<span class="owner-lookup__copy"><span class="owner-lookup__name">' + esc(d.name) + "</span>" +
            '<span class="owner-lookup__meta">' + esc(tierName(d.tier)) + " · " + esc(d.handle) + "</span></span></button>";
        }).join("")
      : '<div class="owner-lookup__result owner-lookup__result--empty" role="status">' + esc(L("vault.person.empty")) + "</div>";
    els.personResults.hidden = false;
    els.personInput.setAttribute("aria-expanded", "true");
  }
  function pickPerson(id) {
    state.person = V.fanById(id);
    if (els.personInput && state.person) els.personInput.value = state.person.name;
    closePersonResults();
    lastReach = null;
    renderLens(); renderRail(); renderGate(); renderMain();
  }

  /* 2026-09-01 撤除（墓碑）：`bindStuckWatch()`——它負責在「誰進得來」吸頂時掛上
     `is-stuck`，好讓 CSS 補上下兩道縫。使用者裁示那張卡不吸頂了（釘住會蓋掉下一張卡
     的標題），CSS 的 sticky 與補縫虛擬元素同一輪退場，這支觀察器因此沒有對象。 */

  function render() {
    renderLens(); renderRail(); renderWall();
    if (renderNone()) return;
    renderMain(); renderGate();
  }

  /* ── 開始與結束（F10，D638、D650）─────────────────────────────
     新增庫房第 4 步與頁首的「開始與結束設定」彈窗用同一份欄位（timingHtml），資料放在 tm：
       mode  none 先不開始（已結束時＝維持已結束）｜now 立即開始｜schedule 定時開始｜live 進行中，只能改結束時間
       start／end  datetime-local 字串；endOn 定時結束開關；auto＝因為沒有內容才自動選成 none
     沒有內容（商品獎勵也算內容）時只能先不開始。沒有路進來、無條件只提醒、不擋。
     保留的結束時間已過：一打開就亮錯，改好或關掉才能開始；選維持已結束時不擋。
     S165 不在版本內（release2.4）時彈窗只有一句話，確認就立即開始。 */
  var pub = { tm: null };
  function newTiming(f) {
    var sched = V.isScheduled(f);
    return { mode: V.isListed(f) ? "live" : sched ? "schedule" : "now", start: sched ? f.startAt : "", end: f.endAt || "", endOn: !!f.endAt, auto: false };
  }
  function syncTiming(f, tm) {
    var empty = V.publishCheck(f, rewardKeys(f).length).empty;
    if (tm.mode === "live") return tm;
    /* 已排定之後內容被刪光：照樣停在定時開始，讓創作者看得到原本的時間，由提醒說明（D641） */
    if (empty && tm.mode !== "none" && !V.isScheduled(f)) { tm.mode = "none"; tm.auto = true; }
    else if (!empty && tm.auto) { tm.mode = "now"; tm.auto = false; }
    return tm;
  }
  function timingHtml(f, tm, wiz) {
    var empty = V.publishCheck(f, rewardKeys(f).length).empty, ended = f.status === "unlisted", pre = wiz ? "vault-wiz" : "vault-pub";
    function opt(mode, title, sub) {
      var off = empty && mode !== "none" && tm.mode !== mode;
      return '<button class="segmented__btn" type="button" role="radio" data-tm-mode="' + mode + '"' + (off ? " disabled" : "") + '><span class="radio-card__text"><span class="radio-card__title">' + esc(L(title)) +
        '</span><span class="radio-card__sub">' + esc(L(off ? "vault.start.need" : sub)) + "</span></span></button>";
    }
    function field(kind) {
      var id = pre + "-" + kind;
      return '<div class="field" data-tm-field="' + kind + '"><label class="field__label" for="' + id + '">' + esc(L("vault.times." + kind)) + ' <span class="field__req">*</span></label>' +
        '<input class="input" type="datetime-local" id="' + id + '" data-tm-in="' + kind + '" value="' + esc(tm[kind] || "") + '">' +
        '<p class="field__error" data-tm-err="' + kind + '" hidden></p><p class="field__hint">' + esc(L("vault.times.tz")) + "</p></div>";
    }
    return '<div class="lctl" data-tm>' +
      (tm.mode === "live" ? "" :
        '<div class="segmented radio-cards radio-cards--3" role="radiogroup" aria-label="' + esc(L("vault.start.when")) + '">' +
          (ended ? opt("none", "vault.start.stay", "vault.start.stay.sub") : opt("none", "vault.start.none", "vault.start.none.sub")) +
          opt("now", "vault.pub.now", "vault.pub.now.sub") + opt("schedule", "vault.pub.sched", "vault.pub.sched.sub") + "</div>") +
      '<div class="control-group control-group--plain lctl__derived">' +
        (tm.mode === "live"
          ? '<div class="lctl__row"><div class="lctl__titles"><span class="lctl__title">' + esc(L("vault.times.start")) + '</span><p class="lctl__hint">' + esc(L("vault.start.locked")) + "</p></div></div>"
          : field("start")) +
        '<div class="lctl__rule lctl__rule--group" data-tm-rule></div>' +
        '<div class="lctl__row"><div class="lctl__head"><div class="lctl__titles"><span class="lctl__title" id="' + pre + '-endt">' + esc(L("vault.end.sched")) + '</span><p class="lctl__hint">' + esc(L("vault.end.sched.sub")) + "</p></div>" +
          '<div class="switch lctl__control" role="switch" tabindex="0" aria-labelledby="' + pre + '-endt" data-tm-endsw></div></div>' +
          '<div class="lctl__sched" data-tm-endwrap>' + field("end") + alertRow("warning", "alert-triangle", L("vault.times.endwarn"), "") + "</div></div>" +
      "</div></div>";
  }
  function mountTiming(root, tm, show) {
    if (window.ZtorDateInput && window.ZtorDateInput.mount) window.ZtorDateInput.mount(root);
    paintTiming(root, tm, !!show);
  }
  /* 錯誤：開始要填且晚於現在；開了定時結束就要填，且晚於開始（立即開始＝晚於現在）。
     先不開始時，沒動過的舊結束時間不擋——庫房還沒要開始，改不改都不影響粉絲。 */
  function timingErrors(f, tm) {
    var er = timeErrors(tm.start, tm.endOn ? tm.end : "", tm.mode === "schedule");
    if (tm.endOn && !tm.end) er.end = "vault.times.err.end.req";
    else if (tm.mode === "none" && tm.end === f.endAt) er.end = null;
    return er;
  }
  function paintTiming(root, tm, show) {
    var q = function (s) { return root.querySelector(s); };
    root.querySelectorAll("[data-tm-mode]").forEach(function (b) {
      var on = b.getAttribute("data-tm-mode") === tm.mode;
      b.classList.toggle("segmented__btn--active", on);
      b.setAttribute("aria-checked", String(on));
    });
    var sf = q('[data-tm-field="start"]'), sw = q("[data-tm-endsw]"), er = timingErrors(vault(), tm);
    if (sf) sf.hidden = tm.mode !== "schedule";
    q("[data-tm-rule]").hidden = !!sf && sf.hidden;
    sw.classList.toggle("switch--on", tm.endOn);
    sw.setAttribute("aria-checked", String(tm.endOn));
    q("[data-tm-endwrap]").hidden = !tm.endOn;
    if (sf) paintErr(q('[data-tm-err="start"]'), q('[data-tm-in="start"]'), er.start, show);
    paintErr(q('[data-tm-err="end"]'), q('[data-tm-in="end"]'), er.end, show);
    return !er.start && !er.end;
  }
  /* 確認鈕的字跟著選擇走（D650） */
  function timingOk(f, tm, wiz) {
    if (tm.mode === "live") return "vault.times.save";
    if (tm.mode === "none") return wiz ? "vault.start.savedraft" : "vault.times.save";
    if (tm.mode === "schedule") return V.isScheduled(f) ? "vault.times.save" : "vault.pub.sched";
    return "vault.pub.now";
  }
  function timingCtx(root) { return root.closest("[data-vault-pub]") ? { tm: pub.tm, ok: els.pubOk.querySelector("span"), wiz: false } : { tm: state.wiz && state.wiz.tm, ok: els.wiz.querySelector('[data-wiz="finish"]'), wiz: true }; }
  function changeTiming(root, fn) {
    var c = timingCtx(root);
    if (!c.tm) return;
    fn(c.tm);
    paintTiming(root, c.tm, false);
    if (c.ok) c.ok.textContent = L(timingOk(vault(), c.tm, c.wiz));
    if (!c.wiz) paintPubChecks();
  }
  function confirmTiming(wiz) {
    var f = vault(), tm = wiz ? state.wiz.tm : pub.tm, root = (wiz ? els.wiz : els.pub).querySelector("[data-tm]");
    if (!paintTiming(root, tm, true)) {
      var bad = Array.prototype.filter.call(root.querySelectorAll("[data-tm-err]"), function (e) { return !e.hidden; })[0];
      var inp = bad && bad.parentNode.querySelector(".date-input input, input");
      if (inp) { inp.focus({ preventScroll: true }); bad.parentNode.scrollIntoView({ block: "center" }); }   /* 底列會蓋住貼底的欄位 */
      return;
    }
    var end = tm.endOn ? tm.end : null, was = V.isScheduled(f), msg;
    /* 沒有內容不能開始；已排定的只改時間不擋，到時沒有內容就不開始（D641） */
    if (V.publishCheck(f, rewardKeys(f).length).empty && (tm.mode === "now" || (tm.mode === "schedule" && !was))) return;
    if (tm.mode === "live") { f.endAt = end; msg = L("vault.times.saved"); }
    else if (tm.mode === "none") { V.cancelSchedule(f); f.endAt = end; msg = L(wiz ? "vault.wiz.toast.draft" : was ? "vault.toast.cancelled" : "vault.times.saved"); }
    else {
      V.publish(f, { startAt: tm.mode === "schedule" ? tm.start : null, endAt: end });
      msg = tm.mode === "schedule" ? L("vault.toast.scheduled", { t: fmtWhen(tm.start) }) : L("vault.toast.listed", { n: vaultName(f) });
    }
    if (wiz) closeWizard(true); else closePublish();
    lastReach = null;
    render();
    if (window.ztorToast) window.ztorToast.show(msg, { tone: "success" });
  }
  /* 第 4 步最上面的開始前檢查：內容幾件、誰能解鎖，各附回到那一步的入口；提醒接在下面。 */
  function startCheckHtml(f) {
    var np = rewardKeys(f).length, mix = V.counts(f), chk = V.publishCheck(f, np), nRules = V.ruleCount(f);
    var who = chk.open ? L("vault.start.who.all", { n: num(V.totalFans) }) : chk.noWay ? L("vault.start.who.none") : L(nRules ? "vault.start.who.n" : "vault.start.who.key", { n: num(V.reachAll(f)) });
    function row(name, val, step, act) {
      return '<div class="review-row__item"><div class="review-row__head"><span class="review-row__name">' + esc(name) + '</span><a class="review-row__action" href="#" data-wiz-go="' + step + '">' + esc(L(act)) + "</a></div>" +
        '<div class="review-row__value">' + esc(val) + "</div></div>";
    }
    return '<div class="review-row">' +
      row(L("vault.wiz.s2"), chk.empty ? L("vault.mix.none") : L(np ? "vault.mix.p" : "vault.mix", { i: mix.image, c: mix.clip, a: mix.audio, p: np }), 2, chk.empty ? "vault.start.goitems" : "vault.start.edit") +
      row(L("vault.wiz.s3"), who, 3, "vault.start.edit") + "</div>" + checkAlerts({ noWay: chk.noWay, open: chk.open });   /* 沒有內容由第一列與三選一的說明講，不再重複提醒 */
  }
  function checkAlerts(chk) {
    return (chk.empty ? alertRow("warning", "alert-triangle", L("vault.pub.check.empty.t"), L("vault.pub.check.empty.d")) : "") +
      (chk.noWay ? alertRow("warning", "alert-triangle", L("vault.pub.check.noway.t"), L(V.keysOn() ? "vault.pub.check.noway.d" : "vault.pub.check.noway.d.nk")) : "") +
      /* 無條件（D497 推導）：提醒「開始後所有粉絲都能解鎖」，只提醒、不擋。 */
      (chk.open ? alertRow("warning", "users", L("vault.pub.check.open.t"), L("vault.pub.check.open.d")) : "");
  }
  function openPublish() {
    if (!els.pub) return;
    var f = vault(), timed = V.timesOn();
    els.pubTitle.textContent = L(timed ? "vault.act.settings" : f.status === "unlisted" ? "vault.pub.title.relist" : "vault.pub.title", { n: vaultName(f) });
    els.pub.querySelector(".payout-dialog").classList.toggle("payout-dialog--narrow", !timed);   /* 填寫送出用預設寬，只剩一句確認時用窄版（Q142） */
    pub.tm = timed ? syncTiming(f, newTiming(f)) : null;
    els.pubTiming.innerHTML = timed ? timingHtml(f, pub.tm, false) : "";
    paintPubChecks();
    els.pubOk.querySelector("span").textContent = L(timed ? timingOk(f, pub.tm, false) : f.status === "unlisted" ? "vault.act.relist" : "vault.act.publish");
    if (timed) mountTiming(els.pubTiming.firstChild, pub.tm, V.endPassed(f));
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.pub);
    if (window.ztorDevState && window.ztorDevState.regate) window.ztorDevState.regate();
    els.pub.hidden = false;
    document.body.classList.add("is-modal-open");
    lastFocus = document.activeElement;
    if (els.pubOk) els.pubOk.focus();
  }
  /* 彈窗裡的提醒：進行中只改結束時間、或選了先不開始時，除了沒有內容以外不提醒 */
  function paintPubChecks() {
    var f = vault(), tm = pub.tm, chk = V.publishCheck(f, rewardKeys(f).length);
    if (tm && tm.mode === "live") chk = {};
    else if (tm && tm.mode === "none") chk = { empty: chk.empty };
    els.pubChecks.innerHTML = checkAlerts(chk);
    els.pubChecks.hidden = !els.pubChecks.innerHTML;
    els.pubOk.disabled = !tm && !!chk.empty;
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.pubChecks);
  }
  function closePublish() {
    if (!els.pub || els.pub.hidden) return;
    els.pub.hidden = true;
    document.body.classList.remove("is-modal-open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }
  function alertRow(tone, iconName, title, desc) {
    return '<div class="alert alert--row alert--' + tone + '">' +
      '<span class="alert__icon">' + icon(iconName) + "</span>" +
      '<div class="alert__body"><div class="alert__title">' + esc(title) + "</div>" +
        (desc ? '<div class="alert__desc">' + esc(desc) + "</div>" : "") + "</div></div>";
  }
  function paintErr(err, input, key, show) {
    var on = !!key && (show || !err.hidden);
    err.hidden = !on;
    if (on) err.textContent = L(key);
    input.setAttribute("aria-invalid", on ? "true" : "false");
  }
  /* 開始要晚於現在，結束要晚於開始（立即開始＝晚於現在）。needStart＝開始時間必填。回 { start, end } 錯誤鍵 */
  function timeErrors(startVal, endVal, needStart) {
    var now = Date.now(), s = V.toMs(startVal), z = V.toMs(endVal);
    return {
      start: !needStart ? null : s == null ? "vault.times.err.start.req" : s <= now ? "vault.times.err.past" : null,
      end: z == null ? null : needStart && s != null && z <= s ? "vault.times.err.order" : z <= now ? "vault.times.err.past" : null
    };
  }
  function confirmPublish() {
    if (V.timesOn()) { confirmTiming(false); return; }
    var f = vault();
    if (V.publishCheck(f, rewardKeys(f).length).empty) return;
    V.publish(f, null);
    closePublish();
    if (state.wiz) closeWizard(true);
    lastReach = null;
    render();
    if (window.ztorToast) window.ztorToast.show(L("vault.toast.listed", { n: vaultName(f) }), { tone: "success" });
  }

  /* ── 確認視窗：結束、刪除、進行中要先結束（canonical 對話框殼，Pattern 5.1.11）──────
     刪除照破壞性確認的四段：動到哪一座 → 會發生什麼（幾位粉絲失去內容、鑰匙一併失效）→ 不可復原。
     結束後可以重新開始，但粉絲會看不到，所以先問一次；結束時間保留但暫停（D638）。
     第 2 批（2026-12-29）同一個殼也裝「開始與結束時間」（填寫送出）與「加入商品獎勵」（挑選）：
       o.validate()＝按確認時先問，回 false 就不關（欄位錯誤留在彈窗裡）；o.onOpen(body)＝畫完之後掛欄位行為；o.okDisabled＝確認鈕先停用。 */
  var confirmOk = null, confirmCheck = null;
  function openConfirm(o) {
    if (!els.cf) { if (o.onOk) o.onOk(); return; }
    els.cfTitle.textContent = o.title;
    els.cfBody.innerHTML = o.body;
    els.cfOk.className = "btn " + (o.danger ? "btn--destructive" : o.quiet ? "btn--outline" : "btn--primary");
    els.cfOk.querySelector("span").textContent = o.ok;
    els.cfCancel.hidden = !!o.noCancel;
    /* 寬度跟著彈窗類型走（STYLE-DECISIONS Q142）：確認類用窄版；「看細節」（查看／播放人數）用預設寬 */
    var dlg = els.cf.querySelector(".payout-dialog");
    if (dlg) dlg.classList.toggle("payout-dialog--narrow", !o.wide);
    confirmOk = o.onOk || null;
    confirmCheck = o.validate || null;
    els.cfOk.disabled = !!o.okDisabled;
    els.cf.hidden = false;
    document.body.classList.add("is-modal-open");
    lastFocus = document.activeElement;
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.cf);
    if (o.onOpen) o.onOpen(els.cfBody);
    var first = o.focus && els.cfBody.querySelector(o.focus);
    (first || (o.noCancel ? els.cfOk : els.cfCancel)).focus();
  }
  function closeConfirm() {
    if (!els.cf || els.cf.hidden) return;
    els.cf.hidden = true;
    confirmOk = null; confirmCheck = null;
    document.body.classList.remove("is-modal-open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }
  function listHtml(items) {
    return '<ul class="vault-confirm__list">' + items.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul>";
  }
  function askUnlist() {
    var f = vault();
    openConfirm({
      title: L("vault.unlist.title", { n: vaultName(f) }),
      /* 設了結束時間時說明會保留並暫停（D638）；庫房裡有商品獎勵時另列一條（F10 結束前確認，D630）。 */
      body: listHtml([esc(L("vault.unlist.li1"))].concat(rewardKeys(f).length ? [esc(L("vault.unlist.li.reward"))] : []).concat(V.timesOn() && f.endAt ? [esc(L("vault.unlist.li2"))] : []).concat([esc(L("vault.unlist.li3"))])),
      ok: L("vault.act.unlist"),
      onOk: function () {
        V.unlist(f);
        lastReach = null; render();
        if (window.ztorToast) window.ztorToast.show(L("vault.toast.unlisted"), { tone: "neutral" });
      }
    });
  }
  function askDeleteVault() {
    var f = vault();
    if (V.isListed(f)) {
      openConfirm({ title: L("vault.del.listed.title"), body: '<p class="vault-confirm__p">' + esc(L("vault.del.listed.body")) + "</p>",
        ok: L("vault.del.listed.ok"), noCancel: true });
      return;
    }
    var imp = V.deleteImpact(f);
    openConfirm({
      title: L("vault.del.title", { n: vaultName(f) }),
      /* 從沒開始過的草稿沒有人解開過，刪除不會讓任何人失去內容（N＝0）：不寫「N 位粉絲失去」那一條，
         只留鑰匙一併失效與不可復原。已結束照原口徑（重新開始後看得到至少一件的人數）。 */
      body: listHtml((f.status === "draft" ? [] : [
          L(imp.fans === 1 ? "vault.del.fans.one" : "vault.del.fans", { n: num(imp.fans) }) +
            '<span class="vault-confirm__sub">' + esc(L("vault.del.fans.note")) +
            /* D565：任務沒有逐人資料的件不算進 N，有的話同一行補一句件數 */
            (imp.pending ? (isZh() ? "" : " ") + esc(L(imp.pending === 1 ? "vault.ov.unlock.pending.one" : "vault.ov.unlock.pending", { n: num(imp.pending) })) : "") + "</span>"
        ]).concat(V.keysOn() ? [
          esc(imp.keys ? L(imp.keys === 1 ? "vault.del.keys.one" : "vault.del.keys", { n: num(imp.keys) }) : L("vault.del.keys.none"))
        ] : [])  /* 鑰匙（S123）不在版本內：不列「鑰匙一併失效」 */
        .concat(rewardKeys(f).length ? [esc(L("vault.del.reward"))] : [])) +   /* D630：商品本身不刪、仍是鎖定商品 */
        alertRow("error", "alert-triangle", L("vault.del.irrev"), ""),
      ok: L("vault.act.delete"), danger: true,
      onOk: function () {
        var name = vaultName(f);
        V.removeVault(f.id);
        if (US()) US().removeVault(f.id);   /* 商品獎勵一併失效，商品頁不再列出這座庫房（需求 四.4） */
        if (V.vaults.length) state.vaultId = V.vaults[0].id;
        lastReach = null; render();
        if (window.ztorToast) window.ztorToast.show(L("vault.toast.deleted", { n: name }), { tone: "neutral" });
      }
    });
  }
  /* ── 商品獎勵：加入（5.1.8 第 5 類挑選；清單只有一欄勾選，用預設寬）──────────────────────
     清單只列這位創作者的鎖定商品（一般商品、組合包、門票；草稿、已封存、已刪除不列，UnlockUI.lockedCatalog）。
     已在本庫房的、已用在本庫房「購買過」條件的照樣列出但不能選，寫原因（D630；需求 二.6）。
     隱藏的門票標「門票已隱藏，粉絲無法單買」（D630 使用者裁決）。沒有可選商品時說明要先到商品頁設了限庫房解鎖購買。 */
  function rewardKindText(d) { return L("vault.reward.kind." + d.kind); }
  function openRewardPicker() {
    var f = vault();
    var all = window.UnlockUI ? window.UnlockUI.lockedCatalog() : [];
    if (!all.length) {
      openConfirm({
        title: L("vault.reward.pick.title"),
        body: '<p class="vault-confirm__p"><b>' + esc(L("vault.reward.pick.empty.t")) + "</b></p>" +
          '<p class="vault-confirm__p">' + esc(L("vault.reward.pick.empty.d")) + "</p>",
        ok: L("vault.reward.pick.empty.go"),
        onOk: function () { location.href = "e-shop.html"; }
      });
      return;
    }
    var have = {}, bought = boughtKeysIn(f);
    rewardKeys(f).forEach(function (k) { have[k] = 1; });
    var rows = all.map(function (d) {
      var why = have[d.key] ? "vault.reward.pick.in" : Object.keys(bought).some(function (bk) { return sameBought(bk, d.key); }) ? "vault.reward.pick.bought" : "";
      return '<label class="data-list__row' + (why ? " data-list__row--disabled" : "") + '" data-rp-row data-rp-name="' + esc(d.name.toLowerCase()) + '">' +
        '<div class="data-list__row-main">' +
          '<span class="zcheck__control"><input class="zcheck__input" type="checkbox" data-rp-key="' + esc(d.key) + '"' + (why ? " disabled" : "") + '><span class="zcheck__box"></span></span>' +
          (d.img ? '<img class="data-list__thumb" src="' + esc(d.img) + '" alt="" loading="lazy">' : '<span class="data-list__icon data-list__icon--sm">' + icon(REWARD_KIND[d.kind]) + "</span>") +
          '<div class="data-list__body"><div class="data-list__title">' + esc(d.name) + "</div>" +
            '<div class="data-list__meta">' + esc(rewardKindText(d)) + " · " + esc(d.price) + (why ? " · " + esc(L(why)) : "") + "</div>" +
            (d.hidden ? '<span class="vault-cond__warn">' + icon("eye-off", "ztor-icon--xs") + "<span>" + esc(L(d.kind === "ticket" ? "vault.reward.hidden" : "vault.reward.hidden.link")) + "</span></span>" : "") +
          "</div></div>" +
        '<div class="data-list__end"><span class="badge badge--' + d.tone + '">' + esc(L("shop.status." + d.status)) + "</span></div></label>";
    }).join("");
    openConfirm({
      title: L("vault.reward.pick.title"),
      wide: true,
      body: '<div class="picker">' +
          '<div class="picker__search"><input class="picker__search-input" type="search" data-rp-search placeholder="' + esc(L("vault.reward.pick.search")) + '" aria-label="' + esc(L("vault.reward.pick.search")) + '"></div>' +
          '<div class="picker__list"><div class="data-list">' + rows + "</div>" +
            '<div class="empty-card" data-rp-none hidden><p class="empty-card__title">' + esc(L("vault.reward.pick.none")) + "</p>" +
              '<div class="empty-card__actions"><button type="button" class="btn btn--outline btn--sm" data-rp-clear>' + esc(L("vault.reward.pick.clear")) + "</button></div></div>" +
          "</div></div>",
      ok: L("vault.reward.pick.ok", { n: 0 }),
      okDisabled: true,
      focus: "[data-rp-search]",
      onOk: function () {
        var keys = [].map.call(els.cfBody.querySelectorAll("[data-rp-key]:checked"), function (c) { return c.getAttribute("data-rp-key"); });
        keys.forEach(function (k) { US().addReward(f.id, k); });
        lastReach = null; render();
        if (window.ztorToast) window.ztorToast.show(L(keys.length === 1 ? "vault.reward.added.one" : "vault.reward.added", { n: num(keys.length) }), { tone: "success" });
      }
    });
  }
  function paintPicker() {
    var b = els.cfBody, n = b.querySelectorAll("[data-rp-key]:checked").length;
    els.cfOk.disabled = !n;
    els.cfOk.querySelector("span").textContent = L("vault.reward.pick.ok", { n: n });
    var q = (b.querySelector("[data-rp-search]").value || "").trim().toLowerCase(), any = false;
    b.querySelectorAll("[data-rp-row]").forEach(function (r) {
      var hit = !q || r.getAttribute("data-rp-name").indexOf(q) >= 0;
      r.hidden = !hit;
      if (hit) any = true;
    });
    b.querySelector("[data-rp-none]").hidden = any;
  }

  /* ── 商品獎勵：唯讀細節＋移出（沿用單件設定抽屜；5.1.8 第 6 類「看細節」，動作放頁尾）──────────
     名稱、圖片、價格與庫存取自商城，這裡不改；不設任務、不標大彩蛋、不當封面、沒有預覽與重新命名（F5）。 */
  function rewardSheetHtml(d) {
    return '<div class="data-list"><div class="data-list__row"><div class="data-list__row-main">' +
        (d.img ? '<img class="data-list__thumb data-list__thumb--lg" src="' + esc(d.img) + '" alt="">' : '<span class="data-list__icon">' + icon(REWARD_KIND[d.kind]) + "</span>") +
        '<div class="data-list__body"><div class="data-list__title">' + esc(d.name) + '</div><div class="data-list__meta">' + esc(rewardKindText(d)) + "</div></div></div></div></div>" +
      (d.hidden ? alertRow("warning", "eye-off", L(d.kind === "ticket" ? "vault.reward.hidden" : "vault.reward.hidden.link"), "") : "") +
      '<p class="vault-item__online">' + icon("info") + "<span>" + esc(L("vault.reward.sheet.note")) + "</span></p>" +
      '<dl class="vault-item__facts">' +
        "<dt>" + esc(L("vault.col.kind")) + "</dt><dd>" + esc(rewardKindText(d)) + "</dd>" +
        "<dt>" + esc(L("vault.reward.price")) + "</dt><dd>" + esc(d.price) + "</dd>" +
        "<dt>" + esc(L("vault.reward.status")) + '</dt><dd><span class="badge badge--' + d.tone + '">' + esc(L("shop.status." + d.status)) + "</span></dd>" +
      "</dl>" +
      '<a class="btn btn--outline btn--sm" href="' + esc(d.href) + '">' + icon("external-link") + "<span>" + esc(L("vault.reward.sheet.go")) + "</span></a>";
  }
  function sheetMode(reward) {
    var t = els.itemSheet.querySelector(".drawer__title");
    var k = reward ? "vault.reward.sheet.title" : "vault.item.title";
    if (t) { t.setAttribute("data-i18n", k); t.textContent = L(k); }
    var del = els.itemSheet.querySelector("[data-item-sheet-delete]"), rm = els.itemSheet.querySelector("[data-reward-remove]");
    if (del) del.hidden = !!reward;
    if (rm) rm.hidden = !reward;
  }
  function openReward(key) {
    var d = window.UnlockUI && window.UnlockUI.describe(key);
    if (!d) return;
    stopPreview();
    state.itemId = null;
    state.rewardKey = key;
    sheetMode(true);
    els.itemBody.innerHTML = rewardSheetHtml(d);
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.itemSheet);
    els.itemSheet.classList.add("is-open");
    els.itemSheet.setAttribute("aria-hidden", "false");
    var rm = els.itemSheet.querySelector("[data-reward-remove]");
    if (rm) rm.focus();
  }
  /* 移出前確認（需求 八.2–八.3）：n＝F3 總觸及；草稿從沒開始過，不寫人數那一句。 */
  function askRemoveReward(key) {
    var f = vault(), d = window.UnlockUI.describe(key);
    if (!d) return;
    var n = V.reachAll(f);
    var bodyKey = f.status === "draft" ? "vault.reward.rm.body.draft" : n === 1 ? "vault.reward.rm.body.one" : "vault.reward.rm.body";
    /* 跟抽屜裡刪除單件同一支共用確認（ztorDialog，疊在抽屜上面）；移出可以再加回來，不用紅色按鈕 */
    window.ztorDialog.confirm({
      title: L("vault.reward.rm.title", { p: d.name, v: vaultName(f) }),
      body: L(bodyKey, { n: num(n) }),
      okLabel: L("vault.reward.remove")
    }).then(function (ok) {
        if (!ok) return;
        US().removeReward(f.id, key);
        closeItem();
        lastReach = null; render();
        if (window.ztorToast) window.ztorToast.show(L("vault.reward.removed", { p: d.name }), { tone: "neutral" });
    });
  }

  /* ── 分享抽屜：發鑰匙 ───────────────────────────────────────
     一把鑰匙就是一條加密連結。兩個意圖共用同一個物件，只差 uses 的預設值
     與收尾動作（使用者裁示 2026-07-29）：
       送給一位粉絲 → uses 1，收尾是「複製連結」
       做成 NFC 商品 → uses N，收尾是「到 E-Shop 建立商品」

     鑰匙是持有者憑證：連結落到誰手上，誰就能用掉一次。所以 uses 是上限、
     撤銷是煞車，這兩件事必須寫在畫面上，不能只寫在文件裡。 */
  var share = { intent: "gift", created: null };

  function shareHtml(f) {
    var isGift = share.intent === "gift";

    var out = '<div class="vshare">';

    /* — 意圖 — */
    out += '<div class="vshare__section">' +
      '<div class="vshare__label">' + icon("plus") + tx("New key", "發一把新鑰匙") + "</div>" +
      '<div class="vshare__intent">' +
        '<button type="button" class="vshare__opt' + (isGift ? " vshare__opt--active" : "") + '" data-intent="gift">' +
          '<span class="vshare__opt-icon">' + icon("gift") + "</span>" +
          '<span class="vshare__opt-title">' + tx("Send to one fan", "送給一位粉絲") + "</span>" +
          '<span class="vshare__opt-sub">' + tx("Single use. The first fan to open it keeps the access.", "一次性。第一個打開的人就拿到權限。") + "</span>" +
        "</button>" +
        '<button type="button" class="vshare__opt' + (!isGift ? " vshare__opt--active" : "") + '" data-intent="nfc">' +
          '<span class="vshare__opt-icon">' + icon("scan") + "</span>" +
          '<span class="vshare__opt-title">' + tx("Make an NFC product", "做成 NFC 商品") + "</span>" +
          '<span class="vshare__opt-sub">' + tx("A batch of uses, written into a keychain or a piece of furniture.", "一批可用次數，寫進鑰匙圈或家具裡。") + "</span>" +
        "</button>" +
      "</div>";

    /* — 表單 — */
    out += '<div class="field"><label class="field__label" for="vshare-name">' +
      tx("What is this key for?", "這把鑰匙是做什麼用的？") + "</label>" +
      '<input class="input" id="vshare-name" type="text" placeholder="' +
      esc(isGift ? tx("e.g. for the fan who mailed the tape", "例：給那位寄卡帶來的粉絲")
                 : tx("e.g. NFC keychain · east-coast tour", "例：NFC 鑰匙圈 · 東岸巡迴")) + '"></div>';

    if (!isGift) {
      out += '<div class="field"><label class="field__label" for="vshare-uses">' +
        tx("How many products in this run?", "這一批要做幾件商品？") + "</label>" +
        /* D565：可用次數限 1 以上的整數；0、負數、小數、空白擋下不建立（做法同粉絲詳情調整點數，D563）。
           上限交產品定〔產品待確認〕，不在輸入框寫死 max。 */
        '<input class="input" id="vshare-uses" type="number" inputmode="numeric" min="1" step="1" value="500" aria-describedby="vshare-uses-err">' +
        '<span class="field__hint">' + tx("One product = one use. Unclaimed uses are stock, not people — they never count toward who gets in.",
                                          "一件商品＝一次。未領取的次數是庫存、不是人，永遠不會被算進「誰進得來」。") + "</span>" +
        '<p class="field__error" id="vshare-uses-err" hidden>' + esc(L("vault.share.uses.err")) + "</p></div>";
    }

    out += '<button class="btn btn--primary" type="button" data-vshare-create>' + icon("key") +
      (isGift ? tx("Create the key", "產生鑰匙") : tx("Create the batch", "產生這一批")) + "</button>";

    /* — 剛產生的那一把：連結 ＋ 收尾動作 — */
    if (share.created) {
      var k = share.created;
      /* 系統值收成 .linkf（2026-11-09，輸入欄位普查 3.6）：原 .vshare__link／.vshare__copy 退場，
         複製與「已複製」回饋交給 js/link-field.js（data-linkf 契約）。 */
      out += '<div class="linkf" data-linkf><div class="linkf__row">' +
        '<input class="input linkf__input" type="text" readonly value="' + esc(V.keyUrl(k.code)) + '" ' +
        'aria-label="' + esc(tx("Key link", "鑰匙連結")) + '" data-vshare-url>' +
        '<button class="btn btn--outline btn--sm linkf__act linkf__act--copy" type="button" data-linkf-copy>' +
          icon("copy") + '<span>' + tx("Copy", "複製") + "</span></button>" +
      "</div></div>";
      if (k.product || share.intent === "nfc") {
        out += '<a class="btn btn--outline" href="create-product.html?vaultkey=' + encodeURIComponent(k.code) +
          "&vault=" + encodeURIComponent(f.id) + '">' + icon("shopping-bag") +
          tx("Create the product in E-Shop", "到 E-Shop 建立這件商品") + "</a>";
      }
      out += '<p class="vshare__hint">' + esc(k.code) + " · " +
        tx("Anyone holding this link can use one of its " + num(k.uses) + " uses. Revoke it below if it leaks.",
           "拿到這條連結的人都能用掉 " + num(k.uses) + " 次裡的一次。外流的話，在下面撤銷它。") + "</p>";
    }
    out += "</div>";

    /* #632（2026-12-18）：抽屜裡的「已發出的鑰匙」清單拿掉——跟存取權限分頁的鑰匙清單重複（代碼、用途、已領／可用、狀態、複製、撤銷都在頁面上），抽屜只留發鑰匙。 */

    /* — 開始前不能領鑰匙（F4，D477）：草稿或已結束時，抽屜裡也講一次 — */
    if (f.status && !V.isListed(f)) {
      out += '<div class="info-banner" data-feat="S123">' + icon("clock", "info-banner__icon") + "<span>" + esc(L("vault.ac.keys.off")) + "</span></div>";
    }

    /* — 這個機制的規則，寫在畫面上 — */
    out += '<div class="info-banner">' + icon("info", "info-banner__icon") + "<span>" +
      tx("A key is a bearer link: whoever holds it can use one of its uses, and access binds to that fan's account once used. A key only gets a fan into the vault — each item's task still applies. Revoking a key removes access from everyone who claimed it — the fan count drops immediately.",
         "鑰匙是持有者憑證：拿到連結的人就能用掉其中一次，用掉之後權限綁定在那位粉絲的帳號上。鑰匙只管進庫，進庫之後每件內容的任務照常要完成。撤銷一把鑰匙，所有靠它進來的人會立刻失去權限——粉絲人數會當場往下掉。") +
      "</span></div>";

    out += "</div>";
    return out;
  }

  function renderShare() {
    var f = vault();
    els.drawerBody.innerHTML = shareHtml(f);
    els.drawerTitle.textContent = tx("Share access · ", "分享權限 · ") + vaultName(f);
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.drawerBody);
    requestAnimationFrame(function () {
      els.drawerBody.querySelectorAll(".vkey__fill").forEach(function (el) {
        el.style.transform = "scaleX(" + parseFloat(el.getAttribute("data-fill")) + ")";
      });
    });
  }

  /* 抽屜只負責發一把新鑰匙（#632 起；已發出的鑰匙看存取權限分頁的清單）。 */
  /* preset：「存取權限」分頁的兩個入口（送給一位粉絲／做成 NFC 商品）直接預選意圖，
     抽屜打開就停在那一個，不必再在抽屜裡選一次。 */
  function openShare(intent, preset) {
    share.created = null;
    if (preset === "gift" || preset === "nfc") share.intent = preset;
    renderShare();
    els.drawer.classList.add("is-open");
    els.drawer.setAttribute("aria-hidden", "false");
    lastFocus = document.activeElement;

    var first = els.drawerBody.querySelector(".vshare__opt");
    if (first) first.focus();
  }
  function closeShare() {
    els.drawer.classList.remove("is-open");
    els.drawer.setAttribute("aria-hidden", "true");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* 撤銷一把鑰匙：抽屜裡的撤銷鈕與「存取權限」分頁鑰匙清單的撤銷鈕共用這一支
     （同一段確認文字、同一份資料改動與重畫）。撤銷會讓人失去權限，所以要說出來
     會失去幾個人，不能只說「確定嗎」（規格 F4）。 */
  function revokeKey(id) {
    var f = vault();
    var k = (f.keys || []).filter(function (x) { return x.id === id; })[0];
    if (!k || k.revoked) return;
    var lost = (k.claimed || []).length;
    /* 2026-11-09：原生 confirm() 換成共用彈窗 ztorDialog（5.1.8 彈窗類型・破壞性確認） */
    window.ztorDialog.confirm({
      title: tx("Revoke " + k.code + "?", "撤銷 " + k.code + "？"),
      body: tx(num(lost) + " fans lose access to this vault immediately, and its remaining uses stop working.",
               "已靠它進來的 " + num(lost) + " 位粉絲會立刻失去這座庫房的權限，剩下的次數也會失效。"),
      okLabel: tx("Revoke", "撤銷"), danger: true
    }).then(function (ok) { if (ok) doRevoke(); });
    return;
    function doRevoke() {
    V.commitUnlocks(f);
    k.revoked = todayStr();
    if (els.drawer.classList.contains("is-open")) renderShare();
    renderRail(); renderMain();
    if (window.ztorToast) window.ztorToast.show(tx("Key revoked", "鑰匙已撤銷"), { tone: "neutral" });
    }
  }

  function copyLink(text, btn) {
    function ok() {
      if (!btn) return;
      var label = btn.querySelector("span");
      if (!label) { return; }
      var was = label.textContent;
      label.textContent = tx("Copied", "已複製");
      setTimeout(function () { label.textContent = was; }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else { fallback(); }
    /* 舊瀏覽器／非安全來源沒有 clipboard API。塞一個離屏 input 再 execCommand，
       比跳出「請手動複製」的訊息誠實：使用者要的是複製這個動作真的發生。 */
    function fallback() {
      var tmp = document.createElement("input");
      tmp.value = text;
      tmp.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(tmp);
      tmp.select();
      try { document.execCommand("copy"); ok(); }
      catch (_) { if (window.ztorToast) window.ztorToast.show(tx("Could not copy — select the link and copy it", "複製失敗，請手動選取連結"), { tone: "neutral" }); }
      tmp.remove();
    }
  }

  /* ── 條件選單 ─────────────────────────────────────────────
     pendingGroup ＝ 這次要把條件加進第幾組。由按下「新增條件」的那一顆按鈕決定，
     選單本身看不到自己是被誰打開的。 */
  var pendingGroup = 0;

  function ruleMenuHtml() {
    var f = vault();
    /* 只擋「這一組裡已經有的」。同一條件出現在不同組是多餘但無害，擋掉反而會讓
       人以為系統壞了；同一組裡重複才是真的沒有意義。 */
    var cur = (f.rules[pendingGroup] && f.rules[pendingGroup].items) || [];
    var has = function (t, v) { return cur.some(function (r) { return r.t === t && r.v === v; }); };
    var out = '<div class="vault-rulemenu__group" role="presentation">' + tx("Tier", "分級") + "</div>";
    out += V.tiers.map(function (t) {
      var n = V.reach([{ t: "tier", v: t.key }]);
      return '<button type="button" role="menuitem" class="vault-rulemenu__opt" data-add="tier:' + t.key + '"' +
        (has("tier", t.key) ? " disabled" : "") + ">" + icon("chart-column") +
        "≥ " + esc(tierName(t.key)) + '<span class="vault-rulemenu__n">' + num(n) + "</span></button>";
    }).join("");

    /* 五類可加的條件（D497）：分級、購買過（商品＋票券）、支持過（無選項，只有「曾支持過此藝人」）、
       出席過（含 Watch Party）、達成過（三項）。第六類「無條件」不是一條條件，是一種方法都不設的狀態。 */
    /* D568：要選對象的類別（購買過、出席過）還沒有任何可選對象時，照常列出這一類，寫「還沒有可選的…」並停用，不藏掉整類。
       示範 ?mvdemo=noopts 把兩類的對象清空（UIA-354）。 */
    var noOpts = /[?&]mvdemo=noopts\b/.test(location.search);
    ["bought", "backed", "attended", "earned"].forEach(function (kind) {
      var grp = V.catalogue[kind];
      var opts = noOpts && (kind === "bought" || kind === "attended") ? [] : grp.opts;
      out += '<div class="vault-rulemenu__group" role="presentation">' + esc(V.t(grp.label)) + "</div>";
      if (!opts.length && (kind === "bought" || kind === "attended")) {
        out += '<button type="button" role="menuitem" class="vault-rulemenu__opt" disabled>' + icon(grp.icon) + esc(L("vault.ac.noopts." + kind)) + "</button>";
        return;
      }
      /* D569（2026-12-17）：「購買過」的商品依建立時間由新到舊排（需求 Q&A 10）；已下架的商品標「已下架」並停用，不能再選。
         已經用到它的舊條件照舊顯示下架提醒（renderGate 的 delisted 提示）。只在這裡排序，不動 CATALOGUE 的陣列順序（示範人數依它指派）。 */
      if (kind === "bought") opts = opts.slice().sort(function (a, b) { return String(b.created || "").localeCompare(String(a.created || "")); });
      /* D630：已放進本庫房商品獎勵的商品不能選（否則沒有粉絲能達成），照已下架的做法標字並停用 */
      var asReward = kind === "bought" ? rewardKeys(vault()) : [];
      out += opts.map(function (o) {
        var n = V.reach([{ t: kind, v: o.id }]);
        var gone = kind === "bought" && o.delisted;
        var rw = kind === "bought" && !gone && asReward.some(function (k) { return sameBought(boughtKey(o), k); });
        return '<button type="button" role="menuitem" class="vault-rulemenu__opt" data-add="' + kind + ":" + o.id + '"' +
          (has(kind, o.id) || gone || rw ? " disabled" : "") + ">" + icon(o.ticket ? "ticket" : grp.icon) +
          esc(V.t(o.label)) + (gone ? ' <span class="badge badge--neutral">' + esc(L("vault.ac.delisted.badge")) + "</span>" : "") +
          (rw ? ' <span class="badge badge--neutral" data-feat="S164">' + esc(L("vault.ac.reward.badge")) + "</span>" : "") +
          '<span class="vault-rulemenu__n">' + num(n) + "</span></button>";
      }).join("");
    });
    return out;
  }

  /* 開關：條件關掉＝拿掉全部進庫方法（D500：進行中先確認），方法先收著，再打開時放回去。
     鑰匙開關改的是庫房設定（D515）：沒有進庫方法時，開＝只靠鑰匙、關＝無條件，都會改變全部粉絲進不進得來，進行中先確認。 */
  function focusWay(id) {
    var sw = (state.wiz && state.wiz.step === 3 ? els.wiz : els.main).querySelector('.vault-open [data-vault-way="' + id + '"]');
    if (sw) sw.focus();
  }
  function toggleWay(id) {
    var f = vault(), k = f.id + ":" + id;
    var done = function () { renderRail(); renderGate(); renderMain(); focusWay(id); };
    var ask = function (titleKey, liKey, onOk) {
      openConfirm({ title: L(titleKey), body: listHtml([esc(L(liKey)), esc(L("vault.open.confirm.now"))]), ok: L("vault.open.confirm.ok"), onOk: onOk });
    };
    if (id === "key") {
      var keyOn = V.keyWay(f);
      var flip = function () { V.commitUnlocks(f); f.keyWay = !keyOn; done(); };
      if (V.isListed(f) && !f.rules.length) {
        if (keyOn) ask("vault.open.confirm.title", "vault.open.confirm.keyoff", flip);
        else ask("vault.open.confirm.keyonly.title", "vault.open.confirm.keyonly", flip);
        return;
      }
      flip();
      return;
    }
    if (!condOn(f)) {
      state.wayOpen[k] = true;
      if (state.rulesOff[f.id]) { V.commitUnlocks(f); f.rules = state.rulesOff[f.id]; delete state.rulesOff[f.id]; }
      done();
      return;
    }
    state.wayOpen[k] = false;
    if (!f.rules.length) { done(); return; }
    var off = function () { V.commitUnlocks(f); state.rulesOff[f.id] = f.rules; f.rules = []; done(); };
    if (V.isListed(f)) {
      if (V.keyWay(f)) ask("vault.open.confirm.keyonly.title", "vault.open.confirm.condoff", off);
      else ask("vault.open.confirm.title", "vault.open.confirm.off", off);
      return;
    }
    off();
  }
  function openRuleMenu(anchor) {
    els.menu.innerHTML = ruleMenuHtml();
    els.menu.hidden = false;
    var r = anchor.getBoundingClientRect();
    var w = els.menu.offsetWidth, h = els.menu.offsetHeight;
    var left = Math.min(r.left, window.innerWidth - w - 12);
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
    els.menu.style.left = Math.max(12, left) + "px";
    els.menu.style.top = top + "px";
    if (window.ztorIcons && window.ztorIcons.render) window.ztorIcons.render(els.menu);
    var first = els.menu.querySelector(".vault-rulemenu__opt:not(:disabled)");
    if (first) first.focus();
  }
  function closeRuleMenu() { els.menu.hidden = true; }

  /* role="menu" 承諾的是方向鍵導覽，不是 Tab。只標 ARIA 而不接鍵盤，
     等於對輔助科技說謊——它會照著宣告的契約去唸操作方式。 */
  function menuKeys(e) {
    if (els.menu.hidden) return;
    var opts = Array.prototype.filter.call(
      els.menu.querySelectorAll(".vault-rulemenu__opt"),
      function (b) { return !b.disabled; });
    if (!opts.length) return;
    var i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown")      { e.preventDefault(); opts[(i + 1 + opts.length) % opts.length].focus(); }
    else if (e.key === "ArrowUp")   { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === "Home")      { e.preventDefault(); opts[0].focus(); }
    else if (e.key === "End")       { e.preventDefault(); opts[opts.length - 1].focus(); }
  }

  /* 2026-11-02 撤除（墓碑）：`startDraft()`——側欄「新增庫房」就地長出一列輸入框。建立改走三步建立流程
     （openWizard／renderWizard，取名 → 放內容 → 誰開得了），入口仍是左欄那一顆「新增庫房」。 */

  /* ── 收檔 ──────────────────────────────────────────────────
     混合媒體，所以檔型由 MIME 決定放進哪一種格子（image / clip / audio）。
     原型沒有後端：檔案用 createObjectURL 留在瀏覽器記憶體裡，重整就消失。
     這比「假裝上傳成功」誠實，也讓創作者真的看得到自己的素材排進格子後
     是什麼樣子——那才是這一頁要回答的問題。 */
  function kindOf(file) {
    if (/^image\//.test(file.type)) return "image";
    if (/^video\//.test(file.type)) return "clip";
    if (/^audio\//.test(file.type)) return "audio";
    return null;
  }
  function fmtSize(bytes) {
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
    return Math.max(1, Math.round(bytes / 1024)) + " KB";
  }
  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var v = vault(), added = 0, skipped = 0;
    files.forEach(function (file) {
      var kind = kindOf(file);
      if (!kind) { skipped++; return; }
      var name = file.name.replace(/\.[^.]+$/, "");
      var item = {
        id: "u" + Date.now() + "-" + added,
        kind: kind,
        name: { en: name, zh: name },
        size: fmtSize(file.size),
        added: todayStr()
      };
      /* 只有圖片給得出 objectURL 縮圖。影片要抽影格得靠轉檔服務，還沒接，
         所以影片格先走檔名版（標籤紙），不是塞一個空的圖片標籤進去。 */
      if (kind === "image") item.img = URL.createObjectURL(file);
      v.items.unshift(item);
      added++;
    });
    renderMain(); renderRail();
    if (window.ztorToast && added) {
      window.ztorToast.show(
        tx(added + (added === 1 ? " file added" : " files added") + (skipped ? " · " + skipped + " skipped (not media)" : ""),
           "已加入 " + added + " 個檔案" + (skipped ? "，略過 " + skipped + " 個非媒體檔" : "")),
        { tone: "success" });
    } else if (window.ztorToast && skipped) {
      window.ztorToast.show(tx("Nothing added — those are not image, video or audio files",
                               "沒有加入任何東西——那些不是圖片、影片或音檔"), { tone: "neutral" });
    }
  }

  /* 2026-11-02 撤除（墓碑）：`askDelete()`、`startRename()`——內容格子上就地確認刪除／就地改名。
     內容改成整張卡片都是按鈕、點開單件設定抽屜，改名（關閉時寫回）與刪除都在抽屜裡；
     .vault-tile__confirm／__rename 的樣式沒有呼叫端了，退場待元件巡檢。 */

  /* ── 事件接線 ───────────────────────────────────────────── */
  function wire() {
    if (els.list) els.list.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-vault]");
      if (!btn) return;
      state.vaultId = btn.getAttribute("data-vault");
      lastReach = null;
      closeRuleMenu();
      render();
    });

    /* 建立庫房只有左欄這一個入口：進三步建立流程（取名 → 放內容 → 誰開得了）。 */
    if (els.newBtn) els.newBtn.addEventListener("click", openWizard);

    /* ── 標頭、開啟方式、內容卡片、建立流程 ───────────────────────────────
       頁面與建立流程的第 2、3 步畫的是同一份內容，所以事件掛在 document，靠 data 屬性與 .vault-open 認出來。 */
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-vault-act]");
      if (t && els.head.contains(t)) { headAct(t); return; }
      var vw = e.target.closest("[data-vault-viewmode]");
      if (vw) { state.view = vw.getAttribute("data-vault-viewmode"); renderMain(); return; }   // #647 格狀／列表切換
      var addBtn = e.target.closest("[data-vault-addmenu]");
      if (addBtn) { toggleAddMenu(addBtn); return; }
      closeAddMenus();
      if (e.target.closest("[data-vault-upload]")) { els.file.click(); return; }
      t = e.target.closest("[data-vault-way]");
      if (t) { toggleWay(t.getAttribute("data-vault-way")); return; }

      var inOpen = e.target.closest(".vault-open");
      if (inOpen) {
        var f = vault();
        var add = e.target.closest("[data-rule-add]");
        if (add) {
          if (els.menu.hidden) {
            /* 條件要加進哪一種方法，是按下去的那一刻就決定的——選單本身不知道自己是被誰打開的，所以在這裡記下來。 */
            pendingGroup = parseInt(add.getAttribute("data-rule-add"), 10) || 0;
            openRuleMenu(add);
          } else closeRuleMenu();
          return;
        }
        var rm = e.target.closest("[data-rule-remove]");
        if (rm) {
          var at = rm.getAttribute("data-rule-remove").split(":");
          var gi = parseInt(at[0], 10), ri = parseInt(at[1], 10);
          var g = f.rules[gi];
          if (!g) return;
          var doRemove = function () {
            /* 移除條件會讓人看不到：進行中先把當下看得到的人記進解開紀錄（F8，D477）。 */
            V.commitUnlocks(f);
            g.items.splice(ri, 1);
            /* 刪到空的方法自動消失（D497）：最後一種也拿掉，庫房回到「無條件」，畫面直接寫出全員可解並留一顆加條件的按鈕。 */
            if (!g.items.length) f.rules.splice(gi, 1);
            if (!f.rules.length) state.wayOpen[f.id + ":cond"] = true;   /* 開關留在開，下面還有「加條件」 */
            renderRail(); renderGate(); renderMain();
          };
          /* D500：這一刪會讓庫房變成無條件（一種方法都不剩、鑰匙開啟也關著）時，進行中先確認——確認後所有粉絲都能解鎖；
             取消就什麼都不動。草稿與已結束直接刪，畫面照「無條件」寫明全員可解，發布前提醒照舊。 */
          if (V.isListed(f) && f.rules.length === 1 && g.items.length === 1) {
            /* 鑰匙開著時這一刪是變成只靠鑰匙（D515），同樣先確認，跟關條件開關一致。 */
            var toKey = V.keyWay(f);
            openConfirm({
              title: L(toKey ? "vault.open.confirm.keyonly.title" : "vault.open.confirm.title"),
              body: listHtml([esc(L(toKey ? "vault.open.confirm.condoff" : "vault.open.confirm.li1")), esc(L(toKey ? "vault.open.confirm.now" : "vault.open.confirm.li2"))]),
              ok: L("vault.open.confirm.ok"),
              onOk: doRemove
            });
            return;
          }
          doRemove();
          return;
        }
        /* #628：整個拿掉一種方法。進行中先記下當下看得到的人（D477）；拿掉後一種方法都不剩又有條件時，跟刪最後一條條件同一個確認（D500、D515）。 */
        var grm = e.target.closest("[data-group-remove]");
        if (grm) {
          var ggi = parseInt(grm.getAttribute("data-group-remove"), 10), gg = f.rules[ggi];
          if (!gg) return;
          var doGroupRemove = function () {
            if ((gg.items || []).length) V.commitUnlocks(f);
            f.rules.splice(ggi, 1);
            if (!f.rules.length) state.wayOpen[f.id + ":cond"] = true;
            renderRail(); renderGate(); renderMain();
          };
          if (V.isListed(f) && f.rules.length === 1 && (gg.items || []).length) {
            var gToKey = V.keyWay(f);
            openConfirm({
              title: L(gToKey ? "vault.open.confirm.keyonly.title" : "vault.open.confirm.title"),
              body: listHtml([esc(L(gToKey ? "vault.open.confirm.condoff" : "vault.open.confirm.li1")), esc(L(gToKey ? "vault.open.confirm.now" : "vault.open.confirm.li2"))]),
              ok: L("vault.open.confirm.ok"),
              onOk: doGroupRemove
            });
            return;
          }
          doGroupRemove();
          return;
        }
        if (e.target.closest("[data-group-add]")) {
          if (f.rules.length >= V.limits.methods) return;   /* 一座庫房最多 5 種方法（D497） */
          f.rules.push({ items: [] });
          renderMain();
          /* 新的方法是空的，直接把選單開在它的「再加一個」上——多開一種方法的意圖本來就是要放條件進去。 */
          var adders = (state.wiz && state.wiz.step === 3 ? els.wiz : els.main).querySelectorAll(".vault-open [data-rule-add]");
          var last = adders[adders.length - 1];
          if (last) { pendingGroup = f.rules.length - 1; openRuleMenu(last); }
          return;
        }
        var cp = e.target.closest("[data-vkey-copy]");
        if (cp) {
          copyLink(cp.getAttribute("data-vkey-copy"), null);
          if (window.ztorToast) window.ztorToast.show(tx("Link copied", "連結已複製"), { tone: "success" });
          return;
        }
        var rv = e.target.closest("[data-vkey-revoke]");
        if (rv) { var dd = rv.closest("details"); if (dd) dd.open = false; revokeKey(rv.getAttribute("data-vkey-revoke")); return; }
      }

      /* 商品獎勵（D630）：加入＝挑選彈窗；點卡＝唯讀細節與移出 */
      if (e.target.closest("[data-vault-addprod]")) { openRewardPicker(); return; }
      var rwc = e.target.closest("[data-vault-reward]");
      if (rwc && e.target.closest(".vault-pool")) { openReward(rwc.getAttribute("data-vault-reward")); return; }
      /* 點在卡片上＝打開這一件的設定抽屜。 */
      var card = e.target.closest("[data-item]");
      if (state.rowDragged || e.target.closest(".product-list--vault .product-list__drag")) { state.rowDragged = false; return; }   // #654 拖曳把手不開設定
      if (card && (e.target.closest(".vault-pool"))) { openItem(card.getAttribute("data-item")); return; }

      /* 建立流程 */
      if (e.target.closest("[data-wiz-exit]")) { closeWizard(); return; }
      t = e.target.closest("[data-wiz-go]");
      if (t && state.wiz) { e.preventDefault(); wizGo(parseInt(t.getAttribute("data-wiz-go"), 10)); return; }
      t = e.target.closest("[data-wiz]");
      if (t && state.wiz) {
        var a = t.getAttribute("data-wiz");
        if (a === "next") wizNext();
        else if (a === "publish") openPublish();
        else if (a === "finish") confirmTiming(true);
        return;
      }

      /* 分享連結彈窗 */
      if (els.sp && !els.sp.hidden && (e.target.closest("[data-sp-close]") || e.target === els.sp)) closeSharePop();
    });
    /* 改名：Enter 存、Esc 取消、失焦視同存。 */
    /* #641 副標題／描述就地編輯的收尾 */
    function commitEdit(input, save) {
      if (!state.editing) return;
      var kind = state.editing; state.editing = null;
      if (save) { var f = vault(), val = input.value.trim(); if (kind === "sub") f.subtitle = val; else f.desc = val; }
      renderMain();
    }
    document.addEventListener("focusout", function (e) {
      if (!e.target.matches || !e.target.matches("[data-vault-edit]")) return;
      var input = e.target;
      setTimeout(function () { commitEdit(input, true); }, 0);
    });
    document.addEventListener("keydown", function (e) {
      var t = e.target;
      if (t.matches && t.matches("[data-vault-edit]")) {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitEdit(t, true); }
        else if (e.key === "Escape") { e.preventDefault(); commitEdit(t, false); }
        return;
      }
      if (t.matches && t.matches(".vault-bar__editable") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.click(); }
    });
    function commitRename(input, save) {
      if (!state.renaming) return;
      state.renaming = false;
      var nm = input.value.trim();
      if (save && nm) vault().custom = nm;
      renderRail(); renderMain();
    }
    document.addEventListener("input", function (e) {
      if (e.target.matches("[data-vault-rename]")) fitRename(e.target);
      else if (e.target.matches("[data-wiz-name]") && state.wiz) state.wiz.draftName = e.target.value;
    });
    document.addEventListener("focusout", function (e) {
      if (!e.target.matches || !e.target.matches("[data-vault-rename]")) return;
      var input = e.target;
      setTimeout(function () { commitRename(input, true); }, 0);
    });
    document.addEventListener("keydown", function (e) {
      var t = e.target;
      if (t.matches && t.matches("[data-vault-rename]")) {
        if (e.key === "Enter") { e.preventDefault(); commitRename(t, true); }
        else if (e.key === "Escape") { e.preventDefault(); commitRename(t, false); }
        return;
      }
      if (t.matches && t.matches("[data-wiz-name]") && e.key === "Enter") { e.preventDefault(); wizNext(); return; }
      /* role="button" 的卡片與進度標籤要像按鈕：Enter／空白鍵觸發。 */
      var btn = t.closest && t.closest('.vault-card[role="button"], .vault-row[role="button"], .vault-drop[role="button"], [data-wiz-go][role="button"], [data-tm-endsw]');
      if (btn && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); btn.click(); return; }
      if (e.key === "Escape" && els.sp && !els.sp.hidden) closeSharePop();
    });

    /* 開始與結束的欄位（第 4 步與彈窗共用） */
    document.addEventListener("click", function (e) {
      var root = e.target.closest && e.target.closest("[data-tm]");
      if (!root) return;
      var m = e.target.closest("[data-tm-mode]");
      if (m) { if (!m.disabled) changeTiming(root, function (tm) { tm.mode = m.getAttribute("data-tm-mode"); tm.auto = false; }); }
      else if (e.target.closest("[data-tm-endsw]")) changeTiming(root, function (tm) { tm.endOn = !tm.endOn; });
    });
    ["input", "change"].forEach(function (n) {
      document.addEventListener(n, function (e) {
        var root = e.target.closest && e.target.closest("[data-tm]");
        if (root) changeTiming(root, function (tm) { root.querySelectorAll("[data-tm-in]").forEach(function (i) { tm[i.getAttribute("data-tm-in")] = i.value; }); });
      });
    });

    /* 關閉：叉叉、點背景、Esc。三條路都要有——彈窗是「蓋在上面」的東西，
       離開它的方式不能只有一個角落的按鈕。 */
    if (els.modal) els.modal.addEventListener("click", function (e) {
      if (e.target.closest("[data-vault-modal-close]") || e.target === els.modal) closeVault();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (els.itemSheet.classList.contains("is-open")) { closeItem(); return; }
      if (!els.modal || els.modal.hidden) return;
      /* 抽屜／選單開著時，Esc 先關它們，不要一路關到彈窗。 */
      if (els.drawer && els.drawer.classList.contains("is-open")) return;
      if (els.menu && !els.menu.hidden) return;
      closeVault();
    });

    els.menu.addEventListener("click", function (e) {
      var opt = e.target.closest("[data-add]");
      if (!opt || opt.disabled) return;
      var parts = opt.getAttribute("data-add").split(":");
      var f = vault();
      var g = f.rules[pendingGroup] || f.rules[0];
      if (!g) { g = { items: [] }; f.rules.push(g); }
      if (g.items.length >= V.limits.items) { closeRuleMenu(); return; }   /* 一種方法最多 10 個條件（D497） */
      g.items.push({ t: parts[0], v: parts[1] });
      closeRuleMenu();
      renderRail(); renderGate(); renderMain();
    });
    document.addEventListener("click", function (e) {
      if (els.menu.hidden) return;
      if (e.target.closest(".vault-rulemenu") || e.target.closest("[data-rule-add]") || e.target.closest("[data-group-add]")) return;
      closeRuleMenu();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !els.menu.hidden) {
        closeRuleMenu();
        var add = document.querySelector(".vault-open [data-rule-add]");
        if (add) add.focus();          /* 焦點掉到 body 是最常見的鍵盤陷阱 */
        return;
      }
      menuKeys(e);
    });

    els.itemSheet.addEventListener("click", function (e) {
      if (e.target.closest("[data-item-close]")) { closeItem(); return; }
      var pv = e.target.closest("[data-preview-toggle]");
      if (pv) { togglePreview(pv.closest("[data-preview]")); return; }

      /* ── 任務（F8）：三選一、商品範圍、大彩蛋 ── */
      var cur = itemById(state.itemId);
      var typeBtn = e.target.closest("[data-task-type]");
      if (typeBtn && cur) {
        var type = typeBtn.getAttribute("data-task-type");
        var was = V.taskOf(cur) ? V.taskOf(cur).type : "none";
        if (type !== was) {
          /* 改任務前先把已解開、此刻看得到的粉絲留下（F8 修改任務，D477 第二輪第 3 題）。 */
          V.retainOnTaskChange(vault(), cur);
          /* 一件只設一個任務：換設法就換掉整個任務物件，不保留另一種的參數。 */
          cur.task = type === "none" ? null
            : type === "action" ? newActionTask(V.actionTaskList()[0].id)
            : { type: "tier", tier: V.tierFloor(vault()) };
          refreshTask(cur, '[data-task-type="' + type + '"]');
        }
        return;
      }
      var scopeBtn = e.target.closest("[data-task-scope]");
      if (scopeBtn && cur && cur.task) {
        V.retainOnTaskChange(vault(), cur);
        cur.task.scope = scopeBtn.getAttribute("data-task-scope");
        if (cur.task.scope === "item" && !cur.task.target) cur.task.target = V.shopProducts()[0].id;
        if (cur.task.scope === "any") delete cur.task.target;
        refreshTask(cur, '[data-task-scope="' + cur.task.scope + '"]');
        return;
      }
      var grand = e.target.closest("[data-item-grand]");
      if (grand && cur) {
        cur.grand = !cur.grand;
        grand.classList.toggle("switch--on", cur.grand);
        grand.setAttribute("aria-checked", String(cur.grand));
        renderMain();
        return;
      }

      if (e.target.closest("[data-reward-remove]")) { if (state.rewardKey) askRemoveReward(state.rewardKey); return; }
      if (e.target.closest("[data-item-sheet-delete]")) {
        /* 2026-11-09：刪除收不回來，先走破壞性確認（pattern 5.1.11；原本按下就刪） */
        var it = itemById(state.itemId);
        var delId = state.itemId;
        if (!it) return;
        window.ztorDialog.confirm({
          /* 2026-12-15（D560）：確認文字看庫房狀態——進行中粉絲會立刻失去；草稿與已結束粉絲本來就看不到，只講無法復原 */
          title: L("vault.item.del.title", { n: V.t(it.name) }),
          body: L(V.isListed(vault()) ? "vault.item.del.listed" : "vault.item.del.off"),
          okLabel: tx("Delete", "刪除"), danger: true
        }).then(function (ok) {
          if (!ok) return;
          var f = vault();
          f.items = f.items.filter(function (x) { return x.id !== delId; });
          state.itemId = null;
          els.itemSheet.classList.remove("is-open");
          els.itemSheet.setAttribute("aria-hidden", "true");
          renderMain(); renderRail(); renderWall();
          if (window.ztorToast) window.ztorToast.show(tx("Deleted", "已刪除"), { tone: "neutral" });
        });
      }
    });

    els.itemSheet.addEventListener("change", function (e) {
      var cur = itemById(state.itemId);
      if (!cur || !cur.task) return;
      if (e.target.matches("[data-task-kind], [data-task-target], [data-task-tier]")) V.retainOnTaskChange(vault(), cur);
      if (e.target.matches("[data-task-kind]")) {
        cur.task = newActionTask(e.target.value);
        refreshTask(cur, "[data-task-kind]");
      } else if (e.target.matches("[data-task-target]")) {
        cur.task.target = e.target.value;
        refreshTask(cur, "#" + e.target.id);
      } else if (e.target.matches("[data-task-tier]")) {
        cur.task.tier = e.target.value;
        refreshTask(cur, "[data-task-tier]");
      }
    });
    /* N：規格只要求正整數（範圍與上限〔產品待確認〕）。打字當下就判斷——合法就寫回、
       不合法就在欄位下方說，任務維持上一個合法值。不重畫任務區，打到一半的字才不會被吃掉。 */
    els.itemSheet.addEventListener("input", function (e) {
      if (!e.target.matches("[data-task-n]")) return;
      var cur = itemById(state.itemId);
      if (!cur || !cur.task) return;
      var raw = e.target.value.trim();
      var ok = /^\d+$/.test(raw) && parseInt(raw, 10) >= 1;
      var err = els.itemBody.querySelector("[data-task-n-error]");
      if (err) err.hidden = ok;
      e.target.setAttribute("aria-invalid", ok ? "false" : "true");
      if (ok) { V.retainOnTaskChange(vault(), cur); cur.task.n = parseInt(raw, 10); renderMain(); }
    });

    els.file.addEventListener("change", function (e) { addFiles(e.target.files); });

    /* 拖放到內容區（頁面與建立流程第 2 步）的任何位置都算——投放區是整座庫房，不是那一張「添加」卡。 */
    /* 2026-12-14（B1）：卡片拖曳排序。拖的是卡片（state.drag）時走排序，不當成上傳檔案。 */
    document.addEventListener("dragstart", function (e) {
      var card = e.target.closest && e.target.closest(".vault-pool__grid [data-item]");
      if (!card) return;
      state.drag = card.getAttribute("data-item");
      card.classList.add("is-dragging");
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", state.drag); } catch (x) {} }
    });
    document.addEventListener("dragend", function () {
      state.drag = null;
      document.querySelectorAll(".vault-pool__grid [data-item].is-dragging, .vault-pool__grid [data-item].is-drop-target").forEach(function (c) { c.classList.remove("is-dragging", "is-drop-target"); });
    });
    document.addEventListener("dragover", function (e) {
      var g = e.target.closest && e.target.closest(".vault-pool__grid");
      if (!g) return;
      e.preventDefault();
      if (state.drag) {
        var over = e.target.closest(".vault-pool__grid [data-item]");
        g.querySelectorAll("[data-item].is-drop-target").forEach(function (c) { if (c !== over) c.classList.remove("is-drop-target"); });
        if (over && over.getAttribute("data-item") !== state.drag) over.classList.add("is-drop-target");
        return;
      }
      g.classList.add("is-dropping");
    });
    document.addEventListener("dragleave", function (e) {
      var g = e.target.closest && e.target.closest(".vault-pool__grid");
      if (g && !g.contains(e.relatedTarget)) g.classList.remove("is-dropping");
    });
    document.addEventListener("drop", function (e) {
      var g = e.target.closest && e.target.closest(".vault-pool__grid");
      if (!g) return;
      e.preventDefault();
      g.classList.remove("is-dropping");
      if (state.drag) {
        /* 放到哪一張卡前面；放在空白處或「添加」卡＝移到最後 */
        var f = vault(), from = itemIndex(f, state.drag), over = e.target.closest(".vault-pool__grid [data-item]");
        var to = over ? itemIndex(f, over.getAttribute("data-item")) : f.items.length;
        state.drag = null;
        if (from < 0 || from === to) { renderMain(); return; }
        var moved = f.items.splice(from, 1)[0];
        if (to > from) to--;
        f.items.splice(to, 0, moved);
        renderRail(); renderMain();
        return;
      }
      if (e.dataTransfer) addFiles(e.dataTransfer.files);
    });
    /* #654（2026-12-18）使用者「拖曳的效果要做得和電子商店的商品清單的拖曳一樣」：列表檢視改用 e-shop.html 同一套
       Pointer Events 拖曳——只從最前面的把手起拖、被拖的列抬起（.is-dragging 玻璃浮起）黏在游標上、其他列即時讓位，
       放手後照畫面順序存回。取代原生 HTML5 拖放（拖過每一列都會亮一條主色線）。格狀檢視仍用原生拖放。 */
    var rowDrag = null, rowGrabDY = 0;
    function rowFollow(clientY) {
      var list = rowDrag.parentNode;
      var rows = [].slice.call(list.querySelectorAll(".vault-row"));
      var over = rows.filter(function (r) { if (r === rowDrag) return false; var b = r.getBoundingClientRect(); return clientY >= b.top && clientY <= b.bottom; })[0];
      if (over) {
        var b = over.getBoundingClientRect();
        var ref = clientY > b.top + b.height / 2 ? over.nextSibling : over;
        if (ref !== rowDrag) list.insertBefore(rowDrag, ref);
      }
      rowDrag.style.transform = "none";
      var natTop = rowDrag.getBoundingClientRect().top;
      rowDrag.style.transform = "translateY(" + (clientY - rowGrabDY - natTop) + "px) scale(1.01)";
    }
    document.addEventListener("pointerdown", function (e) {
      var handle = e.target.closest && e.target.closest(".product-list--vault .product-list__drag");
      if (!handle) return;
      var row = handle.closest(".vault-row");
      if (!row) return;
      e.preventDefault();
      rowDrag = row;
      rowGrabDY = e.clientY - row.getBoundingClientRect().top;
      row.classList.add("is-dragging");
      try { handle.setPointerCapture(e.pointerId); } catch (x) {}
      rowFollow(e.clientY);
    });
    document.addEventListener("pointermove", function (e) { if (rowDrag) rowFollow(e.clientY); });
    function rowEnd() {
      if (!rowDrag) return;
      var list = rowDrag.parentNode;
      rowDrag.style.transform = ""; rowDrag.classList.remove("is-dragging"); rowDrag = null;
      state.rowDragged = true;
      setTimeout(function () { state.rowDragged = false; }, 0);
      var f = vault(), order = [].slice.call(list.querySelectorAll(".vault-row")).map(function (r) { return r.getAttribute("data-item"); });
      f.items.sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); });
      renderRail(); renderMain();
    }
    document.addEventListener("pointerup", rowEnd);
    document.addEventListener("pointercancel", rowEnd);
    function itemIndex(f, id) { for (var i = 0; i < f.items.length; i++) if (f.items[i].id === id) return i; return -1; }

    /* 封面預覽與副標題／描述彈窗（B1） */
    document.addEventListener("click", function (e) {
      if (e.target.closest("[data-vault-coverpv]")) { e.stopPropagation(); openCoverPreview(); return; }
      if (els.cpv && !els.cpv.hidden && (e.target === els.cpv || e.target.closest("[data-cpv-close]"))) { closeCoverPreview(); return; }
      if (els.det && !els.det.hidden) {
        if (e.target === els.det || e.target.closest("[data-det-close]")) { closeDetails(); return; }
        if (e.target.closest("[data-det-save]")) { saveDetails(); return; }
      }
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (els.cpv && !els.cpv.hidden) closeCoverPreview();
      if (els.det && !els.det.hidden) closeDetails();
    });

    /* ── 分享這一頁（只剩保存檔 media-vault-popup.html 使用）────────────────
       正式頁 2026-10-22 起改成存取權限分頁的「分享連結」卡（F9，D475；Link field，
       網址由 paintSharePop 寫入）。這支只服務保存檔的舊按鈕：複製連結、跳 3 秒提示。 */
    document.addEventListener("click", function (e) {
      if (!e.target.closest("[data-vault-share-page]")) return;
      copyLink("https://ztor.com/v/" + vault().id, null);
      if (window.ztorToast) {
        window.ztorToast.show(tx("Share link copied", "分享連結已複製"), { tone: "success", hold: 3000 });
      }
    });

    /* ── 分享抽屜 ─────────────────────────────────────────── */
    document.addEventListener("click", function (e) {
      var sh = e.target.closest("[data-vault-share]");
      if (sh) { openShare(sh.getAttribute("data-vault-share"), sh.getAttribute("data-share-intent")); return; }
      if (els.drawer.classList.contains("is-open") && e.target.closest("[data-drawer-close]")) closeShare();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && els.drawer.classList.contains("is-open")) closeShare();
    });

    els.drawerBody.addEventListener("click", function (e) {
      var intent = e.target.closest("[data-intent]");
      if (intent) {
        share.intent = intent.getAttribute("data-intent");
        share.created = null;
        renderShare();
        var focusBack = els.drawerBody.querySelector('[data-intent="' + share.intent + '"]');
        if (focusBack) focusBack.focus();
        return;
      }

      /* 墓碑 2026-11-09：[data-vshare-copy] 委派退場——剛產生的鑰匙連結改 .linkf，複製由 js/link-field.js 處理。 */

      var rowCopy = e.target.closest("[data-vkey-copy]");
      if (rowCopy) {
        copyLink(rowCopy.getAttribute("data-vkey-copy"), null);
        if (window.ztorToast) window.ztorToast.show(tx("Link copied", "連結已複製"), { tone: "success" });
        return;
      }

      var revoke = e.target.closest("[data-vkey-revoke]");
      if (revoke) { revokeKey(revoke.getAttribute("data-vkey-revoke")); return; }

      if (e.target.closest("[data-vshare-create]")) {
        var vlt = vault();
        var nameEl = els.drawerBody.querySelector("#vshare-name");
        var usesEl = els.drawerBody.querySelector("#vshare-uses");
        var uses = 1;
        if (share.intent !== "gift") {
          /* D565：不再默默改成 1——parseInt 會把 1.5 當 1、把 0 與空白改成 1，改用 Number 判斷並擋下 */
          var rawUses = String((usesEl && usesEl.value) || "").trim(), nUses = Number(rawUses);
          var okUses = rawUses !== "" && Number.isInteger(nUses) && nUses >= 1;
          var usesErr = els.drawerBody.querySelector("#vshare-uses-err");
          if (usesErr) usesErr.hidden = okUses;
          if (usesEl) { if (okUses) usesEl.removeAttribute("aria-invalid"); else usesEl.setAttribute("aria-invalid", "true"); }
          if (!okUses) { if (usesEl) usesEl.focus(); return; }
          uses = nUses;
        }
        var label = (nameEl && nameEl.value.trim()) ||
          (share.intent === "gift" ? tx("Gift key", "禮物鑰匙") : tx("NFC batch", "NFC 批次"));
        var key = {
          id: "k" + Date.now(),
          code: V.newCode(),
          uses: uses,
          claimed: [],
          born: todayStr(),
          label: { en: label, zh: label }
        };
        if (!vlt.keys) vlt.keys = [];
        vlt.keys.push(key);
        share.created = key;
        renderShare(); renderRail(); renderMain();
        var urlField = els.drawerBody.querySelector("[data-vshare-url]");
        if (urlField) { urlField.focus(); urlField.select(); }
      }
    });

    els.viewer.addEventListener("change", function () {
      state.viewer = els.viewer.value;
      /* 每件內容的小標也要換成該角度的結果（F6，D477：已解開／需要條件／未解開；整座進不了＝上鎖）。
         換成「指定一位粉絲」時先清掉上一次選的人，焦點送到搜尋欄。 */
      if (state.viewer !== "person") state.person = null;
      renderLens(); renderRail(); renderGate(); renderMain();
      if (state.viewer === "person" && els.personInput) {
        els.personInput.value = state.person ? state.person.name : "";
        els.personInput.focus();
        renderPersonResults();
      }
    });

    /* 指定一位粉絲的搜尋欄（F6，D477）。 */
    if (els.personInput) {
      els.personInput.addEventListener("input", renderPersonResults);
      els.personInput.addEventListener("focus", renderPersonResults);
      els.personInput.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { closePersonResults(); return; }
        if (e.key === "ArrowDown") {
          var first = els.personResults.querySelector("[data-person]");
          if (first) { e.preventDefault(); first.focus(); }
        }
      });
      els.personResults.addEventListener("click", function (e) {
        var b = e.target.closest("[data-person]");
        if (b) pickPerson(b.getAttribute("data-person"));
      });
      els.personResults.addEventListener("keydown", function (e) {
        var opts = Array.prototype.slice.call(els.personResults.querySelectorAll("[data-person]"));
        var i = opts.indexOf(document.activeElement);
        if (e.key === "ArrowDown" && i >= 0) { e.preventDefault(); (opts[i + 1] || opts[0]).focus(); }
        else if (e.key === "ArrowUp" && i >= 0) { e.preventDefault(); if (i === 0) els.personInput.focus(); else opts[i - 1].focus(); }
        else if (e.key === "Escape") { closePersonResults(); els.personInput.focus(); }
      });
      document.addEventListener("click", function (e) {
        if (els.person && !els.person.contains(e.target)) closePersonResults();
      });
    }

    if (els.pub) {
      els.pub.addEventListener("click", function (e) {
        if (e.target.closest("[data-pub-close]") || e.target === els.pub) { closePublish(); return; }
        if (e.target.closest("[data-pub-ok]")) confirmPublish();
      });
    }
    if (els.cf) els.cf.addEventListener("click", function (e) {
      if (e.target.closest("[data-cf-close]") || e.target === els.cf) { closeConfirm(); return; }
      if (e.target.closest("[data-cf-ok]")) {
        if (els.cfOk.disabled || (confirmCheck && !confirmCheck())) return;
        var fn = confirmOk; closeConfirm(); if (fn) fn();
        return;
      }
      /* 加入商品：清除搜尋 */
      if (e.target.closest("[data-rp-clear]")) { var sr = els.cfBody.querySelector("[data-rp-search]"); sr.value = ""; paintPicker(); sr.focus(); }
    });
    if (els.cf) ["input", "change"].forEach(function (type) {
      els.cfBody.addEventListener(type, function (e) {
        if (e.target.closest("[data-rp-search]") || e.target.closest("[data-rp-key]")) paintPicker();
      });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var am = document.querySelector("[data-vault-addmenu][aria-expanded=\"true\"]");
      if (am) { closeAddMenus(); am.focus(); return; }
      if (els.cf && !els.cf.hidden) closeConfirm();
      else if (els.pub && !els.pub.hidden) closePublish();
    });
    /* 時間到了自動開始與結束（D638）：原型沒有後端，每 30 秒看一次，有變才重畫 */
    setInterval(function () {
      if (V.vaults.map(function (v) { return V.settleTimes(v, rewardKeys(v).length); }).some(Boolean)) { lastReach = null; render(); }
    }, 30000);

    if (els.lensReset) els.lensReset.addEventListener("click", function () {
      els.viewer.value = "";
      /* zselect 用自己的觸發鈕顯示標籤，程式改 value 不會通知它——補一個 change
         讓它跟著更新，順帶走同一條渲染路徑，不必把邏輯抄兩份。 */
      els.viewer.dispatchEvent(new Event("change", { bubbles: true }));
      els.viewer.focus();
    });

    var wizLang = document.documentElement.lang;
    document.addEventListener("i18n:applied", function () {
      /* 第 4 步的時間欄掛載時自己也會觸發 i18n:applied：只有真的換語言才重畫，否則會無限重畫 */
      var langChanged = wizLang !== document.documentElement.lang;
      wizLang = document.documentElement.lang;
      lastReach = null; render(); if (state.wiz && (state.wiz.step === 1 || (state.wiz.step === 4 && langChanged))) renderWizard();
      if (state.rewardKey && els.itemSheet.classList.contains("is-open")) openReward(state.rewardKey);
    });
    /* 2026-10-23 release2.4 範圍切分（UIA-300）：切版本時 JS 畫的內容（任務選單、鑰匙與排程字句、
       大彩蛋小標、人數）要照新版本重畫；單件設定開著就一起重畫。 */
    /* #635：鑰匙列的更多選單——點選單外面就收起來（原生 <details> 不會自己關）。 */
    document.addEventListener("click", function (e) {
      document.querySelectorAll("details.vault-key__more[open]").forEach(function (d) { if (!d.contains(e.target)) d.open = false; });
    });
    document.addEventListener("ztor:devstate-changed", function () {
      if (!els.main) return;
      lastReach = null; render();
      var open = state.itemId && els.itemSheet.classList.contains("is-open") && itemById(state.itemId);
      if (open) renderItemSheet(open);
    });
    window.addEventListener("resize", closeRuleMenu);
  }

  function init() {
    els.rail = document.querySelector("[data-vault-rail]");
    els.list      = document.querySelector("[data-vault-list]");
    els.count     = document.querySelector("[data-vault-count]");
    els.newBtn    = document.querySelector("[data-vault-new]");
    /* 保存檔 media-vault-popup.html 用的是舊版面（總覽卡片牆＋彈窗），2026-11-02 改版後這支 JS 不再驅動它。 */
    if (!document.querySelector("[data-vault-head]")) return;
    els.itemSheet = document.querySelector("[data-item-sheet]");
    els.itemBody  = els.itemSheet.querySelector("[data-item-body]");
    els.lens      = document.querySelector("[data-vault-lens]");
    els.viewer    = els.lens.querySelector("[data-vault-viewer]");
    els.viewerWrap = els.viewer.closest(".vault-viewer");
    els.lensReset = els.lens.querySelector("[data-vault-lens-reset]");
    els.main      = document.querySelector("[data-vault-main]");
    els.head      = els.main.querySelector("[data-vault-head]");
    els.bento     = els.main.querySelector("[data-vault-bento]");
    els.body      = els.main.querySelector("[data-vault-body]");
    els.gate      = els.main.querySelector("[data-vault-gate]");
    els.grid      = els.main.querySelector("[data-vault-grid]");
    els.file      = els.main.querySelector("[data-vault-file]");
    els.open      = els.main.querySelector("[data-vault-open]");
    els.none      = document.querySelector("[data-vault-none]");
    els.drawer    = document.querySelector("[data-vault-drawer]");
    els.drawerBody = els.drawer.querySelector("[data-vault-drawerbody]");
    els.drawerTitle = els.drawer.querySelector(".drawer__title");
    els.menu      = document.querySelector("[data-vault-rulemenu]");
    /* 分享連結彈窗（F9）與建立流程。 */
    els.sp        = document.querySelector("[data-vault-sharepop]");
    els.shareLink = els.sp.querySelector("[data-vault-sharelink]");
    els.linkHint  = els.sp.querySelector("[data-vault-link-hint]");
    els.linkOff   = els.sp.querySelector("[data-vault-link-off]");
    els.wiz       = document.querySelector("[data-vault-wiz]");
    /* 檢視身分那一列與指定一位粉絲（F6，D477）。 */
    els.viewAs    = els.main.querySelector("[data-vault-viewas]");
    els.viewAsTitle = els.viewAs && els.viewAs.querySelector(".info-banner__title");
    els.viewAsDesc  = els.viewAs && els.viewAs.querySelector(".info-banner__desc");
    els.person    = document.querySelector("[data-vault-person]");
    els.personInput = els.person && els.person.querySelector("input");
    els.personResults = els.person && els.person.querySelector(".owner-lookup__results");
    els.pub       = document.querySelector("[data-vault-pub]");
    if (els.pub) {
      els.pubTitle = els.pub.querySelector("[data-pub-title]");
      els.pubChecks = els.pub.querySelector("[data-pub-checks]");
      els.pubOk = els.pub.querySelector("[data-pub-ok]");
      els.pubTiming = els.pub.querySelector("[data-pub-timing]");
    }
    els.cf        = document.querySelector("[data-vault-confirm]");
    if (els.cf) {
      els.cfTitle = els.cf.querySelector("[data-cf-title]");
      els.cfBody = els.cf.querySelector("[data-cf-body]");
      els.cfOk = els.cf.querySelector("[data-cf-ok]");
      els.cfCancel = els.cf.querySelector("[data-cf-cancel]");
    }

    els.det = document.querySelector("[data-vault-details]");
    els.cpv = document.querySelector("[data-vault-coverpv-modal]");
    /* B1（2026-12-14）：內容順序決定封面。示範資料第一次依類型排好（照片 → 影片 → 音檔），之後由拖曳決定。 */
    var GI = { image: 0, clip: 1, audio: 2 };
    V.vaults.forEach(function (f) { f.items.sort(function (a, b) { return (GI[a.kind] || 0) - (GI[b.kind] || 0); }); });
    /* 第 2 批（2026-12-29）：庫房狀態、開始與結束時間、刪除以 UnlockStore 為準；?vault=<id> 直接打開那一座（商品頁「所在庫房」的連結） */
    syncFromUnlock();
    var want = (location.search.match(/[?&]vault=([^&]+)/) || [])[1];
    if (want) want = decodeURIComponent(want);
    if (want && V.vaults.some(function (v) { return v.id === want; })) state.vaultId = want;
    else if (V.vaults.length && !V.vaults.some(function (v) { return v.id === state.vaultId; })) state.vaultId = V.vaults[0].id;
    render();
    wire();
    if (window.applyI18n) {
      if (els.rail) window.applyI18n(els.rail);
      window.applyI18n(els.lens);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
