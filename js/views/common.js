import { html } from '../ui.js';
import { signed, signedCompact, ymShort } from '../format.js';
import { activePlan, isReal } from '../state.js';
import { CYCLES } from '../model.js';

const tone = (n) => (Math.round(n) > 0 ? 'plus' : Math.round(n) < 0 ? 'minus' : '');
/** 증감: 색 + 기호 */
export const delta = (n) => html`<span class="${tone(n)}">${signed(n)}</span>`;
export const deltaCompact = (n) => html`<span class="${tone(n)}">${signedCompact(n)}</span>`;
export const valueNote = () => (isReal() ? `${ymShort(activePlan().startMonth)} 가치` : '명목 금액');
export const disclaimer = html`<p class="disclaimer">입력한 가정에 따른 추정치이며 실제 결과와 다를 수 있음</p>`;

export function scheduleText(item, planStart) {
  const once = item.cycle === 'once';
  const parts = [once ? `1회 · ${ymShort(item.start || planStart)}` : item.cycle === 'yearly' ? `매년 ${item.months.join('·')}월` : CYCLES.monthly];
  if (!once && (item.start || item.end)) parts.push(`${item.start ? ymShort(item.start) : '시작'}~${item.end ? ymShort(item.end) : ''}`);
  if (item.growth && !once) parts.push(`연 ${String(item.growth).replace('-', '−')}%`);
  const n = Object.keys(item.overrides).length;
  if (n) parts.push(`특정 달 변경 ${n}건`);
  return parts.join(' · ');
}
