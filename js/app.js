// 진입점: 화면 전환, 상단 바, 테마, 서비스 워커 등록
import { app, commit, enterExample, initState, leaveExample, onChange, reloadFromStore } from './state.js';
import { onRemoteChange } from './store.js';
import { actions, html, installInputFormatting, on, segmented, toast } from './ui.js';
import { destroyCharts } from './charts.js';
import { onboarding } from './views/onboarding.js';
import { dashboard } from './views/dashboard.js';
import { table } from './views/table.js';
import { planView } from './views/plan.js';
import { scenariosView } from './views/scenarios.js';
import { actualsView } from './views/actuals.js';
import { settings } from './views/settings.js';

const VIEWS = { dashboard, table, plan: planView, scenarios: scenariosView, actuals: actualsView, settings };
const NAV = { dashboard: '대시보드', table: '상세 표', plan: '입력', scenarios: '시나리오', actuals: '실적' };
const ICONS = {
  dashboard: 'M4 19V11M10 19V5M16 19v-6M21 19H3', table: 'M4 5h16v14H4zM4 10h16M10 10v9', plan: 'M12 5v14M5 12h14',
  scenarios: 'M4 17c5 0 5-10 16-10M4 17c6 0 9 2 16-1', actuals: 'M5 12l5 5L19 7', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};
const icon = (k) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
const root = document.getElementById('app');
let wasOnboarding = false;

const route = () => {
  const [view, sub] = location.hash.slice(1).split('/');
  return { view: Object.hasOwn(VIEWS, view) ? view : 'dashboard', sub };
};

function applyTheme() {
  const { theme } = app.state.prefs;
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  for (const m of document.querySelectorAll('meta[name=theme-color]')) m.content = dark ? '#0f1113' : '#f4f5f7';
}

function render() {
  destroyCharts();
  applyTheme();
  const { state } = app;
  const error = app.saveError && html`<div class="alert" role="alert"><strong>⚠ ${app.saveError}</strong></div>`;
  if (!state.onboarded) {
    root.className = '';
    root.innerHTML = String(html`<main>${error}<div data-view>${onboarding.render()}</div></main>`);
    onboarding.mount(root.querySelector('[data-view]'));
    wasOnboarding = true;
    return;
  }
  const { view, sub } = route();
  const link = (k, label) => html`<a href="#${k}"${k === view && html` aria-current="page"`}>${icon(k)}<span>${label}</span></a>`;
  root.className = 'shell';
  root.innerHTML = String(html`
    <header class="topbar" data-top><div class="picker"><label class="sr" for="scn">시나리오</label><select id="scn" data-scn>${state.scenarios.map((s) => html`<option value="${s.id}"${s.id === state.activeId && html` selected`}>${s.name}</option>`)}</select></div>
      ${segmented({ name: 'valueMode', value: state.prefs.valueMode, options: { nominal: '명목', real: '현재 가치' }, label: '금액 기준', act: 'mode' })}
      <a class="icon gear" href="#settings" aria-label="설정"${view === 'settings' && html` aria-current="page"`}>${icon('settings')}</a></header>
    <nav class="nav" aria-label="주 메뉴"><p class="brand">자산 변화<br>시뮬레이터</p>${Object.entries(NAV).map(([k, v]) => link(k, v))}<div class="only-wide">${link('settings', '설정')}</div></nav>
    <main>${error}${app.example && html`<div class="example-bar" data-top><span><strong>예시를 보는 중</strong> 여기서 바꾼 내용은 저장되지 않습니다.</span><button type="button" class="btn small" data-act="leave">예시 끝내기</button></div>`}
      <div data-view>${VIEWS[view].render(sub)}</div></main>`);
  VIEWS[view].mount(root.querySelector('[data-view]'), render, sub);
  if (wasOnboarding) { wasOnboarding = false; scrollTo(0, 0); }
  for (const top of root.querySelectorAll('[data-top]')) {
    actions(top, {
      mode: (el) => commit((s) => { s.prefs.valueMode = el.dataset.value; }),
      leave: () => { leaveExample(); location.hash = '#dashboard'; render(); },
    });
    on(top, 'change', '[data-scn]', (el) => commit((s) => { s.activeId = el.value; }));
  }
}

/** 다시 그린 뒤에도 키보드 초점을 같은 버튼에 둔다 */
function renderKeepingFocus() {
  const el = document.activeElement;
  const keys = ['act', 'name', 'value', 'id', 'kind', 'compare', 'scn'].filter((k) => el?.dataset && k in el.dataset);
  const selector = keys.map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join('');
  render();
  if (selector && !document.querySelector('dialog[open]')) root.querySelector(selector)?.focus({ preventScroll: true });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloading) { reloading = true; location.reload(); }
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (worker) => toast('새 버전이 준비되었습니다', { action: '업데이트', sticky: true, onAction: () => worker.postMessage('skip-waiting') });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker); });
    });
  }).catch((e) => console.warn('오프라인 기능을 켜지 못했습니다', e));
}

installInputFormatting();
await initState();
onChange(renderKeepingFocus);
let lastView = route().view;
window.addEventListener('hashchange', () => {
  document.querySelector('dialog[open]')?.close();
  render();
  if (route().view !== lastView) scrollTo(0, 0);
  lastView = route().view;
});
window.addEventListener('app:render', render);
window.addEventListener('app:example', () => { enterExample(); location.hash = '#dashboard'; render(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
onRemoteChange(() => { reloadFromStore().catch(() => {}); });
render();
registerServiceWorker();
