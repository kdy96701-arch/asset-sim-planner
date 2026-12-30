// 앱 아이콘 PNG 생성(의존성 없음). 디자인을 바꿀 때만 실행한다: node scripts/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const BG = [31, 98, 201];
const FG = [255, 255, 255];
const TIP = [255, 196, 92];
// 0~1 좌표의 둥근 막대 [x, 위, 폭, 색]
const BARS = [[0.235, 0.56, 0.13, FG], [0.435, 0.42, 0.13, FG], [0.635, 0.25, 0.13, TIP]];
const BOTTOM = 0.76;

function colorAt(x, y, scale) {
  const u = (x - 0.5) / scale + 0.5;
  const v = (y - 0.5) / scale + 0.5;
  for (const [left, top, w, c] of BARS) {
    const r = 0.035;
    const dx = Math.max(left + r - u, u - (left + w - r), 0);
    const dy = Math.max(top + r - v, v - (BOTTOM - r), 0);
    if (dx * dx + dy * dy <= r * r) return c;
  }
  return BG;
}
function png(size, scale) {
  const S = 4;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let i = 0; i < S * S; i++) {
        const c = colorAt((x + ((i % S) + 0.5) / S) / size, (y + (Math.floor(i / S) + 0.5) / S) / size, scale);
        for (let k = 0; k < 3; k++) acc[k] += c[k];
      }
      for (let k = 0; k < 3; k++) raw[y * (size * 3 + 1) + 1 + x * 3 + k] = Math.round(acc[k] / (S * S));
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const out = (name, size, scale = 1) => writeFileSync(new URL(`../icons/${name}`, import.meta.url), png(size, scale));
out('icon-192.png', 192);
out('icon-512.png', 512);
out('icon-maskable-512.png', 512, 0.82);
out('apple-touch-icon.png', 180);
