/**
 * 青溪寨试玩：加载 Blender 导出的场景文档（public/assets/qingxi/qingxi.json），
 * 只在本页内存里替换第一关的 Unity 场景数据，走真实的移动、碰撞、导航与遭遇战。
 * 不改任何正式关卡文件；?god=0 关闭无敌。
 */
import '../ui/styles.css';
import * as THREE from 'three';
import { Game } from '../core/Game';
import { AssetLibrary } from '../assets/AssetLibrary';
import { UNITY_STAGES } from '../world/UnityStages';
import { UnityLevelLibrary, type UnitySceneDocument } from '../world/UnityLevelLibrary';
import { WhiteboxWalker } from './WhiteboxTraversal';

const params = new URLSearchParams(location.search);
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const status = $<HTMLOutputElement>('qx-status');
const god = $<HTMLInputElement>('qx-god');
god.checked = params.get('god') !== '0';
addEventListener('error', event => { status.textContent = `错误：${event.message}`; });
addEventListener('unhandledrejection', event => {
  status.textContent = `Promise 失败：${event.reason instanceof Error ? event.reason.message : String(event.reason)}`;
});

const response = await fetch(`${import.meta.env.BASE_URL}assets/qingxi/qingxi.json`, { cache: 'no-store' });
if (!response.ok) throw new Error('青溪寨场景文档还没导出（public/assets/qingxi/qingxi.json）');
const doc = await response.json() as UnitySceneDocument;
// 关卡文档由 UnityLevelLibrary.scene(id) 按清单异步读取并缓存；把第一关的缓存项换成青溪寨（只在本页内存里）
const first = UNITY_STAGES[0];
(UnityLevelLibrary as unknown as { scenes: Map<string, Promise<UnitySceneDocument | null>> })
  .scenes.set(`${first.chapter + 1}-${first.index + 1}`, Promise.resolve(doc));

status.textContent = '加载角色与武器…';
await AssetLibrary.preload();
const game = new Game(), ctx = game.ctx;
const walker = new WhiteboxWalker(ctx);
// 起伏地形：刷怪点在真实地面高度上，不在出生点（floorY）高度。WaveRunner 把「与 floorY 高差 > 0.1 m」的点
// 当作高台，要求 nav.platformAt 为真，而 UnityNavigation 对此一律返回 false，结果一个怪也刷不出来。
// 试玩页里放宽为「点就在导航面上」即可；正式关卡的规则没动。
const nav = ctx.nav as unknown as { platformAt?: (p: THREE.Vector3) => boolean; nearestWalkable(p: THREE.Vector3, out: THREE.Vector3): boolean };
const probe = new THREE.Vector3();
nav.platformAt = p => nav.nearestWalkable(p, probe) && Math.hypot(probe.x - p.x, probe.z - p.z) < 0.3 && Math.abs(probe.y - p.y) < 0.8;

type Point = { label: string; at: readonly number[]; yaw: number };
const points: Point[] = [
  { label: '出生点', at: doc.spawn.position, yaw: Math.atan2(doc.spawn.forward[0], doc.spawn.forward[2]) },
  ...doc.encounters.map(site => ({ label: `遭遇 · ${site.title}`, at: site.position, yaw: Math.PI })),
  ...doc.bosses.map(boss => ({ label: `首领 · ${boss.id}`, at: boss.position, yaw: Math.PI })),
  ...doc.exits.map((exit, i) => ({ label: `出口 ${i + 1}`, at: exit.position, yaw: Math.PI })),
];
$<HTMLSelectElement>('qx-point').replaceChildren(...points.map((p, i) => new Option(p.label, String(i))));
$('qx-go').onclick = () => {
  const p = points[Number($<HTMLSelectElement>('qx-point').value)];
  if (!p) return;
  ctx.player.teleport(new THREE.Vector3(p.at[0], p.at[1] + 0.05, p.at[2]), p.yaw);
  ctx.input.flushMouse();
};
$('qx-walk').onclick = () => {
  const p = points[Number($<HTMLSelectElement>('qx-point').value)];
  if (!p) return;
  walker.start(p.label, p.label, new THREE.Vector3(p.at[0], p.at[1], p.at[2]));
};
let last = performance.now(), lastState = '';
const tick = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (game.state === 'playing') walker.update(dt);
  const r = walker.report;
  const line = r.state === 'idle' ? '' : `步行 ${r.targetLabel}：${r.state} · ${r.distance.toFixed(0)} m / 剩 ${r.remaining.toFixed(0)} m · ${r.elapsed.toFixed(0)} s
${r.message}`;
  if (line !== lastState) { $('qx-walk-status').textContent = line; lastState = line; }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
$('qx-clear').onclick = () => ctx.enemies.killAll();
god.onchange = () => { ctx.player.invulnerableTime = god.checked ? 1e9 : 0; };
ctx.events.on('run:started', () => { ctx.player.invulnerableTime = god.checked ? 1e9 : 0; });
// 网页版没有水体：引擎在出生点高度铺了整张地板，河面会被当平地走过去。
// 这里按导出的河道矩形补「不挡子弹」的空气墙，桥、汀步、码头处已留空；瀑布潭（首领场地）不封。
// 每条 [minX, minZ, maxX, maxZ, 墙顶]；高架桥面下方的墙顶在桥面下 0.45 m，人不能从桥底下走过河。
const water = (doc as UnitySceneDocument & { qingxiWater?: [number, number, number, number, number?][] }).qingxiWater ?? [];
ctx.events.on('stage:loaded', () => {
  // 每次载入关卡引擎都会清空碰撞世界，所以每次都要重加
  const floor = doc.spawn.position[1];
  for (const [minX, minZ, maxX, maxZ, top] of water) ctx.world.addBox(minX, floor - 3, minZ, maxX, top ?? floor + 9, maxZ, 'wall', true);
  // 引擎的太阳阴影是 512 像素铺 280 m（约 0.55 m/像素），默认偏移在大片缓坡地形和水面上出成排的阴影条纹。
  ctx.scene.traverse(object => {
    const light = object as THREE.DirectionalLight;
    if (!light.isDirectionalLight || !light.castShadow) return;
    light.shadow.bias = -0.0008;
    light.shadow.normalBias = 0.35;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.map?.dispose();
    light.shadow.map = null;
  });
  status.textContent = `${doc.title} · ${doc.renderers.length} 渲染件 · ${doc.colliders.length} 碰撞盒 · ` +
    `${doc.navigation.indices.length / 3} 导航三角形\n点画面锁定鼠标 · WASD / 空格 / Shift · H 隐藏面板`;
});
addEventListener('keydown', event => { if (event.code === 'KeyH') document.body.classList.toggle('qx-hide'); });
(window as unknown as { __qx: unknown }).__qx = { game, ctx, doc, THREE, walker };

game.start();
game.startRun(ctx.heroes[0].id);
