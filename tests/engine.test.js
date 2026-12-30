import test from 'node:test';
import assert from 'node:assert/strict';
import {
  simulate, aggregateYears, annuityPayment, toReal, summarize, findGoal,
  itemAmount, compareActuals, addMonths, diffMonths,
} from '../js/engine.js';

const near = (actual, expected, tol = 0.01, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, msg ?? `${actual} ≉ ${expected}`);

const plan = (over = {}) => ({
  startMonth: '2027-01', years: 1, inflation: 0,
  assets: [{ id: 'cash', kind: 'cash', name: '현금', amount: 0, rate: 0 }],
  debts: [], items: [], transfers: [], ...over,
});
const cash = (amount, rate = 0) => ({ id: 'cash', kind: 'cash', name: '현금', amount, rate });
const invest = (amount, rate = 0) => ({ id: 'inv', kind: 'invest', name: '투자', amount, rate });
const item = (kind, amount, over = {}) => ({
  id: `${kind}-${amount}`, kind, name: kind, category: '', amount, cycle: 'monthly',
  start: null, end: null, months: [], growth: 0, overrides: {}, ...over,
});
const loan = (over = {}) => ({ id: 'loan', name: '대출', balance: 1e8, rate: 4, months: 360, method: 'annuity', ...over });

/** 매월 순자산 증감 = 수익 - 지출 - 대출 이자 + 자산 수익, 그리고 월 사이 연결 */
function checkIdentity(result) {
  let prev = result.initial.net;
  for (const m of result.months) {
    near(m.opening, prev, 0.001, `${m.ym} 기초가 전월 기말과 다름`);
    near(m.closing - m.opening, m.income - m.expense - m.interest + m.assetReturn + m.inflationEffect, 0.01, `${m.ym} 증감 식`);
    near(m.closing, m.assetsTotal - m.debtsTotal, 0.01);
    prev = m.closing;
  }
}

test('필수 1: 현금 1,000만 + 월 300만 - 월 200만 → 12개월 후 2,200만', () => {
  const r = simulate(plan({ assets: [cash(1e7)], items: [item('income', 3e6), item('expense', 2e6)] }));
  near(r.months[11].closing, 2.2e7);
  checkIdentity(r);
});

test('필수 2: 투자 1,000만, 연 5% → 12개월 후 1,050만', () => {
  const r = simulate(plan({ assets: [cash(0), invest(1e7, 5)] }));
  near(r.months[11].closing, 1.05e7);
  checkIdentity(r);
});

test('필수 3: 1억, 연 4%, 360개월 원리금균등', () => {
  near(annuityPayment(1e8, 4, 360), 477415, 1);
  const r = simulate(plan({ years: 40, assets: [cash(3e8)], debts: [loan()] }));
  near(r.months[0].interest, 333333, 1);
  for (const m of r.months.slice(0, 360)) near(m.interest + m.principal, 477415.3, 0.1);
  near(r.months[359].debtsTotal, 0);
  assert.equal(r.months[360].interest + r.months[360].principal, 0);
  checkIdentity(r);
});

test('필수 4: 현금 → 투자 이동은 순자산을 바꾸지 않음', () => {
  const transfers = [{ ...item('transfer', 5e5), from: 'cash', to: 'inv' }];
  const base = plan({ assets: [cash(1e7), invest(0)] });
  const r = simulate({ ...base, transfers });
  for (const m of r.months) near(m.closing, 1e7);
  near(r.months[11].assets.inv, 6e6);
  near(r.months[11].expense, 0);
});

test('1회성 이동: 보증금 납입과 자산 매입', () => {
  const r = simulate(plan({
    assets: [cash(5e7), { id: 'dep', kind: 'property', name: '보증금', amount: 0, rate: 0 }],
    transfers: [{ ...item('t', 3e7, { cycle: 'once', start: '2027-04' }), from: 'cash', to: 'dep' }],
  }));
  assert.equal(r.months[2].assets.dep, 0);
  assert.equal(r.months[3].assets.dep, 3e7);
  assert.equal(r.months[11].closing, 5e7);
});

