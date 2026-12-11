/**
 * 地图编辑器（map-editor.html?map=1-4）：在正式游戏里打开首领关 1-4（画面、光影、雾、特效和游戏一模一样），叠一层编辑工具。
 * 只剩 1-4 能编：1-1 / 1-2 / 1-3 / 1-A 是每局按种子拼的房间链，没有手写白盒可编（手写大图 2026-12-11 删了）。
 *
 * - 场景里每件东西 = 白盒里的一组体块（src/world/desert/whitebox/edits.ts 的 editGroups）：选中、移动、旋转、缩放、删除、复制，
 *   还能从资产表里挑一件往地上摆。现成资产的件（夯土墙、店铺、残车…）实时跟着动；程序化的件（白杨、木构、小件）和纯碰撞体块
 *   先用线框表示，存盘重载后按新位置重建。
 * - 改动不写回手写的白盒（maps/<图>.ts），存进 edits/<图>.ts（开发服务器的 /__map-editor/save，见 scripts/mapEditorSave.ts）；
 *   白盒登记表叠上它，所以存盘后游戏、探针、测试拿到的都是改过的图。
 * - 试走（` 键）：交回玩家，用游戏的移动和碰撞走一走（碰撞是上次存盘时的）。
 *
 * 地形上的件（雅丹岩丘、台基块这类跟着地形图章走的）、地形本身、据点 / 入场点这一版还不能改。
 */
import '../ui/styles.css';
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { Game } from '../core/Game';
import type { GameContext } from '../core/types';
import { MAP_EDITS, RAW_WHITEBOXES, WB_ASSETS, buildTerrain, type ResolvedBlock } from '../world/desert/whitebox';
import {
  IDENTITY_EDIT, applyEditsDetailed, composeEdits, editGroups, isIdentity, transformBlock,
  type GroupEdit, type MapEdits,
} from '../world/desert/whitebox/edits';
import type { V2, WbBlock } from '../world/desert/whitebox/types';
import { propGroups } from '../world/desert/redo/compile';
import { UnityLevelLibrary } from '../world/UnityLevelLibrary';
import { applyUnityMaterial } from '../world/UnityMaterials';

// ───────────── 网址：编辑器 = 调试局直接进这张图的重做版 ─────────────

const MAPS = Object.keys(RAW_WHITEBOXES);
const url = new URL(location.href);
const mapId = MAPS.includes(url.searchParams.get('map') ?? '') ? url.searchParams.get('map')! : MAPS[0];
if (url.searchParams.get('debugStage') !== mapId) {
  url.searchParams.set('map', mapId);
  url.searchParams.set('debugStage', mapId);
  url.searchParams.set('debug', '');
  url.searchParams.set('dev', '');
  window.history.replaceState(null, '', url);
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const view = $<HTMLDivElement>('me-view');
const statusEl = $<HTMLParagraphElement>('me-status');
const setStatus = (text: string, warn = false): void => { statusEl.textContent = text; statusEl.classList.toggle('me-warn', warn); };
const loadingText = (text: string): void => { $('me-loading-text').textContent = text; };

// ───────────── 键盘：编辑时游戏一个键都收不到（先于游戏挂监听，捕获阶段拦掉） ─────────────

type Mode = 'boot' | 'edit' | 'walk';
let mode: Mode = 'boot';
const held = new Set<string>();
const typing = (t: EventTarget | null): boolean => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
window.addEventListener('keydown', (e) => {
  if (mode === 'walk') {
    if (e.code === 'Backquote') { e.preventDefault(); e.stopImmediatePropagation(); exitWalk(); }
    return;
  }
  e.stopImmediatePropagation();
  if (mode !== 'edit') return;
  if (typing(e.target)) {
    if (e.code === 'Escape') (e.target as HTMLElement).blur();
    return;
  }
  held.add(e.code);
  if (onEditKey(e)) e.preventDefault();
}, true);
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  if (mode !== 'walk') e.stopImmediatePropagation();
}, true);
addEventListener('blur', () => held.clear());

// ───────────── 起游戏 ─────────────

const game = new Game();
game.start();
type Ctx = GameContext & { stage: GameContext['stage'] & { unityDocument?: { environment?: unknown } | null } };
let ctx!: Ctx;
const g = window as unknown as { __game: { state: string; startRun(id: string): void }; __ctx: Ctx };

async function boot(): Promise<void> {
  loadingText('正在启动游戏…');
  while (!g.__ctx) await sleep(100);
  ctx = g.__ctx;
  loadingText(`正在载入 ${mapId}（编译白盒、铺地形、摆件，十几秒）…`);
  g.__game.startRun(ctx.heroes[0].id);
  for (let k = 0; k < 2400; k++) {
    if (g.__game.state === 'playing' && ctx.stage.arena) break;
    await sleep(250);
  }
  if (g.__game.state !== 'playing') { loadingText(`载入失败（游戏状态 ${g.__game.state}）`); return; }
  await sleep(600);
  quiet();
  const ui = $('ui-root');
  ui.style.visibility = 'hidden';
  setupScene();
  setupCamera();
  mode = 'edit';
  $('me-loading').classList.add('me-hidden');
  view.focus();
  requestAnimationFrame(tick);
}
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

