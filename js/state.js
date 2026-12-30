// 앱 상태와 계산 결과 캐시. 화면은 commit()으로만 상태를 바꾼다.
import { simulate, toReal } from './engine.js';
import { defaultState, exampleState, normalizeState } from './model.js';
import { announce, loadState, saveState } from './store.js';
import { todayYm } from './format.js';

export const app = { state: null, example: false, saveError: null };
let realState = null; // 예시를 보는 동안 실제 데이터를 그대로 보관
let cache = new Map();
let listener = () => {};
export const onChange = (fn) => { listener = fn; };

export async function initState() {
  try {
    const saved = await loadState();
    app.state = saved ? normalizeState(saved, todayYm()) : defaultState(todayYm());
  } catch (e) {
    // 읽기에 실패한 데이터를 빈 상태로 덮어쓰지 않도록 저장을 막는다
    app.saveError = `저장된 데이터를 읽지 못했습니다. 지금 입력하는 내용은 저장되지 않습니다. (${e?.message ?? e})`;
    app.state = defaultState(todayYm());
    app.blocked = true;
  }
}

export async function reloadFromStore() {
  const saved = await loadState();
  const next = saved ? normalizeState(saved, todayYm()) : defaultState(todayYm());
  if (app.example) realState = next;
  else { app.state = next; cache = new Map(); listener(); }
}

export async function persist() {
  if (app.example || app.blocked) return;
  try {
    await saveState(app.state);
    announce();
    if (app.saveError) { app.saveError = null; listener(); }
  } catch (e) {
    app.saveError = `기기에 저장하지 못했습니다. 설정에서 백업해 주세요. (${e?.message ?? e})`;
    listener();
  }
}

/** 상태 변경 → 자동 저장 → 화면 갱신. 입력 중인 칸을 유지해야 하면 render: false */
export function commit(mutate, { render = true } = {}) {
  mutate(app.state);
  cache = new Map();
  if (render) listener();
  return persist();
}

export function replaceState(next) {
  app.state = next;
  app.blocked = false;
  app.saveError = null;
  cache = new Map();
  listener();
  return persist();
}

export function enterExample() {
  if (app.example) return;
  realState = app.state;
  const example = exampleState(todayYm());
  example.prefs.theme = realState.prefs.theme;
  app.state = example;
  app.example = true;
  cache = new Map();
}
export function leaveExample() {
  if (!app.example) return;
  app.state = realState;
  app.example = false;
  cache = new Map();
}

export const scenario = (id = app.state.activeId) => app.state.scenarios.find((s) => s.id === id);
export const activePlan = () => scenario().plan;
export const isReal = () => app.state.prefs.valueMode === 'real';

/** 시나리오 계산 결과. actual=false면 실적을 뺀 원래 계획 */
export function resultOf(id = app.state.activeId, { actual = true, real = isReal() } = {}) {
  const key = `${id}|${actual}|${real}`;
  if (!cache.has(key)) {
    const { plan } = scenario(id);
    cache.set(key, real ? toReal(resultOf(id, { actual, real: false }), plan.inflation) : simulate(plan, actual ? app.state.actuals : {}));
  }
  return cache.get(key);
}
