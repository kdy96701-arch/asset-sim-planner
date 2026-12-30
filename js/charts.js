// Chart.js(전역 Chart)를 앱 스타일에 맞춰 쓰는 얇은 래퍼
import { axis, compact } from './format.js';

const live = new Set();
export function destroyCharts() {
  for (const c of live) c.destroy();
  live.clear();
}
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const SERIES = ['--s1', '--s2', '--s3', '--s4'];

function baseOptions(stacked) {
  const ink = css('--ink');
  const ink2 = css('--ink-2');
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 4 } },
    scales: {
      x: { stacked, grid: { display: false }, border: { color: css('--axis') }, ticks: { color: ink2, maxRotation: 0, autoSkip: true, autoSkipPadding: 14, font: { size: 12 } } },
      y: {
        stacked, beginAtZero: true, border: { display: false },
        grid: { color: (c) => css(c.tick?.value === 0 ? '--axis' : '--line') },
        ticks: { color: ink2, maxTicksLimit: 6, font: { size: 12 }, callback: (v) => axis(v) },
      },
    },
    plugins: {
      legend: { position: 'bottom', align: 'start', labels: { color: ink2, usePointStyle: true, pointStyle: stacked ? 'rectRounded' : 'line', boxWidth: stacked ? 9 : 22, boxHeight: 9, padding: 14, font: { size: 12.5 } } },
      tooltip: {
        backgroundColor: css('--surface'), titleColor: ink, bodyColor: ink, footerColor: ink, borderColor: css('--axis'), borderWidth: 1,
        padding: 10, usePointStyle: true, boxPadding: 5, bodySpacing: 5,
        callbacks: {
          label: (c) => ` ${c.dataset.label}  ${compact(c.parsed.y)}`,
          labelColor: (c) => { const color = stacked ? c.dataset.backgroundColor : c.dataset.borderColor; return { backgroundColor: color, borderColor: color }; },
        },
      },
    },
  };
}

function create(canvas, config) {
  const { Chart } = globalThis;
  if (!Chart || !canvas) return null;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  const chart = new Chart(canvas, config);
  live.add(chart);
  return chart;
}

/** points: [{ t: 시작부터의 개월 수, label }] - 간격이 실제 시간에 비례한다. series: [{ label, data, color:'--s1', dashed, fill, muted }] */
export function lineChart(canvas, { points, series, legend = series.length > 1 }) {
  const options = baseOptions(false);
  options.plugins.legend.display = legend;
  // 월 단위로 길게 그릴 때는 1월마다 이름표를 둔다
  const januaries = points.filter((p) => p.label.endsWith('.01'));
  const candidates = januaries.length >= 3 ? [points[0], ...januaries.filter((p) => p !== points[0])] : points;
  Object.assign(options.scales.x, {
    type: 'linear', min: points[0].t, max: points.at(-1).t,
    // 1개월짜리 첫해처럼 간격이 좁은 점은 이름표가 겹치므로 건너뛴다
    afterBuildTicks: (scale) => {
      const gap = ((scale.max - scale.min) * 44) / Math.max(1, scale.chart.width - 60);
      let last = -Infinity;
      scale.ticks = candidates.filter((p) => p.t - last >= gap && (last = p.t) >= 0).map((p) => ({ value: p.t }));
    },
  });
  const labelAt = new Map(points.map((p) => [p.t, p.label]));
  options.scales.x.ticks.callback = (v) => labelAt.get(v);
  options.plugins.tooltip.callbacks.title = (items) => points[items[0]?.dataIndex]?.label;
  return create(canvas, {
    type: 'line',
    data: {
      datasets: series.map((s) => {
        const color = css(s.muted ? '--ink-2' : s.color);
        return {
          label: s.label, data: s.data.map((y, i) => ({ x: points[i].t, y })), borderColor: color, backgroundColor: s.fill ? `${color}1a` : color,
          borderWidth: s.muted ? 1.5 : 2, borderDash: s.dashed ? [6, 4] : [], fill: s.fill ? 'origin' : false,
          pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 2, pointHoverBackgroundColor: color, pointHoverBorderColor: css('--surface'),
          borderJoinStyle: 'round', borderCapStyle: 'round', tension: 0, spanGaps: false,
        };
      }),
    },
    options,
  });
}

export function stackedBars(canvas, { labels, series, footer }) {
  const options = baseOptions(true);
  options.plugins.tooltip.filter = (i) => i.parsed.y !== 0;
  options.plugins.tooltip.callbacks.footer = footer;
  options.plugins.tooltip.footerFont = { weight: '600' };
  return create(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: series.map((s) => ({
        label: s.label, data: s.data, backgroundColor: css(s.color), hoverBackgroundColor: css(s.color),
        borderColor: css('--surface'), borderWidth: { top: 1, bottom: 1 }, borderSkipped: false,
        maxBarThickness: 24, categoryPercentage: 0.86, barPercentage: 0.9,
      })),
    },
    options,
  });
}
