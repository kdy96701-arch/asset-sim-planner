import { aggregateYears, findGoal, summarize } from '../engine.js';
import { compact, duration, percent, todayYm, won, ymLabel, ymShort } from '../format.js';
import { ASSET_KINDS } from '../model.js';
import { activePlan, app, commit, isReal, resultOf } from '../state.js';
import { actions, html, moneyField, on, readMoney, segmented } from '../ui.js';
import { lineChart, stackedBars } from '../charts.js';
import { deltaCompact, disclaimer, valueNote } from './common.js';

const KIND_COLORS = { cash: '--s1', invest: '--s2', property: '--s3', other: '--s4' };

function warnings(result) {
  const list = [];
  if (result.cashShortage) {
    list.push(html`<div class="alert" role="alert"><strong>⚠ ${ymLabel(result.cashShortage)}부터 현금이 부족해집니다</strong>
      <p>다른 자산은 자동으로 팔지 않고 현금을 마이너스로 표시합니다. <a href="#table">상세 표에서 확인</a></p></div>`);
  }
  for (const s of result.otherShortages) {
    list.push(html`<div class="alert" role="alert"><strong>⚠ ${ymLabel(s.ym)}에 ‘${s.name}’ 잔액이 마이너스가 됩니다</strong><p>이 자산에서 빠져나가는 이동 금액을 확인해 주세요.</p></div>`);
  }
  return list;
}

function goalText() {
  const { goal } = app.state;
  if (goal === null) return html`<p class="muted">목표 순자산을 넣으면 도달 예상 월을 알려 드립니다.</p>`;
  const g = findGoal(resultOf(), goal, todayYm());
  const basis = isReal() ? html`<p class="muted">목표도 ${valueNote()} 기준으로 비교합니다.</p>` : '';
  if (g.status === 'reached') return html`<p class="big">이미 도달했습니다</p>${basis}`;
  if (g.status === 'expected') return html`<p class="big">${ymLabel(g.ym)}</p><p>앞으로 ${duration(g.monthsLeft)} 뒤 월말에 도달할 것으로 보입니다.</p>${basis}`;
  return html`<p class="big">예측 기간 안에 도달하지 못합니다</p><p>예측이 끝나는 시점에 ${compact(g.shortBy)}이 모자랍니다.</p>${basis}`;
}

const tile = (label, value, sub) => html`<div class="tile"><dt>${label}</dt><dd>${value}</dd><dd class="sub">${sub}</dd></div>`;

export const dashboard = {
  render() {
    const result = resultOf();
    const s = summarize(result, todayYm());
    const gran = app.state.prefs.granularity;
    const hasDebt = result.months.some((m) => m.debtsTotal) || result.initial.debtsTotal;
    return html`${warnings(result)}
    <section class="hero card">
      <div class="now"><p class="label">현재 순자산 <span class="muted">${s.currentYm ? `${ymShort(s.currentYm)} 월말 기준` : '시작 시점'}</span></p>
        <p class="amount">${compact(s.current)}</p>
        <p class="muted">자산 ${compact(s.currentAssets)} · 부채 ${compact(s.currentDebts)}</p></div>
      <dl class="tiles">
        ${tile('1년 후', s.afterYear === null ? '–' : compact(s.afterYear), s.afterYear === null ? '예측 기간 밖' : html`${deltaCompact(s.afterYear - s.current)}`)}
        ${tile(`예측 종료 (${ymShort(s.endYm)})`, compact(s.end), deltaCompact(s.end - s.current))}
        ${tile('월평균 저축액', deltaCompact(s.monthlySaving), `${s.now < result.months.length ? '앞으로' : '마지막'} ${s.savingWindow}개월 평균`)}
        ${tile('저축률', percent(s.savingRate), s.savingRate === null ? '수익이 없음' : '수익 중 남는 비율')}
      </dl>
    </section>
    <section class="card">
      <div class="card-head"><div><h2>순자산 추이</h2><p class="muted">${valueNote()}</p></div>
        ${segmented({ name: 'granularity', value: gran, options: { month: '월', year: '연' }, label: '차트 단위' })}</div>
      <div class="chart"><canvas id="c-net" role="img" aria-label="순자산 추이. 현재 ${compact(s.current)}, 예측 종료 시점 ${compact(s.end)}. 자세한 값은 상세 표에 있습니다."></canvas></div>
    </section>
    <div class="columns">
      <section class="card">
        <div class="card-head"><div><h2>자산 구성 변화</h2><p class="muted">연말 잔액${hasDebt ? ', 부채는 0 아래로 표시' : ''}</p></div></div>
        <div class="chart"><canvas id="c-mix" role="img" aria-label="연도별 자산 구성. 자세한 값은 상세 표에 있습니다."></canvas></div>
      </section>
      <section class="card">
        <h2>목표</h2>
        ${moneyField({ label: '목표 순자산', value: app.state.goal, data: { 'data-goal': '' }, placeholder: '예: 500,000,000' })}
        <div class="goal" data-goal-out aria-live="polite">${goalText()}</div>
      </section>
    </div>
    ${disclaimer}`;
  },
  mount(root) {
    actions(root, { segment: (el) => commit((st) => { st.prefs.granularity = el.dataset.value; }) });
    on(root, 'input', '[data-goal]', (el) => {
      commit((st) => { st.goal = readMoney(el); }, { render: false });
      root.querySelector('[data-goal-out]').innerHTML = String(goalText());
    });

    const result = resultOf();
    const planned = resultOf(undefined, { actual: false });
    const years = aggregateYears(result.months);
    const monthly = app.state.prefs.granularity === 'month';
    const values = (r) => [r.initial.net, ...(monthly ? r.months : aggregateYears(r.months)).map((x) => x.closing)];
    const points = [{ t: 0, label: '시작' }, ...(monthly
      ? result.months.map((m) => ({ t: m.index + 1, label: ymShort(m.ym) }))
      : years.map((y) => ({ t: y.months.at(-1).index + 1, label: String(y.year) })))];
    const series = [{ label: '순자산', data: values(result), color: '--s1', fill: true }];
    if (result.months.some((m) => m.isActual)) {
      series[0].label = '실적 반영 예측';
      series.push({ label: '원래 계획', data: values(planned), muted: true, dashed: true });
    }
    lineChart(root.querySelector('#c-net'), { points, series });

    const { assets } = activePlan();
    const mix = Object.keys(ASSET_KINDS)
      .filter((k) => assets.some((a) => a.kind === k))
      .map((k) => ({
        label: ASSET_KINDS[k], color: KIND_COLORS[k],
        data: years.map((y) => assets.reduce((sum, a) => sum + (a.kind === k ? y.assets[a.id] : 0), 0)),
      }))
      .filter((s) => s.data.some((v) => Math.round(v) !== 0));
    if (years.some((y) => Math.round(y.debtsTotal))) mix.push({ label: '부채', color: '--debt', data: years.map((y) => -y.debtsTotal) });
    stackedBars(root.querySelector('#c-mix'), {
      labels: years.map((y) => String(y.year)), series: mix,
      footer: (items) => (items.length ? `순자산  ${won(years[items[0].dataIndex].closing)}` : ''),
    });
  },
};
