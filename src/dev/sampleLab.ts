/**
 * 后三章场景重做 v4 的实机样片检视页（sample-lab.html?map=<图>）。样片登记在 src/world/samples/index.ts。
 * 组装照第四章进正式游戏的那一层（plateau/stage/layer.ts）：半球光 + 一盏投影的主光（柔光影子）+ 出图后期（FilmPost，曝光按样片的光），
 * 天、雾、补光和场景里会动的东西归样片自己。走路照第四章的规矩（plateau/walker.ts）。
 * 截图：网址带 shots=http://127.0.0.1:<端口>（接收端 scripts/drum/shot_receiver.py），控制台里 await sample.shots()：
 * 画布换成概念图的尺寸（1536 × 1024），按样片的 shots 一个个机位推好、渲染、把画面 POST 过去。
 */
import * as THREE from 'three';
import { MouseLookFilter } from '../core/MouseLookFilter';
import { FILM_PLATEAU, FilmPost } from '../render/FilmPost';
import { SAMPLES } from '../world/samples';
import type { SampleShot, SampleView } from '../world/samples/types';
import { WORLD_UNIFORMS } from '../world/plateau/materials';
import { EYE, Walker } from '../world/plateau/walker';
import { DragLook, lockPointerOrDrag } from './dragLook';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const id = params.get('map') ?? '2-1';
const entry = SAMPLES[id];
$('maps').innerHTML = Object.entries(SAMPLES).map(([k, v]) => `<a href="?map=${k}" class="${k === id ? 'on' : ''}">${v.name}</a>`).join('');
if (!entry) {
  $('loading').textContent = `没有样片 ${id}（有：${Object.keys(SAMPLES).join('、')}）`;
  throw new Error(`没有样片 ${id}`);
}
const mod = await entry.load();
const canvas = $<HTMLCanvasElement>('view');
const t0 = performance.now();

// ───────────────────────────── 渲染器与光 ─────────────────────────────

const L = mod.light;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const film = new FilmPost(renderer, { ...FILM_PLATEAU, exposure: L.exposure });
if (params.get('post') === '0') film.enabled = false;

const scene = new THREE.Scene();
const fog = new THREE.Fog(L.horizon, L.fog.near, L.fog.far);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 6000);
const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
const sun = new THREE.DirectionalLight(L.sun, L.sunIntensity);
const reach = L.shadowReach ?? 170;
sun.castShadow = L.castShadow !== false;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: 1400 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.5;
sun.shadow.intensity = 0.72;
scene.add(hemi, sun, sun.target);
if (L.bounce) {
  const b = new THREE.DirectionalLight(L.bounce.color, L.bounce.intensity);
  b.position.set(-L.bounce.dir[0], -L.bounce.dir[1], -L.bounce.dir[2]);
  scene.add(b);
}

const reflectSize = (): [number, number] => {
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  return [Math.max(256, Math.round(s.x * 0.5)), Math.max(256, Math.round(s.y * 0.5))];
};
const sample = mod.build({ scene, camera, renderer, sun, hemi, fog, reflectSize });
scene.add(sample.group, sample.sky);
const buildMs = performance.now() - t0;
document.title = `${sample.title} · 实机样片`;
$('title').textContent = sample.title;
$('subtitle').textContent = sample.subtitle;

// ───────────────────────────── 行走与机位 ─────────────────────────────

const walker = new Walker(sample.world, sample.bound, 12);
function goTo(v: SampleView): void {
  walker.fly = !v.walk;
  if (v.walk) walker.place(v.pos[0], v.pos[2]);
  else walker.feet.set(v.pos[0], v.pos[1], v.pos[2]);
  walker.lookAt(new THREE.Vector3(...v.look));
  camera.fov = v.fov ?? 72;
  camera.updateProjectionMatrix();
  showHint(`${v.name}${v.walk ? '' : '（飞行）'}`);
}
sample.views.forEach((v, i) => {
  const b = document.createElement('button');
  b.innerHTML = `<kbd>${i + 1}</kbd>${v.name}`;
  b.onclick = () => { goTo(v); canvas.focus(); };
  $('views').appendChild(b);
});
for (const o of sample.options ?? []) {
  const label = document.createElement('label');
  label.innerHTML = `<input type="checkbox"${o.value ? ' checked' : ''}> ${o.label}`;
  label.querySelector('input')!.onchange = e => o.set((e.target as HTMLInputElement).checked);
  $('options').prepend(label);
}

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
  if (digit && sample.views[+digit[1] - 1]) goTo(sample.views[+digit[1] - 1]);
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
  sample.resize?.();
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
$<HTMLInputElement>('opt-post').checked = film.enabled;
$<HTMLInputElement>('opt-post').onchange = e => setPost((e.target as HTMLInputElement).checked);
if (params.has('capture')) document.body.classList.add('capture');

// ───────────────────────────── 主循环 ─────────────────────────────

