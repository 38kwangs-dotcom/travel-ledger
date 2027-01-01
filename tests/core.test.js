/*
 * 여행 경비 가계부 — core.js 단위 테스트
 * 실행:  node tests/core.test.js   (또는 이 파일을 core.js 다음에 불러오는 아무 JS 런타임)
 */
(function () {
  'use strict';
  var TL = (typeof require === 'function' && typeof module === 'object') ? require('../core.js') : (typeof globalThis !== 'undefined' ? globalThis.TL : this.TL);
  var pass = 0, fail = 0, failures = [];

  function ok(cond, msg) {
    if (cond) { pass++; return; }
    fail++; failures.push(msg);
  }
  function eq(actual, expected, msg) {
    var same = (typeof actual === 'number' && typeof expected === 'number')
      ? (Math.abs(actual - expected) < 1e-9 || (Number.isNaN(actual) && Number.isNaN(expected)))
      : actual === expected;
    if (same) { pass++; return; }
    fail++; failures.push(msg + ' — expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
  function near(actual, expected, eps, msg) {
    if (Math.abs(actual - expected) <= eps) { pass++; return; }
    fail++; failures.push(msg + ' — expected ~' + expected + ', got ' + actual);
  }
  function has(arr, v, msg) { ok(arr.indexOf(v) !== -1, msg); }

  /* ---------- 1. 금액 입력 · 표시 ---------- */
  eq(TL.parseAmountInput('1,250,000'), 1250000, 'parseAmountInput comma');
  eq(TL.parseAmountInput(' 12.5 '), 12.5, 'parseAmountInput decimal');
  eq(TL.parseAmountInput('₩55,000'), 55000, 'parseAmountInput won sign');
  eq(TL.parseAmountInput('15000원'), 15000, 'parseAmountInput won suffix');
  eq(TL.parseAmountInput('１２３４'), 1234, 'parseAmountInput fullwidth digits');
  eq(TL.parseAmountInput('abc'), null, 'parseAmountInput letters');
  eq(TL.parseAmountInput(''), null, 'parseAmountInput empty');
  eq(TL.parseAmountInput('0'), 0, 'parseAmountInput zero');
  eq(TL.parseAmountInput('-5'), null, 'parseAmountInput negative');
  eq(TL.parseAmountInput('1.2.3'), null, 'parseAmountInput two dots');
  eq(TL.formatNumber(1234567.891, 2), '1,234,567.89', 'formatNumber 2 decimals');
  eq(TL.formatNumber(9000, 0), '9,000', 'formatNumber 0 decimals');
  eq(TL.formatMoney(1250000, 'VND'), '1,250,000 VND', 'formatMoney VND');
  eq(TL.formatMoney(1250000.6, 'KRW'), '1,250,001원', 'formatMoney KRW rounds');
  eq(TL.formatMoney(12.5, 'USD'), '12.50 USD', 'formatMoney USD 2 decimals');
  eq(TL.formatMoney(500, 'XYZ'), '500.00 XYZ', 'formatMoney custom currency uses 2 decimals');
  eq(TL.formatKRW(63750), '63,750원', 'formatKRW');
  eq(TL.pctOf(50, 200), 25, 'pctOf quarter');
  eq(TL.pctOf(1, 0), 0, 'pctOf zero total');

  /* ---------- 2. 환율 변환 ---------- */
  var VND_RATE = { unit: 100, krw: 5.1 };
  eq(TL.toKRW(1250000, VND_RATE), 63750, 'toKRW 1,250,000 VND @100=5.1');
  eq(TL.toKRW(285000, VND_RATE), 14535, 'toKRW 285,000 VND');
  eq(TL.toKRW(0, VND_RATE), 0, 'toKRW zero');
  eq(TL.toKRW(1000, null), null, 'toKRW without rate');
  near(TL.toLocal(63750, VND_RATE), 1250000, 1e-6, 'toLocal inverse');
  near(TL.toLocal(1000, { unit: 1, krw: 1330 }), 0.751879, 1e-5, 'toLocal USD');
  near(TL.krwPerUnit(VND_RATE), 0.051, 1e-12, 'krwPerUnit');
  eq(TL.krwPerUnit({ unit: 0, krw: 5 }), null, 'krwPerUnit invalid');
  eq(TL.normalizeRate({ unit: '100', krw: '5.1' }).krw, 5.1, 'normalizeRate strings');

  /* ---------- 3. 예시 여행 — 합계 · 분리 · 결제수단 · 카테고리 ---------- */
  var state = TL.createExampleState();
  var trip = state.trips[0];
  eq(trip.name, '푸꾸옥 6박 7일 예시', 'example trip name');
  eq(trip.name, '푸꾸옥 ' + TL.stayLabel(trip) + ' 예시', 'example title matches stay badge');
  eq(trip.currency, 'VND', 'example currency');
  eq(trip.isExample, true, 'example flag');
  eq(trip.expenses.length, 18, 'example expense count');
  eq(state.activeTripId, trip.id, 'example active');
  eq(TL.stayLabel(trip), '6박 7일', 'stayLabel example');

  var sum = TL.computeSummary(trip);
  eq(sum.count, 18, 'summary count');
  eq(sum.krCount, 4, 'summary kr count');
  eq(sum.localCount, 14, 'summary local count');
  eq(sum.krTotal, 3423400, 'summary kr total');
  eq(sum.localKRW, 464151, 'summary local KRW total');
  eq(sum.totalKRW, 3887551, 'summary grand total');
  eq(sum.totalKRW, sum.krTotal + sum.localKRW, 'grand = kr + local');
  eq(sum.localByCurrency.length, 1, 'one local currency');
  eq(sum.localByCurrency[0].currency, 'VND', 'local currency code');
  eq(sum.localByCurrency[0].amount, 9101000, 'local amount VND');
  eq(sum.localByCurrency[0].krw, 464151, 'local krw');
  eq(sum.localByCurrency[0].count, 14, 'local count in currency');

  function method(k) { return sum.methods.filter(function (m) { return m.key === k; })[0]; }
  eq(method('card').krw, 3629440, 'method card KRW');
  eq(method('card').count, 7, 'method card count');
  eq(method('cash').krw, 191760, 'method cash KRW');
  eq(method('cash').count, 5, 'method cash count');
  eq(method('qr').krw, 66351, 'method QR KRW');
  eq(method('qr').count, 6, 'method QR count');
  eq(method('card').krw + method('cash').krw + method('qr').krw, sum.totalKRW, 'methods sum = total');
  eq(method('card').pct, 93.4, 'card pct');
  eq(sum.region.kr.pct + sum.region.local.pct > 99.8 && sum.region.kr.pct + sum.region.local.pct < 100.2, true, 'region pct ~100');

  function cat(k) { return sum.categories.filter(function (c) { return c.key === k; })[0]; }
  eq(sum.categories.length, 7, 'all categories present');
  eq(sum.categories[0].key, 'stay', 'top category is stay');
  eq(cat('stay').krw, 1845000, 'cat stay');
  eq(cat('flight').krw, 1286400, 'cat flight');
  eq(cat('food').krw, 243321, 'cat food');
  eq(cat('tour').krw, 329600, 'cat tour');
  eq(cat('transport').krw, 88370, 'cat transport');
  eq(cat('shopping').krw, 59160, 'cat shopping');
  eq(cat('etc').krw, 35700, 'cat etc');
  eq(sum.categories.reduce(function (a, c) { return a + c.krw; }, 0), sum.totalKRW, 'categories sum = total');

  /* 항목별 원화 표시값의 합 = 합계 (반올림 어긋남 없음) */
  eq(trip.expenses.reduce(function (a, e) { return a + TL.expenseKRW(e, trip); }, 0), sum.totalKRW, 'sum of item KRW = total');
  eq(TL.expenseKRW(trip.expenses[0], trip), 1286400, 'KR item KRW');
  eq(TL.expenseKRW(trip.expenses[4], trip), 63750, 'VND item KRW');

  /* ---------- 4. 필터 · 정렬 · 날짜 그룹 ---------- */
  eq(TL.filterExpenses(trip.expenses, { region: 'all', method: 'all' }).length, 18, 'filter none');
  eq(TL.filterExpenses(trip.expenses, { region: 'local' }).length, 14, 'filter local');
  eq(TL.filterExpenses(trip.expenses, { region: 'kr' }).length, 4, 'filter kr');
  eq(TL.filterExpenses(trip.expenses, { method: 'cash' }).length, 5, 'filter cash');
  eq(TL.filterExpenses(trip.expenses, { method: 'qr' }).length, 6, 'filter qr');
  eq(TL.filterExpenses(trip.expenses, { method: 'card' }).length, 7, 'filter card');
  eq(TL.filterExpenses(trip.expenses, { region: 'local', method: 'qr' }).length, 6, 'filter local+qr');
  eq(TL.filterExpenses(trip.expenses, { region: 'kr', method: 'qr' }).length, 0, 'filter kr+qr empty');
  eq(TL.filterExpenses(trip.expenses, { method: 'card' }).reduce(function (a, e) { return a + TL.expenseKRW(e, trip); }, 0), 3629440, 'filtered sum equals method total');

  var groups = TL.groupByDate(trip.expenses, trip);
  eq(groups.length, 6, 'groups count = 6 days with expenses');
  eq(groups[0].date, '2026-12-26', 'first group date');
  eq(groups[5].date, '2027-01-01', 'last group date');
  eq(groups[0].items.length, 5, 'first day item count');
  eq(groups[0].krw, 3253685, 'first day KRW total');
  eq(groups[4].krw, 75990, '12-30 KRW total');
  eq(groups[5].krw, 13515, 'last day KRW total');
  eq(groups.reduce(function (a, g) { return a + g.krw; }, 0), sum.totalKRW, 'group sums = total');
  /* 날짜 오름차순 + 같은 날은 입력 순서 유지 */
  var sorted = TL.sortExpenses(trip.expenses);
  eq(sorted[0].id, 'ex01', 'sorted first id');
  eq(sorted[17].id, 'ex18', 'sorted last id');
  eq(TL.groupByDate(TL.filterExpenses(trip.expenses, { region: 'kr' }), trip).length, 2, 'kr filter spans 2 days');

  /* ---------- 5. 환율을 바꾸면 현지 결제 원화가 다시 계산 ---------- */
  var trip6 = JSON.parse(JSON.stringify(trip));
  trip6.rates.VND = { unit: 100, krw: 6.0 };
  var sum6 = TL.computeSummary(trip6);
  eq(sum6.localKRW, 546060, 'local KRW at 100=6.0');
  eq(sum6.totalKRW, 3423400 + 546060, 'total at new rate');
  eq(sum6.krTotal, 3423400, 'KR total unchanged by rate');

  /* ---------- 6. 여러 현지 통화 · 환율 없는 통화 ---------- */
  var mixed = JSON.parse(JSON.stringify(trip));
  mixed.currency = 'VND';
  mixed.rates.JPY = { unit: 100, krw: 800 };
  mixed.expenses.push(TL.makeExpense({ date: '2026-12-29', region: 'local', category: 'food', method: 'cash', amount: 1500, currency: 'JPY', memo: '공항 라멘' }));
  var sumM = TL.computeSummary(mixed);
  eq(sumM.localByCurrency.length, 2, 'two local currencies');
  eq(sumM.localByCurrency.filter(function (c) { return c.currency === 'VND'; })[0].krw, 464151, 'VND unchanged in mixed');
  eq(sumM.localByCurrency.filter(function (c) { return c.currency === 'JPY'; })[0].krw, 12000, 'JPY converted 1500 @100=800');
  eq(sumM.localByCurrency.filter(function (c) { return c.currency === 'JPY'; })[0].amount, 1500, 'JPY amount kept');
  eq(sumM.totalKRW, 3887551 + 12000, 'mixed total');
  eq(sumM.missingRate.length, 0, 'mixed no missing rate');

  var noRate = JSON.parse(JSON.stringify(trip));
  noRate.rates = {};
  var sumN = TL.computeSummary(noRate);
  eq(sumN.localKRW, 0, 'missing rate → local KRW 0');
  eq(sumN.totalKRW, 3423400, 'missing rate → total is KR only');
  eq(sumN.missingRate.join(','), 'VND', 'missingRate lists VND');
  eq(sumN.localByCurrency[0].hasRate, false, 'hasRate false');
  eq(TL.expenseHasRate(noRate.expenses[4], noRate), false, 'expenseHasRate false');
  eq(TL.expenseHasRate(noRate.expenses[0], noRate), true, 'KR expense always has rate');

  /* ---------- 7. 국내 여행 (KRW) ---------- */
  var jeju = TL.makeTrip({ name: '제주도 3박 4일', startDate: '2027-01-03', endDate: '2027-01-06', currency: 'KRW' });
  var jejuState = { version: 1, activeTripId: jeju.id, trips: [jeju], prefs: TL.defaultPrefs() };
  jejuState = TL.normalizeState(jejuState);
  var jt = jejuState.trips[0];
  jt.expenses.push(TL.makeExpense({ date: '2027-01-03', region: 'kr', category: 'flight', method: 'card', amount: 299200, currency: 'KRW', memo: '왕복 항공권' }));
  jt.expenses.push(TL.makeExpense({ date: '2027-01-04', region: 'kr', category: 'food', method: 'cash', amount: 32000, memo: '흑돼지' }));
  eq(TL.rateFor(jt, 'KRW').krw, 1, 'KRW rate 1:1');
  eq(jt.expenses[0].currency, 'KRW', 'kr expense currency forced KRW');
  var sumJ = TL.computeSummary(jt);
  eq(sumJ.totalKRW, 331200, 'jeju total');
  eq(sumJ.krTotal, 331200, 'jeju all KR');
  eq(sumJ.localKRW, 0, 'jeju no local');
  eq(sumJ.localCount, 0, 'jeju local count 0');
  eq(TL.stayLabel(jt), '3박 4일', 'jeju stay label');
  eq(TL.validateExpense({ region: 'kr', category: 'food', method: 'cash', amount: 1000, date: '2027-01-04' }, jt).ok, true, 'domestic expense valid without rate');

  /* ---------- 8. 영수증 사진 · 생성 · 검증 ---------- */
  var e1 = TL.makeExpense({ date: '2027-01-02', region: 'local', category: 'food', method: 'qr', amount: 12345.67, currency: 'VND', memo: '  메모  ', receipt: { img: 'data:image/jpeg;base64,AAAA' } });
  eq(e1.amount, 12346, 'VND amount rounded to integer');
  eq(e1.memo, '  메모  ', 'memo kept');
  eq(e1.receipt.img, 'data:image/jpeg;base64,AAAA', 'receipt image kept');
  var e2 = TL.makeExpense({ date: '2027-01-02', region: 'local', category: 'food', method: 'card', amount: 12.345, currency: 'USD' });
  eq(e2.amount, 12.35, 'USD rounded to 2 decimals');
  eq(e2.receipt, null, 'no receipt → null');
  var e3 = TL.makeExpense({ date: '2027-01-02', region: 'local', category: 'food', method: 'card', amount: 5, currency: 'USD', receipt: { img: 'javascript:alert(1)' } });
  eq(e3.receipt, null, 'non-image receipt rejected');

  eq(TL.validateTrip({ name: '', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW' }).errors.name !== undefined, true, 'trip name required');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-03', endDate: '2027-01-02', currency: 'KRW' }).errors.endDate !== undefined, true, 'trip end before start');
  eq(TL.validateTrip({ name: '가', startDate: 'bad', endDate: '2027-01-02', currency: 'KRW' }).errors.startDate !== undefined, true, 'trip start format');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: '' }).errors.currency !== undefined, true, 'trip currency required');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'P1' }).errors.currency !== undefined, true, 'trip custom currency code format');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'VND', rateUnit: 100, rateKrw: 0 }).errors.rate !== undefined, true, 'trip rate required for foreign');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'VND', rateUnit: 0, rateKrw: 5 }).errors.rate !== undefined, true, 'trip rate unit required');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW' }).ok, true, 'trip KRW needs no rate');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-01', currency: 'USD', rateUnit: 1, rateKrw: 1330 }).ok, true, 'trip USD valid (same-day)');
  eq(TL.validateTrip({ name: '가', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'php', rateUnit: 1, rateKrw: 21 }).ok, true, 'trip lowercase currency normalized');

  eq(TL.validateExpense({ region: 'local', category: 'food', method: 'cash', amount: 0, date: '2027-01-01' }, trip).errors.amount !== undefined, true, 'expense amount > 0');
  eq(TL.validateExpense({ region: 'local', category: 'food', method: 'cash', amount: 100, date: 'nope' }, trip).errors.date !== undefined, true, 'expense date valid');
  eq(TL.validateExpense({ region: 'local', category: 'zzz', method: 'cash', amount: 100, date: '2027-01-01' }, trip).errors.category !== undefined, true, 'expense category valid');
  eq(TL.validateExpense({ region: 'local', category: 'food', method: 'bitcoin', amount: 100, date: '2027-01-01' }, trip).errors.method !== undefined, true, 'expense method valid');
  eq(TL.validateExpense({ region: 'local', category: 'food', method: 'cash', amount: 100, date: '2027-01-01' }, noRate).errors.rate !== undefined, true, 'expense local needs rate');
  eq(TL.validateExpense({ region: 'local', category: 'food', method: 'cash', amount: 100, date: '2027-01-01' }, trip).ok, true, 'expense valid');

  /* ---------- 9. 저장 데이터 정규화 ---------- */
  var rt = TL.normalizeState(JSON.parse(JSON.stringify(state)));
  eq(rt.trips.length, 1, 'normalize roundtrip trips');
  eq(rt.trips[0].expenses.length, 18, 'normalize roundtrip expenses');
  eq(rt.trips[0].rates.VND.krw, 5.1, 'normalize roundtrip rate');
  eq(rt.activeTripId, 'trip_example', 'normalize keeps active');
  eq(TL.normalizeState(null), null, 'normalize null');
  eq(TL.normalizeState({ trips: 'x' }), null, 'normalize bad shape');
  var broken = TL.normalizeState({
    trips: [{ id: 't1', name: 'x', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW', expenses: [
      { id: 'ok', date: '2027-01-01', region: 'kr', category: 'food', method: 'cash', amount: 1000 },
      { id: 'badcat', date: '2027-01-01', region: 'kr', category: 'zzz', method: 'cash', amount: 1000 },
      { id: 'baddate', date: '2027-13-40', region: 'kr', category: 'food', method: 'cash', amount: 1000 },
      { id: 'neg', date: '2027-01-01', region: 'kr', category: 'food', method: 'cash', amount: -5 },
      null, 'junk'
    ] }],
    activeTripId: 'ghost'
  });
  eq(broken.trips[0].expenses.length, 1, 'normalize drops bad expenses');
  eq(broken.trips[0].expenses[0].id, 'ok', 'normalize keeps good expense');
  eq(broken.activeTripId, 't1', 'normalize fixes missing activeTripId');
  var emptied = TL.normalizeState({ version: 1, activeTripId: null, trips: [], prefs: {} });
  eq(emptied.trips.length, 0, 'normalize keeps empty trips array');
  eq(emptied.activeTripId, null, 'normalize empty active null');
  eq(emptied.prefs.method, 'card', 'normalize default prefs');
  var noTripId = TL.normalizeState({ trips: [{ id: 't1', name: 'x', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW' }] });
  eq(noTripId.activeTripId, 't1', 'normalize defaults active to first trip');

  /* ---------- 10. CSV 내보내기 ---------- */
  var csv = TL.buildCSV(trip);
  eq(csv.charCodeAt(0), 0xFEFF, 'CSV starts with UTF-8 BOM');
  var lines = csv.slice(1).split('\r\n');
  eq(lines[0], '날짜,구분,카테고리,결제수단,금액,통화,원화(KRW),메모', 'CSV header');
  eq(lines[1], '2026-12-26,한국 결제,항공,카드,1286400,KRW,1286400,왕복 항공권 4인 · 사전 결제', 'CSV first row');
  eq(lines[5], '2026-12-26,현지 결제,식비,카드,1250000,VND,63750,첫날 저녁 씨푸드', 'CSV local row (no memo quoting needed)');
  eq(lines.length, 19 + 1, 'CSV has header + 18 rows + trailing empty');
  ok(lines[lines.length - 1] === '', 'CSV ends with CRLF');
  var qcsv = TL.buildCSV({ currency: 'KRW', expenses: [TL.makeExpense({ date: '2027-01-01', region: 'kr', category: 'etc', method: 'cash', amount: 1000, memo: '쉼표, "따옴표"\n줄바꿈' })] });
  ok(qcsv.indexOf('"쉼표, ""따옴표""\n줄바꿈"') !== -1, 'CSV escapes quotes/commas/newlines');
  var usdCsv = TL.buildCSV({ currency: 'USD', rates: { USD: { unit: 1, krw: 1330 } }, expenses: [TL.makeExpense({ date: '2027-01-01', region: 'local', category: 'food', method: 'card', amount: 12.5, currency: 'USD', memo: '커피' })] });
  ok(usdCsv.indexOf('2027-01-01,현지 결제,식비,카드,12.5,USD,16625,커피') !== -1, 'CSV USD decimal row');

  /* ---------- 11. 영수증 숫자 파서 ---------- */
  eq(TL.parseReceiptNumber('1,250,000'), 1250000, 'num 1,250,000');
  eq(TL.parseReceiptNumber('1.250.000'), 1250000, 'num 1.250.000 (VN thousands)');
  eq(TL.parseReceiptNumber('1 250 000'), 1250000, 'num space thousands');
  eq(TL.parseReceiptNumber('12.50'), 12.5, 'num 12.50 decimal');
  eq(TL.parseReceiptNumber('12,50'), 12.5, 'num 12,50 decimal');
  eq(TL.parseReceiptNumber('1,234.56'), 1234.56, 'num 1,234.56');
  eq(TL.parseReceiptNumber('1.234,56'), 1234.56, 'num 1.234,56 (EU)');
  eq(TL.parseReceiptNumber('450000'), 450000, 'num bare');
  eq(TL.parseReceiptNumber('190.000'), 190000, 'num 190.000 thousands');
  eq(TL.parseReceiptNumber('0,5'), 0.5, 'num 0,5');
  eq(TL.parseReceiptNumber('1,447,200'), 1447200, 'num 1,447,200');

  var EN_RECEIPT = [
    'PHU QUOC SEAFOOD', '123 Tran Hung Dao, Duong Dong', '--------------------------------',
    'Date: 28/12/2026 19:45', 'Banh canh x2 240,000', 'Grilled squid x1 480,000', 'Steamed crab x1 530,000',
    'Beer Saigon x4 90,000', '--------------------------------', 'Subtotal 1,340,000', 'VAT 8% 107,200',
    'TOTAL 1,447,200', 'Cash 2,000,000', 'Change 552,800', 'Cam on quy khach!'
  ].join('\n');
  var rEn = TL.extractReceiptCandidates(EN_RECEIPT, { currency: 'VND', startDate: '2026-12-26', endDate: '2027-01-01' });
  eq(rEn.amounts[0].value, 1447200, 'EN receipt total first');
  eq(rEn.amounts[0].kind, 'total', 'EN receipt total kind');
  ok(rEn.amounts.length >= 1 && rEn.amounts.length <= 3, 'EN receipt 1~3 candidates');
  eq(rEn.amounts.some(function (a) { return a.value === 2000000; }), false, 'EN receipt excludes cash tendered');
  eq(rEn.amounts.some(function (a) { return a.value === 552800; }), false, 'EN receipt excludes change');
  eq(rEn.amounts.some(function (a) { return a.value === 107200; }), false, 'EN receipt excludes VAT');
  eq(rEn.amounts[2].value, 530000, 'EN receipt third candidate is the largest item (qty x1 not merged)');
  eq(rEn.dates[0].date, '2026-12-28', 'EN receipt date');
  eq(rEn.dates[0].inRange, true, 'EN receipt date in trip range');
  eq(rEn.dates.length <= 3, true, 'dates max 3');
  eq(rEn.dates.some(function (d) { return d.date === '2026-12-28'; }), true, 'date present');

  var VN_RECEIPT = [
    'NHÀ HÀNG BIỂN ĐÔNG', 'Địa chỉ: 12 Trần Phú, Nha Trang', 'SĐT: 0258 123 456',
    'Ngày 28 tháng 12 năm 2026', 'Hải sản rang muối  480.000', 'Lẩu cá  650.000', 'Nước ngọt x4  80.000',
    'Tạm tính  1.340.000', 'VAT 8%  107.200', 'TỔNG CỘNG  1.447.200', 'Tiền khách đưa  2.000.000', 'Tiền thừa  552.800',
    'Cảm ơn quý khách!'
  ].join('\n');
  var rVn = TL.extractReceiptCandidates(VN_RECEIPT, { currency: 'VND', startDate: '2026-12-26', endDate: '2027-01-01' });
  eq(rVn.amounts[0].value, 1447200, 'VN receipt TỔNG CỘNG total first');
  eq(rVn.amounts[0].kind, 'total', 'VN receipt total kind');
  eq(rVn.amounts.some(function (a) { return a.value === 2000000; }), false, 'VN receipt excludes tiền khách đưa');
  eq(rVn.amounts.some(function (a) { return a.value === 552800; }), false, 'VN receipt excludes tiền thừa');
  eq(rVn.dates[0].date, '2026-12-28', 'VN receipt date');

  var KR_RECEIPT = [
    '행복분식', '사업자번호 123-45-67890', '2026-12-28 14:32', '김밥 2줄 9,000', '떡볶이 7,500',
    '부가세 과세물품가액 1,500', '합계 17,500원', '현금 20,000', '거스름돈 2,500'
  ].join('\n');
  var rKr = TL.extractReceiptCandidates(KR_RECEIPT, { currency: 'KRW', startDate: '2026-12-26', endDate: '2027-01-01' });
  eq(rKr.amounts[0].value, 17500, 'KR receipt 합계 total first');
  eq(rKr.amounts[0].kind, 'total', 'KR receipt total kind');
  eq(rKr.amounts.some(function (a) { return a.value === 2500; }), false, 'KR receipt excludes 거스름돈');
  eq(rKr.dates[0].date, '2026-12-28', 'KR receipt date');

  /* "합계" 줄과 금액이 다음 줄에 나뉜 영수증 */
  var SPLIT_RECEIPT = ['BÁNH MÌ 45.000', 'CÀ PHÊ 2LY 70.000', 'TỔNG CỘNG', '115.000', 'TIỀN MẶT', '200.000'].join('\n');
  var rSplit = TL.extractReceiptCandidates(SPLIT_RECEIPT, { currency: 'VND', startDate: '2026-12-26', endDate: '2027-01-01' });
  eq(rSplit.amounts[0].value, 115000, 'split-line total found');
  eq(rSplit.amounts.some(function (a) { return a.value === 200000; }), false, 'split-line cash excluded');

  /* 키워드 없는 영수증 → 큰 숫자부터 */
  var rPlain = TL.extractReceiptCandidates('52,000\n13,500\n7,200', { currency: 'VND' });
  eq(rPlain.amounts.length, 3, 'plain 3 candidates');
  eq(rPlain.amounts[0].value, 52000, 'plain largest first');
  eq(rPlain.amounts[1].value, 13500, 'plain second');
  eq(rPlain.amounts[2].value, 7200, 'plain third');

  var rUsd = TL.extractReceiptCandidates('Blue Bottle Coffee\nDec 28, 2026\nLatte 6.50\nCroissant 4.25\nSubtotal 10.75\nTax 0.93\nTOTAL 11.68\nVisa 11.68', { currency: 'USD' });
  eq(rUsd.amounts[0].value, 11.68, 'USD receipt total');
  eq(rUsd.dates[0].date, '2026-12-28', 'USD receipt "Dec 28, 2026" date');

  eq(TL.extractReceiptCandidates('', {}).amounts.length, 0, 'empty text → no amounts');
  eq(TL.extractReceiptCandidates('   \n\n  ', {}).dates.length, 0, 'blank text → no dates');
  eq(TL.extractReceiptCandidates('abc def', {}).amounts.length, 0, 'garbage → no amounts');
  eq(TL.extractReceiptCandidates(null, {}).amounts.length, 0, 'null → no amounts');

  /* ---------- 12. 영수증 날짜 후보 ---------- */
  function firstDate(text, opts) { var r = TL.extractDateCandidates(text, opts || {}); return r.length ? r[0].date : null; }
  eq(firstDate('2026-12-28 19:45'), '2026-12-28', 'date YYYY-MM-DD');
  eq(firstDate('2026.12.28'), '2026-12-28', 'date YYYY.MM.DD');
  eq(firstDate('2026/12/28'), '2026-12-28', 'date YYYY/MM/DD');
  eq(firstDate('2026년 12월 28일'), '2026-12-28', 'date Korean');
  eq(firstDate('12월 28일', { startDate: '2026-12-26', endDate: '2027-01-01' }), '2026-12-28', 'date Korean without year uses trip year');
  eq(firstDate('Ngày 28 tháng 12 năm 2026'), '2026-12-28', 'date Vietnamese');
  eq(firstDate('Dec 28, 2026'), '2026-12-28', 'date English month-day-year');
  eq(firstDate('28 Dec 2026'), '2026-12-28', 'date English day-month-year');
  eq(firstDate('INV 2026-12-28 19:45'), '2026-12-28', 'date with time padding');
  eq(firstDate('28/12/2026'), '2026-12-28', 'date DD/MM/YYYY');
  eq(firstDate('28-12-2026'), '2026-12-28', 'date DD-MM-YYYY');
  eq(firstDate('28.12.26'), '2026-12-28', 'date DD.MM.YY');
  eq(firstDate('12/26/2026', { currency: 'USD' }), '2026-12-26', 'date MM/DD/YYYY with USD');
  eq(firstDate('05/06/2027', { currency: 'USD' }), '2027-05-06', 'ambiguous date USD → MDY');
  eq(firstDate('05/06/2027', { currency: 'VND' }), '2027-06-05', 'ambiguous date VND → DMY');
  eq(firstDate('05/06/2027', { currency: 'VND', startDate: '2027-06-01', endDate: '2027-06-10' }), '2027-06-05', 'ambiguous date prefers in-range');
  eq(firstDate('31/02/2026'), null, 'invalid date rejected');
  var multi = TL.extractDateCandidates('In ngày 20/12/2026\nHạn 28/12/2026\nIn lại 28/12/2026\n29/12/2026', { startDate: '2026-12-26', endDate: '2027-01-01' });
  eq(multi[0].date, '2026-12-28', 'date prefers in-range + most frequent');
  eq(multi.length <= 3, true, 'date candidates max 3');
  eq(TL.extractDateCandidates('TOTAL 1.250.000', {}).length, 0, 'amount not misread as date');

  /* ---------- 13. OCR 언어 · 기타 ---------- */
  eq(TL.ocrLangFor('KRW'), 'kor+eng', 'ocr lang KRW');
  eq(TL.ocrLangFor('VND'), 'vie+eng', 'ocr lang VND');
  eq(TL.ocrLangFor('USD'), 'eng', 'ocr lang USD');
  eq(TL.ocrLangFor('JPY'), 'jpn+eng', 'ocr lang JPY');
  eq(TL.ocrLangFor('XYZ'), 'eng', 'ocr lang custom');

  /* ---------- 14. 날짜 도우미 ---------- */
  eq(TL.isValidDateStr('2028-02-29'), true, 'leap day valid');
  eq(TL.isValidDateStr('2027-02-29'), false, 'non-leap day invalid');
  eq(TL.addDaysStr('2028-02-28', 1), '2028-02-29', 'addDays leap');
  eq(TL.addDaysStr('2028-02-28', 2), '2028-03-01', 'addDays across month');
  eq(TL.addDaysStr('2026-12-31', 1), '2027-01-01', 'addDays across year');
  eq(TL.daysBetween('2026-12-26', '2027-01-01'), 6, 'daysBetween example');
  eq(TL.weekdayOf('2026-12-26'), '토', 'weekday 2026-12-26');
  eq(TL.weekdayOf('2027-01-01'), '금', 'weekday 2027-01-01');
  eq(TL.tripDayCount({ startDate: '2027-01-03', endDate: '2027-01-03' }), 1, 'day count same day');
  eq(TL.stayLabel({ startDate: '2027-01-03', endDate: '2027-01-03' }), '당일치기', 'stayLabel day trip');

  /* ---------- 15. 실시간 환율 — API 응답 파싱 · 단위 변환 ---------- */
  var API_JSON = {
    result: 'success', base_code: 'KRW',
    time_last_update_unix: 1798761751, /* 2027-01-01 00:02:31 UTC = 09:02 KST */
    rates: { KRW: 1, VND: 19.563839, JPY: 0.122351, USD: 0.000752, EUR: 0.000711, THB: 0.025627, TWD: 0.024947, PHP: 0.048393, IDR: 13.909133 }
  };
  var parsed = TL.parseRateApi(API_JSON);
  ok(!!parsed, 'parseRateApi success');
  eq(parsed.base, 'KRW', 'parseRateApi base');
  eq(parsed.updatedDate, '2027-01-01', 'parseRateApi KST date');
  near(parsed.krwPer.USD, 1329.787, 0.01, 'parseRateApi inverts rate (1 USD in KRW)');
  eq(TL.liveRateTag(parsed), '실시간 · 2027-01-01 기준', 'liveRateTag');
  eq(TL.liveRateTag({ updatedDate: '' }), '실시간 환율', 'liveRateTag no date');
  eq(TL.kstDateFromUnix(1798761751), '2027-01-01', 'kstDateFromUnix');
  eq(TL.kstDateFromUnix(1798761751 * 1000), '2027-01-01', 'kstDateFromUnix ms tolerated');
  eq(TL.kstDateFromUnix(0), '', 'kstDateFromUnix invalid');

  eq(TL.parseRateApi(null), null, 'parseRateApi null');
  eq(TL.parseRateApi({ result: 'error', 'error-type': 'unknown-code' }), null, 'parseRateApi error');
  eq(TL.parseRateApi({ result: 'success', base_code: 'USD', rates: { USD: 1 } }), null, 'parseRateApi wrong base');
  eq(TL.parseRateApi({ result: 'success', base_code: 'KRW', rates: {} }), null, 'parseRateApi empty rates');
  eq(TL.parseRateApi({ result: 'success', base_code: 'KRW', rates: { USD: 0 } }), null, 'parseRateApi zero rate dropped');

  /* 단위 규칙: 100 VND · 100 JPY · 100 IDR 은 100 단위, 나머지는 1 단위 */
  eq(TL.rateUnitFor('VND'), 100, 'unit VND 100');
  eq(TL.rateUnitFor('JPY'), 100, 'unit JPY 100');
  eq(TL.rateUnitFor('IDR'), 100, 'unit IDR 100');
  eq(TL.rateUnitFor('USD'), 1, 'unit USD 1');
  eq(TL.rateUnitFor('XYZ'), 1, 'unit custom 1');
  var rVnd = TL.apiRateFor(parsed, 'VND');
  eq(rVnd.unit, 100, 'api rate VND unit');
  eq(rVnd.krw, 5.11, 'api rate VND krw (100 VND = 5.11원)');
  eq(TL.apiRateFor(parsed, 'JPY').unit, 100, 'api rate JPY unit');
  eq(TL.apiRateFor(parsed, 'JPY').krw, 817, 'api rate JPY krw (100 JPY = 817원)');
  eq(TL.apiRateFor(parsed, 'USD').unit, 1, 'api rate USD unit');
  eq(TL.apiRateFor(parsed, 'USD').krw, 1330, 'api rate USD krw');
  eq(TL.apiRateFor(parsed, 'EUR').krw, 1406, 'api rate EUR krw');
  eq(TL.apiRateFor(parsed, 'THB').krw, 39, 'api rate THB krw');
  eq(TL.apiRateFor(parsed, 'TWD').krw, 40.1, 'api rate TWD krw');
  eq(TL.apiRateFor(parsed, 'PHP').krw, 20.7, 'api rate PHP krw');
  eq(TL.apiRateFor(parsed, 'IDR').krw, 7.19, 'api rate IDR krw (100 IDR = 7.19원)');
  eq(TL.apiRateFor(parsed, 'KRW'), null, 'api rate KRW none');
  eq(TL.apiRateFor(parsed, 'XYZ'), null, 'api rate unknown currency none');
  eq(TL.apiRateFor(null, 'USD'), null, 'api rate null parsed');
  /* 실시간 환율로 지출을 원화로 바꿔도 앱 계산과 같다 */
  eq(TL.toKRW(1250000, rVnd), 63875, 'toKRW with live VND rate');
  eq(TL.roundRateValue(5.11147), 5.11, 'roundRateValue 5.11');
  eq(TL.roundRateValue(817.32), 817, 'roundRateValue 817');
  eq(TL.roundRateValue(39.021), 39, 'roundRateValue 39');
  eq(TL.roundRateValue(20.664), 20.7, 'roundRateValue 20.7');
  eq(TL.roundRateValue(1406.47), 1406, 'roundRateValue 1406');
  eq(TL.roundRateValue(0.00001), null, 'roundRateValue too small -> null');
  eq(TL.roundRateValue(0), null, 'roundRateValue zero -> null');
  eq(TL.RATE_API_URL.indexOf('https://open.er-api.com/v6/latest/KRW'), 0, 'rate api url');

  /* ---------- 16. 인기 여행지 프리셋 · 여행 이름 제안 ---------- */
  eq(TL.TRIP_PRESETS.length, 12, '12 trip presets');
  eq(TL.TRIP_PRESETS.map(function (p) { return p.label + ' (' + p.currency + ')'; }).join(' · '),
    '한국 (KRW) · 베트남 (VND) · 일본 (JPY) · 중국 (CNY) · 대만 (TWD) · 태국 (THB) · 싱가포르 (SGD) · 홍콩 (HKD) · 유럽 (EUR) · 미국 (USD) · 호주 (AUD) · 뉴질랜드 (NZD)',
    'trip preset labels and currencies');
  TL.TRIP_PRESETS.forEach(function (p) {
    ok(TL.isKnownCurrency(p.currency), 'preset currency known: ' + p.key);
    ok(p.currency === 'KRW' || !!(TL.CURRENCIES[p.currency] && TL.CURRENCIES[p.currency].preset), 'preset has reference rate: ' + p.key);
    ok(p.label === p.name && !/[\/·]/.test(p.label), 'preset label is a single country name: ' + p.key);
  });
  var firstKeys = {}, firstCurrencies = {};
  var dupKey = false, dupCurrency = false;
  TL.TRIP_PRESETS.forEach(function (p) {
    if (firstKeys[p.key]) dupKey = true; firstKeys[p.key] = true;
    if (firstCurrencies[p.currency]) dupCurrency = true; firstCurrencies[p.currency] = true;
  });
  eq(dupKey, false, 'trip preset keys unique');
  eq(dupCurrency, false, 'trip preset currencies unique (no duplicate currency)');
  eq(TL.TRIP_PRESETS.map(function (p) { return p.currency; }).join(','), 'KRW,VND,JPY,CNY,TWD,THB,SGD,HKD,EUR,USD,AUD,NZD', 'trip preset currency per country');
  ok(TL.tripPreset('vietnam') && TL.tripPreset('vietnam').currency === 'VND', 'tripPreset lookup');
  ok(TL.tripPreset('korea') && TL.tripPreset('korea').currency === 'KRW', 'tripPreset korea');
  eq(TL.tripPreset('nope'), null, 'tripPreset unknown');
  eq(TL.apiRateFor(parsed, TL.tripPreset('japan').currency).krw, 817, 'preset currency gets live rate');
  eq(TL.suggestTripName('vietnam', '2027-01-03', '2027-01-06'), '베트남 3박 4일', 'suggestTripName with stay');
  eq(TL.suggestTripName('korea', '2027-01-03', '2027-01-03'), '한국 당일치기', 'suggestTripName day trip');
  eq(TL.suggestTripName('china', null, null), '중국', 'suggestTripName without dates');
  eq(TL.suggestTripName('europe', '2027-05-01', '2027-05-15'), '유럽 14박 15일', 'suggestTripName europe');
  eq(TL.suggestTripName('newzealand', '2027-02-01', '2027-02-05'), '뉴질랜드 4박 5일', 'suggestTripName newzealand');
  TL.TRIP_PRESETS.forEach(function (p) {
    eq(TL.suggestTripName(p.key, '2027-03-01', '2027-03-04'), p.label + ' 3박 4일', 'suggestTripName from country chip: ' + p.key);
  });
  eq(TL.suggestTripName('nope', '2027-01-03', '2027-01-06'), '', 'suggestTripName unknown');
  eq(TL.suggestTripName('vietnam', '2027-01-03', '2027-01-06').length <= 40, true, 'suggested name fits 40 chars');

  /* ---------- 17. 참여자 관리 ---------- */
  var pt = TL.makeTrip({ name: '정산 테스트', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  eq(Array.isArray(pt.participants) && pt.participants.length, 0, 'new trip has no participants by default');
  eq(pt.settledTransfers.length, 0, 'new trip has empty settledTransfers');
  eq(TL.addParticipant(pt, '  엄마 ').ok, true, 'add participant ok');
  eq(pt.participants[0].name, '엄마', 'participant name trimmed');
  ok(/^pa_/.test(pt.participants[0].id), 'participant id prefix');
  eq(TL.addParticipant(pt, '').ok, false, 'empty participant name rejected');
  eq(TL.addParticipant(pt, '   ').ok, false, 'blank participant name rejected');
  eq(TL.addParticipant(pt, '엄마').ok, false, 'duplicate participant name rejected');
  eq(TL.addParticipant(pt, '12345678901234567').ok, false, 'too long participant name rejected');
  eq(TL.addParticipant(pt, '아빠').ok, true, 'add second participant');
  var momId = pt.participants[0].id, dadId = pt.participants[1].id;
  eq(TL.renameParticipant(pt, momId, '').ok, false, 'rename to empty rejected');
  eq(TL.renameParticipant(pt, momId, '아빠').ok, false, 'rename to duplicate rejected');
  eq(TL.renameParticipant(pt, momId, '엄마').ok, true, 'rename to same name ok');
  eq(TL.renameParticipant(pt, momId, '엄빠').ok, true, 'rename ok');
  eq(pt.participants[0].name, '엄빠', 'renamed participant');
  TL.renameParticipant(pt, momId, '엄마');
  eq(TL.renameParticipant(pt, 'ghost', '누구').ok, false, 'rename unknown participant rejected');
  for (var pi2 = 0; pi2 < 10; pi2++) eq(TL.addParticipant(pt, '친구' + pi2).ok, true, 'add up to 12 allowed #' + pi2);
  eq(pt.participants.length, TL.MAX_PARTICIPANTS, 'participants capped at max');
  eq(TL.addParticipant(pt, '한명더').ok, false, '13th participant rejected');
  var ptOver = TL.makeTrip({ name: 'x', startDate: '2027-02-01', endDate: '2027-02-02', currency: 'KRW', participants: [{ id: 'a', name: '나' }, { id: 'b', name: '나' }, { id: 'c', name: ' ' }, { id: 'a', name: '친구' }, null, '문자열이름'] });
  eq(ptOver.participants.map(function (p) { return p.name; }).join(','), '나,친구,문자열이름', 'normalizeParticipants drops duplicates/blank, string names ok');
  eq(ptOver.participants[1].id !== 'a', true, 'duplicate participant id gets new id');

  /* 참여자를 빼면 그 사람의 결제·나눔 참조가 정리된다 */
  var pr = TL.makeTrip({ name: 'x', startDate: '2027-02-01', endDate: '2027-02-02', currency: 'KRW', participants: [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }, { id: 'p2', name: 'C' }, { id: 'p3', name: 'D' }] });
  pr.expenses.push(TL.makeExpense({ date: '2027-02-01', region: 'kr', category: 'food', method: 'cash', amount: 1000, payer: 'p0', split: ['p0', 'p1'] }));
  eq(TL.removeParticipant(pr, 'p2'), true, 'remove unrelated participant');
  eq(pr.participants.length, 3, 'participants after remove');
  eq(pr.expenses[0].split.join(','), 'p0,p1', 'split kept when unrelated participant removed');
  eq(TL.removeParticipant(pr, 'p1'), true, 'remove participant in split');
  eq(pr.expenses[0].split.join(','), 'p0', 'removed participant dropped from split');
  eq(pr.expenses[0].payer, 'p0', 'payer kept while still participant');
  eq(TL.removeParticipant(pr, 'p0'), true, 'remove payer');
  eq(pr.expenses[0].payer, null, 'payer cleared when payer removed');
  eq(pr.expenses[0].split, null, 'split cleared when no splitter left');
  eq(TL.removeParticipant(pr, 'ghost'), false, 'remove unknown returns false');

  var ps = TL.makeTrip({ name: 'x', startDate: '2027-02-01', endDate: '2027-02-02', currency: 'KRW', participants: [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }] });
  ps.expenses.push(TL.makeExpense({ date: '2027-02-01', region: 'kr', category: 'food', method: 'cash', amount: 5000, payer: 'p1', split: ['p1'] }));
  TL.setParticipants(ps, [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }, { id: 'p2', name: 'C' }]);
  eq(ps.participants.length, 3, 'setParticipants updates list');
  eq(ps.expenses[0].payer, 'p1', 'setParticipants keeps valid payer');
  eq(ps.expenses[0].split.join(','), 'p1', 'setParticipants keeps partial split');
  var keepId = ps.participants[1].id;
  TL.setParticipants(ps, [{ name: 'B2' }]);
  eq(ps.expenses[0].payer, null, 'setParticipants clears payer that no longer exists');
  eq(ps.participants.length, 1, 'setParticipants sets new list');
  ok(keepId !== ps.participants[0].id, 'setParticipants without id creates new id');

  /* ---------- 17b. 첫 동행자 추가 시 '나' 자동 포함 · 1명만 있을 때 '나' 원탭 추가 ---------- */
  eq(TL.SELF_NAME, '나', 'SELF_NAME is 나');

  /* 참여자 0명에서 '나'가 아닌 이름을 추가하면 ['나', 이름] 2명이 된다 */
  var pw = TL.makeTrip({ name: '자동 포함', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  var pwAdd = TL.addParticipantWithSelf(pw, '  남편 ');
  eq(pwAdd.ok, true, 'withSelf: first other name ok');
  eq(pwAdd.addedSelf, true, 'withSelf: addedSelf true on empty trip');
  eq(pwAdd.participant.name, '남편', 'withSelf: returned participant is the entered name');
  eq(pw.participants.map(function (p) { return p.name; }).join(','), '나,남편', 'withSelf: auto includes 나 first then 남편');
  eq(pw.participants[1], pwAdd.participant, 'withSelf: participant object is in trip list');
  ok(pw.participants.every(function (p) { return /^pa_/.test(p.id); }), 'withSelf: both get participant ids');
  ok(pw.participants[0].id !== pw.participants[1].id, 'withSelf: ids differ');

  /* 실패는 목록을 바꾸지 않는다 */
  eq(TL.addParticipantWithSelf(pw, '남편').ok, false, 'withSelf: duplicate rejected');
  eq(pw.participants.length, 2, 'withSelf: duplicate leaves list unchanged');
  var pwEmpty = TL.makeTrip({ name: '빈 이름', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  eq(TL.addParticipantWithSelf(pwEmpty, '   ').ok, false, 'withSelf: blank name rejected');
  eq(pwEmpty.participants.length, 0, 'withSelf: blank name does not add 나');
  eq(TL.addParticipantWithSelf(pwEmpty, '12345678901234567').ok, false, 'withSelf: too long name rejected');
  eq(pwEmpty.participants.length, 0, 'withSelf: too long name does not add 나');

  /* '나' 자체를 넣으면 '나' 1명만 */
  var pwSelf = TL.makeTrip({ name: '나만', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  var pwSelfRes = TL.addParticipantWithSelf(pwSelf, '나');
  eq(pwSelfRes.ok, true, 'withSelf: 나 itself ok');
  eq(pwSelfRes.addedSelf, false, 'withSelf: 나 itself does not double-add');
  eq(pwSelf.participants.map(function (p) { return p.name; }).join(','), '나', 'withSelf: 나 alone is 1 person');
  var pwSecond = TL.addParticipantWithSelf(pwSelf, '친구A');
  eq(pwSecond.ok, true, 'withSelf: next name after 나 ok');
  eq(pwSecond.addedSelf, false, 'withSelf: no auto self when 나 already there');
  eq(pwSelf.participants.map(function (p) { return p.name; }).join(','), '나,친구A', 'withSelf: appends friend after 나');

  /* 이미 참여자가 있는 여행에서는 '나'를 끼워 넣지 않는다 */
  var pwOther = TL.makeTrip({ name: '기존', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW', participants: [{ id: 'p0', name: '엄마' }] });
  TL.addParticipantWithSelf(pwOther, '아빠');
  eq(pwOther.participants.map(function (p) { return p.name; }).join(','), '엄마,아빠', 'withSelf: non-empty trip gets no auto 나');

  /* 자동 포함 직후 1/N 정산이 바로 계산된다 (결제자·나눌 사람 없는 지출 = '나' 결제 · 전체 균등) */
  var pwTrip = TL.makeTrip({ name: '즉시 정산', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  pwTrip.expenses.push(TL.makeExpense({ date: '2027-02-01', region: 'kr', category: 'food', method: 'card', amount: 30000, currency: 'KRW' }));
  pwTrip.expenses.push(TL.makeExpense({ date: '2027-02-02', region: 'kr', category: 'transport', method: 'cash', amount: 10001, currency: 'KRW' }));
  eq(TL.computeSettlement(pwTrip).hasSplit, false, 'before auto self: 0 participants, no split');
  TL.addParticipantWithSelf(pwTrip, '남편');
  var pwS = TL.computeSettlement(pwTrip);
  eq(pwS.hasSplit, true, 'auto self: settlement opens immediately');
  eq(pwS.participantCount, 2, 'auto self: 2 participants');
  eq(pwS.people.map(function (p) { return p.name; }).join(','), '나,남편', 'auto self: people are 나,남편');
  eq(pwS.totalKRW, 40001, 'auto self: total KRW');
  eq(pwS.people[0].paid, 40001, 'auto self: no-payer expenses default to 나');
  eq(pwS.people[1].paid, 0, 'auto self: 남편 paid 0');
  eq(pwS.people[0].share + pwS.people[1].share, 40001, 'auto self: shares sum = total');
  eq(pwS.transfers.length, 1, 'auto self: one transfer');
  eq(pwS.transfers[0].fromName, '남편', 'auto self: 남편 sends');
  eq(pwS.transfers[0].toName, '나', 'auto self: 나 receives');
  eq(pwS.transfers[0].amount, 20000, 'auto self: 남편 sends half (rounded down)');

  /* 남편만 저장된 여행에 '나' 원탭 추가 — 맨 앞에 들어가고 남편 id 유지 */
  var soloTrip = TL.makeTrip({ name: '남편만', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW', participants: [{ id: 'p9', name: '남편' }] });
  soloTrip.expenses.push(TL.makeExpense({ date: '2027-02-01', region: 'kr', category: 'food', method: 'card', amount: 20000, currency: 'KRW' }));
  soloTrip.settledTransfers = ['old'];
  var selfRes = TL.addSelfParticipant(soloTrip);
  eq(selfRes.ok, true, 'addSelfParticipant: ok on 남편-only trip');
  eq(selfRes.participant.name, '나', 'addSelfParticipant: returns 나');
  eq(soloTrip.participants.map(function (p) { return p.name; }).join(','), '나,남편', 'addSelfParticipant: 나 goes first → 나,남편');
  eq(soloTrip.participants[1].id, 'p9', 'addSelfParticipant: 남편 id preserved');
  eq(soloTrip.settledTransfers.length, 0, 'addSelfParticipant: settled checkmarks reset');
  var soloS = TL.computeSettlement(soloTrip);
  eq(soloS.people[0].paid, 20000, 'addSelfParticipant: default payer becomes 나');
  eq(soloS.transfers.length, 1, 'addSelfParticipant: one transfer computed');
  eq(soloS.transfers[0].fromName, '남편', 'addSelfParticipant: 남편 → 나');
  eq(soloS.transfers[0].amount, 10000, 'addSelfParticipant: half amount');
  eq(TL.addSelfParticipant(soloTrip).ok, false, 'addSelfParticipant: already has 나 rejected');
  eq(soloTrip.participants.length, 2, 'addSelfParticipant: rejected call leaves list unchanged');
  var soloEmpty = TL.makeTrip({ name: '빈', startDate: '2027-02-01', endDate: '2027-02-03', currency: 'KRW' });
  eq(TL.addSelfParticipant(soloEmpty).ok, true, 'addSelfParticipant: adds 나 on empty trip');
  eq(soloEmpty.participants.map(function (p) { return p.name; }).join(','), '나', 'addSelfParticipant: empty trip becomes 나 only');
  eq(TL.addSelfParticipant(null).ok, false, 'addSelfParticipant: null trip rejected');

  /* ---------- 18. 1/N 정산 — 2인 · 3인 · 4인 · 부분 분할 · 반올림 ---------- */
  function mkSplitTrip(names, rows) {
    var t = TL.makeTrip({
      name: '정산', startDate: '2027-02-01', endDate: '2027-02-02', currency: 'KRW',
      participants: names.map(function (n, i) { return { id: 'p' + i, name: n }; })
    });
    rows.forEach(function (r) {
      t.expenses.push(TL.makeExpense({
        date: '2027-02-01', region: 'kr', category: 'food', method: 'cash', amount: r.amount, currency: 'KRW',
        payer: r.payer == null ? null : 'p' + r.payer,
        split: r.split ? r.split.map(function (i) { return 'p' + i; }) : null
      }));
    });
    return t;
  }
  function sumShares(s) { return s.people.reduce(function (a, p) { return a + p.share; }, 0); }
  function sumPaid(s) { return s.people.reduce(function (a, p) { return a + p.paid; }, 0); }
  function sumBalance(s) { return s.people.reduce(function (a, p) { return a + p.balance; }, 0); }

  /* 2인 — 나눠떨어지지 않는 1원은 결제자가 부담 */
  var t2 = mkSplitTrip(['나', '친구A'], [{ amount: 10001, payer: 0 }]);
  var s2 = TL.computeSettlement(t2);
  eq(s2.hasSplit, true, '2p hasSplit');
  eq(s2.totalKRW, 10001, '2p total');
  eq(s2.people[0].paid, 10001, '2p payer paid');
  eq(s2.people[1].paid, 0, '2p other paid 0');
  eq(s2.people[0].share, 5001, '2p remainder 1 won goes to payer');
  eq(s2.people[1].share, 5000, '2p other share 5000');
  eq(s2.people[0].balance, 5000, '2p payer balance +5000');
  eq(s2.people[1].balance, -5000, '2p other balance -5000');
  eq(sumShares(s2), s2.totalKRW, '2p shares sum = total (0 won error)');
  eq(sumPaid(s2), s2.totalKRW, '2p paid sum = total');
  eq(sumBalance(s2), 0, '2p balances sum = 0');
  eq(s2.perPerson, 5001, '2p perPerson rounded');
  eq(s2.transfers.length, 1, '2p one transfer');
  eq(s2.transfers[0].from, 'p1', '2p transfer from other');
  eq(s2.transfers[0].to, 'p0', '2p transfer to payer');
  eq(s2.transfers[0].amount, 5000, '2p transfer amount');
  eq(s2.transfers[0].fromName, '친구A', '2p transfer fromName');
  eq(s2.settled, false, '2p not settled');
  eq(TL.isSettlementDone(t2, s2), false, '2p not done before check');
  t2.settledTransfers = [s2.transfers[0].key];
  eq(TL.isSettlementDone(t2, s2), true, '2p done after transfer checked');
  t2.settledTransfers = [];

  /* 3인 — 100,000원을 한 명이 결제: 33,334 / 33,333 / 33,333 */
  var t3 = mkSplitTrip(['나', '친구A', '친구B'], [{ amount: 100000, payer: 0 }]);
  var s3 = TL.computeSettlement(t3);
  eq(s3.totalKRW, 100000, '3p total');
  eq(s3.people[0].share, 33334, '3p payer gets remainder → 33,334');
  eq(s3.people[1].share, 33333, '3p share 33,333');
  eq(s3.people[2].share, 33333, '3p share 33,333 (2)');
  eq(sumShares(s3), 100000, '3p shares sum = total (0 won error)');
  eq(sumBalance(s3), 0, '3p balances sum = 0');
  eq(s3.people[0].balance, 66666, '3p payer +66,666');
  eq(s3.people[1].balance, -33333, '3p -33,333');
  eq(s3.people[2].balance, -33333, '3p -33,333 (2)');
  eq(s3.transfers.length, 2, '3p two transfers (minimal)');
  eq(s3.transfers[0].from, 'p1', '3p transfer from p1');
  eq(s3.transfers[0].to, 'p0', '3p transfer to p0');
  eq(s3.transfers[0].amount, 33333, '3p transfer 33,333');
  eq(s3.transfers[1].from, 'p2', '3p transfer from p2');
  eq(s3.transfers[1].amount, 33333, '3p second transfer 33,333');

  /* 4인 — 부분 분할(둘만 나눔) 섞임 */
  var t4 = mkSplitTrip(['A', 'B', 'C', 'D'], [
    { amount: 120000, payer: 0, split: [0, 1] },   /* A가 냈고 A·B가 60,000씩 */
    { amount: 80000, payer: 2 }                    /* C가 냈고 넷이 20,000씩 */
  ]);
  var s4 = TL.computeSettlement(t4);
  eq(s4.totalKRW, 200000, '4p total');
  eq(s4.people[0].paid, 120000, '4p A paid');
  eq(s4.people[0].share, 80000, '4p A share = 60,000 + 20,000');
  eq(s4.people[1].paid, 0, '4p B paid 0');
  eq(s4.people[1].share, 80000, '4p B share = 60,000 + 20,000');
  eq(s4.people[2].paid, 80000, '4p C paid');
  eq(s4.people[2].share, 20000, '4p C share 20,000');
  eq(s4.people[3].share, 20000, '4p D share 20,000');
  eq(s4.people[0].balance, 40000, '4p A +40,000');
  eq(s4.people[1].balance, -80000, '4p B -80,000');
  eq(s4.people[2].balance, 60000, '4p C +60,000');
  eq(s4.people[3].balance, -20000, '4p D -20,000');
  eq(sumShares(s4), 200000, '4p shares sum = total');
  eq(sumBalance(s4), 0, '4p balances sum = 0');
  eq(s4.transfers.length, 3, '4p minimal 3 transfers');
  eq(s4.transfers.reduce(function (a, x) { return a + x.amount; }, 0), 100000, '4p transfer amounts = total owed');
  eq(s4.transfers.every(function (x) { return x.amount > 0; }), true, '4p all transfers positive');
  var paidOut = {}, gotIn = {};
  s4.transfers.forEach(function (x) { paidOut[x.from] = (paidOut[x.from] || 0) + x.amount; gotIn[x.to] = (gotIn[x.to] || 0) + x.amount; });
  eq(paidOut.p1, 80000, '4p B sends all 80,000');
  eq(paidOut.p3, 20000, '4p D sends all 20,000');
  eq(gotIn.p0, 40000, '4p A receives 40,000');
  eq(gotIn.p2, 60000, '4p C receives 60,000');
  ok(s4.transfers.length <= 3, '4p transfer count <= n-1');

  /* 부분 분할 + 홀수 금액 여러 건: 부담 합계 === 총액, 차액 합계 === 0 */
  var tOdd = mkSplitTrip(['A', 'B', 'C', 'D'], [
    { amount: 7777, payer: 1, split: [0, 1] },
    { amount: 3333, payer: 2 },
    { amount: 101, payer: 3, split: [2, 3] },
    { amount: 9999, payer: 0 }
  ]);
  var sOdd = TL.computeSettlement(tOdd);
  eq(sOdd.totalKRW, 21210, 'odd total');
  eq(sumShares(sOdd), sOdd.totalKRW, 'odd shares sum = total (0 won error)');
  eq(sumPaid(sOdd), sOdd.totalKRW, 'odd paid sum = total');
  eq(sumBalance(sOdd), 0, 'odd balances sum = 0');
  ok(sOdd.transfers.length <= 3, 'odd transfers <= n-1');
  ok(sOdd.people.every(function (p) { return Math.abs(p.balance) === Math.abs(p.receive - p.pay); }), 'odd receive/pay mirrors balance');
  eq(sOdd.people[0].share + sOdd.people[1].share >= 7777, true, 'partial 2-way split at least the amount');
  var oddOut = {};
  sOdd.transfers.forEach(function (x) { oddOut[x.from] = (oddOut[x.from] || 0) + x.amount; });
  sOdd.people.forEach(function (p) { if (p.pay > 0) eq(oddOut[p.id], p.pay, 'odd debtor sends exactly ' + p.name); });

  /* 결제자 없음 → 첫 번째 참여자, 나눌 사람에 없는 id는 무시 */
  var tFallback = mkSplitTrip(['나', '친구A'], [{ amount: 1000 }]);
  var sFb = TL.computeSettlement(tFallback);
  eq(sFb.people[0].paid, 1000, 'missing payer → first participant pays');
  eq(sFb.people[0].balance, 500, 'fallback payer balance +500');
  eq(sFb.transfers.length, 1, 'fallback one transfer');
  eq(sFb.transfers[0].from, 'p1', 'fallback other pays first');
  var tGhostSplit = mkSplitTrip(['나', '친구A'], [{ amount: 1000, payer: 0, split: [1] }]);
  tGhostSplit.expenses[0].split = ['p1', 'ghost'];
  var sGs = TL.computeSettlement(tGhostSplit);
  eq(sGs.people[0].share, 0, 'unknown split id ignored — payer share 0');
  eq(sGs.people[1].share, 1000, 'only valid splitter bears all 1,000');
  eq(sGs.transfers[0].amount, 1000, 'ghost split transfer 1,000');

  /* 이미 정산 완료 — 각자 똑같이 냈으면 송금 0건 */
  var tEven = mkSplitTrip(['나', '친구A'], [{ amount: 50000, payer: 0 }, { amount: 50000, payer: 1 }]);
  var sEven = TL.computeSettlement(tEven);
  eq(sEven.people[0].balance, 0, 'even A balance 0');
  eq(sEven.people[1].balance, 0, 'even B balance 0');
  eq(sEven.transfers.length, 0, 'even no transfers');
  eq(sEven.settled, true, 'even settled = true');
  eq(TL.isSettlementDone(tEven), true, 'even isSettlementDone = true');
  ok(TL.buildSettlementText(tEven).indexOf('정산할 돈 없음') !== -1, 'even text says nothing to settle');

  /* 참여자 없음(혼자 여행) */
  var tAlone = TL.makeTrip({ name: '혼자', startDate: '2027-02-01', endDate: '2027-02-02', currency: 'KRW' });
  tAlone.expenses.push(TL.makeExpense({ date: '2027-02-01', region: 'kr', category: 'food', method: 'cash', amount: 5000 }));
  var sAlone = TL.computeSettlement(tAlone);
  eq(sAlone.hasSplit, false, 'alone hasSplit false');
  eq(sAlone.people.length, 0, 'alone no people');
  eq(sAlone.transfers.length, 0, 'alone no transfers');
  eq(sAlone.settled, true, 'alone settled true');
  ok(TL.buildSettlementText(tAlone).indexOf('혼자 정산') !== -1, 'alone text has trip name');

  /* 예시 여행 정산 — 2명(엄마·아빠) · 총액 3,887,551원 그대로 · 현지 결제는 원화 환산 */
  var exS = TL.computeSettlement(trip);
  eq(exS.totalKRW, 3887551, 'example settlement total unchanged');
  eq(exS.count, 18, 'example settlement count 18');
  eq(exS.participantCount, 2, 'example 2 participants');
  eq(exS.people[0].name, '엄마', 'example first person 엄마');
  eq(exS.people[1].name, '아빠', 'example second person 아빠');
  eq(exS.people[0].paid, 1626825, 'example mom paid');
  eq(exS.people[1].paid, 2260726, 'example dad paid');
  eq(exS.people[0].share, 1960095, 'example mom share (includes own gift split)');
  eq(exS.people[1].share, 1927456, 'example dad share');
  eq(exS.people[0].balance, -333270, 'example mom pays -333,270');
  eq(exS.people[1].balance, 333270, 'example dad receives +333,270');
  eq(sumShares(exS), 3887551, 'example shares sum = total (0 won error)');
  eq(sumPaid(exS), 3887551, 'example paid sum = total');
  eq(sumBalance(exS), 0, 'example balances sum = 0');
  eq(exS.transfers.length, 1, 'example one transfer');
  eq(exS.transfers[0].fromName, '엄마', 'example transfer from 엄마');
  eq(exS.transfers[0].toName, '아빠', 'example transfer to 아빠');
  eq(exS.transfers[0].amount, 333270, 'example transfer amount 333,270');
  var exText = TL.buildSettlementText(trip);
  ok(exText.indexOf('🧾 푸꾸옥 6박 7일 예시 정산') === 0, 'settlement text title');
  ok(exText.indexOf('총 3,887,551원 · 18건 · 2명') !== -1, 'settlement text total line');
  ok(exText.indexOf('엄마 · 낸 돈 1,626,825원 · 부담 1,960,095원 · -333,270원 보낼 돈') !== -1, 'settlement text mom line');
  ok(exText.indexOf('아빠 · 낸 돈 2,260,726원 · 부담 1,927,456원 · +333,270원 받을 돈') !== -1, 'settlement text dad line');
  ok(exText.indexOf('엄마 → 아빠 333,270원') !== -1, 'settlement text transfer line');

  /* ---------- 19. 공유 링크 페이로드 — 직렬화 · 영수증 제외 · 왕복 ---------- */
  eq(TL.bytesToUtf8(TL.utf8ToBytes('한글😀abc→')), '한글😀abc→', 'utf8 encode/decode roundtrip');
  eq(TL.bytesToUtf8(TL.b64UrlToBytes(TL.bytesToB64Url(TL.utf8ToBytes('엄마→아빠 333,270원')))), '엄마→아빠 333,270원', 'base64url roundtrip');
  ok(/^[A-Za-z0-9_-]+$/.test(TL.bytesToB64Url(TL.utf8ToBytes('가나다라마바사'))), 'base64url alphabet is URL safe');
  eq(TL.b64UrlToBytes('abcde'), null, 'base64url wrong length rejected');
  eq(TL.b64UrlToBytes('ab!d'), null, 'base64url bad char rejected');
  eq(TL.shareUrl('https://x.github.io/travel-ledger/#old', 'z.abc'), 'https://x.github.io/travel-ledger/#share=z.abc', 'shareUrl strips old hash');
  eq(TL.shareCodeFromHash('#share=z.abc'), 'z.abc', 'shareCodeFromHash');
  eq(TL.shareCodeFromHash('#other'), null, 'shareCodeFromHash other');
  eq(TL.shareCodeFromHash(''), null, 'shareCodeFromHash empty');
  eq(TL.SHARE_MAX_URL, 6000, 'SHARE_MAX_URL 6000');

  var shareSrc = JSON.parse(JSON.stringify(trip));
  shareSrc.expenses[4].receipt = { img: 'data:image/jpeg;base64,AAAA', addedAt: 1 };   /* 영수증 사진이 있어도 */
  shareSrc.expenses[0].memo = '왕복 항공권 😀';                                        /* 이모지 포함 */
  var payload = TL.buildSharePayload(shareSrc);
  eq(payload.v, 1, 'payload version 1');
  eq(payload.n, '푸꾸옥 6박 7일 예시', 'payload name');
  eq(payload.s, '2026-12-26', 'payload start');
  eq(payload.e, '2027-01-01', 'payload end');
  eq(payload.c, 'VND', 'payload currency');
  eq(payload.r.VND.krw, 5.1, 'payload rate kept');
  eq(payload.p.join(','), '엄마,아빠', 'payload participant names');
  eq(payload.x.length, 18, 'payload 18 expenses');
  eq(payload.x[0].length, 10, 'payload row has 10 fields');
  eq(payload.x[0][9], 0, 'payload excluded flag 0 for normal expense');
  ok(JSON.stringify(payload).indexOf('data:image') === -1, 'payload excludes receipt image data');
  ok(JSON.stringify(payload).indexOf('receipt') === -1, 'payload has no receipt field');
  ok(JSON.stringify(payload).indexOf('base64') === -1, 'payload has no base64 receipt');
  eq(payload.x[0][7], 0, 'payload ex01 payer index 0 (엄마)');
  eq(payload.x[1][7], 1, 'payload ex02 payer index 1 (아빠)');
  eq(payload.x[0][8], null, 'payload all-split stored as null');
  eq(payload.x[15][8].join(','), '0', 'payload partial split ex16 = [0]');
  eq(payload.x[0][6], '왕복 항공권 😀', 'payload memo emoji kept');
  ok(TL.encodeSharePlain(shareSrc).length < 6000, 'example plain code fits under 6000 chars');

  var plainCode = TL.encodeSharePlain(shareSrc);
  ok(typeof plainCode === 'string' && plainCode.indexOf('r.') === 0, 'plain share code has r. prefix');
  var backPl = TL.decodeSharePlain(plainCode);
  ok(!!backPl, 'decodeSharePlain returns payload');
  eq(backPl.n, '푸꾸옥 6박 7일 예시', 'plain roundtrip name');
  eq(backPl.x.length, 18, 'plain roundtrip 18 expenses');
  eq(backPl.x[0][6], '왕복 항공권 😀', 'plain roundtrip memo emoji');
  eq(backPl.p.join(','), '엄마,아빠', 'plain roundtrip participants');
  eq(TL.decodeSharePlain('z.abc'), null, 'decodeSharePlain rejects compressed prefix');
  eq(TL.decodeSharePlain('r.'), null, 'decodeSharePlain empty');
  eq(TL.decodeSharePlain('garbage'), null, 'decodeSharePlain garbage');
  eq(TL.decodeSharePlain('r.!!!!'), null, 'decodeSharePlain bad chars');
  var backTripPl = TL.payloadToTrip(backPl);
  eq(TL.computeSettlement(backTripPl).totalKRW, 3887551, 'plain roundtrip settlement total');
  eq(TL.computeSettlement(backTripPl).transfers[0].amount, 333270, 'plain roundtrip transfer amount');

  var imp = TL.payloadToTrip(payload);
  ok(!!imp && imp.id !== shareSrc.id, 'imported trip gets a new id');
  ok(/^trip_/.test(imp.id), 'imported trip id prefix');
  eq(imp.name, shareSrc.name, 'imported trip name');
  eq(imp.startDate, '2026-12-26', 'imported trip start');
  eq(imp.endDate, '2027-01-01', 'imported trip end');
  eq(imp.currency, 'VND', 'imported trip currency');
  eq(imp.rates.VND.krw, 5.1, 'imported trip rate');
  eq(imp.isExample, false, 'imported trip is not example');
  eq(imp.participants.map(function (p) { return p.name; }).join(','), '엄마,아빠', 'imported participants');
  eq(imp.expenses.length, 18, 'imported expense count');
  ok(imp.expenses[0].id !== 'ex01', 'imported expense gets new id');
  eq(imp.expenses[4].receipt, null, 'imported receipt is null (photo excluded)');
  eq(imp.expenses[0].amount, 1286400, 'imported amount kept');
  eq(imp.expenses[0].payer, imp.participants[0].id, 'imported ex01 payer = 엄마(new id)');
  eq(imp.expenses[1].payer, imp.participants[1].id, 'imported ex02 payer = 아빠(new id)');
  eq(imp.expenses[15].split.length, 1, 'imported partial split kept');
  eq(imp.expenses[15].split[0], imp.participants[0].id, 'imported partial split = 엄마(new id)');
  eq(imp.expenses[0].split, null, 'imported all-split stays null');
  var impS = TL.computeSettlement(imp);
  eq(impS.totalKRW, 3887551, 'imported settlement total');
  eq(impS.people[0].paid, 1626825, 'imported mom paid');
  eq(impS.people[1].paid, 2260726, 'imported dad paid');
  eq(impS.transfers.length, 1, 'imported one transfer');
  eq(impS.transfers[0].fromName, '엄마', 'imported transfer from 엄마');
  eq(impS.transfers[0].toName, '아빠', 'imported transfer to 아빠');
  eq(impS.transfers[0].amount, 333270, 'imported transfer 333,270');

  /* 이상한 페이로드는 거부 */
  eq(TL.normalizeSharePayload(null), null, 'normalizeSharePayload null');
  eq(TL.normalizeSharePayload({ v: 2 }), null, 'normalizeSharePayload wrong version');
  eq(TL.normalizeSharePayload({ v: 1, n: '', s: '2027-01-01', e: '2027-01-02', c: 'KRW', x: [] }), null, 'normalizeSharePayload empty name');
  eq(TL.normalizeSharePayload({ v: 1, n: 'x', s: 'bad', e: '2027-01-02', c: 'KRW', x: [] }), null, 'normalizeSharePayload bad date');
  eq(TL.normalizeSharePayload({ v: 1, n: 'x', s: '2027-01-01', e: '2027-01-02', c: 'KRW', x: [['bad']] }), null, 'normalizeSharePayload bad row');
  eq(TL.normalizeSharePayload({ v: 1, n: 'x', s: '2027-01-01', e: '2027-01-02', c: 'KRW', x: [['2027-01-01', 'kr', 'zzz', 'cash', 1000, 'KRW', '']] }), null, 'normalizeSharePayload bad category');
  eq(TL.payloadToTrip({ v: 9 }), null, 'payloadToTrip invalid → null');
  var dupPl = TL.normalizeSharePayload({ v: 1, n: 'x', s: '2027-01-01', e: '2027-01-02', c: 'KRW', r: {}, p: ['엄마', '아빠', '엄마'], x: [['2027-01-01', 'kr', 'food', 'cash', 1000, 'KRW', '', 2, null]] });
  eq(dupPl.p.join(','), '엄마,아빠', 'duplicate participant name dropped');
  eq(dupPl.x[0][7], 0, 'duplicate participant index remapped to first');
  var tripFromDup = TL.payloadToTrip(dupPl);
  eq(tripFromDup.participants.length, 2, 'imported duplicate-participant payload has 2 people');
  eq(tripFromDup.expenses[0].payer, tripFromDup.participants[0].id, 'remapped payer resolves');

  /* 저장 데이터 정규화에도 참여자·정산 참조가 살아남는다 */
  var rtSplit = TL.normalizeState(JSON.parse(JSON.stringify(state)));
  eq(rtSplit.trips[0].participants.map(function (p) { return p.name; }).join(','), '엄마,아빠', 'normalizeState keeps participants');
  eq(rtSplit.trips[0].expenses[0].payer, 'pa_mom', 'normalizeState keeps payer');
  eq(rtSplit.trips[0].expenses[1].payer, 'pa_dad', 'normalizeState keeps payer 2');
  eq(rtSplit.trips[0].expenses[15].split.join(','), 'pa_mom', 'normalizeState keeps split');
  eq(TL.computeSettlement(rtSplit.trips[0]).transfers[0].amount, 333270, 'normalized example settlement unchanged');
  var badRef = TL.normalizeState({ trips: [{ id: 't1', name: 'x', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW',
    participants: [{ id: 'a', name: '나' }, { id: 'b', name: '친구' }],
    expenses: [{ id: 'e1', date: '2027-01-01', region: 'kr', category: 'food', method: 'cash', amount: 1000, payer: 'ghost', split: ['ghost'] }],
    settledTransfers: ['x', 'x', 123, null] }] });
  eq(badRef.trips[0].expenses[0].payer, null, 'unknown payer normalized to null');
  eq(badRef.trips[0].expenses[0].split, null, 'unknown split normalized to null');
  eq(badRef.trips[0].settledTransfers.join(','), 'x', 'settledTransfers normalized (strings, unique)');

  /* ---------- 19b. 지출별 '정산에서 제외' (excludeFromSettlement) ---------- */
  var xTrip = TL.makeTrip({
    id: 't_excl', name: '제외 테스트', startDate: '2027-03-01', endDate: '2027-03-03', currency: 'KRW',
    participants: [{ id: 'pa_a', name: '나' }, { id: 'pa_b', name: '친구' }],
    expenses: []
  });
  xTrip.expenses.push(TL.makeExpense({ id: 'xe1', date: '2027-03-01', region: 'kr', category: 'food', method: 'card', amount: 60000, memo: '저녁', payer: 'pa_a' }));
  xTrip.expenses.push(TL.makeExpense({ id: 'xe2', date: '2027-03-02', region: 'kr', category: 'shopping', method: 'cash', amount: 15000, memo: '내 기념품', payer: 'pa_a', excludeFromSettlement: true }));
  eq(xTrip.expenses[0].excludeFromSettlement, false, 'makeExpense excluded defaults to false');
  eq(xTrip.expenses[1].excludeFromSettlement, true, 'makeExpense keeps excludeFromSettlement true');

  /* 여행 총액·통계·CSV에는 그대로 */
  var xSum = TL.computeSummary(xTrip);
  eq(xSum.totalKRW, 75000, 'summary total includes excluded expense');
  eq(xSum.count, 2, 'summary count includes excluded expense');
  ok(TL.buildCSV(xTrip).indexOf('내 기념품') !== -1, 'CSV keeps excluded expense row');

  /* 1/N 정산에서는 완전히 빠진다 */
  var xS = TL.computeSettlement(xTrip);
  eq(xS.totalKRW, 60000, 'settlement total excludes flagged expense');
  eq(xS.count, 1, 'settlement count excludes flagged expense');
  eq(xS.excludedCount, 1, 'settlement excludedCount 1');
  eq(xS.excludedKRW, 15000, 'settlement excludedKRW 15,000');
  eq(xS.perPerson, 30000, 'settlement perPerson from included only');
  eq(xS.people[0].paid, 60000, 'settlement paid excludes flagged expense');
  eq(xS.people[1].paid, 0, 'settlement second person paid 0');
  eq(xS.people[0].share, 30000, 'settlement share excludes flagged expense');
  eq(xS.people[1].share, 30000, 'settlement second share 30,000');
  eq(xS.people[1].balance, -30000, 'settlement balance excludes flagged expense');
  eq(xS.transfers.length, 1, 'settlement one transfer');
  eq(xS.transfers[0].amount, 30000, 'settlement transfer 30,000');
  eq(sumShares(xS), 60000, 'excluded: shares sum = included total');
  eq(sumPaid(xS), 60000, 'excluded: paid sum = included total');
  eq(sumBalance(xS), 0, 'excluded: balances sum 0');

  var xText = TL.buildSettlementText(xTrip);
  ok(xText.indexOf('총 60,000원 · 1건 · 2명') !== -1, 'excluded text total line uses included total/count');
  ok(xText.indexOf('※ 정산 제외 1건(15,000원)은 계산에서 뺐어요') !== -1, 'excluded text has exclusion line');
  ok(TL.buildSettlementText(trip).indexOf('정산 제외') === -1, 'no exclusion line when nothing excluded');

  /* 현지 결제(VND) 제외 — 원화 환산 금액이 정산에서 빠지고 총액(통계)은 그대로 */
  var xV = JSON.parse(JSON.stringify(trip));
  xV.expenses[5].excludeFromSettlement = true;   /* ex06 240,000 VND = 12,240원 */
  var xVS = TL.computeSettlement(xV);
  eq(xVS.excludedCount, 1, 'VND excludedCount 1');
  eq(xVS.excludedKRW, 12240, 'VND excludedKRW 12,240');
  eq(xVS.count, 17, 'VND excluded count 17');
  eq(xVS.totalKRW, 3887551 - 12240, 'VND excluded total drops by 12,240');
  eq(sumShares(xVS), xVS.totalKRW, 'VND excluded shares sum = included total');
  eq(TL.computeSummary(xV).totalKRW, 3887551, 'VND excluded summary total unchanged');
  ok(TL.buildCSV(xV).indexOf('로컬 쌀국수 아침') !== -1, 'VND excluded CSV row kept');

  /* 저장·정규화에도 플래그 유지 (없는 옛 데이터는 false) */
  var xState = TL.normalizeState(JSON.parse(JSON.stringify({ version: TL.VERSION, activeTripId: 't_excl', trips: [xTrip], prefs: TL.defaultPrefs() })));
  eq(xState.trips[0].expenses[1].excludeFromSettlement, true, 'normalizeState keeps excludeFromSettlement');
  eq(xState.trips[0].expenses[0].excludeFromSettlement, false, 'normalizeState defaults excludeFromSettlement false');
  var oldExp = TL.normalizeState({ trips: [{ id: 't1', name: 'x', startDate: '2027-01-01', endDate: '2027-01-02', currency: 'KRW',
    expenses: [{ id: 'e1', date: '2027-01-01', region: 'kr', category: 'food', method: 'cash', amount: 1000 }] }] });
  eq(oldExp.trips[0].expenses[0].excludeFromSettlement, false, 'old expense without flag normalizes to false');
  eq('excludeFromSettlement' in xTrip.expenses[1], true, 'expense carries excludeFromSettlement field');

  /* 공유 링크 왕복 — 플래그 포함, 옛 9필드 링크는 정산 포함으로 읽음 */
  var xPl = TL.buildSharePayload(JSON.parse(JSON.stringify(xTrip)));
  eq(xPl.x[0][9], 0, 'share payload excluded flag 0');
  eq(xPl.x[1][9], 1, 'share payload excluded flag 1');
  var xBack = TL.decodeSharePlain(TL.encodeSharePlain(JSON.parse(JSON.stringify(xTrip))));
  ok(!!xBack, 'excluded share plain decode ok');
  eq(xBack.x[1][9], true, 'share roundtrip keeps excluded flag');
  eq(xBack.x[0][9], false, 'share roundtrip normal expense stays included');
  var xImp = TL.payloadToTrip(xBack);
  eq(xImp.expenses[1].excludeFromSettlement, true, 'imported expense keeps excludeFromSettlement');
  eq(xImp.expenses[0].excludeFromSettlement, false, 'imported normal expense included');
  eq(TL.computeSettlement(xImp).totalKRW, 60000, 'imported settlement excludes flagged');
  eq(TL.computeSettlement(xImp).excludedCount, 1, 'imported settlement excludedCount 1');
  var oldPl = TL.normalizeSharePayload({ v: 1, n: '옛 링크', s: '2027-01-01', e: '2027-01-02', c: 'KRW', r: {}, p: ['나', '친구'],
    x: [['2027-01-01', 'kr', 'food', 'cash', 1000, 'KRW', '', 0, null]] });
  ok(!!oldPl, 'old 9-field payload still accepted');
  eq(oldPl.x[0][9], false, 'old 9-field payload defaults to included');
  eq(TL.payloadToTrip(oldPl).expenses[0].excludeFromSettlement, false, 'old payload import stays included');
  eq(TL.computeSettlement(TL.payloadToTrip(oldPl)).totalKRW, 1000, 'old payload settlement total 1,000');

  /* 전부 제외된 경우 — 정산 0원·송금 없음, 총액·제외 안내는 유지 */
  var aTrip = TL.makeTrip({
    id: 't_all_excl', name: '전부 제외', startDate: '2027-03-01', endDate: '2027-03-02', currency: 'KRW',
    participants: [{ id: 'pa_a', name: '나' }, { id: 'pa_b', name: '친구' }], expenses: []
  });
  aTrip.expenses.push(TL.makeExpense({ date: '2027-03-01', region: 'kr', category: 'food', method: 'card', amount: 20000, payer: 'pa_a', excludeFromSettlement: true }));
  aTrip.expenses.push(TL.makeExpense({ date: '2027-03-02', region: 'kr', category: 'etc', method: 'cash', amount: 5000, payer: 'pa_b', excludeFromSettlement: true }));
  var aS = TL.computeSettlement(aTrip);
  eq(aS.totalKRW, 0, 'all excluded: settlement total 0');
  eq(aS.perPerson, 0, 'all excluded: perPerson 0');
  eq(aS.count, 0, 'all excluded: settlement count 0');
  eq(aS.excludedCount, 2, 'all excluded: excludedCount 2');
  eq(aS.excludedKRW, 25000, 'all excluded: excludedKRW 25,000');
  eq(aS.transfers.length, 0, 'all excluded: no transfers');
  eq(aS.settled, true, 'all excluded: settled true');
  eq(aS.people[0].paid, 0, 'all excluded: person paid 0');
  eq(aS.people[1].share, 0, 'all excluded: person share 0');
  eq(aS.people[1].balance, 0, 'all excluded: person balance 0');
  var aText = TL.buildSettlementText(aTrip);
  ok(aText.indexOf('총 0원 · 0건 · 2명') !== -1, 'all excluded text total 0 / 0 count');
  ok(aText.indexOf('정산 제외 2건(25,000원)') !== -1, 'all excluded text exclusion line');
  ok(aText.indexOf('정산할 돈 없음') !== -1, 'all excluded text says nothing to settle');
  eq(TL.computeSummary(aTrip).totalKRW, 25000, 'all excluded: trip total still 25,000');

  /* 제외 지출은 참여자가 없어도 제외 건수·금액이 잡힌다 */
  var noPaTrip = TL.makeTrip({ id: 't_nopa', name: '참여자 없음', startDate: '2027-03-01', endDate: '2027-03-02', currency: 'KRW', expenses: [] });
  noPaTrip.expenses.push(TL.makeExpense({ date: '2027-03-01', region: 'kr', category: 'food', method: 'card', amount: 8000, excludeFromSettlement: true }));
  var noPaS = TL.computeSettlement(noPaTrip);
  eq(noPaS.hasSplit, false, 'no participants: hasSplit false');
  eq(noPaS.excludedCount, 1, 'no participants: excludedCount still counted');
  eq(noPaS.excludedKRW, 8000, 'no participants: excludedKRW still counted');
  eq(noPaS.totalKRW, 0, 'no participants: settlement total 0');

  /* 제외 지출에 나눌 사람이 남아 있어도 정산에는 영향 없음 */
  var splitTrip = TL.makeTrip({
    id: 't_excl_split', name: '제외 + 부분 나누기', startDate: '2027-03-01', endDate: '2027-03-02', currency: 'KRW',
    participants: [{ id: 'pa_a', name: '나' }, { id: 'pa_b', name: '친구' }, { id: 'pa_c', name: '동생' }], expenses: []
  });
  splitTrip.expenses.push(TL.makeExpense({ date: '2027-03-01', region: 'kr', category: 'food', method: 'card', amount: 30000, payer: 'pa_a', excludeFromSettlement: true, split: ['pa_a'] }));
  splitTrip.expenses.push(TL.makeExpense({ date: '2027-03-02', region: 'kr', category: 'tour', method: 'card', amount: 30000, payer: 'pa_b' }));
  var spS = TL.computeSettlement(splitTrip);
  eq(spS.totalKRW, 30000, 'excluded partial split ignored in settlement');
  eq(spS.perPerson, 10000, 'excluded partial split: perPerson 10,000');
  eq(spS.people[0].share, 10000, 'excluded partial split: all three share');
  eq(spS.people[0].paid, 0, 'excluded partial split: payer not counted as paid');
  eq(spS.people[1].paid, 30000, 'excluded partial split: pa_b paid 30,000');

  /* ---------- 20. 공유 코드 비동기 왕복 (CompressionStream 있으면 압축, 없으면 원본) ---------- */
  function runAsyncTests() {
    if (typeof TL.encodeShareCode !== 'function' || typeof Promise === 'undefined') return Promise.resolve();
    return TL.encodeShareCode(shareSrc).then(function (code) {
      ok(typeof code === 'string' && (code.indexOf('z.') === 0 || code.indexOf('r.') === 0), 'encodeShareCode returns z./r. code');
      if (typeof CompressionStream === 'function' && typeof DecompressionStream === 'function') {
        eq(code.charAt(0), 'z', 'compressed (z.) code when CompressionStream is available');
        ok(code.length < plainCode.length, 'compressed code shorter than plain code');
      } else {
        eq(code.charAt(0), 'r', 'plain (r.) fallback code without CompressionStream');
      }
      return TL.decodeShareCode(code).then(function (back) {
        ok(!!back, 'decodeShareCode returns payload');
        if (back) {
          eq(back.n, shareSrc.name, 'async roundtrip name');
          eq(back.p.join(','), '엄마,아빠', 'async roundtrip participants');
          eq(back.x.length, 18, 'async roundtrip 18 expenses');
          eq(back.x[0][6], '왕복 항공권 😀', 'async roundtrip memo');
          eq(back.x[15][8].join(','), '0', 'async roundtrip partial split');
          eq(JSON.stringify(back).indexOf('data:image'), -1, 'async roundtrip excludes receipt');
          var tr = TL.payloadToTrip(back);
          eq(TL.computeSettlement(tr).totalKRW, 3887551, 'async roundtrip settlement total');
          eq(TL.computeSettlement(tr).transfers[0].amount, 333270, 'async roundtrip transfer');
        }
        return TL.decodeShareCode('z.@@@').then(function (bad) {
          eq(bad, null, 'decodeShareCode invalid compressed → null');
        });
      });
    });
  }

  /* ---------- 결과 ---------- */
  function finalReport() {
    if (typeof console !== 'undefined' && console.log) console.log('core.test.js → pass ' + pass + ' / fail ' + fail);
    if (fail) {
      var out = failures.map(function (f) { return '  ✗ ' + f; });
      if (typeof console !== 'undefined' && console.log) console.log(out.join('\n'));
      if (typeof process !== 'undefined' && process.exit) process.exit(1);
      throw new Error(fail + ' tests failed');
    }
    if (typeof process !== 'undefined' && process.exit) process.exit(0);
    return { pass: pass, fail: fail };
  }
  var __testResult = { pass: 0, fail: 0, done: false };
  var __done = Promise.resolve().then(runAsyncTests).then(function () {
    __testResult = { pass: pass, fail: fail, failures: failures.slice(), done: true };
    if (typeof globalThis !== 'undefined') globalThis.__tlTestResult = __testResult;
    finalReport();
    return __testResult;
  }, function (err) {
    fail++; failures.push('async test crashed: ' + ((err && err.message) || err));
    __testResult = { pass: pass, fail: fail, failures: failures.slice(), done: true };
    if (typeof globalThis !== 'undefined') globalThis.__tlTestResult = __testResult;
    finalReport();
    return __testResult;
  });
  if (typeof globalThis !== 'undefined') {
    globalThis.__tlTestResult = __testResult;
    globalThis.__tlTestDone = __done;
  }
})();
