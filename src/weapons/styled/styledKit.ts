/**
 * 新画风枪模共用的那一套（2026-12-09 从 StyledWeapons.ts 拆出来：Tripo 建的三把和程序化建的玉蝉、八卦转轮铳都用）：
 * 卡通材质（三阶明暗 + 体积感 + 发光件的调暗量）、每个实例的活动件动画 / 独享材质登记、分镜用的缓动函数、网址覆盖。
 */
import * as THREE from 'three';
import type { SfxId } from '../../core/types';
import type { GunModel } from '../WeaponModels';
import type { ViewmodelState } from '../Viewmodel';

/** 动画在动作节点上出声（Viewmodel 给，接到 ctx.audio） */
export type StyledSfx = (id: SfxId, volume: number, pitch: number) => void;
export type StyledAnim = (s: Readonly<ViewmodelState>, dt: number, time: number, sfx?: StyledSfx) => void;
/** 每个实例的活动件动画、独享材质与其他要释放的东西（特效几何体等），按 GunModel.root 记 */
interface StyledExtras { anim: StyledAnim | null; mats: THREE.Material[]; cleanup: (() => void)[] }
const extras = new WeakMap<THREE.Object3D, StyledExtras>();

/** 建模型时登记这个实例的动画和要释放的东西 */
export function registerStyled(root: THREE.Object3D, x: StyledExtras): void {
  extras.set(root, x);
}

/** 第一人称每帧调一次：驱动新画风枪模的活动件（不是新画风枪模时什么都不做） */
export function styledAnimate(gun: GunModel, s: Readonly<ViewmodelState>, dt: number, time: number, sfx?: StyledSfx): void {
  extras.get(gun.root)?.anim?.(s, dt, time, sfx);
}

/** 模型移除时调：释放这个实例独享的卡通材质和特效（枪模几何体与贴图是共享的，不动） */
export function disposeStyled(gun: GunModel): void {
  const x = extras.get(gun.root);
  if (!x) return;
  for (const m of x.mats) m.dispose();
  for (const f of x.cleanup) f();
  extras.delete(gun.root);
}

