import { aggregateYears, findGoal, netSeries, summarize, indexToYm, ymToIndex } from '../engine.js';
import { compact, percent, plain, todayYm, ymShort } from '../format.js';
import { newId } from '../model.js';
import { app, commit, isReal, resultOf, scenario } from '../state.js';
import { actions, html, on, openDialog, rateField, readRate, textField, toast } from '../ui.js';
import { lineChart, SERIES } from '../charts.js';
import { deltaCompact, disclaimer } from './common.js';

const short = (n) => compact(n).replace(/ ?원$/, ''); // 좁은 표에서는 '원'을 뺀다
const compared = () => app.state.compare.map((id, slot) => id && { slot, s: scenario(id), r: resultOf(id) }).filter(Boolean);

function copyDialog(source) {
  const presets = { 기본: 0, 낙관: 2, 보수: -2 };
  openDialog({
    title: '시나리오 복제',
    body: html`<form id="copy-form" class="stack" novalidate><p class="muted">‘${source.name}’의 모든 입력을 복사합니다. 아래 조정은 복사할 때 한 번만 적용되고, 이후 입력 화면에서 자유롭게 바꿀 수 있습니다.</p>
      <div class="row">${Object.keys(presets).map((k) => html`<button type="button" class="btn small" data-preset="${k}">${k}</button>`)}</div>
      ${textField({ label: '이름', value: `${source.name} 복사본`, data: { name: 'title' } })}
      ${rateField({ label: '투자 수익률 조정', value: 0, suffix: '%p', data: { name: 'rate' }, note: '투자 자산의 연 수익률에 더함' })}
      <div class="grid2">${rateField({ label: '수익 금액 조정', value: 0, data: { name: 'income' } })}${rateField({ label: '지출 금액 조정', value: 0, data: { name: 'expense' } })}</div></form>`,
    footer: html`<button type="button" class="btn" data-close>취소</button><button class="btn primary" form="copy-form">복제</button>`,
    mount(dlg, close) {
      const form = dlg.querySelector('form');
      on(dlg, 'click', '[data-preset]', (el) => {
        form.elements.title.value = el.dataset.preset;
        form.elements.rate.value = String(presets[el.dataset.preset]).replace('-', '−');
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const f = form.elements;
        const next = { id: newId(), name: f.title.value.trim() || '시나리오', plan: structuredClone(source.plan) };
        const shift = readRate(f.rate);
        for (const a of next.plan.assets) if (a.kind === 'invest') a.rate = Math.min(100, Math.max(-100, Math.round((a.rate + shift) * 1e6) / 1e6));
        for (const i of next.plan.items) {
          const k = Math.max(0, 1 + readRate(f[i.kind]) / 100);
          if (k === 1) continue;
          i.amount = Math.round(i.amount * k);
          for (const ym of Object.keys(i.overrides)) i.overrides[ym] = Math.round(i.overrides[ym] * k);
        }
        commit((st) => {
          st.scenarios.push(next);
          const free = st.compare.indexOf(null);
          if (free >= 0) st.compare[free] = next.id;
        });
        close();
        toast(`‘${next.name}’ 시나리오를 만들었습니다`);
      });
    },
  });
}

function renameDialog(s) {
  openDialog({
    title: '이름 바꾸기',
    body: html`<form id="name-form" novalidate>${textField({ label: '이름', value: s.name, data: { name: 'title' } })}</form>`,
    footer: html`<button type="button" class="btn" data-close>취소</button><button class="btn primary" form="name-form">저장</button>`,
    mount(dlg, close) {
      dlg.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = e.target.elements.title.value.trim();
        if (name) commit(() => { s.name = name; });
        close();
      });
    },
  });
}

