/**
 * 雷泽夔鼓 · 4-A 虎座的实机样片检视页（drum-lab.html）。场景在 src/world/drum/tigerStand.ts。
 * 组装照第四章进正式游戏的那一层（plateau/stage/layer.ts）：半球光 + 低角度主光（柔光影子）、雷暴天气（plateau/weather.ts）、出图后期（FilmPost）。
 * 和那一层不同的两处：不开天空环境光（SkyAmbient 从天空球取环境光，这里头顶是朱漆的鼓肚子，不是天：半球光的天色就是鼓肚子的反光）；
 * 不下雨（鼓底下是干的）。
 * 倒数（全章规则「雷落鼓响」）：鼓沿一圈铜钉 3.5 秒里一颗颗亮过去，亮满一圈起一次落雷（落在鼓外的水上），劈下来时水面起一圈电光往里推。
 * 截图：网址带 shots=http://127.0.0.1:<端口>（接收端 scripts/drum/shot_receiver.py），控制台里 await drum.shots()：
 * 画布换成概念图的尺寸（1536 × 1024），按 SHOTS 一个个机位推好、渲染、把画面 POST 过去。
 */
import * as THREE from 'three';
import { MouseLookFilter } from '../core/MouseLookFilter';
import { FILM_PLATEAU, FilmPost } from '../render/FilmPost';
import { TIGER, TIGER_VIEWS, buildTigerStand, type TigerView } from '../world/drum/tigerStand';
import { WORLD_UNIFORMS } from '../world/plateau/materials';
import { EYE, Walker } from '../world/plateau/walker';
import { Weather } from '../world/plateau/weather';
import { DragLook, lockPointerOrDrag } from './dragLook';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const canvas = $<HTMLCanvasElement>('view');
const t0 = performance.now();

// ───────────────────────────── 渲染器与光 ─────────────────────────────

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// 出图后期照第四章的（FILM_PLATEAU），曝光按 TIGER.light.exposure（鼓底整体比高原的露天暗，和概念图同区域比的明度定的）
const film = new FilmPost(renderer, { ...FILM_PLATEAU, exposure: TIGER.light.exposure });
if (params.get('post') === '0') film.enabled = false;

const L = TIGER.light;
const scene = new THREE.Scene();
const fog = new THREE.Fog(L.horizon, L.fog.near, L.fog.far);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 6000);
const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
const sun = new THREE.DirectionalLight(L.sun, L.sunIntensity);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 1200 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.5;
sun.shadow.intensity = 0.72;
// 水面的反光：镜面浅水把鼓外的天光反上去，鼓肚子（朝下）靠它亮起来。从下往上打、不投影
const bounce = new THREE.DirectionalLight(L.bounce, L.bounceIntensity);
bounce.position.set(0, -1, 0.35);
scene.add(hemi, sun, sun.target, bounce);

// ───────────────────────────── 场景 ─────────────────────────────

const reflectSize = (): [number, number] => {
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  return [Math.max(256, Math.round(s.x * 0.5)), Math.max(256, Math.round(s.y * 0.5))];
};
const stand = buildTigerStand(...reflectSize());
scene.add(stand.group, stand.sky);
const { water, terrain, world } = stand;

// 雷暴：天、雾、闪光照高原天气；不下雨（鼓底下是干的）；落雷只落在鼓外（离鼓心 200–260 m，镜头前方那半圈），由倒数起
const weather = new Weather({
  scene, sun, hemi, fog, clearFog: { color: fog.color.clone(), near: fog.near, far: fog.far }, stormFog: new THREE.Color(L.stormHorizon),
}, terrain, stand.conductors);
weather.builtinRain = false;
weather.autoStrike = false;
weather.boltScale = 9;
weather.stormy = params.get('storm') !== '0';
let strikeSeed = 3;
const srand = (): number => { strikeSeed = (strikeSeed * 16807) % 2147483647; return strikeSeed / 2147483647; };
weather.attract = () => {
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const a = Math.atan2(fwd.x, -fwd.z) + (srand() - 0.5) * 0.7, d = TIGER.rimR + 40 + srand() * 50;
  return new THREE.Vector3(Math.sin(a) * d, TIGER.water, -Math.cos(a) * d);
};
// 雷打在鼓外的水上：落点起一圈；同时鼓响、电顺着四条虎腿下来，从四只爪底下各推出一圈，扫过整个鼓底（全章规则「雷落鼓响」在 4-A 的样子）
weather.onStrike = at => {
  water.ring(at.x, at.z, 0.8);
  for (const [x, z] of stand.paws) water.ring(x, z, 1);
};
const buildMs = performance.now() - t0;