/** 关掉遭遇、刷怪、天气（同 ch1-shots 的 __quiet） */
function quiet(): void {
  const s = ctx.stage as unknown as Record<string, unknown> & { waves?: { cancel?(): void } | null; encounterWaves?: { cancel?(): void } | null };
  s.updateEncounters = () => {};
  s.discoverSites = () => {};
  try { s.waves?.cancel?.(); } catch { /* 没有就算了 */ }
  try { s.encounterWaves?.cancel?.(); } catch { /* 没有就算了 */ }
  s.waves = null;
  s.encounterWaves = null;
  if (ctx.enemies.list.length) ctx.enemies.clear?.();
  const p = ctx.player as unknown as { invulnerableTime: number; hp: number; maxHp(): number };
  p.invulnerableTime = 1e9;
  p.hp = p.maxHp();
}

// ───────────── 数据：白盒组 ↔ 场景物体 ─────────────

const raw = RAW_WHITEBOXES[mapId];
const saved: MapEdits = JSON.parse(JSON.stringify(MAP_EDITS[mapId as keyof typeof MAP_EDITS]));
const applied = applyEditsDetailed(raw, saved);
const current = applied.spec;

interface Root { obj: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }
interface Group {
  key: string;
  label: string;
  kind: 'asset' | 'piece' | 'collider';
  scalable: boolean;
  origin: 'raw' | 'added' | 'new';
  /** 载入时（或新建时）的体块，世界坐标 */
  blocks: WbBlock[];
  center: V2;
  asset?: string;
  roots: Root[];
  pick: THREE.Group;
  edit: GroupEdit;
  removed: boolean;
  /** 新建的组在当前历史里存不存在（撤销到它出现之前就是 false） */
  alive: boolean;
}
const groups = new Map<string, Group>();
const pickRoot = new THREE.Group();
pickRoot.name = 'map-editor-pick';
const pickMat = new THREE.MeshBasicMaterial({ visible: false });
const KIND_COLOR = { asset: 0xe8c06a, piece: 0x7fd38a, collider: 0x8aa8e8 };
const wireMats = {
  asset: new THREE.MeshBasicMaterial({ color: KIND_COLOR.asset, wireframe: true, fog: false, depthTest: false, transparent: true, opacity: 0.55 }),
  piece: new THREE.MeshBasicMaterial({ color: KIND_COLOR.piece, wireframe: true, fog: false, depthTest: false, transparent: true, opacity: 0.7 }),
  collider: new THREE.MeshBasicMaterial({ color: KIND_COLOR.collider, wireframe: true, fog: false, depthTest: false, transparent: true, opacity: 0.55 }),
  removed: new THREE.MeshBasicMaterial({ color: 0xff5a4a, wireframe: true, fog: false, depthTest: false, transparent: true, opacity: 0.8 }),
};
const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
let showBoxes = false;

/** 一组体块的拾取盒（组的局部坐标：原点 = 组中心、y = 世界高度） */
function buildPick(blocks: readonly (WbBlock & Partial<Pick<ResolvedBlock, 'y0' | 'y1'>>)[], center: V2, groundAt: (x: number, z: number) => number): THREE.Group {
  const grp = new THREE.Group();
  for (const b of blocks) {
    const y0 = b.y0 ?? groundAt(b.at[0], b.at[1]);
    const y1 = b.y1 ?? y0 + (b.h ?? 2);
    const hgt = Math.max(0.2, y1 - y0);
    const geo = b.kind === 'cyl' ? new THREE.CylinderGeometry(b.size[0], b.size[0], hgt, 12) : new THREE.BoxGeometry(b.size[0], hgt, b.size[1]);
    const m = new THREE.Mesh(geo, pickMat);
    m.position.set(b.at[0] - center[0], (y0 + y1) / 2, b.at[1] - center[1]);
    m.rotation.y = (b.rot ?? 0) * DEG;
    grp.add(m);
  }
  return grp;
}

function setupScene(): void {
  const terrain = buildTerrain(current);
  const resolved = terrain.blocks;
  // 资产组的场景物体：编译器按 propGroups 给每组一个 tag，物体路径 Redo/<tag>#<序号>
  const tagOf = new Map<number, string>();
  for (const pg of propGroups(resolved)) for (const i of pg.indices) tagOf.set(i, pg.tag);
  const rootsByTag = new Map<string, THREE.Object3D[]>();
  ctx.scene.traverse((o) => {
    const path = o.userData.scenePath as string | undefined;
    const m = path ? /^Redo\/(.+)#\d+$/.exec(path) : null;
    if (!m) return;
    const list = rootsByTag.get(m[1]) ?? [];
    list.push(o);
    rootsByTag.set(m[1], list);
  });
  const groundAt = (x: number, z: number): number => terrainY(x, z);
  const make = (key: string, origin: Group['origin'], idx: number[]): void => {
    const blocks = idx.map(i => current.blocks[i]);
    const eg = editGroups(blocks)[0];
    const center: V2 = [blocks.reduce((s, b) => s + b.at[0], 0) / blocks.length, blocks.reduce((s, b) => s + b.at[1], 0) / blocks.length];
    const tag = tagOf.get(idx[0]);
    const roots: Root[] = (tag ? rootsByTag.get(tag) ?? [] : []).map(obj => ({ obj, pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone() }));
    const pick = buildPick(idx.map(i => resolved[i]), center, groundAt);
    pick.position.set(center[0], 0, center[1]);
    pick.userData.groupKey = key;
    pickRoot.add(pick);
    groups.set(key, {
      key, label: eg.label, kind: eg.kind, scalable: eg.scalable, origin, blocks, center, asset: blocks[0].asset,
      roots, pick, edit: { ...IDENTITY_EDIT }, removed: false, alive: true,
    });
  };
  for (const rg of editGroups(raw.blocks)) {
    const idx = rg.indices.map(i => applied.indexMap[i]).filter(i => i >= 0);
    if (idx.length) make(rg.key, 'raw', idx);
  }
  for (const [key, idx] of applied.addedIndices) if (idx.length) make(key, 'added', idx);
  ctx.scene.add(pickRoot);
  if (applied.orphans.length) setStatus(`有 ${applied.orphans.length} 处存过的改动对不上原件（手写白盒里那件被挪了 / 改名了），这次没叠上：\n${applied.orphans.slice(0, 6).join('\n')}`, true);
  else setStatus(`${groups.size} 件可编辑（${[...groups.values()].filter(x => x.kind === 'asset').length} 件现成资产实时可见，其余存盘重载后重建）`);
  setupGizmo();
  buildAssetList();
  refreshAll();
  pushHistory(true);
}

