/**
 * 网页特效分层的粒子风格（docs/art/fx-style.md 第五节：火舌、光屑、符点、跳火星、余温…）在新内核（engine/runtime.ts）上的接口。
 *
 * 原来这里是一个 THREE.Points 粒子池；M11b 换成 Unity 的粒子运行时之后，风格常量（STYLE_*）照旧是数据，
 * ParticlePool 只是把「按风格常量发一颗」转成内核里的一个网页风格发射器（程序形状、网页的透明度曲线、落地即停），
 * 形状着色器原样搬进 engine/particleShader.ts 的 PROC 分支，所以分层特效的观感不变；数量走同一份同屏预算统计。
 */
import type * as THREE from 'three';
import { registerWebPreset } from './engine/presets';
import type { Emitter, FxRuntime, WebParticleExt } from './engine/runtime';

// 形状（程序形状号，见 particleShader.ts FRAG_PROC）
export const SHAPE_GLOW = 0;
export const SHAPE_SPARK = 1;
export const SHAPE_SMOKE = 2;
export const SHAPE_CHUNK = 3;
/** 火舌：下宽上尖，轮廓被噪声啃过，每颗不一样、越老啃得越深；三段色阶（亮芯 / 主色 / 暗边） */
export const SHAPE_FLAME = 4;
/** 四角星芒：光屑、暴击的小星 */
export const SHAPE_STAR = 5;
/** 符点：方折笔画的小符（篆书式的横竖折，按每颗的种子组出来） */
export const SHAPE_GLYPH = 6;

// 透明度曲线
/** 线性淡出 */
export const FADE_OUT = 0;
/** 快速淡入后缓慢淡出（烟） */
export const FADE_SMOKE = 1;
/** 保持不透明，最后 30% 淡出（碎屑） */
export const FADE_HOLD = 2;
/** 先亮后暗的闪烁感（余烬） */
export const FADE_FLICKER = 3;

/** 粒子风格预设（模块级常量，避免每次发射传一堆参数） */
export interface ParticleStyle {
  gravity: number;
  /** 速度阻尼（每秒指数衰减系数） */
  drag: number;
  /** 生命结束时的大小倍率（<1 缩小，>1 膨胀） */
  grow: number;
  alpha: number;
  shape: number;
  fade: number;
  /** 碰到地面是否反弹（否则贴地停住） */
  bounce: boolean;
}

export const STYLE_GLOW: ParticleStyle = { gravity: 0, drag: 2.5, grow: 0.25, alpha: 1, shape: SHAPE_GLOW, fade: FADE_OUT, bounce: false };
export const STYLE_SPARK: ParticleStyle = { gravity: 14, drag: 1.2, grow: 0.3, alpha: 1, shape: SHAPE_SPARK, fade: FADE_OUT, bounce: true };
export const STYLE_EMBER: ParticleStyle = { gravity: -1.2, drag: 1.6, grow: 0.2, alpha: 1, shape: SHAPE_SPARK, fade: FADE_FLICKER, bounce: false };
export const STYLE_FIREBALL: ParticleStyle = { gravity: -2.5, drag: 3.2, grow: 1.6, alpha: 0.7, shape: SHAPE_GLOW, fade: FADE_OUT, bounce: false };
export const STYLE_MOTE: ParticleStyle = { gravity: -3.5, drag: 1.4, grow: 0.15, alpha: 1, shape: SHAPE_SPARK, fade: FADE_FLICKER, bounce: false };
export const STYLE_SMOKE: ParticleStyle = { gravity: -0.9, drag: 2.2, grow: 2.2, alpha: 0.5, shape: SHAPE_SMOKE, fade: FADE_SMOKE, bounce: false };
export const STYLE_DUST: ParticleStyle = { gravity: 0.6, drag: 4.0, grow: 2.2, alpha: 0.45, shape: SHAPE_SMOKE, fade: FADE_SMOKE, bounce: false };
export const STYLE_CHUNK: ParticleStyle = { gravity: 22, drag: 0.6, grow: 0.7, alpha: 1, shape: SHAPE_CHUNK, fade: FADE_HOLD, bounce: true };
// 分层用的几种（docs/art/fx-style.md 第五节）
/** 火舌：往上窜、很快慢下来；不靠透明度淡出，靠轮廓被啃掉消失 */
export const STYLE_FLAME: ParticleStyle = { gravity: -2.2, drag: 2.4, grow: 1.2, alpha: 0.95, shape: SHAPE_FLAME, fade: FADE_HOLD, bounce: false };
/** 光屑：几乎不动的小星芒，闪一下就没 */
export const STYLE_GLINT: ParticleStyle = { gravity: 1.5, drag: 3, grow: 0.25, alpha: 1, shape: SHAPE_STAR, fade: FADE_FLICKER, bounce: false };
/** 跳火星：落地会弹、带闪的火星，比普通火星活得久 */
export const STYLE_SKITTER: ParticleStyle = { gravity: 15, drag: 0.5, grow: 0.5, alpha: 1, shape: SHAPE_SPARK, fade: FADE_FLICKER, bounce: true };
/** 符点：散开往上飘 */
export const STYLE_GLYPH: ParticleStyle = { gravity: -2.5, drag: 1, grow: 0.7, alpha: 1, shape: SHAPE_GLYPH, fade: FADE_FLICKER, bounce: false };
/**
 * 爆炸的烟：比普通烟升得快（终速约 2 m/s）、长得少、淡一点——要在半秒内离开人身高那一段，
 * 不在爆点后面立一堵墙（fx-style.md 5.6「烟和尘不盖住敌人」）
 */
