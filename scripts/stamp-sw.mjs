// sw.js의 VERSION을 앱 파일 내용의 해시로 맞춘다.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const swUrl = new URL('sw.js', root);

export function precacheList(source) {
  return [...source.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}
export function currentVersion(source) { return source.match(/const VERSION = '([^']+)'/)[1]; }
export function expectedVersion(source) {
  const hash = createHash('sha256').update(source.replace(/const VERSION = '[^']+'/, '').replaceAll('\r\n', '\n'));
  for (const f of precacheList(source).filter((x) => x !== './').sort()) {
    const buf = readFileSync(new URL(f, root));
    // 줄바꿈 변환(git autocrlf)에 영향받지 않게 텍스트는 LF로 맞춘다
    hash.update(f).update(f.endsWith('.png') ? buf : buf.toString('utf8').replaceAll('\r\n', '\n'));
  }
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = readFileSync(swUrl, 'utf8');
  const version = expectedVersion(source);
  writeFileSync(swUrl, source.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`));
  console.log(`sw.js VERSION = ${version}`);
}
