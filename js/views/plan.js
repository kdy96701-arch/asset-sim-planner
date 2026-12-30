import { annuityPayment, debtStep, itemAmount, occursIn, primaryCashId, summarize } from '../engine.js';
import { compact, koreanUnit, plain, todayYm, won } from '../format.js';
import { ASSET_KINDS, CATEGORIES, CYCLES, DEBT_METHODS, newId } from '../model.js';
import { activePlan, commit, resultOf, scenario } from '../state.js';
import {
  actions, html, intField, moneyField, monthField, on, openDialog, rateField, readInt, readMoney, readMonth, readRate,
  segmented, selectField, textField, toast,
} from '../ui.js';
import { delta, deltaCompact, disclaimer, scheduleText } from './common.js';

const TABS = { items: '수익·지출', balances: '자산·부채', transfers: '이동', basics: '기본 설정' };
const yearRange = (plan) => { const y = Number(plan.startMonth.slice(0, 4)); return { from: y - 10, to: y + 45 }; };
const planMonths = () => resultOf(undefined, { actual: false, real: false }).months;

function strip() {
  const s = summarize(resultOf(), todayYm());
  return html`<span>월평균 저축 <strong>${deltaCompact(s.monthlySaving)}</strong></span><span>예측 종료 시점 <strong>${compact(s.end)}</strong></span>
    ${resultOf().cashShortage && html`<span class="minus">⚠ 현금 부족 예상</span>`}`;
}

// ───────── 수익·지출 / 이동 목록 ─────────
const yearAverage = (list, plan) => {
  const months = planMonths().slice(0, 12);
  return months.reduce((acc, m) => acc + list.reduce((a, i) => a + itemAmount(i, m.ym, plan.startMonth), 0), 0) / months.length;
};
const never = (i, plan) => !planMonths().some((m) => occursIn(i, m.ym, plan.startMonth));

function flowRow(i, type, plan) {
  const name = (id) => plan.assets.find((a) => a.id === id)?.name;
  const sub = type === 'transfers' ? `${name(i.from)} → ${name(i.to)}` : i.category;
  const amount = type === 'transfers' ? plain(i.amount) : delta(i.kind === 'income' ? i.amount : -i.amount);
  return html`<li class="item"><button type="button" class="item-main" data-act="edit" data-id="${i.id}"><span class="item-text"><strong>${i.name}</strong>
      <span class="muted">${sub} · ${scheduleText(i, plan.startMonth)}</span>${never(i, plan) && html`<span class="chip warn">예측 기간에 발생하지 않음</span>`}</span><span class="item-amount">${amount}</span></button>
    <div class="item-tools"><button type="button" class="btn small" data-act="edit" data-id="${i.id}" aria-label="${i.name} 수정">수정</button><button type="button" class="btn small" data-act="copy" data-id="${i.id}" aria-label="${i.name} 복제">복제</button><button type="button" class="btn small" data-act="remove" data-id="${i.id}" aria-label="${i.name} 삭제">삭제</button></div></li>`;
}

function itemsTab(plan) {
  return ['income', 'expense'].map((kind) => {
    const list = plan.items.filter((i) => i.kind === kind);
    const label = kind === 'income' ? '수익' : '지출';
    return html`<section class="card"><div class="card-head"><div><h2>${label}</h2><p class="muted">첫 12개월 월평균 ${won(yearAverage(list, plan))}</p></div>
      <button type="button" class="btn primary" data-act="add" data-kind="${kind}">${label} 추가</button></div>
      ${list.length ? html`<ul class="items">${list.map((i) => flowRow(i, 'items', plan))}</ul>` : html`<p class="empty">아직 ${label} 항목이 없습니다. ${kind === 'income' ? '급여처럼 매달 들어오는 돈부터 넣어 보세요.' : '생활비처럼 매달 나가는 돈부터 넣어 보세요.'}</p>`}</section>`;
  });
}

