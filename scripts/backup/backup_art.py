"""把只在本机、没进 Git 的美术文件拷到别的盘（移动硬盘、网盘同步目录），或者从那里拷回来。

只拷被 .gitignore 忽略的文件；入库的东西 Git 已经管了，不重复拷。目标目录里的路径和仓库里一一对应，
拷回来时原样放回仓库根目录即可。三档内容见 docs/handoff/2026-11-29.md 第 1 节：

  must          必须（约 8 GB）：.env；Tripo / 混元原始模型（02_highpoly、_tripo_inbox）；
                每件资产最新一版的 .blend 和对应 textures_vNNN；tripo_studio 的输入图、四视图、prompt、日志
  recommended   再加建议的（约 1.4 GB）：概念 / 设计 / 参考图、灵宠 rigwork、字体源、docs/art 下忽略的对照截图
  full          再加 .blend 和贴图的旧版本（约 5.8 GB）
  三档都不拷：_tmp、05_review 截图、04_export（发布版已在 public/ 入库）、__pycache__、*.blend1

用法（在仓库根目录跑）：
  python scripts/backup/backup_art.py --dest E:/roguelike-art-backup              # 拷「必须」那档
  python scripts/backup/backup_art.py --dest E:/roguelike-art-backup --level recommended
  python scripts/backup/backup_art.py --dest E:/roguelike-art-backup --dry-run    # 只列清单和大小，不拷
  python scripts/backup/backup_art.py --restore --dest E:/roguelike-art-backup    # 新电脑上从备份拷回仓库

再跑一次只补新增和改过的文件（按大小和修改时间判断），不会删目标里多出来的东西。
注意：备份里默认有 art/pipeline/.env（OpenAI key）；备份目录要往网盘传的话加 --no-env，.env 另外单独保管。
"""
from __future__ import annotations

import argparse
import collections
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = 'BACKUP-MANIFEST.txt'
LEVELS = ('must', 'recommended', 'full')
VERSION = re.compile(r'_v(\d+)')
WORK_DIR = re.compile(r'^(.*/0[3]_(?:work|model))/([^/]+\.blend)$')
TEX_DIR = re.compile(r'^(.*/03_work)/textures_v(\d+)/')
TRIPO_KEEP = ('inputs', 'sheets_raw', 'prompts', 'logs')


def ignored_files() -> list[str]:
    """仓库里被忽略、真实存在的文件（相对路径，正斜杠）。"""
    out = subprocess.run(
        ['git', '-C', str(ROOT), 'ls-files', '-z', '--others', '--ignored', '--exclude-standard',
         'art/source', 'art/pipeline', 'art/fonts', 'docs/art'],
        capture_output=True, check=True).stdout
    return [p.decode('utf-8') for p in out.split(b'\0') if p]


def version_of(name: str) -> int:
    found = VERSION.findall(name)
    return int(found[-1]) if found else 0


