// 着色器里的值噪声不许用 sin 哈希（fract(sin(dot(p, k)) * 43758.5453)）。
// Windows 上 Chrome 走 ANGLE/D3D，HLSL 编译器会把 dot(i + vec2(1, 0), k) 拆成 dot(i, k) + k.x 重排，
// 相邻两格算同一个角点差一个 ulp、乘 43758 就成了两个数：噪声在格边断开，画面上出硬边方块
// （2026-12-09 发布检查：结界的沙流在天上画出一块块矩形，Intel 核显 + D3D11 实测）。
// 只查「按格点插值」的用法（同一文件里有 i + vec2(1.0, …) 这样取四角的）；逐像素抖动、每粒子取一个随机数没有格边，不管。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src/', import.meta.url));
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(name)) out.push(p);
  }
  return out;
}

const SIN_HASH = /float (\w+)\((?:vec2|vec3|float) \w+\) \{ return fract\(sin\(/g;

test('按格点插值的值噪声不用 sin 哈希（D3D 上格边会断开）', () => {
  const bad = [];
  const files = walk(root);
  assert.ok(files.length > 100, `src 下的 .ts 太少（${files.length}）：路径不对？`);
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(SIN_HASH)) {
      const name = m[1];
      // 这个哈希被拿去取格子的四角（name(i + vec2(1.0 …) / name(i + vec3(… 1.0 …)）
      const corner = new RegExp(`${name}\\(\\s*\\w+\\s*\\+\\s*vec[23]\\(\\s*[01]\\.0`);
      if (corner.test(src)) bad.push(`${file.replace(/^.*[\\/]src[\\/]/, 'src/')} · ${name}`);
    }
  }
  assert.deepEqual(bad, [], `这些值噪声还在用 sin 哈希，换成 Hoskins 的 hash12 / hash13（不用 sin）：\n${bad.join('\n')}`);
});
