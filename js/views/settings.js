import { fromBackup, toBackup, defaultState } from '../model.js';
import { toCsv } from '../csv.js';
import { todayYm } from '../format.js';
import { activePlan, app, commit, isReal, leaveExample, replaceState, resultOf, scenario } from '../state.js';
import { clearState, announce } from '../store.js';
import { actions, confirmDialog, html, segmented, toast } from '../ui.js';
import { disclaimer } from './common.js';

const stamp = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

async function saveFile(name, content, type) {
  const file = new File([content], name, { type });
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // 아이폰 홈 화면 앱에서는 링크 다운로드가 불안정해 공유 시트로 '파일에 저장'한다
  if (ios && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export async function restoreText(text) {
  let parsed;
  try { parsed = fromBackup(text, todayYm()); } catch (e) { toast(`복원하지 못했습니다. ${e.message}`); return false; }
  const { state, exportedAt } = parsed;
  const when = exportedAt && !Number.isNaN(Date.parse(exportedAt)) ? `${new Date(exportedAt).toLocaleString('ko-KR')}에 만든 ` : '';
  if (app.state.onboarded || app.blocked) {
    const ok = await confirmDialog({
      title: '백업 복원', confirm: '복원', danger: true,
      message: `${when}백업(시나리오 ${state.scenarios.length}개, 실적 ${Object.keys(state.actuals).length}개월)으로 지금 데이터를 모두 바꿉니다. 지금 데이터는 되돌릴 수 없습니다.`,
    });
    if (!ok) return false;
  }
  leaveExample();
  location.hash = '#dashboard';
  await replaceState(state);
  if (!app.saveError) toast('백업을 복원했습니다');
  return true;
}

export function pickBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => { if (input.files[0]) restoreText(await input.files[0].text()); });
  input.click();
}

export const settings = {
  render() {
    const data = app.example ? html`<p class="note">예시를 보는 중에는 내 데이터를 백업하거나 바꿀 수 없습니다. 예시를 끝내면 다시 쓸 수 있습니다.</p>`
      : html`<div class="setting"><div><h3>백업</h3><p class="muted">모든 시나리오와 실적을 JSON 파일로 저장합니다. 파일은 암호화되지 않으니 안전한 곳에 보관하세요.</p></div><button type="button" class="btn" data-act="backup">백업 저장</button></div>
      <div class="setting"><div><h3>복원</h3><p class="muted">백업 파일로 지금 데이터를 바꿉니다.</p></div><button type="button" class="btn" data-act="restore">파일 선택</button></div>`;
    return html`<section class="card"><h1>설정</h1>
      <div class="setting"><div><h3>화면 모드</h3></div>${segmented({ name: 'theme', value: app.state.prefs.theme, options: { auto: '자동', light: '라이트', dark: '다크' }, label: '화면 모드' })}</div></section>
    <section class="card"><h2>데이터</h2>${data}
      <div class="setting"><div><h3>월별 결과 내보내기</h3><p class="muted">시나리오 ‘${scenario().name}’의 결과를 엑셀에서 열 수 있는 CSV로 저장합니다. ${isReal() ? '물가를 반영한 현재 가치' : '명목 금액'} 기준입니다.</p></div><button type="button" class="btn" data-act="csv">CSV 저장</button></div>
      ${!app.example && html`<div class="setting"><div><h3>전체 초기화</h3><p class="muted">이 기기에 저장된 모든 입력을 지웁니다.</p></div><button type="button" class="btn danger" data-act="reset">전체 초기화</button></div>`}</section>
    ${!app.example && html`<section class="card"><h2>예시</h2><div class="setting"><p class="muted">지어낸 데이터로 기능을 살펴봅니다. 내 데이터는 바뀌지 않습니다.</p><button type="button" class="btn" data-act="example">예시로 둘러보기</button></div></section>`}
    <section class="card"><h2>저장 위치</h2><p class="muted">데이터는 이 브라우저(IndexedDB)에만 있고 외부로 전송되지 않습니다. 브라우저 데이터를 지우면 함께 사라지니 가끔 백업해 두세요. 아이폰은 Safari와 홈 화면 앱의 저장 공간이 서로 다르므로, 옮길 때는 백업과 복원을 쓰세요.</p></section>${disclaimer}`;
  },
  mount(root) {
    actions(root, {
      segment: (el) => commit((s) => { s.prefs.theme = el.dataset.value; }),
      backup: () => saveFile(`자산변화-백업-${stamp()}.json`, toBackup(app.state, new Date().toISOString()), 'application/json'),
      restore: pickBackup,
      csv: () => saveFile(`자산변화-월별-${scenario().name.replace(/[\\/:*?"<>|]/g, '_')}-${stamp()}.csv`, toCsv(resultOf(), activePlan(), { real: isReal() }), 'text/csv'),
      example: () => window.dispatchEvent(new Event('app:example')),
      reset: async () => {
        const ok = await confirmDialog({ title: '전체 초기화', confirm: '모두 지우기', danger: true, message: '모든 시나리오, 입력, 실적을 지웁니다. 되돌릴 수 없으니 필요하면 먼저 백업하세요.' });
        if (!ok) return;
        const theme = app.state.prefs.theme;
        await replaceState({ ...defaultState(todayYm()), prefs: { ...defaultState(todayYm()).prefs, theme } });
        if (theme === 'auto') await clearState().then(announce).catch(() => {});
        toast('모두 지웠습니다');
      },
    });
  },
};