function transfersTab(plan) {
  const ready = plan.assets.length > 1;
  return html`<section class="card"><div class="card-head"><div><h2>자산 간 이동</h2><p class="muted">투자 적립, 예금, 자산 매입, 보증금 납입처럼 돈의 자리만 바뀌는 거래입니다. 지출로 계산하지 않습니다.</p></div>
    ${ready && html`<button type="button" class="btn primary" data-act="add">이동 추가</button>`}</div>
    ${!ready ? html`<p class="empty">옮길 곳이 필요합니다. 투자나 예금 같은 자산을 먼저 추가해 주세요.</p><a class="btn" href="#plan/balances">자산 추가하러 가기</a>`
    : plan.transfers.length ? html`<ul class="items">${plan.transfers.map((t) => flowRow(t, 'transfers', plan))}</ul>`
      : html`<p class="empty">아직 이동이 없습니다. 매달 투자하는 금액이나 1회성 매입을 넣어 보세요.</p>`}</section>`;
}

const overrideRow = (ym, amount, range) => html`<div class="override" data-override>${monthField({ label: '달', value: ym, name: 'ov', ...range })}
  ${moneyField({ label: '그 달 금액', value: amount, data: { 'data-ov': '' }, note: '0원이면 그 달은 건너뜀' })}<button type="button" class="btn small" data-del-ov>빼기</button></div>`;

