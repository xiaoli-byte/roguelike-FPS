/**
 * 闪光灯池（Unity FxLightPool）：起亮极快（8% 寿命内到峰值）、之后二次衰减；取消时 0.1 s 平方淡出；可以跟随一个物体。
 * 空闲的优先，没有就新建到上限，满了挤掉当前最暗的那盏。
 *
 * 网页差异（WebGL 前向渲染）：点光源的数量是着色器程序的一部分，增删灯会让全场受光材质重编译，强度为 0 的灯照样参与每个受光片元的计算。
 * 所以灯在建池时一次建满、玩法中不增删（空闲 = 强度 0）；只在换关（黑幕里，世界的灯本来就在变）按画质档重设盏数。
 * 盏数 = min(画质档 fxLights（低 3 / 中 6 / 高 8，同 Unity）, WEB_LIGHT_CAP)：网页上限 4（8 盏常驻点光源每个受光片元多 8 次光照计算，前向渲染扛不住）。
 */
import * as THREE from 'three';
import { FxHandle, FxSlot } from './handle';
import { type FxRgba, linear } from './color';

export const MAX_LIGHTS = 8;
/** 网页常驻点光源上限（见文件头） */
export const WEB_LIGHT_CAP = 4;

class LightSlot extends FxSlot {
  age = 0;
  life = 0;
  peak = 0;
  fade = -1;
  fadeFrom = 0;
  follow: THREE.Object3D | null = null;
  readonly followOffset = new THREE.Vector3();

  constructor(readonly light: THREE.PointLight) {
    super();
  }

  cancelFx(): void {
    if (!this.active || this.fade >= 0) return;
    this.fade = 0;
    this.fadeFrom = this.light.intensity;
  }

  override moveFx(position: THREE.Vector3): void {
    this.light.position.copy(position);
  }
}

/**
 * Unity 灯的强度 → three 点光源（物理衰减 decay 2、distance = range）的强度：两边都是范围内平方反比 × 平滑截止，
 * 差在 three 的兰伯特漫反射带 1/π（URP 不带），所以乘 π 才是同样的亮度
 */
export const LIGHT_INTENSITY_SCALE = Math.PI;

export class FxLightPool {
  readonly group = new THREE.Group();
  private readonly slots: LightSlot[] = [];
  private capacity: number;

  constructor(capacity: number) {
    this.group.name = 'fx.lights';
    this.capacity = 0;
    this.setCapacity(capacity);
  }

  /** 盏数（换关时按画质档调）：只增不减地建灯，超出的熄掉并隐藏 */
  setCapacity(fxLights: number): void {
    const cap = Math.max(0, Math.min(MAX_LIGHTS, WEB_LIGHT_CAP, Math.floor(fxLights)));
    while (this.slots.length < cap) {
      const l = new THREE.PointLight(0xffffff, 0, 6, 2);
      l.castShadow = false;
      l.name = `fx.light${this.slots.length}`;
      this.group.add(l);
      this.slots.push(new LightSlot(l));
    }
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.light.visible = i < cap;
      if (i >= cap) this.release(s);
    }
    this.capacity = cap;
  }

  get size(): number {
    return this.capacity;
  }

  flash(position: THREE.Vector3, color: FxRgba, peak: number, range: number, life: number, follow: THREE.Object3D | null = null): FxHandle {
    if (!(peak > 0) || !(range > 0) || !(life > 0) || !Number.isFinite(position.x + position.y + position.z)) return FxHandle.NONE;
    const cap = this.capacity;
    if (cap <= 0) return FxHandle.NONE;
    let s: LightSlot | null = null;
    for (let i = 0; i < cap; i++) {
      if (!this.slots[i].active) {
        s = this.slots[i];
        break;
      }
    }
    if (!s) {
      let dim = Infinity;
      for (let i = 0; i < cap; i++) {
        const v = this.slots[i].light.intensity;
        if (v < dim) {
          dim = v;
          s = this.slots[i];
        }
      }
    }
    if (!s) return FxHandle.NONE;
    s.claim();
    s.age = 0;
    s.life = life;
    s.peak = peak * LIGHT_INTENSITY_SCALE;
    s.fade = -1;
    s.follow = follow;
    if (follow) s.followOffset.copy(position).sub(follow.getWorldPosition(_v));
    else s.followOffset.set(0, 0, 0);
    const l = s.light;
    l.position.copy(position);
    linear(color, l.color);
    l.distance = range;
    l.intensity = s.peak * 0.15;
    return FxHandle.of(s);
  }

  private release(s: LightSlot): void {
    s.active = false;
    s.follow = null;
    s.light.intensity = 0;
  }

  clear(): void {
    for (const s of this.slots) this.release(s);
  }

  /** 正在亮的灯（测试 / 统计） */
  get lit(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const s of this.slots) {
      if (!s.active) continue;
      const l = s.light;
      if (s.follow) l.position.copy(s.follow.getWorldPosition(_v)).add(s.followOffset);
      if (s.fade >= 0) {
        s.fade += dt;
        const o = s.fade / 0.1;
        if (o >= 1) this.release(s);
        else l.intensity = s.fadeFrom * (1 - o) * (1 - o);
        continue;
      }
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) {
        this.release(s);
        continue;
      }
      const k = t < 0.08 ? t / 0.08 : ((1 - t) * (1 - t)) / (0.92 * 0.92);
      l.intensity = s.peak * Math.min(1, k);
    }
  }
}

const _v = new THREE.Vector3();
