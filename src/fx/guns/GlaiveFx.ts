/**
 * 回雪环刃的专属特效（约定见 ./kit.ts）：
 *   · 出手（glaiveThrow）：枪口甩出三道往前的细刃风 + 一小道弧光；就在镜头前不到一米，只用细丝和小弧，不放光团；
 *   · 飞行中（glaiveWake；Projectiles 每 0.03 秒调一次，约一米一道）：环刃身后留下一圈圈白色刃风残影——和环刃同一个倾角的
 *     细弧，原地接着转小半圈、略微放大、0.18 秒淡掉，连起来是一串越来越淡的环；环沿上甩出一两片「雪」（会闪的小星芒，慢慢往下飘）；
 *   · 切过敌人（glaiveHit）：一道比环刃大一圈的亮弧（切痕）+ 沿刃口方向左右各一条长拉丝（一刀切过去的那条线）+ 顺着飞行方向溅出的白火花；
 *   · 折返点（glaiveTurn）：一个垂直于飞行方向的薄环从 0.2 米放大到 1.45 米（从掷出的人看正好是个正圆），环沿一圈细丝、
 *     两道抡圆了的弧光、一小撮雪；撞墙折返（wall）环小一点、火花往回溅。亮地面上垫一小团冷灰暗底，白环才读得出来；
 *   · 接住（glaiveCatch；pos 在枪口 / 架上）：正对镜头的一个小环（半径 2.5 → 8.5 厘米）+ 几根短丝 + 两颗小星，清脆的一闪，不糊准星。
 * 弹体本身（旋转的月牙环 + 冷白拖尾）在 combat/ProjectileVisuals.ts 的 'glaive'，不在这里。
 *
 * 弧光和薄环是本类自己的池化网格（ARCS + RINGS 个，构造时一次建好挂在 kit.root 下，换关预编译时连它们一起编）：
 * 几何体和模板材质是模块级缓存，实例材质从模板 clone（同一个着色器程序）；满了复用最旧的。
 * 离镜头不到 3 米的弧光 / 薄环在渲染前按距离压暗（onBeforeRender）：贴脸切过敌人、刚出手、快飞回手里时不会横过整个画面。
 * 限流（每帧）：出手 2、残影 4、切痕 5、折返 3、接住 2；都在 update 里清零。
 */
import * as THREE from 'three';
import { FADE_FLICKER, SHAPE_STAR, STYLE_GLINT, STYLE_GLOW, STYLE_SMOKE, type ParticleStyle } from '../Particles';
import { ORDER_FLASH, WHITE, finite3, hexToColor, jitter, mixColor, rand, randomDir } from '../shared';
import type { GunFx, GunFxKit, GunFxLab } from './kit';

const THROW_PER_FRAME = 2;
const WAKE_PER_FRAME = 4;
const HIT_PER_FRAME = 5;
const TURN_PER_FRAME = 3;
const CATCH_PER_FRAME = 2;
/** 弧光池：残影每 0.03 秒一道、活 0.18 秒，一枚环刃同时约 6 道；空中常有两枚，再留切痕 / 折返的余量 */
const ARCS = 24;
/** 薄环池：折返、接住各用一个，寿命都不到 0.3 秒 */
const RINGS = 6;
/** 环刃的倾角（弧度）：同 combat/ProjectileVisuals.ts 的 GLAIVE_BANK_X / GLAIVE_BANK_Z——残影要和环刃在同一个平面里 */
const BANK_X = -0.95;
const BANK_Z = 0.3;
/** 环刃半径的缺省值（米；定义里 projectile.radius） */
const RADIUS = 0.34;
/** 残影：寿命、起始不透明度、原地接着转的角速度（弧度 / 秒）、淡出时放大到几倍 */
const WAKE_LIFE = 0.18;
const WAKE_PEAK = 0.6;
const WAKE_SPIN = 26;
const WAKE_GROW = 1.18;
/** 弧光 / 薄环的亮度倍率（加法材质，超过 1 的部分往白里冲；远处只有一两个像素宽，不提亮就读不出来；再高在亮沙地上会糊成一片白） */
const BRIGHT = 1.3;
/** 折返薄环：寿命与半径（米） */
const TURN_LIFE = 0.3;
const TURN_R0 = 0.2;
const TURN_R1 = 1.45;
const TURN_R1_WALL = 0.85;
/** 弧光 / 薄环离镜头不到 NEAR_FULL 米开始压暗，近到 NEAR_FROM 米时只剩 NEAR_DIM 倍 */
const NEAR_FROM = 0.8;
const NEAR_FULL = 3.2;
const NEAR_DIM = 0.12;
/** 垫在折返环底下的冷灰暗底（亮地面 / 天空前面白环才有对比） */
const COLD_UNDER = 0x2b3a55;

