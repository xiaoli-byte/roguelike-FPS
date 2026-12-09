/**
 * 枪模多角度总览（gun-sheet.html）：每把枪一行，六个机位（左 / 右 / 顶 / 正前 / 正后 / 斜前四分之三），
 * 正交相机、统一灯光与中性底色，用来逐把核验轮廓、比例、部件结构，不只看第一人称那一面。
 *
 *   /gun-sheet.html                             全部武器
 *   &weapons=arcchain,glaive                    只看几把
 *   &rarity=0-4                                 稀有度（影响能量件颜色）
 *   &art=0                                      只看程序化模型（不套美术 GLB）
 *   &cell=600                                   每格放大（缺省 300 像素）
 *   &save=名字                                  把总览图交给本机保存服务（127.0.0.1:8799，开发检查用）
 *
 * 枪模约定：枪管朝 −Z、原点在右手握把顶部、单位米（WeaponModels.ts）。
 */
import * as THREE from 'three';
import type { Rarity } from '../core/types';
import { WEAPON_DEFS } from '../weapons/WeaponDefs';
import { buildGunModel } from '../weapons/WeaponModels';
import { AssetLibrary } from '../assets/AssetLibrary';
import { applyArtEnvironment } from '../assets/ArtEnvironment';

const params = new URLSearchParams(location.search);
const only = params.get('weapons')?.split(',').map((s) => s.trim()).filter(Boolean);
const defs = WEAPON_DEFS.filter((d) => !only || only.includes(d.id));
const rarity = Math.max(0, Math.min(4, Number(params.get('rarity') ?? 2))) as Rarity;
const useArt = params.get('art') !== '0';

/** 机位：相机方向（从模型中心指向相机），上方向，标签 */
const VIEWS: { dir: [number, number, number]; up: [number, number, number]; label: string }[] = [
  { dir: [-1, 0, 0], up: [0, 1, 0], label: '左侧' },
  { dir: [1, 0, 0], up: [0, 1, 0], label: '右侧（玩家这面）' },
  { dir: [0, 1, 0], up: [0, 0, -1], label: '顶视' },
  { dir: [0, 0, -1], up: [0, 1, 0], label: '正前（枪口）' },
  { dir: [0, 0, 1], up: [0, 1, 0], label: '正后（持枪人视线）' },
  { dir: [0.75, 0.45, -0.6], up: [0, 1, 0], label: '斜前 3/4' },
];

if (useArt) await Promise.all([AssetLibrary.preload(), AssetLibrary.preload('weapons')]).catch(() => undefined);

/** 每格边长（像素）；网址 &cell=600 放大看细节 */
const CELL = Math.max(120, Math.min(1200, Number(params.get('cell') ?? 300)));
const canvas = document.createElement('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(CELL, CELL, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x30343c);
scene.add(new THREE.HemisphereLight(0xe6eeff, 0x3a3428, 1.5));
const key = new THREE.DirectionalLight(0xfff0d8, 2.4);
key.position.set(2.5, 4, 3);
scene.add(key);
const rim = new THREE.DirectionalLight(0xbcd4ff, 1.2);
rim.position.set(-3, 2, -4);
scene.add(rim);
// 地面网格（10 cm 一格）给出尺寸感
const grid = new THREE.GridHelper(2, 20, 0x5a6070, 0x444a56);
scene.add(grid);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 50);

const sheet = document.getElementById('sheet') as HTMLCanvasElement;
const LABEL_W = 170;
sheet.width = LABEL_W + VIEWS.length * CELL;
sheet.height = 28 + defs.length * CELL;
const g = sheet.getContext('2d')!;
g.fillStyle = '#1b1d22';
g.fillRect(0, 0, sheet.width, sheet.height);
g.font = '14px Microsoft YaHei';
g.fillStyle = '#c9cfdb';
VIEWS.forEach((v, i) => g.fillText(v.label, LABEL_W + i * CELL + 8, 19));

const box = new THREE.Box3();
const size = new THREE.Vector3();
const center = new THREE.Vector3();
let row = 0;
for (const def of defs) {
  const model = buildGunModel(def.id, rarity, def.element, { art: useArt });
  model.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) if (m instanceof THREE.MeshStandardMaterial) applyArtEnvironment(m, renderer);
  });
  scene.add(model.root);
  model.root.updateMatrixWorld(true);
  box.setFromObject(model.root);
  box.getSize(size);
  box.getCenter(center);
  grid.position.set(center.x, box.min.y - 0.002, center.z);
  const half = Math.max(size.x, size.y, size.z) * 0.62;
  camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half;
  camera.updateProjectionMatrix();

  const y0 = 28 + row * CELL;
  VIEWS.forEach((v, i) => {
    const d = new THREE.Vector3(...v.dir).normalize();
    camera.position.copy(center).addScaledVector(d, 10);
    camera.up.set(...v.up);
    camera.lookAt(center);
    grid.visible = v.dir[1] < 0.9; // 顶视不画网格（挡住看结构）
    renderer.render(scene, camera);
    g.drawImage(canvas, LABEL_W + i * CELL, y0, CELL, CELL);
  });
  g.strokeStyle = '#3c414c';
  g.strokeRect(0, y0, sheet.width, CELL);
  g.fillStyle = '#f3d9a0';
  g.font = '16px Microsoft YaHei';
  g.fillText(def.name, 10, y0 + 26);
  g.fillStyle = '#9aa3b3';
  g.font = '13px Microsoft YaHei';
  g.fillText(def.id, 10, y0 + 46);
  g.fillText(`长 ${(size.z * 100).toFixed(0)} cm`, 10, y0 + 66);
  g.fillText(`高 ${(size.y * 100).toFixed(0)} cm`, 10, y0 + 84);
  g.fillText(`宽 ${(size.x * 100).toFixed(0)} cm`, 10, y0 + 102);
  scene.remove(model.root);
  row++;
}
(document.getElementById('title') as HTMLDivElement).textContent = `枪模多角度总览 · ${defs.length} 把 · 稀有度 ${rarity}${useArt ? '' : ' · 仅程序化'}`;
const save = params.get('save');
if (save) await fetch(`http://127.0.0.1:8799/save?name=${encodeURIComponent(save)}.png`, { method: 'POST', body: sheet.toDataURL('image/png') }).catch(() => undefined);
document.title = 'done';
