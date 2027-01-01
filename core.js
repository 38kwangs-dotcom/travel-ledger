/*!
 * 여행 경비 가계부 — core.js
 * 순수 계산 로직 (DOM 의존 없음). 브라우저에서는 window.TL, Node 에서는 module.exports 로 노출됩니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TL = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 1;

  var CATEGORIES = [
    { key: 'flight', label: '항공' },
    { key: 'stay', label: '숙소' },
    { key: 'food', label: '식비' },
    { key: 'transport', label: '교통' },
    { key: 'tour', label: '입장/투어' },
    { key: 'shopping', label: '쇼핑' },
    { key: 'etc', label: '기타' }
  ];

  var METHODS = [
    { key: 'cash', label: '현금' },
    { key: 'card', label: '카드' },
    { key: 'qr', label: 'QR' }
  ];

  var REGIONS = [
    { key: 'kr', label: '한국 결제' },
    { key: 'local', label: '현지 결제' }
  ];

  function idxOf(list, key) {
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return i;
    return -1;
  }
  var CATEGORY_MAP = {};
  CATEGORIES.forEach(function (c) { CATEGORY_MAP[c.key] = c; });
  var METHOD_MAP = {};
  METHODS.forEach(function (m) { METHOD_MAP[m.key] = m; });

  /* 참고용 기본 환율 (2027-01-01 기준, 실제 환율로 꼭 바꿔 쓰세요) */
  var CURRENCIES = {
    KRW: { code: 'KRW', name: '한국 원', symbol: '₩', decimals: 0, preset: null },
    VND: { code: 'VND', name: '베트남 동', symbol: '₫', decimals: 0, preset: { unit: 100, krw: 5.1 } },
    JPY: { code: 'JPY', name: '일본 엔', symbol: '¥', decimals: 0, preset: { unit: 100, krw: 817 } },
    USD: { code: 'USD', name: '미국 달러', symbol: '$', decimals: 2, preset: { unit: 1, krw: 1330 } },
    EUR: { code: 'EUR', name: '유로', symbol: '€', decimals: 2, preset: { unit: 1, krw: 1406 } },
    NZD: { code: 'NZD', name: '뉴질랜드 달러', symbol: 'NZ$', decimals: 2, preset: { unit: 1, krw: 709 } },
    THB: { code: 'THB', name: '태국 바트', symbol: '฿', decimals: 2, preset: { unit: 1, krw: 39 } },
    CNY: { code: 'CNY', name: '중국 위안', symbol: '¥', decimals: 2, preset: { unit: 1, krw: 200 } },
    TWD: { code: 'TWD', name: '대만 달러', symbol: 'NT$', decimals: 0, preset: { unit: 1, krw: 40 } },
    SGD: { code: 'SGD', name: '싱가포르 달러', symbol: 'S$', decimals: 2, preset: { unit: 1, krw: 1020 } },
    HKD: { code: 'HKD', name: '홍콩 달러', symbol: 'HK$', decimals: 2, preset: { unit: 1, krw: 169 } },
    GBP: { code: 'GBP', name: '영국 파운드', symbol: '£', decimals: 2, preset: { unit: 1, krw: 1689 } },
    AUD: { code: 'AUD', name: '호주 달러', symbol: 'A$', decimals: 2, preset: { unit: 1, krw: 861 } },
    PHP: { code: 'PHP', name: '필리핀 페소', symbol: '₱', decimals: 2, preset: { unit: 1, krw: 20.7 } },
    MYR: { code: 'MYR', name: '말레이시아 링깃', symbol: 'RM', decimals: 2, preset: { unit: 1, krw: 318 } },
    IDR: { code: 'IDR', name: '인도네시아 루피아', symbol: 'Rp', decimals: 0, preset: { unit: 100, krw: 7.2 } },
    CAD: { code: 'CAD', name: '캐나다 달러', symbol: 'C$', decimals: 2, preset: { unit: 1, krw: 921 } }
  };
  var CURRENCY_ORDER = ['KRW', 'VND', 'JPY', 'USD', 'EUR', 'NZD', 'THB', 'CNY', 'TWD', 'SGD', 'HKD', 'GBP', 'AUD', 'PHP', 'MYR', 'IDR', 'CAD'];

  /* 무료 공개 환율 API (API 키 없음 · CORS 허용 · 원화(KRW) 기준 · 하루 한 번 갱신) */
  var RATE_API_URL = 'https://open.er-api.com/v6/latest/KRW';

  /* 인기 여행지 원터치 프리셋 — 여행 추가/수정 시트 위쪽 칩.
   * label: 칩에 보이는 이름 / name: 여행 이름 기본 제안에 쓰는 이름 / currency: 기본 통화 */
  var TRIP_PRESETS = [
    { key: 'jeju', label: '제주', name: '제주', currency: 'KRW' },
    { key: 'phuquoc', label: '푸꾸옥', name: '푸꾸옥', currency: 'VND' },
    { key: 'danang', label: '다낭/나트랑', name: '다낭·나트랑', currency: 'VND' },
    { key: 'japan', label: '도쿄/오사카', name: '도쿄·오사카', currency: 'JPY' },
    { key: 'thailand', label: '방콕/푸켓', name: '방콕·푸켓', currency: 'THB' },
    { key: 'taipei', label: '타이베이', name: '타이베이', currency: 'TWD' },
    { key: 'singapore', label: '싱가포르', name: '싱가포르', currency: 'SGD' },
    { key: 'hongkong', label: '홍콩', name: '홍콩', currency: 'HKD' },
    { key: 'europe', label: '유럽', name: '유럽', currency: 'EUR' },
    { key: 'usa', label: '미국/괌', name: '미국·괌', currency: 'USD' },
    { key: 'auckland', label: '오클랜드', name: '오클랜드', currency: 'NZD' },
    { key: 'australia', label: '시드니/멜버른', name: '시드니·멜버른', currency: 'AUD' }
  ];

  /* ------------------------------------------------------------------ *
   *  기본 도우미
   * ------------------------------------------------------------------ */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad4(n) { return String(n).padStart(4, '0'); }

  function currencyInfo(code) {
    var c = CURRENCIES[code];
    if (c) return c;
    return { code: code || '', name: code || '', symbol: code || '', decimals: 2, preset: null };
  }
  function isKnownCurrency(code) { return !!CURRENCIES[code]; }

  function roundTo(n, decimals) {
    var f = Math.pow(10, decimals || 0);
    return Math.round((Number(n) + Number.EPSILON) * f) / f;
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* 금액 입력 문자열 -> 숫자 (콤마·공백·통화기호 무시. 소수점은 '.'만) */
  function parseAmountInput(input) {
    if (input === null || input === undefined) return null;
    var s = String(input).trim();
    if (!s) return null;
    s = s.replace(/[\uFF10-\uFF19]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
    s = s.replace(/[\s\u00A0\u202F,₩원]/g, '');
    s = s.replace(/[A-Za-z$€£¥₫₱฿]/g, '');
    s = s.replace(/\uFF0E/g, '.');
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function formatNumber(n, decimals) {
    var d = Math.max(0, Math.min(6, decimals == null ? 0 : decimals));
    if (!isFinite(n)) return '-';
    var neg = n < 0;
    var fixed = Math.abs(n).toFixed(d);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }

  /* 예: formatMoney(1250000,'VND') -> "1,250,000 VND", formatMoney(68750,'KRW') -> "68,750원" */
  function formatMoney(amount, code) {
    if (!isFinite(amount)) return '-';
    var c = currencyInfo(code);
    if (code === 'KRW') return formatNumber(Math.round(amount), 0) + '원';
    return formatNumber(amount, c.decimals) + ' ' + code;
  }
  function formatKRW(n) { return formatNumber(Math.round(Number(n) || 0), 0) + '원'; }

  function pctOf(part, total) {
    if (!(total > 0)) return 0;
    return Math.round((part / total) * 1000) / 10;
  }

  /* ------------------------------------------------------------------ *
   *  날짜 (YYYY-MM-DD, 시간대 영향 없는 UTC 계산)
   * ------------------------------------------------------------------ */

  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function isValidDateStr(s) {
    if (typeof s !== 'string') return false;
    var m = DATE_RE.exec(s);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function dateToUTC(s) {
    var m = DATE_RE.exec(s);
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }
  function addDaysStr(s, n) {
    var dt = new Date(dateToUTC(s) + n * 86400000);
    return pad4(dt.getUTCFullYear()) + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }
  function daysBetween(a, b) {
    if (!isValidDateStr(a) || !isValidDateStr(b)) return 0;
    return Math.round((dateToUTC(b) - dateToUTC(a)) / 86400000);
  }
  function todayStr(d) {
    var t = d || new Date();
    return pad4(t.getFullYear()) + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
  }
  function weekdayOf(dateStr) {
    if (!isValidDateStr(dateStr)) return '';
    return ['일', '월', '화', '수', '목', '금', '토'][new Date(dateToUTC(dateStr)).getUTCDay()];
  }
  function tripNights(trip) {
    if (!trip) return 0;
    var n = daysBetween(trip.startDate, trip.endDate);
    return n > 0 ? n : 0;
  }
  function tripDayCount(trip) {
    if (!trip || !isValidDateStr(trip.startDate) || !isValidDateStr(trip.endDate)) return 0;
    var n = daysBetween(trip.startDate, trip.endDate);
    return n >= 0 ? n + 1 : 0;
  }
  function stayLabel(trip) {
    var d = tripDayCount(trip);
    if (!d) return '';
    var n = tripNights(trip);
    return n > 0 ? n + '박 ' + d + '일' : '당일치기';
  }

  /* ------------------------------------------------------------------ *
   *  환율 · 지출 계산
   * ------------------------------------------------------------------ */

  function normalizeRate(r) {
    if (!r) return null;
    var unit = Number(r.unit), krw = Number(r.krw);
    if (!(unit > 0) || !(krw > 0) || !isFinite(unit) || !isFinite(krw)) return null;
    return { unit: unit, krw: krw };
  }

  /* 통화 코드의 환율 설정. KRW 는 항상 1:1 */
  function rateFor(trip, code) {
    code = code || (trip && trip.currency);
    if (!code) return null;
    if (code === 'KRW') return { unit: 1, krw: 1 };
    return normalizeRate(trip && trip.rates ? trip.rates[code] : null);
  }

  function krwPerUnit(rate) {
    var r = normalizeRate(rate);
    return r ? r.krw / r.unit : null;
  }

  /* 현지 금액 -> 원화 (원 단위 반올림) */
  function toKRW(amount, rate) {
    var r = normalizeRate(rate);
    if (!r) return null;
    var v = Number(amount) * r.krw / r.unit;
    return isFinite(v) ? Math.round(v) : null;
  }

  /* 원화 -> 현지 금액 (반올림 전 값) */
  function toLocal(krw, rate) {
    var r = normalizeRate(rate);
    if (!r) return null;
    var v = Number(krw) * r.unit / r.krw;
    return isFinite(v) ? v : null;
  }

  /* ------------------------------------------------------------------ *
   *  실시간 환율 (open.er-api.com 무료 공개 API) · 인기 여행지 프리셋
   * ------------------------------------------------------------------ */

  function tripPreset(key) {
    for (var i = 0; i < TRIP_PRESETS.length; i++) if (TRIP_PRESETS[i].key === key) return TRIP_PRESETS[i];
    return null;
  }

  /* 여행 이름 기본 제안: 기간이 있으면 "푸꾸옥 3박 4일", 없으면 "푸꾸옥" */
  function suggestTripName(presetOrKey, startDate, endDate) {
    var p = typeof presetOrKey === 'string' ? tripPreset(presetOrKey) : presetOrKey;
    if (!p) return '';
    var stay = stayLabel({ startDate: startDate, endDate: endDate });
    return stay ? p.name + ' ' + stay : p.name;
  }

  /* 환율 단위는 기존 참고 환율과 같은 규칙: 프리셋이 있으면 그 단위(100 VND·100 JPY·100 IDR), 없으면 1 */
  function rateUnitFor(code) {
    var c = CURRENCIES[String(code || '').toUpperCase()];
    if (c && c.preset && c.preset.unit > 0) return c.preset.unit;
    return 1;
  }

  /* 환율 숫자 반올림: 100 이상은 정수, 10 이상은 소수 1자리, 1 이상은 소수 2자리, 그 아래는 3~4자리.
   * 예) 100 VND = 5.11원 · 100 JPY = 817원 · 1 USD = 1,330원 · 1 THB = 39원 (0 이 되면 null) */
  function roundRateValue(v) {
    v = Number(v);
    if (!(v > 0) || !isFinite(v)) return null;
    var dec = v >= 100 ? 0 : (v >= 10 ? 1 : (v >= 1 ? 2 : (v >= 0.01 ? 3 : 4)));
    var r = roundTo(v, dec);
    return r > 0 ? r : null;
  }

  /* unix 초(또는 밀리초) -> 한국 시간(KST) 날짜 문자열 YYYY-MM-DD */
  function kstDateFromUnix(unix) {
    var n = Number(unix);
    if (!(n > 0) || !isFinite(n)) return '';
    if (n > 1e11) n = n / 1000;
    var d = new Date((n + 9 * 3600) * 1000);
    if (!isFinite(d.getTime())) return '';
    return pad4(d.getUTCFullYear()) + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  /* open.er-api.com/v6/latest/KRW 응답을 앱에서 쓰는 모양으로 바꾼다.
   * 응답의 rates 는 "1 KRW = 몇 단위" 라서 뒤집어 1 단위당 원화(krwPer)를 만든다.
   * 모양이 이상하면 null. */
  function parseRateApi(json) {
    if (!json || typeof json !== 'object') return null;
    if (json.result !== 'success') return null;
    if (String(json.base_code || '').toUpperCase() !== 'KRW') return null;
    if (!json.rates || typeof json.rates !== 'object') return null;
    var krwPer = {};
    Object.keys(json.rates).forEach(function (k) {
      var code = String(k).toUpperCase();
      var perKrw = Number(json.rates[k]);
      if (!(perKrw > 0) || !isFinite(perKrw)) return;
      if (code === 'KRW') return;
      krwPer[code] = 1 / perKrw;
    });
    if (!(krwPer.USD > 0)) return null;
    var unix = Number(json.time_last_update_unix) || 0;
    var date = kstDateFromUnix(unix);
    if (!date && typeof json.time_last_update_utc === 'string') {
      var t = new Date(json.time_last_update_utc).getTime();
      if (isFinite(t)) date = kstDateFromUnix(t / 1000);
    }
    return { base: 'KRW', updatedUnix: unix, updatedDate: date, krwPer: krwPer };
  }

  /* 파싱한 실시간 환율에서 통화 하나를 앱 환율 모양 { unit, krw } 로. 없으면 null. (KRW 는 환율이 필요 없어 null) */
  function apiRateFor(parsed, code) {
    if (!parsed || !parsed.krwPer) return null;
    code = String(code || '').toUpperCase();
    if (!code || code === 'KRW') return null;
    var per = parsed.krwPer[code];
    if (!(per > 0) || !isFinite(per)) return null;
    var unit = rateUnitFor(code);
    var krw = roundRateValue(per * unit);
    if (!krw) return null;
    return { unit: unit, krw: krw };
  }

  /* 환율 옆에 작게 붙이는 기준 시점 문구: "실시간 · 2027-01-01 기준" */
  function liveRateTag(parsed) {
    var d = parsed && parsed.updatedDate;
    return d ? '실시간 · ' + d + ' 기준' : '실시간 환율';
  }

  /* 지출 1건의 원화 값 (표시값과 합계가 어긋나지 않게 항목별 반올림 값을 그대로 합산) */
  function expenseKRW(exp, trip) {
    if (!exp) return 0;
    var amt = Number(exp.amount);
    if (!isFinite(amt)) return 0;
    if (exp.region === 'kr') return Math.round(amt);
    var r = rateFor(trip, exp.currency || (trip && trip.currency));
    if (!r) return 0;
    return Math.round(amt * r.krw / r.unit);
  }
  function expenseHasRate(exp, trip) {
    if (!exp) return false;
    if (exp.region === 'kr') return true;
    return !!rateFor(trip, exp.currency || (trip && trip.currency));
  }

  function computeSummary(trip) {
    var exps = (trip && trip.expenses) || [];
    var summary = {
      count: exps.length,
      totalKRW: 0, krTotal: 0, localKRW: 0, krCount: 0, localCount: 0,
      localByCurrency: [],
      methods: METHODS.map(function (m) { return { key: m.key, label: m.label, krw: 0, count: 0, pct: 0 }; }),
      categories: CATEGORIES.map(function (c) { return { key: c.key, label: c.label, krw: 0, count: 0, pct: 0 }; }),
      region: { kr: { krw: 0, pct: 0 }, local: { krw: 0, pct: 0 } },
      days: [],
      missingRate: []
    };
    var curMap = {}, dayMap = {}, missing = {};
    exps.forEach(function (exp) {
      var k = expenseKRW(exp, trip);
      var isKr = exp.region === 'kr';
      summary.totalKRW += k;
      if (isKr) {
        summary.krTotal += k; summary.krCount++;
      } else {
        summary.localKRW += k; summary.localCount++;
        var code = exp.currency || (trip && trip.currency) || '';
        if (!curMap[code]) curMap[code] = { currency: code, amount: 0, krw: 0, count: 0, hasRate: true };
        curMap[code].amount += Number(exp.amount) || 0;
        curMap[code].krw += k;
        curMap[code].count++;
        if (!rateFor(trip, code)) { curMap[code].hasRate = false; missing[code] = true; }
      }
      var m = summary.methods[idxOf(METHODS, exp.method)];
      if (m) { m.krw += k; m.count++; }
      var c = summary.categories[idxOf(CATEGORIES, exp.category)];
      if (c) { c.krw += k; c.count++; }
      var d = exp.date || '';
      if (!dayMap[d]) dayMap[d] = { date: d, krw: 0, count: 0 };
      dayMap[d].krw += k; dayMap[d].count++;
    });
    summary.methods.forEach(function (m) { m.pct = pctOf(m.krw, summary.totalKRW); });
    summary.categories.forEach(function (c) { c.pct = pctOf(c.krw, summary.totalKRW); });
    summary.categories = summary.categories
      .filter(function (c) { return c.count > 0; })
      .sort(function (a, b) { return (b.krw - a.krw) || (idxOf(CATEGORIES, a.key) - idxOf(CATEGORIES, b.key)); });
    summary.region.kr = { krw: summary.krTotal, pct: pctOf(summary.krTotal, summary.totalKRW) };
    summary.region.local = { krw: summary.localKRW, pct: pctOf(summary.localKRW, summary.totalKRW) };
    summary.localByCurrency = Object.keys(curMap).map(function (k) {
      var o = curMap[k];
      o.amount = roundTo(o.amount, currencyInfo(k).decimals);
      return o;
    }).sort(function (a, b) { return b.krw - a.krw; });
    summary.missingRate = Object.keys(missing);
    summary.days = Object.keys(dayMap).filter(Boolean).sort().map(function (d) { return dayMap[d]; });
    return summary;
  }

  /* ------------------------------------------------------------------ *
   *  필터 · 정렬 · 그룹
   * ------------------------------------------------------------------ */

  function filterExpenses(expenses, filters) {
    var f = filters || {};
    return (expenses || []).filter(function (e) {
      if (f.region && f.region !== 'all' && e.region !== f.region) return false;
      if (f.method && f.method !== 'all' && e.method !== f.method) return false;
      return true;
    });
  }

  /* 날짜 오름차순 (같은 날짜는 입력한 순서 그대로) */
  function sortExpenses(expenses) {
    return (expenses || []).map(function (e, i) { return { e: e, i: i }; })
      .sort(function (a, b) {
        if (a.e.date < b.e.date) return -1;
        if (a.e.date > b.e.date) return 1;
        return a.i - b.i;
      })
      .map(function (x) { return x.e; });
  }

  function groupByDate(expenses, trip) {
    var sorted = sortExpenses(expenses);
    var out = [], map = {};
    sorted.forEach(function (e) {
      var d = e.date || '';
      if (!map[d]) { map[d] = { date: d, items: [], krw: 0 }; out.push(map[d]); }
      map[d].items.push(e);
      map[d].krw += expenseKRW(e, trip);
    });
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  생성 · 검증 · 정규화
   * ------------------------------------------------------------------ */

  function validateTrip(input) {
    var errors = {};
    input = input || {};
    var name = String(input.name || '').trim();
    if (!name) errors.name = '여행 이름을 입력해 주세요.';
    else if (name.length > 40) errors.name = '여행 이름은 40자까지 쓸 수 있어요.';
    if (!isValidDateStr(input.startDate)) errors.startDate = '출발일을 골라 주세요.';
    if (!isValidDateStr(input.endDate)) errors.endDate = '도착일을 골라 주세요.';
    if (isValidDateStr(input.startDate) && isValidDateStr(input.endDate) && input.endDate < input.startDate) {
      errors.endDate = '도착일은 출발일과 같거나 뒤여야 해요.';
    }
    var code = String(input.currency || '').toUpperCase();
    if (!code) errors.currency = '기본 통화를 골라 주세요.';
    else if (!/^[A-Z]{2,5}$/.test(code)) errors.currency = '통화 코드는 영문 2~5자로 입력해 주세요.';
    if (code && code !== 'KRW') {
      var unit = Number(input.rateUnit), krw = Number(input.rateKrw);
      if (!(unit > 0) || !isFinite(unit)) errors.rate = '환율의 단위를 입력해 주세요.';
      else if (!(krw > 0) || !isFinite(krw)) errors.rate = '환율을 입력해 주세요. (예: 100 VND = 5.1)';
    }
    return { ok: Object.keys(errors).length === 0, errors: errors };
  }

  function validateExpense(input, trip) {
    var errors = {};
    input = input || {};
    var amt = Number(input.amount);
    if (!isFinite(amt) || amt <= 0) errors.amount = '금액을 입력해 주세요.';
    if (!isValidDateStr(input.date)) errors.date = '날짜를 골라 주세요.';
    if (input.region !== 'kr' && input.region !== 'local') errors.region = '결제 구분을 골라 주세요.';
    if (!CATEGORY_MAP[input.category]) errors.category = '카테고리를 골라 주세요.';
    if (!METHOD_MAP[input.method]) errors.method = '결제수단을 골라 주세요.';
    if (input.region === 'local' && trip && trip.currency !== 'KRW' && !rateFor(trip, input.currency || trip.currency)) {
      errors.rate = '환율을 먼저 정해 주세요.';
    }
    return { ok: Object.keys(errors).length === 0, errors: errors };
  }

  function makeTrip(input) {
    input = input || {};
    var code = String(input.currency || 'KRW').toUpperCase();
    var now = Date.now();
    var rates = {};
    if (input.rates && typeof input.rates === 'object') {
      Object.keys(input.rates).forEach(function (k) {
        var r = normalizeRate(input.rates[k]);
        if (r) rates[k] = r;
      });
    }
    if (code !== 'KRW') {
      var r0 = normalizeRate({ unit: input.rateUnit, krw: input.rateKrw });
      if (r0) rates[code] = r0;
    }
    return {
      id: input.id || uid('trip'),
      name: String(input.name || '').trim(),
      startDate: input.startDate,
      endDate: input.endDate,
      currency: code,
      rates: rates,
      isExample: !!input.isExample,
      expenses: Array.isArray(input.expenses) ? input.expenses : [],
      createdAt: input.createdAt || now,
      updatedAt: now
    };
  }

  function makeExpense(input) {
    input = input || {};
    var region = input.region === 'kr' ? 'kr' : 'local';
    var code = region === 'kr' ? 'KRW' : String(input.currency || 'KRW').toUpperCase();
    var dec = region === 'kr' ? 0 : currencyInfo(code).decimals;
    var receipt = null;
    if (input.receipt && typeof input.receipt.img === 'string' && input.receipt.img.indexOf('data:image/') === 0) {
      receipt = { img: input.receipt.img, addedAt: input.receipt.addedAt || Date.now() };
    }
    return {
      id: input.id || uid('exp'),
      date: input.date,
      region: region,
      category: input.category,
      method: input.method,
      amount: roundTo(Number(input.amount) || 0, dec),
      currency: code,
      memo: String(input.memo == null ? '' : input.memo).slice(0, 120),
      receipt: receipt,
      createdAt: input.createdAt || Date.now()
    };
  }

  function normalizeExpense(e) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null;
    var region = e.region === 'kr' ? 'kr' : (e.region === 'local' ? 'local' : null);
    if (!region) return null;
    if (!CATEGORY_MAP[e.category] || !METHOD_MAP[e.method]) return null;
    var amt = Number(e.amount);
    if (!isFinite(amt) || amt < 0) return null;
    var code = region === 'kr' ? 'KRW' : String(e.currency || 'KRW').toUpperCase();
    var receipt = null;
    if (e.receipt && typeof e.receipt.img === 'string' && e.receipt.img.indexOf('data:image/') === 0 && e.receipt.img.length <= 600000) {
      receipt = { img: e.receipt.img, addedAt: Number(e.receipt.addedAt) || 0 };
    }
    return {
      id: e.id,
      date: isValidDateStr(e.date) ? e.date : null,
      region: region,
      category: e.category,
      method: e.method,
      amount: amt,
      currency: code,
      memo: String(e.memo == null ? '' : e.memo).slice(0, 120),
      receipt: receipt,
      createdAt: Number(e.createdAt) || 0
    };
  }

  function normalizeTrip(t) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) return null;
    if (!isValidDateStr(t.startDate) || !isValidDateStr(t.endDate)) return null;
    var code = String(t.currency || 'KRW').toUpperCase();
    var rates = {};
    if (t.rates && typeof t.rates === 'object') {
      Object.keys(t.rates).forEach(function (k) {
        var r = normalizeRate(t.rates[k]);
        if (r) rates[String(k).toUpperCase()] = r;
      });
    }
    var expenses = Array.isArray(t.expenses) ? t.expenses.map(normalizeExpense).filter(function (e) { return e && e.date; }) : [];
    return {
      id: t.id,
      name: String(t.name || '이름 없는 여행').slice(0, 60),
      startDate: t.startDate,
      endDate: t.endDate,
      currency: code,
      rates: rates,
      isExample: !!t.isExample,
      expenses: expenses,
      createdAt: Number(t.createdAt) || 0,
      updatedAt: Number(t.updatedAt) || 0
    };
  }

  function defaultPrefs() {
    return { method: 'card', category: 'food', region: 'local' };
  }

  function normalizePrefs(p) {
    p = p && typeof p === 'object' ? p : {};
    return {
      method: METHOD_MAP[p.method] ? p.method : 'card',
      category: CATEGORY_MAP[p.category] ? p.category : 'food',
      region: p.region === 'kr' ? 'kr' : 'local'
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.trips)) return null;
    var trips = raw.trips.map(normalizeTrip).filter(Boolean);
    var activeTripId = typeof raw.activeTripId === 'string' ? raw.activeTripId : null;
    var exists = trips.some(function (t) { return t.id === activeTripId; });
    if (!exists) activeTripId = trips.length ? trips[0].id : null;
    return { version: VERSION, activeTripId: activeTripId, trips: trips, prefs: normalizePrefs(raw.prefs) };
  }

  /* ------------------------------------------------------------------ *
   *  예시 데이터 — 푸꾸옥 6박 7일 예시 (2026-12-26 ~ 2027-01-01 = 6박 7일)
   * ------------------------------------------------------------------ */

  function createExampleTrip() {
    var base = 1798200000000; /* 2026-12-26 무렵 고정 타임스탬프 */
    function ex(i, date, region, category, method, amount, currency, memo) {
      var e = makeExpense({ id: 'ex' + pad2(i), date: date, region: region, category: category, method: method, amount: amount, currency: currency, memo: memo, createdAt: base + i * 60000 });
      return e;
    }
    var expenses = [
      ex(1, '2026-12-26', 'kr', 'flight', 'card', 1286400, 'KRW', '왕복 항공권 4인 · 사전 결제'),
      ex(2, '2026-12-26', 'kr', 'stay', 'card', 1845000, 'KRW', '리조트 6박 · 조식 포함 · 사전 결제'),
      ex(3, '2026-12-26', 'kr', 'transport', 'card', 44000, 'KRW', '공항 리무진 4인'),
      ex(4, '2026-12-26', 'local', 'transport', 'qr', 285000, 'VND', '공항 → 리조트 그랩'),
      ex(5, '2026-12-26', 'local', 'food', 'card', 1250000, 'VND', '첫날 저녁 씨푸드'),
      ex(6, '2026-12-27', 'local', 'food', 'cash', 240000, 'VND', '로컬 쌀국수 아침'),
      ex(7, '2026-12-27', 'local', 'food', 'qr', 185000, 'VND', '카페 스무디'),
      ex(8, '2026-12-27', 'local', 'tour', 'cash', 1600000, 'VND', '호핑투어 4인 · 현장 결제'),
      ex(9, '2026-12-28', 'kr', 'tour', 'card', 248000, 'KRW', '사파리 & 빈원더스 입장권 4인'),
      ex(10, '2026-12-28', 'local', 'transport', 'qr', 320000, 'VND', '빈원더스 왕복 그랩'),
      ex(11, '2026-12-28', 'local', 'food', 'card', 2150000, 'VND', '뷔페 저녁'),
      ex(12, '2026-12-28', 'local', 'shopping', 'cash', 520000, 'VND', '야시장 기념품'),
      ex(13, '2026-12-29', 'local', 'etc', 'cash', 700000, 'VND', '마사지 2인'),
      ex(14, '2026-12-29', 'local', 'food', 'qr', 96000, 'VND', '편의점 간식'),
      ex(15, '2026-12-30', 'local', 'food', 'cash', 700000, 'VND', '해산물 시장 저녁'),
      ex(16, '2026-12-30', 'local', 'shopping', 'card', 640000, 'VND', '커피 · 캐슈넛 선물'),
      ex(17, '2026-12-30', 'local', 'food', 'qr', 150000, 'VND', '해변 카페 음료'),
      ex(18, '2027-01-01', 'local', 'transport', 'qr', 265000, 'VND', '리조트 → 공항 그랩')
    ];
    return makeTrip({
      id: 'trip_example',
      name: '푸꾸옥 6박 7일 예시',
      startDate: '2026-12-26',
      endDate: '2027-01-01',
      currency: 'VND',
      rateUnit: 100,
      rateKrw: 5.1,
      isExample: true,
      expenses: expenses,
      createdAt: base
    });
  }

  function createExampleState() {
    var trip = createExampleTrip();
    return { version: VERSION, activeTripId: trip.id, trips: [trip], prefs: defaultPrefs() };
  }

  function emptyState() {
    return { version: VERSION, activeTripId: null, trips: [], prefs: defaultPrefs() };
  }

  /* ------------------------------------------------------------------ *
   *  CSV (UTF-8 BOM, 엑셀에서 한글 안 깨짐)
   * ------------------------------------------------------------------ */

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function plainNumber(amount, decimals) {
    return String(roundTo(Number(amount) || 0, decimals));
  }

  function buildCSV(trip) {
    var head = ['날짜', '구분', '카테고리', '결제수단', '금액', '통화', '원화(KRW)', '메모'];
    var rows = [head];
    sortExpenses((trip && trip.expenses) || []).forEach(function (e) {
      var code = e.region === 'kr' ? 'KRW' : (e.currency || trip.currency);
      var cat = CATEGORY_MAP[e.category] ? CATEGORY_MAP[e.category].label : e.category;
      var met = METHOD_MAP[e.method] ? METHOD_MAP[e.method].label : e.method;
      rows.push([
        e.date,
        e.region === 'kr' ? '한국 결제' : '현지 결제',
        cat, met,
        plainNumber(e.amount, currencyInfo(code).decimals),
        code,
        String(Math.round(expenseKRW(e, trip))),
        e.memo || ''
      ]);
    });
    return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  /* ------------------------------------------------------------------ *
   *  영수증 OCR — 글자에서 총액 후보 · 날짜 후보 뽑기
   * ------------------------------------------------------------------ */

  function cleanOcrText(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/[\uFF10-\uFF19]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .trim();
  }

  function stripDiacritics(s) {
    /* NFD 로 발음기호를 떼었다가 NFC 로 한글 음절을 다시 합친다 (한글은 NFD 에서 자모로 풀리므로) */
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D');
  }

  /* 키워드 비교용: 대문자, 발음기호 제거, 글자/숫자/한글/한자만 남기고 공백 정리 */
  function normLine(line) {
    var s = stripDiacritics(String(line || '').toUpperCase());
    s = s.replace(/[^0-9A-Z\u00C0-\u024F\u1E00-\u1EFF\uAC00-\uD7A3\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  var TOTAL_KEYS = [
    'GRAND TOTAL', 'TOTAL AMOUNT', 'TOTAL DUE', 'AMOUNT DUE', 'TOTAL', 'NET TOTAL', 'TOTAL PAYABLE',
    'TONG CONG', 'TONG TIEN', 'TONG THANH TOAN', 'THANH TOAN', 'TONG CONG TIEN', 'CONG CONG',
    '합계', '총액', '총합계', '받을금액', '결제금액', '판매금액', '영수증금액', '청구금액', '정산금액', '합계금액',
    '合計', '合计', '總計', '总计', '总价', '金額', '金额', 'お会計', 'お会計額', '合計金額'
  ];
  var SUB_KEYS = ['SUBTOTAL', 'SUB TOTAL', 'TAM TINH', '공급가액', '과세물품가액', '세전', '小計', '小计', '税抜', '税別', '내역합계'];
  var NEG_KEYS = [
    'CHANGE', 'TIEN THUA', 'TIEN THOI', 'TIEN TRA LAI', 'TRA LAI', 'CASH', 'TIEN KHACH DUA', 'KHACH DUA', 'TIEN MAT',
    'THUE', 'VAT', 'GTGT', 'TAX', 'DISCOUNT', 'GIAM GIA', '할인', '거스름', '거스름돈', '부가세', '세액', '과세', '봉사료',
    'TICH DIEM', '적립', '포인트', 'MEMBER', 'BARCODE', 'HOTLINE', 'DIEN THOAI', 'SDT', 'PHONE', 'TEL', 'MST', 'MA SO THUE',
    'SO HOA DON', 'INVOICE NO', 'TABLE', 'ORDER NO', 'BILL NO', 'RECEIPT NO', '영수증번호', '주문번호'
  ];

  function hasPhrase(norm, key) {
    if (/[A-Z]/.test(key)) return (' ' + norm + ' ').indexOf(' ' + key + ' ') !== -1;
    return norm.indexOf(key) !== -1;
  }
  function hasAny(norm, keys) {
    for (var i = 0; i < keys.length; i++) if (hasPhrase(norm, keys[i])) return true;
    return false;
  }

  function blankSpan(s, start, len) { return s.slice(0, start) + new Array(len + 1).join(' ') + s.slice(start + len); }

  /* 금액이 아닌 숫자(날짜·시간·카드/전화번호)를 같은 길이의 공백으로 가림 */
  function maskNonMoney(line) {
    var s = String(line);
    var patterns = [
      /[xX]\s*\d{1,3}(?![0-9A-Za-z])/g,
      /\d{4}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일?/g,
      /\d{4}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2}/g,
      /\d{1,2}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{4}/g,
      /\d{1,2}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{2}(?!\d)/g,
      /\d{1,2}\s*월\s*\d{1,2}\s*일/g,
      /\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?/g,
      /\b\d{4}[\s\-]\d{4}[\s\-]\d{4}[\s\-]\d{4}\b/g,
      /\+?\d{2,3}[\s\-]\d{3,4}[\s\-]\d{4}\b/g,
      /\b0\d{8,10}\b/g
    ];
    patterns.forEach(function (re) { s = s.replace(re, function (m) { return new Array(m.length + 1).join(' '); }); });
    return s;
  }

  var NUM_RE = /\d{1,3}(?:[.,\u00A0\u202F ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;

  function findNumberTokens(line) {
    var out = [], m;
    NUM_RE.lastIndex = 0;
    while ((m = NUM_RE.exec(line))) {
      var start = m.index, end = m.index + m[0].length;
      var prev = start > 0 ? line.charAt(start - 1) : '';
      var next = end < line.length ? line.charAt(end) : '';
      if (/[0-9.,]/.test(prev) || /[0-9]/.test(next)) continue;
      out.push({ raw: m[0], start: start, end: end });
    }
    return out;
  }

  /* "1,250,000" / "1.250.000" / "1 250 000" / "12.50" / "12,50" → 숫자 */
  function parseReceiptNumber(raw) {
    var t = String(raw).replace(/[\u00A0\u202F ]/g, '');
    var hasComma = t.indexOf(',') !== -1, hasDot = t.indexOf('.') !== -1;
    if (hasComma && hasDot) {
      var last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
      var head = t.slice(0, last).replace(/[.,]/g, '');
      var frac = t.slice(last + 1);
      return Number(head + '.' + frac);
    }
    if (!hasComma && !hasDot) return Number(t);
    var sep = hasComma ? ',' : '.';
    var parts = t.split(sep);
    if (parts.length > 2) return Number(parts.join(''));
    if (parts[1].length === 3) return Number(parts[0] + parts[1]);
    return Number(parts[0] + '.' + parts[1]);
  }

  function isPlausibleMoney(tok, value, line) {
    var before = line.slice(0, tok.start);
    var after = line.slice(tok.end);
    if (/^\s*%/.test(after)) return false;
    if (/[xX]\s*$/.test(before) && value < 1000) return false;      /* x 2 같은 수량 */
    if (/^\s*[xX]\s*\d/.test(after) && value < 1000) return false;  /* 2 x 처럼 앞에 온 수량 */
    var digits = tok.raw.replace(/[^0-9]/g, '');
    if (digits.length >= 12) return false;
    if (digits.length >= 10 && digits.charAt(0) === '0') return false;
    if (digits.length >= 10 && !/[.,\s]/.test(tok.raw)) return false;
    if (digits.length === 4 && !/[.,\s]/.test(tok.raw)) {
      var y = Number(digits);
      if (y >= 1900 && y <= 2100) return false;
    }
    if (!(value > 0) || value >= 1e12) return false;
    return true;
  }

  function extractReceiptCandidates(text, opts) {
    opts = opts || {};
    var currency = String(opts.currency || 'KRW').toUpperCase();
    var decs = currencyInfo(currency).decimals;
    var cleaned = cleanOcrText(text || '');
    var rawLines = cleaned.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var nLines = rawLines.length || 1;

    var candidates = [];
    var lineHasAmount = {};
    rawLines.forEach(function (line, idx) {
      var masked = maskNonMoney(line);
      var norm = normLine(line);
      var tokens = findNumberTokens(masked);
      var lineVals = [];
      tokens.forEach(function (tok) {
        var value = parseReceiptNumber(tok.raw);
        if (!isFinite(value) || !isPlausibleMoney(tok, value, masked)) return;
        var c = { value: value, raw: tok.raw, lineIdx: idx, norm: norm };
        candidates.push(c);
        lineVals.push(value);
      });
      lineHasAmount[idx] = lineVals.length > 0;
      var lineMax = lineVals.length ? Math.max.apply(null, lineVals) : 0;
      candidates.forEach(function (c) { if (c.lineIdx === idx) c.lineMax = lineMax; });
    });

    if (!candidates.length) return { amounts: [], dates: extractDateCandidates(cleaned, opts), lines: rawLines };

    var maxV = candidates.reduce(function (m, c) { return Math.max(m, c.value); }, 0);
    candidates.forEach(function (c) {
      var score = 0, tags = [];
      var strong = hasAny(c.norm, TOTAL_KEYS);
      var sub = !strong && hasAny(c.norm, SUB_KEYS);
      var neg = hasAny(c.norm, NEG_KEYS);
      var prevIdx = c.lineIdx - 1;
      var prevNorm = prevIdx >= 0 ? normLine(rawLines[prevIdx]) : '';
      /* 라벨만 있는 줄(금액이 같은 줄에 없음)의 다음 줄 금액에만 키워드를 적용한다 */
      var prevHasAmount = !!lineHasAmount[prevIdx];
      var prevStrong = !strong && !neg && prevNorm && !prevHasAmount && hasAny(prevNorm, TOTAL_KEYS);
      var prevNeg = !strong && !neg && prevNorm && !prevHasAmount && hasAny(prevNorm, NEG_KEYS);
      var isLineMax = c.value >= (c.lineMax || 0) * 0.999;
      var excluded = false;
      if (strong && isLineMax) { score += 120; tags.push('total'); }
      else if (sub && isLineMax) { score += 25; tags.push('subtotal'); }
      else if (prevStrong && isLineMax) { score += 70; tags.push('total'); }
      else if (neg || prevNeg) { score -= 90; tags.push('exclude'); excluded = true; }
      if (excluded || (neg && !(strong && isLineMax))) score -= 40;
      score += 45 * (c.value / (maxV || 1));
      if (c.value < maxV * 0.03) score -= 70;
      score += 8 * (c.lineIdx / nLines);
      c.score = score; c.tags = tags;
      c.kind = tags.indexOf('total') !== -1 ? 'total' : (tags.indexOf('subtotal') !== -1 ? 'subtotal' : 'other');
    });

    var best = {};
    candidates.forEach(function (c) {
      var key = c.value.toFixed(2);
      if (!best[key] || c.score > best[key].score) best[key] = c;
    });
    var ranked = Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return b.score - a.score; });
    var top = ranked.slice(0, 3).map(function (c) {
      return { value: roundTo(c.value, decs), raw: c.raw, kind: c.kind };
    });
    return { amounts: top, dates: extractDateCandidates(cleaned, opts), lines: rawLines };
  }

  var EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function mkDate(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (!(y >= 2000 && y <= 2100)) return null;
    var ds = pad4(y) + '-' + pad2(m) + '-' + pad2(d);
    return isValidDateStr(ds) ? ds : null;
  }

  function extractDateCandidates(text, opts) {
    opts = opts || {};
    var s = cleanOcrText(text || '');
    var found = [];
    var start = opts.startDate, end = opts.endDate;
    function inRange(ds) { return !!(start && end && ds >= start && ds <= end); }
    function add(ds, index) { if (ds) found.push({ date: ds, index: index }); }
    var work = s, m;

    var ymdRe = /(\d{4})\s*(?:[.\-\/]|년)\s*(\d{1,2})\s*(?:[.\-\/]|월)\s*(\d{1,2})/g;
    while ((m = ymdRe.exec(s))) {
      add(mkDate(m[1], m[2], m[3]), m.index);
      work = blankSpan(work, m.index, m[0].length);
    }
    var tripYear = isValidDateStr(opts.startDate) ? opts.startDate.slice(0, 4) : String(new Date().getFullYear());
    var korRe = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
    while ((m = korRe.exec(work))) add(mkDate(tripYear, m[1], m[2]), m.index);
    var workLower = work.toLowerCase();
    var vieRe = /(\d{1,2})\s*th[aá]ng\s*(\d{1,2})\s*n[aă]m\s*(\d{4})/g;
    while ((m = vieRe.exec(workLower))) add(mkDate(m[3], m[2], m[1]), m.index);
    var enMdy = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/gi;
    while ((m = enMdy.exec(work))) add(mkDate(m[3], EN_MONTHS[m[1].slice(0, 3).toLowerCase()], m[2]), m.index);
    var enDmy = /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})/gi;
    while ((m = enDmy.exec(work))) add(mkDate(m[3], EN_MONTHS[m[2].slice(0, 3).toLowerCase()], m[1]), m.index);

    var dmyRe = /(\d{1,2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{4}|\d{2})(?!\d)/g;
    var preferMDY = String(opts.currency || '').toUpperCase() === 'USD';
    while ((m = dmyRe.exec(work))) {
      var a = +m[1], b = +m[2], y = m[3];
      if (y.length === 2) y = String(2000 + (+y));
      var dmy = mkDate(y, b, a), mdy = mkDate(y, a, b);
      if (dmy && mdy && dmy !== mdy) {
        if (inRange(dmy) && !inRange(mdy)) add(dmy, m.index);
        else if (inRange(mdy) && !inRange(dmy)) add(mdy, m.index);
        else add(preferMDY ? mdy : dmy, m.index);
      } else {
        add(dmy || mdy, m.index);
      }
    }

    var map = {};
    found.forEach(function (f) {
      if (!f.date) return;
      if (!map[f.date]) map[f.date] = { date: f.date, count: 0, first: f.index };
      map[f.date].count++;
    });
    var list = Object.keys(map).map(function (k) {
      var o = map[k];
      o.inRange = inRange(o.date);
      o.sameYear = o.date.slice(0, 4) === tripYear;
      return o;
    }).sort(function (x, y) {
      return (Number(y.inRange) - Number(x.inRange)) || (Number(y.sameYear) - Number(x.sameYear)) || (y.count - x.count) || (x.first - y.first);
    });
    return list.slice(0, 3).map(function (x) { return { date: x.date, inRange: x.inRange }; });
  }

  /* 영수증 OCR 에 쓸 언어 (빠른 모델 기준 0.4~2MB) */
  function ocrLangFor(currency) {
    switch (String(currency || '').toUpperCase()) {
      case 'KRW': return 'kor+eng';
      case 'VND': return 'vie+eng';
      case 'JPY': return 'jpn+eng';
      case 'CNY': return 'chi_sim+eng';
      case 'TWD': return 'chi_tra+eng';
      case 'THB': return 'tha+eng';
      default: return 'eng';
    }
  }

  return {
    VERSION: VERSION,
    CATEGORIES: CATEGORIES, CATEGORY_MAP: CATEGORY_MAP,
    METHODS: METHODS, METHOD_MAP: METHOD_MAP,
    REGIONS: REGIONS,
    CURRENCIES: CURRENCIES, CURRENCY_ORDER: CURRENCY_ORDER,
    RATE_API_URL: RATE_API_URL, TRIP_PRESETS: TRIP_PRESETS,
    tripPreset: tripPreset, suggestTripName: suggestTripName,
    rateUnitFor: rateUnitFor, roundRateValue: roundRateValue, kstDateFromUnix: kstDateFromUnix,
    parseRateApi: parseRateApi, apiRateFor: apiRateFor, liveRateTag: liveRateTag,
    currencyInfo: currencyInfo, isKnownCurrency: isKnownCurrency,
    roundTo: roundTo, uid: uid,
    parseAmountInput: parseAmountInput, formatNumber: formatNumber, formatMoney: formatMoney, formatKRW: formatKRW, pctOf: pctOf,
    isValidDateStr: isValidDateStr, addDaysStr: addDaysStr, daysBetween: daysBetween, todayStr: todayStr, weekdayOf: weekdayOf,
    tripNights: tripNights, tripDayCount: tripDayCount, stayLabel: stayLabel,
    normalizeRate: normalizeRate, rateFor: rateFor, krwPerUnit: krwPerUnit, toKRW: toKRW, toLocal: toLocal,
    expenseKRW: expenseKRW, expenseHasRate: expenseHasRate, computeSummary: computeSummary,
    filterExpenses: filterExpenses, sortExpenses: sortExpenses, groupByDate: groupByDate,
    validateTrip: validateTrip, validateExpense: validateExpense, makeTrip: makeTrip, makeExpense: makeExpense,
    normalizeState: normalizeState, defaultPrefs: defaultPrefs, emptyState: emptyState,
    createExampleTrip: createExampleTrip, createExampleState: createExampleState,
    buildCSV: buildCSV,
    cleanOcrText: cleanOcrText, extractReceiptCandidates: extractReceiptCandidates,
    extractDateCandidates: extractDateCandidates, parseReceiptNumber: parseReceiptNumber, ocrLangFor: ocrLangFor
  };
});
