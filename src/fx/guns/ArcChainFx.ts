/**
 * 连珠雷铳的专属特效（约定见 ./kit.ts）：
 *   · 枪口（chainMuzzle）：分叉电火而不是火焰——三股沿射向岔开的细电丝，每股半路再岔出一根，外加两三颗光屑。
 *     就在镜头前不到一米：只用细丝和小星，不放光团、不借闪电（闪电两端自带的大光团会糊屏）；第一人称枪模自己还有一组叉火（WeaponModels.buildArcchain）；
 *   · 每一跳（chainHop；相邻两跳由玩法侧错开约 45 ms 依次调）：一道锯齿电弧 from → to，跳点炸一小团电火花——
 *     不受重力的直电丝往四周迸、几颗星芒光屑、垫一小团靛紫暗底（亮地面上电弧才读得出来），第一跳借一盏短灯；越往后的跳火花越少；
 *   · 最后一跳（chainEnd）：收尾一个小电环——正对镜头、带锯齿的细环从 0.2 米放大到 0.95 米，边放大边跳着转、由白转元素色淡出，
 *     中心一闪，脚下不远有地面的话再贴一圈淡淡的地环。
 * 主弹道的青白细电光走通用的 ctx.fx.tracer（Firing 里出），不在这里。
 *
 * 电环是本类自己的池化网格（RINGS 个，构造时一次建好挂在 kit.root 下，换关预编译时连它一起编）：几何体和模板材质是模块级缓存，
 * 实例材质从模板 clone（同一个着色器程序）。朝向镜头在 onBeforeRender 里做（three 在它之后才算 modelViewMatrix，当帧就对）。
 * 限流：枪口每帧最多 2 次、跳点的火花每帧最多 6 处（电弧本身不限）、收尾每帧最多 3 个；都在 update 里清零。
 */
import * as THREE from 'three';
import { STYLE_GLINT, STYLE_GLOW, STYLE_SMOKE } from '../Particles';
import { ORDER_FLASH, WHITE, finite3, hexToColor, jitter, mixColor, rand, randomDir } from '../shared';
import type { GunFx, GunFxKit, GunFxLab } from './kit';

const MUZZLE_PER_FRAME = 2;
const BURST_PER_FRAME = 6;
const END_PER_FRAME = 3;
/** 每一跳垫在锯齿闪电底下的那道直光：宽度（米，逐跳变细）与时长（秒） */
const HOP_FLASH_WIDTH = 0.07;
const HOP_FLASH_TIME = 0.06;
/** 电环池（一发最多一个、寿命 0.26 秒，射速 3.2 时同时只有一个；留余量给射速词条） */
const RINGS = 4;
const RING_LIFE = 0.26;
const RING_R0 = 0.2;
const RING_R1 = 0.95;
/** 电环每隔这么久跳着转一下（锯齿跟着闪） */
const RING_JITTER = 0.04;
/** 雷的暗边（docs/art/fx-style.md 2.1：靛紫），同 Fx.ts 的 SHOCK_UNDER */
const SHOCK_UNDER = 0x2a2f6e;
/** 电环往镜头这边提的最大距离（米） */
const RING_PULL = 0.7;
/** 脚下多近才贴地环（米） */
const GROUND_REACH = 1.7;

const _c = new THREE.Color();
const _hot = new THREE.Color();
const _under = new THREE.Color();
const _dir = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _p = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _RIGHT = new THREE.Vector3(1, 0, 0);

let ringGeo: THREE.BufferGeometry | null = null;
let ringTemplate: THREE.MeshBasicMaterial | null = null;