/** 수익·지출·이동 추가/수정 */
function flowDialog(type, item, isNew) {
  const plan = activePlan();
  const range = yearRange(plan);
  const isTransfer = type === 'transfers';
  const draft = structuredClone(item);
  const assetOptions = Object.fromEntries(plan.assets.map((a) => [a.id, a.name]));
  const noun = isTransfer ? '이동' : draft.kind === 'income' ? '수익' : '지출';
  const cat = () => {
    const names = [...CATEGORIES[draft.kind]];
    if (draft.category && !names.includes(draft.category)) names.push(draft.category);
    return Object.fromEntries(names.map((c) => [c, c]));
  };
  const planEnd = planMonths().at(-1).ym;

  openDialog({
    title: `${noun} ${isNew ? '추가' : '수정'}`,
    body: html`<form id="flow-form" class="stack" novalidate>
      ${textField({ label: '이름', value: draft.name, data: { name: 'name' }, placeholder: isTransfer ? '예: 펀드 적립' : draft.kind === 'income' ? '예: 급여' : '예: 자동차 보험료' })}
      ${isTransfer ? html`<div class="grid2">${selectField({ label: '보내는 자산', value: draft.from, options: assetOptions, data: { name: 'from' } })}${selectField({ label: '받는 자산', value: draft.to, options: assetOptions, data: { name: 'to' } })}</div>`
      : selectField({ label: '분류', value: draft.category, options: cat(), data: { name: 'category' } })}
      ${moneyField({ label: '금액', value: isNew && !draft.amount ? null : draft.amount, data: { name: 'amount' } })}
      <div class="field"><span class="label">반복</span>${segmented({ name: 'cycle', value: draft.cycle, options: CYCLES, label: '반복 주기' })}</div>
      <div data-when></div>
      <details ${Object.keys(draft.overrides).length ? html`open` : ''} data-repeat><summary>특정 달만 금액 바꾸기</summary>
        <div data-overrides>${Object.entries(draft.overrides).sort().map(([ym, v]) => overrideRow(ym, v, range))}</div>
        <button type="button" class="btn small" data-add-ov>달 추가</button></details>
      <p class="error" role="alert"></p></form>`,
    footer: html`<button type="button" class="btn" data-close>취소</button><button class="btn primary" form="flow-form">저장</button>`,
    mount(dlg, close) {
      const form = dlg.querySelector('form');
      const when = dlg.querySelector('[data-when]');
      const drawWhen = () => {
        const once = draft.cycle === 'once';
        when.className = 'stack';
        when.innerHTML = String(html`
          ${draft.cycle === 'yearly' && html`<div class="field"><span class="label">발생하는 달</span><div class="months" role="group" aria-label="발생하는 달">${Array.from({ length: 12 }, (_, i) => html`<button type="button" data-mon="${i + 1}" aria-pressed="${String(draft.months.includes(i + 1))}">${i + 1}월</button>`)}</div></div>`}
          ${once ? monthField({ label: '발생 월', value: draft.start || plan.startMonth, name: 'start', ...range })
          : html`<div class="grid2">${monthField({ label: '시작 월', value: draft.start, name: 'start', ...range, empty: '계획 시작부터' })}${monthField({ label: '종료 월 (선택)', value: draft.end, name: 'end', ...range, empty: '계속' })}</div>
            ${rateField({ label: '연 증가율', value: draft.growth, data: { name: 'growth' }, note: '시작 월부터 12개월마다 적용' })}`}`);
        dlg.querySelector('[data-repeat]').hidden = once;
      };
      drawWhen();
      const keepWhen = () => {
        draft.start = readMonth(form, 'start');
        if (draft.cycle !== 'once') { draft.end = readMonth(form, 'end'); draft.growth = readRate(form.elements.growth); }
      };
      actions(dlg, { segment: (el) => {
        keepWhen();
        draft.cycle = el.dataset.value;
        for (const b of el.parentElement.children) b.setAttribute('aria-pressed', String(b === el));
        drawWhen();
      } });
      on(dlg, 'click', '[data-mon]', (el) => {
        const m = Number(el.dataset.mon);
        draft.months = draft.months.includes(m) ? draft.months.filter((x) => x !== m) : [...draft.months, m].sort((a, b) => a - b);
        el.setAttribute('aria-pressed', String(draft.months.includes(m)));
      });
      on(dlg, 'click', '[data-add-ov]', () => {
        const now = todayYm();
        dlg.querySelector('[data-overrides]').insertAdjacentHTML('beforeend', String(overrideRow(now > plan.startMonth && now <= planEnd ? now : plan.startMonth, null, range)));
      });
      on(dlg, 'click', '[data-del-ov]', (el) => el.closest('[data-override]').remove());
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fail = (msg, el) => { const p = form.querySelector('.error'); p.textContent = msg; p.scrollIntoView({ block: 'nearest' }); el?.focus(); };
        keepWhen();
        const f = form.elements;
        draft.amount = readMoney(f.amount);
        if (draft.amount === null) return fail('금액을 입력해 주세요.', f.amount);
        if (isTransfer) {
          draft.from = f.from.value;
          draft.to = f.to.value;
          if (draft.from === draft.to) return fail('보내는 자산과 받는 자산을 다르게 골라 주세요.', f.to);
        } else draft.category = f.category.value;
        draft.name = f.name.value.trim() || (isTransfer ? '자산 이동' : draft.category);
        if (draft.cycle === 'yearly' && !draft.months.length) return fail('발생하는 달을 하나 이상 골라 주세요.');
        if (draft.cycle === 'once') Object.assign(draft, { end: null, overrides: {}, months: [], growth: 0 });
        else {
          if (draft.cycle === 'monthly') draft.months = [];
          if (draft.end && draft.end < (draft.start || plan.startMonth)) return fail('종료 월이 시작 월보다 빠릅니다.');
          draft.overrides = {};
          for (const row of form.querySelectorAll('[data-override]')) {
            const ym = readMonth(row, 'ov');
            const input = row.querySelector('[data-ov]');
            const v = readMoney(input);
            if (v === null) return fail('바꿀 달의 금액을 입력해 주세요. 건너뛰려면 0을 넣으세요.', input);
            if (!occursIn(draft, ym, plan.startMonth)) return fail(`${ym.replace('-', '년 ')}월은 이 항목이 발생하지 않는 달입니다.`, input);
            if (ym in draft.overrides) return fail('같은 달이 두 번 들어 있습니다.', input);
            draft.overrides[ym] = v;
          }
        }
        commit(() => {
          const list = activePlan()[type];
          const at = list.findIndex((x) => x.id === draft.id);
          if (at < 0) list.push(draft); else list[at] = draft;
        });
        close();
        return undefined;
      });
    },
  });
}

// ───────── 자산·부채 ─────────
const debtNote = (d) => {
  if (!d.balance) return '잔액을 넣으면 상환액을 계산합니다.';
  if (d.method === 'annuity') return `매월 상환액 ${won(annuityPayment(d.balance, d.rate, d.months))}`;
  const first = debtStep(d, d.balance, d.months);
  if (d.method === 'principal') return `첫 달 상환액 ${won(first.interest + first.principal)}, 매달 조금씩 줄어듭니다`;
  return `매월 이자 ${won(first.interest)}, ${d.months}개월째에 원금 상환`;
};

