/**
 * 新画风枪模的第一人称调参页（gun-tune.html；2026-12-02，照朱雀的 zhuque-tune.html 做成通用的）：
 * 滑块实时改 weapons/styled/StyledWeapons 里这把枪的腰射摆位（XXX_VIEW：大小 / 位置 / 转角）和开镜摆位（XXX_AIM），
 * 背景是 1-1 的游戏截图（带 HUD 和准星），侧栏放设计稿对照；调好后「复制参数」发回来写进代码。
 *
 *   /gun-tune.html?gun=arcchain|glaive|smg|revolver&hero=bear|fox|falcon
 *
 * 能看的状态：开镜、开火（按射速一发一发打）、空仓、播放换弹（按这把枪的换弹时长走完整套分镜）、播放拔枪。
 * 渲染借 Game 的渲染器、第一人称场景与灯光（和游戏里同一套卡通材质 + 描边），没有游戏里的泛光后处理。
 * 参数存在本浏览器的 localStorage（每把枪一个键），刷新不丢；window.__guntune.text() 取当前参数文本。
 * 朱雀吐息有自己的页（多一组左手和宽度）：zhuque-tune.html。
 */
import * as THREE from 'three';
import { Game } from '../core/Game';
import type { WeaponInstance } from '../core/types';
import { HEROES } from '../player/Heroes';
import { getWeaponDef } from '../weapons/WeaponDefs';
import { WEAPON_HANDLING } from '../weapons/WeaponHandling';
import { Viewmodel, createViewmodelState } from '../weapons/Viewmodel';
import { AssetLibrary } from '../assets/AssetLibrary';
import { MOON_AIM, MOON_VIEW, TESLA_AIM, TESLA_VIEW, styledPending } from '../weapons/styled/StyledWeapons';
import { CICADA_AIM, CICADA_VIEW } from '../weapons/styled/JadeCicada';
import { BAGUA_AIM, BAGUA_VIEW } from '../weapons/styled/BaguaRevolver';

type Vec3 = [number, number, number];
interface View { scale: number; shift: Vec3; yaw: number; pitch: number; roll: number }
interface Aim { shift: Vec3; yaw: number; pitch: number; roll: number }
interface Spec {
  title: string;
  view: View;
  aim: Aim;
  /** 代码里的常量名（复制出来的参数文本用）、靶场页网址上的临时覆盖参数名 */
  names: [string, string];
  query: [string, string];
  concept: string;
  hint: string;
}
const SPECS: Record<string, Spec> = {
  arcchain: {
    title: '连珠雷铳（特斯拉连弧铳）', view: TESLA_VIEW, aim: TESLA_AIM, names: ['TESLA_VIEW', 'TESLA_AIM'], query: ['tfview', 'tfaim'],
    concept: '/docs/art/concepts/weapon-structures/连珠雷铳-特斯拉连弧铳.jpg',
    hint: '左手托前下方的 D 形支架（握点在枪模里，跟着枪走，不单独调）。',
  },
  glaive: {
    title: '回雪环刃（月轮法器）', view: MOON_VIEW, aim: MOON_AIM, names: ['MOON_VIEW', 'MOON_AIM'], query: ['mrview', 'mraim'],
    concept: '/docs/art/concepts/weapon-structures/回雪环刃-月轮法器.jpg',
    hint: '单手武器，只有右手。',
  },
  smg: {
    title: '蜂鸣冲锋枪（玉蝉）', view: CICADA_VIEW, aim: CICADA_AIM, names: ['CICADA_VIEW', 'CICADA_AIM'], query: ['cdview', 'cdaim'],
    concept: '/docs/art/concepts/weapon-structures/蜂鸣冲锋枪-玉蝉.jpg',
    hint: '狐的初始武器。左手托蝉前足抱着的铜枝，蝉尾的蜜囊是弹匣（余弹看囊里的蜜）。',
  },
  revolver: {
    title: '赤铜左轮（八卦转轮铳）', view: BAGUA_VIEW, aim: BAGUA_AIM, names: ['BAGUA_VIEW', 'BAGUA_AIM'], query: ['bgview', 'bgaim'],
    concept: '/docs/art/review/jade-bagua/revolver-ingame.jpg',
    hint: '隼的初始武器。八卦盘背朝镜头，最底下那一卦对着枪管；左手托在右拳下。',
  },
};

const params = new URLSearchParams(location.search);
const gunId = params.get('gun') && SPECS[params.get('gun')!] ? params.get('gun')! : 'arcchain';
const spec = SPECS[gunId];
const VIEW = spec.view, AIM = spec.aim;

const W = 1280, H = 720;
/** 本浏览器存参数的键：模型或默认值换过一版就换版本号（旧存档叠在新默认值上会错） */
const STORE = `gunTune.${gunId}.v2`; // v2：2026-12-04 腰射 / 开镜的默认值都换了（开镜位移是叠在腰射上的，旧存档的开镜配不上新腰射）
const BACKDROP = encodeURI('/docs/art/concepts/weapon-structures/ingame/第一人称调参背景-1-1.jpg');
const DEG = Math.PI / 180;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ───────────── 参数表 ─────────────