// ───────────── 地面 ─────────────

function terrainY(x: number, z: number): number {
  const w = ctx.world as unknown as { highestTerrain?(x: number, z: number): number; groundHeight(x: number, z: number, fromY: number, halfW?: number): number };
  try {
    const h = w.highestTerrain?.(x, z);
    if (h !== undefined && Number.isFinite(h)) return h;
  } catch { /* 退回 groundHeight */ }
  const h = w.groundHeight(x, z, 600, 0);
  return Number.isFinite(h) ? h : 0;
}

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function setNdc(e: { clientX: number; clientY: number }): void {
  const r = view.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, ctx.camera);
}
/** 视线和地形的交点（沿射线步进 + 二分） */
function groundHit(): THREE.Vector3 | null {
  const o = raycaster.ray.origin, d = raycaster.ray.direction, p = new THREE.Vector3();
  let prev = 0, step = 0.5;
  for (let t = 0.5; t < 1200; t += step) {
    p.copy(o).addScaledVector(d, t);
    if (p.y <= terrainY(p.x, p.z)) {
      let a = prev, b = t;
      for (let k = 0; k < 18; k++) {
        const m = (a + b) / 2;
        p.copy(o).addScaledVector(d, m);
        if (p.y <= terrainY(p.x, p.z)) b = m; else a = m;
      }
      p.copy(o).addScaledVector(d, b);
      p.y = terrainY(p.x, p.z);
      return p;
    }
    prev = t;
    step = Math.min(4, 0.5 + t * 0.015);
  }
  return null;
}

// ───────────── 相机：右键按住飞 ─────────────

const cam = { pos: new THREE.Vector3(), yaw: 0, pitch: -0.25, speed: 14 };
const CAM_KEY = `map-editor-camera:${mapId}`;
function setupCamera(): void {
  const p = ctx.player as unknown as Record<string, unknown> & { position: THREE.Vector3 };
  p.updateCamera = () => {};
  (ctx.weapons as unknown as { setViewmodelVisible(v: boolean): void }).setViewmodelVisible(false);
  let restored = false;
  try {
    const s = JSON.parse(sessionStorage.getItem(CAM_KEY) ?? 'null') as { pos: number[]; yaw: number; pitch: number; speed: number } | null;
    if (s) { cam.pos.fromArray(s.pos); cam.yaw = s.yaw; cam.pitch = s.pitch; cam.speed = s.speed; restored = true; }
  } catch { /* 没存过 */ }
  if (!restored) {
    const a = ctx.stage.arena!;
    cam.pos.copy(a.playerSpawn).add(new THREE.Vector3(0, 9, 0));
    cam.yaw = a.playerYaw;
    cam.pitch = -0.3;
  }
  applyCamera();
}
function saveCamera(): void {
  try { sessionStorage.setItem(CAM_KEY, JSON.stringify({ pos: cam.pos.toArray(), yaw: cam.yaw, pitch: cam.pitch, speed: cam.speed })); } catch { /* 存不了就算了 */ }
}
function applyCamera(): void {
  ctx.camera.position.copy(cam.pos);
  ctx.camera.quaternion.setFromEuler(new THREE.Euler(cam.pitch, cam.yaw, 0, 'YXZ'));
  ctx.camera.updateMatrixWorld();
}

let flying = false;
let downAt: { x: number; y: number; button: number; gizmo: boolean } | null = null;
view.addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('pointerdown', (e) => {
  view.focus();
  if (mode !== 'edit') return;
  downAt = { x: e.clientX, y: e.clientY, button: e.button, gizmo: !!gizmo?.axis };
  if (e.button === 2) {
    flying = true;
    view.classList.add('me-flying');
    view.setPointerCapture(e.pointerId);
  }
});
view.addEventListener('pointermove', (e) => {
  if (mode !== 'edit') return;
  if (flying) {
    cam.yaw -= e.movementX * 0.0032;
    cam.pitch = THREE.MathUtils.clamp(cam.pitch - e.movementY * 0.0032, -1.5, 1.5);
    applyCamera();
    return;
  }
  if (placing) {
    setNdc(e);
    const hit = groundHit();
    if (hit && placing.ghost) { placing.ghost.visible = true; placing.ghost.position.copy(hit); placing.at = [hit.x, hit.z]; }
  }
});
view.addEventListener('pointerup', (e) => {
  if (e.button === 2 && flying) {
    flying = false;
    view.classList.remove('me-flying');
    saveCamera();
  }
  const d = downAt;
  downAt = null;
  if (mode !== 'edit' || !d || e.button !== 0 || d.button !== 0 || d.gizmo) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
  setNdc(e);
  if (placing) placeHere();
  else pick();
});
view.addEventListener('wheel', (e) => {
  if (mode !== 'edit') return;
  e.preventDefault();
  if (placing) {
    placing.rot = (placing.rot + (e.deltaY > 0 ? -15 : 15) + 540) % 360 - 180;
    if (placing.ghost) placing.ghost.rotation.y = placing.rot * DEG;
    return;
  }
  if (flying) { cam.speed = THREE.MathUtils.clamp(cam.speed * (e.deltaY > 0 ? 0.8 : 1.25), 2, 200); setStatus(`飞行速度 ${cam.speed.toFixed(0)} m/s`); return; }
  // 不飞的时候：沿视线前后推
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
  cam.pos.addScaledVector(f, (e.deltaY > 0 ? -1 : 1) * Math.max(2, cam.speed * 0.4));
  applyCamera();
  saveCamera();
}, { passive: false });

