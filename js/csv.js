// 월별 결과 CSV. 엑셀에서 한글이 깨지지 않도록 BOM을 붙이고 줄바꿈은 CRLF.
const cell = (v) => {
  if (typeof v === 'number') return String(Math.round(v) || 0);
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // 수식으로 실행되지 않게
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv(result, plan, { real = false } = {}) {
  const head = ['월', '구분', '기초 순자산', '수익', '지출', '대출 이자', '자산 수익', ...(real ? ['물가 영향'] : []),
    '증감액', '기말 순자산', '총자산', '총부채', '원금 상환',
    ...plan.assets.map((a) => `자산: ${a.name}`), ...plan.debts.map((d) => `부채: ${d.name}`)];
  const rows = result.months.map((m) => [m.ym, m.isActual ? '실적' : '예상', m.opening, m.income, m.expense, m.interest, m.assetReturn,
    ...(real ? [m.inflationEffect] : []), m.change, m.closing, m.assetsTotal, m.debtsTotal, m.principal,
    ...plan.assets.map((a) => m.assets[a.id]), ...plan.debts.map((d) => m.debts[d.id])]);
  return '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