def classify(paths: list[str]) -> dict[str, str]:
    """路径 → 档位（must / recommended / full），不拷的不出现在结果里。"""
    # .blend：同一目录、去掉版本号后同名的算一组，每组最新一版进 must，其余进 full
    groups: dict[tuple[str, str], list[str]] = collections.defaultdict(list)
    tex_versions: dict[str, set[int]] = collections.defaultdict(set)
    for p in paths:
        m = WORK_DIR.match(p)
        if m:
            groups[(m.group(1), VERSION.sub('', m.group(2)))].append(p)
        m = TEX_DIR.match(p)
        if m:
            tex_versions[m.group(1)].add(int(m.group(2)))
    latest_blends: set[str] = set()
    keep_tex: dict[str, set[int]] = collections.defaultdict(set)
    for (work, _), items in groups.items():
        best = max(items, key=lambda p: (version_of(p.rsplit('/', 1)[1]), os.path.getmtime(ROOT / p)))
        latest_blends.add(best)
        keep_tex[work].add(version_of(best.rsplit('/', 1)[1]))
    for work, versions in tex_versions.items():  # 最新一版贴图总是留；和最新 .blend 同版本的也留
        keep_tex[work].add(max(versions))

    level: dict[str, str] = {}
    for p in paths:
        parts = p.split('/')
        if ('__pycache__' in parts or p.endswith('.blend1') or '_tmp' in parts
                or '04_export' in parts or '05_review' in parts or 'export' in parts):
            continue
        if p == 'art/pipeline/.env':
            level[p] = 'must'
        elif p.startswith('art/source/'):
            if parts[2] == '_tripo_inbox' or '02_highpoly' in parts:
                level[p] = 'must'
            elif WORK_DIR.match(p):
                level[p] = 'must' if p in latest_blends else 'full'
            elif TEX_DIR.match(p):
                m = TEX_DIR.match(p)
                level[p] = 'must' if int(m.group(2)) in keep_tex[m.group(1)] else 'full'
            elif '_lineup' in parts[-1] or '_review' in p:
                continue
            else:  # 01_concept、concept/、00_design、_design、02_reference、00_blockout、rigwork 等
                level[p] = 'recommended'
        elif p.startswith('art/pipeline/tripo_studio/'):
            if len(parts) > 4 and parts[3] in TRIPO_KEEP:
                level[p] = 'must'
        elif p.startswith('art/fonts/') or p.startswith('docs/art/'):
            level[p] = 'recommended'
    return level


def category(p: str) -> str:
    parts = p.split('/')
    if p == 'art/pipeline/.env':
        return '.env'
    if p.startswith('art/pipeline/tripo_studio/'):
        return 'tripo_studio/' + parts[3]
    if p.startswith('art/source/_tripo_inbox/'):
        return 'Tripo 原始下载 _tripo_inbox'
    if '02_highpoly' in parts:
        return '原始生成模型 02_highpoly'
    if WORK_DIR.match(p):
        return 'Blender 工作档 .blend'
    if TEX_DIR.match(p):
        return '工作贴图 textures_vNNN'
    if 'rigwork' in parts:
        return '灵宠 rigwork'
    if p.startswith('art/fonts/'):
        return '字体源'
    if p.startswith('docs/art/'):
        return 'docs/art 对照截图'
    return '概念 / 设计 / 参考图'


def win_long(p: Path) -> str:
    """Windows 上路径可能超过 260 字符，用 \\\\?\\ 前缀绕开。"""
    s = str(p.resolve())
    return '\\\\?\\' + s if os.name == 'nt' and not s.startswith('\\\\?\\') else s


def same_file(src: Path, dst: Path) -> bool:
    try:
        a, b = os.stat(win_long(src)), os.stat(win_long(dst))
    except OSError:
        return False
    return a.st_size == b.st_size and b.st_mtime >= a.st_mtime - 2  # FAT/exFAT 时间精度 2 秒


def copy_all(pairs: list[tuple[Path, Path, int]], dry: bool) -> tuple[int, int, int]:
    todo = [(s, d, n) for s, d, n in pairs if not same_file(s, d)]
    need = sum(n for _, _, n in todo)
    print(f'要拷 {len(todo)} 个文件、{need / 1e9:.2f} GB（{len(pairs) - len(todo)} 个已是最新，跳过）')
    if dry or not todo:
        return 0, len(pairs) - len(todo), 0
    target_root = todo[0][1]
    while not target_root.exists():
        target_root = target_root.parent
    free = shutil.disk_usage(target_root).free
    if free < need * 1.02:
        sys.exit(f'目标盘只剩 {free / 1e9:.2f} GB，不够 {need / 1e9:.2f} GB，没有开始拷。')
    done = failed = 0
    copied = 0
    t0 = last = time.time()
    for src, dst, n in todo:
        try:
            os.makedirs(win_long(dst.parent), exist_ok=True)
            shutil.copy2(win_long(src), win_long(dst))
            done += 1
            copied += n
        except OSError as e:
            failed += 1
            print(f'  失败：{src} → {e}')
        if time.time() - last > 5:
            last = time.time()
            print(f'  {copied / 1e9:.2f} / {need / 1e9:.2f} GB，{done} 个文件，{copied / 1e6 / max(last - t0, 0.1):.0f} MB/s')
    return done, len(pairs) - len(todo), failed


