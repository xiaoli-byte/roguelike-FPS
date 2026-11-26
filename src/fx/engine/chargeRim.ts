/**
 * 带电的外观（Unity Combat/Charge.cs 的 ChargeState.Crackle / BodyArc）：轮廓光换成紫红雷光，不规则地短脉冲（亮一下 0.05–0.09 s 衰减，
 * 每 0.08–0.3 s 一次），之间是底亮的轻微抖动；每次脉冲（全场令牌够时）沿一根骨头往上 2–3 节父骨跳一道短电弧。
 *   Unity 是改材质的 _RimColor / _RimStrength（MaterialPropertyBlock）；网页敌人的材质各写各的边缘光（原生骨架的 applyCharacterShading、
 *   风格化材质的 SFL_RIM，参数是共用对象），所以这里不改材质：给带电的敌人身上每个网格叠一层同几何、同骨架的加法轮廓壳
 *   （菲涅尔同 SFL_RIM：pow(1 − N·V, 3.5) 经 smoothstep(0.35, 0.6) 成一道细边），颜色 / 强度照 Unity 的底亮 → 脉冲峰插值，不带电就收起。
 * 🔶 是叠加在原来的暖白边缘光上（Unity 是换掉）；变形目标（morph）不跟。
 */
import * as THREE from 'three';
import type { FxRgba } from './presets';

/** 紫红雷光（邪火紫红，C4-4）：电弧线色（sRGB） */
export const CHARGE_ARC_COLOR: Readonly<FxRgba> = Object.freeze({ r: 1, g: 0.35, b: 0.9, a: 1 });
/** 轮廓光（线性 HDR）：底亮、脉冲峰 */
export const RIM_BASE = [1.6, 0.32, 1.55] as const, RIM_PEAK = [3.4, 1.1, 3.6] as const;
export const RIM_STRENGTH_BASE = 0.9, RIM_STRENGTH_PEAK = 1.9;
/** 脉冲：衰减速度（每秒 14）、两次脉冲的间隔 0.08–0.3 s */
export const PULSE_DECAY = 14, PULSE_GAP = [0.08, 0.3] as const;
/** 轮廓壳的菲涅尔：幂次、台阶、整体系数（SFL_RIM 的 × 主光 × 底色 × 1.5 取中间值 0.6） */
const RIM_POWER = 3.5, RIM_GAIN = 0.6;

