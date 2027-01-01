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
   * 도시명 대신 국가·화폐 단위로 1:1 매칭(통화 중복 없음).
   * label: 칩에 보이는 이름 / name: 여행 이름 기본 제안에 쓰는 이름 / currency: 기본 통화 */
  var TRIP_PRESETS = [
    { key: 'korea', label: '한국', name: '한국', currency: 'KRW' },
    { key: 'vietnam', label: '베트남', name: '베트남', currency: 'VND' },
    { key: 'japan', label: '일본', name: '일본', currency: 'JPY' },
    { key: 'china', label: '중국', name: '중국', currency: 'CNY' },
    { key: 'taiwan', label: '대만', name: '대만', currency: 'TWD' },
    { key: 'thailand', label: '태국', name: '태국', currency: 'THB' },
    { key: 'singapore', label: '싱가포르', name: '싱가포르', currency: 'SGD' },
    { key: 'hongkong', label: '홍콩', name: '홍콩', currency: 'HKD' },
    { key: 'europe', label: '유럽', name: '유럽', currency: 'EUR' },
    { key: 'usa', label: '미국', name: '미국', currency: 'USD' },
    { key: 'australia', label: '호주', name: '호주', currency: 'AUD' },
    { key: 'newzealand', label: '뉴질랜드', name: '뉴질랜드', currency: 'NZD' }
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

  /* 여행 이름 기본 제안: 기간이 있으면 "베트남 3박 4일", 없으면 "베트남" */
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
   *  참여자 · 1/N 정산
   * ------------------------------------------------------------------ */

  var MAX_PARTICIPANTS = 12;
  var PARTICIPANT_NAME_MAX = 16;
  var SELF_NAME = '나';

  function makeParticipant(name, id) {
    return { id: id || uid('pa'), name: String(name == null ? '' : name).trim().slice(0, PARTICIPANT_NAME_MAX) };
  }

  /* 참여자 목록 정리: 빈 이름·중복 이름·중복 id 제거, 최대 12명 */
  function normalizeParticipants(list) {
    if (!Array.isArray(list)) return [];
    var out = [], seenId = {}, seenName = {};
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p) continue;
      if (typeof p === 'string') p = { name: p };
      if (typeof p !== 'object') continue;
      var name = String(p.name == null ? '' : p.name).trim().slice(0, PARTICIPANT_NAME_MAX);
      if (!name || seenName[name]) continue;
      var id = (typeof p.id === 'string' && p.id) ? p.id : uid('pa');
      if (seenId[id]) id = uid('pa');
      seenName[name] = true; seenId[id] = true;
      out.push({ id: id, name: name });
      if (out.length >= MAX_PARTICIPANTS) break;
    }
    return out;
  }

  function findParticipant(trip, id) {
    var list = (trip && trip.participants) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* 이름 하나를 추가. { ok, error, participant } */
  function addParticipant(trip, name) {
    if (!trip) return { ok: false, error: '여행이 없어요.' };
    if (!Array.isArray(trip.participants)) trip.participants = [];
    var n = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
    if (!n) return { ok: false, error: '이름을 입력해 주세요.' };
    if (n.length > PARTICIPANT_NAME_MAX) return { ok: false, error: '이름은 ' + PARTICIPANT_NAME_MAX + '자까지 쓸 수 있어요.' };
    if (trip.participants.length >= MAX_PARTICIPANTS) return { ok: false, error: '함께한 사람은 ' + MAX_PARTICIPANTS + '명까지 넣을 수 있어요.' };
    if (trip.participants.some(function (p) { return p.name === n; })) return { ok: false, error: '이미 있는 이름이에요.' };
    var p = makeParticipant(n);
    trip.participants.push(p);
    trip.settledTransfers = [];
    return { ok: true, participant: p };
  }

  /* 이름 하나를 추가하되, 참여자가 아직 0명이고 이름이 '나'가 아니면
   * '나'를 맨 앞에 자동으로 함께 넣어 2명 정산이 바로 켜지게 한다.
   * ('나' 자체를 넣으면 '나' 1명만 추가) */
  function addParticipantWithSelf(trip, name) {
    if (!trip) return { ok: false, error: '여행이 없어요.' };
    if (!Array.isArray(trip.participants)) trip.participants = [];
    var n = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
    if (!n) return { ok: false, error: '이름을 입력해 주세요.' };
    if (n.length > PARTICIPANT_NAME_MAX) return { ok: false, error: '이름은 ' + PARTICIPANT_NAME_MAX + '자까지 쓸 수 있어요.' };
    if (trip.participants.length >= MAX_PARTICIPANTS) return { ok: false, error: '함께한 사람은 ' + MAX_PARTICIPANTS + '명까지 넣을 수 있어요.' };
    if (trip.participants.some(function (p) { return p.name === n; })) return { ok: false, error: '이미 있는 이름이에요.' };
    var autoSelf = trip.participants.length === 0 && n !== SELF_NAME;
    if (autoSelf) {
      var self = addParticipant(trip, SELF_NAME);
      if (!self.ok) return self;
    }
    var res = addParticipant(trip, n);
    res.addedSelf = autoSelf;
    return res;
  }

  /* 참여자가 '나' 없이 1명만 있을 때(예: '남편'만 저장된 여행) 맨 앞에 '나'를 넣어 2명 정산을 연다.
   * 기본 결제자(첫 번째 참여자)가 '나'가 되어, 결제자를 안 정한 지출은 '나' 결제로 계산된다. */
  function addSelfParticipant(trip) {
    if (!trip) return { ok: false, error: '여행이 없어요.' };
    if (!Array.isArray(trip.participants)) trip.participants = [];
    if (trip.participants.some(function (p) { return p.name === SELF_NAME; })) {
      return { ok: false, error: "'나'는 이미 함께한 사람에 있어요." };
    }
    if (trip.participants.length >= MAX_PARTICIPANTS) return { ok: false, error: '함께한 사람은 ' + MAX_PARTICIPANTS + '명까지 넣을 수 있어요.' };
    var p = makeParticipant(SELF_NAME);
    trip.participants.unshift(p);
    trip.settledTransfers = [];
    return { ok: true, participant: p };
  }

  function renameParticipant(trip, id, name) {
    var p = findParticipant(trip, id);
    if (!p) return { ok: false, error: '찾을 수 없는 참여자예요.' };
    var n = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
    if (!n) return { ok: false, error: '이름을 입력해 주세요.' };
    if (n.length > PARTICIPANT_NAME_MAX) return { ok: false, error: '이름은 ' + PARTICIPANT_NAME_MAX + '자까지 쓸 수 있어요.' };
    if (n === p.name) return { ok: true, participant: p };
    if (trip.participants.some(function (x) { return x.id !== id && x.name === n; })) return { ok: false, error: '이미 있는 이름이에요.' };
    p.name = n;
    return { ok: true, participant: p };
  }

  /* 참여자를 빼면 그 사람이 결제한 지출은 기본 결제자(첫 번째 참여자)로, 나눌 사람에서도 빠진다 */
  function removeParticipant(trip, id) {
    if (!trip || !Array.isArray(trip.participants)) return false;
    var idx = -1;
    for (var i = 0; i < trip.participants.length; i++) if (trip.participants[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    trip.participants.splice(idx, 1);
    sanitizeExpenseShares(trip);
    trip.settledTransfers = [];
    return true;
  }

  /* 지출의 payer/split 이 지금 참여자 목록에 맞는지 정리 */
  function sanitizeExpenseShares(trip) {
    if (!trip) return;
    var parts = Array.isArray(trip.participants) ? trip.participants : [];
    var ids = {};
    parts.forEach(function (p) { ids[p.id] = true; });
    (trip.expenses || []).forEach(function (e) {
      if (!e) return;
      if (e.payer && !ids[e.payer]) e.payer = null;
      if (Array.isArray(e.split)) {
        var seen = {}, next = [];
        e.split.forEach(function (id) { if (ids[id] && !seen[id]) { seen[id] = true; next.push(id); } });
        if (!next.length || next.length === parts.length) e.split = null;
        else e.split = next;
      } else e.split = null;
    });
  }

  /* 여행 폼에서 참여자 목록을 저장할 때(수정 포함) — 바뀐 참여자 기준으로 지출 참조를 정리 */
  function setParticipants(trip, list) {
    if (!trip) return [];
    var before = JSON.stringify(normalizeParticipants(trip.participants));
    trip.participants = normalizeParticipants(list);
    sanitizeExpenseShares(trip);
    if (before !== JSON.stringify(trip.participants)) trip.settledTransfers = [];
    return trip.participants;
  }

  /*
   * 1/N 정산 계산 (모두 원화 기준).
   * - 지출마다: 결제자(없으면 첫 번째 참여자)가 원화 금액을 냈고,
   *   나눌 사람(없으면 전체)에게 균등 배분. 나눠떨어지지 않는 나머지 1원은
   *   결제자(나눌 사람에 있으면) → 없으면 첫 번째 참여자 순으로 1원씩 더한다.
   *   그래서 각 지출의 부담 합계 === 지출 금액, 전체 부담 합계 === 전체 지출 총액 (오차 0원).
   * - 송금: 그리디(가장 많이 받을 사람 ← 가장 많이 보낼 사람)로 최소에 가까운 송금 횟수.
   * - excludeFromSettlement === true 인 지출은 여행 총액·통계에는 그대로 들어가고
   *   이 정산 계산(나눠낼 총액 · 1인당 평균 · 낸 돈 · 부담 · 차액 · 송금)에서만 빠진다.
   *   빠진 건수와 금액은 excludedCount · excludedKRW 로 따로 알려 준다.
   */
  function computeSettlement(trip) {
    var parts = normalizeParticipants(trip && trip.participants);
    var n = parts.length;
    var exps = (trip && trip.expenses) || [];
    var res = {
      hasSplit: n >= 2,
      count: 0,
      excludedCount: 0,
      excludedKRW: 0,
      participantCount: n,
      totalKRW: 0,
      perPerson: 0,
      people: [],
      transfers: [],
      settled: true
    };
    var settledExps = [];
    exps.forEach(function (e) {
      if (!e) return;
      if (e.excludeFromSettlement === true) {
        res.excludedCount++;
        res.excludedKRW += expenseKRW(e, trip) || 0;
        return;
      }
      settledExps.push(e);
    });
    res.count = settledExps.length;
    if (!n) return res;

    var idx = {}, paid = [], share = [];
    parts.forEach(function (p, i) { idx[p.id] = i; paid.push(0); share.push(0); });

    settledExps.forEach(function (e) {
      var krw = expenseKRW(e, trip);
      if (!krw) return;
      var pi = (e.payer && idx[e.payer] != null) ? idx[e.payer] : 0;
      var members = [];
      if (Array.isArray(e.split) && e.split.length) {
        e.split.forEach(function (id) { if (idx[id] != null && members.indexOf(idx[id]) === -1) members.push(idx[id]); });
      }
      if (!members.length) for (var i = 0; i < n; i++) members.push(i);
      var m = members.length;
      var base = Math.floor(krw / m);
      var rem = krw - base * m;
      /* 나머지는 결제자부터 (결제자가 나눌 사람에 없으면 첫 번째 참여자 순) */
      var order = members.slice();
      var pos = order.indexOf(pi);
      if (pos > 0) { order.splice(pos, 1); order.unshift(pi); }
      paid[pi] += krw;
      for (var j = 0; j < m; j++) share[order[j]] += base + (j < rem ? 1 : 0);
      res.totalKRW += krw;
    });

    res.perPerson = n ? Math.round(res.totalKRW / n) : 0;
    res.people = parts.map(function (p, i) {
      var bal = paid[i] - share[i];
      return { id: p.id, name: p.name, paid: paid[i], share: share[i], balance: bal, receive: bal > 0 ? bal : 0, pay: bal < 0 ? -bal : 0 };
    });

    /* 최소 송금 횟수: 많이 받을 사람·많이 보낼 사람끼리 큰 금액부터 채운다 */
    var creditors = [], debtors = [];
    res.people.forEach(function (p, i) {
      if (p.balance > 0) creditors.push({ i: i, amt: p.balance });
      else if (p.balance < 0) debtors.push({ i: i, amt: -p.balance });
    });
    creditors.sort(function (a, b) { return b.amt - a.amt; });
    debtors.sort(function (a, b) { return b.amt - a.amt; });
    var ci = 0, di = 0;
    while (ci < creditors.length && di < debtors.length) {
      var c = creditors[ci], d = debtors[di];
      var amt = Math.min(c.amt, d.amt);
      if (amt > 0) {
        var from = res.people[d.i], to = res.people[c.i];
        res.transfers.push({
          from: from.id, fromName: from.name, to: to.id, toName: to.name, amount: amt,
          key: from.id + '>' + to.id + ':' + amt
        });
      }
      c.amt -= amt; d.amt -= amt;
      if (c.amt <= 0) ci++;
      if (d.amt <= 0) di++;
    }
    res.settled = res.transfers.length === 0;
    return res;
  }

  /* 정산을 다 마쳤는지: 모든 송금에 완료 체크가 되어 있으면 true (송금할 게 없어도 true) */
  function isSettlementDone(trip, settlement) {
    var s = settlement || computeSettlement(trip);
    if (!s.transfers.length) return true;
    var done = (trip && Array.isArray(trip.settledTransfers)) ? trip.settledTransfers : [];
    return s.transfers.every(function (t) { return done.indexOf(t.key) !== -1; });
  }

  function dotDateStr(d) {
    var p = String(d || '').split('-');
    if (p.length !== 3) return String(d || '');
    return p[0] + '.' + (+p[1]) + '.' + (+p[2]);
  }

  /* 카톡 공유용 정산 요약 텍스트 */
  function buildSettlementText(trip) {
    if (!trip) return '';
    var s = computeSettlement(trip);
    var lines = [];
    lines.push('🧾 ' + trip.name + ' 정산');
    var period = dotDateStr(trip.startDate) + ' ~ ' + dotDateStr(trip.endDate);
    var stay = stayLabel(trip);
    lines.push(period + (stay ? ' · ' + stay : ''));
    lines.push('총 ' + formatKRW(s.totalKRW) + ' · ' + s.count + '건' + (s.participantCount ? ' · ' + s.participantCount + '명' : ''));
    if (s.excludedCount > 0) lines.push('※ 정산 제외 ' + s.excludedCount + '건(' + formatKRW(s.excludedKRW) + ')은 계산에서 뺐어요');
    if (s.participantCount >= 2) {
      lines.push('1인당 평균 ' + formatKRW(s.perPerson));
      lines.push('');
      lines.push('[사람별]');
      s.people.forEach(function (p) {
        var diff = p.balance > 0 ? ('+' + formatKRW(p.balance) + ' 받을 돈')
          : (p.balance < 0 ? ('-' + formatKRW(-p.balance) + ' 보낼 돈') : '0원 (냄 = 부담)');
        lines.push(p.name + ' · 낸 돈 ' + formatKRW(p.paid) + ' · 부담 ' + formatKRW(p.share) + ' · ' + diff);
      });
      lines.push('');
      if (s.transfers.length) {
        lines.push('[보낼 돈]');
        s.transfers.forEach(function (t) {
          lines.push(t.fromName + ' → ' + t.toName + ' ' + formatKRW(t.amount));
        });
      } else {
        lines.push('정산할 돈 없음 (모두 똑같이 냈어요)');
      }
      lines.push('');
      lines.push('※ 현지 결제는 설정 환율로 원화 환산 · 1/N 정산');
    }
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ *
   *  공유 링크 페이로드 (영수증 사진 제외 · 서버 없이 URL 해시에 담기)
   * ------------------------------------------------------------------ */

  var SHARE_MAX_URL = 6000;
  var SHARE_MAX_EXPENSES = 3000;
  var SHARE_PREFIX = '#share=';
  var B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var B64URL_REV = (function () { var m = {}; for (var i = 0; i < B64URL.length; i++) m[B64URL.charAt(i)] = i; return m; })();

  function utf8ToBytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  function bytesToUtf8(bytes) {
    var s = '', i = 0, len = bytes.length;
    while (i < len) {
      var b = bytes[i++];
      var cp;
      if (b < 0x80) cp = b;
      else if (b < 0xE0) { cp = ((b & 31) << 6) | (bytes[i++] & 63); }
      else if (b < 0xF0) { cp = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
      else { cp = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63); }
      if (cp > 0xFFFF) {
        cp -= 0x10000;
        s += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 1023));
      } else s += String.fromCharCode(cp);
    }
    return s;
  }

  function bytesToB64Url(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += B64URL.charAt(a >> 2) + B64URL.charAt(((a & 3) << 4) | (b >> 4));
      if (i + 1 < bytes.length) out += B64URL.charAt(((b & 15) << 2) | (c >> 6));
      if (i + 2 < bytes.length) out += B64URL.charAt(c & 63);
    }
    return out;
  }

  function b64UrlToBytes(str) {
    if (typeof str !== 'string' || str.length % 4 === 1) return null;
    var out = [], i = 0;
    while (i < str.length) {
      var c0 = B64URL_REV[str.charAt(i++)], c1 = B64URL_REV[str.charAt(i++)];
      if (c0 === undefined || c1 === undefined) return null;
      out.push((c0 << 2) | (c1 >> 4));
      if (i < str.length) {
        var c2 = B64URL_REV[str.charAt(i++)];
        if (c2 === undefined) return null;
        out.push(((c1 & 15) << 4) | (c2 >> 2));
        if (i < str.length) {
          var c3 = B64URL_REV[str.charAt(i++)];
          if (c3 === undefined) return null;
          out.push(((c2 & 3) << 6) | c3);
        }
      }
    }
    return new Uint8Array(out);
  }

  /* 여행 → 공유 페이로드. 영수증 사진(receipt)은 절대 넣지 않는다.
   * x 행: [날짜, 구역, 카테고리, 결제수단, 금액, 통화, 메모, 결제자 인덱스, 나눌 사람 인덱스 배열|null, 정산 제외(1|0)]
   * (옛 링크에는 10번째 값이 없어도 되고, 없으면 정산 포함으로 읽는다) */
  function buildSharePayload(trip) {
    if (!trip) return null;
    var participants = normalizeParticipants(trip.participants);
    var pidToIdx = {};
    participants.forEach(function (p, i) { pidToIdx[p.id] = i; });
    var rates = {};
    Object.keys(trip.rates || {}).forEach(function (k) {
      var r = normalizeRate(trip.rates[k]);
      if (r) rates[String(k).toUpperCase()] = { unit: r.unit, krw: r.krw };
    });
    var x = [];
    (trip.expenses || []).forEach(function (e) {
      if (!e) return;
      var region = e.region === 'kr' ? 'kr' : 'local';
      var pi = 0;
      if (participants.length && e.payer && pidToIdx[e.payer] != null) pi = pidToIdx[e.payer];
      var sp = null;
      if (participants.length && Array.isArray(e.split) && e.split.length) {
        var idxs = [];
        e.split.forEach(function (id) { var k = pidToIdx[id]; if (k != null && idxs.indexOf(k) === -1) idxs.push(k); });
        idxs.sort(function (a, b) { return a - b; });
        if (idxs.length && idxs.length < participants.length) sp = idxs;
      }
      x.push([
        e.date, region, e.category, e.method, Number(e.amount) || 0,
        region === 'kr' ? 'KRW' : String(e.currency || trip.currency || 'KRW').toUpperCase(),
        String(e.memo == null ? '' : e.memo).slice(0, 80),
        participants.length ? pi : null, sp,
        e.excludeFromSettlement === true ? 1 : 0
      ]);
      if (x.length > SHARE_MAX_EXPENSES) return;
    });
    return {
      v: 1,
      n: String(trip.name || '').slice(0, 40),
      s: trip.startDate, e: trip.endDate,
      c: String(trip.currency || 'KRW').toUpperCase(),
      r: rates,
      p: participants.map(function (p) { return p.name; }),
      x: x
    };
  }

  /* 공유 페이로드 검증·정리. 모양이 틀리면 null. 참여자 이름 중복은 인덱스를 다시 매핑한다. */
  function normalizeSharePayload(obj) {
    if (!obj || typeof obj !== 'object' || obj.v !== 1) return null;
    var name = String(obj.n == null ? '' : obj.n).trim().slice(0, 40);
    if (!name) return null;
    if (!isValidDateStr(obj.s) || !isValidDateStr(obj.e)) return null;
    var code = String(obj.c || '').toUpperCase();
    if (!/^[A-Z]{2,5}$/.test(code)) return null;
    var rates = {};
    if (obj.r && typeof obj.r === 'object') {
      Object.keys(obj.r).forEach(function (k) {
        var key = String(k).toUpperCase();
        if (!/^[A-Z]{2,5}$/.test(key)) return;
        var r = normalizeRate(obj.r[k]);
        if (r) rates[key] = r;
      });
    }
    /* 참여자: 빈 이름·중복 이름 제거하면서 옛 인덱스 → 새 인덱스 지도 */
    var pnames = [], oldToNew = [], seen = {};
    var rawP = Array.isArray(obj.p) ? obj.p : [];
    for (var i = 0; i < rawP.length && pnames.length < MAX_PARTICIPANTS; i++) {
      var nm = String(rawP[i] == null ? '' : rawP[i]).trim().slice(0, PARTICIPANT_NAME_MAX);
      if (!nm || seen[nm]) { oldToNew.push(-1); continue; }
      seen[nm] = true; oldToNew.push(pnames.length); pnames.push(nm);
    }
    if (!Array.isArray(obj.x) || obj.x.length > SHARE_MAX_EXPENSES) return null;
    function mapIdx(raw) {
      var k = Number(raw);
      if (!isFinite(k) || Math.floor(k) !== k || k < 0 || k >= oldToNew.length) return -1;
      return oldToNew[k];
    }
    var x = [];
    for (var j = 0; j < obj.x.length; j++) {
      var row = obj.x[j];
      if (!Array.isArray(row) || row.length < 7) return null;
      var date = row[0];
      if (!isValidDateStr(date)) return null;
      var region = row[1] === 'kr' ? 'kr' : (row[1] === 'local' ? 'local' : null);
      if (!region) return null;
      if (!CATEGORY_MAP[row[2]] || !METHOD_MAP[row[3]]) return null;
      var amt = Number(row[4]);
      if (!isFinite(amt) || amt < 0) return null;
      var cur = String(row[5] || (region === 'kr' ? 'KRW' : code)).toUpperCase();
      if (!/^[A-Z]{2,5}$/.test(cur)) return null;
      var memo = String(row[6] == null ? '' : row[6]).slice(0, 80);
      var payer = null;
      if (pnames.length) {
        var pi = mapIdx(row[7] == null ? 0 : row[7]);
        payer = pi >= 0 ? pi : 0;
      }
      var split = null;
      if (pnames.length && Array.isArray(row[8]) && row[8].length) {
        var mi = [], ms = {};
        row[8].forEach(function (raw) {
          var k = mapIdx(raw);
          if (k >= 0 && !ms[k]) { ms[k] = true; mi.push(k); }
        });
        mi.sort(function (a, b) { return a - b; });
        if (mi.length && mi.length < pnames.length) split = mi;
      }
      var excl = row[9] === 1 || row[9] === true;
      x.push([date, region, row[2], row[3], roundTo(amt, region === 'kr' ? 0 : currencyInfo(cur).decimals), cur, memo, payer, split, excl]);
    }
    return { v: 1, n: name, s: obj.s, e: obj.e, c: code, r: rates, p: pnames, x: x };
  }

  /* 공유 페이로드 → 새 여행 (새 여행 id · 새 지출 id · 새 참여자 id). 영수증 사진은 없다. */
  function payloadToTrip(payload) {
    var pl = normalizeSharePayload(payload);
    if (!pl) return null;
    var participants = pl.p.map(function (name) { return makeParticipant(name); });
    var expenses = pl.x.map(function (row) {
      var payer = null, split = null;
      if (participants.length) {
        var pi = row[7];
        payer = (pi != null && participants[pi]) ? participants[pi].id : participants[0].id;
        if (Array.isArray(row[8]) && row[8].length) {
          split = row[8].map(function (k) { return participants[k] ? participants[k].id : null; }).filter(Boolean);
          if (!split.length || split.length === participants.length) split = null;
        }
      }
      return makeExpense({
        date: row[0], region: row[1], category: row[2], method: row[3], amount: row[4],
        currency: row[5], memo: row[6], payer: payer, split: split,
        excludeFromSettlement: row[9] === true
      });
    });
    return makeTrip({
      name: pl.n, startDate: pl.s, endDate: pl.e, currency: pl.c,
      rates: pl.r, participants: participants, expenses: expenses, isExample: false
    });
  }

  function hasCompressionStreams() {
    return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof Response === 'function';
  }

  function streamBytes(bytes, stream) {
    return new Promise(function (resolve, reject) {
      try {
        var body = new Response(bytes).body;
        if (!body) { reject(new Error('no body')); return; }
        new Response(body.pipeThrough(stream)).arrayBuffer().then(function (buf) {
          resolve(new Uint8Array(buf));
        }, reject);
      } catch (e) { reject(e); }
    });
  }

  function deflateRawBytes(bytes) { return streamBytes(bytes, new CompressionStream('deflate-raw')); }
  function inflateRawBytes(bytes) { return streamBytes(bytes, new DecompressionStream('deflate-raw')); }

  function shareUrl(baseUrl, code) {
    var base = String(baseUrl || '').split('#')[0];
    return base + SHARE_PREFIX + code;
  }

  /* 압축 없이(원본 JSON + base64url) 바로 만드는 공유 코드 — 압축을 지원하지 않는 환경의 폴백 */
  function encodeSharePlain(trip) {
    var payload = buildSharePayload(trip);
    if (!payload) return null;
    return 'r.' + bytesToB64Url(utf8ToBytes(JSON.stringify(payload)));
  }

  function decodeSharePlain(code) {
    if (typeof code !== 'string' || code.charAt(0) !== 'r' || code.charAt(1) !== '.') return null;
    var bytes = b64UrlToBytes(code.slice(2));
    if (!bytes || !bytes.length) return null;
    try { return normalizeSharePayload(JSON.parse(bytesToUtf8(bytes))); } catch (e) { return null; }
  }

  /* 여행 → 짧은 공유 코드. deflate-raw 압축(가능하면) + base64url. 앞에 'z.'(압축) 또는 'r.'(원본) */
  function encodeShareCode(trip) {
    return new Promise(function (resolve, reject) {
      var payload = buildSharePayload(trip);
      if (!payload) { reject(new Error('no trip')); return; }
      var raw = utf8ToBytes(JSON.stringify(payload));
      var plain = 'r.' + bytesToB64Url(raw);
      if (!hasCompressionStreams()) { resolve(plain); return; }
      deflateRawBytes(raw).then(function (gz) {
        if (gz && gz.length && gz.length < raw.length) resolve('z.' + bytesToB64Url(gz));
        else resolve(plain);
      }).catch(function () { resolve(plain); });
    });
  }

  /* 공유 코드 → 페이로드 (실패하면 null) */
  function decodeShareCode(code) {
    return new Promise(function (resolve) {
      if (typeof code !== 'string' || code.length < 4 || code.length > 60000) { resolve(null); return; }
      var kind = code.charAt(0), sep = code.charAt(1);
      if (sep !== '.' || (kind !== 'z' && kind !== 'r')) { resolve(null); return; }
      var bytes = b64UrlToBytes(code.slice(2));
      if (!bytes || !bytes.length) { resolve(null); return; }
      function parse(raw) {
        try {
          var json = bytesToUtf8(raw);
          if (json.length > 2000000) { resolve(null); return; }
          resolve(normalizeSharePayload(JSON.parse(json)));
        } catch (e) { resolve(null); }
      }
      if (kind === 'r') { parse(bytes); return; }
      if (!hasCompressionStreams()) { resolve(null); return; }
      inflateRawBytes(bytes).then(function (raw) { parse(raw); }).catch(function () { resolve(null); });
    });
  }

  function shareCodeFromHash(hash) {
    var h = String(hash || '');
    if (h.indexOf(SHARE_PREFIX) !== 0) return null;
    var code = h.slice(SHARE_PREFIX.length);
    return code || null;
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
      participants: normalizeParticipants(input.participants),
      expenses: Array.isArray(input.expenses) ? input.expenses : [],
      settledTransfers: [],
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
    var split = null;
    if (Array.isArray(input.split)) {
      var seenSp = {}, uniqSp = [];
      input.split.forEach(function (id) { if (typeof id === 'string' && id && !seenSp[id]) { seenSp[id] = true; uniqSp.push(id); } });
      split = uniqSp.length ? uniqSp : null;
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
      payer: (typeof input.payer === 'string' && input.payer) ? input.payer : null,
      split: split,
      excludeFromSettlement: input.excludeFromSettlement === true,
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
    var split = null;
    if (Array.isArray(e.split)) {
      var seenSp = {}, uniqSp = [];
      e.split.forEach(function (id) { if (typeof id === 'string' && id && !seenSp[id]) { seenSp[id] = true; uniqSp.push(id); } });
      split = uniqSp.length ? uniqSp : null;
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
      payer: (typeof e.payer === 'string' && e.payer) ? e.payer : null,
      split: split,
      excludeFromSettlement: e.excludeFromSettlement === true,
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
    var participants = normalizeParticipants(t.participants);
    var pids = {};
    participants.forEach(function (p) { pids[p.id] = true; });
    var expenses = Array.isArray(t.expenses) ? t.expenses.map(normalizeExpense).filter(function (e) { return e && e.date; }) : [];
    expenses.forEach(function (e) {
      if (e.payer && !pids[e.payer]) e.payer = null;
      if (e.split) {
        e.split = e.split.filter(function (id) { return pids[id]; });
        if (!e.split.length || e.split.length === participants.length) e.split = null;
      }
    });
    if (!participants.length) expenses.forEach(function (e) { e.payer = null; e.split = null; });
    var settled = [];
    if (Array.isArray(t.settledTransfers)) {
      var seenKey = {};
      t.settledTransfers.forEach(function (k) { if (typeof k === 'string' && k && !seenKey[k] && settled.length < 100) { seenKey[k] = true; settled.push(k); } });
    }
    return {
      id: t.id,
      name: String(t.name || '이름 없는 여행').slice(0, 60),
      startDate: t.startDate,
      endDate: t.endDate,
      currency: code,
      rates: rates,
      isExample: !!t.isExample,
      participants: participants,
      expenses: expenses,
      settledTransfers: settled,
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
    /* 예시 참여자 2명 — 누가 결제했는지 나눠 두어 정산 화면에서 송금 안내가 실제처럼 보이게 */
    var MOM = 'pa_mom', DAD = 'pa_dad';
    function ex(i, date, region, category, method, amount, currency, memo, payer, split) {
      var e = makeExpense({ id: 'ex' + pad2(i), date: date, region: region, category: category, method: method, amount: amount, currency: currency, memo: memo, payer: payer, split: split || null, createdAt: base + i * 60000 });
      return e;
    }
    var expenses = [
      ex(1, '2026-12-26', 'kr', 'flight', 'card', 1286400, 'KRW', '왕복 항공권 4인 · 사전 결제', MOM),
      ex(2, '2026-12-26', 'kr', 'stay', 'card', 1845000, 'KRW', '리조트 6박 · 조식 포함 · 사전 결제', DAD),
      ex(3, '2026-12-26', 'kr', 'transport', 'card', 44000, 'KRW', '공항 리무진 4인', DAD),
      ex(4, '2026-12-26', 'local', 'transport', 'qr', 285000, 'VND', '공항 → 리조트 그랩', DAD),
      ex(5, '2026-12-26', 'local', 'food', 'card', 1250000, 'VND', '첫날 저녁 씨푸드', MOM),
      ex(6, '2026-12-27', 'local', 'food', 'cash', 240000, 'VND', '로컬 쌀국수 아침', DAD),
      ex(7, '2026-12-27', 'local', 'food', 'qr', 185000, 'VND', '카페 스무디', MOM),
      ex(8, '2026-12-27', 'local', 'tour', 'cash', 1600000, 'VND', '호핑투어 4인 · 현장 결제', MOM),
      ex(9, '2026-12-28', 'kr', 'tour', 'card', 248000, 'KRW', '사파리 & 빈원더스 입장권 4인', DAD),
      ex(10, '2026-12-28', 'local', 'transport', 'qr', 320000, 'VND', '빈원더스 왕복 그랩', DAD),
      ex(11, '2026-12-28', 'local', 'food', 'card', 2150000, 'VND', '뷔페 저녁', MOM),
      ex(12, '2026-12-28', 'local', 'shopping', 'cash', 520000, 'VND', '야시장 기념품', DAD),
      ex(13, '2026-12-29', 'local', 'etc', 'cash', 700000, 'VND', '마사지 2인', MOM),
      ex(14, '2026-12-29', 'local', 'food', 'qr', 96000, 'VND', '편의점 간식', DAD),
      ex(15, '2026-12-30', 'local', 'food', 'cash', 700000, 'VND', '해산물 시장 저녁', DAD),
      ex(16, '2026-12-30', 'local', 'shopping', 'card', 640000, 'VND', '커피 · 캐슈넛 선물', MOM, [MOM]),
      ex(17, '2026-12-30', 'local', 'food', 'qr', 150000, 'VND', '해변 카페 음료', MOM),
      ex(18, '2027-01-01', 'local', 'transport', 'qr', 265000, 'VND', '리조트 → 공항 그랩', DAD)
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
      participants: [{ id: MOM, name: '엄마' }, { id: DAD, name: '아빠' }],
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
    MAX_PARTICIPANTS: MAX_PARTICIPANTS, PARTICIPANT_NAME_MAX: PARTICIPANT_NAME_MAX, SELF_NAME: SELF_NAME,
    makeParticipant: makeParticipant, normalizeParticipants: normalizeParticipants, findParticipant: findParticipant,
    addParticipant: addParticipant, addParticipantWithSelf: addParticipantWithSelf, addSelfParticipant: addSelfParticipant,
    renameParticipant: renameParticipant, removeParticipant: removeParticipant,
    sanitizeExpenseShares: sanitizeExpenseShares, setParticipants: setParticipants,
    computeSettlement: computeSettlement, isSettlementDone: isSettlementDone, buildSettlementText: buildSettlementText,
    SHARE_MAX_URL: SHARE_MAX_URL, SHARE_PREFIX: SHARE_PREFIX,
    buildSharePayload: buildSharePayload, normalizeSharePayload: normalizeSharePayload, payloadToTrip: payloadToTrip,
    decodeShareCode: decodeShareCode, encodeShareCode: encodeShareCode, encodeSharePlain: encodeSharePlain, decodeSharePlain: decodeSharePlain,
    shareUrl: shareUrl, shareCodeFromHash: shareCodeFromHash, hasCompressionStreams: hasCompressionStreams,
    utf8ToBytes: utf8ToBytes, bytesToUtf8: bytesToUtf8, bytesToB64Url: bytesToB64Url, b64UrlToBytes: b64UrlToBytes,
    cleanOcrText: cleanOcrText, extractReceiptCandidates: extractReceiptCandidates,
    extractDateCandidates: extractDateCandidates, parseReceiptNumber: parseReceiptNumber, ocrLangFor: ocrLangFor
  };
});
