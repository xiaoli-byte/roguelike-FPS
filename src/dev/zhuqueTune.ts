/**
 * 朱雀步枪第一人称调参页（zhuque-tune.html）：滑块实时改 weapons/styled/StyledWeapons 里的
 * ZHUQUE_VIEW（腰射大小 / 摆位 / 转角）、ZHUQUE_AIM（开镜补偿）、ZHUQUE_HAND（左手），
 * 背景是 1-1 的游戏截图（带 HUD 和准星），侧栏放概念图的第一人称格对照；调好后「复制参数」写回代码。
 *
 *   /zhuque-tune.html?hero=bear|fox|falcon
 *
 * 渲染借 Game 的渲染器、第一人称场景与灯光（和游戏里同一套卡通材质 + 描边），没有游戏里的泛光后处理。
 * 参数存在本浏览器的 localStorage（键见 STORE），刷新不丢；window.__zqtune.text() 取当前参数文本。
 */
import * as THREE from 'three';
import { Game } from '../core/Game';
import type { WeaponInstance } from '../core/types';
import { HEROES } from '../player/Heroes';
import { getWeaponDef } from '../weapons/WeaponDefs';
import { Viewmodel, createViewmodelState } from '../weapons/Viewmodel';
import { AssetLibrary } from '../assets/AssetLibrary';
import { ZHUQUE_AIM, ZHUQUE_HAND, ZHUQUE_VIEW, styledPending } from '../weapons/styled/StyledWeapons';

const W = 1280, H = 720;
/** 本浏览器存参数的键：模型或默认值换过一版就换键（旧存档里的宽度是相对旧模型的，叠在新模型上会错），v2 = 宽度 0.5 烤进模型 */
const STORE = 'zhuqueTune.v2';
const BACKDROP = encodeURI('/docs/art/concepts/weapon-structures/ingame/第一人称调参背景-1-1.jpg');
const DEG = Math.PI / 180;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ───────────── 参数表 ─────────────

interface Snapshot { view: typeof ZHUQUE_VIEW; aim: typeof ZHUQUE_AIM; hand: [number, number, number] }
const snapshot = (): Snapshot => structuredClone({ view: ZHUQUE_VIEW, aim: ZHUQUE_AIM, hand: ZHUQUE_HAND });
/** 原地写回（数组按元素改，滑块绑定的数组引用不变） */
function apply(s: Snapshot): void {
  const v = ZHUQUE_VIEW;
  v.scale = s.view.scale; v.yaw = s.view.yaw; v.pitch = s.view.pitch; v.roll = s.view.roll; v.width = s.view.width ?? 1;
  v.shift.splice(0, 3, ...s.view.shift);
  ZHUQUE_AIM.yaw = s.aim.yaw; ZHUQUE_AIM.pitch = s.aim.pitch ?? 0; ZHUQUE_AIM.roll = s.aim.roll ?? 0;
  ZHUQUE_AIM.shift.splice(0, 3, ...s.aim.shift);
  ZHUQUE_HAND.splice(0, 3, ...s.hand);
}
const DEFAULTS = snapshot();