let time = 0;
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
  sample.sky.position.copy(camera.position);
  // 阴影中心取镜头前方 60 m，按 8 m 吸附
  const fwd = camera.getWorldDirection(ahead).setY(0);
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
  ahead.copy(fwd.normalize()).multiplyScalar(60).add(camera.position);
  shadowCenter.set(Math.round(ahead.x / 8) * 8, 0, Math.round(ahead.z / 8) * 8);
  sun.target.position.copy(shadowCenter);
  sun.position.copy(shadowCenter).addScaledVector(L.sunDir, 600);
  sample.update(dt, time);
  if (render) film.render(scene, camera, dt);
}

let fpsAcc = 0, fpsN = 0, hudT = 0;
function hud(dt: number): void {
  fpsAcc += dt; fpsN++; hudT += dt;
  if (hudT < 0.3) return;
  const fps = fpsN / Math.max(1e-3, fpsAcc);
  fpsAcc = 0; fpsN = 0; hudT = 0;
  const f = walker.feet;
  const extra = sample.hud?.() ?? '';
  $('hud').innerHTML = `<b>${sample.title} · 样片</b>\nx ${f.x.toFixed(0)}　z ${f.z.toFixed(0)}　脚下 ${(f.y - (walker.fly ? EYE : 0)).toFixed(1)} m${walker.fly ? '　飞行' : ''}${extra ? `\n${extra}` : ''}`;
  const info = renderer.info.render;
  $('perf').textContent = `${fps.toFixed(0)} FPS　绘制 ${info.calls} 次　${(info.triangles / 1000).toFixed(0)}k 三角形\n生成 ${buildMs.toFixed(0)} ms　网格 ${sample.stats.meshes}　碰撞体 ${sample.world.list.length}`;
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

goTo(sample.views.find(v => v.id === params.get('view')) ?? sample.views[0]);
$('loading').textContent = '正在编译着色器…';
await film.compileScene(scene, camera);
$('loading').remove();
showHint('点击画面开始 · WASD 移动 · G 飞行 · 1–9 机位');
requestAnimationFrame(frame);

/** 按固定步长推进 seconds 秒（后台页面没有 rAF：截图、计时用） */
function simulate(seconds: number, step = 1 / 30, render = false): void {
  for (let t = 0; t < seconds - 1e-9; t += step) tick(step, render);
}

/** 按样片的 shots 拍一轮，POST 给接收端（网址的 shots 参数）；返回拍了哪几张 */
async function shots(w = 1536, h = 1024, only?: string[]): Promise<string[]> {
  const server = params.get('shots');
  if (!server) throw new Error('网址要带 shots=http://127.0.0.1:<端口>（scripts/drum/shot_receiver.py）');
  running = false;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  sample.resize?.();
  simulate(5);
  const out: string[] = [];
  for (const s of sample.shots as SampleShot[]) {
    if (only && !only.includes(s.name)) continue;
    film.enabled = s.post !== false;
    goTo(sample.views.find(x => x.id === s.view)!);
    sample.prepareShot?.(s);
    simulate(s.after);
    film.render(scene, camera, 1 / 30);
    // 渲染完同一个任务里取画面（画布没开 preserveDrawingBuffer）
    const url = canvas.toDataURL('image/png');
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
    await fetch(`${server}/save?name=${s.name}.png`, { method: 'POST', body: bytes });
    out.push(s.name);
  }
  film.enabled = true;
  running = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  dispatchEvent(new Event('resize'));
  return out;
}

/**
 * 显卡耗时（网址要带 gputime=1）：画布换成 w × h，在 view 机位推 seconds 秒、每步都渲染，返回出图后期量的场景 / 后期毫秒数。
 * 用的是 GPU 计时查询，后台标签页里也准
 */
async function bench(view = sample.views[0].id, w = 1920, h = 1080, seconds = 4): Promise<Record<string, number | string>> {
  running = false;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  sample.resize?.();
  goTo(sample.views.find(x => x.id === view) ?? sample.views[0]);
  simulate(3);
  simulate(seconds, 1 / 30, true);
  await new Promise(r => setTimeout(r, 300));
  simulate(0.5, 1 / 30, true);
  const i = renderer.info.render, gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const out = {
    view, scene: +film.stats.scene.toFixed(2), post: +film.stats.post.toFixed(2), width: film.stats.width, height: film.stats.height,
    calls: i.calls, triangles: i.triangles, gpu: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
  };
  running = true;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  dispatchEvent(new Event('resize'));
  return out;
}

Object.assign(window, {
  sample: {
    ready: true, id, scene, camera, renderer, film, walker, sample, views: sample.views.map(v => v.id),
    goTo: (vid: string): boolean => { const v = sample.views.find(x => x.id === vid); if (!v) return false; goTo(v); return true; },
    simulate, shots, bench,
    render: (): void => { film.render(scene, camera, 1 / 30); },
  },
});
