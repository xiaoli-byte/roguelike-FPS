/**
 * 朱雀步枪的口焰（2026-11-29）：每射出一只火鸟，鸟喙口迸一簇卡通火舌，画在第一人称这一层。
 *
 * 弹体是世界里的投射物（火鸟，visual 'firebird'，从枪口在屏幕上的位置出生、越飞越大），出生点在镜头前 0.9 米、一帧就飞出半米；
 * 口焰在第一人称空间里从鸟喙往准星方向迸出、往上窜，0.3 秒内烧完，读出「火是从鸟嘴里吐出来的」。
 *
 * 画风（11-29 用户：「整体游戏画风要偏卡通」，docs/art/fx-style.md）：用 fx/Particles 的火舌形状——下宽上尖、轮廓被噪声啃、
 * 三段色阶（亮芯 / 主色 / 暗边）、不透明平涂（不用加法，亮背景前不发白），靠轮廓被啃掉消失而不是淡出；大块、少量，不靠成堆的小光点。
 * 粒子池挂在枪模根节点下（换枪时跟着枪隐藏），发射时按相机空间的准星方向换算到根节点坐标；不做贴脸淡出（枪口离镜头只有半米）。
 */
import * as THREE from 'three';
import { FADE_HOLD, ParticlePool, SHAPE_FLAME, type ParticleStyle } from '../../fx/Particles';

/** 口焰参数：每发喷出几条火舌、寿命（秒）、出生大小（米，直径）、朝准星前方多远（米）、速度倍数、张开程度 */
export const FLAME_JET = {
  perShot: 8,
  life: [0.16, 0.3] as const,
  size: [0.07, 0.13] as const,
  reach: 0.9,
  /** 速度的随机倍数：慢的留在鸟喙口往上窜，快的跟着火球冲出去一小段 */
  speed: [0.2, 1.0] as const,
  /** 方向的随机扰动（越大口焰越往四周迸） */
  jitter: 0.7,
  /** 主色（线性空间由 THREE.Color 换算）：亮芯与暗边由着色器从主色推出来 */
  color: 0xff6a1f,
} as const;

/** 火舌粒子：往上窜（重力为负）、出口快后面慢、烧到末尾胀到 2.2 倍；不淡出，靠轮廓被啃掉消失 */
const JET_STYLE: ParticleStyle = { gravity: -2.2, drag: 3, grow: 2.2, alpha: 0.95, shape: SHAPE_FLAME, fade: FADE_HOLD, bounce: false };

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

  /** 每帧：shot = 这一帧刚射出一只火鸟（鸟喙口迸一簇火舌） */
  update(dt: number, shot: boolean): void {
    if (shot) this.burst();
    this.pool.update(dt, -1e9);
  }

  private burst(): void {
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
    for (let i = 0; i < J.perShot; i++) {
      const life = rand(J.life);
      // 带阻尼时寿命内走的路 = v0 (1 − e^(−drag·life)) / drag：反推出能走到准星前方的出口速度
      const v0 = (dist * JET_STYLE.drag) / (1 - Math.exp(-JET_STYLE.drag * life)) * rand(J.speed);
      const vx = (_d.x + (Math.random() - 0.5) * J.jitter) * v0;
      const vy = (_d.y + (Math.random() - 0.5) * J.jitter) * v0;
      const vz = (_d.z + (Math.random() - 0.5) * J.jitter) * v0;
      this.pool.spawn(JET_STYLE, _m.x, _m.y, _m.z, vx, vy, vz, this.color, rand(J.size), life);
    }
  }
}