/** 「雪」：会闪的小星芒，甩出来以后很快慢下来、往下飘 */
const STYLE_SNOW: ParticleStyle = { gravity: 2.4, drag: 2.8, grow: 0.2, alpha: 0.95, shape: SHAPE_STAR, fade: FADE_FLICKER, bounce: false };

const _c = new THREE.Color();
const _hot = new THREE.Color();
const _under = new THREE.Color();
const _dir = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _bank = new THREE.Quaternion().setFromEuler(new THREE.Euler(BANK_X, 0, BANK_Z));
const _Z = new THREE.Vector3(0, 0, 1);
const _Y = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const _spinQ = new THREE.Quaternion();
const _ringQ = new THREE.Quaternion();

let arcGeo: THREE.BufferGeometry | null = null;
let ringGeo: THREE.BufferGeometry | null = null;
let template: THREE.MeshBasicMaterial | null = null;

/** 一道刃风弧（XZ 平面、半径 1、张角约 200°）：中间宽、两头收尖，外沿齐、往里收——像刀光而不是一段圆环 */
function windArc(): THREE.BufferGeometry {
  if (arcGeo) return arcGeo;
  const seg = 28, span = Math.PI * 1.12;
  const pos = new Float32Array((seg + 1) * 2 * 3);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const a = (t - 0.5) * span;
    // 头（转动的前方，t = 1）粗、尾巴拖得细长
    const wide = 0.24 * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.7)), 0.8);
    const r0 = 1 - wide, r1 = 1 + wide * 0.18;
    const cs = Math.cos(a), sn = Math.sin(a);
    pos.set([cs * r0, 0, sn * r0, cs * r1, 0, sn * r1], i * 6);
    if (i < seg) {
      const o = i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  arcGeo = g;
  return g;
}

/** 一个薄环（XY 平面、半径 1）：粗细沿圈略有起伏，放大时不像一根死板的圆线 */
function thinRing(): THREE.BufferGeometry {
  if (ringGeo) return ringGeo;
  const seg = 48;
  const pos = new Float32Array((seg + 1) * 2 * 3);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const half = 0.042 + 0.022 * (0.5 + 0.5 * Math.sin(a * 3 + 0.6));
    const cs = Math.cos(a), sn = Math.sin(a);
    pos.set([cs * (1 - half), sn * (1 - half), 0, cs * (1 + half), sn * (1 + half), 0], i * 6);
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

function slashMaterial(): THREE.MeshBasicMaterial {
  if (!template) {
    // 加法、不写深度、不走色调映射；不吃雾（加法材质混雾色会在远处凭空发亮）。
    // forceSinglePass：双面半透明材质 three 默认背面、正面各画一遍；加法又不写深度，两面叠加与先后无关，一遍画出来一样，省一半绘制
    template = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide, forceSinglePass: true, fog: false,
    });
  }
  return template.clone();
}

/** 一道池化的弧光 / 薄环 */
interface Slash {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  live: boolean;
  age: number;
  life: number;
  stamp: number;
  /** 半径（米）：起 → 止（缓出） */
  s0: number;
  s1: number;
  /** 起始不透明度 */
  peak: number;
  /** 这一帧淡出后的不透明度（渲染前再按离镜头的远近压一次，见 make） */
  alpha: number;
  /** 在自己的平面里接着转的角速度（弧度 / 秒；弧光用，粗的那头朝前） */
  spin: number;
  /** 正对镜头（接住的小环） */
  face: boolean;
  /** 主色（线性空间）；刚出现时偏白，淡出时回到主色 */
  r: number; g: number; b: number;
}

export class GlaiveFx implements GunFx {
  private readonly arcs: Slash[] = [];
  private readonly rings: Slash[] = [];
  private stamp = 0;
  private throwN = 0;
  private wakeN = 0;
  private hitN = 0;
  private turnN = 0;
  private catchN = 0;

  constructor(private readonly kit: GunFxKit) {
    for (let i = 0; i < ARCS; i++) this.arcs.push(this.make(windArc(), `fx.glaiveArc${i}`, false));
    for (let i = 0; i < RINGS; i++) this.rings.push(this.make(thinRing(), `fx.glaiveRing${i}`, true));
  }

