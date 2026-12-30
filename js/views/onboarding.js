import { summarize, simulate } from '../engine.js';
import { compact, todayYm } from '../format.js';
import { defaultPlan, newId } from '../model.js';
import { commit, enterExample } from '../state.js';
import { actions, html, moneyField, on, readMoney } from '../ui.js';
import { pickBackup } from './settings.js';
import { deltaCompact, disclaimer } from './common.js';

const draft = { asset: null, income: null, expense: null };

export function quickPlan({ asset, income, expense }) {
  const plan = defaultPlan(todayYm());
  plan.assets[0].amount = asset ?? 0;
  const base = { cycle: 'monthly', start: null, end: null, months: [], growth: 0, overrides: {} };
  if (income) plan.items.push({ id: newId(), kind: 'income', name: '월 수익', category: '급여', amount: income, ...base });
  if (expense) plan.items.push({ id: newId(), kind: 'expense', name: '월 지출', category: '생활비', amount: expense, ...base });
  return plan;
}

const preview = () => {
  if (Object.values(draft).every((v) => v === null)) return html`<p class="muted">금액을 넣으면 10년 뒤 순자산이 여기에 나타납니다.</p>`;
  const r = simulate(quickPlan(draft));
  const s = summarize(r, r.startMonth);
  return html`<p class="muted">10년 뒤 예상 순자산</p><p class="big">${compact(s.end)}</p><p>매달 ${deltaCompact(s.monthlySaving)}</p>`;
};

export const onboarding = {
  render: () => html`<div class="onboarding">
    <h1>지금 가진 돈과 한 달 흐름만 알려 주세요</h1>
    <p class="muted">세 칸이면 충분합니다. 투자, 대출, 상여금은 나중에 더할 수 있어요.</p>
    <form class="card stack" novalidate>
      ${moneyField({ label: '시작 자산 (현금·예금)', value: draft.asset, data: { 'data-k': 'asset' }, placeholder: '예: 10,000,000' })}
      ${moneyField({ label: '한 달 수익 (세후)', value: draft.income, data: { 'data-k': 'income' }, placeholder: '예: 3,000,000' })}
      ${moneyField({ label: '한 달 지출', value: draft.expense, data: { 'data-k': 'expense' }, placeholder: '예: 2,000,000' })}
      <div class="preview" data-preview aria-live="polite">${preview()}</div>
      <button class="btn primary block">결과 보기</button>
    </form>
    <div class="row center"><button type="button" class="btn quiet" data-act="example">예시로 둘러보기</button><button type="button" class="btn quiet" data-act="restore">백업 파일 불러오기</button></div>
    <p class="disclaimer">입력한 내용은 이 기기의 브라우저에만 저장되고 외부로 전송되지 않습니다.</p>${disclaimer}
  </div>`,
  mount(root) {
    on(root, 'input', '[data-k]', (el) => {
      draft[el.dataset.k] = readMoney(el);
      root.querySelector('[data-preview]').innerHTML = String(preview());
    });
    root.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const plan = quickPlan(draft);
      location.hash = '#dashboard';
      commit((s) => { s.scenarios[0].plan = plan; s.onboarded = true; });
      navigator.storage?.persist?.().catch(() => {});
    });
    actions(root, {
      example: () => { enterExample(); location.hash = '#dashboard'; window.dispatchEvent(new Event('app:render')); },
      restore: () => pickBackup(),
    });
  },
};