/** 带锯齿的单位细环（XY 平面、半径约 1）：内外沿一起按折线进出，看着像一圈电弧而不是光滑的圆 */
function electricRing(): THREE.BufferGeometry {
  if (ringGeo) return ringGeo;
  const seg = 44;
  const pos = new Float32Array((seg + 1) * 2 * 3);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    // 首尾同一个偏移，环才闭得上
    const k = i % seg;
    const off = (k % 2 === 0 ? 1 : -1) * (0.035 + 0.045 * Math.abs(Math.sin(k * 2.399))) + 0.03 * Math.sin(k * 0.9);
    const half = 0.022 + 0.014 * Math.abs(Math.sin(k * 1.7));
    const r0 = 1 + off - half, r1 = 1 + off + half;
    const cs = Math.cos(a), sn = Math.sin(a);
    pos.set([cs * r0, sn * r0, 0, cs * r1, sn * r1, 0], i * 6);
    if (i < seg) {
      const o = i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  ringGeo = g;
  return g;
}

function ringMaterial(): THREE.MeshBasicMaterial {
  if (!ringTemplate) {
    // 加法、不写深度、不走色调映射；不吃雾（加法材质混雾色会在远处凭空发亮）。
    // forceSinglePass：双面半透明材质 three 默认背面、正面各画一遍；加法又不写深度，一遍画出来一样，省一半绘制
    ringTemplate = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
  }
  return ringTemplate.clone();
}

interface Ring {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  /** 环心（最后一个目标的身体中心）；网格的实际位置每帧从它往镜头提一点 */
  at: THREE.Vector3;
  live: boolean;
  age: number;
  stamp: number;
  /** 绕视线的转角（跳着变） */
  roll: number;
  rejitter: number;
  flicker: number;
  /** 主色（线性空间） */
  r: number; g: number; b: number;
}

export class ArcChainFx implements GunFx {
  private readonly rings: Ring[] = [];
  private stamp = 0;
  /** 给直光当「帧号」用的流水号（见 chainHop） */
  private flashSeq = 0;
  private muzzleN = 0;
  private burstN = 0;
  private endN = 0;

  constructor(private readonly kit: GunFxKit) {
    const geo = electricRing();
    for (let i = 0; i < RINGS; i++) {
      const mat = ringMaterial();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `fx.arcRing${i}`;
      mesh.visible = false;
      mesh.renderOrder = ORDER_FLASH;
      const ring: Ring = { mesh, mat, at: new THREE.Vector3(), live: false, age: 0, stamp: 0, roll: 0, rejitter: 0, flicker: 1, r: 1, g: 1, b: 1 };
      // 正对镜头：渲染这一个网格之前才知道是哪台相机；这里改完世界矩阵，three 紧接着用它算 modelViewMatrix。
      // 顺手往镜头这边提一点（不超过 RING_PULL 米）：环心在敌人身体中心，不提的话刚放大的那几帧整圈埋在身体里
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        _cam.setFromMatrixPosition(camera.matrixWorld).sub(ring.at);
        const dist = _cam.length();
        if (dist > 1e-4) mesh.position.copy(ring.at).addScaledVector(_cam, Math.min(RING_PULL, dist * 0.3) / dist);
        mesh.quaternion.copy(camera.quaternion);
        mesh.rotateZ(ring.roll);
        mesh.updateMatrixWorld();
      };
      kit.root.add(mesh);
      this.rings.push(ring);
    }
  }

  /** 枪口的分叉电火：pos = 枪口（主场景世界坐标），dir = 射击方向（单位向量） */
  chainMuzzle(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void {
    if (!finite3(dir) || dir.lengthSq() < 1e-8 || this.muzzleN >= MUZZLE_PER_FRAME) return;
    this.muzzleN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.55, _hot);
    _dir.copy(dir).normalize();
    basis(_dir);
    // 三股电丝绕射向均匀岔开（整体随机转一个角），每股半路再岔出一根更偏的
    const prongs = kit.count(3);
    const spin = Math.random() * Math.PI * 2;
    for (let i = 0; i < prongs; i++) {
      const a = spin + (i / prongs) * Math.PI * 2 + jitter(0.4);
      const ca = Math.cos(a), sa = Math.sin(a);
      const lx = _u.x * ca + _w.x * sa, ly = _u.y * ca + _w.y * sa, lz = _u.z * ca + _w.z * sa;
      const sp = rand(9, 13), side = rand(0.22, 0.4);
      const vx = (_dir.x + lx * side) * sp, vy = (_dir.y + ly * side) * sp, vz = (_dir.z + lz * side) * sp;
      const life = rand(0.045, 0.07);
      kit.sparks.spawn(pos.x, pos.y, pos.z, vx, vy, vz, _hot, life, 0.011, 0);
      // 岔枝：从这一股的半路出发，往外偏得更开、短一点
      const t = life * rand(0.3, 0.5), fork = rand(0.75, 1.15), sp2 = sp * 0.7;
      kit.sparks.spawn(
        pos.x + vx * t, pos.y + vy * t, pos.z + vz * t,
        (_dir.x * 0.75 + lx * fork) * sp2 + jitter(0.8), (_dir.y * 0.75 + ly * fork) * sp2 + jitter(0.8), (_dir.z * 0.75 + lz * fork) * sp2 + jitter(0.8),
        _c, life * 0.85, 0.008, 0,
      );
    }
    for (let i = 0; i < 2; i++) {
      const sp = rand(2, 4.5);
      kit.glow.spawn(
        STYLE_GLINT, pos.x + _dir.x * 0.06, pos.y + _dir.y * 0.06, pos.z + _dir.z * 0.06,
        _dir.x * sp + jitter(1.4), _dir.y * sp + jitter(1.4), _dir.z * sp + jitter(1.4), _hot, rand(0.035, 0.055), rand(0.1, 0.18),
      );
    }
  }

  /** 一跳电弧 from → to（hop 从 1 起：第几跳）+ 跳点的一小团电火花 */
  chainHop(from: THREE.Vector3, to: THREE.Vector3, color: number, hop: number): void {
    if (!finite3(to)) return;
    const kit = this.kit;
    const h = Number.isFinite(hop) ? Math.max(1, Math.floor(hop)) : 1;
    // 越往后的跳越弱（伤害也是逐跳 ×0.7）：第 1 跳 1，之后每跳 −0.15，不低于 0.5
    const k = Math.max(0.5, 1 - 0.15 * (h - 1));
    // 电弧本身不限流：少一道就读不出「跳到哪儿了」。一道锯齿闪电（留 0.15 秒多）底下垫一道 60 ms 的直光——亮的那一下靠它，
    // 锯齿细线自己在亮地面上太淡。直光每次给一个新的「帧号」，免得同一个起点连着两发被 TrailEffects 合并成一条
    kit.trails.lightning(from, to, color);
    if (finite3(from)) kit.trails.beam(from, to, color, HOP_FLASH_WIDTH * k, HOP_FLASH_TIME, (this.flashSeq += 8));
    if (this.burstN >= BURST_PER_FRAME) return;
    this.burstN++;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.55, _hot);
    // 暗底：亮地面 / 天空前面电火花才有对比
    hexToColor(SHOCK_UNDER, _under);
    kit.smoke.spawn(STYLE_SMOKE, to.x, to.y, to.z, 0, 0, 0, _under, 0.5 * k, 0.24, 0);
    // 不受重力的直电丝往四周迸（闪电自带的那几颗是会下坠的火星，这里补的是「电」）
    const sparks = kit.count(7 * k);
    for (let i = 0; i < sparks; i++) {
      randomDir(_dir);
      const sp = rand(5, 11) * (0.7 + 0.3 * k);
      kit.sparks.spawn(to.x, to.y, to.z, _dir.x * sp, _dir.y * sp, _dir.z * sp, i % 3 === 0 ? _c : _hot, rand(0.07, 0.14), 0.015, 0);
    }
    const glints = Math.max(1, Math.round(3 * k));
    for (let i = 0; i < glints; i++) {
      randomDir(_dir);
      const sp = rand(1.5, 4);
      kit.glow.spawn(STYLE_GLINT, to.x, to.y, to.z, _dir.x * sp, _dir.y * sp + 0.6, _dir.z * sp, _hot, rand(0.07, 0.11), rand(0.18, 0.32));
    }
    if (h === 1) kit.light(to.x, to.y, to.z, color, 6, 5, 0.1);
  }

  /** 最后一跳的收尾电环：pos = 最后一个目标的身体中心 */
  chainEnd(pos: THREE.Vector3, color: number): void {
    if (this.endN >= END_PER_FRAME) return;
    this.endN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.6, _hot);
    // 电环
    const ring = this.takeRing();
    ring.live = true;
    ring.age = 0;
    ring.stamp = ++this.stamp;
    ring.roll = Math.random() * Math.PI * 2;
    ring.rejitter = RING_JITTER;
    ring.flicker = 1;
    ring.r = _c.r; ring.g = _c.g; ring.b = _c.b;
    ring.at.copy(pos);
    ring.mesh.position.copy(pos);
    ring.mesh.scale.setScalar(RING_R0);
    ring.mat.color.copy(_hot);
    ring.mat.opacity = 1;
    ring.mesh.visible = true;
    // 中心一闪（小，不盖住敌人）+ 沿环往外甩的几根电丝和光屑
    kit.flashes.sphere(pos, 0.1, 0.42, color, 0.14);
    kit.glow.spawn(STYLE_GLOW, pos.x, pos.y, pos.z, 0, 0, 0, _hot, 0.45, 0.1);
    const spokes = kit.count(8);
    const spin = Math.random() * Math.PI * 2;
    for (let i = 0; i < spokes; i++) {
      const a = spin + (i / spokes) * Math.PI * 2;
      const sp = rand(5, 8);
      // 大致在水平面里往外（带一点上下），不受重力
      kit.sparks.spawn(pos.x, pos.y, pos.z, Math.cos(a) * sp, jitter(1.6), Math.sin(a) * sp, i & 1 ? _c : _hot, rand(0.1, 0.16), 0.014, 0);
    }
    for (let i = 0; i < 3; i++) {
      randomDir(_dir);
      kit.glow.spawn(STYLE_GLINT, pos.x + _dir.x * 0.3, pos.y + _dir.y * 0.3, pos.z + _dir.z * 0.3, _dir.x * 1.5, _dir.y * 1.5 + 0.8, _dir.z * 1.5, _hot, rand(0.08, 0.12), rand(0.25, 0.4));
    }
    // 脚下不远有地面：贴一圈淡淡的地环（悬空 / 飞行敌人不贴）
    const gy = kit.groundBelow(pos);
    if (Number.isFinite(gy) && pos.y - gy >= -0.05 && pos.y - gy <= GROUND_REACH) {
      kit.ground.ring(_p.set(pos.x, gy, pos.z), 1.25, color, 0.3, false);
    }
    kit.light(pos.x, pos.y, pos.z, color, 7, 5.5, 0.12);
  }

  /** 空闲的电环；没有就复用最旧的 */
  private takeRing(): Ring {
    let oldest = this.rings[0];
    for (const r of this.rings) {
      if (!r.live) return r;
      if (r.stamp < oldest.stamp) oldest = r;
    }
    return oldest;
  }

  update(dt: number): void {
    this.muzzleN = this.burstN = this.endN = 0;
    if (!(dt > 0)) return;
    for (const ring of this.rings) {
      if (!ring.live) continue;
      ring.age += dt;
      const t = ring.age / RING_LIFE;
      if (t >= 1) {
        ring.live = false;
        ring.mesh.visible = false;
        continue;
      }
      ring.rejitter -= dt;
      if (ring.rejitter <= 0) {
        ring.rejitter = RING_JITTER;
        ring.roll += rand(0.5, 2.2);
        ring.flicker = rand(0.6, 1);
      }
      // 缓出放大；由白热转主色；二次淡出再乘闪烁
      const e = 1 - (1 - t) * (1 - t) * (1 - t);
      ring.mesh.scale.setScalar(RING_R0 + (RING_R1 - RING_R0) * e);
      const hot = (1 - t) * (1 - t);
      ring.mat.color.setRGB(ring.r + (1 - ring.r) * hot * 0.7, ring.g + (1 - ring.g) * hot * 0.7, ring.b + (1 - ring.b) * hot * 0.7).multiplyScalar(1.5);
      ring.mat.opacity = (1 - t) * (1 - t * 0.6) * ring.flicker;
    }
  }

  clear(): void {
    for (const ring of this.rings) {
      ring.live = false;
      ring.mesh.visible = false;
    }
    this.muzzleN = this.burstN = this.endN = 0;
  }
}

