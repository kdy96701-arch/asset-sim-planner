// 화면 공통 도구: 이스케이프되는 템플릿, 입력 칸, 대화상자, 알림
import { koreanUnit, parseMoney, parseRate, plain } from './format.js';
import { indexToYm, ymToIndex } from './engine.js';

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const ser = (v) => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(ser).join('');
  return String(v).replace(/[&<>"']/g, (c) => ESC[c]);
};
/** 값은 모두 자동 이스케이프된다 */
export const html = (s, ...v) => new Raw(s.reduce((out, part, i) => out + ser(v[i - 1]) + part));

/** root 안에서 selector에 맞는 요소의 이벤트를 위임 처리 */
export function on(root, type, selector, fn) {
  root.addEventListener(type, (e) => {
    const t = e.target.closest?.(selector);
    if (t && root.contains(t)) fn(t, e);
  });
}
/** data-act="이름" 버튼들을 핸들러에 연결 */
export const actions = (root, map) => on(root, 'click', '[data-act]', (el, e) => map[el.dataset.act]?.(el, e));

// ───────── 입력 칸 ─────────
let seq = 0;
const uid = () => `f${++seq}`;
const attrs = (o = {}) => Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== false).map(([k, v]) => html` ${k}="${v}"`);
const SIGN = html`<button type="button" class="sign" data-sign aria-label="플러스/마이너스 바꾸기" title="+/− 바꾸기">±</button>`;

export function textField({ label, value, data, placeholder }) {
  const id = uid();
  return html`<div class="field"><label for="${id}">${label}</label>
    <div class="box"><input id="${id}" type="text" maxlength="60" autocomplete="off" value="${value}" placeholder="${placeholder}"${attrs(data)}></div></div>`;
}
export function moneyField({ label, value, data, negative = false, placeholder = '0', note }) {
  const id = uid();
  return html`<div class="field"><label for="${id}">${label}</label>
    <div class="box">${negative && SIGN}<input id="${id}" type="text" inputmode="numeric" autocomplete="off" data-money="${negative ? 'signed' : ''}"
      value="${value === null || value === undefined ? '' : plain(value)}" placeholder="${placeholder}" aria-describedby="${id}u"${attrs(data)}><span class="suffix">원</span></div>
    <p class="unit" id="${id}u" data-note="${note}">${value ? koreanUnit(value) : note}</p></div>`;
}
export function rateField({ label, value, data, negative = true, suffix = '%', note }) {
  const id = uid();
  return html`<div class="field"><label for="${id}">${label}</label>
    <div class="box">${negative && SIGN}<input id="${id}" type="text" inputmode="decimal" autocomplete="off" data-rate="${negative ? 'signed' : ''}" value="${String(value ?? 0).replace('-', '−')}"${attrs(data)}><span class="suffix">${suffix}</span></div>
    ${note && html`<p class="unit">${note}</p>`}</div>`;
}
export function intField({ label, value, data, min, max, suffix, note }) {
  const id = uid();
  return html`<div class="field"><label for="${id}">${label}</label>
    <div class="box"><input id="${id}" type="text" inputmode="numeric" autocomplete="off" data-int data-min="${min}" data-max="${max}" value="${value}"${attrs(data)}><span class="suffix">${suffix}</span></div>
    ${note && html`<p class="unit" data-help>${note}</p>`}</div>`;
}
export function selectField({ label, value, options, data, disabled }) {
  const id = uid();
  return html`<div class="field"><label for="${id}">${label}</label>
    <div class="box"><select id="${id}"${disabled && html` disabled`}${attrs(data)}>${Object.entries(options).map(([k, v]) => html`<option value="${k}"${k === value && html` selected`}>${v}</option>`)}</select></div></div>`;
}
/** 연·월 선택. type=month를 지원하지 않는 브라우저에서도 똑같이 동작한다. */
export function monthField({ label, value, name, from, to, empty, note }) {
  const id = uid();
  const y = value ? Number(value.slice(0, 4)) : null;
  const lo = Math.min(from, y ?? from);
  const hi = Math.max(to, y ?? to);
  return html`<fieldset class="field" data-month="${name}"><legend>${label}</legend>
    <div class="pair"><div class="box"><select id="${id}" data-y aria-label="${label} 연도">${empty && html`<option value="">${empty}</option>`}
      ${Array.from({ length: hi - lo + 1 }, (_, i) => html`<option value="${lo + i}"${lo + i === y && html` selected`}>${lo + i}년</option>`)}</select></div>
    <div class="box"><select data-m aria-label="${label} 월"${!value && empty && html` disabled`}>${Array.from({ length: 12 }, (_, i) => html`<option value="${i + 1}"${value && Number(value.slice(5)) === i + 1 && html` selected`}>${i + 1}월</option>`)}</select></div></div>
    ${note && html`<p class="unit">${note}</p>`}</fieldset>`;
}
export function readMonth(root, name) {
  const f = root.querySelector(`[data-month="${name}"]`);
  const y = f.querySelector('[data-y]').value;
  return y ? indexToYm(ymToIndex(`${y}-${f.querySelector('[data-m]').value}`)) : null;
}
export const readMoney = (input) => parseMoney(input.value);
export const readRate = (input) => parseRate(input.value) ?? 0;
export function readInt(input) {
  const n = parseInt(input.value.replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? Math.min(Number(input.dataset.max), Math.max(Number(input.dataset.min), n)) : null;
}

export function segmented({ name, value, options, label, act = 'segment' }) {
  return html`<div class="segmented" role="group" aria-label="${label}">${Object.entries(options).map(([k, v]) =>
    html`<button type="button" data-act="${act}" data-name="${name}" data-value="${k}" aria-pressed="${String(k === value)}">${v}</button>`)}</div>`;
}

function formatMoneyInput(input) {
  const digitsRight = input.value.slice(input.selectionStart ?? input.value.length).replace(/\D/g, '').length;
  const neg = input.dataset.money === 'signed' && /^\s*[-−]/.test(input.value);
  const n = parseMoney(input.value.replace(/^\s*[-−]/, ''));
  input.value = n === null ? (neg ? '−' : '') : (neg ? '−' : '') + n.toLocaleString('ko-KR');
  let pos = input.value.length;
  for (let left = digitsRight; left > 0 && pos > 0; pos--) if (/\d/.test(input.value[pos - 1])) left--;
  if (document.activeElement === input) input.setSelectionRange(pos, pos);
  const unit = input.closest('.field')?.querySelector('.unit');
  if (unit) unit.textContent = n ? koreanUnit(neg ? -n : n) : unit.dataset.note;
}

/** 금액 쉼표·한글 단위, 이율·정수 정리, ± 버튼. 화면 핸들러보다 먼저 실행되도록 캡처 단계에서 처리 */
export function installInputFormatting() {
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.matches) return;
    if (t.matches('[data-money]')) formatMoneyInput(t);
    else if (t.matches('[data-rate]')) {
      const clean = t.value.replace(/-/g, '−').replace(',', '.').replace(t.dataset.rate === 'signed' ? /[^\d.−]/g : /[^\d.]/g, '');
      if (clean !== t.value) t.value = clean;
    } else if (t.matches('[data-int]')) {
      const clean = t.value.replace(/\D/g, '').slice(0, 4);
      if (clean !== t.value) t.value = clean;
    }
  }, true);
  document.addEventListener('focusout', (e) => {
    const t = e.target;
    if (t.matches?.('[data-int]')) t.value = readInt(t) ?? t.defaultValue;
    if (t.matches?.('[data-rate]')) t.value = String(readRate(t)).replace('-', '−');
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-sign]');
    if (!b) return;
    const input = b.parentElement.querySelector('input');
    input.value = /^[-−]/.test(input.value) ? input.value.slice(1) : `−${input.value}`;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  document.addEventListener('change', (e) => {
    if (!e.target.matches?.('[data-month] [data-y]')) return;
    e.target.closest('[data-month]').querySelector('[data-m]').disabled = !e.target.value;
  }, true);
}