let last = performance.now();
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (mode === 'edit' && flying) {
    const v = new THREE.Vector3();
    if (held.has('KeyW')) v.z -= 1;
    if (held.has('KeyS')) v.z += 1;
    if (held.has('KeyA')) v.x -= 1;
    if (held.has('KeyD')) v.x += 1;
    if (held.has('KeyE')) v.y += 1;
    if (held.has('KeyQ')) v.y -= 1;
    if (v.lengthSq()) {
      v.normalize().multiplyScalar(cam.speed * (held.has('ShiftLeft') || held.has('ShiftRight') ? 4 : 1) * dt);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(cam.pitch, cam.yaw, 0, 'YXZ'));
      cam.pos.add(v.applyQuaternion(q));
    }
  }
  if (mode === 'edit') applyCamera();
  if (ctx.enemies.list.length && mode === 'edit') ctx.enemies.clear?.();
  requestAnimationFrame(tick);
}

// ───────────── 选中、变换手柄 ─────────────

let selected: Group | null = null;
let gizmo: TransformControls | null = null;
const pivot = new THREE.Object3D();
pivot.rotation.order = 'YXZ';
let selBox: THREE.BoxHelper | null = null;
let tool: 'select' | 'translate' | 'rotate' | 'scale' = 'translate';
let snap = true;

function setupGizmo(): void {
  ctx.scene.add(pivot);
  gizmo = new TransformControls(ctx.camera, view);
  const helper = gizmo.getHelper();
  helper.traverse(o => { (o as THREE.Mesh).renderOrder = 999; });
  ctx.scene.add(helper);
  gizmo.addEventListener('objectChange', onGizmoChange);
  gizmo.addEventListener('mouseUp', () => { if (selected) pushHistory(); });
  applySnap();
  setTool('translate');
}
function applySnap(): void {
  gizmo?.setTranslationSnap(snap ? 0.5 : null);
  gizmo?.setRotationSnap(snap ? 15 * DEG : null);
  gizmo?.setScaleSnap(snap ? 0.05 : null);
}
function setTool(t: typeof tool): void {
  tool = t;
  for (const b of document.querySelectorAll<HTMLButtonElement>('.me-tools [data-mode]')) b.classList.toggle('me-on', b.dataset.mode === t);
  if (!gizmo) return;
  if (t !== 'select') gizmo.setMode(t);
  gizmo.showX = t === 'translate';
  gizmo.showZ = t === 'translate';
  gizmo.showY = t !== 'translate';
  attachGizmo();
}
function attachGizmo(): void {
  if (!gizmo) return;
  const ok = selected && !selected.removed && tool !== 'select' && !(tool === 'scale' && !selected.scalable);
  if (ok && selected) {
    syncPivot(selected);
    gizmo.attach(pivot);
  } else gizmo.detach();
}
function syncPivot(gp: Group): void {
  const e = gp.edit;
  pivot.position.set(gp.center[0] + e.dx, terrainY(gp.center[0] + e.dx, gp.center[1] + e.dz) + 0.05, gp.center[1] + e.dz);
  pivot.rotation.set(0, e.rot * DEG, 0);
  pivot.scale.setScalar(e.scale);
  pivot.updateMatrixWorld();
}
function onGizmoChange(): void {
  const gp = selected;
  if (!gp) return;
  const s = gp.scalable ? THREE.MathUtils.clamp(pivot.scale.y, 0.2, 5) : 1;
  pivot.scale.setScalar(s);
  let rot = pivot.rotation.y / DEG;
  rot = ((rot + 540) % 360) - 180;
  gp.edit = { dx: r3(pivot.position.x - gp.center[0]), dz: r3(pivot.position.z - gp.center[1]), rot: r3(rot), scale: r3(s) };
  if (tool === 'translate') pivot.position.y = terrainY(pivot.position.x, pivot.position.z) + 0.05;
  applyVisual(gp);
  showSelection();
}
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function pick(): void {
  const hits = raycaster.intersectObject(pickRoot, true);
  let hit: Group | null = null;
  for (const h of hits) {
    let o: THREE.Object3D | null = h.object;
    while (o && !o.userData.groupKey) o = o.parent;
    const gp = o ? groups.get(o.userData.groupKey as string) : undefined;
    if (gp && gp.alive && o?.visible !== false) { hit = gp; break; }
  }
  select(hit);
}
function select(gp: Group | null): void {
  selected = gp;
  if (selBox) { ctx.scene.remove(selBox); selBox.dispose(); selBox = null; }
  if (gp) {
    selBox = new THREE.BoxHelper(gp.pick, gp.removed ? 0xff5a4a : 0xffd27a);
    (selBox.material as THREE.LineBasicMaterial).depthTest = false;
    (selBox.material as THREE.LineBasicMaterial).fog = false;
    selBox.renderOrder = 998;
    ctx.scene.add(selBox);
  }
  attachGizmo();
  refreshAll();
  showSelection();
}

