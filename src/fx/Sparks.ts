/**
 * 拉丝火花（原来是一条条 RibbonBatch 面片）：M11b 起发进新内核的网页风格「Web.Spark」——Unity 拉丝火花同一种画法
 * （T_FxAtlas 的拉丝格、沿速度拉伸、长度 = 宽 + 速度 × 0.02 s、阻尼 1.1、透明度 (1 − t)(1 − 0.4t)、落地弹跳），
 * 只是重力按每颗给（原接口的 gravity 参数：气浪丝 0、落点火星 14…）。
 */
import type * as THREE from 'three';
import { registerWebPreset } from './engine/presets';
import type { Emitter, FxRuntime } from './engine/runtime';

export const WEB_SPARK = 'Web.Spark';

function ensureStyle(): void {
  registerWebPreset({
    id: WEB_SPARK,
    particle: {
      blend: 'Additive', texture: 'Streak', render: 'Stretched', gravity: 16, drag: 1.1, grow: 0.5, fade: 'Streak', alpha: 1, bounce: true,
      stretchVelocity: 0.02, stretchLength: 1, spin: 0, maxParticles: 1400, randomRotation: false, sortOrder: 0, flipbook: null,
    },
    defaultColor: { r: 1, g: 1, b: 1, a: 1 },
    scaleMin: 0.05,
    scaleMax: 40,
  });
}

export class SparkStreaks {
  private emitter: Emitter | null = null;

  constructor(private readonly rt: FxRuntime) {}

  /** 发一道：color 线性；width = 线宽（米，Unity 风格里是粒子直径，拉伸方向另按速度加长） */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, life: number, width = 0.022, gravity = 16): void {
    if (!(life > 0) || !Number.isFinite(x + y + z + vx + vy + vz + life + width + gravity)) return;
    if (!this.emitter) {
      ensureStyle();
      this.emitter = this.rt.emitter(WEB_SPARK);
      if (!this.emitter) return;
    }
    // 拉丝格的亮条只占格宽的一部分：直径按 1.6 倍给，看上去和原来的线宽一致
    this.rt.emitLinear(this.emitter, x, y, z, vx, vy, vz, width * 1.6, life, color.r, color.g, color.b, 1, gravity);
  }
}