test('연도 경계: 11월에 시작하면 첫해 2개월, 마지막 해 10개월', () => {
  const r = simulate(plan({ startMonth: '2026-11', years: 2, items: [item('income', 1e6)] }));
  const y = aggregateYears(r.months);
  assert.deepEqual(y.map((x) => [x.year, x.monthCount]), [[2026, 2], [2027, 12], [2028, 10]]);
  assert.deepEqual(y.map((x) => x.income), [2e6, 1.2e7, 1e7]);
  assert.equal(y[1].opening, y[0].closing);
  assert.equal(y[1].closing, r.months[13].closing);
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(diffMonths('2026-11', '2027-02'), 3);
});

test('항목 시작/종료 월은 양 끝을 포함', () => {
  const r = simulate(plan({ items: [item('income', 1e6, { start: '2027-03', end: '2027-05' })] }));
  assert.deepEqual(r.months.map((m) => m.income).slice(0, 7), [0, 0, 1e6, 1e6, 1e6, 0, 0]);
});

test('1회성·매년 특정 월 항목', () => {
  const r = simulate(plan({ years: 2, items: [
    item('expense', 9e5, { cycle: 'once', start: '2027-06' }),
    item('income', 2e6, { cycle: 'yearly', months: [1, 7] }),
  ] }));
  assert.deepEqual(r.months.filter((m) => m.expense).map((m) => m.ym), ['2027-06']);
  assert.deepEqual(r.months.filter((m) => m.income).map((m) => m.ym), ['2027-01', '2027-07', '2028-01', '2028-07']);
});

test('연 증가율은 항목 시작 월부터 12개월마다, 특정 달 변경은 그 달만', () => {
  const it = item('income', 1e6, { start: '2027-03', growth: 10, overrides: { '2027-05': 0, '2028-04': 5e6 } });
  const at = (ym) => itemAmount(it, ym, '2027-01');
  near(at('2028-02'), 1e6);
  near(at('2028-03'), 1.1e6);
  near(at('2029-03'), 1.21e6);
  assert.equal(at('2027-05'), 0);
  assert.equal(at('2028-04'), 5e6);
  near(at('2028-05'), 1.1e6);
});

test('이율 0% 대출은 원금만 균등 상환', () => {
  for (const method of ['annuity', 'principal']) {
    const r = simulate(plan({ assets: [cash(2e7)], debts: [loan({ balance: 1.2e7, rate: 0, months: 12, method })] }));
    for (const m of r.months) { near(m.principal, 1e6); assert.equal(m.interest, 0); near(m.closing, 8e6); }
    near(r.months[11].debtsTotal, 0);
  }
});

test('원금균등과 만기일시', () => {
  const eq = simulate(plan({ assets: [cash(2e7)], debts: [loan({ balance: 1.2e7, rate: 12, months: 12, method: 'principal' })] }));
  near(eq.months[0].principal, 1e6);
  near(eq.months[0].interest, 1.2e5);
  near(eq.months[11].interest, 1e4);
  const bullet = simulate(plan({ assets: [cash(2e7)], debts: [loan({ balance: 1.2e7, rate: 12, months: 6, method: 'bullet' })] }));
  assert.deepEqual(bullet.months.slice(0, 7).map((m) => Math.round(m.principal)), [0, 0, 0, 0, 0, 1.2e7, 0]);
  near(bullet.months[5].interest, 1.2e5);
  assert.equal(bullet.months[6].interest, 0);
  checkIdentity(eq); checkIdentity(bullet);
});

test('현금 부족: 투자를 팔지 않고 마이너스로 두며 처음 부족한 달을 알림', () => {
  const r = simulate(plan({ assets: [cash(2.5e6, 5), invest(1e7)], items: [item('expense', 1e6)] }));
  assert.equal(r.cashShortage, '2027-03');
  assert.equal(r.months[11].assets.inv, 1e7);
  assert.ok(r.months[11].cash < -9e6);
  assert.equal(r.months[5].assetReturn, 0, '마이너스 잔액에는 수익이 붙지 않음');
  checkIdentity(r);
  assert.equal(simulate(plan({ assets: [cash(1.2e7)], items: [item('expense', 1e6)] })).cashShortage, null);
});

