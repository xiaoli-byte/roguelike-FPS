/**
 * 爆竹钉铳的专属特效（约定见 ./kit.ts）：
 *   · 出膛（crackerShot）：枪口往前迸三颗金火星 + 一颗小星芒。就在镜头前不到一米、一秒六发：只用细丝，不放光团、不放烟；
 *   · 钉住（crackerStick）：钉入点朝钉尾那一侧溅几颗短火星——「钉」进去的那一下；
 *   · 挂着的爆竹钉（crackerNail；玩法侧每帧刷新，不刷新就自己收掉）：红纸筒 + 两道金箍 + 钢钉尖，钉尾一颗引线火头——
 *     火头沿引线往筒尾烧过去，越接近爆炸闪得越快（3 → 16 次 / 秒）、越亮越白，纸筒跟着一鼓一鼓；刚钉上的 0.08 秒从大一圈缩回来；
 *   · 引线火星（crackerFuse；玩法侧按引线剩余时间隔一会儿调一次）：钉尾嘶嘶往外喷的短火星，越急喷得越多越亮；
 *   · 炸开（crackerPop）：一闪（小闪光球 + 白芯）→ 红纸屑（会飘、落地后躺两秒：满地红）+ 金色火星（拉丝，飞到爆炸半径边上）+
 *     几颗落地会蹦的火星和小星芒 + 一小口往上走的硝烟；贴着地炸的（离地不到 0.7 米）留一小块焦痕和一圈细地环；借一盏短灯。
 *     闪光都比敌人的上身小；连环爆里的每一枚（chained）金火星多一点、纸屑少一点（五枚叠起来别糊成一片）。
 * 爆炸的样子全在 crackerPop：玩法侧的 combat.explode 带 noFx（通用爆炸的火球、三米焦痕、震屏一秒六次会糊屏），声音也由玩法侧出。
 * 飞行中的弹体（红纸筒 + 火星引线）在 combat/ProjectileVisuals.ts 的 'cracker'，不在这里。
 *
 * 挂着的爆竹钉是本类自己的池化网格：两个 InstancedMesh（纸筒 NAILS 个实例、火头 NAILS 个实例，一共两次绘制），构造时一次建好挂在 kit.root 下，
 * 换关预编译时连它们一起编；几何体和材质是模块级缓存。玩法侧的槽号就是实例号（超过 NAILS 的不画，火星和炸开照出）。
 * 限流（每帧）：出膛 2、钉住 4、引线火星 8、炸开 6（超了只留一闪）；都在 update 里清零。
 */
import * as THREE from 'three';
import { FADE_HOLD, SHAPE_CHUNK, STYLE_BLAST_SMOKE, STYLE_EMBER, STYLE_FIREBALL, STYLE_GLINT, STYLE_GLOW, STYLE_SKITTER, type ParticleStyle } from '../Particles';
import { ORDER_GLOW, WHITE, finite3, hexToColor, jitter, mixColor, rand, randomDir } from '../shared';
import type { GunFx, GunFxKit, GunFxLab } from './kit';

const SHOT_PER_FRAME = 2;
const STICK_PER_FRAME = 4;
const FUSE_PER_FRAME = 8;
const POP_PER_FRAME = 6;
/** 挂着的爆竹钉的实例数（定义里场上最多 48 枚，留余量） */
const NAILS = 64;
/** 这么久没人刷新就收掉（秒，特效时间；暂停时不走）：正常每帧都刷新，炸开时由 crackerPop 当场收 */
const NAIL_HOLD = 0.12;
/** 纸筒的尺寸（米；钉入点在原点，钉尾朝 +Z）：筒身 TUBE_FROM → NAIL_TAIL，半径 TUBE_R。NAIL_TAIL 同 weapons/arsenal/Firecracker.ts 的 TailLen */
const TUBE_FROM = 0.035;
const NAIL_TAIL = 0.24;
const TUBE_R = 0.034;
/** 引线露在筒尾外面的长度（米）：火头从引线梢烧到筒尾 */
const FUSE_LEN = 0.07;
/** 火头的大小（米；八面体的半径） */
const EMBER_SIZE = 0.018;
/** 炸开时离地多近才贴焦痕 / 地环（米）；两圈地环至少隔多久（秒） */
const GROUND_REACH = 0.7;
const RING_GAP = 0.18;
/** 刚钉上时从大一圈缩回来用多久（秒） */
const POP_IN = 0.08;