  private make(geo: THREE.BufferGeometry, name: string, canFace: boolean): Slash {
    const mat = slashMaterial();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.visible = false;
    mesh.renderOrder = ORDER_FLASH;
    const s: Slash = { mesh, mat, live: false, age: 0, life: 1, stamp: 0, s0: 1, s1: 1, peak: 1, alpha: 0, spin: 0, face: false, r: 1, g: 1, b: 1 };
    // 渲染这一个网格之前才知道是哪台相机（three 紧接着才上传这份材质的 uniform、算 modelViewMatrix，当帧生效）：
    //   · 正对镜头的小环（接住）：朝向抄相机的；
    //   · 其余的：离镜头太近就压暗（贴脸切过敌人 / 刚出手 / 快飞回手里时，一米外的大弧会横过整个画面）
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      if (canFace && s.face) {
        mesh.quaternion.copy(camera.quaternion);
        mesh.updateMatrixWorld();
        mat.opacity = s.alpha;
        return;
      }
      const d = _p.setFromMatrixPosition(camera.matrixWorld).distanceTo(mesh.position);
      mat.opacity = s.alpha * Math.min(1, Math.max(NEAR_DIM, (d - NEAR_FROM) / (NEAR_FULL - NEAR_FROM)));
    };
    this.kit.root.add(mesh);
    return s;
  }

  /** 空闲的槽；没有就复用最旧的 */
  private take(pool: Slash[]): Slash {
    let oldest = pool[0];
    for (const s of pool) {
      if (!s.live) return s;
      if (s.stamp < oldest.stamp) oldest = s;
    }
    return oldest;
  }

  /** 点亮一道：位置 / 朝向（quat）/ 半径 s0 → s1 / 寿命 / 起始不透明度；颜色取 _c（主色）与 _hot（起始的白热色） */
  private show(pool: Slash[], pos: THREE.Vector3, quat: THREE.Quaternion, s0: number, s1: number, life: number, peak: number, spin = 0, face = false): Slash {
    const s = this.take(pool);
    s.live = true;
    s.age = 0;
    s.life = life;
    s.stamp = ++this.stamp;
    s.s0 = s0;
    s.s1 = s1;
    s.peak = peak;
    s.spin = spin;
    s.face = face;
    s.r = _c.r; s.g = _c.g; s.b = _c.b;
    s.mesh.position.copy(pos);
    s.mesh.quaternion.copy(quat);
    s.mesh.scale.setScalar(s0);
    s.mat.color.copy(_hot).multiplyScalar(BRIGHT);
    s.alpha = peak;
    s.mat.opacity = peak;
    s.mesh.visible = true;
    return s;
  }

  /** 环刃所在平面的朝向（飞行方向 dir + 固定倾角，再绕环轴转 turn 弧度）写进 _q；平面里的两根轴写进 _u（刃口方向：左右）/ _w（前后） */
  private blade(dir: THREE.Vector3, turn: number): void {
    _q.setFromUnitVectors(_Z, dir).multiply(_bank);
    _u.set(1, 0, 0).applyQuaternion(_q);
    _w.set(0, 0, 1).applyQuaternion(_q);
    if (turn !== 0) _q.multiply(_spinQ.setFromAxisAngle(_Y, turn));
  }

  /** 几片「雪」：从 pos 附近半径 r 的环沿上甩出去（要先调过 blade()） */
  private snow(pos: THREE.Vector3, r: number, n: number, speed: number, carryX: number, carryY: number, carryZ: number): void {
    const glow = this.kit.glow;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // 环沿上的点，沿切线甩出去
      const px = _u.x * ca + _w.x * sa, py = _u.y * ca + _w.y * sa, pz = _u.z * ca + _w.z * sa;
      const tx = -_u.x * sa + _w.x * ca, ty = -_u.y * sa + _w.y * ca, tz = -_u.z * sa + _w.z * ca;
      const sp = speed * rand(0.6, 1.2);
      glow.spawn(
        STYLE_SNOW, pos.x + px * r, pos.y + py * r, pos.z + pz * r,
        tx * sp + carryX + jitter(0.5), ty * sp + carryY + jitter(0.5), tz * sp + carryZ + jitter(0.5),
        i & 1 ? _hot : _c, rand(0.045, 0.08), rand(0.26, 0.42),
      );
    }
  }

  /** 出手：枪口甩出的几道刃风。pos = 枪口（主场景世界坐标），dir = 出手方向（单位向量） */
  glaiveThrow(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void {
    if (!finite3(dir) || dir.lengthSq() < 1e-8 || this.throwN >= THROW_PER_FRAME) return;
    this.throwN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.6, _hot);
    _dir.copy(dir).normalize();
    this.blade(_dir, Math.random() * Math.PI * 2);
    // 一小道弧光：环刃离架的那一下
    _p.copy(pos).addScaledVector(_dir, 0.18);
    this.show(this.arcs, _p, _q, 0.07, 0.2, 0.1, 0.55, WAKE_SPIN);
    // 三道往前的细刃风：沿环刃平面左右岔开一点，不受重力
    const n = kit.count(3);
    for (let i = 0; i < n; i++) {
      const side = (i - (n - 1) / 2) * 0.16 + jitter(0.05);
      const sp = rand(15, 21);
      kit.sparks.spawn(
        pos.x + _u.x * side * 0.2, pos.y + _u.y * side * 0.2, pos.z + _u.z * side * 0.2,
        (_dir.x + _u.x * side) * sp, (_dir.y + _u.y * side) * sp, (_dir.z + _u.z * side) * sp,
        i === 1 ? _hot : _c, rand(0.055, 0.085), 0.011, 0,
      );
    }
    this.snow(_p, 0.05, 2, 1.6, _dir.x * 3, _dir.y * 3, _dir.z * 3);
  }

  /** 飞行中的刃风残影：pos = 环刃中心，vel = 速度（米 / 秒），radius = 环刃半径（米） */
  glaiveWake(pos: THREE.Vector3, vel: THREE.Vector3, color: number, radius = RADIUS): void {
    if (!finite3(vel) || this.wakeN >= WAKE_PER_FRAME) return;
    const speed = vel.length();
    if (speed < 1e-3) return;
    this.wakeN++;
    const r = Number.isFinite(radius) && radius > 0 ? Math.min(2, radius) : RADIUS;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.35, _hot);
    _dir.copy(vel).multiplyScalar(1 / speed);
    this.blade(_dir, Math.random() * Math.PI * 2);
    this.show(this.arcs, pos, _q, r, r * WAKE_GROW, WAKE_LIFE, WAKE_PEAK, WAKE_SPIN);
    // 环沿甩出的雪：带一点环刃的前进速度，很快慢下来往下飘
    this.snow(pos, r, this.kit.count(2), 2.6, vel.x * 0.06, vel.y * 0.06, vel.z * 0.06);
  }

  /** 切过敌人：pos = 命中点，dir = 环刃飞行方向（单位向量） */
  glaiveHit(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void {
    if (!finite3(dir) || dir.lengthSq() < 1e-8 || this.hitN >= HIT_PER_FRAME) return;
    this.hitN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.65, _hot);
    _dir.copy(dir).normalize();
    this.blade(_dir, Math.random() * Math.PI * 2);
    // 切痕：一道比环刃大一圈的亮弧，一闪就没
    this.show(this.arcs, pos, _q, RADIUS * 0.9, RADIUS * 2.1, 0.14, 1, WAKE_SPIN * 0.5);
    // 一刀切过去的那条线：沿刃口方向（环刃平面里垂直于飞行方向的那根轴）左右各一条长拉丝，中间一点白芯
    for (const sx of [1, -1]) {
      const sp = rand(15, 20) * sx;
      kit.sparks.spawn(pos.x, pos.y, pos.z, _u.x * sp + _dir.x * 2, _u.y * sp + _dir.y * 2, _u.z * sp + _dir.z * 2, _hot, rand(0.08, 0.1), 0.034, 0);
    }
    kit.glow.spawn(STYLE_GLOW, pos.x, pos.y, pos.z, 0, 0, 0, _hot, 0.2, 0.08);
    // 顺着飞行方向溅出去的白火花（会下坠、会弹）
    const n = kit.count(7);
    for (let i = 0; i < n; i++) {
      const sp = rand(4, 10);
      kit.sparks.spawn(pos.x, pos.y, pos.z, _dir.x * sp + jitter(3.5), _dir.y * sp + jitter(3.5) + 1.2, _dir.z * sp + jitter(3.5), i % 3 === 0 ? _c : _hot, rand(0.12, 0.22), 0.02, 11);
    }
    this.snow(pos, RADIUS * 0.6, 2, 2.2, _dir.x * 1.5, _dir.y * 1.5 + 0.6, _dir.z * 1.5);
  }

  /** 折返点：pos = 折返的位置，dir = 折返前的飞行方向（单位向量）；wall = 撞墙 / 落地折返 */
  glaiveTurn(pos: THREE.Vector3, dir: THREE.Vector3, color: number, wall: boolean): void {
    if (this.turnN >= TURN_PER_FRAME) return;
    this.turnN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.6, _hot);
    if (finite3(dir) && dir.lengthSq() > 1e-8) _dir.copy(dir).normalize();
    else _dir.set(0, 0, -1);
    // 暗底先垫上（普通混合，画在加法的环后面）
    hexToColor(COLD_UNDER, _under);
    kit.smoke.spawn(STYLE_SMOKE, pos.x, pos.y, pos.z, 0, 0, 0, _under, 0.55, 0.26, 0);
    // 薄环：垂直于飞行方向，从掷出的人看是个正圆
    _ringQ.setFromUnitVectors(_Z, _dir);
    this.show(this.rings, pos, _ringQ, TURN_R0, wall ? TURN_R1_WALL : TURN_R1, TURN_LIFE, 0.9);
    // 两道抡圆了的弧光：环刃在这儿甩了个头
    this.blade(_dir, Math.random() * Math.PI * 2);
    this.show(this.arcs, pos, _q, RADIUS, RADIUS * 1.5, 0.2, 0.8, WAKE_SPIN * 1.4);
    _q.multiply(_spinQ.setFromAxisAngle(_Y, Math.PI));
    this.show(this.arcs, pos, _q, RADIUS * 0.8, RADIUS * 1.25, 0.2, 0.6, WAKE_SPIN * 1.4);
    // 环沿一圈细丝：在垂直于飞行方向的平面里往外；撞墙的往回溅、会下坠
    _u.set(1, 0, 0).applyQuaternion(_ringQ);
    _w.set(0, 1, 0).applyQuaternion(_ringQ);
    const n = kit.count(wall ? 12 : 9);
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2 + jitter(0.25);
      const ca = Math.cos(a), sa = Math.sin(a);
      const sp = rand(4, 7), back = wall ? -rand(2, 6) : 0;
      kit.sparks.spawn(
        pos.x, pos.y, pos.z,
        (_u.x * ca + _w.x * sa) * sp + _dir.x * back, (_u.y * ca + _w.y * sa) * sp + _dir.y * back, (_u.z * ca + _w.z * sa) * sp + _dir.z * back,
        i & 1 ? _c : _hot, rand(0.12, 0.2), 0.014, wall ? 9 : 0,
      );
    }
    // 一小撮雪、中心一闪（小，不盖住后面的敌人）、一盏短灯
    const flakes = kit.count(6);
    for (let i = 0; i < flakes; i++) {
      randomDir(_p);
      const sp = rand(1, 2.6);
      kit.glow.spawn(STYLE_SNOW, pos.x + _p.x * 0.2, pos.y + _p.y * 0.2, pos.z + _p.z * 0.2, _p.x * sp, _p.y * sp + 0.8, _p.z * sp, i & 1 ? _hot : _c, rand(0.05, 0.09), rand(0.3, 0.5));
    }
    kit.flashes.sphere(pos, 0.14, wall ? 0.6 : 0.8, color, 0.15);
    kit.glow.spawn(STYLE_GLOW, pos.x, pos.y, pos.z, 0, 0, 0, _hot, 0.9, 0.12);
    kit.light(pos.x, pos.y, pos.z, color, 5, 5, 0.1);
  }

  /** 接住飞回的环刃：pos 在枪口 / 架上（镜头前不到一米），只放一个小环、几根短丝和两颗小星 */
  glaiveCatch(pos: THREE.Vector3, color: number): void {
    if (this.catchN >= CATCH_PER_FRAME) return;
    this.catchN++;
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.7, _hot);
    this.show(this.rings, pos, _ringQ.identity(), 0.025, 0.085, 0.14, 0.6, 0, true);
    const n = kit.count(5);
    for (let i = 0; i < n; i++) {
      randomDir(_p);
      const sp = rand(1.4, 2.8);
      kit.sparks.spawn(pos.x, pos.y, pos.z, _p.x * sp, _p.y * sp, _p.z * sp, i & 1 ? _c : _hot, rand(0.06, 0.1), 0.008, 0);
    }
    for (let i = 0; i < 2; i++) {
      randomDir(_p);
      kit.glow.spawn(STYLE_GLINT, pos.x + _p.x * 0.05, pos.y + _p.y * 0.05, pos.z + _p.z * 0.05, _p.x * 0.6, _p.y * 0.6 + 0.3, _p.z * 0.6, _hot, rand(0.03, 0.05), rand(0.12, 0.2));
    }
  }

  update(dt: number): void {
    this.throwN = this.wakeN = this.hitN = this.turnN = this.catchN = 0;
    if (!(dt > 0)) return;
    this.advance(this.arcs, dt);
    this.advance(this.rings, dt);
  }

  private advance(pool: Slash[], dt: number): void {
    for (const s of pool) {
      if (!s.live) continue;
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) {
        s.live = false;
        s.mesh.visible = false;
        continue;
      }
      // 缓出放大；由白热回到主色；二次淡出
      const e = 1 - (1 - t) * (1 - t) * (1 - t);
      s.mesh.scale.setScalar(s.s0 + (s.s1 - s.s0) * e);
      // 弧光的粗头在角度增大的那一头（绕 −Y 转才是头朝前）
      if (s.spin !== 0) s.mesh.rotateY(-s.spin * dt);
      const hot = (1 - t) * (1 - t);
      s.mat.color.setRGB(s.r + (1 - s.r) * hot * 0.6, s.g + (1 - s.g) * hot * 0.6, s.b + (1 - s.b) * hot * 0.6).multiplyScalar(BRIGHT);
      s.alpha = s.peak * (1 - t) * (1 - t * 0.5);
      s.mat.opacity = s.alpha;
    }
  }

  clear(): void {
    for (const pool of [this.arcs, this.rings]) {
      for (const s of pool) {
        s.live = false;
        s.mesh.visible = false;
      }
    }
    this.throwN = this.wakeN = this.hitN = this.turnN = this.catchN = 0;
  }
}

