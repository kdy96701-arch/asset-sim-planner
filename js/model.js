// 저장 데이터의 모양: 기본값, 검증·정규화, 백업, 예시 데이터.
import { addMonths } from './engine.js';

export const APP_ID = 'asset-sim-planner';
export const SCHEMA_VERSION = 1;
export const COMPARE_MAX = 3;

export const ASSET_KINDS = { cash: '현금/예금', invest: '투자', property: '부동산/보증금', other: '기타' };
export const DEBT_METHODS = { annuity: '원리금균등', principal: '원금균등', bullet: '만기일시' };
export const CYCLES = { monthly: '매월', yearly: '매년 특정 월', once: '1회' };
export const CATEGORIES = {
  income: ['급여', '상여금', '사업·부업', '임대', '연금', '기타 수익'],
  expense: ['생활비', '주거·관리비', '식비', '교통', '통신', '보험', '의료', '교육', '여행·여가', '가전·가구', '경조사', '세금', '기타 지출'],
};

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function defaultPlan(startMonth) {
  return {
    startMonth, years: 10, inflation: 2,
    assets: [{ id: 'cash', kind: 'cash', name: '현금·예금', amount: 0, rate: 0 }],
    debts: [], items: [], transfers: [],
  };
}

export function defaultState(startMonth) {
  return {
    schemaVersion: SCHEMA_VERSION,
    onboarded: false,
    activeId: 'base',
    scenarios: [{ id: 'base', name: '기본', plan: defaultPlan(startMonth) }],
    compare: ['base', null, null],
    actuals: {},
    goal: null,
    prefs: { theme: 'auto', valueMode: 'nominal', granularity: 'year' },
  };
}

// ───────── 정규화 ─────────
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const number = (v, fallback, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
const text = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : fallback);
const pick = (v, map, fallback) => (Object.hasOwn(map, v) ? v : fallback);
const ymOr = (v, fallback) => (typeof v === 'string' && YM.test(v) ? v : fallback);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const MONEY = 1e15;
const RATE_LO = -100;
const RATE_HI = 100;
const goodId = (v) => typeof v === 'string' && /^[A-Za-z0-9][\w-]{0,63}$/.test(v) && !(v in Object.prototype);

/** 비었거나 겹치는 id는 새로 만든다 */
function withIds(items, build) {
  const seen = new Set();
  return items.map((raw) => {
    const id = goodId(raw.id) && !seen.has(raw.id) ? raw.id : newId();
    seen.add(id);
    return { id, ...build(raw) };
  });
}

function amountMap(raw, keyOk, lo) {
  const out = {};
  if (isObj(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      if (keyOk(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(v, lo, MONEY);
    }
  }
  return out;
}

function schedule(raw) {
  const cycle = pick(raw.cycle, CYCLES, 'monthly');
  const months = [...new Set((Array.isArray(raw.months) ? raw.months : []).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))];
  return {
    amount: number(raw.amount, 0, 0, MONEY),
    cycle,
    start: ymOr(raw.start, null),
    end: cycle === 'once' ? null : ymOr(raw.end, null),
    months: months.sort((a, b) => a - b),
    growth: number(raw.growth, 0, RATE_LO, RATE_HI),
    overrides: amountMap(raw.overrides, (k) => YM.test(k), 0),
  };
}

export function normalizePlan(raw, fallbackStart) {
  if (!isObj(raw)) throw new Error('계획 데이터가 없습니다.');
  const assets = withIds(list(raw.assets), (a) => {
    const kind = pick(a.kind, ASSET_KINDS, 'other');
    return { kind, name: text(a.name, ASSET_KINDS[kind]), amount: number(a.amount, 0, -MONEY, MONEY), rate: number(a.rate, 0, RATE_LO, RATE_HI) };
  });
  // 수익·지출이 오가는 현금 계좌는 항상 하나 있어야 한다
  if (!assets.some((a) => a.kind === 'cash')) {
    const id = assets.some((a) => a.id === 'cash') ? newId() : 'cash';
    assets.unshift({ id, kind: 'cash', name: '현금·예금', amount: 0, rate: 0 });
  }
  const assetIds = new Set(assets.map((a) => a.id));
  return {
    startMonth: ymOr(raw.startMonth, fallbackStart),
    years: Math.round(number(raw.years, 10, 1, 40)),
    inflation: number(raw.inflation, 2, -20, 50),
    assets,
    debts: withIds(list(raw.debts), (d) => ({
      name: text(d.name, '대출'),
      balance: number(d.balance, 0, 0, MONEY),
      rate: number(d.rate, 0, 0, RATE_HI),
      months: Math.round(number(d.months, 12, 1, 600)),
      method: pick(d.method, DEBT_METHODS, 'annuity'),
    })),
    items: withIds(list(raw.items), (i) => {
      const kind = i.kind === 'income' ? 'income' : 'expense';
      const category = text(i.category, CATEGORIES[kind].at(-1));
      return { kind, name: text(i.name, category), category, ...schedule(i) };
    }),
    transfers: withIds(list(raw.transfers).filter((t) => assetIds.has(t.from) && assetIds.has(t.to) && t.from !== t.to), (t) => ({
      name: text(t.name, '자산 이동'), from: t.from, to: t.to, ...schedule(t),
    })),
  };
}

const optional = (v, lo) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, MONEY) : null);