const PAPER_RED = 0xd4261c;
const PAPER_DEEP = 0x9c1712;
const PAPER_PINK = 0xff7a66;
const SPARK_GOLD = 0xffc861;
const BAND_GOLD = 0xf2c14e;
const STEEL = 0x4a4c55;
const CORD = 0x8a7450;
/** 硝烟：偏冷的浅灰（不是尘土色） */
const POWDER = 0xb9bcc6;

/** 红纸屑：崩出去很快慢下来、往下飘，落地就躺着（普通混合，会被光照外的环境衬出来） */
const STYLE_PAPER: ParticleStyle = { gravity: 6.5, drag: 3.4, grow: 1, alpha: 1, shape: SHAPE_CHUNK, fade: FADE_HOLD, bounce: false };

const _c = new THREE.Color();
const _hot = new THREE.Color();
const _gold = new THREE.Color();
const _paper = new THREE.Color();
const _dir = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _Z = new THREE.Vector3(0, 0, 1);
const _UP = new THREE.Vector3(0, 1, 0);
const _RIGHT = new THREE.Vector3(1, 0, 0);
const _ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

let nailGeo: THREE.BufferGeometry | null = null;
let emberGeo: THREE.BufferGeometry | null = null;
let nailMat: THREE.MeshBasicMaterial | null = null;
let emberMat: THREE.MeshBasicMaterial | null = null;

/** 引线火头每秒闪几次：急迫程度 0 → 3 次，1 → 16 次（越接近爆炸闪得越快） */
export function fuseBlinkHz(urgency: number): number {
  const u = Math.min(1, Math.max(0, Number.isFinite(urgency) ? urgency : 1));
  return 3 + 13 * u * u;
}

/**
 * 一枚爆竹钉（钉入点在原点，钉尾朝 +Z）：钢钉尖 + 红纸筒 + 两道金箍 + 筒尾的一截引线，并成一个带顶点色的几何体。
 * 材质不受光照，明暗烤在顶点色里（法线朝上的亮、朝下的暗），远处也读得出是一根圆筒。
 */
function nailBody(): THREE.BufferGeometry {
  if (nailGeo) return nailGeo;
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  /** 一段沿 +Z 的圆台：z0（半径 r0）→ z1（半径 r1） */
  const seg = (r0: number, r1: number, z0: number, z1: number, hex: number, sides: number): void => {
    const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, sides, 1).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
    const flat = g.toNonIndexed();
    const p = flat.getAttribute('position'), nm = flat.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      const shade = 0.74 + 0.26 * Math.max(-1, Math.min(1, nm.getY(i) * 0.85 + nm.getX(i) * 0.35 + nm.getZ(i) * 0.2));
      c.setHex(hex).multiplyScalar(shade);
      col.push(c.r, c.g, c.b);
    }
    g.dispose();
    flat.dispose();
  };
  seg(0.002, 0.013, -0.04, TUBE_FROM, STEEL, 6);
  seg(TUBE_R, TUBE_R, TUBE_FROM, NAIL_TAIL, PAPER_RED, 8);
  seg(TUBE_R + 0.004, TUBE_R + 0.004, TUBE_FROM + 0.015, TUBE_FROM + 0.033, BAND_GOLD, 8);
  seg(TUBE_R + 0.004, TUBE_R + 0.004, NAIL_TAIL - 0.033, NAIL_TAIL - 0.015, BAND_GOLD, 8);
  seg(0.007, 0.004, NAIL_TAIL, NAIL_TAIL + FUSE_LEN * 0.5, CORD, 5);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  nailGeo = geo;
  return geo;
}