function balancesTab(plan) {
  const cashId = primaryCashId(plan);
  return html`<section class="card"><div class="card-head"><div><h2>시작 자산</h2><p class="muted">계획 시작 월 초의 잔액입니다. 연 수익률은 마이너스도 넣을 수 있습니다.</p></div><button type="button" class="btn primary" data-act="add-asset">자산 추가</button></div>
    ${plan.assets.map((a) => html`<div class="entry"><div class="grid4">
      ${textField({ label: '이름', value: a.name, data: { 'data-b': `assets|${a.id}|name` } })}
      ${selectField({ label: '종류', value: a.kind, options: ASSET_KINDS, data: { 'data-b': `assets|${a.id}|kind` }, disabled: a.id === cashId })}
      ${moneyField({ label: '금액', value: a.amount, negative: a.id === cashId, data: { 'data-b': `assets|${a.id}|amount` } })}
      ${rateField({ label: '연 수익률', value: a.rate, data: { 'data-b': `assets|${a.id}|rate` } })}</div>
      ${a.id === cashId ? html`<p class="unit">수익·지출·대출 상환이 이 계좌에서 오갑니다.</p>` : html`<button type="button" class="btn small" data-act="del-asset" data-id="${a.id}" aria-label="${a.name} 삭제">삭제</button>`}</div>`)}
  </section>
  <section class="card"><div class="card-head"><div><h2>부채</h2><p class="muted">상환액은 자동으로 계산해 현금에서 뺍니다. 지출 항목에 또 넣지 마세요.</p></div><button type="button" class="btn primary" data-act="add-debt">부채 추가</button></div>
    ${plan.debts.length ? plan.debts.map((d) => html`<div class="entry"><div class="grid5">
      ${textField({ label: '이름', value: d.name, data: { 'data-b': `debts|${d.id}|name` } })}
      ${moneyField({ label: '잔액', value: d.balance, data: { 'data-b': `debts|${d.id}|balance` } })}
      ${rateField({ label: '연이율', value: d.rate, negative: false, data: { 'data-b': `debts|${d.id}|rate` } })}
      ${intField({ label: '남은 개월 수', value: d.months, min: 1, max: 600, suffix: '개월', data: { 'data-b': `debts|${d.id}|months` } })}
      ${selectField({ label: '상환 방식', value: d.method, options: DEBT_METHODS, data: { 'data-b': `debts|${d.id}|method` } })}</div>
      <div class="row between"><p class="unit" data-debt-note="${d.id}">${debtNote(d)}</p><button type="button" class="btn small" data-act="del-debt" data-id="${d.id}" aria-label="${d.name} 삭제">삭제</button></div></div>`)
    : html`<p class="empty">부채가 없습니다.</p>`}</section>`;
}

function basicsTab(plan) {
  return html`<section class="card"><h2>기본 설정</h2><p class="muted">시나리오 ‘${scenario().name}’에 적용됩니다.</p><div class="grid3">
    ${monthField({ label: '시작 월', value: plan.startMonth, name: 'planStart', from: new Date().getFullYear() - 10, to: new Date().getFullYear() + 10, note: '이 달 초의 잔액에서 계산을 시작' })}
    ${intField({ label: '예측 기간', value: plan.years, min: 1, max: 40, suffix: '년', note: '1~40년', data: { 'data-b': 'plan||years' } })}
    ${rateField({ label: '연 물가상승률', value: plan.inflation, data: { 'data-b': 'plan||inflation' }, note: '현재 가치로 볼 때만 쓰이고, 지출은 자동으로 늘리지 않음' })}</div></section>`;
}

const tabOf = (sub) => (Object.hasOwn(TABS, sub) ? sub : 'items');