// ───────────────────────────── 行走与机位 ─────────────────────────────

const walker = new Walker(world, (x, z) => Math.hypot(x, z) - TIGER.playR, 12);
function goTo(v: TigerView): void {
  walker.fly = !v.walk;
  if (v.walk) walker.place(v.pos[0], v.pos[2]);
  else walker.feet.set(v.pos[0], v.pos[1], v.pos[2]);
  walker.lookAt(new THREE.Vector3(...v.look));
  camera.fov = v.fov ?? 72;
  camera.updateProjectionMatrix();
  showHint(`${v.name}${v.walk ? '' : '（飞行）'}`);
}
TIGER_VIEWS.forEach((v, i) => {
  const b = document.createElement('button');
  b.innerHTML = `<kbd>${i + 1}</kbd>${v.name}`;
  b.onclick = () => { goTo(v); canvas.focus(); };
  $('views').appendChild(b);
});

// ───────────────────────────── 输入 ─────────────────────────────

const keys = new Set<string>();
let jumpPressed = false, dashPressed = false;
addEventListener('keydown', e => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  keys.add(e.code);
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) jumpPressed = true; }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) dashPressed = true;
  if (e.code === 'KeyG' && !e.repeat) {
    walker.fly = !walker.fly;
    if (walker.fly) walker.feet.y += EYE; else walker.place(walker.feet.x, walker.feet.z);
    showHint(walker.fly ? '飞行模式' : '行走模式');
  }
  if (e.code === 'KeyP' && !e.repeat) setPost(!film.enabled);
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit && TIGER_VIEWS[+digit[1] - 1]) goTo(TIGER_VIEWS[+digit[1] - 1]);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const lookFilter = new MouseLookFilter();
let ignoreMouseUntil = 0;
function look(dx: number, dy: number): void {
  if (!dx && !dy) return;
  walker.yaw -= dx * 0.0022;
  walker.pitch = Math.max(-1.52, Math.min(1.52, walker.pitch - dy * 0.0022));
}
const drag = new DragLook(canvas, look, () => showHint('这个浏览器不让网页锁定鼠标：按住左键拖动转视角'));
canvas.addEventListener('click', () => { if (document.pointerLockElement !== canvas) void lockPointerOrDrag(canvas, drag); });
document.addEventListener('pointerlockchange', () => {
  lookFilter.reset();
  ignoreMouseUntil = document.pointerLockElement === canvas ? performance.now() + 50 : 0;
  if (document.pointerLockElement !== canvas) keys.clear();
});
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas || performance.now() < ignoreMouseUntil) return;
  const d = lookFilter.sample(e.movementX, e.movementY, e.timeStamp);
  look(d.x, d.y);
});
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  water.resize(...reflectSize());
});

let hintTimer = 0;
function showHint(text: string): void {
  const el = $('hint');
  el.textContent = text;
  el.style.opacity = '1';
  clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => { el.style.opacity = '0'; }, 2600);
}
function setPost(on: boolean): void {
  film.enabled = on;
  $<HTMLInputElement>('opt-post').checked = on;
  showHint(on ? '出图后期：开' : '出图后期：关（原样直出）');
}
$('toggle').onclick = () => {
  const c = $('panel').classList.toggle('collapsed');
  $('toggle').textContent = c ? '展开' : '收起';
};
$<HTMLInputElement>('opt-storm').checked = weather.stormy;
$<HTMLInputElement>('opt-storm').onchange = e => { weather.stormy = (e.target as HTMLInputElement).checked; };
$<HTMLInputElement>('opt-post').checked = film.enabled;
$<HTMLInputElement>('opt-post').onchange = e => setPost((e.target as HTMLInputElement).checked);
if (params.has('capture')) document.body.classList.add('capture');