function nailMaterial(): THREE.MeshBasicMaterial {
  if (!nailMat) nailMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  return nailMat;
}

function emberMaterial(): THREE.MeshBasicMaterial {
  // 加法、不写深度、不走色调映射；不吃雾（加法材质混雾色会在远处凭空发亮）
  if (!emberMat) emberMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
  return emberMat;
}

/** 一枚挂着的爆竹钉（实例号 = 玩法侧的槽号） */
interface NailSlot {
  live: boolean;
  /** 上一次被刷新的特效时间 */
  seen: number;
  /** 出现了多久（刚钉上的那一下缩回来用） */
  age: number;
  /** 火头闪烁的相位 */
  phase: number;
  /** 急迫程度 0..1 */
  u: number;
  pos: THREE.Vector3;
  out: THREE.Vector3;
  /** 火星的主色（线性空间） */
  color: THREE.Color;
}

export class FirecrackerFx implements GunFx {
  private readonly slots: NailSlot[] = [];
  private readonly body: THREE.InstancedMesh;
  private readonly ember: THREE.InstancedMesh;
  private liveN = 0;
  private shotN = 0;
  private stickN = 0;
  private fuseN = 0;
  private popN = 0;
  /** 上一圈地环的特效时间 */
  private ringAt = -10;

  constructor(private readonly kit: GunFxKit) {
    emberGeo ??= new THREE.OctahedronGeometry(1, 0);
    this.body = new THREE.InstancedMesh(nailBody(), nailMaterial(), NAILS);
    this.body.name = 'fx.crackerNails';
    this.ember = new THREE.InstancedMesh(emberGeo, emberMaterial(), NAILS);
    this.ember.name = 'fx.crackerEmbers';
    this.ember.renderOrder = ORDER_GLOW;
    for (const mesh of [this.body, this.ember]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // 实例散在全场，不按一个包围球裁剪
      mesh.frustumCulled = false;
      mesh.visible = false;
      for (let i = 0; i < NAILS; i++) mesh.setMatrixAt(i, _ZERO);
      kit.root.add(mesh);
    }
    // 实例色要在第一次编译之前就有（着色器按有没有这个属性分变体）
    for (let i = 0; i < NAILS; i++) this.ember.setColorAt(i, WHITE);
    for (let i = 0; i < NAILS; i++) {
      this.slots.push({ live: false, seen: -10, age: 0, phase: 0, u: 0, pos: new THREE.Vector3(), out: new THREE.Vector3(0, 1, 0), color: new THREE.Color() });
    }
  }

  /** 挂着几枚（自查用） */
  get nails(): number {
    return this.liveN;
  }

  /** 出膛：pos = 枪口（主场景世界坐标），dir = 射击方向（单位向量） */
  crackerShot(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void {
    if (!finite3(dir) || dir.lengthSq() < 1e-8 || this.shotN >= SHOT_PER_FRAME) return;
    this.shotN++;
    const kit = this.kit;
    hexToColor(SPARK_GOLD, _gold);
    hexToColor(color, _c);
    mixColor(_gold, WHITE, 0.5, _hot);
    _dir.copy(dir).normalize();
    basis(_dir);
    // 三颗往前的短火星，绕射向岔开；不受重力、0.06 秒就没
    const n = kit.count(3);
    const spin = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = spin + (i / n) * Math.PI * 2 + jitter(0.5);
      const side = rand(0.18, 0.42), sp = rand(7, 11);
      const lx = _u.x * Math.cos(a) + _w.x * Math.sin(a), ly = _u.y * Math.cos(a) + _w.y * Math.sin(a), lz = _u.z * Math.cos(a) + _w.z * Math.sin(a);
      kit.sparks.spawn(pos.x, pos.y, pos.z, (_dir.x + lx * side) * sp, (_dir.y + ly * side) * sp, (_dir.z + lz * side) * sp, i === 0 ? _hot : i === 1 ? _gold : _c, rand(0.03, 0.05), 0.01, 0);
    }
    const sp = rand(1.5, 3.5);
    kit.glow.spawn(STYLE_GLINT, pos.x + _dir.x * 0.05, pos.y + _dir.y * 0.05, pos.z + _dir.z * 0.05, _dir.x * sp + jitter(1), _dir.y * sp + jitter(1) + 0.4, _dir.z * sp + jitter(1), _hot, rand(0.03, 0.045), rand(0.1, 0.16));
  }