// ───────── 대화상자와 알림 ─────────
export function openDialog({ title, body, footer, mount, onClose }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dialog';
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = String(html`<header><h2>${title}</h2><button type="button" class="icon" data-close aria-label="닫기">✕</button></header>
    <div class="dialog-body" tabindex="-1">${body}</div>${footer && html`<footer>${footer}</footer>`}`);
  // close 이벤트는 늦게 올 수 있으므로 버튼으로 닫을 때는 바로 정리한다(Esc는 이벤트로 처리)
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    dlg.close();
    dlg.remove();
    onClose?.();
  };
  on(dlg, 'click', '[data-close]', close);
  dlg.addEventListener('close', close);
  document.body.append(dlg);
  mount?.(dlg, close);
  dlg.showModal();
  dlg.querySelector('.dialog-body').focus({ preventScroll: true });
  return dlg;
}

export function confirmDialog({ title, message, confirm, danger = false }) {
  return new Promise((resolve) => {
    let ok = false;
    openDialog({
      title, body: html`<p>${message}</p>`, onClose: () => resolve(ok),
      footer: html`<button type="button" class="btn" data-close>취소</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-ok>${confirm}</button>`,
      mount: (dlg, close) => on(dlg, 'click', '[data-ok]', () => { ok = true; close(); }),
    });
  });
}

let toastTimer;
export function toast(message, { action, onAction, sticky = false } = {}) {
  const box = document.getElementById('toast');
  clearTimeout(toastTimer);
  box.innerHTML = String(html`<span>${message}</span>${action && html`<button type="button">${action}</button>`}<button type="button" class="x" aria-label="알림 닫기">✕</button>`);
  const hide = () => { box.replaceChildren(); };
  box.querySelector('.x').addEventListener('click', hide);
  if (action) box.querySelector('button').addEventListener('click', () => { hide(); onAction(); });
  if (!sticky) toastTimer = setTimeout(hide, action ? 10000 : 3500);
}