/**
 * fxLab 的演示（fx-lab.html?play=glaive）：照游戏里的节奏掷一枚——出手 → 一路残影飞出 24 米（途中切过 8 米处的敌人）→ 折返薄环 →
 * 加速飞回（再切一次）→ 接住；0.67 秒后（射速 1.5）第二枚朝右边的墙掷，6 米处撞墙折返。
 */
export function glaiveLab(lab: GunFxLab): void {
  const STEEL = 0xe8f4ff;
  const SPEED = 38, BACK = SPEED * 1.25, WAKE = 0.03;
  const throwOne = (at: number, target: THREE.Vector3, reach: number, wall: boolean, foe: THREE.Vector3 | null): void => {
    const from = lab.muzzle();
    const dir = target.clone().sub(from).normalize();
    const far = from.clone().addScaledVector(dir, reach);
    const home = lab.v(0.12, 1.3, -1.2);
    const back = home.clone().sub(far).normalize();
    const tOut = reach / SPEED, tBack = far.distanceTo(home) / BACK;
    lab.after(at, () => lab.fx.glaiveThrow?.(from, dir, STEEL));
    for (let t = WAKE * 2; t < tOut; t += WAKE) {
      const p = from.clone().addScaledVector(dir, t * SPEED);
      lab.after(at + t, () => lab.fx.glaiveWake?.(p, dir.clone().multiplyScalar(SPEED), STEEL, 0.34));
    }
    lab.after(at + tOut, () => lab.fx.glaiveTurn?.(far, dir, STEEL, wall));
    for (let t = WAKE; t < tBack; t += WAKE) {
      const p = far.clone().addScaledVector(back, t * BACK);
      // 快到手里时残影跟着环刃一起缩小（同 Projectiles 的 returnShrink）
      const size = 0.34 * Math.min(1, 0.45 + (0.55 * (tBack - t) * BACK) / 3);
      lab.after(at + tOut + t, () => lab.fx.glaiveWake?.(p, back.clone().multiplyScalar(BACK), STEEL, size));
    }
    if (foe) {
      const d = foe.distanceTo(from);
      if (d < reach) {
        lab.after(at + d / SPEED, () => lab.fx.glaiveHit?.(foe, dir, STEEL));
        lab.after(at + tOut + (reach - d) / BACK, () => lab.fx.glaiveHit?.(foe, back, STEEL));
      }
    }
    lab.after(at + tOut + tBack, () => lab.fx.glaiveCatch?.(lab.muzzle(), STEEL));
  };
  // 平着掷（瞄敌人的肩膀高度）：折返点还在半空，不会扎进地里
  const foe = lab.foe(0).setY(1.42);
  throwOne(0, foe, 24, false, foe);
  throwOne(1 / 1.5, lab.v(5, 1.4, -5), 6, true, null);
}