  /** 钉住的那一下：pos = 钉入点，out = 钉尾朝向（单位向量） */
  crackerStick(pos: THREE.Vector3, out: THREE.Vector3, color: number): void {
    if (!finite3(out) || out.lengthSq() < 1e-8 || this.stickN >= STICK_PER_FRAME) return;
    this.stickN++;
    const kit = this.kit;
    hexToColor(SPARK_GOLD, _gold);
    hexToColor(color, _c);
    _dir.copy(out).normalize();
    const n = kit.count(4);
    for (let i = 0; i < n; i++) {
      randomDir(_p);
      // 朝钉尾那半边
      if (_p.dot(_dir) < 0) _p.multiplyScalar(-1);
      const sp = rand(2.5, 6);
      kit.sparks.spawn(pos.x, pos.y, pos.z, (_p.x + _dir.x * 0.6) * sp, (_p.y + _dir.y * 0.6) * sp + 0.8, (_p.z + _dir.z * 0.6) * sp, i & 1 ? _gold : _c, rand(0.07, 0.13), 0.011, 9);
    }
  }

  /** 挂着的那枚爆竹钉：每帧调一次才留在场上（见文件头）。网格的矩阵在 update 里写（FxSystem.update 在玩法之后，当帧生效） */
  crackerNail(pos: THREE.Vector3, out: THREE.Vector3, color: number, urgency: number, id: number): void {
    const i = Math.floor(id);
    if (!(i >= 0 && i < NAILS) || !finite3(out) || out.lengthSq() < 1e-8) return;
    const s = this.slots[i];
    if (!s.live) {
      s.live = true;
      s.age = 0;
      s.phase = Math.random() * Math.PI * 2;
      this.liveN++;
      this.body.visible = this.ember.visible = true;
    }
    s.pos.copy(pos);
    s.out.copy(out).normalize();
    s.u = Math.min(1, Math.max(0, Number.isFinite(urgency) ? urgency : 1));
    s.seen = this.kit.now();
    hexToColor(color, s.color);
  }