interface Snapshot { view: View; aim: Aim }
const snapshot = (): Snapshot => structuredClone({ view: VIEW, aim: AIM });
/** 原地写回（数组按元素改，滑块绑定的数组引用不变） */
function apply(s: Snapshot): void {
  VIEW.scale = s.view.scale; VIEW.yaw = s.view.yaw; VIEW.pitch = s.view.pitch; VIEW.roll = s.view.roll;
  VIEW.shift.splice(0, 3, ...s.view.shift);
  AIM.yaw = s.aim.yaw; AIM.pitch = s.aim.pitch; AIM.roll = s.aim.roll;
  AIM.shift.splice(0, 3, ...s.aim.shift);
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
  /** 改了要重建模型（大小在建模型时读） */
  rebuild?: boolean;
}
const vec = (a: number[], i: number): Pick<Param, 'get' | 'set'> => ({ get: () => a[i], set: (v: number) => { a[i] = v; } });
const HIP = '腰射', ADS = '开镜（位置叠在腰射上，转角是开镜时的值）';
const PARAMS: Param[] = [
  { group: HIP, label: '大小', get: () => VIEW.scale, set: (v) => { VIEW.scale = v; }, min: 0.5, max: 1.8, step: 0.01, rebuild: true },
  { group: HIP, label: '左右', ...vec(VIEW.shift, 0), min: -0.4, max: 0.4, step: 0.005 },
  { group: HIP, label: '上下', ...vec(VIEW.shift, 1), min: -0.4, max: 0.4, step: 0.005 },
  { group: HIP, label: '前后', ...vec(VIEW.shift, 2), min: -0.4, max: 0.5, step: 0.005 },
  { group: HIP, label: '偏航', get: () => VIEW.yaw, set: (v) => { VIEW.yaw = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: HIP, label: '俯仰', get: () => VIEW.pitch, set: (v) => { VIEW.pitch = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: HIP, label: '横滚', get: () => VIEW.roll, set: (v) => { VIEW.roll = v; }, min: -80, max: 80, step: 0.5, angle: true },
  { group: ADS, label: '左右', ...vec(AIM.shift, 0), min: -0.5, max: 0.5, step: 0.005 },
  { group: ADS, label: '上下', ...vec(AIM.shift, 1), min: -0.5, max: 0.5, step: 0.005 },
  { group: ADS, label: '前后', ...vec(AIM.shift, 2), min: -0.5, max: 0.5, step: 0.005 },
  { group: ADS, label: '偏航', get: () => AIM.yaw, set: (v) => { AIM.yaw = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: ADS, label: '俯仰', get: () => AIM.pitch, set: (v) => { AIM.pitch = v; }, min: -60, max: 60, step: 0.5, angle: true },
  { group: ADS, label: '横滚', get: () => AIM.roll, set: (v) => { AIM.roll = v; }, min: -80, max: 80, step: 0.5, angle: true },
];

const round = (v: number, d = 3): number => Number(v.toFixed(d));
const shown = (p: Param): number => (p.angle ? round(p.get() / DEG, 1) : round(p.get(), 3));

function paramText(): string {
  const r = (n: number): number => round(n, 3);
  return [
    `${spec.names[0]} = { scale: ${r(VIEW.scale)}, shift: [${VIEW.shift.map(r).join(', ')}], yaw: ${r(VIEW.yaw)}, pitch: ${r(VIEW.pitch)}, roll: ${r(VIEW.roll)} }`,
    `${spec.names[1]} = { shift: [${AIM.shift.map(r).join(', ')}], yaw: ${r(AIM.yaw)}, pitch: ${r(AIM.pitch)}, roll: ${r(AIM.roll)} }`,
  ].join('\n');
}
/** 靶场页带上这组参数（正式的光照、泛光、开火和换弹都是真的） */
function rangeUrl(): string {
  const r = (n: number): number => round(n, 3);
  const q = new URLSearchParams({
    weapon: gunId,
    [spec.query[0]]: [VIEW.scale, ...VIEW.shift, VIEW.yaw, VIEW.pitch, VIEW.roll].map(r).join(','),
    [spec.query[1]]: [...AIM.shift, AIM.yaw, AIM.pitch, AIM.roll].map(r).join(','),
  });
  return `/range.html?${q.toString()}`;
}

function save(): void {
  try { localStorage.setItem(STORE, JSON.stringify(snapshot())); } catch { /* 无痕窗口等：不存也能用 */ }
}
function load(): void {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return;
    const s = JSON.parse(raw) as Snapshot;
    if (s?.view?.shift?.length === 3 && s.aim?.shift?.length === 3) apply(s);
  } catch { /* 读不到就用默认 */ }
}
load();

// ───────────── 面板 ─────────────

document.title = `${spec.title} · 调参`;
$('title').textContent = `${spec.title} · 第一人称调参`;
($('concept') as HTMLImageElement).src = encodeURI(spec.concept);
$('gunHint').textContent = spec.hint;
for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('#guns a'))) a.classList.toggle('cur', a.dataset.gun === gunId);