interface Param {
  group: string;
  label: string;
  get: () => number;
  set: (v: number) => void;
  min: number;
  max: number;
  step: number;
  /** 弧度存、度显示 */
  angle?: boolean;
  /** 改了要重建模型（大小、左手在建模型时读） */
  rebuild?: boolean;
}
const vec = (a: number[], i: number): Pick<Param, 'get' | 'set'> => ({ get: () => a[i], set: (v: number) => { a[i] = v; } });
const PARAMS: Param[] = [
  { group: '腰射', label: '大小', get: () => ZHUQUE_VIEW.scale, set: (v) => { ZHUQUE_VIEW.scale = v; }, min: 0.5, max: 1.8, step: 0.01, rebuild: true },
  { group: '腰射', label: '宽度', get: () => ZHUQUE_VIEW.width, set: (v) => { ZHUQUE_VIEW.width = v; }, min: 0.5, max: 1.5, step: 0.01 },
  { group: '腰射', label: '左右', ...vec(ZHUQUE_VIEW.shift, 0), min: -0.4, max: 0.4, step: 0.005 },
  { group: '腰射', label: '上下', ...vec(ZHUQUE_VIEW.shift, 1), min: -0.4, max: 0.4, step: 0.005 },
  { group: '腰射', label: '前后', ...vec(ZHUQUE_VIEW.shift, 2), min: -0.4, max: 0.5, step: 0.005 },
  { group: '腰射', label: '偏航', get: () => ZHUQUE_VIEW.yaw, set: (v) => { ZHUQUE_VIEW.yaw = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: '腰射', label: '俯仰', get: () => ZHUQUE_VIEW.pitch, set: (v) => { ZHUQUE_VIEW.pitch = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: '腰射', label: '横滚', get: () => ZHUQUE_VIEW.roll, set: (v) => { ZHUQUE_VIEW.roll = v; }, min: -80, max: 80, step: 0.5, angle: true },
  { group: '左手', label: '左右', ...vec(ZHUQUE_HAND, 0), min: -0.3, max: 0.3, step: 0.005, rebuild: true },
  { group: '左手', label: '上下', ...vec(ZHUQUE_HAND, 1), min: -0.3, max: 0.3, step: 0.005, rebuild: true },
  { group: '左手', label: '前后', ...vec(ZHUQUE_HAND, 2), min: -0.4, max: 0.2, step: 0.005, rebuild: true },
  { group: '开镜（转角是开镜时的值）', label: '左右', ...vec(ZHUQUE_AIM.shift, 0), min: -0.4, max: 0.4, step: 0.005 },
  { group: '开镜（转角是开镜时的值）', label: '上下', ...vec(ZHUQUE_AIM.shift, 1), min: -0.4, max: 0.4, step: 0.005 },
  { group: '开镜（转角是开镜时的值）', label: '前后', ...vec(ZHUQUE_AIM.shift, 2), min: -0.4, max: 0.4, step: 0.005 },
  { group: '开镜（转角是开镜时的值）', label: '偏航', get: () => ZHUQUE_AIM.yaw, set: (v) => { ZHUQUE_AIM.yaw = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: '开镜（转角是开镜时的值）', label: '俯仰', get: () => ZHUQUE_AIM.pitch, set: (v) => { ZHUQUE_AIM.pitch = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: '开镜（转角是开镜时的值）', label: '横滚', get: () => ZHUQUE_AIM.roll, set: (v) => { ZHUQUE_AIM.roll = v; }, min: -80, max: 80, step: 0.5, angle: true },
];

const round = (v: number, d = 3): number => Number(v.toFixed(d));
const shown = (p: Param): number => (p.angle ? round(p.get() / DEG, 1) : round(p.get(), 3));

function paramText(): string {
  const v = ZHUQUE_VIEW, a = ZHUQUE_AIM, h = ZHUQUE_HAND;
  const r = (n: number) => round(n, 3);
  return [
    `ZHUQUE_VIEW = { scale: ${r(v.scale)}, shift: [${v.shift.map(r).join(', ')}], yaw: ${r(v.yaw)}, pitch: ${r(v.pitch)}, roll: ${r(v.roll)}, width: ${r(v.width)} }`,
    `ZHUQUE_AIM = { shift: [${a.shift.map(r).join(', ')}], yaw: ${r(a.yaw)}, pitch: ${r(a.pitch)}, roll: ${r(a.roll)} }`,
    `ZHUQUE_HAND = [${h.map(r).join(', ')}]`,
  ].join('\n');
}
function gameUrl(): string {
  const v = ZHUQUE_VIEW, a = ZHUQUE_AIM, r = (n: number) => round(n, 3);
  const q = new URLSearchParams({
    zqview: [v.scale, ...v.shift, v.yaw, v.pitch, v.roll, v.width].map(r).join(','),
    zqaim: [...a.shift, a.yaw, a.pitch, a.roll].map(r).join(','),
    zqhand: ZHUQUE_HAND.map(r).join(','),
  });
  return `/?${q.toString()}`;
}

function save(): void {
  try { localStorage.setItem(STORE, JSON.stringify(snapshot())); } catch { /* 无痕窗口等：不存也能用 */ }
}
function load(): void {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return;
    const s = JSON.parse(raw) as Snapshot;
    if (s?.view?.shift?.length === 3 && s.aim?.shift?.length === 3 && s.hand?.length === 3) apply(s);
  } catch { /* 读不到就用默认 */ }
}
load();

// ───────────── 面板 ─────────────

const inputs: { p: Param; range: HTMLInputElement; num: HTMLInputElement }[] = [];
{
  const host = $('params');
  let group = '';
  for (const p of PARAMS) {
    if (p.group !== group) {
      group = p.group;
      const h = document.createElement('h2');
      h.textContent = group;
      if (group === '左手') h.innerHTML = '左手 <small>托枪位置，改了重建</small>';
      host.appendChild(h);
    }
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('label');
    label.textContent = p.label + (p.angle ? '°' : '');
    const range = document.createElement('input');
    range.type = 'range';
    const num = document.createElement('input');
    num.type = 'number';
    for (const el of [range, num]) { el.min = String(p.min); el.max = String(p.max); el.step = String(p.step); }
    const onInput = (src: HTMLInputElement): void => {
      const n = Number(src.value);
      if (!Number.isFinite(n)) return;
      p.set(p.angle ? n * DEG : n);
      (src === range ? num : range).value = String(n);
      changed(p.rebuild === true);
    };
    range.addEventListener('input', () => onInput(range));
    num.addEventListener('input', () => onInput(num));
    // 滚轮在滑块上微调一格
    range.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      range.value = String(Number(range.value) + (ev.deltaY < 0 ? 1 : -1) * p.step);
      onInput(range);
    }, { passive: false });
    row.append(label, range, num);
    host.appendChild(row);
    inputs.push({ p, range, num });
  }
}
function refreshInputs(): void {
  for (const { p, range, num } of inputs) range.value = num.value = String(shown(p));
}
function refreshOut(): void {
  ($('out') as HTMLTextAreaElement).value = paramText();
  ($('game') as HTMLAnchorElement).href = gameUrl();
}
let rebuildTimer = 0;
function changed(rebuild: boolean): void {
  refreshOut();
  save();
  if (rebuild) {
    clearTimeout(rebuildTimer);
    rebuildTimer = window.setTimeout(rebuildGun, 120);
  }
}
let toastTimer = 0;
function toast(msg: string): void {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').textContent = ''; }, 2400);
}

$('showConcept').addEventListener('change', (ev) => $('concept').classList.toggle('hidden', !(ev.target as HTMLInputElement).checked));
$('reset').addEventListener('click', () => { apply(DEFAULTS); refreshInputs(); changed(true); toast('已恢复为代码里的默认值'); });
$('copy').addEventListener('click', async () => {
  const text = paramText();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = $('out') as HTMLTextAreaElement;
    ta.select();
    document.execCommand('copy');
  }
  toast('已复制，直接粘贴发给我就行');
});

