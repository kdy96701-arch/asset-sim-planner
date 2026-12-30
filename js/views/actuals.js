import { addMonths, compareActuals } from '../engine.js';
import { compact, plain, todayYm, ymLabel, ymShort } from '../format.js';
import { activePlan, app, commit, resultOf, scenario } from '../state.js';
import { actions, html, moneyField, on, readMoney, toast } from '../ui.js';
import { delta, disclaimer } from './common.js';

let selected = null;

/** 실적을 넣을 수 있는 달: 계획 시작 월 ~ 이번 달 */
function enterable() {
  const today = todayYm();
  return resultOf(undefined, { real: false }).months.map((m) => m.ym).filter((ym) => ym <= today);
}

const diffCell = (p, goodUp) => (p.diff === null ? html`<td class="muted">–</td>` : html`<td>${delta(p.diff)}${Math.round(p.diff) ? html`<br><small class="muted">${(p.diff > 0) === goodUp ? '계획보다 좋음' : '계획보다 나쁨'}</small>` : ''}</td>`);
const row = (name, p, goodUp) => html`<tr><th scope="row">${name}</th><td>${plain(p.expected)}</td><td>${p.actual === null ? '–' : plain(p.actual)}</td>${diffCell(p, goodUp)}</tr>`;

export const actualsView = {
  render() {
    const plan = activePlan();
    const { actuals } = app.state;
    const months = enterable();
    if (!months.length) return html`<section class="card"><h1>실적</h1><p class="empty">계획이 ${ymLabel(plan.startMonth)}에 시작합니다. 그달부터 실적을 입력할 수 있습니다.</p></section>`;
    const last = addMonths(todayYm(), -1);
    if (!months.includes(selected)) selected = months.includes(last) ? last : months.at(-1);
    const rec = actuals[selected];
    // 원래 계획: 실적을 전혀 반영하지 않은 계산(항상 명목 금액)
    const planned = resultOf(undefined, { actual: false, real: false });
    const exp = planned.months.find((m) => m.ym === selected);
    const hint = (v) => `계획 ${plain(v)}원`;
    const diffs = compareActuals(plan, planned, actuals).reverse();
    const known = new Set([...plan.assets, ...plan.debts].map((x) => x.id));
    const unknown = Object.values(actuals).some((a) => [...Object.keys(a.assets), ...Object.keys(a.debts)].some((id) => !known.has(id)));
    const out = Object.keys(actuals).filter((ym) => !planned.months.some((m) => m.ym === ym));
    const field = (label, value, key, expected, negative) => moneyField({ label, value: value ?? null, data: { 'data-k': key }, placeholder: plain(expected), note: hint(expected), negative });

    return html`<section class="card"><div class="card-head"><div><h1>실적 입력</h1><p class="muted">실제 잔액을 넣으면 다음 달부터 그 잔액으로 다시 예측합니다. 비워 둔 칸은 계획값을 씁니다. 명목 금액으로 입력하세요.</p></div>
        <div class="box inline"><select data-pick aria-label="실적을 입력할 달">${[...months].reverse().map((ym) => html`<option value="${ym}"${ym === selected && html` selected`}>${ymLabel(ym)}${actuals[ym] ? ' (입력됨)' : ''}</option>`)}</select></div></div>
      ${selected === todayYm() && html`<p class="note">이번 달은 아직 끝나지 않았습니다. 월말 잔액이 확정된 뒤 입력하면 정확합니다.</p>`}
      <form class="stack" novalidate><h2>한 달 흐름</h2><div class="grid2">${field('실제 수익', rec?.income, 'income', exp.income)}${field('실제 지출 (대출 상환 제외)', rec?.expense, 'expense', exp.expense)}</div>
        <h2>월말 자산 잔액</h2><div class="grid3">${plan.assets.map((a) => field(a.name, rec?.assets[a.id], `assets|${a.id}`, exp.assets[a.id], a.kind === 'cash'))}</div>
        ${plan.debts.length ? html`<h2>월말 부채 잔액</h2><div class="grid3">${plan.debts.map((d) => field(d.name, rec?.debts[d.id], `debts|${d.id}`, exp.debts[d.id]))}</div>` : ''}
        <div class="row"><button class="btn primary">실적 저장</button>${rec && html`<button type="button" class="btn" data-act="remove">이 달 실적 삭제</button>`}</div></form></section>
    <section class="card flush"><div class="pad"><h2>예상과 실제의 차이</h2><p class="muted">시나리오 ‘${scenario().name}’의 원래 계획과 비교, 명목 금액, 단위 원. 실제 순자산은 모든 잔액을 넣은 달만 표시합니다.</p>
      ${unknown && html`<p class="note">이 시나리오에 없는 자산·부채의 실적은 반영되지 않습니다.</p>`}${out.length ? html`<p class="note">계획 기간 밖의 실적 ${out.length}건(${out.map(ymShort).join(', ')})은 계산에 쓰이지 않습니다.</p>` : ''}</div>
      ${diffs.length ? diffs.map((c, i) => html`<details class="diff"${i === 0 && html` open`}><summary><strong>${ymLabel(c.ym)}</strong><span>${c.net.diff === null ? html`<span class="muted">일부만 입력</span>` : html`순자산 ${delta(c.net.diff)}`}</span></summary>
        <div class="scroll"><table class="compare"><thead><tr><th scope="col">항목</th><th scope="col">예상</th><th scope="col">실제</th><th scope="col">차이</th></tr></thead><tbody>
        ${row('수익', c.income, true)}${row('지출', c.expense, false)}${c.assets.map((a) => row(a.name, a, true))}${c.debts.map((d) => row(d.name, d, false))}${row('순자산', c.net, true)}</tbody></table></div></details>`)
    : html`<p class="empty">아직 입력한 실적이 없습니다.</p>`}</section>${disclaimer}`;
  },
  mount(root, rerender) {
    on(root, 'change', '[data-pick]', (el) => { selected = el.value; rerender(); });
    root.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const old = app.state.actuals[selected];
      // 다른 시나리오에만 있는 자산의 실적은 그대로 둔다
      const next = { income: null, expense: null, assets: { ...old?.assets }, debts: { ...old?.debts } };
      for (const el of root.querySelectorAll('form [data-k]')) {
        const [group, id] = el.dataset.k.split('|');
        const v = readMoney(el);
        if (!id) next[group] = v;
        else if (v === null) delete next[group][id];
        else next[group][id] = v;
      }
      const empty = next.income === null && next.expense === null && !Object.keys(next.assets).length && !Object.keys(next.debts).length;
      if (empty && !old) { toast('입력한 실적이 없습니다. 한 칸 이상 채워 주세요.'); return; }
      commit((st) => { if (empty) delete st.actuals[selected]; else st.actuals[selected] = next; });
      const end = resultOf(undefined, { real: false }).months.at(-1).closing;
      toast(empty ? `${ymLabel(selected)} 실적을 지웠습니다` : `저장했습니다. 다시 예측한 종료 시점 순자산은 ${compact(end)}입니다`);
    });
    actions(root, {
      remove: () => {
        const ym = selected;
        const gone = app.state.actuals[ym];
        commit((st) => { delete st.actuals[ym]; });
        toast(`${ymLabel(ym)} 실적 삭제함`, { action: '삭제 취소', onAction: () => commit((st) => { st.actuals[ym] = gone; }) });
      },
    });
  },
};
