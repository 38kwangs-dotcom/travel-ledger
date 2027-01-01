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
  eq(TL.TRIP_PRESETS.map(function (p) { return p.label + '(' + p.currency + ')'; }).join(' · '),
    '제주(KRW) · 푸꾸옥(VND) · 다낭/나트랑(VND) · 도쿄/오사카(JPY) · 방콕/푸켓(THB) · 타이베이(TWD) · 싱가포르(SGD) · 홍콩(HKD) · 유럽(EUR) · 미국/괌(USD) · 오클랜드(NZD) · 시드니/멜버른(AUD)',
    'trip preset labels and currencies');
  TL.TRIP_PRESETS.forEach(function (p) {
    ok(TL.isKnownCurrency(p.currency), 'preset currency known: ' + p.key);
    ok(p.currency === 'KRW' || !!(TL.CURRENCIES[p.currency] && TL.CURRENCIES[p.currency].preset), 'preset has reference rate: ' + p.key);
  });
  var firstKeys = {};
  var dupKey = false;
  TL.TRIP_PRESETS.forEach(function (p) { if (firstKeys[p.key]) dupKey = true; firstKeys[p.key] = true; });
  eq(dupKey, false, 'trip preset keys unique');
  ok(TL.tripPreset('phuquoc') && TL.tripPreset('phuquoc').currency === 'VND', 'tripPreset lookup');
  eq(TL.tripPreset('nope'), null, 'tripPreset unknown');
  eq(TL.apiRateFor(parsed, TL.tripPreset('japan').currency).krw, 817, 'preset currency gets live rate');
  eq(TL.suggestTripName('phuquoc', '2027-01-03', '2027-01-06'), '푸꾸옥 3박 4일', 'suggestTripName with stay');
  eq(TL.suggestTripName('jeju', '2027-01-03', '2027-01-03'), '제주 당일치기', 'suggestTripName day trip');
  eq(TL.suggestTripName('danang', null, null), '다낭·나트랑', 'suggestTripName without dates');
  eq(TL.suggestTripName('europe', '2027-05-01', '2027-05-15'), '유럽 14박 15일', 'suggestTripName europe');
  eq(TL.suggestTripName('nope', '2027-01-03', '2027-01-06'), '', 'suggestTripName unknown');
  eq(TL.suggestTripName('phuquoc', '2027-01-03', '2027-01-06').length <= 40, true, 'suggested name fits 40 chars');

  /* ---------- 결과 ---------- */
  var out = [];
  if (typeof console !== 'undefined' && console.log) console.log('core.test.js → pass ' + pass + ' / fail ' + fail);
  if (fail) {
    failures.forEach(function (f) { out.push('  ✗ ' + f); });
    if (typeof console !== 'undefined' && console.log) console.log(out.join('\n'));
    if (typeof process !== 'undefined' && process.exit) process.exit(1);
    throw new Error(fail + ' tests failed');
  }
  if (typeof process !== 'undefined' && process.exit) process.exit(0);
})();
