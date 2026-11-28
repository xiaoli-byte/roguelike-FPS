// 守卫：Unity 工程（unity/）和它的导出物（public/assets/unity-levels、unity-gameplay）2026-11-28 已删除
// （用户：「以后unity是要删除的」「不能有任何依赖unity的代码」；删除前的状态在 tag unity-final）。
// 代码、脚本、测试里不许再出现指向它们的路径字面量——注释里提一句出处可以，读写不行。
// 扫入库的文件（git ls-files；没有 git 时退回遍历目录）：工作区里别的会话没提交的旧文件不算。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const CODE = new Set(['.ts', '.mjs', '.js', '.cjs', '.py', '.sh', '.html']);
const SKIP_DIRS = new Set(['node_modules', '_tmp', '__pycache__', '.git']);
const DIRS = ['src', 'scripts', 'tests', 'art/source', 'art/tools', 'art/pipeline'];

function* walk(dir) {
  let names;
  try { names = readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function codeFiles() {
  const git = spawnSync('git', ['ls-files', '-z', '--', ...DIRS, '*.html', 'vite.config.ts', 'package.json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const listed = git.status === 0 && git.stdout
    ? git.stdout.split('\u0000').filter(Boolean)
      .filter((f) => !f.includes('/') || DIRS.some((d) => f.startsWith(d + '/')))
      .map((f) => join(ROOT, f))
    : [...DIRS.flatMap((d) => [...walk(join(ROOT, d))]), ...readdirSync(ROOT).filter((f) => f.endsWith('.html')).map((f) => join(ROOT, f)),
      join(ROOT, 'vite.config.ts'), join(ROOT, 'package.json')];
  return listed.filter((f) => (CODE.has(extname(f)) || f.endsWith('package.json')) && f !== SELF && existsSync(f));
}

/** 引号里以 unity/ 开头（可带 ./、../、public/）的路径、assets/unity-levels|gameplay，以及 pathlib / os.path.join 的 "unity" 段 */
const UNITY_PATH = /(['"`])(?:\.{0,2}\/)*(?:public\/)?(?:unity\/|unity['"`]|assets\/unity-(?:levels|gameplay))|\/ ?f?["']unity[/"']/;
/** 整行注释（//、*、/*、#）不算 */
const COMMENT = /^\s*(\/\/|\*|\/\*|#)/;

test('代码、脚本、测试里没有读写 Unity 工程或导出物的路径', () => {
  const files = codeFiles();
  assert.ok(files.length > 500, `只扫到 ${files.length} 个文件`);
  const hits = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (!COMMENT.test(line) && UNITY_PATH.test(line)) hits.push(`${relative(ROOT, f).replace(/\\/g, '/')}:${i + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('package.json 没有 unity:* 脚本', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.scripts).filter((k) => /unity/i.test(k)), []);
});

test('守卫本身认得出 Unity 路径（防止正则写坏了永远放行）', () => {
  for (const bad of [
    "readFileSync('unity/Assets/Game/Scripts/Audio/GameAudio.cs')",
    "fetch('assets/unity-levels/manifest.json')",
    "join(ROOT, 'public/assets/unity-gameplay/defs.json')",
    'OUT = ROOT / "unity/Assets/Art/VFX"',
    'os.path.join(root, "unity", "Assets")',
  ]) assert.ok(UNITY_PATH.test(bad), bad);
  for (const ok of ["import { UnityLevelLibrary } from './UnityLevelLibrary';", "const key = 'unityFloats';", "levelUrl('1-1')"]) {
    assert.ok(!UNITY_PATH.test(ok), ok);
  }
});
