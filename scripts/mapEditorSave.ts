import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * 地图编辑器（map-editor.html）的存盘接口，只在开发服务器上有：
 *   POST /__map-editor/save?map=1-1   body = 改动档 JSON（src/world/desert/whitebox/edits.ts 的 MapEdits）
 * 整份重写 src/world/desert/whitebox/edits/<图>.ts。只认第一章五张图、只写这一个目录。
 */
const MAPS = new Set(['1-1', '1-2', '1-3', '1-4', '1-A']);
const DIR = fileURLToPath(new URL('../src/world/desert/whitebox/edits/', import.meta.url));

function valid(e: unknown): e is { version: 1; moved: Record<string, unknown>; removed: unknown[]; added: unknown[] } {
  if (!e || typeof e !== 'object') return false;
  const o = e as Record<string, unknown>;
  return o.version === 1 && !!o.moved && typeof o.moved === 'object' && Array.isArray(o.removed) && Array.isArray(o.added);
}

export function mapEditorSave(): Plugin {
  return {
    name: 'map-editor-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__map-editor/save', (req, res) => {
        const reply = (code: number, body: object) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return reply(405, { error: '只收 POST' });
        const map = new URL(req.url ?? '', 'http://x').searchParams.get('map') ?? '';
        if (!MAPS.has(map)) return reply(400, { error: `没有这张图：${map}` });
        let raw = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => { raw += chunk; if (raw.length > 4e6) req.destroy(); });
        // 出了错只回 500，不能让异常冒出去把整个开发服务器弄崩（别的会话都在用它）
        req.on('error', () => reply(400, { error: '读请求失败' }));
        req.on('end', () => { try { save(); } catch (err) { reply(500, { error: String(err) }); } });
        const save = () => {
          let edits: unknown;
          try { edits = JSON.parse(raw); } catch { return reply(400, { error: '不是 JSON' }); }
          if (!valid(edits)) return reply(400, { error: '格式不对（要 version / moved / removed / added）' });
          const body = JSON.stringify(edits, null, 2);
          const file = `${DIR}${map}.ts`;
          const text = [
            "import type { MapEdits } from '../edits';",
            '',
            `/** 地图编辑器（map-editor.html?map=${map}）存的改动，编辑器存盘时整份重写；手改也行，格式见 ../edits.ts */`,
            `export const EDITS: MapEdits = ${body};`,
            '',
          ].join('\n');
          // 内容没变就不写：写了 Vite 会让所有开着游戏的页面整页刷新
          const same = existsSync(file) && readFileSync(file, 'utf8') === text;
          if (!same) writeFileSync(file, text, 'utf8');
          reply(200, { ok: true, changed: !same, file: `src/world/desert/whitebox/edits/${map}.ts` });
        };
      });
    },
  };
}
