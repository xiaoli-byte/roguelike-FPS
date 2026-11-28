/**
 * 第一人称喷火器的火舌（2026-11-29，朱雀步枪）：开火时从枪口（鸟喙）喷出的一串卡通火舌，画在第一人称这一层。
 *
 * 为什么要它：世界里的火焰弹体从「枪口在屏幕上的位置」出生，但弹速 24 m/s，一帧就飞出 0.4 米、第一次被画出来时已经飘到半路，
 * 看上去火是从屏幕中间冒出来的。火舌在第一人称空间里从鸟喙喷向准星前方，0.2 秒左右烧完，接上世界里弹体沿路落下的火舌。
 *
 * 画风（11-29 用户：「整体游戏画风要偏卡通」，docs/art/fx-style.md）：用 fx/Particles 的火舌形状——下宽上尖、轮廓被噪声啃、
 * 三段色阶（亮芯 / 主色 / 暗边）、不透明平涂（不用加法，亮背景前不发白），靠轮廓被啃掉消失而不是淡出；大块、少量，不靠成堆的小光点。
 * 粒子池挂在枪模根节点下（换枪时跟着枪隐藏），发射时按相机空间的准星方向换算到根节点坐标；不做贴脸淡出（枪口离镜头只有半米）。
 */
import * as THREE from 'three';
import { FADE_HOLD, ParticlePool, SHAPE_FLAME, type ParticleStyle } from '../../fx/Particles';

/** 火舌参数：每秒喷出的火舌数、寿命（秒）、出生大小（米，直径）、喷向准星前方多远（米） */
export const FLAME_JET = {
  rate: 72,
  life: [0.17, 0.26] as const,
  size: [0.09, 0.14] as const,
  reach: 1.7,
  /** 速度的随机倍数：慢的留在鸟喙口往上窜（口焰），快的冲到准星前方 */
  speed: [0.35, 1.1] as const,
  /** 方向的随机扰动（越大火舌越往前张开） */
  jitter: 0.22,
  /** 主色（线性空间由 THREE.Color 换算）：亮芯与暗边由着色器从主色推出来 */
  color: 0xff6a1f,
} as const;

/** 火舌粒子：往上窜（重力为负）、出口快后面慢、烧到末尾胀到 2.4 倍；不淡出，靠轮廓被啃掉消失 */
const JET_STYLE: ParticleStyle = { gravity: -1.8, drag: 2.2, grow: 2.4, alpha: 0.95, shape: SHAPE_FLAME, fade: FADE_HOLD, bounce: false };

const _m = new THREE.Vector3();
const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const rand = (r: readonly [number, number]): number => r[0] + Math.random() * (r[1] - r[0]);

export class FlameJet {
  /** 普通遮挡混合（不是发光池的加法）：颜色就是平涂的芯金黄 / 身橙 / 边赭红，亮沙地不会透上来洗白 */
  private readonly pool = new ParticlePool(64, false, { nearFade: false, flameCore: 0.55 });
  private readonly color = new THREE.Color(FLAME_JET.color);
  private cam: THREE.Camera | null = null;
  private acc = 0;

  /** anchor = 枪模根节点（火舌挂在它下面）；muzzle = 枪口空节点；owned / cleanup 随模型释放 */
  constructor(private readonly anchor: THREE.Object3D, private readonly muzzle: THREE.Object3D, owned: THREE.Material[], cleanup: (() => void)[]) {
    const pts = this.pool.points;
    pts.name = 'fx:flameJet';
    pts.renderOrder = 11;
    anchor.add(pts);
    owned.push(pts.material as THREE.Material);
    cleanup.push(() => pts.geometry.dispose());
  }

  /** 每帧：firing = 这一帧在喷 */
  update(dt: number, firing: boolean): void {
    if (firing) this.emit(dt);
    else this.acc = 0;
    this.pool.update(dt, -1e9);
  }

  private emit(dt: number): void {
    if (!this.cam) {
      let o: THREE.Object3D | null = this.anchor.parent;
      while (o && !(o as THREE.Camera).isCamera) o = o.parent;
      this.cam = (o as THREE.Camera | null) ?? null;
      if (!this.cam) return;
    }
    const J = FLAME_JET;
    this.anchor.updateWorldMatrix(true, false);
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(_m);
    this.anchor.worldToLocal(_m); // 枪口（根节点坐标）
    _t.set(0, -0.02, -J.reach);
    this.cam.localToWorld(_t);
    this.anchor.worldToLocal(_t); // 准星前方（根节点坐标）
    _d.subVectors(_t, _m);
    const dist = _d.length();
    _d.multiplyScalar(1 / dist);
    this.acc += dt * J.rate;
    for (; this.acc >= 1; this.acc--) {
      const life = rand(J.life);
      // 带阻尼时寿命内走的路 = v0 (1 − e^(−drag·life)) / drag：反推出能走到准星前方的出口速度
      const v0 = (dist * JET_STYLE.drag) / (1 - Math.exp(-JET_STYLE.drag * life)) * rand(J.speed);
      const vx = (_d.x + (Math.random() - 0.5) * J.jitter) * v0;
      const vy = (_d.y + (Math.random() - 0.5) * J.jitter) * v0;
      const vz = (_d.z + (Math.random() - 0.5) * J.jitter) * v0;
      // 同一帧喷出的几团按出生时刻往前补位（帧率低时一帧要喷好几团，不补位会全挤在枪口）
      const back = (this.acc - 1) / J.rate;
      this.pool.spawn(JET_STYLE, _m.x + vx * back, _m.y + vy * back, _m.z + vz * back, vx, vy, vz, this.color, rand(J.size), life);
    }
  }
}