test('실적 입력 후 재예측: 실제 잔액에서 이어지고 원래 계획은 그대로', () => {
  const p = plan({
    assets: [cash(1e7), invest(1e7, 5)], debts: [loan({ balance: 1.2e7, rate: 6, months: 24 })],
    items: [item('income', 3e6), item('expense', 2e6)],
  });
  const before = simulate(p);
  const actuals = { '2027-02': { income: 3.2e6, expense: 2.5e6, assets: { cash: 9e6, inv: 1.3e7 }, debts: { loan: 1e7 } } };
  const r = simulate(p, actuals);
  assert.equal(r.months[0].closing, before.months[0].closing);
  assert.equal(r.months[1].closing, 9e6 + 1.3e7 - 1e7);
  assert.equal(r.months[1].income, 3.2e6);
  assert.ok(r.months[1].isActual && !r.months[2].isActual);
  near(r.months[2].interest, 1e7 * 0.06 / 12);
  near(r.months[2].assetReturn, 1.3e7 * (1.05 ** (1 / 12) - 1));
  near(r.months[2].cash, 9e6 + 1e6 - r.months[2].interest - r.months[2].principal);
  checkIdentity(r);
  assert.deepEqual(simulate(p), before);

  const [c] = compareActuals(p, before, actuals);
  assert.equal(c.income.diff, 2e5);
  assert.equal(c.expense.diff, 5e5);
  assert.equal(c.net.actual, 1.2e7);
  near(c.net.diff, 1.2e7 - before.months[1].closing);
});

test('실적 일부만 입력: 빈 값은 계획으로 채우고 순자산 비교는 보류', () => {
  const p = plan({ assets: [cash(1e7), invest(1e7)], items: [item('income', 1e6)] });
  const actuals = { '2027-01': { income: null, expense: 4e5, assets: {}, debts: {} } };
  const r = simulate(p, actuals);
  near(r.months[0].cash, 1.06e7);
  assert.equal(r.months[0].adjustment, 0);
  assert.equal(compareActuals(p, simulate(p), actuals)[0].net.actual, null);
  checkIdentity(r);
});

test('복합 계획 40년: 매월 증감 식(명목·물가 반영)과 연간 합계', () => {
  const p = plan({
    startMonth: '2026-08', years: 40,
    assets: [cash(1.5e7, 2), invest(3e7, 6), { id: 'home', kind: 'property', name: '보증금', amount: 1e8, rate: -1 }],
    debts: [loan({ balance: 8e7, months: 240 }), { ...loan({ balance: 1e7, months: 36, method: 'bullet' }), id: 'l2' }],
    items: [
      item('income', 3.5e6, { growth: 3, overrides: { '2027-09': 1e6 } }),
      item('income', 4e6, { cycle: 'yearly', months: [1, 9], growth: 2 }),
      item('expense', 1.9e6, { growth: 2.5 }),
      item('expense', 2e6, { cycle: 'once', start: '2029-05' }),
    ],
    transfers: [{ ...item('t', 5e5, { growth: 5 }), from: 'cash', to: 'inv' }],
  });
  const r = simulate(p, { '2026-10': { income: 3e6, expense: null, assets: { cash: 1.7e7 }, debts: {} } });
  assert.equal(r.months.length, 480);
  checkIdentity(r);
  const real = toReal(r, 2.5);
  checkIdentity(real);
  near(real.months[11].closing, r.months[11].closing / 1.025);
  for (const view of [r, real]) {
    for (const y of aggregateYears(view.months)) {
      near(y.change, y.income - y.expense - y.interest + y.assetReturn + y.inflationEffect, 0.1);
    }
  }
});

test('요약과 목표 도달 월', () => {
  const r = simulate(plan({ years: 2, assets: [cash(1e7)], items: [item('income', 3e6), item('expense', 2e6)] }));
  const s = summarize(r, '2027-01');
  assert.equal(s.current, 1e7);
  assert.equal(s.afterYear, 2.2e7);
  assert.equal(s.end, 3.4e7);
  assert.equal(s.monthlySaving, 1e6);
  near(s.savingRate, 1 / 3, 1e-9);
  assert.equal(summarize(r, '2027-04').current, 1.3e7);
  assert.equal(summarize(r, '2028-06').afterYear, null);
  assert.equal(summarize(r, '2040-01').current, 3.4e7);
  assert.deepEqual(findGoal(r, 1.5e7, '2027-01'), { status: 'expected', ym: '2027-05', monthsLeft: 5 });
  assert.equal(findGoal(r, 1e7, '2027-01').status, 'reached');
  assert.deepEqual(findGoal(r, 5e7, '2027-01'), { status: 'unreachable', shortBy: 1.6e7 });
});