def main() -> None:
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dest', required=True, help='备份目录（不能在仓库里面）')
    ap.add_argument('--level', choices=LEVELS, default='must', help='拷到哪一档，默认 must')
    ap.add_argument('--restore', action='store_true', help='反过来：从备份目录拷回仓库（不覆盖仓库里更新的文件）')
    ap.add_argument('--dry-run', action='store_true', help='只列清单和大小，不拷')
    ap.add_argument('--match', help='只处理路径里含这段文字的文件（试跑用）')
    ap.add_argument('--no-env', action='store_true', help='不带 art/pipeline/.env（备份目录要传网盘时用）')
    args = ap.parse_args()

    dest = Path(args.dest).expanduser().resolve()
    if dest == ROOT or ROOT in dest.parents:
        sys.exit('备份目录不能放在仓库里面。')

    if args.restore:
        if not dest.is_dir():
            sys.exit(f'找不到备份目录 {dest}')
        files = [p for p in dest.rglob('*') if p.is_file() and p.name != MANIFEST]
        rel = [p.relative_to(dest).as_posix() for p in files]
        if args.match:
            rel = [r for r in rel if args.match in r]
        pairs = []
        for r in rel:
            src, dst = dest / r, ROOT / r
            # 仓库里已有、而且比备份新的文件不动
            if dst.exists() and os.stat(win_long(dst)).st_mtime > os.stat(win_long(src)).st_mtime + 2:
                continue
            pairs.append((src, dst, os.stat(win_long(src)).st_size))
        print(f'从 {dest} 拷回 {ROOT}：备份里 {len(rel)} 个文件')
        done, skipped, failed = copy_all(pairs, args.dry_run)
        if not args.dry_run:
            print(f'完成：拷回 {done}，跳过 {skipped}，失败 {failed}')
        return

    rank = {lv: i for i, lv in enumerate(LEVELS)}
    level = classify(ignored_files())
    picked = sorted(p for p, lv in level.items() if rank[lv] <= rank[args.level])
    if args.match:
        picked = [p for p in picked if args.match in p]
    if args.no_env:
        picked = [p for p in picked if p != 'art/pipeline/.env']
    sizes = {p: os.path.getsize(ROOT / p) for p in picked}

    table: dict[tuple[str, str], list[int]] = collections.defaultdict(lambda: [0, 0])
    for p in picked:
        row = table[(level[p], category(p))]
        row[0] += 1
        row[1] += sizes[p]
    print(f'档位 {args.level}：{len(picked)} 个文件，共 {sum(sizes.values()) / 1e9:.2f} GB')
    for (lv, cat), (n, b) in sorted(table.items(), key=lambda kv: (rank[kv[0][0]], -kv[1][1])):
        print(f'  [{lv:11s}] {b / 1e9:6.2f} GB {n:6d} 个  {cat}')

    pairs = [(ROOT / p, dest / p, sizes[p]) for p in picked]
    done, skipped, failed = copy_all(pairs, args.dry_run)
    if args.dry_run:
        return
    dest.mkdir(parents=True, exist_ok=True)
    with open(dest / MANIFEST, 'w', encoding='utf-8') as f:
        f.write(f'roguelike-FPS 美术备份  {time.strftime("%Y-%m-%d %H:%M")}  档位 {args.level}\n')
        f.write('路径相对仓库根目录；拷回：python scripts/backup/backup_art.py --restore --dest <本目录>\n\n')
        for p in picked:
            f.write(f'{level[p]}\t{sizes[p]}\t{p}\n')
    print(f'完成：拷了 {done}，跳过 {skipped}，失败 {failed}。清单写在 {dest / MANIFEST}')
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
