import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { mapEditorSave } from './scripts/mapEditorSave.ts';
import { stripNonRedistributable } from './scripts/stripNonRedistributable.ts';

// The dev server watches the repo root; keep it out of the agent worktrees (.claude/) and the bulky local-only folders.
// Chokidar holds a handle on every folder it watches (on Windows that blocks renaming the parent folder) and follows
// symlinks: gunfire-reborn-replica is a symlink to a whole Unity project on another drive, exports/ holds large
// regenerable dumps. With such trees watched the server stopped answering any request.
// Bulky exports must stay outside public/: `vite build` copies public/ into dist/ verbatim, .gitignore does not stop it.
const repoRoot = fileURLToPath(new URL('.', import.meta.url)).replace(/\\/g, '/').toLowerCase();
// 根目录的 Library/、logfile/ 是本机工具留下的大体积残留（不入库），监视它们开发服务器会卡死不响应（2026-11-28 去掉过一次，三个开发服务器全挂）
const unwatchedDirs = ['.claude/', 'gunfire-reborn-replica/', 'exports/', 'tests/.cache/', 'library/', 'logfile/']
  .map((dir) => repoRoot + dir);
const isUnwatched = (path: string) => {
  const dir = path.replace(/\\/g, '/').toLowerCase() + '/';
  return unwatchedDirs.some((prefix) => dir.startsWith(prefix));
};

// Inspection labs (whitebox-lab.html carries invulnerability, teleport and coin cheats) are served
// by `vite` in development. Production ships only the game; `npm run build:labs` makes an internal build.
export default defineConfig(({ mode }) => ({
  // 地图编辑器（map-editor.html）存盘接口，只在开发服务器上
  // 生产构建剔掉不可再分发的资产（枪火原作武器，scripts/stripNonRedistributable.ts）；开发服务器照旧
  plugins: [mapEditorSave(), stripNonRedistributable()],
  server: { port: 5173, strictPort: false, open: false, watch: { ignored: [isUnwatched] } },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 2000,
    rollupOptions: { input: mode === 'labs' ? { game: 'index.html', whitebox: 'whitebox-lab.html', plateau: 'plateau-lab.html', originalWeapon: 'original-weapon.html', animLab: 'anim-lab.html', desertLab: 'desert-lab.html', desertPieces: 'desert-pieces.html' } : { game: 'index.html' } },
  },
}));