export const planView = {
  render(sub) {
    const plan = activePlan();
    const tab = tabOf(sub);
    return html`<nav class="tabs" aria-label="입력 종류">${Object.entries(TABS).map(([k, v]) => html`<a href="#plan/${k}"${k === tab && html` aria-current="page"`}>${v}</a>`)}</nav>
      <div class="strip" data-strip aria-live="polite">${strip()}</div>
      ${{ items: itemsTab, balances: balancesTab, transfers: transfersTab, basics: basicsTab }[tab](plan)}${disclaimer}`;
  },
  mount(root, rerender, sub) {
    const tab = tabOf(sub);
    const refreshStrip = () => { root.querySelector('[data-strip]').innerHTML = String(strip()); };
    // 표 형태의 칸은 입력하는 즉시 저장하고 요약만 갱신한다(커서 유지)
    const bind = (el) => {
      const [group, id, key] = el.dataset.b.split('|');
      const target = () => (group === 'plan' ? activePlan() : activePlan()[group].find((x) => x.id === id));
      let value;
      if ('money' in el.dataset) value = readMoney(el) ?? 0;
      else if ('rate' in el.dataset) value = Math.min(100, Math.max(group === 'debts' ? 0 : key === 'inflation' ? -20 : -100, readRate(el)));
      else if ('int' in el.dataset) { value = readInt(el); if (value === null) return; }
      else value = el.tagName === 'INPUT' ? el.value.trim() || target()[key] : el.value;
      commit(() => { target()[key] = value; }, { render: false });
      refreshStrip();
      if (group === 'debts') root.querySelector(`[data-debt-note="${id}"]`).textContent = debtNote(target());
    };
    on(root, 'input', 'input[data-b]', bind);
    on(root, 'change', 'select[data-b]', bind);
    on(root, 'change', '[data-month="planStart"] select', () => {
      commit(() => { activePlan().startMonth = readMonth(root, 'planStart'); }, { render: false });
      refreshStrip();
    });

    const find = (id) => activePlan()[tab].find((x) => x.id === id);
    const removeWithUndo = (group, id) => {
      const sid = scenario().id;
      const plan = activePlan();
      const at = plan[group].findIndex((x) => x.id === id);
      const gone = plan[group][at];
      const linked = group === 'assets' ? plan.transfers.map((t, i) => [i, t]).filter(([, t]) => t.from === id || t.to === id) : [];
      commit(() => {
        plan[group].splice(at, 1);
        if (linked.length) plan.transfers = plan.transfers.filter((t) => t.from !== id && t.to !== id);
      });
      toast(`‘${gone.name}’ 삭제함${linked.length ? ` (연결된 이동 ${linked.length}건 포함)` : ''}`, {
        action: '삭제 취소',
        onAction: () => {
          const p = scenario(sid)?.plan;
          if (!p) return;
          commit(() => {
            p[group].splice(at, 0, gone);
            for (const [i, t] of linked) p.transfers.splice(i, 0, t);
          });
        },
      });
    };
    const blank = { amount: 0, cycle: 'monthly', start: null, end: null, months: [], growth: 0, overrides: {} };
    actions(root, {
      add: (el) => {
        const plan = activePlan();
        if (tab === 'transfers') {
          const from = primaryCashId(plan);
          flowDialog(tab, { id: newId(), name: '', from, to: plan.assets.find((a) => a.id !== from).id, ...structuredClone(blank) }, true);
        } else {
          const { kind } = el.dataset;
          flowDialog(tab, { id: newId(), kind, name: '', category: CATEGORIES[kind][0], ...structuredClone(blank) }, true);
        }
      },
      edit: (el) => flowDialog(tab, find(el.dataset.id), false),
      copy: (el) => {
        const src = find(el.dataset.id);
        const next = { ...structuredClone(src), id: newId(), name: `${src.name} 복사본`.slice(0, 60) };
        commit(() => { const list = activePlan()[tab]; list.splice(list.indexOf(src) + 1, 0, next); });
        flowDialog(tab, next, false);
      },
      remove: (el) => removeWithUndo(tab, el.dataset.id),
      'add-asset': () => commit(() => {
        const list = activePlan().assets;
        const kind = list.some((a) => a.kind === 'invest') ? 'other' : 'invest';
        list.push({ id: newId(), kind, name: kind === 'invest' ? '투자' : '새 자산', amount: 0, rate: 0 });
      }),
      'add-debt': () => commit(() => { activePlan().debts.push({ id: newId(), name: '대출', balance: 0, rate: 4, months: 120, method: 'annuity' }); }),
      'del-asset': (el) => removeWithUndo('assets', el.dataset.id),
      'del-debt': (el) => removeWithUndo('debts', el.dataset.id),
    });
  },
};