/** 按组的当前变换摆物体和拾取盒 */
function applyVisual(gp: Group): void {
  const e = gp.edit, th = e.rot * DEG, c = Math.cos(th), s = Math.sin(th), k = e.scale;
  const qy = new THREE.Quaternion().setFromAxisAngle(UP, th);
  const show = gp.alive && !gp.removed;
  for (const r of gp.roots) {
    const ux = r.pos.x - gp.center[0], uz = r.pos.z - gp.center[1];
    r.obj.position.set(gp.center[0] + e.dx + k * (c * ux + s * uz), r.pos.y, gp.center[1] + e.dz + k * (-s * ux + c * uz));
    r.obj.quaternion.copy(qy).multiply(r.quat);
    r.obj.scale.copy(r.scale).multiplyScalar(k);
    r.obj.visible = show;
  }
  gp.pick.position.set(gp.center[0] + e.dx, 0, gp.center[1] + e.dz);
  gp.pick.rotation.y = th;
  gp.pick.scale.set(k, 1, k);
  gp.pick.visible = gp.alive;
  // 线框：「显示体块」时全显示；没有实时画面的件（程序化 / 纯碰撞）挪过、删过就显示；删掉的标红
  const pending = !isIdentity(e) || gp.removed;
  const wire = gp.removed ? wireMats.removed : showBoxes || (pending && gp.kind !== 'asset') || (gp === selected && gp.kind !== 'asset') ? wireMats[gp.kind] : null;
  for (const m of gp.pick.children as THREE.Mesh[]) m.material = wire ?? pickMat;
  if (gp === selected && selBox) selBox.update();
}
function refreshAll(): void {
  for (const gp of groups.values()) applyVisual(gp);
  updateDirty();
}

// ───────────── 选中面板 ─────────────

const KIND_TEXT = { asset: '现成资产（实时可见）', piece: '程序化件（存盘重载后重建）', collider: '纯碰撞体块（存盘重载后生效）' };
function showSelection(): void {
  const box = $('me-selection');
  const gp = selected;
  if (!gp) { box.innerHTML = '<h2>选中</h2><p class="me-empty">左键点场景里的东西</p>'; return; }
  const e = gp.edit, x = gp.center[0] + e.dx, z = gp.center[1] + e.dz;
  box.innerHTML = `<h2>选中<span class="me-hint">${gp.origin === 'raw' ? '手写白盒里的件' : '编辑器加的件'}</span></h2>
    <div class="me-sel-name">${escapeHtml(gp.label)}${gp.removed ? '（已删）' : ''}</div>
    <div class="me-sel-meta">${KIND_TEXT[gp.kind]}${gp.asset ? ' · ' + escapeHtml(gp.asset) : ''} · ${gp.blocks.length} 块${gp.scalable ? '' : ' · 绝对高度，不能缩放'}</div>
    <div class="me-fields">
      <label>x</label><input data-f="x" type="number" step="0.5" value="${x.toFixed(2)}">
      <label>z</label><input data-f="z" type="number" step="0.5" value="${z.toFixed(2)}">
      <label>转</label><input data-f="rot" type="number" step="15" value="${e.rot.toFixed(1)}">
      <label>缩</label><input data-f="scale" type="number" step="0.05" value="${e.scale.toFixed(2)}" ${gp.scalable ? '' : 'disabled'}>
    </div>
    <div class="me-row">
      <button id="me-focus" title="F">聚焦</button>
      <button id="me-dup" title="Ctrl+D">复制</button>
      <button id="me-reset" title="撤掉这件这次（上次存盘以来）的改动">还原</button>
      <button id="me-del" class="me-danger" title="Del">${gp.removed ? '恢复' : '删除'}</button>
    </div>
    ${gp.origin === 'raw' && saved.moved[gp.key] ? '<div class="me-row"><button id="me-original" title="连以前存过的改动一起撤掉，回到手写白盒里的位置">回到手写原样</button></div>' : ''}`;
  for (const input of box.querySelectorAll<HTMLInputElement>('.me-fields input')) {
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      const f = input.dataset.f;
      const ed = { ...gp.edit };
      if (f === 'x') ed.dx = r3(v - gp.center[0]);
      if (f === 'z') ed.dz = r3(v - gp.center[1]);
      if (f === 'rot') ed.rot = r3(((v + 540) % 360) - 180);
      if (f === 'scale' && gp.scalable) ed.scale = r3(THREE.MathUtils.clamp(v, 0.2, 5));
      gp.edit = ed;
      applyVisual(gp);
      attachGizmo();
      pushHistory();
      showSelection();
    });
  }
  $('me-focus').onclick = focusSelected;
  $('me-dup').onclick = duplicateSelected;
  $('me-del').onclick = toggleRemoveSelected;
  $('me-reset').onclick = () => { gp.edit = { ...IDENTITY_EDIT }; gp.removed = false; applyVisual(gp); attachGizmo(); pushHistory(); showSelection(); };
  const orig = document.getElementById('me-original');
  if (orig) orig.onclick = () => {
    // 存过的变换 S 叠上这次的 E 要等于不动：E = S 的反向（平移、转角取反，缩放取倒数）
    const sv = saved.moved[gp.key];
    gp.edit = { dx: -sv.dx, dz: -sv.dz, rot: -sv.rot, scale: r3(1 / sv.scale) };
    gp.removed = false;
    applyVisual(gp);
    attachGizmo();
    pushHistory();
    showSelection();
  };
}
const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function focusSelected(): void {
  const gp = selected;
  if (!gp) return;
  const box = new THREE.Box3().setFromObject(gp.pick);
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(4, box.getSize(new THREE.Vector3()).length());
  const back = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(cam.pitch, cam.yaw, 0, 'YXZ'));
  cam.pos.copy(c).addScaledVector(back, r * 1.3).add(new THREE.Vector3(0, r * 0.25, 0));
  const d = c.clone().sub(cam.pos);
  cam.yaw = Math.atan2(-d.x, -d.z);
  cam.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  applyCamera();
  saveCamera();
}
function toggleRemoveSelected(): void {
  const gp = selected;
  if (!gp) return;
  gp.removed = !gp.removed;
  applyVisual(gp);
  select(gp);
  pushHistory();
}