// ───────────────────────────── 主循环 ─────────────────────────────

/** 倒数：一圈铜钉 3.5 s 亮满 → 落雷预警（1.2 s 后劈）→ 熄掉、隔 2.3 s 再来 */
const CYCLE = 7, SWEEP = 3.5;
let time = 0, cycleT = 0;
const ahead = new THREE.Vector3(), shadowCenter = new THREE.Vector3();

function tick(dt: number, render: boolean): void {
  time += dt;
  WORLD_UNIFORMS.uTime.value = time;
  const settled = lookFilter.flush(performance.now());
  look(settled.x, settled.y);
  const fly = walker.fly;
  walker.update(dt, {
    forward: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
    right: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    up: fly ? (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0) : 0,
    jump: jumpPressed && !fly, dash: dashPressed && !fly, fast: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  });
  jumpPressed = dashPressed = false;
  walker.eye(camera.position);
  camera.rotation.set(walker.pitch, walker.yaw, 0, 'YXZ');
  stand.sky.position.copy(camera.position);
  // 阴影中心取镜头前方 60 m，按 8 m 吸附
  const fwd = camera.getWorldDirection(ahead).setY(0);
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
  ahead.copy(fwd.normalize()).multiplyScalar(60).add(camera.position);
  shadowCenter.set(Math.round(ahead.x / 8) * 8, 0, Math.round(ahead.z / 8) * 8);
  sun.target.position.copy(shadowCenter);
  sun.position.copy(shadowCenter).addScaledVector(L.sunDir, 500);
  // 倒数
  if (weather.stormy && weather.level > 0.6) {
    const before = cycleT;
    cycleT = (cycleT + dt) % CYCLE;
    stand.setCountdown(Math.min(1, cycleT / SWEEP) * (cycleT < SWEEP + 1.2 ? 1 : Math.max(0, 1 - (cycleT - SWEEP - 1.2) * 2)));
    if (before < SWEEP && cycleT >= SWEEP) weather.strikeNow(camera.position);
  } else stand.setCountdown(0);
  weather.update(dt, camera.position);
  // 主光：Weather 雷暴满档会把太阳压到两成。样片要的是「雷暴在鼓外，鼓底下还斜透进一道低角度的光」：只压三成五
  sun.intensity = L.sunIntensity * (1 - 0.35 * weather.level);
  // 闪光：高原天气按 20–110 m 外落雷定的，满档会把天整个漂白；这里雷落在鼓外 300 m，只留四成
  WORLD_UNIFORMS.uFlash.value *= 0.4;
  water.update(fog);
  stand.update(dt, time);
  if (render) film.render(scene, camera, dt);
}

let fpsAcc = 0, fpsN = 0, hudT = 0;
function hud(dt: number): void {
  fpsAcc += dt; fpsN++; hudT += dt;
  if (hudT < 0.3) return;
  const fps = fpsN / Math.max(1e-3, fpsAcc);
  fpsAcc = 0; fpsN = 0; hudT = 0;
  const f = walker.feet, r = Math.hypot(f.x, f.z);
  $('hud').innerHTML = `<b>4-A 虎座 · 样片</b>\n离鼓心 ${r.toFixed(0)} m　脚下 ${(f.y - (walker.fly ? EYE : 0)).toFixed(1)} m${walker.fly ? '　飞行' : ''}\n雷暴 ${(weather.level * 100).toFixed(0)}%`;
  const info = renderer.info.render;
  $('perf').textContent = `${fps.toFixed(0)} FPS　绘制 ${info.calls} 次　${(info.triangles / 1000).toFixed(0)}k 三角形\n生成 ${buildMs.toFixed(0)} ms　网格 ${stand.stats.meshes}　碰撞体 ${world.list.length}`;
}

