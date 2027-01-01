/*!
 * 여행 경비 가계부 — app.js
 * 화면 · 저장(localStorage) · 영수증 OCR(Tesseract.js, 브라우저 안에서 무료 실행)
 */
(function () {
  'use strict';

  var TL = window.TL;
  var LS_KEY = 'travel-ledger:v1';
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var TESS_LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0_fast';

  var CAT_ICON = { flight: 'plane', stay: 'bed', food: 'food', transport: 'transport', tour: 'ticket', shopping: 'shopping', etc: 'more' };
  var METHOD_ICON = { cash: 'cash', card: 'card', qr: 'qr' };
  var METHOD_COLOR = { cash: '#C27A1A', card: '#2F63C8', qr: '#7A4BC0' };
  var REGION_COLOR = { kr: '#0C6B61', local: '#E0813F' };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDot(d) { var p = String(d).split('-'); return p[0] + '.' + (+p[1]) + '.' + (+p[2]); }
  function fmtMD(d) { var p = String(d).split('-'); return (+p[1]) + '.' + pad(+p[2]); }
  function fmtKoreanDate(d) { var p = String(d).split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일 (' + TL.weekdayOf(d) + ')'; }
  function fmtRateKrw(v) {
    var r = Math.round(v * 10000) / 10000;
    return Number(r.toFixed(4)).toString();
  }
  /* 1 단위당 원화처럼 작은 수(0.051원)부터 1,330원처럼 큰 수까지 보기 좋게 */
  function fmtInv(v) {
    if (!(v > 0)) return '';
    var dec = v >= 100 ? 0 : (v >= 1 ? 2 : (v >= 0.1 ? 3 : 4));
    var n = Number(v.toFixed(dec));
    var s = String(n);
    var d = s.indexOf('.') >= 0 ? s.length - s.indexOf('.') - 1 : 0;
    return TL.formatNumber(n, d);
  }

  /* ================================================================== *
   *  상태
   * ================================================================== */

  function readStoredState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return TL.normalizeState(parsed);
    } catch (e) { return null; }
  }

  var stored = readStoredState();
  var firstRun = stored === null;
  var state = stored || TL.createExampleState();

  var ui = {
    view: 'list',
    filterRegion: 'all',
    filterMethod: 'all',
    expenseForm: null,
    tripForm: null,
    lastDeleted: null,
    lastPayer: null,
    shareUrl: '',
    pendingImport: null
  };
  var confirmResolve = null;
  var sheetStack = [];
  var deferredInstallPrompt = null;
  var ocrState = { busy: false, cancelled: false };
  var tessPromise = null;

  /* 실시간 환율: 한 번 불러온 값은 30분 동안 다시 씁니다(칩을 여러 번 눌러도 요청은 한 번) */
  var FX_STALE_MS = 30 * 60 * 1000;
  var FX_FAIL_MSG = '실시간 환율을 못 불러와서 참고 환율을 넣었어요';
  var liveFx = { data: null, at: 0, pending: null };

  function persist() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
      return true;
    } catch (e) { return false; }
  }

  function currentTrip() {
    if (!state.activeTripId) return null;
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === state.activeTripId) return state.trips[i];
    return state.trips.length ? state.trips[0] : null;
  }
  function findTrip(id) {
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === id) return state.trips[i];
    return null;
  }
  function findExpense(trip, id) {
    if (!trip) return null;
    for (var i = 0; i < trip.expenses.length; i++) if (trip.expenses[i].id === id) return trip.expenses[i];
    return null;
  }
  function isDomesticTrip(trip) {
    if (!trip) return false;
    return trip.currency === 'KRW' && TL.computeSummary(trip).localCount === 0;
  }

  /* ================================================================== *
   *  토스트
   * ================================================================== */
  var toastTimer = null;
  function showToast(text, opts) {
    opts = opts || {};
    var el = $('toast');
    var btn = $('toastAction');
    $('toastText').textContent = text;
    if (opts.actionLabel && opts.onAction) {
      btn.textContent = opts.actionLabel;
      btn.classList.remove('hidden');
      btn.onclick = function () { hideToast(); opts.onAction(); };
    } else {
      btn.classList.add('hidden');
      btn.onclick = null;
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.duration || 2600);
  }
  function hideToast() { $('toast').classList.remove('show'); }

  function flash(el) {
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 800);
  }

  /* ================================================================== *
   *  시트(모달) 관리 — 뒤로 가기 버튼과 연동
   * ================================================================== */
  function openSheet(id, opts) {
    opts = opts || {};
    var el = $(id);
    if (!el || el.classList.contains('open')) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    var entry = { id: id, el: el, onClose: opts.onClose || null };
    sheetStack.push(entry);
    el.style.zIndex = String(60 + sheetStack.length * 2);
    try { history.pushState({ tlSheet: id }, ''); } catch (e) { /* noop */ }
    document.documentElement.classList.add('no-scroll');
    var focusTarget;
    if ('focus' in opts) focusTarget = opts.focus;
    else focusTarget = el.querySelector('[data-autofocus]') || el.querySelector('input:not([type="file"]), select, button');
    if (focusTarget) {
      setTimeout(function () {
        if (el.classList.contains('open')) {
          try { focusTarget.focus({ preventScroll: true }); } catch (e) { /* noop */ }
        }
      }, 80);
    }
  }

  function detachSheet(entry) {
    entry.el.classList.remove('open');
    entry.el.setAttribute('aria-hidden', 'true');
    entry.el.style.zIndex = '';
    if (entry.onClose) { try { entry.onClose(); } catch (e) { /* noop */ } }
  }

  function closeTopSheet(fromPop) {
    var top = sheetStack.pop();
    if (!top) return;
    detachSheet(top);
    if (!sheetStack.length) document.documentElement.classList.remove('no-scroll');
    if (!fromPop) { try { history.back(); } catch (e) { /* noop */ } }
  }

  function closeAllSheets() {
    var n = sheetStack.length;
    if (!n) return;
    while (sheetStack.length) detachSheet(sheetStack.pop());
    document.documentElement.classList.remove('no-scroll');
    try { history.go(-n); } catch (e) { /* noop */ }
  }

  window.addEventListener('popstate', function (e) {
    if (!sheetStack.length) return;
    var top = sheetStack[sheetStack.length - 1];
    var st = e.state;
    if (st && st.tlSheet === top.id) return; /* 위 시트가 닫히면서 돌아온 정상 상태 */
    closeTopSheet(true);
  });

  /* ================================================================== *
   *  메인 화면 렌더링
   * ================================================================== */

  function renderAll() {
    var trip = currentTrip();
    document.body.classList.toggle('no-trip', !trip);
    $('emptyState').classList.toggle('hidden', !!trip);
    $('tripArea').classList.toggle('hidden', !trip);
    $('bottombar').classList.toggle('hidden', !trip);
    if (!trip) return;
    renderTripSwitch(trip);
    renderHero(trip);
    renderFilters(trip);
    renderList(trip);
    applyView();
    if (ui.view === 'stats') renderStats(trip);
    else if (ui.view === 'settle') renderSettle(trip);
  }

  function renderTripSwitch(trip) {
    $('tripSwitchName').textContent = trip.name;
    $('tripSwitchMeta').textContent = fmtDot(trip.startDate) + ' – ' + fmtDot(trip.endDate) + ' · ' + trip.currency;
  }

  function renderHero(trip) {
    var s = TL.computeSummary(trip);
    $('heroTotalNum').textContent = TL.formatNumber(s.totalKRW, 0);
    $('heroDays').textContent = TL.stayLabel(trip);
    $('heroExampleBar').classList.toggle('hidden', !trip.isExample);

    var domestic = isDomesticTrip(trip);
    $('heroSplit').classList.toggle('hidden', domestic);
    $('heroSplitBar').classList.toggle('hidden', domestic || s.totalKRW <= 0);
    $('heroDomesticNote').classList.toggle('hidden', !domestic);

    if (!domestic) {
      $('heroKr').textContent = TL.formatKRW(s.krTotal);
      $('heroKrPct').textContent = s.totalKRW > 0 ? '전체의 ' + s.region.kr.pct + '%' : '아직 없음';
      $('heroLocal').textContent = TL.formatKRW(s.localKRW);
      var parts = s.localByCurrency.filter(function (c) { return c.amount > 0; }).map(function (c) { return TL.formatMoney(c.amount, c.currency); });
      $('heroLocalSub').textContent = parts.length ? parts.join(' + ') : '아직 없음';
      var krPct = s.totalKRW > 0 ? s.region.kr.pct : 50;
      var localPct = s.totalKRW > 0 ? s.region.local.pct : 50;
      $('heroSplitKr').style.width = krPct + '%';
      $('heroSplitLocal').style.width = localPct + '%';
    }
  }

  function renderFilters(trip) {
    var s = TL.computeSummary(trip);
    var showRegion = trip.currency !== 'KRW' || s.localCount > 0;
    $('regionFilter').classList.toggle('hidden', !showRegion);

    if (ui.filterRegion !== 'all' && (!showRegion || !s.localCount && ui.filterRegion === 'local')) ui.filterRegion = 'all';

    var regions = [{ v: 'all', label: '전체' }].concat(TL.REGIONS.map(function (r) { return { v: r.key, label: r.label }; }));
    $('regionFilter').innerHTML = regions.map(function (r) {
      var active = ui.filterRegion === r.v;
      return '<button type="button" class="chip' + (active ? ' active' : '') + '" data-filter-region="' + r.v + '" aria-pressed="' + active + '">' + r.label + '</button>';
    }).join('');

    var methods = [{ v: 'all', label: '결제수단 전체' }].concat(TL.METHODS.map(function (m) { return { v: m.key, label: m.label }; }));
    $('methodFilter').innerHTML = methods.map(function (m) {
      var active = ui.filterMethod === m.v;
      var dot = m.v === 'all' ? '' : '<span class="dot" style="background:' + (active ? '#fff' : METHOD_COLOR[m.v]) + '"></span>';
      return '<button type="button" class="chip' + (active ? ' active' : '') + '" data-filter-method="' + m.v + '" aria-pressed="' + active + '">' + dot + m.label + '</button>';
    }).join('');
  }

  function expenseHTML(e, trip) {
    var cat = TL.CATEGORY_MAP[e.category] || { label: e.category };
    var met = TL.METHOD_MAP[e.method] || { label: e.method };
    var isLocal = e.region === 'local';
    var code = isLocal ? (e.currency || trip.currency) : 'KRW';
    var main = TL.formatMoney(e.amount, code);
    var sub = '', subClass = '';
    if (isLocal) {
      if (TL.expenseHasRate(e, trip)) sub = TL.formatKRW(TL.expenseKRW(e, trip));
      else { sub = '환율 필요'; subClass = ' warn'; }
    }
    /* 참여자가 2명 이상이면 누가 결제했는지 메모 줄 앞에 작게 */
    var who = '';
    var parts = trip.participants || [];
    if (parts.length >= 2) {
      var payer = null;
      for (var pi = 0; pi < parts.length; pi++) if (parts[pi].id === e.payer) { payer = parts[pi]; break; }
      if (!payer) payer = parts[0];
      who = payer.name + ' 결제';
    }
    var memoText = who ? (who + (e.memo ? ' · ' + e.memo : '')) : (e.memo || '');
    return '<button type="button" class="exp" data-action="edit-expense" data-id="' + esc(e.id) + '" aria-label="' + esc(cat.label + ' ' + main + (memoText ? ' ' + memoText : '') + ' 수정') + '">' +
      '<span class="exp-icon cat-' + e.category + '"><svg class="icon"><use href="#i-' + (CAT_ICON[e.category] || 'more') + '"/></svg></span>' +
      '<span class="exp-main">' +
        '<span class="exp-line1"><span class="exp-cat">' + esc(cat.label) + '</span>' +
          '<span class="pill method-' + e.method + '"><i></i>' + esc(met.label) + '</span>' +
          (e.excludeFromSettlement === true ? '<span class="pill excl-pill">정산 제외</span>' : '') +
          (e.receipt ? '<span class="exp-rc" aria-label="영수증 사진 있음"><svg class="icon"><use href="#i-receipt"/></svg></span>' : '') +
        '</span>' +
        (memoText ? '<span class="exp-memo">' + esc(memoText) + '</span>' : '') +
      '</span>' +
      '<span class="exp-amt"><span class="exp-amt-main">' + main + '</span>' + (sub ? '<span class="exp-amt-sub' + subClass + '">' + sub + '</span>' : '') + '</span>' +
    '</button>';
  }

  function renderList(trip) {
    var listEl = $('expenseList');
    var summaryEl = $('filterSummary');
    $('filters').classList.toggle('hidden', !trip.expenses.length);

    if (!trip.expenses.length) {
      summaryEl.textContent = '';
      listEl.innerHTML = '<div class="no-data"><svg class="icon"><use href="#i-receipt"/></svg><b>아직 기록한 지출이 없어요</b>지출 추가를 눌러 첫 지출을 적어 보세요.<br>영수증 사진으로 금액을 찾아 넣을 수도 있어요.' +
        '<div><button class="btn primary" type="button" data-action="add-expense"><svg class="icon"><use href="#i-plus"/></svg>지출 추가</button></div></div>';
      return;
    }
    var filtered = TL.filterExpenses(trip.expenses, { region: ui.filterRegion, method: ui.filterMethod });
    var isFiltered = ui.filterRegion !== 'all' || ui.filterMethod !== 'all';
    var total = filtered.reduce(function (a, e) { return a + TL.expenseKRW(e, trip); }, 0);
    summaryEl.innerHTML = (isFiltered ? '<b>' + filtered.length + '건</b> · ' : '전체 <b>' + filtered.length + '건</b> · ') + TL.formatKRW(total);

    if (!filtered.length) {
      listEl.innerHTML = '<div class="no-data"><b>조건에 맞는 지출이 없어요</b>필터를 바꾸거나 전체로 돌려 보세요.' +
        '<div><button class="btn soft" type="button" data-action="clear-filters">필터 풀기</button></div></div>';
      return;
    }
    var groups = TL.groupByDate(filtered, trip);
    var dayCount = TL.tripDayCount(trip);
    listEl.innerHTML = groups.map(function (g) {
      var d = g.date;
      var idx = TL.daysBetween(trip.startDate, d) + 1;
      var inTrip = idx >= 1 && idx <= dayCount;
      var head = '<div class="day-head"><span class="day-date">' + (+d.slice(5, 7)) + '.' + d.slice(8, 10) +
        '<span class="dow">(' + TL.weekdayOf(d) + ')</span>' + (inTrip ? '<span class="dnum">' + idx + '일차</span>' : '') + '</span>' +
        '<span class="day-sum">' + TL.formatKRW(g.krw) + '</span></div>';
      var items = g.items.map(function (e) { return expenseHTML(e, trip); }).join('');
      return '<section class="day" aria-label="' + d + '">' + head + '<div class="group-card">' + items + '</div></section>';
    }).join('');
  }

  function applyView() {
    var list = ui.view === 'list', stats = ui.view === 'stats', settle = ui.view === 'settle';
    $('viewList').classList.toggle('hidden', !list);
    $('viewStats').classList.toggle('hidden', !stats);
    $('viewSettle').classList.toggle('hidden', !settle);
    $('segList').setAttribute('aria-selected', list ? 'true' : 'false');
    $('segStats').setAttribute('aria-selected', stats ? 'true' : 'false');
    $('segSettle').setAttribute('aria-selected', settle ? 'true' : 'false');
  }
  function setView(v) {
    ui.view = v === 'stats' ? 'stats' : (v === 'settle' ? 'settle' : 'list');
    applyView();
    var t = currentTrip();
    if (ui.view === 'stats' && t) renderStats(t);
    else if (ui.view === 'settle' && t) renderSettle(t);
  }

  function legendRow(color, name, sub, krw, pct) {
    return '<div class="legend-row"><span class="legend-dot" style="--c:' + color + '"></span>' +
      '<span class="legend-name">' + name + (sub ? '<small>' + sub + '</small>' : '') + '</span>' +
      '<span class="legend-val">' + TL.formatKRW(krw) + '</span><span class="legend-pct">' + pct + '%</span></div>';
  }

  function renderStats(trip) {
    var host = $('statsBody');
    if (!trip.expenses.length) {
      host.innerHTML = '<div class="no-data"><svg class="icon"><use href="#i-chart"/></svg><b>아직 보여 드릴 통계가 없어요</b>지출을 추가하면 카테고리·결제수단·날짜별로 모아 보여 드려요.</div>';
      return;
    }
    var s = TL.computeSummary(trip);
    var html = '';

    /* 카테고리별 */
    var maxCat = s.categories.length ? s.categories[0].krw : 1;
    html += '<section class="stat-card" aria-label="카테고리별 지출"><div class="stat-head"><h3 class="stat-title">카테고리별</h3><span class="stat-sub">' + s.count + '건 · ' + TL.formatKRW(s.totalKRW) + '</span></div>';
    if (!s.categories.length) html += '<p class="stat-sub">금액이 있는 지출이 아직 없어요.</p>';
    s.categories.forEach(function (c) {
      var w = maxCat > 0 ? Math.max(2, Math.round(c.krw / maxCat * 100)) : 0;
      html += '<div class="cat-row cat-' + c.key + '"><span class="cat-ico"><svg class="icon"><use href="#i-' + (CAT_ICON[c.key] || 'more') + '"/></svg></span>' +
        '<span class="cat-name">' + c.label + '</span>' +
        '<span class="cat-val">' + TL.formatKRW(c.krw) + '<small>' + c.pct + '%</small></span>' +
        '<span class="bar"><i style="width:' + w + '%"></i></span></div>';
    });
    html += '</section>';

    /* 결제수단별 */
    var withM = s.methods.filter(function (m) { return m.krw > 0; });
    html += '<section class="stat-card" aria-label="결제수단별 지출"><div class="stat-head"><h3 class="stat-title">결제수단별</h3><span class="stat-sub">현금 · 카드 · QR</span></div>';
    if (withM.length) {
      html += '<div class="stack" aria-hidden="true">' + withM.map(function (m) { return '<i style="width:' + m.pct + '%;background:' + METHOD_COLOR[m.key] + '"></i>'; }).join('') + '</div>';
    }
    TL.METHODS.forEach(function (mm) {
      var m = s.methods.filter(function (x) { return x.key === mm.key; })[0];
      html += legendRow(METHOD_COLOR[mm.key], mm.label, m.count ? m.count + '건' : '0건', m.krw, m.pct);
    });
    html += '</section>';

    /* 한국 vs 현지 */
    var showRegion = trip.currency !== 'KRW' || s.localCount > 0;
    if (showRegion) {
      html += '<section class="stat-card" aria-label="한국 결제와 현지 결제"><div class="stat-head"><h3 class="stat-title">한국 결제 vs 현지 결제</h3><span class="stat-sub">원화 환산 기준</span></div>';
      var segs = [];
      if (s.krTotal > 0) segs.push('<i style="width:' + s.region.kr.pct + '%;background:' + REGION_COLOR.kr + '"></i>');
      if (s.localKRW > 0) segs.push('<i style="width:' + s.region.local.pct + '%;background:' + REGION_COLOR.local + '"></i>');
      if (segs.length) html += '<div class="stack" aria-hidden="true">' + segs.join('') + '</div>';
      html += legendRow(REGION_COLOR.kr, '한국 결제', s.krCount + '건', s.krTotal, s.region.kr.pct);
      var localSub = s.localCount + '건';
      if (s.localByCurrency.length) localSub += ' · ' + s.localByCurrency.map(function (c) { return TL.formatMoney(c.amount, c.currency); }).join(' + ');
      html += legendRow(REGION_COLOR.local, '현지 결제', localSub, s.localKRW, s.region.local.pct);
      if (s.missingRate.length) html += '<p class="ocr-note">환율이 없는 통화(' + esc(s.missingRate.join(', ')) + ')는 원화 합계에서 빠져 있어요. 여행 정보에서 환율을 넣어 주세요.</p>';
      html += '</section>';
    }

    /* 날짜별 */
    var days = s.days;
    if (days.length) {
      var maxDay = days.reduce(function (m, d) { return Math.max(m, d.krw); }, 0);
      var top = days.reduce(function (a, b) { return b.krw > a.krw ? b : a; }, days[0]);
      var step = Math.ceil(days.length / 8);
      html += '<section class="stat-card" aria-label="날짜별 지출"><div class="stat-head"><h3 class="stat-title">날짜별 지출</h3><span class="stat-sub">' + days.length + '일 기록</span></div><div class="daychart">';
      days.forEach(function (d, i) {
        var h = maxDay > 0 ? Math.max(4, Math.round(d.krw / maxDay * 100)) : 4;
        var showLbl = days.length <= 8 || i % step === 0 || i === days.length - 1;
        html += '<div class="daycol" title="' + d.date + ' ' + TL.formatKRW(d.krw) + '"><div class="daybar-wrap"><div class="daybar' + (d.krw > 0 ? '' : ' zero') + '" style="height:' + h + '%"></div></div>' +
          '<span class="daylbl">' + (showLbl ? fmtMD(d.date) : '') + '</span></div>';
      });
      html += '</div><p class="daychart-note">가장 많이 쓴 날은 <b>' + fmtMD(top.date) + ' (' + TL.weekdayOf(top.date) + ')</b> · ' + TL.formatKRW(top.krw) + '</p></section>';
    }

    host.innerHTML = html;
  }

  /* ================================================================== *
   *  정산 탭 — 참여자 관리 · 1/N 정산 · 카톡 공유 · 공유 링크
   * ================================================================== */

  function canNativeShare() {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  }

  function copyText(text) {
    return new Promise(function (resolve) {
      function fallback() {
        try {
          var ta = document.createElement('textarea');
          ta.value = text; ta.setAttribute('readonly', '');
          ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.left = '0'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
          var ok = document.execCommand('copy');
          ta.remove();
          resolve(!!ok);
        } catch (e) { resolve(false); }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, fallback);
      } else fallback();
    });
  }

  function participantInitial(name) {
    var s = String(name || '').trim();
    return s ? s.charAt(0) : '?';
  }

  function renderSettle(trip) {
    var host = $('settleBody');
    if (!host) return;
    var parts = trip.participants || [];
    var html = '';

    /* 함께한 사람 관리 카드 */
    html += '<section class="stat-card settle-card" aria-label="함께한 사람">' +
      '<div class="stat-head"><h3 class="stat-title">함께한 사람</h3><span class="stat-sub">' + (parts.length ? parts.length + '명 · 이름을 고치거나 뺄 수 있어요' : '아직 없어요') + '</span></div>' +
      (parts.length ? '<div class="pa-list">' + parts.map(function (p) {
        return '<div class="pa-row"><span class="pa-avatar" aria-hidden="true">' + esc(participantInitial(p.name)) + '</span>' +
          '<input class="pa-name-input" type="text" maxlength="' + TL.PARTICIPANT_NAME_MAX + '" value="' + esc(p.name) + '" data-pa-input="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' 이름 수정" autocomplete="off">' +
          '<button class="icon-btn sm" type="button" data-settle-action="remove-participant" data-id="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' 빼기"><svg class="icon"><use href="#i-close"/></svg></button></div>';
      }).join('') + '</div>' : '') +
      '<div class="pa-add-row"><input class="input" id="settlePaInput" type="text" maxlength="' + TL.PARTICIPANT_NAME_MAX + '" placeholder="이름 (예: 친구A)" enterkeyhint="done" autocomplete="off" aria-label="함께한 사람 이름"><button class="btn soft" type="button" data-settle-action="add-participant"><svg class="icon"><use href="#i-plus"/></svg>추가</button></div>' +
      '<p class="field-error" id="settlePaErr"></p>' +
    '</section>';

    if (parts.length < 2) {
      var solo = parts.length === 1 ? parts[0] : null;
      if (solo && solo.name !== TL.SELF_NAME) {
        /* '나' 없이 1명만 들어 있는 여행 — 원탭으로 '나'를 넣어 2명 정산을 연다 */
        html += '<div class="no-data"><svg class="icon"><use href="#i-users"/></svg>' +
          '<b>현재 ' + esc(solo.name) + ' 1명만 들어 있어요.</b>' +
          '<strong>' + "'나'" + '</strong>를 추가하면 2명 정산을 바로 계산해요.' +
          '<div><button class="btn primary" type="button" data-settle-action="add-self"><svg class="icon"><use href="#i-plus"/></svg>' + "'나' 추가하고 바로 정산하기" + '</button></div></div>';
      } else {
        html += '<div class="no-data"><svg class="icon"><use href="#i-users"/></svg><b>같이 간 사람을 추가하면 1/N 정산을 자동으로 계산해요</b>위에 이름을 넣고 <strong>추가</strong>를 누르면 누가 누구에게 얼마 보낼지 바로 알려 드려요.' +
          '<div><button class="btn primary" type="button" data-settle-action="focus-add"><svg class="icon"><use href="#i-plus"/></svg>함께한 사람 추가</button></div></div>';
      }
      host.innerHTML = html;
      return;
    }

    var s = TL.computeSettlement(trip);
    var doneList = Array.isArray(trip.settledTransfers) ? trip.settledTransfers : [];

    /* 총액 · 1인당 평균 카드 */
    html += '<section class="settle-total-card" aria-label="정산 요약">' +
      '<p class="settle-kicker">나눠낼 총액 (원화 기준)</p>' +
      '<p class="settle-total">' + TL.formatNumber(s.totalKRW, 0) + '<span>원</span></p>' +
      '<div class="settle-facts">' +
        '<div><span>1인당 평균</span><strong>' + TL.formatKRW(s.perPerson) + '</strong></div>' +
        '<div><span>참여자</span><strong>' + s.participantCount + '명</strong></div>' +
        '<div><span>지출</span><strong>' + s.count + '건</strong></div>' +
      '</div>' +
      (s.excludedCount > 0 ? '<p class="settle-excluded">정산 제외 ' + s.excludedCount + '건 · ' + TL.formatKRW(s.excludedKRW) + '</p>' : '') +
    '</section>';

    /* 누가 누구에게 얼마 */
    html += '<section class="stat-card" aria-label="보낼 돈"><div class="stat-head"><h3 class="stat-title">누가 누구에게</h3><span class="stat-sub">' +
      (s.transfers.length ? '최소 ' + s.transfers.length + '번 송금 · 완료 체크는 이 기기에만 저장' : '정산 완료') + '</span></div>';
    if (!s.transfers.length) {
      var doneMsg = (s.count === 0 && s.excludedCount > 0) ? '정산에서 제외한 지출만 있어요. 정산할 돈이 없어요.' : '정산할 돈이 없어요. 모두 똑같이 냈어요.';
      html += '<div class="settle-done-note"><svg class="icon"><use href="#i-check"/></svg><span>' + doneMsg + '</span></div>';
    } else {
      html += '<div class="transfer-list">' + s.transfers.map(function (t) {
        var done = doneList.indexOf(t.key) !== -1;
        return '<div class="transfer-row' + (done ? ' done' : '') + '">' +
          '<button type="button" class="transfer-check" role="checkbox" aria-checked="' + (done ? 'true' : 'false') + '" aria-label="' + esc(t.fromName + ' → ' + t.toName + ' ' + TL.formatKRW(t.amount) + ' 송금 완료') + '" data-settle-action="toggle-transfer" data-key="' + esc(t.key) + '"><svg class="icon"><use href="#i-check"/></svg></button>' +
          '<div class="transfer-body"><p class="transfer-who"><b>' + esc(t.fromName) + '</b><svg class="icon"><use href="#i-arrow-right"/></svg><b>' + esc(t.toName) + '</b>' +
            (done ? '<span class="transfer-state">송금 완료</span>' : '') + '</p>' +
          '<p class="transfer-amt">' + TL.formatKRW(t.amount) + '</p></div></div>';
      }).join('') + '</div>';
    }
    html += '</section>';

    /* 사람별 요약표 */
    html += '<section class="stat-card" aria-label="사람별 정산"><div class="stat-head"><h3 class="stat-title">사람별 정산</h3><span class="stat-sub">단위: 원 · 원화 환산 기준</span></div>' +
      '<table class="settle-table"><thead><tr><th>이름</th><th>낸 돈</th><th>부담할 돈</th><th>차액</th></tr></thead><tbody>' +
      s.people.map(function (p) {
        var cls = p.balance > 0 ? 'plus' : (p.balance < 0 ? 'minus' : 'zero');
        var sign = p.balance > 0 ? '+' : (p.balance < 0 ? '-' : '');
        var label = p.balance > 0 ? '받을 돈' : (p.balance < 0 ? '보낼 돈' : '없음');
        return '<tr><th scope="row">' + esc(p.name) + '</th><td>' + TL.formatNumber(p.paid, 0) + '</td><td>' + TL.formatNumber(p.share, 0) + '</td>' +
          '<td class="diff ' + cls + '"><b>' + sign + TL.formatNumber(Math.abs(p.balance), 0) + '</b><small>' + label + '</small></td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="field-hint">부담할 돈은 지출마다 나눌 사람 수로 똑같이 나눈 금액이에요. 나눠떨어지지 않는 1원은 결제자 쪽에 붙여 합계가 딱 맞아요.</p></section>';

    /* 공유 */
    html += '<section class="settle-share" aria-label="공유">' +
      '<button class="btn soft block" type="button" data-settle-action="copy-summary"><svg class="icon"><use href="#i-receipt"/></svg>정산 요약 복사 (카톡 공유용)</button>' +
      (canNativeShare() ? '<button class="btn soft block" type="button" data-settle-action="share-summary"><svg class="icon"><use href="#i-share"/></svg>공유 시트로 보내기</button>' : '') +
      '<button class="btn primary block" type="button" data-settle-action="share-link"><svg class="icon"><use href="#i-link"/></svg>여행 링크 공유하기</button>' +
      '<p class="share-note"><svg class="icon inline"><use href="#i-info"/></svg><span>링크를 열면 받은 사람 폰에 따로 저장돼요 (실시간 동시 편집은 안 됨)</span></p>' +
    '</section>';

    host.innerHTML = html;
  }

  function settleAddParticipant(trip) {
    var input = $('settlePaInput');
    var res = TL.addParticipantWithSelf(trip, input ? input.value : '');
    if (!res.ok) {
      var err = $('settlePaErr');
      if (err) err.textContent = res.error;
      if (input) input.focus();
      return;
    }
    trip.updatedAt = Date.now();
    persist();
    renderAll();
    var next = $('settlePaInput');
    if (next) next.focus();
    showToast(res.addedSelf
      ? "'나'도 함께 넣어 2명 정산을 켰어요! 이름은 바꿀 수 있어요"
      : '함께한 사람에 ' + res.participant.name + ' 추가했어요', res.addedSelf ? { duration: 3400 } : undefined);
  }

  /* '나' 없이 1명만 있는 여행에서 원탭으로 '나'를 맨 앞에 추가 */
  function settleAddSelf(trip) {
    var res = TL.addSelfParticipant(trip);
    if (!res.ok) { showToast(res.error, { duration: 2800 }); return; }
    trip.updatedAt = Date.now();
    persist();
    renderAll();
    showToast("'나'도 함께 넣어 2명 정산을 켰어요! 이름은 바꿀 수 있어요", { duration: 3400 });
  }

  function requestRemoveParticipant(trip, id) {
    var p = TL.findParticipant(trip, id);
    if (!p) return;
    var paidCount = trip.expenses.filter(function (e) { return e.payer === id && e.excludeFromSettlement !== true; }).length;
    confirmDialog({
      title: '함께한 사람에서 뺄까요?',
      message: '‘' + p.name + '’을 빼면 이 사람이 결제한 지출' + (paidCount ? ' ' + paidCount + '건' : '') + '은 첫 번째 참여자 결제로 바뀌고, 나눌 사람에서도 빠져요.',
      okLabel: '빼기', danger: true
    }).then(function (ok) {
      if (!ok) return;
      var t = currentTrip();
      if (!t) return;
      TL.removeParticipant(t, id);
      t.updatedAt = Date.now();
      persist();
      renderAll();
      showToast('함께한 사람에서 뺐어요');
    });
  }

  function toggleTransferDone(trip, key) {
    if (!key) return;
    if (!Array.isArray(trip.settledTransfers)) trip.settledTransfers = [];
    var i = trip.settledTransfers.indexOf(key);
    if (i >= 0) trip.settledTransfers.splice(i, 1); else trip.settledTransfers.push(key);
    persist();
    renderSettle(trip);
  }

  function copySettlementSummary(trip) {
    if (!trip) return;
    if (!(trip.participants || []).length || trip.participants.length < 2) {
      showToast('함께한 사람이 2명 이상일 때 정산 요약을 만들 수 있어요');
      return;
    }
    var text = TL.buildSettlementText(trip);
    copyText(text).then(function (ok) {
      showToast(ok ? '정산 요약을 복사했어요. 카톡에 붙여넣어 보내세요' : '복사하지 못했어요. 잠시 후 다시 해 주세요', { duration: 3000 });
    });
  }

  function nativeShareSummary(trip) {
    if (!trip || !canNativeShare()) return;
    try {
      navigator.share({ title: trip.name + ' 정산', text: TL.buildSettlementText(trip) }).catch(function () { /* 취소 포함 */ });
    } catch (e) { showToast('공유 시트를 열지 못했어요'); }
  }

  function startShareLink() {
    var trip = currentTrip();
    if (!trip) { showToast('공유할 여행이 없어요'); return; }
    showToast('공유 링크를 만드는 중…', { duration: 1400 });
    TL.encodeShareCode(trip).then(function (code) {
      var url = TL.shareUrl(location.href, code);
      ui.shareUrl = url;
      openShareSheet(url, trip);
    }).catch(function () { showToast('공유 링크를 만들지 못했어요'); });
  }

  function openShareSheet(url, trip) {
    var tooLong = url.length > TL.SHARE_MAX_URL;
    $('shareUrlBox').value = url;
    $('shareUrlBox').classList.toggle('is-long', tooLong);
    $('shareAlt').classList.toggle('hidden', !tooLong);
    $('btnShareCopy').classList.toggle('hidden', tooLong);
    $('btnShareNative').classList.toggle('hidden', tooLong || !canNativeShare());
    if (tooLong) {
      $('shareLead').textContent = '링크가 너무 길어요 (' + TL.formatNumber(url.length, 0) + '자). 카톡에서 잘릴 수 있어요 (권장 ' + TL.formatNumber(TL.SHARE_MAX_URL, 0) + '자 이하). 대신 아래 방법으로 보내 보세요.';
    } else {
      $('shareLead').textContent = '여행 링크를 만들었어요 (' + TL.formatNumber(url.length, 0) + '자). 카톡에 붙여넣어 보내 보세요.';
    }
    openSheet('shareSheet');
  }

  function openImportSheet(trip) {
    ui.pendingImport = trip;
    var sum = TL.computeSummary(trip);
    $('importName').textContent = trip.name;
    $('importMeta').textContent = fmtDot(trip.startDate) + ' – ' + fmtDot(trip.endDate) + ' · ' + trip.expenses.length + '건 · ' + TL.formatKRW(sum.totalKRW);
    $('importPeople').textContent = trip.participants.length ? ('함께한 사람: ' + trip.participants.map(function (p) { return p.name; }).join(', ')) : '혼자 여행';
    openSheet('importSheet', { onClose: function () { ui.pendingImport = null; } });
  }

  function importPendingTrip() {
    var trip = ui.pendingImport;
    if (!trip) return;
    state.trips.push(trip);
    state.activeTripId = trip.id;
    ui.filterRegion = 'all'; ui.filterMethod = 'all';
    ui.pendingImport = null;
    ui.view = 'list';
    persist();
    closeAllSheets();
    renderAll();
    showToast('공유받은 여행을 내 목록에 추가했어요', { duration: 3000 });
  }

  /* 주소의 #share=... 링크를 읽어 가져오기 확인 시트를 띄운다 (내 데이터는 건드리지 않음) */
  function importFromHash() {
    var code = TL.shareCodeFromHash(location.hash);
    if (!code) return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* noop */ }
    TL.decodeShareCode(code).then(function (payload) {
      var trip = payload ? TL.payloadToTrip(payload) : null;
      if (!trip) { showToast('공유 링크를 읽을 수 없어요. 링크가 잘렸는지 확인해 주세요', { duration: 3600 }); return; }
      openImportSheet(trip);
    });
  }

  /* ================================================================== *
   *  지출 추가/수정
   * ================================================================== */

  var ocr = { busy: false };

  function defaultExpenseDate(trip) {
    var today = TL.todayStr();
    if (trip && today >= trip.startDate && today <= trip.endDate) return today;
    return trip ? trip.startDate : today;
  }

  function newOcrSlot() {
    return { busy: false, cancelled: false, status: '', progress: 0, raw: '', done: false };
  }

  function openExpenseSheet(mode, opts) {
    opts = opts || {};
    var trip = currentTrip();
    if (!trip) return;
    stopOcr();
    var parts = trip.participants || [];
    var defaultPayer = null;
    if (parts.length) {
      defaultPayer = parts[0].id;
      for (var lp = 0; lp < parts.length; lp++) if (parts[lp].id === ui.lastPayer) { defaultPayer = ui.lastPayer; break; }
    }
    var form;
    if (mode === 'edit') {
      var exp = findExpense(trip, opts.expenseId);
      if (!exp) return;
      var code = exp.region === 'kr' ? 'KRW' : (exp.currency || trip.currency);
      var expPayer = null;
      if (exp.payer) for (var ep = 0; ep < parts.length; ep++) if (parts[ep].id === exp.payer) { expPayer = exp.payer; break; }
      form = {
        mode: 'edit', id: exp.id, region: exp.region === 'kr' ? 'kr' : 'local',
        entryCurrency: (exp.region === 'local' && code !== 'KRW') ? 'local' : 'kr',
        amountText: TL.formatNumber(exp.amount, TL.currencyInfo(code).decimals),
        date: exp.date, category: exp.category, method: exp.method, memo: exp.memo || '',
        payer: expPayer || defaultPayer,
        split: Array.isArray(exp.split) && exp.split.length ? exp.split.slice() : null,
        excludeFromSettlement: exp.excludeFromSettlement === true,
        receipt: exp.receipt ? { thumb: exp.receipt.img } : null, saveReceipt: true,
        currency: code, ocr: newOcrSlot()
      };
    } else {
      var domestic = trip.currency === 'KRW';
      var region = domestic ? 'kr' : (state.prefs.region === 'kr' ? 'kr' : 'local');
      form = {
        mode: 'new', id: null, region: region,
        entryCurrency: region === 'kr' ? 'kr' : 'local',
        amountText: '', date: defaultExpenseDate(trip), category: state.prefs.category || 'food',
        method: state.prefs.method || 'card', memo: '',
        payer: defaultPayer, split: null, excludeFromSettlement: false,
        receipt: null, saveReceipt: true,
        currency: region === 'kr' ? 'KRW' : trip.currency, ocr: newOcrSlot()
      };
    }
    ui.expenseForm = form;
    $('expenseSheetTitle').textContent = mode === 'edit' ? '지출 수정' : '지출 추가';
    buildExpenseStatic(trip, form);
    resetOcrUi();
    renderExpenseForm();
    openSheet('expenseSheet', {
      focus: opts.scan ? null : $('amountInput'),
      onClose: function () { stopOcr(); ui.expenseForm = null; }
    });
    if (opts.scan) {
      try { $('rcLibInput').click(); } catch (e) { /* noop */ }
    }
  }

  function buildExpenseStatic(trip, form) {
    var domestic = isDomesticTrip(trip);
    $('regionBlock').classList.toggle('hidden', domestic);
    $('regionLocalBtn').textContent = '현지 결제 · ' + trip.currency;
    $('regionKrBtn').textContent = '한국 결제 · 원';

    $('catChips').innerHTML = TL.CATEGORIES.map(function (c) {
      return '<button type="button" class="cat-chip" data-cat="' + c.key + '" aria-pressed="false"><svg class="icon"><use href="#i-' + CAT_ICON[c.key] + '"/></svg>' + c.label + '</button>';
    }).join('');
    $('methodChips').innerHTML = TL.METHODS.map(function (m) {
      return '<button type="button" class="method-chip" data-method="' + m.key + '" aria-pressed="false"><svg class="icon"><use href="#i-' + METHOD_ICON[m.key] + '"/></svg>' + m.label + '</button>';
    }).join('');
  }

  function toggleGroup(host, attr, value) {
    var kids = host.children;
    for (var i = 0; i < kids.length; i++) {
      var on = kids[i].getAttribute(attr) === value;
      kids[i].classList.toggle('active', on);
      if (kids[i].hasAttribute('aria-pressed')) kids[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function renderExpenseForm() {
    var trip = currentTrip();
    var f = ui.expenseForm;
    if (!trip || !f) return;
    var domestic = isDomesticTrip(trip);
    var localCode = f.currency || trip.currency;

    $('regionBlock').classList.toggle('hidden', domestic);
    toggleGroup($('regionSeg'), 'data-region', f.region);
    $('regionHint').textContent = f.region === 'local'
      ? '현지에서 쓴 ' + localCode + ' 금액을 넣으면 환율로 바꾼 원화를 바로 보여 드려요.'
      : '항공·숙소·사전 티켓처럼 원화로 결제한 금액이에요.';

    var dispCode = f.region === 'kr' ? 'KRW' : (f.entryCurrency === 'krw' ? 'KRW' : localCode);
    $('amountCurrency').textContent = dispCode === 'KRW' ? '원' : dispCode;

    var canSwap = f.region === 'local' && localCode !== 'KRW';
    $('btnEntrySwap').classList.toggle('hidden', !canSwap);
    $('entrySwapText').textContent = f.entryCurrency === 'local' ? '원으로 입력' : localCode + '로 입력';

    var amtEl = $('amountInput');
    if (document.activeElement !== amtEl) amtEl.value = f.amountText;

    updateConversion();

    if ($('expDate').value !== f.date) $('expDate').value = f.date;
    toggleGroup($('catChips'), 'data-cat', f.category);
    toggleGroup($('methodChips'), 'data-method', f.method);
    if ($('expMemo').value !== f.memo) $('expMemo').value = f.memo;

    renderSplitFields(trip, f);
    renderReceiptPreview();
    $('btnExpenseDelete').classList.toggle('hidden', f.mode !== 'edit');
    $('btnExpenseSaveText').textContent = f.mode === 'edit' ? '수정 저장' : '저장';
    clearExpenseErrors();
  }

  /* ---------- 지출 폼: 결제한 사람 · 나눌 사람 ---------- */

  function renderSplitFields(trip, f) {
    var parts = (trip && trip.participants) || [];
    var show = parts.length >= 2;
    $('splitBlock').classList.toggle('hidden', !show);
    if (!show) return;

    var payerExists = false;
    for (var i = 0; i < parts.length; i++) if (parts[i].id === f.payer) { payerExists = true; break; }
    if (!payerExists) f.payer = parts[0].id;

    if (Array.isArray(f.split) && f.split.length) {
      var seen = {};
      f.split = f.split.filter(function (id) {
        if (seen[id]) return false;
        for (var k = 0; k < parts.length; k++) if (parts[k].id === id) { seen[id] = true; return true; }
        return false;
      });
      if (!f.split.length || f.split.length === parts.length) f.split = null;
    } else f.split = null;

    $('payerChips').innerHTML = parts.map(function (p) {
      var on = p.id === f.payer;
      return '<button type="button" class="pick-chip' + (on ? ' active' : '') + '" data-payer="' + esc(p.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(p.name) + '</button>';
    }).join('');

    var splitSet = {};
    if (f.split) f.split.forEach(function (id) { splitSet[id] = true; });
    var allOn = !f.split;
    $('splitChips').innerHTML = parts.map(function (p) {
      var on = allOn || !!splitSet[p.id];
      return '<button type="button" class="pick-chip' + (on ? ' active' : '') + '" data-splitter="' + esc(p.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"><svg class="icon"><use href="#i-check"/></svg>' + esc(p.name) + '</button>';
    }).join('');

    /* 정산에서 제외 토글 — 켜면 결제자·나눌 사람 칸을 흐리게 하고(선택은 그대로 보관) */
    var excluded = f.excludeFromSettlement === true;
    $('excludeToggle').setAttribute('aria-checked', excluded ? 'true' : 'false');
    $('splitBlock').classList.toggle('is-excluded', excluded);
    $('splitFieldsBody').setAttribute('aria-hidden', excluded ? 'true' : 'false');

    updateSplitHint();
  }

  function splitMemberCount(trip, f) {
    var parts = (trip && trip.participants) || [];
    if (!f.split) return parts.length;
    var n = 0;
    for (var i = 0; i < parts.length; i++) if (f.split.indexOf(parts[i].id) !== -1) n++;
    return n;
  }

  function updateSplitHint() {
    var trip = currentTrip(), f = ui.expenseForm;
    if (!trip || !f) return;
    var parts = trip.participants || [];
    if (parts.length < 2) return;
    var m = splitMemberCount(trip, f);
    var all = !f.split;
    $('splitCount').textContent = all ? ('전체 ' + parts.length + '명 균등') : (m + '명');
    if (f.excludeFromSettlement === true) {
      $('splitHint').textContent = '정산에서 빼요. 여행 총액·통계에는 그대로 남아요.';
      return;
    }

    var amt = TL.parseAmountInput(f.amountText);
    var krw = null;
    if (amt != null && amt > 0) {
      if (f.region === 'kr') krw = Math.round(amt);
      else {
        var rate = TL.rateFor(trip, f.currency || trip.currency);
        if (rate) krw = f.entryCurrency === 'krw' ? Math.round(amt) : TL.toKRW(amt, rate);
      }
    }
    var payerName = '';
    for (var i = 0; i < parts.length; i++) if (parts[i].id === f.payer) payerName = parts[i].name;
    var names = [];
    for (var k = 0; k < parts.length; k++) if (!f.split || f.split.indexOf(parts[k].id) !== -1) names.push(parts[k].name);
    var prefix = payerName ? payerName + ' 결제 · ' : '';
    var hint;
    if (krw != null && krw > 0 && m > 0) {
      if (all) hint = prefix + m + '명이 나누면 1인당 약 ' + TL.formatKRW(Math.round(krw / m)) + ' (나머지 1원은 결제자)';
      else if (m === 1) hint = prefix + names[0] + ' 혼자 부담 ' + TL.formatKRW(krw);
      else hint = prefix + names.join(', ') + ' ' + m + '명이 나누면 1인당 약 ' + TL.formatKRW(Math.round(krw / m));
    } else {
      hint = all ? '모두 똑같이 나눠요. 빼고 싶은 사람은 눌러서 해제하세요.' : '고른 ' + m + '명(' + names.join(', ') + ')만 나눠요. 최소 1명은 남아야 해요.';
    }
    $('splitHint').textContent = hint;
  }

  function rateSentence(rate, code) {
    var unitStr = rate.unit === 1 ? ('1 ' + code) : (TL.formatNumber(rate.unit, 0) + ' ' + code);
    var inv = TL.krwPerUnit(rate);
    return '환율 ' + unitStr + ' = ' + fmtRateKrw(rate.krw) + '원 · 1 ' + code + ' = ' + fmtInv(inv) + '원';
  }

  function updateConversion() {
    var trip = currentTrip();
    var f = ui.expenseForm;
    if (!trip || !f) return;
    var conv = $('convLine'), rateLine = $('convRateLine'), warn = $('rateWarn');
    var amt = TL.parseAmountInput(f.amountText);
    conv.textContent = '';
    rateLine.textContent = '';
    warn.classList.add('hidden');

    if (f.region === 'kr') {
      if (amt != null && amt > 0) conv.textContent = TL.formatKRW(amt) + ' · 한국 결제';
      return;
    }
    var code = f.currency || trip.currency;
    var rate = TL.rateFor(trip, code);
    if (!rate) { warn.classList.remove('hidden'); return; }
    rateLine.textContent = rateSentence(rate, code);
    if (amt == null || amt <= 0) return;
    var info = TL.currencyInfo(code);
    if (f.entryCurrency === 'krw') {
      var local = TL.roundTo(TL.toLocal(amt, rate), info.decimals);
      conv.textContent = '≈ ' + TL.formatMoney(local, code);
    } else {
      conv.textContent = '≈ ' + TL.formatKRW(TL.toKRW(amt, rate));
    }
  }

  /* ---------- 지출 폼: 입력 이벤트 ---------- */

  function onExpenseAmountInput() {
    var f = ui.expenseForm;
    if (!f) return;
    f.amountText = $('amountInput').value;
    $('amountBox').classList.remove('invalid');
    $('errAmount').textContent = '';
    updateConversion();
    updateSplitHint();
  }

  function onExpenseAmountBlur() {
    var f = ui.expenseForm;
    if (!f) return;
    var n = TL.parseAmountInput(f.amountText);
    if (n == null) return;
    var dispCode = f.region === 'kr' || f.entryCurrency === 'krw' ? 'KRW' : (f.currency || (currentTrip() || {}).currency);
    var decs = TL.currencyInfo(dispCode).decimals;
    f.amountText = TL.formatNumber(TL.roundTo(n, decs), decs);
    $('amountInput').value = f.amountText;
    updateConversion();
    updateSplitHint();
  }

  function runRegionChange(btn) {
    var f = ui.expenseForm, trip = currentTrip();
    if (!f || !trip) return;
    var r = btn.getAttribute('data-region');
    if (f.region === r) return;
    f.region = r;
    if (r === 'kr') { f.entryCurrency = 'kr'; f.currency = 'KRW'; }
    else { f.currency = trip.currency; f.entryCurrency = trip.currency === 'KRW' ? 'kr' : 'local'; }
    renderExpenseForm();
  }

  function swapEntryCurrency() {
    var f = ui.expenseForm, trip = currentTrip();
    if (!f || !trip) return;
    var code = f.currency || trip.currency;
    var rate = TL.rateFor(trip, code);
    if (!rate) { showToast('환율을 먼저 정해 주세요'); return; }
    var amt = TL.parseAmountInput(f.amountText);
    if (amt != null && amt > 0) {
      if (f.entryCurrency === 'local') {
        var krw = TL.toKRW(amt, rate);
        f.entryCurrency = 'krw';
        f.amountText = TL.formatNumber(krw, 0);
      } else {
        var info = TL.currencyInfo(code);
        var local = TL.roundTo(TL.toLocal(amt, rate), info.decimals);
        f.entryCurrency = 'local';
        f.amountText = TL.formatNumber(local, info.decimals);
      }
    } else {
      f.entryCurrency = f.entryCurrency === 'local' ? 'krw' : 'local';
    }
    renderExpenseForm();
  }

  function clearExpenseErrors() {
    ['errAmount', 'errDate', 'errCategory', 'errMethod', 'errSplit', 'expError'].forEach(function (id) { $(id).textContent = ''; });
    $('amountBox').classList.remove('invalid');
    $('expDate').classList.remove('invalid');
  }

  function showExpenseErrors(errors) {
    var map = { amount: 'errAmount', date: 'errDate', category: 'errCategory', method: 'errMethod', split: 'errSplit' };
    Object.keys(errors).forEach(function (k) {
      if (map[k]) $(map[k]).textContent = errors[k];
      else { $('expError').textContent = errors[k]; $('expError').classList.remove('hidden'); }
    });
    if (errors.amount) $('amountBox').classList.add('invalid');
    if (errors.date) $('expDate').classList.add('invalid');
    if (errors.rate) $('rateWarn').classList.remove('hidden');
    var first = errors.amount ? $('amountInput') : null;
    if (first) { try { first.focus(); } catch (e) { /* noop */ } }
  }

  function submitExpense() {
    var trip = currentTrip(), f = ui.expenseForm;
    if (!trip || !f) return;
    clearExpenseErrors();
    $('expError').classList.add('hidden');

    var entered = TL.parseAmountInput(f.amountText);
    var region = f.region;
    var code = region === 'kr' ? 'KRW' : (f.currency || trip.currency);
    var amount = null;
    var errors = {};

    if (entered == null || entered <= 0) {
      errors.amount = f.amountText.trim() === '' ? '금액을 입력해 주세요.' : '금액을 숫자로 입력해 주세요.';
    } else if (region === 'kr') {
      amount = Math.round(entered);
    } else if (f.entryCurrency === 'krw') {
      var rate = TL.rateFor(trip, code);
      if (!rate) errors.rate = '환율을 먼저 정해 주세요.';
      else amount = TL.roundTo(TL.toLocal(entered, rate), TL.currencyInfo(code).decimals);
    } else {
      amount = TL.roundTo(entered, TL.currencyInfo(code).decimals);
    }

    var payload = {
      date: f.date, region: region, category: f.category, method: f.method,
      amount: amount == null ? 0 : amount, currency: code, memo: (f.memo || '').trim().slice(0, 80)
    };
    var parts = trip.participants || [];
    if (parts.length >= 2) {
      var payerOk = false;
      for (var ppi = 0; ppi < parts.length; ppi++) if (parts[ppi].id === f.payer) { payerOk = true; break; }
      if (!payerOk) f.payer = parts[0].id;
      payload.payer = f.payer;
      var cleanSplit = null;
      if (Array.isArray(f.split) && f.split.length) {
        cleanSplit = [];
        f.split.forEach(function (id) {
          for (var k = 0; k < parts.length; k++) if (parts[k].id === id && cleanSplit.indexOf(id) === -1) { cleanSplit.push(id); return; }
        });
        if (!cleanSplit.length) { cleanSplit = null; if (f.excludeFromSettlement !== true) errors.split = '나눌 사람을 최소 1명 골라 주세요.'; }
        else if (cleanSplit.length === parts.length) cleanSplit = null;
      }
      payload.split = cleanSplit;
      var excluded = f.excludeFromSettlement === true;
      payload.excludeFromSettlement = excluded;
    } else { payload.payer = null; payload.split = null; payload.excludeFromSettlement = false; }
    var v = TL.validateExpense(payload, trip);
    Object.keys(v.errors).forEach(function (k) { if (!errors[k]) errors[k] = v.errors[k]; });
    if (Object.keys(errors).length) { showExpenseErrors(errors); return; }

    var wantReceipt = f.saveReceipt !== false && f.receipt && f.receipt.thumb;
    var receipt = wantReceipt ? { img: f.receipt.thumb, addedAt: Date.now() } : null;
    var editing = f.mode === 'edit';
    var targetExpense = null;

    if (editing) {
      var exp = findExpense(trip, f.id);
      if (!exp) return;
      exp.amount = payload.amount; exp.currency = payload.currency; exp.region = payload.region;
      exp.category = payload.category; exp.method = payload.method; exp.date = payload.date; exp.memo = payload.memo;
      exp.payer = payload.payer; exp.split = payload.split;
      exp.excludeFromSettlement = payload.excludeFromSettlement === true;
      exp.receipt = receipt;
      targetExpense = exp;
    } else {
      var ne = TL.makeExpense({
        date: payload.date, region: payload.region, category: payload.category, method: payload.method,
        amount: payload.amount, currency: payload.currency, memo: payload.memo,
        payer: payload.payer, split: payload.split, excludeFromSettlement: payload.excludeFromSettlement === true, receipt: receipt
      });
      trip.expenses.push(ne);
      targetExpense = ne;
    }
    if (payload.payer) ui.lastPayer = payload.payer;
    trip.updatedAt = Date.now();
    state.prefs = { method: f.method, category: f.category, region: region === 'local' ? 'local' : 'kr' };

    var ok = persist();
    if (!ok && receipt && targetExpense) {
      targetExpense.receipt = null;
      ok = persist();
      if (ok) showToast('저장 공간이 부족해 영수증 사진은 빼고 저장했어요');
    }
    closeAllSheets();
    renderAll();
    if (ok) showToast(editing ? '수정했어요' : '저장했어요');
    else showToast('저장 공간이 부족해 기기에 저장하지 못했어요. 설정에서 백업 후 정리해 주세요.', { duration: 4200 });
  }

  function undoDelete() {
    var d = ui.lastDeleted;
    if (!d) return;
    var t = findTrip(d.tripId);
    if (!t) return;
    if (findExpense(t, d.expense.id)) return;
    t.expenses.splice(Math.min(d.index, t.expenses.length), 0, d.expense);
    state.activeTripId = t.id;
    ui.lastDeleted = null;
    persist();
    renderAll();
    showToast('되돌렸어요');
  }

  function requestDeleteExpense() {
    var trip = currentTrip(), f = ui.expenseForm;
    if (!trip || !f || f.mode !== 'edit') return;
    confirmDialog({
      title: '이 지출을 삭제할까요?',
      message: '삭제한 뒤 잠깐 동안은 ‘되돌리기’로 되살릴 수 있어요.',
      okLabel: '삭제', danger: true
    }).then(function (ok) {
      if (!ok) return;
      var t = currentTrip();
      if (!t) return;
      var idx = -1;
      for (var i = 0; i < t.expenses.length; i++) if (t.expenses[i].id === f.id) { idx = i; break; }
      if (idx < 0) return;
      var removed = t.expenses.splice(idx, 1)[0];
      t.updatedAt = Date.now();
      ui.lastDeleted = { tripId: t.id, expense: removed, index: idx };
      persist();
      closeAllSheets();
      renderAll();
      showToast('삭제했어요', { actionLabel: '되돌리기', onAction: undoDelete, duration: 5500 });
    });
  }

  /* ---------- 영수증 사진 · OCR ---------- */

  function renderReceiptPreview() {
    var f = ui.expenseForm;
    if (!f) return;
    var has = !!(f.receipt && f.receipt.thumb);
    $('rcPick').classList.toggle('hidden', has);
    $('rcPreviewWrap').classList.toggle('hidden', !has);
    if (has) {
      if ($('rcPreview').getAttribute('src') !== f.receipt.thumb) $('rcPreview').src = f.receipt.thumb;
      $('rcSaveToggle').checked = f.saveReceipt !== false;
    }
  }

  function ocrSetStatus(text, pct) {
    var statusEl = $('ocrStatus');
    statusEl.classList.remove('hidden');
    $('ocrStatusText').textContent = text;
    $('ocrBarFill').style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function resetOcrUi() {
    $('ocrStatus').classList.add('hidden');
    $('ocrResult').classList.add('hidden');
    $('ocrAmountsWrap').classList.add('hidden');
    $('ocrDatesWrap').classList.add('hidden');
    $('ocrNote').classList.add('hidden');
    $('ocrRawWrap').classList.add('hidden');
    $('ocrRawText').textContent = '';
    $('ocrAmounts').innerHTML = '';
    $('ocrDates').innerHTML = '';
    $('ocrBarFill').style.width = '0%';
  }

  var activeWorker = null;
  var ocrSeq = 0;
  function stopOcr() {
    ocrSeq++;
    ocr.busy = false;
    if (activeWorker) {
      try { activeWorker.terminate(); } catch (e) { /* noop */ }
    }
    activeWorker = null;
  }

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tessPromise) return tessPromise;
    tessPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true; s.remove(); reject(new Error('tesseract load timeout'));
      }, 25000);
      s.src = TESS_URL; s.async = true;
      s.onload = function () {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (window.Tesseract) resolve(window.Tesseract); else reject(new Error('tesseract missing'));
      };
      s.onerror = function () {
        if (settled) return;
        settled = true; clearTimeout(timer); s.remove(); reject(new Error('tesseract load error'));
      };
      document.head.appendChild(s);
    }).catch(function (err) { tessPromise = null; throw err; });
    return tessPromise;
  }

  function loadImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image decode error')); };
      img.src = url;
    });
  }

  function drawScaled(img, maxSide) {
    var w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) throw new Error('empty image');
    var scale = Math.min(1, maxSide / Math.max(w0, h0));
    var w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  }

  /* 회색조 + 자동 대비(밝기 분포 1.5% 잘라내기) — 영수증 글자가 더 잘 읽힘 */
  function boostContrast(canvas) {
    var ctx = canvas.getContext('2d');
    var id = ctx.getImageData(0, 0, canvas.width, canvas.height);
    var d = id.data;
    var n = canvas.width * canvas.height;
    var gray = new Uint8Array(n);
    var hist = new Uint32Array(256);
    var i, j;
    for (i = 0, j = 0; i < d.length; i += 4, j++) {
      var g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      gray[j] = g; hist[g]++;
    }
    var lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.015) { lo = i; break; } }
    acc = 0;
    for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.015) { hi = i; break; } }
    if (hi - lo < 48) { lo = 0; hi = 255; }
    var lut = new Uint8Array(256);
    for (i = 0; i < 256; i++) {
      var v = (i - lo) * 255 / (hi - lo);
      lut[i] = v < 0 ? 0 : (v > 255 ? 255 : v);
    }
    for (i = 0, j = 0; i < d.length; i += 4, j++) {
      var gv = lut[gray[j]];
      d[i] = gv; d[i + 1] = gv; d[i + 2] = gv; d[i + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    return canvas;
  }

  function prepareReceiptImage(file) {
    return loadImageFromFile(file).then(function (img) {
      var ocrCanvas = boostContrast(drawScaled(img, 1600));
      var ocrUrl = ocrCanvas.toDataURL('image/jpeg', 0.9);
      var thumbCanvas = drawScaled(img, 640);
      var thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.55);
      return { ocr: ocrUrl, thumb: thumbUrl };
    });
  }

  function showOcrNote(msg, keepRaw) {
    $('ocrResult').classList.remove('hidden');
    $('ocrAmountsWrap').classList.add('hidden');
    $('ocrDatesWrap').classList.add('hidden');
    $('ocrNote').textContent = msg;
    $('ocrNote').classList.remove('hidden');
    $('ocrRawWrap').classList.toggle('hidden', !keepRaw);
    $('ocrStatus').classList.add('hidden');
  }

  function renderOcrResult(out, text, trip) {
    $('ocrStatus').classList.add('hidden');
    $('ocrResult').classList.remove('hidden');
    var info = TL.currencyInfo(trip.currency);
    var amounts = out.amounts || [];
    var dates = out.dates || [];
    $('ocrNote').classList.add('hidden');

    if (amounts.length) {
      $('ocrAmountsWrap').classList.remove('hidden');
      $('ocrAmounts').innerHTML = amounts.map(function (a, i) {
        var sub = i === 0 ? '총액 후보' : (a.kind === 'subtotal' ? '합계 전 금액' : '다른 후보');
        return '<button type="button" class="ocr-chip' + (i === 0 ? ' top' : '') + '" data-ocr-amount="' + a.value + '">' +
          '<span>' + TL.formatMoney(a.value, trip.currency) + '</span><small>' + sub + '</small></button>';
      }).join('');
      if (info.decimals === 0 && amounts[0]) {
        /* 첫 후보가 원화로 얼마쯤인지 미리 보여 주기 */
        var r = TL.rateFor(trip, trip.currency);
        if (r) $('ocrAmounts').firstChild.setAttribute('title', '약 ' + TL.formatKRW(TL.toKRW(amounts[0].value, r)));
      }
    } else {
      $('ocrAmountsWrap').classList.add('hidden');
      $('ocrAmounts').innerHTML = '';
    }

    if (dates.length) {
      $('ocrDatesWrap').classList.remove('hidden');
      $('ocrDates').innerHTML = dates.map(function (d, i) {
        return '<button type="button" class="ocr-chip date' + (i === 0 ? ' top' : '') + '" data-ocr-date="' + d.date + '">' +
          '<span>' + fmtKoreanDate(d.date) + '</span>' + (d.inRange ? '<small>여행 기간</small>' : '') + '</button>';
      }).join('');
    } else {
      $('ocrDatesWrap').classList.add('hidden');
      $('ocrDates').innerHTML = '';
    }

    if (!amounts.length) {
      $('ocrNote').textContent = '금액을 찾지 못했어요. 금액만 직접 입력해 주세요.' + (dates.length ? ' 날짜 후보는 위에서 골라도 돼요.' : '');
      $('ocrNote').classList.remove('hidden');
    }

    var trimmed = TL.cleanOcrText(text || '');
    if (trimmed) {
      $('ocrRawWrap').classList.remove('hidden');
      $('ocrRawText').textContent = trimmed.length > 1800 ? trimmed.slice(0, 1800) + '…' : trimmed;
    } else {
      $('ocrRawWrap').classList.add('hidden');
    }
  }

  function runOcr(f, dataUrl, mySeq) {
    var trip = currentTrip();
    if (!trip) return Promise.resolve();
    function stale() { return mySeq !== ocrSeq || ui.expenseForm !== f; }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showOcrNote('오프라인 상태예요. 인터넷이 연결되면 영수증 글자를 읽을 수 있어요. 금액만 직접 입력해 주세요.', false);
      return Promise.resolve();
    }

    ocr.busy = true;
    ocrSetStatus('글자 읽기 준비 중...', 8);
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      try { if (activeWorker) activeWorker.terminate(); } catch (e) { /* noop */ }
    }, 90000);

    return loadTesseract().then(function () {
      if (stale()) throw new Error('cancelled');
      var lang = TL.ocrLangFor(trip.currency);
      return window.Tesseract.createWorker(lang, 1, {
        langPath: TESS_LANG_PATH,
        logger: function (m) {
          if (!m || stale()) return;
          var p = m.progress || 0;
          if (m.status === 'recognizing text') ocrSetStatus('사진 읽는 중... ' + Math.round(p * 100) + '%', 32 + Math.round(p * 66));
          else if (m.status === 'loading language traineddata') ocrSetStatus('글자 읽기 준비 중... ' + Math.round(p * 100) + '%', 8 + Math.round(p * 22));
          else if (m.status === 'initializing api' || m.status === 'initializing tesseract' || m.status === 'loading tesseract core') ocrSetStatus('글자 읽기 준비 중...', 12);
        }
      });
    }).then(function (worker) {
      if (stale()) { try { worker.terminate(); } catch (e) { /* noop */ } throw new Error('cancelled'); }
      activeWorker = worker;
      ocrSetStatus('사진 읽는 중...', 34);
      return worker.recognize(dataUrl).then(function (res) {
        try { worker.terminate(); } catch (e) { /* noop */ }
        if (activeWorker === worker) activeWorker = null;
        return res;
      });
    }).then(function (res) {
      clearTimeout(timer);
      ocr.busy = false;
      if (stale()) return;
      if (timedOut) throw new Error('timeout');
      var text = (res && res.data && res.data.text) || '';
      var out = TL.extractReceiptCandidates(text, { currency: trip.currency, startDate: trip.startDate, endDate: trip.endDate });
      renderOcrResult(out, text, trip);
    }).catch(function (err) {
      clearTimeout(timer);
      ocr.busy = false;
      if (activeWorker) { try { activeWorker.terminate(); } catch (e) { /* noop */ } activeWorker = null; }
      if (stale() || (err && err.message === 'cancelled')) return;
      var msg = timedOut || (err && err.message === 'timeout')
          ? '사진 읽기가 오래 걸려 멈췄어요. 금액만 직접 입력해 주세요.'
          : '영수증 글자를 읽지 못했어요. 인터넷 연결을 확인하거나 금액만 직접 입력해 주세요.';
      showOcrNote(msg, false);
    });
  }

  function handleReceiptFile(file) {
    var f = ui.expenseForm;
    if (!f || !file) return;
    if (ocr.busy) { showToast('사진을 읽는 중이에요. 잠시만 기다려 주세요'); return; }
    if (file.type && file.type.indexOf('image/') !== 0) {
      showOcrNote('사진 파일만 읽을 수 있어요. 금액만 직접 입력해 주세요.', false);
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      showOcrNote('사진이 너무 커요(30MB 이상). 다른 사진을 고르거나 금액만 직접 입력해 주세요.', false);
      return;
    }
    stopOcr();
    var mySeq = ++ocrSeq;
    resetOcrUi();
    ocrSetStatus('사진 준비 중...', 4);

    prepareReceiptImage(file).then(function (prepared) {
      if (mySeq !== ocrSeq || ui.expenseForm !== f) return;
      f.receipt = { thumb: prepared.thumb };
      f.saveReceipt = true;
      renderReceiptPreview();
      return runOcr(f, prepared.ocr, mySeq);
    }).catch(function () {
      if (mySeq !== ocrSeq || ui.expenseForm !== f) return;
      ocr.busy = false;
      showOcrNote('사진을 읽지 못했어요. 다른 사진을 고르거나 금액만 직접 입력해 주세요.', false);
    });
  }

  function applyOcrAmount(value) {
    var f = ui.expenseForm, trip = currentTrip();
    if (!f || !trip || !isFinite(value)) return;
    if (trip.currency !== 'KRW' && f.region !== 'local') {
      f.region = 'local'; f.currency = trip.currency;
    }
    f.entryCurrency = 'local';
    var code = f.region === 'kr' ? 'KRW' : (f.currency || trip.currency);
    f.amountText = TL.formatNumber(value, TL.currencyInfo(code).decimals);
    $('amountInput').value = f.amountText;
    $('amountBox').classList.remove('invalid');
    $('errAmount').textContent = '';
    if (trip.currency !== 'KRW' && f.region !== 'local') renderExpenseForm();
    else updateConversion();
    flash($('amountBox'));
    showToast('금액을 넣었어요');
  }

  function applyOcrDate(dateStr) {
    var f = ui.expenseForm;
    if (!f || !TL.isValidDateStr(dateStr)) return;
    f.date = dateStr;
    $('expDate').value = dateStr;
    $('errDate').textContent = '';
    flash($('expDate'));
    showToast('날짜를 넣었어요');
  }

  /* ================================================================== *
   *  여행 목록 · 여행 추가/수정
   * ================================================================== */

  function openTripSheet() {
    renderTripList();
    openSheet('tripSheet');
  }

  function renderTripList() {
    var host = $('tripListEl');
    if (!state.trips.length) {
      host.innerHTML = '<div class="no-data"><b>아직 여행이 없어요</b>아래 ‘새 여행 추가’로 첫 여행을 만들어 보세요.</div>';
      return;
    }
    host.innerHTML = state.trips.map(function (t) {
      var s = TL.computeSummary(t);
      var active = t.id === state.activeTripId;
      return '<div class="trip-card' + (active ? ' active' : '') + '" data-trip-id="' + esc(t.id) + '">' +
        '<button type="button" class="trip-card-main" data-action="switch-trip" data-id="' + esc(t.id) + '">' +
          '<span class="trip-card-name">' + esc(t.name) +
            (active ? '<span class="badge use">사용 중</span>' : '') +
            (t.isExample ? '<span class="badge example">예시</span>' : '') +
          '</span>' +
          '<span class="trip-card-meta">' + fmtDot(t.startDate) + ' – ' + fmtDot(t.endDate) + ' · ' + esc(t.currency) + ' · ' + t.expenses.length + '건' + ((t.participants || []).length >= 2 ? ' · ' + t.participants.length + '명' : '') + '</span>' +
          '<span class="trip-card-total">' + TL.formatKRW(s.totalKRW) + '</span>' +
        '</button>' +
        '<div class="trip-card-actions">' +
          '<button type="button" class="btn tiny" data-action="edit-trip" data-id="' + esc(t.id) + '"><svg class="icon"><use href="#i-edit"/></svg>수정</button>' +
          '<button type="button" class="btn tiny danger" data-action="delete-trip" data-id="' + esc(t.id) + '"><svg class="icon"><use href="#i-trash"/></svg>삭제</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function switchTrip(id) {
    var t = findTrip(id);
    if (!t) return;
    state.activeTripId = id;
    ui.filterRegion = 'all';
    ui.filterMethod = 'all';
    persist();
    closeAllSheets();
    renderAll();
  }

  function requestDeleteTrip(id) {
    var t = findTrip(id);
    if (!t) return;
    confirmDialog({
      title: '여행을 삭제할까요?',
      message: '‘' + t.name + '’의 지출 ' + t.expenses.length + '건이 함께 사라져요.\n삭제한 여행은 되돌릴 수 없어요.',
      okLabel: '삭제', danger: true
    }).then(function (ok) {
      if (!ok) return;
      var idx = -1;
      for (var i = 0; i < state.trips.length; i++) if (state.trips[i].id === id) { idx = i; break; }
      if (idx < 0) return;
      var wasActive = state.activeTripId === id;
      state.trips.splice(idx, 1);
      if (wasActive) state.activeTripId = state.trips.length ? state.trips[Math.min(idx, state.trips.length - 1)].id : null;
      persist();
      if (!state.trips.length) {
        closeAllSheets();
        renderAll();
      } else {
        renderTripList();
        renderAll();
      }
      showToast('여행을 삭제했어요');
    });
  }

  function getTripFormCurrency() {
    var sel = $('tfCurrency').value;
    if (sel === '__custom__') return $('tfCustom').value.trim().toUpperCase();
    return sel;
  }

  function applyCurrencyRateFields(code, trip) {
    var tf = ui.tripForm;
    if (!tf) return;
    code = code || '';
    var wrap = $('tfRateWrap');
    $('tfCode').textContent = code || '통화';
    tf.liveDate = '';
    if (!code || code === 'KRW') {
      wrap.classList.add('hidden');
      tf.rateSource = 'none';
      updateRateHelp();
      return;
    }
    wrap.classList.remove('hidden');
    var rate = null, source = 'none';
    if (trip && trip.rates && TL.normalizeRate(trip.rates[code])) { rate = TL.normalizeRate(trip.rates[code]); source = 'prev'; }
    else if (TL.isKnownCurrency(code) && TL.CURRENCIES[code].preset) { rate = TL.CURRENCIES[code].preset; source = 'preset'; }
    var unitSel = $('tfUnit');
    if (rate) {
      var unitVal = String(rate.unit);
      if (!unitSel.querySelector('option[value="' + unitVal + '"]')) {
        var opt = document.createElement('option'); opt.value = unitVal; opt.textContent = TL.formatNumber(rate.unit, 0); unitSel.appendChild(opt);
      }
      unitSel.value = unitVal;
      $('tfRate').value = fmtRateKrw(rate.krw);
    } else {
      unitSel.value = '1';
      $('tfRate').value = '';
    }
    tf.rateSource = source;
    updateRateHelp();
  }

  function updateRateHelp() {
    var tf = ui.tripForm;
    if (!tf) return;
    var code = getTripFormCurrency();
    var hint = $('tfRatePresetHint');
    var liveTag = $('tfRateLive');
    if (!code || code === 'KRW') {
      $('tfRateHelp').textContent = ''; hint.textContent = '';
      liveTag.textContent = ''; liveTag.classList.add('hidden');
      return;
    }
    var unit = Number($('tfUnit').value) || 0;
    var krw = TL.parseAmountInput($('tfRate').value);
    if (unit > 0 && krw != null && krw > 0) {
      var rate = { unit: unit, krw: krw };
      var inv = TL.krwPerUnit(rate);
      var info = TL.currencyInfo(code);
      var per1000 = TL.formatNumber(TL.toLocal(1000, rate), info.decimals === 0 ? 0 : 2);
      $('tfRateHelp').textContent = '1 ' + code + ' = ' + fmtInv(inv) + '원 · 1,000원 ≈ ' + per1000 + ' ' + code;
    } else {
      $('tfRateHelp').textContent = '현지 돈 몇 단위가 몇 원인지 적어 주세요. 예) 100 VND = 5.1원';
    }
    if (tf.rateSource === 'preset') hint.textContent = '참고 기본 환율이에요. 실제 결제한 환율로 꼭 바꿔 주세요.';
    else if (tf.rateSource === 'live') hint.textContent = '인터넷에서 불러온 실시간 환율이에요. 실제 카드 청구액과 다르면 직접 고쳐 주세요.';
    else hint.textContent = '';
    if (tf.rateSource === 'live') {
      liveTag.textContent = TL.liveRateTag({ updatedDate: tf.liveDate });
      liveTag.classList.remove('hidden');
    } else {
      liveTag.textContent = '';
      liveTag.classList.add('hidden');
    }
  }

  /* ---------- 실시간 환율 · 인기 여행지 칩 ---------- */

  function fetchLiveRates(force) {
    if (!force && liveFx.data && (Date.now() - liveFx.at) < FX_STALE_MS) return Promise.resolve(liveFx.data);
    if (liveFx.pending) return liveFx.pending;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);
    var p = new Promise(function (resolve) {
      var finished = false, ctrl = null;
      try { if (typeof AbortController !== 'undefined') ctrl = new AbortController(); } catch (e) { ctrl = null; }
      function finish(val) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (val && val.krwPer) { liveFx.data = val; liveFx.at = Date.now(); }
        resolve(val);
      }
      var timer = setTimeout(function () {
        try { if (ctrl) ctrl.abort(); } catch (e) { /* noop */ }
        finish(null);
      }, 9000);
      if (typeof fetch !== 'function') { finish(null); return; }
      var init = { cache: 'no-store' };
      if (ctrl) init.signal = ctrl.signal;
      fetch(TL.RATE_API_URL, init).then(function (res) {
        if (!res || !res.ok) throw new Error('http ' + (res && res.status));
        return res.json();
      }).then(function (json) {
        finish(TL.parseRateApi(json));
      }).catch(function () { finish(null); });
    });
    liveFx.pending = p;
    p.then(function () { if (liveFx.pending === p) liveFx.pending = null; });
    return p;
  }

  function renderPlaceChips() {
    var tf = ui.tripForm;
    var host = $('placeChips');
    if (!host) return;
    host.innerHTML = TL.TRIP_PRESETS.map(function (p) {
      var on = !!tf && tf.presetKey === p.key;
      return '<button type="button" class="place-chip' + (on ? ' active' : '') + '" data-place="' + esc(p.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span>' + esc(p.label) + '</span><small>(' + esc(p.currency) + ')</small></button>';
    }).join('');
  }

  function setLiveBusy(busy) {
    var btn = $('btnLiveRate');
    if (!btn) return;
    btn.disabled = !!busy;
    $('btnLiveRateText').textContent = busy ? '실시간 환율 불러오는 중…' : '실시간 환율 불러오기';
  }

  function applyLiveRateToForm(parsed, code) {
    var tf = ui.tripForm;
    if (!tf || !parsed) return null;
    var rate = TL.apiRateFor(parsed, code);
    if (!rate) return null;
    var unitSel = $('tfUnit');
    var unitVal = String(rate.unit);
    if (!unitSel.querySelector('option[value="' + unitVal + '"]')) {
      var opt = document.createElement('option'); opt.value = unitVal; opt.textContent = TL.formatNumber(rate.unit, 0); unitSel.appendChild(opt);
    }
    unitSel.value = unitVal;
    $('tfRate').value = fmtRateKrw(rate.krw);
    $('tfRate').classList.remove('invalid');
    $('errRate').textContent = '';
    tf.rateSource = 'live';
    tf.liveDate = parsed.updatedDate || '';
    updateRateHelp();
    flash($('tfRate'));
    return rate;
  }

  /* 실패했을 때: 이미 값이 있으면 그대로 두고, 비어 있으면 참고 기본 환율을 채운다 */
  function ensureReferenceRate(code) {
    var tf = ui.tripForm;
    if (!tf || !code || code === 'KRW') return;
    var cur = TL.parseAmountInput($('tfRate').value);
    if (cur != null && cur > 0) { updateRateHelp(); return; }
    if (TL.isKnownCurrency(code) && TL.CURRENCIES[code].preset) applyCurrencyRateFields(code, null);
    else updateRateHelp();
  }

  function requestLiveRate(opts) {
    opts = opts || {};
    var tf = ui.tripForm;
    if (!tf) return Promise.resolve(false);
    var code = getTripFormCurrency();
    if (!code || code === 'KRW') return Promise.resolve(false);
    var mySeq = ++tf.fxSeq;
    setLiveBusy(true);
    return fetchLiveRates(!!opts.force).then(function (parsed) {
      if (ui.tripForm !== tf || mySeq !== tf.fxSeq) return false;
      setLiveBusy(false);
      var cur = getTripFormCurrency();
      if (!cur || cur === 'KRW') return false;
      if (parsed) {
        var applied = applyLiveRateToForm(parsed, cur);
        if (applied) {
          if (opts.chip) {
            var unitStr = applied.unit === 1 ? '1 ' : TL.formatNumber(applied.unit, 0) + ' ';
            showToast('실시간 환율을 넣었어요 · ' + unitStr + cur + ' = ' + fmtRateKrw(applied.krw) + '원', { duration: 3000 });
          } else if (opts.toast) showToast('실시간 환율을 불러왔어요');
          return true;
        }
        showToast('이 통화는 실시간 환율이 없어요. 직접 입력해 주세요', { duration: 3200 });
        updateRateHelp();
        return false;
      }
      var hadOwn = tf.rateSource === 'user' || tf.rateSource === 'live';
      ensureReferenceRate(cur);
      if (hadOwn) {
        showToast('실시간 환율을 못 불러와서 지금 환율을 그대로 둘게요', { duration: 3200 });
      } else if (TL.parseAmountInput($('tfRate').value) > 0) {
        $('tfRatePresetHint').textContent = FX_FAIL_MSG;
        showToast(FX_FAIL_MSG, { duration: 3200 });
      } else {
        showToast('실시간 환율을 못 불러왔어요. 환율을 직접 입력해 주세요', { duration: 3200 });
      }
      return false;
    });
  }

  function choosePlaceChip(key) {
    var tf = ui.tripForm;
    if (!tf) return;
    var p = TL.tripPreset(key);
    if (!p) return;
    tf.presetKey = key;
    tf.fxSeq++;            /* 앞서 보낸 환율 요청은 무시 */
    setLiveBusy(false);

    /* ① 여행 이름 기본 제안 (아직 안 썼거나 칩을 바꿀 때만) */
    if (tf.autoName) {
      $('tfName').value = TL.suggestTripName(p, $('tfStart').value, $('tfEnd').value);
      $('tfName').classList.remove('invalid');
      $('errName').textContent = '';
    }

    /* ② 기본 통화 자동 선택 */
    $('tfCurrency').value = p.currency;
    $('tfCustomWrap').classList.add('hidden');
    $('tfCustom').value = '';
    $('tfCustom').classList.remove('invalid');
    $('errCurrency').textContent = '';

    /* ③ 환율: 참고 기본 환율 먼저 채우고(실패 대비) 실시간 환율을 불러와 덮어쓴다 */
    applyCurrencyRateFields(p.currency, null);
    renderPlaceChips();
    if (p.currency !== 'KRW') requestLiveRate({ chip: true });
  }

  /* 날짜를 바꿨을 때, 이름을 아직 안 썼으면 "베트남 5박 6일"처럼 박수를 맞춰 준다 */
  function refreshAutoTripName() {
    var tf = ui.tripForm;
    if (!tf || !tf.autoName || !tf.presetKey) return;
    var s = $('tfStart').value, e = $('tfEnd').value;
    if (!(TL.isValidDateStr(s) && TL.isValidDateStr(e) && e >= s)) return;
    $('tfName').value = TL.suggestTripName(tf.presetKey, s, e);
  }

  function updateStayLabel() {
    var s = $('tfStart').value, e = $('tfEnd').value;
    if (TL.isValidDateStr(s) && TL.isValidDateStr(e) && e >= s) $('tfStay').textContent = TL.stayLabel({ startDate: s, endDate: e });
    else $('tfStay').textContent = '';
  }

  function clearTripErrors() {
    ['errName', 'errDates', 'errCurrency', 'errRate', 'tripFormError'].forEach(function (id) { $(id).textContent = ''; });
    $('tripFormError').classList.add('hidden');
    ['tfName', 'tfStart', 'tfEnd', 'tfCustom', 'tfRate'].forEach(function (id) { $(id).classList.remove('invalid'); });
  }

  function showTripErrors(errors) {
    if (errors.name) { $('errName').textContent = errors.name; $('tfName').classList.add('invalid'); }
    if (errors.startDate) { $('errDates').textContent = errors.startDate; $('tfStart').classList.add('invalid'); }
    if (errors.endDate) { $('errDates').textContent = errors.endDate; $('tfEnd').classList.add('invalid'); }
    if (errors.currency) { $('errCurrency').textContent = errors.currency; if ($('tfCurrency').value === '__custom__') $('tfCustom').classList.add('invalid'); }
    if (errors.rate) { $('errRate').textContent = errors.rate; $('tfRate').classList.add('invalid'); }
    var first = null;
    if (errors.name) first = $('tfName');
    else if (errors.startDate) first = $('tfStart');
    else if (errors.endDate) first = $('tfEnd');
    else if (errors.currency) first = $('tfCurrency').value === '__custom__' ? $('tfCustom') : $('tfCurrency');
    else if (errors.rate) first = $('tfRate');
    if (first && first.focus) { try { first.focus({ preventScroll: false }); } catch (e) { /* noop */ } }
  }

  function openTripForm(mode, tripId, opts) {
    opts = opts || {};
    var trip = mode === 'edit' ? findTrip(tripId) : null;
    if (mode === 'edit' && !trip) return;
    ui.tripForm = {
      mode: mode, tripId: tripId || null, fromExampleReset: !!opts.fromExampleReset,
      returnToExpense: !!opts.returnToExpense, editingTrip: trip, rateSource: 'none',
      autoName: mode !== 'edit', presetKey: null, liveDate: '', fxSeq: 0,
      participants: (mode === 'edit' && trip ? trip.participants : []).map(function (p) { return { id: p.id, name: p.name }; })
    };
    $('tfPaInput').value = '';
    $('errTfPa').textContent = '';
    renderTfParticipants();
    $('tripFormTitle').textContent = opts.fromExampleReset ? '내 여행 시작' : (mode === 'edit' ? '여행 정보 수정' : '여행 추가');

    var banner = $('tripFormBanner');
    if (opts.fromExampleReset) {
      banner.textContent = '저장하면 예시 여행은 자동으로 지워지고, 지금 만드는 여행으로 새로 시작해요.';
      banner.classList.remove('hidden');
    } else if (mode === 'edit' && trip && trip.isExample) {
      banner.textContent = '예시 여행이에요. 이름·기간·환율을 내 여행에 맞게 바꿔도 돼요.';
      banner.classList.remove('hidden');
    } else if (mode === 'edit' && trip && trip.expenses.some(function (e) { return e.region === 'local'; })) {
      banner.textContent = '기본 통화를 바꿔도 이미 기록한 현지 결제는 원래 통화·환율 그대로 남아요.';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    var sel = $('tfCurrency');
    sel.innerHTML = '<option value="">통화 선택</option>' +
      TL.CURRENCY_ORDER.map(function (c) { return '<option value="' + c + '">' + c + ' · ' + TL.currencyInfo(c).name + '</option>'; }).join('') +
      '<option value="__custom__">직접 입력 (다른 통화)</option>';

    if (mode === 'edit') {
      $('tfName').value = trip.name;
      $('tfStart').value = trip.startDate;
      $('tfEnd').value = trip.endDate;
      if (TL.isKnownCurrency(trip.currency)) {
        sel.value = trip.currency; $('tfCustomWrap').classList.add('hidden'); $('tfCustom').value = '';
      } else {
        sel.value = '__custom__'; $('tfCustomWrap').classList.remove('hidden'); $('tfCustom').value = trip.currency;
      }
      applyCurrencyRateFields(trip.currency, trip);
    } else {
      var today = TL.todayStr();
      $('tfName').value = '';
      $('tfStart').value = today;
      $('tfEnd').value = TL.addDaysStr(today, 3);
      sel.value = 'KRW';
      $('tfCustomWrap').classList.add('hidden');
      $('tfCustom').value = '';
      applyCurrencyRateFields('KRW', null);
    }
    updateStayLabel();
    clearTripErrors();
    setLiveBusy(false);
    renderPlaceChips();
    openSheet('tripFormSheet', { focus: $('tfName') });
  }

  function renderTfParticipants() {
    var tf = ui.tripForm;
    if (!tf) return;
    var list = tf.participants || [];
    $('tfParticipants').innerHTML = list.map(function (p) {
      return '<span class="pa-chip"><span>' + esc(p.name) + '</span><button type="button" data-tfpa-remove="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' 빼기"><svg class="icon"><use href="#i-close"/></svg></button></span>';
    }).join('');
  }

  /* 여행 폼의 참여자 칸에 이름 추가 (쉼표로 여러 명 한 번에 가능).
   * 참여자가 아직 0명이고 '나'가 아닌 이름을 넣으면 '나'를 맨 앞에 자동으로 함께 넣는다. */
  function addTfParticipant() {
    var tf = ui.tripForm;
    if (!tf) return;
    var input = $('tfPaInput');
    var names = String(input.value || '').split(/[,\n]/).map(function (s) { return s.trim().replace(/\s+/g, ' '); }).filter(Boolean);
    $('errTfPa').textContent = '';
    if (!names.length) { $('errTfPa').textContent = '이름을 입력해 주세요.'; input.focus(); return; }
    if (!Array.isArray(tf.participants)) tf.participants = [];
    var autoSelf = tf.participants.length === 0 && names.indexOf(TL.SELF_NAME) === -1;
    var nextCount = tf.participants.length + (autoSelf ? 1 : 0);
    /* 먼저 전부 검사한 뒤에 목록을 바꾼다 */
    var seen = tf.participants.map(function (p) { return p.name; });
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      if (n.length > TL.PARTICIPANT_NAME_MAX) { $('errTfPa').textContent = '이름은 ' + TL.PARTICIPANT_NAME_MAX + '자까지 쓸 수 있어요.'; return; }
      if (seen.indexOf(n) !== -1) { $('errTfPa').textContent = '이미 있는 이름이에요: ' + n; return; }
      if (nextCount >= TL.MAX_PARTICIPANTS) { $('errTfPa').textContent = '함께한 사람은 ' + TL.MAX_PARTICIPANTS + '명까지 넣을 수 있어요.'; return; }
      seen.push(n); nextCount++;
    }
    if (autoSelf) tf.participants.push(TL.makeParticipant(TL.SELF_NAME));
    for (var j = 0; j < names.length; j++) tf.participants.push(TL.makeParticipant(names[j]));
    input.value = '';
    renderTfParticipants();
    input.focus();
    if (autoSelf) showToast("'나'도 함께 넣어 2명 정산을 켰어요! 이름은 바꿀 수 있어요", { duration: 3400 });
  }

  function submitTrip() {
    var tf = ui.tripForm;
    if (!tf) return;
    clearTripErrors();
    var code = getTripFormCurrency();
    var unit = Number($('tfUnit').value) || 0;
    var krw = TL.parseAmountInput($('tfRate').value);
    var data = {
      name: $('tfName').value.trim(), startDate: $('tfStart').value, endDate: $('tfEnd').value,
      currency: code, rateUnit: unit, rateKrw: krw == null ? NaN : krw
    };
    var v = TL.validateTrip(data);
    if (!v.ok) { showTripErrors(v.errors); return; }

    if (tf.mode === 'edit') {
      var trip = findTrip(tf.tripId);
      if (!trip) return;
      trip.name = data.name; trip.startDate = data.startDate; trip.endDate = data.endDate;
      if (!trip.rates) trip.rates = {};
      var changedCurrency = trip.currency !== code;
      if (changedCurrency) trip.updatedAt = Date.now();
      trip.currency = code;
      if (code !== 'KRW') trip.rates[code] = { unit: unit, krw: krw };
      TL.setParticipants(trip, tf.participants || []);
      trip.updatedAt = Date.now();
    } else {
      var nt = TL.makeTrip({ name: data.name, startDate: data.startDate, endDate: data.endDate, currency: code, rateUnit: unit, rateKrw: krw, participants: tf.participants || [] });
      if (tf.fromExampleReset) state.trips = state.trips.filter(function (t) { return !t.isExample; });
      state.trips.push(nt);
      state.activeTripId = nt.id;
      ui.filterRegion = 'all'; ui.filterMethod = 'all';
    }
    persist();
    if (tf.returnToExpense) {
      closeTopSheet(false);
      renderAll();
      if (ui.expenseForm) renderExpenseForm();
      showToast('환율을 저장했어요');
    } else {
      var wasEdit = tf.mode === 'edit';
      closeAllSheets();
      renderAll();
      showToast(wasEdit ? '여행 정보를 저장했어요' : '새 여행을 만들었어요');
    }
  }

  /* ================================================================== *
   *  설정 · 백업 · 내보내기
   * ================================================================== */

  function safeFileName(name) {
    return String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) || '여행';
  }

  function downloadBlob(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* noop */ } }, 2000);
  }

  function exportCSV() {
    var trip = currentTrip();
    if (!trip) { showToast('내보낼 여행이 없어요'); return; }
    if (!trip.expenses.length) { showToast('내보낼 지출이 없어요'); return; }
    var csv = TL.buildCSV(trip);
    downloadBlob('여행가계부_' + safeFileName(trip.name) + '_' + TL.todayStr() + '.csv', new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    showToast('CSV 파일을 만들었어요');
  }

  function exportBackup() {
    var json = JSON.stringify(state, null, 2);
    downloadBlob('여행가계부_백업_' + TL.todayStr() + '.json', new Blob([json], { type: 'application/json' }));
    showToast('백업 파일을 만들었어요');
  }

  function handleRestoreFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      try { parsed = TL.normalizeState(JSON.parse(String(reader.result))); } catch (e) { parsed = null; }
      if (!parsed) { showToast('백업 파일을 읽을 수 없어요'); return; }
      confirmDialog({
        title: '백업으로 되돌릴까요?',
        message: '지금 저장된 여행 ' + state.trips.length + '개가 백업 내용(여행 ' + parsed.trips.length + '개)으로 바뀌어요.\n지금 내용은 되돌릴 수 없어요.',
        okLabel: '불러오기', danger: true
      }).then(function (ok) {
        if (!ok) return;
        state = parsed;
        ui.filterRegion = 'all'; ui.filterMethod = 'all'; ui.lastDeleted = null;
        persist();
        closeAllSheets();
        renderAll();
        showToast('백업을 불러왔어요');
      });
    };
    reader.onerror = function () { showToast('파일을 읽지 못했어요'); };
    reader.readAsText(file);
  }

  function showExampleTrip() {
    var ex = null;
    for (var i = 0; i < state.trips.length; i++) if (state.trips[i].isExample) { ex = state.trips[i]; break; }
    if (ex) {
      state.activeTripId = ex.id;
      ui.filterRegion = 'all'; ui.filterMethod = 'all';
      persist(); closeAllSheets(); renderAll();
      showToast('예시 여행으로 이동했어요');
      return;
    }
    var fresh = TL.createExampleTrip();
    state.trips.push(fresh);
    state.activeTripId = fresh.id;
    ui.filterRegion = 'all'; ui.filterMethod = 'all';
    persist(); closeAllSheets(); renderAll();
    showToast('예시 여행을 다시 불러왔어요');
  }

  function wipeAllData() {
    confirmDialog({
      title: '모든 데이터를 지울까요?',
      message: '모든 여행과 지출이 이 브라우저에서 사라져요.\n되돌릴 수 없어요.',
      okLabel: '모두 지우기', danger: true
    }).then(function (ok) {
      if (!ok) return;
      state = TL.emptyState();
      ui.filterRegion = 'all'; ui.filterMethod = 'all'; ui.lastDeleted = null;
      persist();
      closeAllSheets();
      renderAll();
      showToast('모든 데이터를 지웠어요');
    });
  }

  function copyShareLink() {
    var url = location.href.split('#')[0];
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, url.length);
        var ok = document.execCommand('copy');
        ta.remove();
        showToast(ok ? '링크를 복사했어요' : '주소창의 링크를 복사해 주세요');
      } catch (e) { showToast('주소창의 링크를 복사해 주세요'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { showToast('링크를 복사했어요'); }, fallback);
    } else fallback();
  }

  function openSettingsSheet() {
    var hasExample = state.trips.some(function (t) { return t.isExample; });
    $('settingsStartGroup').classList.toggle('hidden', !hasExample);
    $('btnSettingsCsv').disabled = !currentTrip();
    $('btnInstallApp').classList.toggle('hidden', !deferredInstallPrompt);
    openSheet('settingsSheet');
  }

  /* ================================================================== *
   *  확인 대화상자
   * ================================================================== */

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      confirmResolve = resolve;
      $('confirmTitle').textContent = opts.title || '확인';
      $('confirmMsg').textContent = opts.message || '';
      var ok = $('btnConfirmOk');
      ok.textContent = opts.okLabel || '확인';
      ok.classList.toggle('danger-fill', !!opts.danger);
      $('btnConfirmCancel').textContent = opts.cancelLabel || '취소';
      openSheet('confirmSheet', {
        focus: $('btnConfirmCancel'),
        onClose: function () {
          if (confirmResolve) { var r = confirmResolve; confirmResolve = null; r(false); }
        }
      });
    });
  }

  /* ================================================================== *
   *  이벤트 연결
   * ================================================================== */

  function bindEvents() {
    /* 레이어: 배경 · [data-close] · Esc */
    Array.prototype.forEach.call(document.querySelectorAll('.layer'), function (layer) {
      layer.addEventListener('click', function (e) {
        var t = e.target;
        if (t.closest && t.closest('[data-close]')) {
          if (sheetStack.length && sheetStack[sheetStack.length - 1].el === layer) closeTopSheet(false);
        }
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sheetStack.length) closeTopSheet(false);
    });

    /* 헤더 · 여행 전환 */
    $('btnSettings').addEventListener('click', openSettingsSheet);
    $('btnTripSwitch').addEventListener('click', openTripSheet);

    /* 보기 전환 */
    $('viewSeg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]');
      if (b) setView(b.getAttribute('data-view'));
    });

    /* 필터 */
    $('filters').addEventListener('click', function (e) {
      var r = e.target.closest('[data-filter-region]');
      if (r) { ui.filterRegion = r.getAttribute('data-filter-region'); renderFilters(currentTrip()); renderList(currentTrip()); return; }
      var m = e.target.closest('[data-filter-method]');
      if (m) { ui.filterMethod = m.getAttribute('data-filter-method'); renderFilters(currentTrip()); renderList(currentTrip()); }
    });

    /* 지출 목록 */
    $('expenseList').addEventListener('click', function (e) {
      var act = e.target.closest('[data-action]');
      if (!act) return;
      var a = act.getAttribute('data-action');
      if (a === 'edit-expense') openExpenseSheet('edit', { expenseId: act.getAttribute('data-id') });
      else if (a === 'add-expense') openExpenseSheet('new');
      else if (a === 'clear-filters') { ui.filterRegion = 'all'; ui.filterMethod = 'all'; renderFilters(currentTrip()); renderList(currentTrip()); }
    });

    /* 하단 버튼 · 예시 시작 · 빈 화면 */
    $('btnAddExpense').addEventListener('click', function () { openExpenseSheet('new'); });
    $('btnScanQuick').addEventListener('click', function () { openExpenseSheet('new', { scan: true }); });
    $('btnStartMine').addEventListener('click', function () { openTripForm('new', null, { fromExampleReset: true }); });
    $('btnEmptyNew').addEventListener('click', function () { openTripForm('new', null, {}); });
    $('btnEmptyExample').addEventListener('click', showExampleTrip);

    /* --- 지출 시트 --- */
    $('regionSeg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-region]');
      if (b) runRegionChange(b);
    });
    $('amountInput').addEventListener('input', onExpenseAmountInput);
    $('amountInput').addEventListener('blur', onExpenseAmountBlur);
    $('btnEntrySwap').addEventListener('click', swapEntryCurrency);
    $('expDate').addEventListener('change', function () {
      if (!ui.expenseForm) return;
      ui.expenseForm.date = this.value;
      $('expDate').classList.remove('invalid');
      $('errDate').textContent = '';
    });
    $('dateQuick').addEventListener('click', function (e) {
      var b = e.target.closest('[data-quickdate]');
      if (!b || !ui.expenseForm) return;
      var trip = currentTrip(); if (!trip) return;
      var k = b.getAttribute('data-quickdate');
      var d = k === 'today' ? TL.todayStr() : (k === 'start' ? trip.startDate : trip.endDate);
      ui.expenseForm.date = d;
      $('expDate').value = d;
      $('expDate').classList.remove('invalid');
      $('errDate').textContent = '';
    });
    $('catChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b || !ui.expenseForm) return;
      ui.expenseForm.category = b.getAttribute('data-cat');
      toggleGroup($('catChips'), 'data-cat', ui.expenseForm.category);
      $('errCategory').textContent = '';
    });
    $('methodChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-method]');
      if (!b || !ui.expenseForm) return;
      ui.expenseForm.method = b.getAttribute('data-method');
      toggleGroup($('methodChips'), 'data-method', ui.expenseForm.method);
      $('errMethod').textContent = '';
    });

    /* --- 지출 시트: 결제한 사람 · 나눌 사람 --- */
    $('payerChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-payer]');
      var trip = currentTrip(), f = ui.expenseForm;
      if (!b || !trip || !f) return;
      f.payer = b.getAttribute('data-payer');
      ui.lastPayer = f.payer;
      renderSplitFields(trip, f);
      $('errSplit').textContent = '';
    });
    $('splitChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-splitter]');
      var trip = currentTrip(), f = ui.expenseForm;
      if (!b || !trip || !f) return;
      var parts = trip.participants || [];
      var id = b.getAttribute('data-splitter');
      var cur = f.split ? f.split.slice() : parts.map(function (p) { return p.id; });
      var pos = cur.indexOf(id);
      if (pos === -1) cur.push(id);
      else {
        if (cur.length <= 1) { showToast('나눌 사람은 최소 1명 남아야 해요'); return; }
        cur.splice(pos, 1);
      }
      f.split = cur.length === parts.length ? null : cur;
      $('errSplit').textContent = '';
      renderSplitFields(trip, f);
    });
    $('btnSplitAll').addEventListener('click', function () {
      var trip = currentTrip(), f = ui.expenseForm;
      if (!trip || !f) return;
      f.split = null;
      $('errSplit').textContent = '';
      renderSplitFields(trip, f);
    });
    $('excludeToggle').addEventListener('click', function () {
      var trip = currentTrip(), f = ui.expenseForm;
      if (!trip || !f) return;
      f.excludeFromSettlement = f.excludeFromSettlement !== true;
      $('errSplit').textContent = '';
      renderSplitFields(trip, f);
    });
    $('expMemo').addEventListener('input', function () { if (ui.expenseForm) ui.expenseForm.memo = this.value; });
    $('btnExpenseSave').addEventListener('click', submitExpense);
    $('btnExpenseDelete').addEventListener('click', requestDeleteExpense);
    $('expenseForm').addEventListener('submit', function (e) { e.preventDefault(); submitExpense(); });
    $('btnRateFix').addEventListener('click', function () {
      var trip = currentTrip();
      if (!trip) return;
      openTripForm('edit', trip.id, { returnToExpense: true });
    });

    /* 영수증 */
    $('btnReceiptCamera').addEventListener('click', function () { $('rcCamInput').click(); });
    $('btnReceiptLibrary').addEventListener('click', function () { $('rcLibInput').click(); });
    $('btnReceiptRetake').addEventListener('click', function () { $('rcLibInput').click(); });
    $('btnReceiptRemove').addEventListener('click', function () {
      var f = ui.expenseForm; if (!f) return;
      stopOcr(); resetOcrUi();
      f.receipt = null;
      renderReceiptPreview();
    });
    $('btnReceiptPreview').addEventListener('click', function () {
      var f = ui.expenseForm;
      if (!f || !f.receipt || !f.receipt.thumb) return;
      $('receiptImg').src = f.receipt.thumb;
      $('receiptCaption').textContent = '영수증 사진' + (f.date ? ' · ' + fmtDot(f.date) : '');
      openSheet('receiptSheet');
    });
    $('rcSaveToggle').addEventListener('change', function () {
      if (ui.expenseForm) ui.expenseForm.saveReceipt = this.checked;
    });
    function onReceiptPicked(e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) handleReceiptFile(file);
    }
    $('rcCamInput').addEventListener('change', onReceiptPicked);
    $('rcLibInput').addEventListener('change', onReceiptPicked);
    $('ocrResult').addEventListener('click', function (e) {
      var a = e.target.closest('[data-ocr-amount]');
      if (a) { applyOcrAmount(parseFloat(a.getAttribute('data-ocr-amount'))); return; }
      var d = e.target.closest('[data-ocr-date]');
      if (d) applyOcrDate(d.getAttribute('data-ocr-date'));
    });

    /* --- 여행 목록/폼 --- */
    $('tripListEl').addEventListener('click', function (e) {
      var act = e.target.closest('[data-action]');
      if (!act) return;
      var a = act.getAttribute('data-action'), id = act.getAttribute('data-id');
      if (a === 'switch-trip') switchTrip(id);
      else if (a === 'edit-trip') openTripForm('edit', id, {});
      else if (a === 'delete-trip') requestDeleteTrip(id);
    });
    $('btnNewTrip').addEventListener('click', function () { openTripForm('new', null, {}); });
    $('btnTfPaAdd').addEventListener('click', addTfParticipant);
    $('tfPaInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addTfParticipant(); }
    });
    $('tfParticipants').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tfpa-remove]');
      var tf = ui.tripForm;
      if (!b || !tf) return;
      var id = b.getAttribute('data-tfpa-remove');
      tf.participants = (tf.participants || []).filter(function (p) { return p.id !== id; });
      $('errTfPa').textContent = '';
      renderTfParticipants();
    });
    $('placeChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-place]');
      if (b) choosePlaceChip(b.getAttribute('data-place'));
    });
    $('btnLiveRate').addEventListener('click', function () { requestLiveRate({ force: true, toast: true }); });
    $('btnTripSave').addEventListener('click', submitTrip);
    $('tripForm').addEventListener('submit', function (e) { e.preventDefault(); submitTrip(); });
    $('tfCurrency').addEventListener('change', function () {
      var tf = ui.tripForm; if (!tf) return;
      var v = this.value;
      if (v === '__custom__') {
        $('tfCustomWrap').classList.remove('hidden');
        applyCurrencyRateFields($('tfCustom').value.trim().toUpperCase(), tf.editingTrip);
        $('tfCustom').focus();
      } else {
        $('tfCustomWrap').classList.add('hidden');
        $('tfCustom').value = '';
        $('tfCustom').classList.remove('invalid');
        applyCurrencyRateFields(v, tf.editingTrip);
      }
      $('errCurrency').textContent = '';
      /* 기본 통화를 직접 바꾸면 고른 여행지 칩 표시를 끈다 */
      var ptf = ui.tripForm;
      var preset = ptf && ptf.presetKey ? TL.tripPreset(ptf.presetKey) : null;
      if (preset && preset.currency !== getTripFormCurrency()) ptf.presetKey = null;
      renderPlaceChips();
    });
    $('tfCustom').addEventListener('input', function () {
      var v = this.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
      if (this.value !== v) this.value = v;
      if (ui.tripForm) {
        ui.tripForm.presetKey = null;
        applyCurrencyRateFields(v, ui.tripForm.editingTrip);
        renderPlaceChips();
      }
      $('errCurrency').textContent = '';
    });
    $('tfUnit').addEventListener('change', function () { if (ui.tripForm) { ui.tripForm.rateSource = 'user'; ui.tripForm.liveDate = ''; } updateRateHelp(); });
    $('tfRate').addEventListener('input', function () { if (ui.tripForm) { ui.tripForm.rateSource = 'user'; ui.tripForm.liveDate = ''; } $('tfRate').classList.remove('invalid'); $('errRate').textContent = ''; updateRateHelp(); });
    $('tfStart').addEventListener('change', function () {
      if (this.value && $('tfEnd').value && $('tfEnd').value < this.value) $('tfEnd').value = this.value;
      updateStayLabel(); refreshAutoTripName(); $('errDates').textContent = '';
      this.classList.remove('invalid'); $('tfEnd').classList.remove('invalid');
    });
    $('tfEnd').addEventListener('change', function () {
      if (this.value && $('tfStart').value && this.value < $('tfStart').value) $('tfStart').value = this.value;
      updateStayLabel(); refreshAutoTripName(); $('errDates').textContent = '';
      this.classList.remove('invalid'); $('tfStart').classList.remove('invalid');
    });
    $('tfName').addEventListener('input', function () {
      if (ui.tripForm) ui.tripForm.autoName = this.value.trim() === '';
      $('errName').textContent = ''; this.classList.remove('invalid');
    });

    /* --- 설정 --- */
    $('btnSettingsStart').addEventListener('click', function () { openTripForm('new', null, { fromExampleReset: true }); });
    $('btnSettingsCsv').addEventListener('click', exportCSV);
    $('btnSettingsBackup').addEventListener('click', exportBackup);
    $('btnSettingsRestore').addEventListener('click', function () { $('restoreInput').click(); });
    $('restoreInput').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      if (file) handleRestoreFile(file);
    });
    $('btnSettingsExample').addEventListener('click', showExampleTrip);
    $('btnWipeAll').addEventListener('click', wipeAllData);
    $('btnCopyLink').addEventListener('click', copyShareLink);
    $('btnSettingsShareTrip').addEventListener('click', startShareLink);

    /* --- 공유 링크 시트 --- */
    $('btnShareCopy').addEventListener('click', function () {
      if (!ui.shareUrl) return;
      copyText(ui.shareUrl).then(function (ok) {
        showToast(ok ? '여행 링크를 복사했어요. 카톡에 붙여넣어 보내세요' : '복사하지 못했어요. 위 주소를 길게 눌러 복사해 주세요', { duration: 3000 });
      });
    });
    $('btnShareNative').addEventListener('click', function () {
      var trip = currentTrip();
      if (!trip || !ui.shareUrl || !canNativeShare()) return;
      try {
        navigator.share({ title: trip.name, text: trip.name + ' 여행 경비 정산', url: ui.shareUrl }).catch(function () { /* 취소 포함 */ });
      } catch (e) { showToast('공유 시트를 열지 못했어요'); }
    });
    $('btnShareAltBackup').addEventListener('click', exportBackup);
    $('btnShareAltSummary').addEventListener('click', function () { copySettlementSummary(currentTrip()); });

    /* --- 공유받은 여행 가져오기 시트 --- */
    $('btnImportAdd').addEventListener('click', importPendingTrip);
    $('btnImportClose').addEventListener('click', function () { closeTopSheet(false); });

    /* --- 정산 탭 (매번 다시 그리므로 위임) --- */
    $('settleBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-settle-action]');
      if (!b) return;
      var trip = currentTrip();
      if (!trip) return;
      var action = b.getAttribute('data-settle-action');
      if (action === 'add-participant') settleAddParticipant(trip);
      else if (action === 'add-self') settleAddSelf(trip);
      else if (action === 'focus-add') { var inp = $('settlePaInput'); if (inp) inp.focus(); }
      else if (action === 'remove-participant') requestRemoveParticipant(trip, b.getAttribute('data-id'));
      else if (action === 'toggle-transfer') toggleTransferDone(trip, b.getAttribute('data-key'));
      else if (action === 'copy-summary') copySettlementSummary(trip);
      else if (action === 'share-summary') nativeShareSummary(trip);
      else if (action === 'share-link') startShareLink();
    });
    $('settleBody').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var t = e.target;
      if (!t || !t.id && !(t.hasAttribute && t.hasAttribute('data-pa-input'))) return;
      var trip = currentTrip();
      if (!trip) return;
      if (t.id === 'settlePaInput') { e.preventDefault(); settleAddParticipant(trip); }
      else if (t.hasAttribute('data-pa-input')) { e.preventDefault(); t.blur(); }
    });
    $('settleBody').addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.hasAttribute || !t.hasAttribute('data-pa-input')) return;
      var trip = currentTrip();
      if (!trip) return;
      var id = t.getAttribute('data-pa-input');
      var res = TL.renameParticipant(trip, id, t.value);
      if (!res.ok) {
        showToast(res.error, { duration: 2600 });
        var cur = TL.findParticipant(trip, id);
        t.value = cur ? cur.name : '';
        return;
      }
      persist();
      renderAll();
      showToast('이름을 바꿨어요');
    });

    window.addEventListener('hashchange', importFromHash);

    /* 확인 대화상자 */
    $('btnConfirmOk').addEventListener('click', function () {
      var r = confirmResolve; confirmResolve = null;
      closeTopSheet(false);
      if (r) r(true);
    });

    /* 설치 안내 (안드로이드 Chrome) */
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if ($('settingsSheet').classList.contains('open')) $('btnInstallApp').classList.remove('hidden');
    });
    $('btnInstallApp').addEventListener('click', function () {
      if (!deferredInstallPrompt) return;
      var p = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try { p.prompt(); } catch (e) { /* noop */ }
      $('btnInstallApp').classList.add('hidden');
    });

    /* 네트워크 상태 변화: 오프라인 안내는 OCR 실행 시점에 처리 */
  }

  /* ================================================================== *
   *  시작
   * ================================================================== */
  function init() {
    bindEvents();
    renderAll();
    if (firstRun) persist();
    importFromHash();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* 오프라인 캐시는 없어도 앱은 동작 */ });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