export const STYLE_BLAST_SMOKE: ParticleStyle = { gravity: -2.6, drag: 1.3, grow: 1.7, alpha: 0.42, shape: SHAPE_SMOKE, fade: FADE_SMOKE, bounce: false };
/** 余温 / 魂火的拖尾：原地慢慢暗下去的一小团光 */
export const STYLE_LINGER: ParticleStyle = { gravity: 0, drag: 4, grow: 0.5, alpha: 0.8, shape: SHAPE_GLOW, fade: FADE_OUT, bounce: false };

const FADE_NAME: Record<number, NonNullable<WebParticleExt['webFade']>> = { [FADE_OUT]: 'out', [FADE_SMOKE]: 'smoke', [FADE_HOLD]: 'hold', [FADE_FLICKER]: 'flicker' };
const NAMES = new Map<ParticleStyle, string>([
  [STYLE_GLOW, 'Glow'], [STYLE_SPARK, 'Spark'], [STYLE_EMBER, 'Ember'], [STYLE_FIREBALL, 'Fireball'], [STYLE_MOTE, 'Mote'], [STYLE_SMOKE, 'Smoke'],
  [STYLE_DUST, 'Dust'], [STYLE_CHUNK, 'Chunk'], [STYLE_FLAME, 'Flame'], [STYLE_GLINT, 'Glint'], [STYLE_SKITTER, 'Skitter'], [STYLE_GLYPH, 'Glyph'],
  [STYLE_BLAST_SMOKE, 'BlastSmoke'], [STYLE_LINGER, 'Linger'],
]);
let anon = 0;
const ids = new WeakMap<ParticleStyle, string[]>();

/** 网页风格在内核里的预设 id（「Web.<名字>」，发光 / 透明各一份）；第一次用时登记 */
export function webStyleId(style: ParticleStyle, additive: boolean): string {
  let pair = ids.get(style);
  if (!pair) {
    const name = NAMES.get(style) ?? `Custom${++anon}`;
    pair = [`Web.${name}`, `Web.${name}.Alpha`];
    ids.set(style, pair);
  }
  const id = pair[additive ? 0 : 1];
  registerWebPreset({
    id,
    particle: {
      blend: additive ? 'Additive' : 'Alpha', texture: 'Glow', render: 'Billboard', gravity: style.gravity, drag: style.drag, grow: style.grow,
      fade: 'Linear', alpha: style.alpha, bounce: style.bounce, stretchVelocity: 0, stretchLength: 1, spin: 0,
      maxParticles: additive ? 1500 : 800, randomRotation: false, sortOrder: 0, flipbook: null,
      proc: style.shape, webFade: FADE_NAME[style.fade] ?? 'out', land: true,
    } as never,
    defaultColor: { r: 1, g: 1, b: 1, a: 1 },
    scaleMin: 0.05,
    scaleMax: 40,
  });
  return id;
}

/**
 * 原 ParticlePool 的接口：spawn(风格常量, 位置, 速度, 线性颜色, 直径, 寿命, 重力)。
 * additive = 发光池（加法 + 火舌的部分遮盖）/ 烟尘池（普通透明）。
 */
export class ParticlePool {
  private readonly cache = new Map<ParticleStyle, Emitter>();

  constructor(private readonly rt: FxRuntime, private readonly additive: boolean) {}

  private emitterFor(style: ParticleStyle): Emitter | null {
    let e = this.cache.get(style);
    if (e) return e;
    e = this.rt.emitter(webStyleId(style, this.additive)) ?? undefined;
    if (e) this.cache.set(style, e);
    return e ?? null;
  }

  /** 发射一颗。color 为线性空间颜色；size 为世界尺寸（米，直径）；gravity 缺省取风格值 */
  spawn(style: ParticleStyle, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, size: number, life: number,
    gravity: number = style.gravity): void {
    if (!(life > 0) || !(size > 0) || !Number.isFinite(x + y + z + vx + vy + vz + gravity + life + size)) return;
    const e = this.emitterFor(style);
    if (e) this.rt.emitLinear(e, x, y, z, vx, vy, vz, size, life, color.r, color.g, color.b, 1, gravity);
  }
}