export function normalizeState(raw, fallbackStart) {
  if (!isObj(raw) || !Array.isArray(raw.scenarios) || !raw.scenarios.length) throw new Error('시나리오 데이터가 없습니다.');
  if (raw.schemaVersion > SCHEMA_VERSION) throw new Error('더 새로운 버전에서 만든 데이터입니다. 앱을 새로고침해 업데이트한 뒤 다시 시도해 주세요.');
  const scenarios = withIds(list(raw.scenarios), (s) => ({ name: text(s.name, '시나리오'), plan: normalizePlan(s.plan, fallbackStart) }));
  if (!scenarios.length) throw new Error('시나리오 데이터가 없습니다.');
  const ids = new Set(scenarios.map((s) => s.id));
  const seen = new Set();
  const compare = Array.from({ length: COMPARE_MAX }, (_, i) => {
    const id = Array.isArray(raw.compare) ? raw.compare[i] : null;
    if (!ids.has(id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  const actuals = {};
  if (isObj(raw.actuals)) {
    for (const ym of Object.keys(raw.actuals).filter((k) => YM.test(k)).sort()) {
      const a = raw.actuals[ym];
      if (!isObj(a)) continue;
      actuals[ym] = {
        income: optional(a.income, 0), expense: optional(a.expense, 0),
        assets: amountMap(a.assets, goodId, -MONEY), debts: amountMap(a.debts, goodId, 0),
      };
    }
  }
  const prefs = isObj(raw.prefs) ? raw.prefs : {};
  return {
    schemaVersion: SCHEMA_VERSION,
    onboarded: raw.onboarded !== false,
    activeId: ids.has(raw.activeId) ? raw.activeId : scenarios[0].id,
    scenarios, compare, actuals,
    goal: optional(raw.goal, 0),
    prefs: {
      theme: ['auto', 'light', 'dark'].includes(prefs.theme) ? prefs.theme : 'auto',
      valueMode: prefs.valueMode === 'real' ? 'real' : 'nominal',
      granularity: prefs.granularity === 'month' ? 'month' : 'year',
    },
  };
}

// ───────── 백업 ─────────
export function toBackup(state, exportedAt) {
  return JSON.stringify({ app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt, data: state }, null, 2);
}

export function fromBackup(json, fallbackStart) {
  let raw;
  try { raw = JSON.parse(json); } catch { throw new Error('JSON 파일이 아니거나 내용이 손상되었습니다.'); }
  if (!isObj(raw) || raw.app !== APP_ID || !isObj(raw.data)) throw new Error('이 앱에서 내보낸 백업 파일이 아닙니다.');
  return { state: normalizeState(raw.data, fallbackStart), exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : null };
}

// ───────── 예시 (모두 지어낸 값) ─────────
export function exampleState(today) {
  const start = addMonths(today, -3);
  const y = Number(start.slice(0, 4));
  const row = (id, kind, name, category, amount, over = {}) =>
    ({ id, kind, name, category, amount, cycle: 'monthly', start: null, end: null, months: [], growth: 0, overrides: {}, ...over });
  const plan = {
    startMonth: start, years: 15, inflation: 2,
    assets: [
      { id: 'cash', kind: 'cash', name: '생활비 통장', amount: 12e6, rate: 1 },
      { id: 'savings', kind: 'cash', name: '정기예금', amount: 20e6, rate: 3 },
      { id: 'fund', kind: 'invest', name: '인덱스 펀드', amount: 15e6, rate: 5 },
      { id: 'deposit', kind: 'property', name: '전세보증금', amount: 150e6, rate: 0 },
      { id: 'car', kind: 'other', name: '자동차', amount: 12e6, rate: -12 },
    ],
    debts: [{ id: 'jeonse', name: '전세자금대출', balance: 60e6, rate: 4, months: 120, method: 'annuity' }],
    items: [
      row('salary', 'income', '급여', '급여', 38e5, { growth: 3 }),
      row('bonus', 'income', '명절 상여금', '상여금', 15e5, { cycle: 'yearly', months: [2, 9] }),
      row('living', 'expense', '생활비', '생활비', 15e5, { growth: 2 }),
      row('housing', 'expense', '관리비·공과금', '주거·관리비', 25e4, { growth: 2 }),
      row('phone', 'expense', '통신비', '통신', 8e4),
      row('carins', 'expense', '자동차 보험료', '보험', 7e5, { cycle: 'yearly', months: [5] }),
      row('trip', 'expense', '여름 여행', '여행·여가', 2e6, { cycle: 'yearly', months: [8], overrides: { [`${y + 2}-08`]: 4e6 } }),
      row('fridge', 'expense', '냉장고 교체', '가전·가구', 18e5, { cycle: 'once', start: addMonths(start, 8) }),
    ],
    transfers: [
      { ...row('t1', '', '펀드 적립', '', 7e5), from: 'cash', to: 'fund' },
      { ...row('t2', '', '예금 추가', '', 3e5), from: 'cash', to: 'savings' },
    ],
  };
  const variant = (id, name, change) => {
    const p = structuredClone(plan);
    change(p);
    return { id, name, plan: p };
  };
  return normalizeState({
    ...defaultState(start),
    onboarded: true,
    scenarios: [
      { id: 'base', name: '기본', plan },
      variant('good', '낙관', (p) => { p.assets[2].rate = 7; p.items[0].growth = 4; }),
      variant('safe', '보수', (p) => { p.assets[2].rate = 2; p.items[0].growth = 1.5; p.items[2].growth = 3; }),
    ],
    compare: ['base', 'good', 'safe'],
    goal: 5e8,
    actuals: {
      [start]: { income: 38e5, expense: 205e4, assets: { cash: 119e5, savings: 2035e4, fund: 159e5, deposit: 150e6, car: 119e5 }, debts: { jeonse: 595e5 } },
      [addMonths(start, 1)]: { income: 385e4, expense: 192e4, assets: { cash: 122e5, savings: 207e5, fund: 1645e4, deposit: 150e6, car: 1175e4 }, debts: { jeonse: 5905e4 } },
    },
  }, start);
}