// ───────────── 新建：摆件、复制 ─────────────

let serial = 0;
const newKey = (): string => `add:${Date.now().toString(36)}${(serial++).toString(36)}`;
const shortName = (id: string): string => id.replace(/^SM_(Tripo_|Prop_|Env_)?/, '').replace(/^Desert/, '');

const glbCache = new Map<string, Promise<THREE.Object3D | null>>();
function loadProp(asset: string): Promise<THREE.Object3D | null> {
  let p = glbCache.get(asset);
  if (!p) {
    p = UnityLevelLibrary.load(`assets/props/${asset}.glb`).then((gltf) => {
      const env = ctx.stage.unityDocument?.environment as Parameters<typeof applyUnityMaterial>[1];
      const obj = gltf.scene.clone(true);
      obj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const out = mats.map(m => m instanceof THREE.MeshStandardMaterial ? applyUnityMaterial(m, env) : m);
        mesh.material = Array.isArray(mesh.material) ? out : out[0];
      });
      return obj;
    }).catch((err) => { console.warn('[地图编辑器] 读不到资产', asset, err); return null; });
    glbCache.set(asset, p);
  }
  return p.then(o => o?.clone(true) ?? null);
}

let placing: { asset: string; rot: number; at: V2 | null; ghost: THREE.Object3D | null } | null = null;
function startPlacing(asset: string): void {
  cancelPlacing();
  const pl: NonNullable<typeof placing> = { asset, rot: 0, at: null, ghost: null };
  placing = pl;
  view.classList.add('me-placing');
  select(null);
  for (const b of document.querySelectorAll<HTMLElement>('.me-asset')) b.classList.toggle('me-on', b.dataset.asset === asset);
  setStatus(`摆 ${shortName(asset)}：点地面放下，滚轮转向，Esc 取消`);
  void loadProp(asset).then((o) => {
    if (placing !== pl || !o) return;
    o.visible = false;
    o.rotation.y = pl.rot * DEG;
    pl.ghost = o;
    ctx.scene.add(o);
  });
}
function cancelPlacing(): void {
  if (!placing) return;
  if (placing.ghost) ctx.scene.remove(placing.ghost);
  placing = null;
  view.classList.remove('me-placing');
  for (const b of document.querySelectorAll<HTMLElement>('.me-asset')) b.classList.remove('me-on');
  setStatus('不摆了');
}
function placeHere(): void {
  const pl = placing;
  if (!pl) return;
  const hit = groundHit();
  if (!hit) return;
  const a = WB_ASSETS[pl.asset];
  const block: WbBlock = {
    name: `编辑_${shortName(pl.asset)}_${Date.now().toString(36).slice(-4)}${serial}`, kind: 'box',
    at: [r3(hit.x), r3(hit.z)], size: [r3(a.size[0]), r3(a.size[2])], h: r3(a.size[1]), rot: pl.rot, mat: 'earth', asset: pl.asset,
  };
  const gp = createGroup([block], pl.ghost ? [pl.ghost] : []);
  pl.ghost = null;
  // 接着摆同一件（Esc 退出）
  const asset = pl.asset, rot = pl.rot;
  placing = null;
  startPlacing(asset);
  if (placing) (placing as { rot: number }).rot = rot;
  pushHistory();
  setStatus(`放下了 ${gp.label}（还在摆同一件，Esc 退出）`);
}
function createGroup(blocks: WbBlock[], visuals: THREE.Object3D[]): Group {
  const key = newKey();
  const center: V2 = [blocks.reduce((s, b) => s + b.at[0], 0) / blocks.length, blocks.reduce((s, b) => s + b.at[1], 0) / blocks.length];
  const eg = editGroups(blocks)[0];
  const roots: Root[] = [];
  for (const obj of visuals) {
    if (!obj.parent) ctx.scene.add(obj);
    obj.visible = true;
    roots.push({ obj, pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone() });
  }
  const pick = buildPick(blocks, center, terrainY);
  pick.position.set(center[0], 0, center[1]);
  pick.userData.groupKey = key;
  pickRoot.add(pick);
  const gp: Group = {
    key, label: eg.label, kind: eg.kind, scalable: eg.scalable, origin: 'new', blocks, center, asset: blocks[0].asset,
    roots, pick, edit: { ...IDENTITY_EDIT }, removed: false, alive: true,
  };
  groups.set(key, gp);
  applyVisual(gp);
  return gp;
}
function duplicateSelected(): void {
  const src = selected;
  if (!src || src.removed) return;
  // 按当前变换烘进体块、往右后方挪 3 m；有名字的组改个新名字（同名会被并成一组）
  const off: GroupEdit = { ...src.edit, dx: src.edit.dx + 3, dz: src.edit.dz + 3 };
  const tagName = `${src.label}_副本${Date.now().toString(36).slice(-3)}${serial}`;
  const blocks = src.blocks.map(b => ({ ...transformBlock(b, src.center, off), ...(b.name || !b.needs ? { name: tagName } : {}) }));
  const visuals = src.roots.map((r) => {
    const o = r.obj.clone(true);
    o.position.x += 3;
    o.position.z += 3;
    return o;
  });
  const gp = createGroup(blocks, visuals);
  pushHistory();
  select(gp);
}