const inputs: { p: Param; range: HTMLInputElement; num: HTMLInputElement }[] = [];
{
  const host = $('params');
  let group = '';
  for (const p of PARAMS) {
    if (p.group !== group) {
      group = p.group;
      const h = document.createElement('h2');
      h.textContent = group;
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
  ($('game') as HTMLAnchorElement).href = rangeUrl();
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

const hero = HEROES.find((h) => h.id === (params.get('hero') ?? 'bear')) ?? HEROES[0];
await Promise.all([AssetLibrary.preload(), styledPending(gunId) ?? Promise.resolve()]);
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

const def = getWeaponDef(gunId);
const handling = WEAPON_HANDLING[gunId];
let uid = 9100;
function rebuildGun(): void {
  const inst: WeaponInstance = { uid: ++uid, defId: def.id, rarity: 0, element: def.element, level: 0, mag: def.mag, reserve: def.reserve, affixes: [] };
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

/** 换弹、拔枪各自走到第几秒（负数 = 没在播）；弹匣余量（空仓开关 / 打掉的发数 / 换弹加弹改它） */
let reloadT = -1, drawT = -1, ammo = def.mag;
/** 切枪的抬起时长（秒，同游戏里的后半段） */
const RAISE = 0.21;
$('reload').addEventListener('click', () => { reloadT = 0; drawT = -1; });
$('draw').addEventListener('click', () => { drawT = 0; reloadT = -1; state.reloading = false; });
$('empty').addEventListener('change', (ev) => { ammo = (ev.target as HTMLInputElement).checked ? 0 : def.mag; });
/** 回雪环刃：掷出后架上空着的秒数（同 arsenal/GlaiveReturn 的 RackDelay）、掷出多久后算接回一枚 */
const RACK_DELAY = 0.22, CATCH_AFTER = 1.3;
let catchAt = -1, clock = 0;

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  // 游戏时钟这里没人推（没跑 Game 的主循环）：枪模上按时间走的动画（拔枪计时、冰晶起伏、空仓闪烁）靠它
  ctx.time.now += dt;
  ctx.time.dt = dt;
  const aiming = mouseAim || ($('aim') as HTMLInputElement).checked;
  const firing = (mouseFire || ($('fire') as HTMLInputElement).checked) && reloadT < 0 && drawT < 0;
  state.aimT += ((aiming ? 1 : 0) - state.aimT) * (1 - Math.exp(-dt * 12));
  // 按射速一发一发地打（半自动 / 全自动武器游戏里 s.firing 不置位，靠 sinceShot 归零判断「刚射出一发」）
  state.sinceShot += dt;
  if (firing && ammo > 0 && state.sinceShot >= 1 / def.fireRate) {
    state.sinceShot = 0;
    ammo--;
    if (def.projectile?.returnAfter) catchAt = clock + CATCH_AFTER; // 环刃：过一会儿接回来、退一发
    else if (ammo <= 0 && !($('empty') as HTMLInputElement).checked) reloadT = 0.35; // 打空了自己换弹（留一小会儿看空仓）
  }
  state.firing = false;
  state.sinceCatch = (state.sinceCatch ?? 99) + dt;
  if (catchAt >= 0 && clock >= catchAt) {
    catchAt = -1;
    if (!($('empty') as HTMLInputElement).checked) ammo = Math.min(def.mag, ammo + 1);
    state.sinceCatch = 0;
  }
  if (reloadT >= 0) {
    reloadT += dt;
    const p = Math.max(0, reloadT - 0.35) / def.reloadTime;
    state.reloading = reloadT >= 0.35 && p < 1;
    state.reloadP = Math.min(1, p);
    state.shellMode = false;
    // 加弹和游戏里是同一下（持握表的 loadAt）
    if (p >= (handling?.loadAt ?? 0.78)) { ammo = def.mag; ($('empty') as HTMLInputElement).checked = false; }
    if (p >= 1) reloadT = -1;
  }
  // 拔枪：先沉到底一帧（枪模据此从头演一遍），再用切枪的时长抬上来
  if (drawT >= 0) {
    state.lowerT = drawT <= 0 ? 1 : Math.max(0, 1 - (drawT - dt) / RAISE);
    drawT += dt;
    if (drawT > 1.2) { drawT = -1; state.lowerT = 0; }
  }
  state.ammoFrac = ammo / def.mag;
  state.bladeOut = !!def.projectile?.returnAfter && (ammo <= 0 || state.sinceShot < RACK_DELAY);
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
  $('ammo').textContent = `弹匣 ${ammo} / ${def.mag}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(window as unknown as { __guntune: unknown }).__guntune = {
  vm, ctx, state, gunId, text: paramText, rangeUrl, snapshot, frame,
  apply: (s: Snapshot) => { apply(s); refreshInputs(); changed(true); },
};