let last = performance.now(), running = true;
function frame(now: number): void {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (running) {
    tick(dt, true);
    hud(dt);
  }
  requestAnimationFrame(frame);
}

goTo(TIGER_VIEWS.find(v => v.id === params.get('view')) ?? TIGER_VIEWS[0]);
$('loading').textContent = '正在编译着色器…';
await film.compileScene(scene, camera);
$('loading').remove();
showHint('点击画面开始 · WASD 移动 · G 飞行 · 1–9 机位');
requestAnimationFrame(frame);

/**
 * 截图机位：view = 机位（TIGER_VIEWS），cycle = 倒数停在第几秒（0..7：3.5 s 亮满一圈、再 1.2 s 劈下来），after = 停好以后再推几秒，post = 出图后期
 */
const SHOTS = [
  { name: '4-A_key', view: 'key', cycle: 0.2, after: 0.3 },
  { name: '4-A_key_countdown', view: 'key', cycle: 2.4, after: 0.3 },
  { name: '4-A_key_bolt', view: 'key', cycle: 3.46, after: 1.26 },
  { name: '4-A_key_ring', view: 'key', cycle: 3.4, after: 2.6 },
  { name: '4-A_paw', view: 'paw', cycle: 0.2, after: 0.3 },
  { name: '4-A_chain', view: 'chain', cycle: 0.2, after: 0.3 },
  { name: '4-A_hole', view: 'hole', cycle: 0.2, after: 0.3 },
  { name: '4-A_up', view: 'up', cycle: 0.2, after: 0.3 },
  { name: '4-A_key_nopost', view: 'key', cycle: 0.2, after: 0.3, post: false },
];

/** 按 SHOTS 拍一轮，POST 给接收端（网址的 shots 参数）；返回每张的文件名和这一帧的渲染耗时 */
async function shots(w = 1536, h = 1024): Promise<{ name: string; ms: number }[]> {
  const server = params.get('shots');
  if (!server) throw new Error('网址要带 shots=http://127.0.0.1:<端口>（scripts/drum/shot_receiver.py）');
  running = false;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  water.resize(...reflectSize());
  simulate(5);
  const out: { name: string; ms: number }[] = [];
  for (const s of SHOTS) {
    film.enabled = s.post !== false;
    const v = TIGER_VIEWS.find(x => x.id === s.view)!;
    goTo(v);
    cycleT = s.cycle;
    simulate(s.after);
    const t = performance.now();
    film.render(scene, camera, 1 / 30);
    const ms = performance.now() - t;
    // 渲染完同一个任务里取画面（画布没开 preserveDrawingBuffer）
    const url = canvas.toDataURL('image/png');
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
    await fetch(`${server}/save?name=${s.name}.png`, { method: 'POST', body: bytes });
    out.push({ name: s.name, ms: Math.round(ms * 10) / 10 });
  }
  film.enabled = true;
  running = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  dispatchEvent(new Event('resize'));
  return out;
}

/** 按固定步长推进 seconds 秒（后台页面没有 rAF：截图脚本用） */
function simulate(seconds: number, step = 1 / 30, render = false): void {
  for (let t = 0; t < seconds - 1e-9; t += step) tick(step, render);
}

Object.assign(window, {
  drum: {
    ready: true, scene, camera, renderer, film, weather, walker, stand, views: TIGER_VIEWS.map(v => v.id),
    goTo: (id: string): boolean => { const v = TIGER_VIEWS.find(x => x.id === id); if (!v) return false; goTo(v); return true; },
    simulate, shots,
    /** 倒数停在某一刻（0..CYCLE 秒）：截图要拍「铜钉亮到一半」「刚劈下来」时用 */
    setCycle: (t: number): void => { cycleT = t; },
    render: (): void => { film.render(scene, camera, 1 / 30); },
  },
});