// ───────────── 撤销 / 重做 ─────────────

interface Snapshot { edits: [string, GroupEdit][]; removed: string[]; alive: string[]; restoreRemoved: boolean }
/** 以前存盘时删掉的原件，这次要不要全部恢复（它们没载入，场景里点不到，只能整批恢复） */
let restoreRemoved = false;
const undoStack: string[] = [];
let cursor = -1;
function snapshot(): string {
  const s: Snapshot = { edits: [], removed: [], alive: [], restoreRemoved };
  for (const gp of groups.values()) {
    if (!isIdentity(gp.edit)) s.edits.push([gp.key, gp.edit]);
    if (gp.removed) s.removed.push(gp.key);
    if (gp.origin === 'new' && gp.alive) s.alive.push(gp.key);
  }
  return JSON.stringify(s);
}
function pushHistory(initial = false): void {
  const s = snapshot();
  if (!initial && undoStack[cursor] === s) return;
  undoStack.splice(cursor + 1);
  undoStack.push(s);
  cursor = undoStack.length - 1;
  updateDirty();
}
function restore(i: number): void {
  if (i < 0 || i >= undoStack.length) return;
  cursor = i;
  const s = JSON.parse(undoStack[i]) as Snapshot;
  const edits = new Map(s.edits), removed = new Set(s.removed), alive = new Set(s.alive);
  restoreRemoved = s.restoreRemoved;
  for (const gp of groups.values()) {
    gp.edit = { ...(edits.get(gp.key) ?? IDENTITY_EDIT) };
    gp.removed = removed.has(gp.key);
    if (gp.origin === 'new') gp.alive = alive.has(gp.key);
  }
  if (selected && !selected.alive) select(null);
  refreshAll();
  attachGizmo();
  showSelection();
}
const undo = (): void => restore(cursor - 1);
const redo = (): void => restore(cursor + 1);

function changeCount(): number {
  let n = 0;
  for (const gp of groups.values()) if (gp.alive && (!isIdentity(gp.edit) || gp.removed || gp.origin === 'new')) n++;
  return n + (restoreRemoved ? saved.removed.length : 0);
}
function updateDirty(): void {
  const n = changeCount();
  $('me-dirty').textContent = n ? `● ${n} 处没存` : '';
  ($('me-undo') as HTMLButtonElement).disabled = cursor <= 0;
  ($('me-redo') as HTMLButtonElement).disabled = cursor >= undoStack.length - 1;
}

// ───────────── 存盘 ─────────────

