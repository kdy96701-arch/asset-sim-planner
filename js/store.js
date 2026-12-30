// IndexedDB 저장소. 같은 도메인의 다른 앱과 섞이지 않도록 이름에 앱 고유 접두어를 쓴다.
const DB_NAME = 'asset-sim-planner-db';
const STORE = 'kv';
const KEY = 'state';

let dbPromise;
function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      // 브라우저가 연결을 끊거나 다른 탭이 삭제를 요청하면 다음 호출 때 다시 연다
      db.onclose = () => { dbPromise = undefined; };
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { dbPromise = undefined; throw e; });
  return dbPromise;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const loadState = () => run('readonly', (s) => s.get(KEY));
export const saveState = (state) => run('readwrite', (s) => s.put(state, KEY));
export const clearState = () => run('readwrite', (s) => s.delete(KEY));

// 다른 탭에서 저장하면 알려 준다(기기 안에서만 전달됨)
const channel = 'BroadcastChannel' in globalThis && 'document' in globalThis ? new BroadcastChannel('asset-sim-planner-sync') : null;
export const announce = () => channel?.postMessage('saved');
export const onRemoteChange = (fn) => channel?.addEventListener('message', fn);
