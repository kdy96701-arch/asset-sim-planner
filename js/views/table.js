import { aggregateYears } from '../engine.js';
import { plain, won, ymLabel, ymShort } from '../format.js';
import { activePlan, isReal, resultOf } from '../state.js';
import { actions, html, openDialog, segmented } from '../ui.js';
import { delta, disclaimer, valueNote } from './common.js';

let mode = 'year';
const open = new Set();

const cells = (r) => html`<td>${plain(r.opening)}</td><td>${plain(r.income)}</td><td>${plain(r.expense)}</td><td>${plain(r.interest)}</td><td>${delta(r.assetReturn)}</td>
  ${isReal() && html`<td>${delta(r.inflationEffect)}</td>`}<td>${delta(r.change)}</td><td class="strong">${plain(r.closing)}</td>`;
const badge = (r) => r.isActual && html` <span class="chip">실적</span>`;
const monthRow = (m, child) => html`<tr class="${child ? 'child' : ''}"><th scope="row"><button type="button" class="rowbtn" data-act="month" data-ym="${m.ym}">${ymShort(m.ym)}</button>${badge(m)}</th>${cells(m)}</tr>`;
const yearRow = (y) => {
  const isOpen = open.has(y.year);
  return html`<tr class="year"><th scope="row"><button type="button" class="rowbtn" data-act="year" data-year="${y.year}" aria-expanded="${String(isOpen)}"><span class="caret" aria-hidden="true">▸</span>${y.year}${y.monthCount < 12 && html` <small>${y.monthCount}개월</small>`}</button></th>${cells(y)}</tr>
    ${isOpen && y.months.map((m) => monthRow(m, true))}`;
};

function lines(title, list, sign, note) {
  if (!list.length) return '';
  return html`<h3>${title}${note && html` <small class="muted">${note}</small>`}</h3><ul class="lines">${list.map((x) => html`<li><span>${x.name}${x.from && html` <small class="muted">${x.from} → ${x.to}</small>`}</span>
    ${sign ? delta(x.amount * sign) : html`<span>${plain(x.amount)}</span>`}</li>`)}</ul>`;
}

function monthDialog(ym) {
  const m = resultOf().months.find((x) => x.ym === ym);
  const plan = activePlan();
  const d = m.detail;
  const adjust = Math.round(m.adjustment) ? [{ name: '실적 잔액과 계산값의 차이', amount: m.adjustment }] : [];
  const inflation = isReal() && Math.round(m.inflationEffect) ? [{ name: '물가로 줄어든 구매력', amount: m.inflationEffect }] : [];
  openDialog({
    title: ymLabel(ym),
    body: html`<div class="flow"><div><span class="muted">기초 순자산</span><strong>${won(m.opening)}</strong></div>
      <div><span class="muted">증감액</span><strong>${delta(m.change)}원</strong></div>
      <div><span class="muted">기말 순자산</span><strong>${won(m.closing)}</strong></div></div>
      ${lines('수익', d.income, 1)}${lines('지출', d.expense, -1)}${lines('대출 이자', d.interest, -1)}
      ${lines('자산 수익', [...d.returns, ...adjust], 1)}${lines('물가 영향', inflation, 1)}
      ${lines('원금 상환', d.principal, 0, '순자산은 그대로')}${lines('자산 간 이동', d.transfers, 0, '순자산은 그대로')}
      <h3>월말 잔액</h3><ul class="lines">${plan.assets.map((a) => html`<li><span>${a.name}</span><span class="${m.assets[a.id] < -0.5 ? 'minus' : ''}">${plain(m.assets[a.id])}</span></li>`)}
      ${plan.debts.map((x) => html`<li><span>${x.name} <small class="muted">부채</small></span><span>${plain(m.debts[x.id])}</span></li>`)}</ul>
      <p class="disclaimer">${valueNote()}, 단위 원</p>`,
  });
}

export const table = {
  render() {
    const result = resultOf();
    const head = ['기초 순자산', '수익', '지출', '대출 이자', '자산 수익', ...(isReal() ? ['물가 영향'] : []), '증감액', '기말 순자산'];
    return html`<section class="card flush"><div class="card-head"><div><h1>상세 표</h1><p class="muted">${valueNote()}, 단위 원. ${mode === 'year' ? '연도를 누르면 월별로 펼쳐집니다.' : '달을 누르면 변화 원인을 볼 수 있습니다.'}</p></div>
      ${segmented({ name: 'mode', value: mode, options: { month: '월별', year: '연도별' }, label: '표 단위' })}</div>
      <div class="scroll tall" tabindex="0" role="region" aria-label="자산 변화 표"><table><thead><tr><th scope="col">${mode === 'year' ? '연도' : '월'}</th>${head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead>
      <tbody>${mode === 'year' ? aggregateYears(result.months).map(yearRow) : result.months.map((m) => monthRow(m))}</tbody></table></div></section>${disclaimer}`;
  },
  mount(root, rerender) {
    actions(root, {
      segment: (el) => { mode = el.dataset.value; rerender(); },
      month: (el) => monthDialog(el.dataset.ym),
      year: (el) => {
        const y = Number(el.dataset.year);
        if (!open.delete(y)) open.add(y);
        const box = root.querySelector('.scroll');
        const { scrollLeft, scrollTop } = box;
        rerender();
        const next = document.querySelector('.scroll');
        next.scrollTo(scrollLeft, scrollTop);
        document.querySelector(`[data-year="${y}"]`)?.focus({ preventScroll: true });
      },
    });
  },
};