function buildEdits(): MapEdits {
  const out: MapEdits = { version: 1, moved: { ...saved.moved }, removed: restoreRemoved ? [] : [...saved.removed], added: [] };
  for (const gp of groups.values()) {
    if (gp.origin === 'raw') {
      if (gp.removed) {
        if (!out.removed.includes(gp.key)) out.removed.push(gp.key);
        delete out.moved[gp.key];
      } else if (!isIdentity(gp.edit)) {
        const total = composeEdits(saved.moved[gp.key] ?? IDENTITY_EDIT, gp.edit);
        if (isIdentity(total)) delete out.moved[gp.key];
        else out.moved[gp.key] = total;
      }
    } else if (gp.alive && !gp.removed) {
      out.added.push({ key: gp.key, blocks: gp.blocks.map(b => transformBlock(b, gp.center, gp.edit)) });
    }
  }
  return out;
}
let saving = false;
async function save(): Promise<void> {
  if (saving) return;
  saving = true;
  setStatus('存盘中…');
  try {
    const res = await fetch(`/__map-editor/save?map=${encodeURIComponent(mapId)}`, { method: 'POST', body: JSON.stringify(buildEdits()) });
    const body = await res.json() as { ok?: boolean; error?: string; file?: string; changed?: boolean };
    if (!res.ok || !body.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    saveCamera();
    dirtyOk = true;
    setStatus(`已存进 ${body.file}，重载页面按新的图重建…`);
    $('me-loading').classList.remove('me-hidden');
    loadingText('已存盘，重新载入…');
    setTimeout(() => location.reload(), 300);
  } catch (err) {
    setStatus(`存盘失败：${String(err)}`, true);
  } finally {
    saving = false;
  }
}
let dirtyOk = false;
addEventListener('beforeunload', (e) => {
  if (!dirtyOk && changeCount()) { e.preventDefault(); e.returnValue = ''; }
});

// ───────────── 试走 ─────────────

function enterWalk(): void {
  if (mode !== 'edit') return;
  cancelPlacing();
  gizmo?.detach();
  mode = 'walk';
  document.body.classList.add('me-walking');
  const p = ctx.player as unknown as Record<string, unknown> & { teleport(pos: THREE.Vector3, yaw?: number): void; pitch: number };
  delete p.updateCamera;
  const x = cam.pos.x, z = cam.pos.z;
  p.teleport(new THREE.Vector3(x, terrainY(x, z) + 0.05, z), cam.yaw);
  p.pitch = 0;
  (ctx.weapons as unknown as { setViewmodelVisible(v: boolean): void }).setViewmodelVisible(true);
  $('ui-root').style.visibility = 'visible';
  setStatus('试走中：点画面锁定鼠标，按 ` 回到编辑（碰撞是上次存盘时的）');
  (document.getElementById('game-canvas') as HTMLCanvasElement).focus();
}
function exitWalk(): void {
  if (mode !== 'walk') return;
  mode = 'edit';
  document.body.classList.remove('me-walking');
  if (document.pointerLockElement) document.exitPointerLock();
  const p = ctx.player as unknown as Record<string, unknown> & { eye: THREE.Vector3; yaw: number; pitch: number };
  cam.pos.copy(p.eye);
  cam.yaw = p.yaw;
  cam.pitch = p.pitch;
  p.updateCamera = () => {};
  (ctx.weapons as unknown as { setViewmodelVisible(v: boolean): void }).setViewmodelVisible(false);
  $('ui-root').style.visibility = 'hidden';
  quiet();
  applyCamera();
  attachGizmo();
  setStatus('回到编辑');
  view.focus();
}

// ───────────── 快捷键 ─────────────

function onEditKey(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.code === 'KeyS') { void save(); return true; }
  if (ctrl && e.code === 'KeyZ') { if (e.shiftKey) redo(); else undo(); return true; }
  if (ctrl && e.code === 'KeyY') { redo(); return true; }
  if (ctrl && e.code === 'KeyD') { duplicateSelected(); return true; }
  if (flying) return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Space'].includes(e.code);
  switch (e.code) {
    case 'KeyQ': setTool('select'); return true;
    case 'KeyW': setTool('translate'); return true;
    case 'KeyE': setTool('rotate'); return true;
    case 'KeyR': setTool('scale'); return true;
    case 'KeyF': focusSelected(); return true;
    case 'Delete': case 'Backspace': toggleRemoveSelected(); return true;
    case 'Escape': if (placing) cancelPlacing(); else select(null); return true;
    case 'Backquote': enterWalk(); return true;
  }
  return ['Tab', 'Space', 'F1', 'F2', 'F3'].includes(e.code);
}

// ───────────── 面板 ─────────────

function buildAssetList(): void {
  const list = $('me-asset-list');
  const search = $<HTMLInputElement>('me-search');
  const ids = Object.keys(WB_ASSETS).sort();
  const render = (): void => {
    const q = search.value.trim().toLowerCase();
    list.innerHTML = '';
    for (const id of ids) {
      const a = WB_ASSETS[id];
      const use = a.use ?? '';
      if (q && !id.toLowerCase().includes(q) && !use.toLowerCase().includes(q)) continue;
      if (/不要再用/.test(use)) continue;
      const b = document.createElement('button');
      b.className = 'me-asset';
      b.dataset.asset = id;
      b.innerHTML = `<b>${escapeHtml(shortName(id))}</b><span>${escapeHtml(use || id)} · ${a.size.map(v => v.toFixed(1)).join('×')} m</span>`;
      b.onclick = () => startPlacing(id);
      list.appendChild(b);
    }
  };
  search.addEventListener('input', render);
  render();
}

{
  const sel = $<HTMLSelectElement>('me-map');
  for (const id of MAPS) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = `${id} ${RAW_WHITEBOXES[id].name}`;
    sel.appendChild(o);
  }
  sel.value = mapId;
  sel.addEventListener('change', () => {
    if (changeCount() && !confirm('这张图还有没存的改动，换图会丢掉。确定换？')) { sel.value = mapId; return; }
    dirtyOk = true;
    location.href = `map-editor.html?map=${encodeURIComponent(sel.value)}`;
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>('.me-tools [data-mode]')) b.onclick = () => setTool(b.dataset.mode as typeof tool);
  $<HTMLInputElement>('me-snap').addEventListener('change', (e) => { snap = (e.target as HTMLInputElement).checked; applySnap(); });
  $<HTMLInputElement>('me-boxes').addEventListener('change', (e) => { showBoxes = (e.target as HTMLInputElement).checked; refreshAll(); });
  const rm = $<HTMLButtonElement>('me-restore');
  if (saved.removed.length) {
    rm.hidden = false;
    rm.textContent = `恢复以前删掉的 ${saved.removed.length} 件`;
    rm.onclick = () => { restoreRemoved = !restoreRemoved; rm.classList.toggle('me-on', restoreRemoved); pushHistory(); setStatus(restoreRemoved ? '存盘后这几件回来：' + saved.removed.join('、') : '不恢复了'); };
  }
  $('me-undo').onclick = undo;
  $('me-redo').onclick = redo;
  $('me-save').onclick = () => void save();
  $('me-walk').onclick = enterWalk;
  $('me-play').onclick = () => open(`/?debug&dev&debugStage=${encodeURIComponent(mapId)}`, '_blank');
}

void boot();
