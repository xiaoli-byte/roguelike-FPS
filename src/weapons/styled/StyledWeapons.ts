/**
 * 按新画风（《枪火重生》式：低多边形大块面、卡通光照、描边）做的武器模型（2026-11-28 起，docs/art/weapon-structures.md）。
 *
 * 和 AssetLibrary 的「美术件挂到程序化骨架上」不同：这类枪是独立设计的，结构跟程序化枪模不对应，
 * 所以整把枪直接用 GLB 的分件节点（枪身 / 活动件 / muzzle 空节点），动画按节点名驱动（GunModel.parts + anim）。
 *
 * 读法：第一次要这把枪的模型时开始读（styledGunModel 返回 null，调用方先用程序化枪模）；
 * 读完后 styledPending 的 Promise 兑现，第一人称（Viewmodel.upgradeWhenStyled）和掉落模型（buildWorldModel）原地换上。
 * 几何体与贴图在实例之间共享、常驻；每个实例的卡通材质是独享的，随模型释放。
 * 活动件动画和独享材质按模型根节点记在本模块的表里（styledAnimate / disposeStyled，由 Viewmodel 每帧 / 释放时调），
 * 不往 GunModel 上加字段。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Element, Rarity } from '../../core/types';
import type { GunModel } from '../WeaponModels';
import type { ViewmodelState } from '../Viewmodel';

interface StyledSpec {
  url: string;
  build: (scene: THREE.Group, rarity: Rarity, element: Element) => GunModel;
}

const loaded = new Map<string, THREE.Group>();

type StyledAnim = (s: Readonly<ViewmodelState>, dt: number, time: number) => void;
/** 每个实例的活动件动画与独享材质，按 GunModel.root 记 */
const extras = new WeakMap<THREE.Object3D, { anim: StyledAnim | null; mats: THREE.Material[] }>();

/** 第一人称每帧调一次：驱动新画风枪模的活动件（不是新画风枪模时什么都不做） */
export function styledAnimate(gun: GunModel, s: Readonly<ViewmodelState>, dt: number, time: number): void {
  extras.get(gun.root)?.anim?.(s, dt, time);
}

/** 模型移除时调：释放这个实例独享的卡通材质（几何体与贴图是共享的，不动） */
export function disposeStyled(gun: GunModel): void {
  const x = extras.get(gun.root);
  if (!x) return;
  for (const m of x.mats) m.dispose();
  extras.delete(gun.root);
}
const loading = new Map<string, Promise<void>>();

/** 卡通光照的三阶明暗（暗 / 中 / 亮），最近邻取样，阶与阶之间是硬边 */
let gradient: THREE.DataTexture | null = null;
function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  gradient = new THREE.DataTexture(new Uint8Array([96, 176, 255]), 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

/** 自发光放大倍数：贴图里画的发光线要亮过泛光阈值，才有截图里那种光晕 */
export const STYLED_EMISSIVE_GAIN = 2.4;

/** 把 GLB 的标准材质换成卡通材质（保留底色贴图与自发光遮罩）；每个实例一份，记进 owned 随模型释放 */
function toonize(root: THREE.Object3D, owned: THREE.Material[]): void {
  const made = new Map<THREE.Material, THREE.MeshToonMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let m = made.get(src);
    if (!m) {
      m = new THREE.MeshToonMaterial({
        name: `${src.name}.toon`,
        color: src.color,
        map: src.map,
        emissive: src.emissive,
        emissiveMap: src.emissiveMap,
        emissiveIntensity: (src.emissiveIntensity ?? 1) * STYLED_EMISSIVE_GAIN,
        gradientMap: toonGradient(),
        side: THREE.DoubleSide, // 活动件拆下来的接缝处看得到背面：画背面，别露空洞
      });
      made.set(src, m);
      owned.push(m);
    }
    mesh.material = m;
  });
}

