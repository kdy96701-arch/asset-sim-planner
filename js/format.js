// 표시용 서식. 반올림은 여기서만 한다.
const MINUS = '−';
const round = (n) => Math.round(n) || 0; // -0 방지

export const comma = (n) => Math.abs(round(n)).toLocaleString('ko-KR');
export const plain = (n) => (round(n) < 0 ? MINUS : '') + comma(n);
export const won = (n) => `${plain(n)}원`;
export function signed(n) {
  const r = round(n);
  return (r > 0 ? '+' : r < 0 ? MINUS : '') + comma(n);
}

/** 3500000 → "350만 원", 123456789 → "1억 2,345만 6,789원" */
export function koreanUnit(n) {
  let rest = Math.abs(round(n));
  if (rest === 0) return '0원';
  const parts = [];
  for (const [unit, size] of [['조', 1e12], ['억', 1e8], ['만', 1e4]]) {
    const q = Math.floor(rest / size);
    if (q) parts.push(q.toLocaleString('ko-KR') + unit);
    rest -= q * size;
  }
  const head = round(n) < 0 ? MINUS : '';
  return head + (rest ? [...parts, `${rest.toLocaleString('ko-KR')}원`].join(' ') : `${parts.join(' ')} 원`);
}

/** 요약용: 1만 원 이상이면 만 원 단위까지 */
export function compact(n) {
  const abs = Math.abs(round(n));
  if (abs < 1e4) return won(n);
  const unit = abs >= 1e12 ? 1e8 : 1e4;
  return koreanUnit(Math.sign(n) * Math.round(abs / unit) * unit);
}
export const signedCompact = (n) => (round(n) > 0 ? '+' : '') + compact(n);

/** 차트 축용 짧은 표기 */
export function axis(n) {
  const abs = Math.abs(n);
  const f = (v, u) => (n < 0 ? MINUS : '') + v.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + u;
  if (abs >= 1e12) return f(abs / 1e12, '조');
  if (abs >= 1e8) return f(abs / 1e8, '억');
  if (abs >= 1e4) return f(abs / 1e4, '만');
  return f(abs, '');
}

export const percent = (ratio) => (ratio === null ? '–' : `${ratio < 0 ? MINUS : ''}${(Math.abs(ratio) * 100).toFixed(1)}%`);
export const ymLabel = (ym) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5))}월`;
export const ymShort = (ym) => `${ym.slice(0, 4)}.${ym.slice(5)}`;
export function duration(months) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y}년`, m && `${m}개월`].filter(Boolean).join(' ') || '0개월';
}
export const todayYm = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function parseMoney(text) {
  const digits = String(text).replace(/[^\d]/g, '').slice(0, 15);
  if (!digits) return null;
  return /^\s*[-−]/.test(text) ? -Number(digits) || 0 : Number(digits);
}
export function parseRate(text) {
  const n = parseFloat(String(text).replace(',', '.').replace('−', '-'));
  return Number.isFinite(n) ? n : null;
}
