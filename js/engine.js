// 자산 변화 계산 엔진. 화면·저장소·현재 시각에 의존하지 않는 순수 함수만 둔다.
// 금액은 원, 비율은 퍼센트(5 = 5%), 월은 'YYYY-MM' 문자열. 내부에서는 반올림하지 않는다.

export const MIN_YEARS = 1;
export const MAX_YEARS = 40;

const num = (v) => (Number.isFinite(v) ? v : 0);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sum = (list, pick = (x) => x) => list.reduce((acc, x) => acc + pick(x), 0);

// ───────── 월 계산 ─────────
export function ymToIndex(ym) {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}
export function indexToYm(index) {
  const y = Math.floor(index / 12);
  return `${String(y).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export const addMonths = (ym, n) => indexToYm(ymToIndex(ym) + n);
export const diffMonths = (from, to) => ymToIndex(to) - ymToIndex(from);

// ───────── 이율과 상환액 ─────────
/** 월 수익률 = (1 + 연 수익률)^(1/12) - 1 */
export function monthlyReturnRate(annualPct) {
  return Math.pow(Math.max(0, 1 + num(annualPct) / 100), 1 / 12) - 1;
}

/** 원리금균등 월 상환액 */
export function annuityPayment(balance, annualPct, months) {
  const r = num(annualPct) / 1200;
  if (months <= 0) return balance;
  if (r === 0) return balance / months;
  return (balance * r) / (1 - Math.pow(1 + r, -months));
}

/**
 * 한 달치 상환. 매달 '현재 잔액과 남은 개월'로 다시 구하므로
 * 계획대로면 일정한 상환액이 나오고, 실적 잔액이 들어오면 그 잔액으로 이어서 계산된다.
 */
export function debtStep(debt, balance, monthsLeft) {
  if (balance <= 0) return { interest: 0, principal: 0 };
  const interest = (balance * num(debt.rate)) / 1200;
  const n = Math.max(1, monthsLeft); // 만기가 지났는데 잔액이 있으면 그달에 모두 갚는다
  if (n === 1) return { interest, principal: balance };
  if (debt.method === 'bullet') return { interest, principal: 0 };
  if (debt.method === 'principal') return { interest, principal: balance / n };
  const payment = annuityPayment(balance, debt.rate, n);
  return { interest, principal: Math.min(balance, payment - interest) };
}

// ───────── 반복 항목 ─────────
/** 항목이 해당 월에 발생하는지. start가 비어 있으면 계획 시작 월부터. */
export function occursIn(item, ym, planStart) {
  const start = item.start || planStart;
  if (item.cycle === 'once') return ym === start;
  if (ym < start) return false;
  if (item.end && ym > item.end) return false;
  if (item.cycle === 'yearly') return (item.months || []).includes(Number(ym.slice(5)));
  return true;
}

/** 해당 월 금액. 특정 달 변경 금액이 있으면 증가율 없이 그대로 쓴다. */
export function itemAmount(item, ym, planStart) {
  if (!occursIn(item, ym, planStart)) return 0;
  const override = item.overrides?.[ym];
  if (isNum(override)) return override;
  const elapsedYears = Math.floor(diffMonths(item.start || planStart, ym) / 12);
  return num(item.amount) * Math.pow(1 + num(item.growth) / 100, elapsedYears);
}

/** 수익·지출·상환이 오가는 생활비 계좌 = 첫 번째 현금/예금 */
export function primaryCashId(plan) {
  return (plan.assets.find((a) => a.kind === 'cash') || plan.assets[0])?.id;
}

export function planLength(plan) {
  return Math.min(MAX_YEARS, Math.max(MIN_YEARS, Math.round(num(plan.years)))) * 12;
}

// ───────── 시뮬레이션 ─────────
/**
 * @param plan    계획
 * @param actuals 실적 { 'YYYY-MM': { income, expense, assets:{id:잔액}, debts:{id:잔액} } }
 *                비워 두면 원래 계획 그대로 계산한다.
 */
export function simulate(plan, actuals = {}) {
  const startIndex = ymToIndex(plan.startMonth);
  const length = planLength(plan);
  const cashId = primaryCashId(plan);
  const assetName = Object.fromEntries(plan.assets.map((a) => [a.id, a.name]));

  let assets = Object.fromEntries(plan.assets.map((a) => [a.id, num(a.amount)]));
  let debts = Object.fromEntries(plan.debts.map((d) => [d.id, num(d.balance)]));
  const totalOf = (map) => sum(Object.values(map));

  const initial = {
    ym: plan.startMonth,
    net: totalOf(assets) - totalOf(debts),
    assetsTotal: totalOf(assets),
    debtsTotal: totalOf(debts),
    assets: { ...assets },
    debts: { ...debts },
  };

  const months = [];
  const firstNegative = {};
  let opening = initial.net;

  for (let i = 0; i < length; i++) {
    const ym = indexToYm(startIndex + i);
    const actual = actuals[ym];
    const a = { ...assets };
    const d = { ...debts };

    // 1) 자산별 수익: 월초 잔액 기준. 마이너스 잔액에는 수익을 붙이지 않는다.
    const returns = plan.assets
      .map((asset) => ({
        id: asset.id,
        name: asset.name,
        amount: Math.max(0, assets[asset.id]) * monthlyReturnRate(asset.rate),
      }))
      .filter((x) => x.amount !== 0);
    for (const x of returns) a[x.id] += x.amount;

    // 2) 수익, 3) 지출
    const flow = (kind, label) => {
      if (isNum(actual?.[kind])) return [{ id: `actual-${kind}`, name: label, amount: actual[kind] }];
      return plan.items
        .filter((it) => it.kind === kind)
        .map((it) => ({ id: it.id, name: it.name, category: it.category, amount: itemAmount(it, ym, plan.startMonth) }))
        .filter((x) => x.amount !== 0);
    };
    const incomeList = flow('income', '실제 수익');
    const expenseList = flow('expense', '실제 지출');
    const income = sum(incomeList, (x) => x.amount);
    const expense = sum(expenseList, (x) => x.amount);
    a[cashId] += income;
    a[cashId] -= expense;

    // 4) 부채 상환: 이자는 비용, 원금은 현금과 부채가 함께 감소
    const interestList = [];
    const principalList = [];
    for (const debt of plan.debts) {
      const step = debtStep(debt, debts[debt.id], num(debt.months) - i);
      if (step.interest) interestList.push({ id: debt.id, name: debt.name, amount: step.interest });
      if (step.principal) principalList.push({ id: debt.id, name: debt.name, amount: step.principal });
      a[cashId] -= step.interest + step.principal;
      d[debt.id] -= step.principal;
    }
    const interest = sum(interestList, (x) => x.amount);
    const principal = sum(principalList, (x) => x.amount);

    // 5) 자산 간 이동: 순자산에 영향 없음
    const transferList = [];
    for (const t of plan.transfers) {
      if (!(t.from in a) || !(t.to in a) || t.from === t.to) continue;
      const amount = itemAmount(t, ym, plan.startMonth);
      if (!amount) continue;
      a[t.from] -= amount;
      a[t.to] += amount;
      transferList.push({ id: t.id, name: t.name, from: assetName[t.from], to: assetName[t.to], amount });
    }

    // 6) 실제 잔액이 있으면 월말 잔액을 덮어쓴다 → 다음 달부터 이 잔액으로 이어진다
    let rebased = false;
    for (const id of Object.keys(a)) {
      if (isNum(actual?.assets?.[id])) { a[id] = actual.assets[id]; rebased = true; }
    }
    for (const id of Object.keys(d)) {
      if (isNum(actual?.debts?.[id])) { d[id] = actual.debts[id]; rebased = true; }
    }

    const assetsTotal = totalOf(a);
    const debtsTotal = totalOf(d);
    const closing = assetsTotal - debtsTotal;
    const change = closing - opening;
    const modelReturn = sum(returns, (x) => x.amount);
    // 실제 잔액과 계산값의 차이는 평가손익·미기록 거래이므로 자산 수익에 포함해 증감 식을 유지한다
    const adjustment = rebased ? change - (income - expense - interest + modelReturn) : 0;

    months.push({
      ym, index: i, opening, income, expense, interest, principal,
      assetReturn: modelReturn + adjustment,
      adjustment, inflationEffect: 0, change, closing, assetsTotal, debtsTotal,
      cash: a[cashId],
      assets: a, debts: d,
      isActual: rebased || isNum(actual?.income) || isNum(actual?.expense),
      detail: {
        income: incomeList, expense: expenseList, interest: interestList,
        principal: principalList, returns, transfers: transferList,
      },
    });

    // 부동소수점 오차(1원의 1/1000 미만)는 부족으로 보지 않는다
    for (const id of Object.keys(a)) if (a[id] < -0.001 && !(id in firstNegative)) firstNegative[id] = ym;
    assets = a;
    debts = d;
    opening = closing;
  }

  return {
    startMonth: plan.startMonth,
    cashId,
    initial,
    months,
    cashShortage: firstNegative[cashId] || null,
    otherShortages: Object.entries(firstNegative)
      .filter(([id]) => id !== cashId)
      .map(([id, ym]) => ({ id, name: assetName[id], ym })),
  };
}

// ───────── 연간 집계 ─────────
const FLOW_KEYS = ['income', 'expense', 'interest', 'principal', 'assetReturn', 'adjustment', 'inflationEffect'];

/** 달력 연도별로 묶는다. 흐름은 월 합계, 잔액은 그해 마지막 월말. */
export function aggregateYears(months) {
  const years = [];
  for (const m of months) {
    const year = Number(m.ym.slice(0, 4));
    let y = years.at(-1);
    if (!y || y.year !== year) {
      y = { year, monthCount: 0, opening: m.opening, months: [], isActual: false };
      for (const k of FLOW_KEYS) y[k] = 0;
      years.push(y);
    }
    for (const k of FLOW_KEYS) y[k] += m[k];
    y.monthCount += 1;
    y.months.push(m);
    y.isActual ||= m.isActual;
    Object.assign(y, {
      closing: m.closing, assetsTotal: m.assetsTotal, debtsTotal: m.debtsTotal,
      cash: m.cash, assets: m.assets, debts: m.debts,
    });
    y.change = y.closing - y.opening;
  }
  return years;
}

// ───────── 물가 반영 ─────────
/**
 * 계획 시작 시점의 가치로 환산한다. i번째 달의 흐름과 월말 잔액은 (i+1)/12년치 물가로 나눈다.
 * 월초 잔액의 구매력이 줄어든 만큼은 inflationEffect로 분리하므로
 * 증감 = 수익 - 지출 - 이자 + 자산 수익 + 물가 영향 이 성립한다.
 */
export function toReal(result, inflationPct) {
  const factor = (t) => Math.pow(1 + num(inflationPct) / 100, -t / 12);
  const scaleMap = (map, f) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v * f]));
  let opening = result.initial.net;
  const months = result.months.map((m) => {
    const f = factor(m.index + 1);
    const closing = m.closing * f;
    const row = {
      ...m,
      opening, closing, change: closing - opening,
      inflationEffect: m.opening * f - opening,
      assets: scaleMap(m.assets, f), debts: scaleMap(m.debts, f),
      detail: Object.fromEntries(
        Object.entries(m.detail).map(([k, list]) => [k, list.map((x) => ({ ...x, amount: x.amount * f }))]),
      ),
    };
    for (const k of ['income', 'expense', 'interest', 'principal', 'assetReturn', 'adjustment', 'cash', 'assetsTotal', 'debtsTotal']) {
      row[k] = m[k] * f;
    }
    opening = closing;
    return row;
  });
  return { ...result, months };
}

// ───────── 요약 ─────────
/** 시점별 순자산. [0]은 시작 시점, [n]은 n번째 달 월말 */
export const netSeries = (result) => [result.initial.net, ...result.months.map((m) => m.closing)];

/** 오늘까지 끝난 달의 수(예측 범위로 제한) */
export function elapsedMonths(result, todayYm) {
  return Math.min(result.months.length, Math.max(0, diffMonths(result.startMonth, todayYm)));
}

/** 저축 = 수익 - 지출 - 대출 이자. 원금 상환은 순자산을 줄이지 않으므로 저축에 포함된다. */
export function summarize(result, todayYm) {
  const nets = netSeries(result);
  const now = elapsedMonths(result, todayYm);
  const last = result.months.length;
  let window = result.months.slice(now, now + 12);
  if (!window.length) window = result.months.slice(-12);
  const income = sum(window, (m) => m.income);
  const saving = income - sum(window, (m) => m.expense + m.interest);
  const point = now === 0 ? result.initial : result.months[now - 1];
  return {
    now,
    currentYm: now === 0 ? null : point.ym,
    current: nets[now],
    currentAssets: point.assetsTotal,
    currentDebts: point.debtsTotal,
    afterYear: now + 12 <= last ? nets[now + 12] : null,
    afterYearYm: now + 12 <= last ? result.months[now + 11].ym : null,
    end: nets[last],
    endYm: result.months[last - 1].ym,
    savingWindow: window.length,
    monthlySaving: saving / window.length,
    savingRate: income > 0 ? saving / income : null,
  };
}

/** 목표 순자산에 처음 도달하는 월말 */
export function findGoal(result, goal, todayYm) {
  if (!isNum(goal)) return null;
  const nets = netSeries(result);
  const now = elapsedMonths(result, todayYm);
  if (nets[now] >= goal) return { status: 'reached' };
  for (let t = now + 1; t < nets.length; t++) {
    if (nets[t] >= goal) return { status: 'expected', ym: result.months[t - 1].ym, monthsLeft: t - now };
  }
  return { status: 'unreachable', shortBy: goal - nets.at(-1) };
}

/** 실적과 원래 계획의 비교. 입력하지 않은 값은 null. */
export function compareActuals(plan, planned, actuals) {
  const byYm = Object.fromEntries(planned.months.map((m) => [m.ym, m]));
  const pair = (expected, actual) => ({
    expected,
    actual: isNum(actual) ? actual : null,
    diff: isNum(actual) ? actual - expected : null,
  });
  return Object.keys(actuals).sort().filter((ym) => byYm[ym]).map((ym) => {
    const m = byYm[ym];
    const rec = actuals[ym];
    const assets = plan.assets.map((x) => ({ id: x.id, name: x.name, ...pair(m.assets[x.id], rec.assets?.[x.id]) }));
    const debts = plan.debts.map((x) => ({ id: x.id, name: x.name, ...pair(m.debts[x.id], rec.debts?.[x.id]) }));
    // 모든 잔액을 넣었을 때만 실제 순자산을 확정할 수 있다
    const complete = [...assets, ...debts].every((x) => x.actual !== null);
    const net = complete ? sum(assets, (x) => x.actual) - sum(debts, (x) => x.actual) : null;
    return { ym, income: pair(m.income, rec.income), expense: pair(m.expense, rec.expense), assets, debts, net: pair(m.closing, net) };
  });
}