  /** 引线火星：pos = 钉尾，urgency 0..1（越接近爆炸越大） */
  crackerFuse(pos: THREE.Vector3, color: number, urgency: number): void {
    if (this.fuseN >= FUSE_PER_FRAME) return;
    this.fuseN++;
    const kit = this.kit;
    const u = Math.min(1, Math.max(0, Number.isFinite(urgency) ? urgency : 1));
    hexToColor(SPARK_GOLD, _gold);
    hexToColor(color, _c);
    mixColor(_gold, WHITE, 0.25 + 0.55 * u, _hot);
    // 嘶嘶往外喷的短火星：越急越多、越快
    const n = u > 0.66 ? 3 : u > 0.3 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      randomDir(_dir);
      const sp = rand(1.6, 3.4) * (1 + 0.8 * u);
      kit.sparks.spawn(pos.x, pos.y, pos.z, _dir.x * sp, Math.abs(_dir.y) * sp + 0.9, _dir.z * sp, i === 0 ? _hot : i === 1 ? _gold : _c, rand(0.08, 0.15), 0.008 + 0.004 * u, 7);
    }
    // 一颗往上飘的余火
    if (Math.random() < 0.45 + 0.4 * u) {
      kit.glow.spawn(STYLE_EMBER, pos.x, pos.y, pos.z, jitter(0.5), rand(0.3, 1), jitter(0.5), _gold, 0.035 + 0.03 * u, rand(0.18, 0.32));
    }
  }

  /** 炸开：pos = 爆点（纸筒中段），radius = 爆炸半径（米），chained = 连环爆里的一枚，id = 挂着的那枚网格的槽号（顺手收掉） */
  crackerPop(pos: THREE.Vector3, color: number, radius: number, chained: boolean, id = -1): void {
    const slot = Math.floor(id);
    if (slot >= 0 && slot < NAILS && this.slots[slot].live) {
      this.hide(slot);
      this.flush();
    }
    const kit = this.kit;
    const r = Number.isFinite(radius) && radius > 0 ? Math.min(6, radius) : 2.2;
    const x = pos.x, y = pos.y, z = pos.z;
    // 一闪：小闪光球 + 白芯（越亮的越短；都比敌人的上身小，五枚连着炸也不把它盖住）。限流之外的只留这一闪
    kit.flashes.sphere(pos, 0.07, r * (chained ? 0.24 : 0.28), color, 0.12);
    kit.glow.spawn(STYLE_GLOW, x, y, z, 0, 0, 0, WHITE, r * 0.2, 0.06);
    if (this.popN >= POP_PER_FRAME) return;
    this.popN++;
    const k = Math.sqrt(r / 2.2);
    hexToColor(color, _c);
    hexToColor(SPARK_GOLD, _gold);
    mixColor(_gold, WHITE, 0.55, _hot);
    // 一小团火（很快就没，不立火球）
    const fire = kit.count(chained ? 4 : 3);
    for (let i = 0; i < fire; i++) {
      randomDir(_dir);
      const sp = rand(0.8, 2.2) * k;
      kit.glow.spawn(STYLE_FIREBALL, x + _dir.x * 0.08, y + _dir.y * 0.08, z + _dir.z * 0.08, _dir.x * sp, _dir.y * sp + 0.8, _dir.z * sp, i & 1 ? _gold : _c, r * rand(0.09, 0.15), rand(0.1, 0.18));
    }
    // 红纸屑：崩出去、飘下来、落地躺着（深红 / 正红 / 浅红掺着，亮地暗地都读得出）
    const scraps = kit.count(chained ? 8 : 12);
    for (let i = 0; i < scraps; i++) {
      randomDir(_dir);
      const sp = rand(3.5, 9) * k;
      hexToColor(i % 5 === 0 ? PAPER_PINK : i % 3 === 0 ? PAPER_DEEP : PAPER_RED, _paper);
      kit.smoke.spawn(STYLE_PAPER, x, y, z, _dir.x * sp, Math.abs(_dir.y) * sp * 0.8 + 1.6, _dir.z * sp, _paper, rand(0.035, 0.065), rand(1.2, 2.3));
    }
    // 金色火星：拉丝，飞到爆炸半径边上（爆炸有多大靠它读出来）
    const sparks = kit.count(chained ? 14 : 12);
    for (let i = 0; i < sparks; i++) {
      randomDir(_dir);
      if (_dir.y < -0.3) _dir.y = -_dir.y * 0.5;
      const sp = rand(8, 16) * k;
      kit.sparks.spawn(x, y, z, _dir.x * sp, _dir.y * sp + 1.5, _dir.z * sp, i % 3 === 0 ? _hot : _gold, rand(0.16, 0.32), 0.022, 11);
    }
    // 落地会蹦的火星、小星芒
    const skitter = kit.count(3);
    for (let i = 0; i < skitter; i++) {
      randomDir(_dir);
      const sp = rand(3, 6) * k;
      kit.glow.spawn(STYLE_SKITTER, x, y, z, _dir.x * sp, Math.abs(_dir.y) * sp + 1.5, _dir.z * sp, _gold, rand(0.04, 0.065), rand(0.4, 0.75));
    }
    for (let i = 0; i < 2; i++) {
      randomDir(_dir);
      kit.glow.spawn(STYLE_GLINT, x + _dir.x * r * 0.18, y + _dir.y * r * 0.18, z + _dir.z * r * 0.18, _dir.x * 1.2, _dir.y * 1.2 + 0.6, _dir.z * 1.2, _hot, rand(0.06, 0.1), rand(0.2, 0.34));
    }
    // 一小口硝烟：往上走，半秒就离开人身高那一段
    hexToColor(POWDER, _paper);
    kit.smoke.spawn(STYLE_BLAST_SMOKE, x, y + 0.05, z, jitter(0.4), rand(0.5, 1), jitter(0.4), _paper, r * 0.13, rand(0.4, 0.6));
    // 贴着地炸的（离地不到 GROUND_REACH 米）：一小块焦痕 + 一圈细地环（地环 RING_GAP 秒内只放一圈：连环爆不叠成一片）
    const gy = kit.groundBelow(pos);
    if (Number.isFinite(gy) && y - gy >= -0.05 && y - gy <= GROUND_REACH) {
      _p.set(x, gy, z);
      kit.ground.hole(_p, _UP, 0.3 + 0.12 * k, 0.7, 5);
      const now = kit.now();
      if (now - this.ringAt >= RING_GAP || now < this.ringAt) {
        this.ringAt = now;
        kit.ground.ring(_p, r * 0.6, color, 0.2, false);
      }
    }
    kit.light(x, y, z, color, chained ? 8 : 6, r * 2.4, 0.09);
  }

  private hide(i: number): void {
    const s = this.slots[i];
    if (!s.live) return;
    s.live = false;
    this.liveN = Math.max(0, this.liveN - 1);
    this.body.setMatrixAt(i, _ZERO);
    this.ember.setMatrixAt(i, _ZERO);
  }

  /** 实例矩阵 / 实例色改过了：交给 GPU；一枚都不剩就整个不画 */
  private flush(): void {
    this.body.instanceMatrix.needsUpdate = true;
    this.ember.instanceMatrix.needsUpdate = true;
    if (this.ember.instanceColor) this.ember.instanceColor.needsUpdate = true;
    this.body.visible = this.ember.visible = this.liveN > 0;
  }

  update(dt: number): void {
    this.shotN = this.stickN = this.fuseN = this.popN = 0;
    if (!(dt > 0) || this.liveN <= 0) return;
    const now = this.kit.now();
    hexToColor(SPARK_GOLD, _gold);
    for (let i = 0; i < NAILS; i++) {
      const s = this.slots[i];
      if (!s.live) continue;
      if (now - s.seen > NAIL_HOLD) {
        this.hide(i);
        continue;
      }
      s.age += dt;
      s.phase += dt * fuseBlinkHz(s.u) * Math.PI * 2;
      const blink = 0.5 + 0.5 * Math.sin(s.phase);
      const b2 = blink * blink;
      // 纸筒：刚钉上的那一下从大一圈缩回来；越急越跟着火头一鼓一鼓
      const grow = (s.age < POP_IN ? 1 + 0.5 * (1 - s.age / POP_IN) : 1) * (1 + 0.1 * s.u * b2);
      _q.setFromUnitVectors(_Z, s.out);
      _m.compose(s.pos, _q, _s.setScalar(grow));
      this.body.setMatrixAt(i, _m);
      // 火头：从引线梢往筒尾烧过去；闪的时候大、亮，越急越白
      const along = (NAIL_TAIL + FUSE_LEN * (1 - s.u)) * grow;
      _p.copy(s.pos).addScaledVector(s.out, along);
      _m.compose(_p, _q, _s.setScalar(EMBER_SIZE * (0.55 + 0.95 * b2) * (1 + 0.9 * s.u)));
      this.ember.setMatrixAt(i, _m);
      mixColor(s.color, _gold, 0.6, _c);
      mixColor(_c, WHITE, 0.2 + 0.6 * s.u * b2, _c).multiplyScalar(0.55 + 1.3 * b2);
      this.ember.setColorAt(i, _c);
    }
    this.flush();
  }

  clear(): void {
    for (let i = 0; i < NAILS; i++) this.hide(i);
    this.liveN = 0;
    this.flush();
    this.shotN = this.stickN = this.fuseN = this.popN = 0;
    this.ringAt = -10;
  }
}