// ───────────── 第一人称 ─────────────

const params = new URLSearchParams(location.search);
const hero = HEROES.find((h) => h.id === (params.get('hero') ?? 'bear')) ?? HEROES[0];
await Promise.all([AssetLibrary.preload(), styledPending('flamer') ?? Promise.resolve()]);
const game = new Game();
const ctx = game.ctx;
ctx.player.resetForRun(hero);
const vm = new Viewmodel(ctx);
vm.init();
vm.setVisible(true);
const state = createViewmodelState();
const { renderer, viewScene, viewCamera } = ctx;
function fitRenderer(): void {
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  viewCamera.aspect = W / H;
  viewCamera.updateProjectionMatrix();
}
fitRenderer();
window.addEventListener('resize', fitRenderer); // Game 自己的 resize 按窗口大小设渲染尺寸，这里再改回来

const backdrop = await new THREE.TextureLoader().loadAsync(BACKDROP).catch(() => null);
if (backdrop) backdrop.colorSpace = THREE.SRGBColorSpace;
const plain = new THREE.Color(0x58606e);
const setBackground = (): void => { viewScene.background = ($('plainBg') as HTMLInputElement).checked || !backdrop ? plain : backdrop; };
setBackground();
$('plainBg').addEventListener('change', setBackground);