/** 以 d（单位向量）为轴的一组正交基，写进 _u / _w */
function basis(d: THREE.Vector3): void {
  _u.crossVectors(d, Math.abs(d.y) < 0.95 ? _UP : _RIGHT).normalize();
  _w.crossVectors(d, _u).normalize();
}

/**
 * fxLab 的演示（fx-lab.html?play=arcchain）：照游戏里的节奏打两发——
 * 第一发：枪口电火 → 主目标 → 每 45 ms 跳一下、跳满四跳 → 收尾电环；第二发（0.31 秒后，射速 3.2）：只够跳一下就断，收尾在第一跳上。
 */
export function arcChainLab(lab: GunFxLab): void {
  const SHOCK = 0x6fd8ff;
  const aim = lab.v(0, -0.05, -1).normalize();
  const shot = (at: number, stops: THREE.Vector3[]): void => {
    lab.after(at, () => {
      lab.fx.chainMuzzle?.(lab.muzzle(), aim, SHOCK);
      lab.fx.tracer(lab.muzzle(), stops[0], SHOCK, 0.022);
    });
    for (let i = 1; i < stops.length; i++) {
      lab.after(at + i * 0.045, () => {
        lab.fx.chainHop?.(stops[i - 1], stops[i], SHOCK, i);
        if (i === stops.length - 1) lab.fx.chainEnd?.(stops[i], SHOCK);
      });
    }
  };
  const a = lab.foe(0), b = lab.foe(1);
  shot(0, [a, b, lab.v(3.2, 1.0, -11), lab.v(-2.8, 1.1, -12.5), lab.v(-0.4, 2.4, -17)]);
  shot(0.3125, [a, lab.v(-2.6, 1.0, -6.5)]);
}