/** 某一刻的轮廓光：c = Lerp(RimBase × 抖动, RimPeak, pulse)，强度 = Lerp(0.9 × 抖动, 1.9, pulse)；jitter = 0.85 + 0.15 sin(t × 47 + 种子) */
export function rimAt(pulse: number, time: number, seed: number): { color: [number, number, number]; strength: number } {
  const jitter = 0.85 + 0.15 * Math.sin(time * 47 + seed);
  const p = Math.min(1, Math.max(0, pulse));
  return {
    color: [0, 1, 2].map(i => RIM_BASE[i] * jitter + (RIM_PEAK[i] - RIM_BASE[i] * jitter) * p) as [number, number, number],
    strength: RIM_STRENGTH_BASE * jitter + (RIM_STRENGTH_PEAK - RIM_STRENGTH_BASE * jitter) * p,
  };
}

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN;
varying vec3 vV;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vN = normalize(transformedNormal);
  vV = normalize(-mvPosition.xyz);
}`;

const FRAG = /* glsl */ `
uniform vec3 uRim;
uniform float uStrength;
varying vec3 vN;
varying vec3 vV;
void main() {
  float fres = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), ${RIM_POWER.toFixed(1)});
  float r = smoothstep(0.35, 0.6, fres) * uStrength * ${RIM_GAIN.toFixed(2)};
  if (r < 0.002) discard;
  gl_FragColor = vec4(uRim * r, 1.0);
  #include <colorspace_fragment>
}`;

interface Entry {
  root: THREE.Object3D;
  overlays: THREE.Mesh[];
  mat: THREE.ShaderMaterial;
  bones: THREE.Bone[];
  pulse: number;
  nextPulse: number;
  seed: number;
  frame: number;
}

let base: THREE.ShaderMaterial | null = null;

function rimMaterial(): THREE.ShaderMaterial {
  if (!base) {
    base = new THREE.ShaderMaterial({
      uniforms: { uRim: { value: new THREE.Vector3(...RIM_BASE) }, uStrength: { value: RIM_STRENGTH_BASE } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth,
      blending: THREE.AdditiveBlending, side: THREE.FrontSide, fog: false,
    });
    base.name = 'fx.chargeRim';
  }
  return base.clone();
}

/** 这块网格要不要叠轮廓壳：看得见的实体网格（透明的特效件、线、点、精灵不叠） */
function eligible(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry?.attributes?.normal) return false;
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  return mats.some(x => x && !x.transparent && x.visible !== false && !(x as THREE.ShaderMaterial).isShaderMaterial);
}

export class ChargeRims {
  private readonly entries = new Map<THREE.Object3D, Entry>();
  private time = 0;
  /** 累计：脉冲次数 / 正亮着的敌人（测试 / 实机核对） */
  readonly stats = { pulses: 0 };

  /** 正亮着轮廓光的敌人数 */
  get showing(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.overlays.some(o => o.visible)) n++;
    return n;
  }

  /** 这个敌人的轮廓光正亮着（Unity ChargeState.RimShowing） */
  rimShowing(root: THREE.Object3D): boolean {
    return this.entries.get(root)?.overlays.some(o => o.visible) ?? false;
  }

  private entry(root: THREE.Object3D): Entry {
    let e = this.entries.get(root);
    if (e) return e;
    const mat = rimMaterial();
    const overlays: THREE.Mesh[] = [];
    const bones = new Set<THREE.Bone>();
    const meshes: THREE.Mesh[] = [];
    root.traverse(o => {
      if (o.name === 'fx.chargeRim') return;
      if (eligible(o)) meshes.push(o);
    });
    for (const src of meshes) {
      const sk = src as THREE.SkinnedMesh;
      let o: THREE.Mesh;
      if (sk.isSkinnedMesh && sk.skeleton) {
        const s = new THREE.SkinnedMesh(sk.geometry, mat);
        s.bindMode = sk.bindMode;
        s.bind(sk.skeleton, sk.bindMatrix);
        for (const b of sk.skeleton.bones) if (b && b !== sk.skeleton.bones[0]) bones.add(b);
        o = s;
      } else {
        o = new THREE.Mesh(src.geometry, mat);
      }
      o.name = 'fx.chargeRim';
      o.frustumCulled = false;
      o.castShadow = o.receiveShadow = false;
      o.renderOrder = 6;
      o.visible = false;
      o.raycast = () => {};
      src.add(o);
      overlays.push(o);
    }
    e = { root, overlays, mat, bones: [...bones], pulse: 0, nextPulse: 0, seed: Math.random() * 10, frame: -1 };
    this.entries.set(root, e);
    return e;
  }

  /**
   * 带电中的敌人每帧调一次（Crackle）：推进脉冲、刷轮廓光；返回本帧是否起了一次新脉冲（调用方按全场令牌决定要不要跳贴身电弧）
   */
  crackle(root: THREE.Object3D, dt: number, frame: number): boolean {
    const e = this.entry(root);
    e.frame = frame;
    let fired = false;
    e.nextPulse -= dt;
    if (e.nextPulse <= 0) {
      e.nextPulse = PULSE_GAP[0] + Math.random() * (PULSE_GAP[1] - PULSE_GAP[0]);
      e.pulse = 1;
      fired = true;
      this.stats.pulses++;
    }
    e.pulse = Math.max(0, e.pulse - dt * PULSE_DECAY);
    const { color, strength } = rimAt(e.pulse, this.time, e.seed);
    (e.mat.uniforms.uRim.value as THREE.Vector3).set(color[0], color[1], color[2]);
    e.mat.uniforms.uStrength.value = strength;
    for (const o of e.overlays) o.visible = true;
    return fired;
  }

  /** 沿一根骨头往上 2–3 节父骨的点（BodyArc）；没有骨架时空 */
  bodyArcPoints(root: THREE.Object3D, out: THREE.Vector3[]): number {
    const e = this.entries.get(root);
    if (!e || e.bones.length === 0) return 0;
    let t: THREE.Object3D | null = e.bones[Math.floor(Math.random() * e.bones.length)];
    let n = 0;
    while (t && n < out.length) {
      t.getWorldPosition(out[n++]);
      if (t === root) break;
      t = t.parent;
    }
    return n;
  }

  /** 每帧末：这一帧没被调用的（电已经退了）收起轮廓壳；敌人模型已经从场景里拿掉的整个丢掉 */
  update(dt: number, frame: number): void {
    this.time += dt;
    for (const [root, e] of this.entries) {
      let attached = true;
      for (let p: THREE.Object3D | null = root; p; p = p.parent) if (!p.parent && !(p as THREE.Scene).isScene) attached = false;
      if (!attached) {
        this.drop(root, e);
        continue;
      }
      if (e.frame !== frame && e.frame !== frame - 1) for (const o of e.overlays) o.visible = false;
    }
  }

  private drop(root: THREE.Object3D, e: Entry): void {
    for (const o of e.overlays) o.removeFromParent();
    e.mat.dispose();
    this.entries.delete(root);
  }

  clear(): void {
    for (const [root, e] of this.entries) this.drop(root, e);
  }
}
