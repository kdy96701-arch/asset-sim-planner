import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { defaultState, exampleState, fromBackup, normalizeState, toBackup } from '../js/model.js';
import { simulate } from '../js/engine.js';
import { toCsv } from '../js/csv.js';
import { compact, koreanUnit, parseMoney, parseRate, signed } from '../js/format.js';
import { currentVersion, expectedVersion, precacheList } from '../scripts/stamp-sw.mjs';

test('금액 표시와 입력 해석', () => {
  assert.equal(koreanUnit(3500000), '350만 원');
  assert.equal(koreanUnit(123456789), '1억 2,345만 6,789원');
  assert.equal(koreanUnit(1e12), '1조 원');
  assert.equal(koreanUnit(0), '0원');
  assert.equal(compact(-123456789), '−1억 2,346만 원');
  assert.equal(compact(99999999), '1억 원');
  assert.equal(signed(-0.3), '0');
  assert.equal(signed(1500), '+1,500');
  assert.equal(signed(-1500), '−1,500');
  assert.equal(parseMoney('3,500,000'), 3500000);
  assert.equal(parseMoney('−1,000'), -1000);
  assert.equal(parseMoney(''), null);
  assert.equal(parseRate('−2.5'), -2.5);
});

test('백업 → 복원하면 데이터가 완전히 같음', () => {
  for (const state of [exampleState('2027-03'), defaultState('2027-03')]) {
    const back = fromBackup(toBackup(state, '2027-03-01T00:00:00.000Z'), '2030-01');
    assert.deepEqual(back.state, state);
  }
});

test('잘못된 백업은 거부하고, 이상한 값은 안전하게 정리', () => {
  assert.throws(() => fromBackup('{', '2027-01'), /JSON/);
  assert.throws(() => fromBackup('{"a":1}', '2027-01'), /백업 파일이 아닙니다/);
  assert.throws(() => fromBackup(JSON.stringify({ app: 'asset-sim-planner', data: { scenarios: [] } }), '2027-01'), /시나리오/);
  const s = normalizeState({ scenarios: [{ id: '__proto__', plan: {
    startMonth: '2027-13', years: 999, assets: [{ kind: 'invest', amount: 'x', rate: -500 }], transfers: [{ from: 'a', to: 'b' }],
    items: [{ kind: 'income', amount: 1e30, cycle: '??', overrides: { bad: 1, '2027-02': 5 } }],
  } }] }, '2027-01');
  const { plan } = s.scenarios[0];
  assert.notEqual(s.scenarios[0].id, '__proto__');
  assert.equal(plan.startMonth, '2027-01');
  assert.equal(plan.years, 40);
  assert.equal(plan.assets[0].kind, 'cash');
  assert.equal(plan.assets[1].rate, -100);
  assert.deepEqual(plan.items[0].overrides, { '2027-02': 5 });
  assert.equal(plan.transfers.length, 0);
  assert.ok(simulate(plan).months.every((m) => Number.isFinite(m.closing)));
});

test('CSV: 한글용 BOM, 월별 행, 수식 주입 방지', () => {
  const { plan } = exampleState('2027-03').scenarios[0];
  plan.assets[1].name = '=SUM(A1), "x"';
  const csv = toCsv(simulate(plan), plan);
  assert.ok(csv.startsWith('\uFEFF월,구분,기초 순자산'));
  assert.ok(csv.includes('"자산: =SUM(A1), ""x"""'));
  assert.equal(csv.trim().split('\r\n').length, 1 + 15 * 12);
});

test('서비스 워커: 모든 앱 파일을 담고 버전이 최신', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const sw = read('sw.js');
  const list = precacheList(sw);
  for (const dir of ['js', 'js/views', 'css', 'icons', 'vendor']) {
    for (const f of readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((x) => /\.(js|css|png)$/.test(x))) {
      assert.ok(list.includes(`./${dir}/${f}`), `${dir}/${f}이 캐시 목록에 없음`);
    }
  }
  assert.equal(currentVersion(sw), expectedVersion(sw), '`npm run stamp`를 실행해 주세요');
});

test('외부 주소로 나가는 코드가 없음', () => {
  const files = ['index.html', 'sw.js', 'css/style.css', ...['js', 'js/views'].flatMap((d) => readdirSync(new URL(`../${d}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`))];
  for (const f of files) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('http://www.w3.org/2000/svg', '');
    assert.doesNotMatch(text, /https?:\/\/|XMLHttpRequest|sendBeacon|WebSocket/, f);
    assert.doesNotMatch(text, /(?:href|src|register|from)[(=\s]*["']\/(?!\/)/, `${f}: 절대 경로`);
  }
});