function blankStyled(root: THREE.Group, muzzle: THREE.Object3D): GunModel {
  return {
    root, muzzle, mag: null, cylinder: null, cylinderSteps: 6, spinner: null, pump: null,
    bolt: null, stringHalves: null, stringTip: null, energy: [], leftHand: null, leftParent: null, artGlow: null, blade: null,
  };
}

// ───────────────────────────── 朱雀步枪（朱雀吐息 flamer） ─────────────────────────────

/** 开火时两翼向外扇开的最大角度（弧度）与扇开 / 收拢的快慢（每秒趋近率） */
export const ZHUQUE_WING = { open: 0.42, lift: 0.1, flutter: 0.035, flutterHz: 6, openRate: 16, closeRate: 6 } as const;
/** 左手托在胸下（游戏坐标，原点 = 右手握把顶端，枪口朝 −Z） */
const ZHUQUE_LEFT_HAND = new THREE.Vector3(0, -0.062, -0.19);

function buildZhuque(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:flamer';
  const model = src.clone(true);
  root.add(model);
  const owned: THREE.Material[] = [];
  toonize(model, owned);
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const wingL = node('wing_l'), wingR = node('wing_r'), gourd = node('gourd');
  const m = blankStyled(root, node('muzzle'));
  m.mag = gourd;
  m.leftHand = ZHUQUE_LEFT_HAND.clone();
  const restL = wingL.rotation.clone(), restR = wingR.rotation.clone();
  let open = 0;
  const anim: StyledAnim = (s, dt, time) => {
    // 全自动武器的 s.firing 不置位（只有光束 / 机炮 / 蓄力才置），按「刚开过火」判断：射速 14，两发间隔 0.07 秒
    const firing = s.firing || s.sinceShot < 0.15;
    const target = firing ? 1 : 0;
    open += (target - open) * (1 - Math.exp(-dt * (target > open ? ZHUQUE_WING.openRate : ZHUQUE_WING.closeRate)));
    const flutter = firing ? Math.sin(time * Math.PI * 2 * ZHUQUE_WING.flutterHz) * ZHUQUE_WING.flutter : 0;
    const a = open * ZHUQUE_WING.open + flutter;
    // 绕枪身长轴（z）向外翻：右翼 +、左翼 −；再绕横轴（x）微微上抬
    wingR.rotation.set(restR.x - open * ZHUQUE_WING.lift, restR.y, restR.z + a);
    wingL.rotation.set(restL.x - open * ZHUQUE_WING.lift, restL.y, restL.z - a);
  };
  extras.set(root, { anim, mats: owned });
  return m;
}

const SPECS: Record<string, StyledSpec> = {
  flamer: { url: 'assets/weapons/SM_Weapon_ZhuqueRifle.glb', build: buildZhuque },
};

/** 这把枪有新画风模型（不管读没读完） */
export function hasStyledModel(defId: string): boolean {
  return defId in SPECS;
}

function startLoad(defId: string): Promise<void> | null {
  const spec = SPECS[defId];
  if (!spec || loaded.has(defId)) return null;
  let p = loading.get(defId);
  if (!p) {
    p = new GLTFLoader().loadAsync(spec.url).then((gltf) => {
      loaded.set(defId, gltf.scene);
    }).catch((err: unknown) => {
      console.warn(`[styled] ${defId} 模型读取失败，继续用程序化枪模`, err);
    }).finally(() => loading.delete(defId));
    loading.set(defId, p);
  }
  return p;
}

/** 正在读（或刚开始读）的 Promise；已读完 / 没有新画风模型时为 null */
export function styledPending(defId: string): Promise<void> | null {
  return startLoad(defId);
}

/** 新画风模型（读完了才有；没读完时顺便开始读并返回 null，调用方先用程序化枪模） */
export function styledGunModel(defId: string, rarity: Rarity, element: Element): GunModel | null {
  const scene = loaded.get(defId);
  if (!scene) {
    startLoad(defId);
    return null;
  }
  return SPECS[defId].build(scene, rarity, element);
}