const def = getWeaponDef('flamer');
let uid = 9100;
function rebuildGun(): void {
  const inst: WeaponInstance = { uid: ++uid, defId: def.id, rarity: 0, element: def.element, level: 0, mag: def.mag, reserve: 280, affixes: [] };
  vm.setWeapon(inst);
  vm.prune([inst]);
  const keep = state.aimT;
  for (let f = 0; f < 90; f++) vm.update(1 / 60, state); // 掏枪的抬起动作直接走完
  state.aimT = keep;
}
rebuildGun();
refreshInputs();
refreshOut();
$('loading').remove();

// 画面上按住左键开火、右键开镜
const view = $('view') as HTMLCanvasElement;
const g2 = view.getContext('2d')!;
let mouseFire = false, mouseAim = false;
view.addEventListener('contextmenu', (ev) => ev.preventDefault());
view.addEventListener('mousedown', (ev) => { if (ev.button === 0) mouseFire = true; if (ev.button === 2) mouseAim = true; });
window.addEventListener('mouseup', (ev) => { if (ev.button === 0) mouseFire = false; if (ev.button === 2) mouseAim = false; });

let reloadT = -1;
const RELOAD_SECONDS = 2.2;
$('reload').addEventListener('click', () => { reloadT = 0; });

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const aiming = mouseAim || ($('aim') as HTMLInputElement).checked;
  const firing = mouseFire || ($('fire') as HTMLInputElement).checked;
  state.aimT += ((aiming ? 1 : 0) - state.aimT) * (1 - Math.exp(-dt * 12));
  // 按射速一发一发地打（全自动武器游戏里 s.firing 不置位，靠 sinceShot 归零判断「刚射出一发」）
  state.sinceShot += dt;
  if (firing && state.sinceShot >= 1 / def.fireRate) state.sinceShot = 0;
  state.firing = false;
  if (reloadT >= 0) {
    reloadT += dt;
    state.reloading = reloadT < RELOAD_SECONDS;
    state.reloadP = Math.min(1, reloadT / RELOAD_SECONDS);
    state.shellMode = false;
    if (!state.reloading) reloadT = -1;
  }
  vm.update(dt, state);
  renderer.clear(); // Game 把 autoClear 关了（自己分层清），不清的话上一帧的深度留着，枪身上全是条纹
  renderer.render(viewScene, viewCamera);
  g2.drawImage(renderer.domElement, 0, 0, W, H);
  // 准星（截图里的准星很小，再描一个醒目的）
  g2.strokeStyle = 'rgba(255,255,255,0.85)';
  g2.lineWidth = 2;
  g2.beginPath();
  g2.moveTo(W / 2 - 12, H / 2); g2.lineTo(W / 2 - 4, H / 2);
  g2.moveTo(W / 2 + 4, H / 2); g2.lineTo(W / 2 + 12, H / 2);
  g2.moveTo(W / 2, H / 2 - 12); g2.lineTo(W / 2, H / 2 - 4);
  g2.moveTo(W / 2, H / 2 + 4); g2.lineTo(W / 2, H / 2 + 12);
  g2.stroke();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(window as unknown as { __zqtune: unknown }).__zqtune = { vm, ctx, state, text: paramText, gameUrl, snapshot, apply: (s: Snapshot) => { apply(s); refreshInputs(); changed(true); } };