function compareTable(list) {
  const { goal } = app.state;
  const today = todayYm();
  const sums = list.map((x) => summarize(x.r, today));
  const goals = list.map((x) => findGoal(x.r, goal, today));
  const rows = [
    ['1년 후', sums.map((s) => (s.afterYear === null ? '–' : short(s.afterYear)))],
    ['예측 종료 시점', sums.map((s) => html`${short(s.end)}<br><small class="muted">${ymShort(s.endYm)}</small>`)],
    ['월평균 저축액', sums.map((s) => deltaCompact(s.monthlySaving))],
    ['저축률', sums.map((s) => percent(s.savingRate))],
    ['첫 현금 부족', list.map((x) => (x.r.cashShortage ? html`<span class="minus">⚠ ${ymShort(x.r.cashShortage)}</span>` : '없음'))],
    ...(goal === null ? [] : [['목표 도달', goals.map((g) => ({ reached: '이미 도달', unreachable: '기간 내 미도달' }[g.status] ?? ymShort(g.ym)))]]),
  ];
  const byYear = list.map((x) => new Map(aggregateYears(x.r.months).map((y) => [y.year, y])));
  const years = [...new Set(byYear.flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
  return html`<div class="scroll" tabindex="0" role="region" aria-label="시나리오 비교 표"><table class="compare"><thead><tr><th scope="col">항목</th>${list.map((x) => html`<th scope="col"><i class="key k${x.slot + 1}"></i>${x.s.name}</th>`)}</tr></thead>
    <tbody>${rows.map(([h, v]) => html`<tr><th scope="row">${h}</th>${v.map((c) => html`<td>${c}</td>`)}</tr>`)}
    <tr class="split"><th scope="col" colspan="${list.length + 1}">연말 순자산 (원)</th></tr>
    ${years.map((y) => html`<tr><th scope="row">${y}</th>${byYear.map((m) => html`<td>${m.has(y) ? plain(m.get(y).closing) : '–'}</td>`)}</tr>`)}</tbody></table></div>`;
}

export const scenariosView = {
  render() {
    const { scenarios, activeId, compare } = app.state;
    const list = compared();
    const full = !compare.includes(null);
    return html`<section class="card"><div class="card-head"><div><h1>시나리오</h1><p class="muted">계획을 복제해 가정을 바꿔 보세요. 비교는 최대 3개까지 고를 수 있습니다.</p></div><button type="button" class="btn primary" data-act="copy" data-id="${activeId}">현재 계획 복제</button></div>
      <ul class="items">${scenarios.map((s) => html`<li class="item scenario"><label class="check"><input type="checkbox" data-compare="${s.id}"${compare.includes(s.id) && html` checked`}${!compare.includes(s.id) && full && html` disabled`}><span>비교</span></label>
        <div class="item-text grow"><strong>${s.name}</strong>${s.id === activeId ? html`<span class="chip">사용 중</span>` : ''}</div>
        <div class="item-tools">${s.id !== activeId && html`<button type="button" class="btn small" data-act="use" data-id="${s.id}">사용</button>`}
          <button type="button" class="btn small" data-act="rename" data-id="${s.id}" aria-label="${s.name} 이름 바꾸기">이름</button><button type="button" class="btn small" data-act="copy" data-id="${s.id}" aria-label="${s.name} 복제">복제</button>
          ${scenarios.length > 1 && html`<button type="button" class="btn small" data-act="remove" data-id="${s.id}" aria-label="${s.name} 삭제">삭제</button>`}</div></li>`)}</ul></section>
    ${list.length ? html`<section class="card"><h2>순자산 비교</h2><p class="muted">${isReal() ? '각 시나리오 시작 월의 가치' : '명목 금액'}</p><div class="chart"><canvas id="c-cmp" role="img" aria-label="시나리오별 순자산 비교. 값은 아래 표에 있습니다."></canvas></div></section>
    <section class="card flush"><h2 class="pad">비교 표</h2>${compareTable(list)}</section>` : html`<p class="empty">비교할 시나리오를 하나 이상 선택해 주세요.</p>`}${disclaimer}`;
  },
  mount(root) {
    const list = compared();
    if (list.length) {
      // 시작 월과 기간이 달라도 같은 달끼리 겹치도록 전체 기간에 맞춘다. 각 점은 월초(=전월 말) 잔액
      const from = Math.min(...list.map((x) => ymToIndex(x.r.startMonth)));
      const to = Math.max(...list.map((x) => ymToIndex(x.r.startMonth) + x.r.months.length));
      const points = Array.from({ length: to - from + 1 }, (_, i) => ({ t: i, label: i === 0 ? '시작' : ymShort(indexToYm(from + i - 1)) }));
      lineChart(root.querySelector('#c-cmp'), {
        points,
        series: list.map(({ s, r, slot }) => {
          const data = Array(points.length).fill(null);
          netSeries(r).forEach((v, i) => { data[ymToIndex(r.startMonth) - from + i] = v; });
          return { label: s.name, data, color: SERIES[slot] };
        }),
        legend: true,
      });
    }
    on(root, 'change', '[data-compare]', (el) => commit((st) => {
      const id = el.dataset.compare;
      const at = st.compare.indexOf(id);
      if (at >= 0) st.compare[at] = null;
      else st.compare[st.compare.indexOf(null)] = id;
    }));
    actions(root, {
      copy: (el) => copyDialog(scenario(el.dataset.id)),
      rename: (el) => renameDialog(scenario(el.dataset.id)),
      use: (el) => commit((st) => { st.activeId = el.dataset.id; }),
      remove: (el) => {
        const { id } = el.dataset;
        const before = { at: app.state.scenarios.findIndex((s) => s.id === id), s: scenario(id), slot: app.state.compare.indexOf(id), active: app.state.activeId === id };
        commit((st) => {
          st.scenarios.splice(before.at, 1);
          if (before.slot >= 0) st.compare[before.slot] = null;
          if (before.active) st.activeId = st.scenarios[0].id;
        });
        toast(`‘${before.s.name}’ 삭제함`, { action: '삭제 취소', onAction: () => commit((st) => {
          st.scenarios.splice(before.at, 0, before.s);
          if (before.slot >= 0 && !st.compare[before.slot]) st.compare[before.slot] = id;
          if (before.active) st.activeId = id;
        }) });
      },
    });
  },
};