/** 卡通光照的三阶明暗（暗 / 中 / 亮），最近邻取样，阶与阶之间是硬边；暗阶压得比较深，块面的明暗对比才出得来 */
let gradient: THREE.DataTexture | null = null;
export function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  gradient = new THREE.DataTexture(new Uint8Array([70, 160, 255]), 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

/** 自发光放大倍数：贴图里画的发光线要亮过泛光阈值，才有截图里那种光晕 */
export const STYLED_EMISSIVE_GAIN = 2.4;

/**
 * 体积感（11-29 用户：「现在看感觉会不会太扁平了」）：第一人称场景的半球天光很强，卡通材质的三阶明暗只作用在主光上，
 * 天光均匀铺上去，红色大面一片同色、看不出块面；场景主光又从右上来，玩家看的左侧面（美术重点）照不到。这里在光照算完后：
 * 环境光只留 ambient，补一盏左上前方的「补主光」（key，两档硬边：亮面 / 中间面 / 不加），朝下的面压到 under（甲片上亮下暗），
 * 轮廓边缘加一圈硬边的暖色亮边（rim × rimColor）。方向用相机空间：第一人称相机不转，就是世界方向。
 */
export const STYLED_VOLUME = {
  ambient: 0.5, under: 0.55, rim: 0.45, rimColor: [1, 0.75, 0.45] as [number, number, number],
  key: 0.42, keyDir: [-0.55, 0.75, 0.35] as [number, number, number],
} as const;

/**
 * 火纹底色乘上的颜色（材质 userData.glowDim，白 = 原样）：Tripo 的底色贴图里火纹本身就画成亮橙、亮黄，自发光遮罩
 * （T_*_E）只盖住最亮的黄芯（朱雀：占贴图 0.3%，火纹一共 1.3%），只调暗自发光的话火纹还是亮的、看不出「火灭了」。
 * 着色器里按底色选出火纹（线性空间：偏橙黄的色相、高饱和、够亮——红羽色相不够，米色甲片饱和不够，葫芦不够亮），
 * 把它们的底色乘上这个颜色（空仓用，见 ZHUQUE_EMPTY.char）。阈值是照朱雀的贴图量的，新枪的贴图配色差得远要重新量
 */
export function glowDimOf(m: THREE.Material): { value: THREE.Color } {
  return (m.userData.glowDim ??= { value: new THREE.Color(1, 1, 1) }) as { value: THREE.Color };
}

/**
 * 发光遮罩盖住的地方，底色再乘上这个颜色（材质 userData.maskDim，白 = 原样）。给遮罩把发光件整片盖住的枪用
 * （特斯拉的仪表盘 / 光带、月轮法器的符纹：底色贴图里它们本身就是亮青、亮蓝，只调暗自发光的话「没电」时还是亮的）。
 * 朱雀的遮罩只盖住火纹最亮的芯，所以它走上面按色相选的那一路
 */
export function maskDimOf(m: THREE.Material): { value: THREE.Color } {
  return (m.userData.maskDim ??= { value: new THREE.Color(1, 1, 1) }) as { value: THREE.Color };
}

export function addVolume(m: THREE.MeshToonMaterial, rimColor: readonly [number, number, number] = STYLED_VOLUME.rimColor): void {
  const V = STYLED_VOLUME;
  const glowDim = glowDimOf(m);
  const maskDim = maskDimOf(m);
  m.userData.styRim = rimColor;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStyGlowDim = glowDim;
    shader.uniforms.uStyMaskDim = maskDim;
    shader.uniforms.uStyAmbient = { value: V.ambient };
    shader.uniforms.uStyUnder = { value: V.under };
    shader.uniforms.uStyRim = { value: new THREE.Color(rimColor[0], rimColor[1], rimColor[2]).multiplyScalar(V.rim) };
    shader.uniforms.uStyKey = { value: V.key };
    shader.uniforms.uStyKeyDir = { value: new THREE.Vector3(V.keyDir[0], V.keyDir[1], V.keyDir[2]).normalize() };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uStyAmbient;\nuniform float uStyUnder;\nuniform vec3 uStyRim;\nuniform float uStyKey;\nuniform vec3 uStyKeyDir;\nuniform vec3 uStyGlowDim;\nuniform vec3 uStyMaskDim;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef USE_EMISSIVEMAP
          diffuseColor.rgb *= mix(vec3(1.0), uStyMaskDim, clamp(max(emissiveColor.r, max(emissiveColor.g, emissiveColor.b)), 0.0, 1.0));
        #endif`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float styHue = (diffuseColor.g - diffuseColor.b) / max(diffuseColor.r - diffuseColor.b, 0.001);
          float stySat = (diffuseColor.r - min(diffuseColor.g, diffuseColor.b)) / max(diffuseColor.r, 0.001);
          float styFire = smoothstep(0.03, 0.09, styHue) * smoothstep(0.82, 0.92, stySat) * smoothstep(0.5, 0.7, diffuseColor.r);
          diffuseColor.rgb *= mix(vec3(1.0), uStyGlowDim, styFire);
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= uStyAmbient;
        float styShade = mix(uStyUnder, 1.0, smoothstep(-0.55, 0.35, normal.y));
        reflectedLight.directDiffuse *= styShade;
        reflectedLight.indirectDiffuse *= styShade;
        float styKey = dot(normal, uStyKeyDir);
        reflectedLight.directDiffuse += diffuseColor.rgb * uStyKey * (styKey > 0.45 ? 1.0 : (styKey > 0.05 ? 0.5 : 0.0));
        float styRim = smoothstep(0.58, 0.66, 1.0 - abs(dot(normal, normalize(vViewPosition))));
        reflectedLight.directDiffuse += diffuseColor.rgb * uStyRim * styRim;`);
  };
  m.customProgramCacheKey = () => 'styled-volume';
}

/**
 * 把 GLB 的标准材质换成卡通材质（保留底色贴图与自发光遮罩，加体积感）；每个实例一份，记进 owned 随模型释放。
 * rimColor = 轮廓亮边的颜色（缺省是朱雀的暖色；冷色的枪给冷色，暖边会把银和青染脏）
 */
export function toonize(root: THREE.Object3D, owned: THREE.Material[], rimColor?: readonly [number, number, number]): void {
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
      addVolume(m, rimColor);
      made.set(src, m);
      owned.push(m);
    }
    mesh.material = m;
  });
}

/** 把一个节点下所有网格的材质换成独享的一份（按件调明暗用），记进 owned */
export function ownMaterial(node: THREE.Object3D, owned: THREE.Material[]): THREE.MeshToonMaterial | null {
  let made: THREE.MeshToonMaterial | null = null;
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!made) {
      const src = mesh.material as THREE.MeshToonMaterial;
      made = src.clone();
      // 着色器里的调色量（glowDim / maskDim）要自己的一份：照原样拷回调的话，它闭包里拿的还是原材质的那几个
      made.userData = {};
      addVolume(made, src.userData.styRim as readonly [number, number, number] | undefined);
      owned.push(made);
    }
    mesh.material = made;
  });
  return made;
}

/**
 * 程序化枪模的一种颜料：color 底色（sRGB 十六进制）；glow > 0 时带自发光（emissive 色，缺省同底色）；
 * opacity < 1 = 半透明（琥珀翅膜、玻璃囊；不描边、不写深度）；basic = 不受光的纯亮色（囊里的蜜、灯芯：不走色调映射，吃泛光）
 */
export interface Paint { color: number; emissive?: number; glow?: number; opacity?: number; basic?: boolean }

/**
 * 按调色表给这个实例建一套独享材质（记进 owned 随模型释放），再按网格上记的材质名（userData.mat，facets.Sculpt 写的）换上。
 * 返回 名字 → 材质（动画里按名字调明暗）
 */
export function paintModel(root: THREE.Object3D, palette: Readonly<Record<string, Paint>>, owned: THREE.Material[],
  rimColor?: readonly [number, number, number]): Record<string, THREE.Material> {
  const mats: Record<string, THREE.Material> = {};
  for (const [name, p] of Object.entries(palette)) {
    let m: THREE.Material;
    if (p.basic) {
      m = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.glow ?? 1), toneMapped: false, fog: false });
    } else {
      const toon = new THREE.MeshToonMaterial({
        color: p.color, gradientMap: toonGradient(), side: THREE.DoubleSide,
        emissive: p.glow ? (p.emissive ?? p.color) : 0x000000, emissiveIntensity: p.glow ?? 0,
      });
      if (p.opacity !== undefined && p.opacity < 1) {
        toon.transparent = true;
        toon.opacity = p.opacity;
        toon.depthWrite = false;
      }
      addVolume(toon, rimColor);
      m = toon;
    }
    m.name = name;
    mats[name] = m;
    owned.push(m);
  }
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const key = mesh.isMesh ? (mesh.userData.mat as string | undefined) : undefined;
    if (key && mats[key]) mesh.material = mats[key];
  });
  return mats;
}

export function blankStyled(root: THREE.Group, muzzle: THREE.Object3D): GunModel {
  return {
    root, muzzle, mag: null, cylinder: null, cylinderSteps: 6, spinner: null, pump: null,
    bolt: null, stringHalves: null, stringTip: null, energy: [], leftHand: null, leftParent: null, artGlow: null, blade: null,
  };
}

// ───────────── 分镜用的缓动 ─────────────

export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
/** a → b 之间 0 → 1 的平滑过渡 */
export const ramp = (a: number, b: number, p: number): number => { const t = clamp01((p - a) / (b - a)); return t * t * (3 - 2 * t); };
/** a → b 之间 0 → 1 的加速（甩出去） */
export const rampIn = (a: number, b: number, p: number): number => { const t = clamp01((p - a) / (b - a)); return t * t; };
/** 0 → 1 → 0 的脉冲：a 起、peak 到顶、b 落回 */
export const pulse = (a: number, peak: number, b: number, p: number): number => (p < peak ? ramp(a, peak, p) : 1 - ramp(peak, b, p));
/** 过冲到位（卡死那一下） */
export const backOut = (t: number): number => { const u = clamp01(t) - 1, c = 1.9; return 1 + (c + 1) * u * u * u + c * u * u; };
/** 从 a 开始的衰减摆动（每单位进度 hz 个来回） */
export const wobble = (a: number, p: number, hz: number, decay: number): number => (p < a ? 0 : Math.sin((p - a) * hz * Math.PI * 2) * Math.exp(-(p - a) * decay));

/** 网址覆盖（只在模块读入时套一次，写进各把枪的活对象） */
export function urlNumbers(key: string, min: number): number[] | null {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get(key) : null;
  const v = q?.split(',').map(Number);
  return v && v.length >= min && v.every((n) => Number.isFinite(n)) ? v : null;
}

/**
 * 拔枪 / 收枪的计时（五把新画风枪都一样的记法）：枪模自己的拔枪分镜从「开始抬起」那一刻按秒计，
 * 这把刚重新显示出来而且还沉在下面、或者沉到了底，就从头演一遍；中途开火，cut 秒内让给开火。
 * 每帧 tick 一次，读 dT（拔枪演到第几秒）、drawK（分镜还剩多少份量，0 = 演完 / 让出去了）、sunk（收枪时下沉的程度）
 */
export class DrawClock {
  dT = 99;
  drawK = 0;
  sunk = 0;
  /** 上一帧的 dT（分镜里的声音节点按「跨过某个时刻」触发） */
  prevD = 99;
  private drawAt = -1e9;
  private drawCut = -1;
  private lastAnim = -1e9;
  private prevLower = 0;
  private lowering = false;

  constructor(private readonly length: number, private readonly cut: number) {}

  tick(s: Readonly<ViewmodelState>, time: number, fired: boolean): void {
    this.prevD = this.dT;
    if ((time - this.lastAnim > 0.1 && s.lowerT > 0.3) || s.lowerT >= 0.98) { this.drawAt = time; this.drawCut = -1; this.prevD = -1; }
    this.lastAnim = time;
    if (s.lowerT > this.prevLower + 1e-5) this.lowering = true;
    else if (s.lowerT < this.prevLower - 1e-5 || s.lowerT <= 0) this.lowering = false;
    this.prevLower = s.lowerT;
    this.dT = time - this.drawAt;
    const drawing = this.dT < this.length;
    if (fired && this.drawCut < 0 && drawing) this.drawCut = this.dT;
    this.drawK = !drawing ? 0 : this.drawCut < 0 ? 1 : 1 - ramp(0, this.cut, this.dT - this.drawCut);
    const lowE = clamp01(s.lowerT);
    this.sunk = this.lowering ? lowE * lowE * (3 - 2 * lowE) : 0;
  }

  /** 拔枪分镜里跨过 t 秒的那一帧（声音节点） */
  crossed(t: number): boolean {
    return this.drawK > 0.5 && this.dT >= t && this.prevD < t;
  }
}