/** 以 d（单位向量）为轴的一组正交基，写进 _u / _w */
function basis(d: THREE.Vector3): void {
  _u.crossVectors(d, Math.abs(d.y) < 0.95 ? _UP : _RIGHT).normalize();
  _w.crossVectors(d, _u).normalize();
}

/**
 * fxLab 的演示（fx-lab.html?play=firecracker）：照游戏里的节奏按住打一秒多——
 * 前五发钉在 8 米处的敌人身上，第五发钉上的那一刻五枚连环爆（依次错开 60 ms）；第六、七发钉在它脚边的地上，引线烧满 0.9 秒各自炸开；
 * 第八发钉在 14 米处那个敌人身上，单独炸一枚。
 */
export function firecrackerLab(lab: GunFxLab): void {
  const FIRE = 0xff6a1f;
  const FUSE = 0.9, STAGGER = 0.06, RATE = 6, SPEED = 70, RADIUS = 2.2;
  const aim = lab.v(0, -0.05, -1).normalize();
  let nextId = 0;
  /**
   * 一发：出膛（at = 出膛时刻）→ 飞过去钉住 → 挂着冒火星 → 钉上之后 popAfter 秒炸开。
   * chainAt ≥ 0 = 钉上之后这么久被排进连环（从那一刻起引线头闪到最快）；−1 = 不连环
   */
  const nail = (at: number, pos: THREE.Vector3, out: THREE.Vector3, popAfter: number, chainAt = -1): void => {
    const id = nextId++;
    const chained = chainAt >= 0;
    const from = lab.muzzle();
    const stuckAt = at + pos.distanceTo(from) / SPEED;
    out.normalize();
    const urgency = (t: number): number => (chained && t >= chainAt ? 1 : Math.min(1, t / FUSE));
    lab.after(at, () => lab.fx.crackerShot?.(from, aim, FIRE));
    lab.after(stuckAt, () => lab.fx.crackerStick?.(pos, out, FIRE));
    // 每 1/90 秒刷新一次挂着的那枚（游戏里是每帧）；引线火星的间隔随急迫程度从 0.11 秒缩到 0.035 秒
    for (let t = 0; t < popAfter; t += 1 / 90) {
      const u = urgency(t);
      lab.after(stuckAt + t, () => lab.fx.crackerNail?.(pos, out, FIRE, u, id));
    }
    for (let t = 0; t < popAfter;) {
      const u = urgency(t);
      const tail = pos.clone().addScaledVector(out, NAIL_TAIL);
      lab.after(stuckAt + t, () => lab.fx.crackerFuse?.(tail, FIRE, u));
      t += 0.11 - 0.075 * u;
    }
    lab.after(stuckAt + popAfter, () => lab.fx.crackerPop?.(pos.clone().addScaledVector(out, 0.17), FIRE, RADIUS, chained, id));
  };
  // 前五发：钉在近处敌人的胸口一带（朝着镜头的那一面），第五发钉上时连环
  const a = lab.foe(0);
  const spots: [number, number][] = [[-0.12, 0.2], [0.14, 0.05], [-0.05, -0.22], [0.1, 0.42], [-0.16, -0.05]];
  const lastStick = 4 / RATE;
  for (let i = 0; i < 5; i++) {
    const at = i / RATE;
    nail(at, lab.v(a.x + spots[i][0], a.y + spots[i][1], a.z + 0.34), lab.v(lab.rnd(0.25), 0.1 + lab.rnd(0.2), 1), lastStick - at + i * STAGGER, lastStick - at);
  }
  // 第六、七发：钉在脚边的地上，烧满引线
  nail(5 / RATE, lab.v(a.x - 1.5, 0, a.z + 0.6), lab.v(0.2, 1, 0.5), FUSE);
  nail(6 / RATE, lab.v(a.x + 1.3, 0, a.z + 1.1), lab.v(-0.2, 1, 0.5), FUSE);
  // 第八发：远处那个敌人身上的一枚
  const b = lab.foe(1);
  nail(7 / RATE, lab.v(b.x + 0.05, b.y + 0.15, b.z + 0.34), lab.v(0.1, 0.15, 1), FUSE);
}
