/**
 * 抛壳（Unity Fx/ShellCasings.cs）：开火事件里按 Fx.ShellOf 抛一枚弹壳。
 *   四种程序网格（手枪弹 / 步枪弹 / 大口径 / 红色霰弹壳，8 边圆柱 + 底缘 + 封口，顶点色按线性写：亮金 #ffd95e + 深铜底缘 #8a5a16 + 近黑口部，霰弹壳朱红 #e03a22），
 *   受光（Unity URP Particles/Lit → 网页 MeshLambert + 顶点色），每种一个 InstancedMesh；
 *   出生点：网页的枪模没有 eject 挂点，走 Unity 没有挂点时的退路——主相机局部 (0.16, −0.1, 0.5)（Unity z 朝前）、方向 = 右 + 0.5 上 − 0.1 前，
 *     刚抛出时被第一人称枪模挡住，从枪身右侧蹦出来；
 *   初速度 = 抛出方向 2.2–3.4 m/s + 往上 0.6–1.2 + 球内随机 0.35 + 玩家自己的速度；1.5 倍重力；
 *   落地弹跳（反弹 0.28–0.42、碰撞减速 0.25–0.4，碰撞半径 = 长度 × 0.45 / 2）；头 21% 寿命（≈ 0.55 s）翻滚、之后停转，最后 14% 寿命缩没；
 *   碰撞时按落地速度叮一声（pickup_coin 升调，0.05 s 内只响一次，速度 < 0.9 不响）。
 *   限量：同屏上限 48 × 画质风格倍率（至少 8），满了新抛的丢掉；机炮隔一发抛一枚。
 * 🔶 Shuriken 的世界碰撞换成「地面高度」弹跳（网页碰撞体没有粒子碰撞；撞墙不弹），同 runtime 粒子的 bounce。
 */
import * as THREE from 'three';
import { roundHalfEven } from './budget';
import { srgbToLinear } from './color';
import { fromHex, type FxRgba, type ShellKind } from './presets';

/** ShellCasings.Life / MaxShells */
export const SHELL_LIFE = 2.6, SHELL_MAX = 48;
/** 各种弹壳的长度（米，已按卡通比例放大 1.3 倍）与半径 / 长度比，下标 = ShellKind（0 = None） */
export const SHELL_LENGTH = [0, 0.032 * 1.3, 0.05 * 1.3, 0.075 * 1.3, 0.062 * 1.3] as const;
export const SHELL_RATIO = [0, 0.28, 0.2, 0.19, 0.23] as const;
export const SHELL_GRAVITY = 1.5 * 9.81;
/** 翻滚段占寿命的比例（rotationOverLifetime 0 → 0.21 线性收到 0）、三轴最大角速度（弧度 / 秒） */
export const SHELL_SPIN_UNTIL = 0.21, SHELL_SPIN = [22, 14, 22] as const;
/** sizeOverLifetime：0.86 之前 1，之后线性缩到 0 */
export const SHELL_SHRINK_FROM = 0.86;
/** 碰撞：反弹 / 减速 / 碰撞半径 = 长度 × radiusScale / 2 */
export const SHELL_BOUNCE = [0.28, 0.42] as const, SHELL_DAMPEN = [0.25, 0.4] as const, SHELL_RADIUS_SCALE = 0.45;
/** 叮当：落地速度下限、两声最短间隔、音量随速度（0.9 → 5 m/s：0.05 → 0.16）、音高 1.9–2.4 */
export const CLINK_MIN_SPEED = 0.9, CLINK_GAP = 0.05;

const KINDS: readonly ShellKind[] = ['None', 'Pistol', 'Rifle', 'Sniper', 'Hull'];
export const shellIndex = (k: ShellKind): number => KINDS.indexOf(k);

/** 同屏上限（ShellCasings.OnFired：Max(8, Round(48 × StyleCapScale))） */
export function shellCap(styleCapScale: number): number {
  return Math.max(8, roundHalfEven(SHELL_MAX * styleCapScale));
}

/** 叮当的音量（Mathf.Lerp(0.05, 0.16, InverseLerp(0.9, 5, speed))） */
export function clinkVolume(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - CLINK_MIN_SPEED) / (5 - CLINK_MIN_SPEED)));
  return 0.05 + (0.16 - 0.05) * t;
}

/** 翻滚的角速度系数（0..1 的寿命进度 → 1 → 0，0.21 之后 0） */
export function shellSpinK(t: number): number {
  return t >= SHELL_SPIN_UNTIL ? 0 : 1 - t / SHELL_SPIN_UNTIL;
}

/** 尺寸系数（sizeOverLifetime） */
export function shellSizeK(t: number): number {
  return t <= SHELL_SHRINK_FROM ? 1 : Math.max(0, 1 - (t - SHELL_SHRINK_FROM) / (1 - SHELL_SHRINK_FROM));
}

// ───────────────────────────── 网格 ─────────────────────────────

const lin = (hex: number): THREE.Color => {
  const c = fromHex(hex);
  return new THREE.Color(srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b));
};

/**
 * 弹壳网格（ShellCasings.ShellMesh）：沿 +z、长度 1（−0.5 .. 0.5），8 边圆柱 + 底缘 + 封口；顶点色 = 底色（铜黄 / 壳红 + 铜底），口部压暗当开口。
 * 返回三角形数（测试用）放在 userData.tris
 */
export function shellGeometry(kind: ShellKind): THREE.BufferGeometry {
  const sides = 8;
  const r = SHELL_RATIO[shellIndex(kind)];
  const hull = kind === 'Hull';
  const brass = lin(0xffd95e), brassDark = lin(0x8a5a16), red = lin(0xe03a22);
  const rings: { z: number; rad: number; c: THREE.Color }[] = [
    { z: -0.5, rad: r * 1.08, c: brassDark },
    { z: -0.43, rad: r * 1.08, c: brassDark },
    { z: -0.42, rad: r * 0.9, c: brassDark },
    { z: -0.36, rad: r, c: brass },
  ];
  if (hull) {
    rings.push({ z: -0.18, rad: r, c: brass }, { z: -0.17, rad: r, c: red }, { z: 0.5, rad: r * 0.96, c: red });
  } else {
    rings.push({ z: kind === 'Pistol' ? 0.5 : 0.22, rad: r, c: brass });
    if (kind !== 'Pistol') rings.push({ z: 0.34, rad: r * 0.72, c: brass }, { z: 0.5, rad: r * 0.7, c: brass });
  }
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const { z: z0, rad: r0, c: c0 } = rings[k];
    const { z: z1, rad: r1 } = rings[k + 1];
    const b = pos.length / 3;
    const slope = (r0 - r1) / Math.max(1e-4, z1 - z0);
    for (let i = 0; i <= sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      const cx = Math.cos(a), cy = Math.sin(a);
      const nl = Math.hypot(cx, cy, slope);
      pos.push(cx * r0, cy * r0, z0, cx * r1, cy * r1, z1);
      nrm.push(cx / nl, cy / nl, slope / nl, cx / nl, cy / nl, slope / nl);
      col.push(c0.r, c0.g, c0.b, c0.r, c0.g, c0.b);
    }
    // 同样的坐标数值、同样的下标顺序：Unity（左手、顺时针为正面）与三（右手、逆时针为正面）两处翻转互相抵消，照抄即朝外
    for (let i = 0; i < sides; i++) {
      const a0 = b + i * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const cap = (z: number, rad: number, side: number, c: THREE.Color) => {
    const center = pos.length / 3;
    pos.push(0, 0, z);
    nrm.push(0, 0, side);
    col.push(c.r, c.g, c.b);
    for (let i = 0; i <= sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      pos.push(Math.cos(a) * rad, Math.sin(a) * rad, z);
      nrm.push(0, 0, side);
      col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < sides; i++) {
      if (side > 0) idx.push(center, center + 1 + i, center + 2 + i);
      else idx.push(center, center + 2 + i, center + 1 + i);
    }
  };
  // 底面（实心）与口部（暗：读作开口；霰弹壳是压褶封口）
  cap(rings[0].z, rings[0].rad, -1, brassDark);
  const top = rings[rings.length - 1];
  cap(top.z, top.rad, 1, lin(hull ? 0x8c1e12 : 0x2a1a0c));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.userData.tris = idx.length / 3;
  return g;
}

// ───────────────────────────── 运行时 ─────────────────────────────

interface Shell {
  kind: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Quaternion;
  /** 三轴的随机系数（−1..1，乘 SHELL_SPIN 再乘翻滚系数） */
  spin: THREE.Vector3;
  length: number;
  age: number;
  life: number;
}

export interface ShellHost {
  camera(): THREE.Camera | null;
  groundY(x: number, y: number, z: number, maxDrop: number): number;
  styleCapScale(): number;
  playerVelocity(out: THREE.Vector3): THREE.Vector3;
  clink(at: THREE.Vector3, volume: number, pitch: number): void;
  now(): number;
}

const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class ShellCasings {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly live: Shell[] = [];
  private readonly pool: Shell[] = [];
  private skip = 0;
  private lastClink = -10;
  /** 累计：抛出的弹壳 / 叮当声（测试 / 实机核对读，同 Unity ShellCasings.Ejected / Clinks） */
  readonly stats = { ejected: 0, clinks: 0, capped: 0 };

  constructor(private readonly host: ShellHost) {
    this.group.name = 'fx.shells';
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.name = 'fx.shell';
    for (let k = 1; k <= 4; k++) {
      const m = new THREE.InstancedMesh(shellGeometry(KINDS[k]), mat, SHELL_MAX);
      m.name = `fx.shell.${KINDS[k]}`;
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = true;
      this.meshes.push(m);
      this.group.add(m);
    }
  }

  /** 此刻在场的弹壳 */
  get liveCount(): number {
    return this.live.length;
  }

  /** 开火：抛一枚（weaponId = 武器 id，机炮隔一发抛一枚）。返回是否真的抛了 */
  eject(kind: ShellKind, weaponId: string): boolean {
    const k = shellIndex(kind);
    if (k <= 0) return false;
    if (weaponId === 'minigun' && (this.skip++ & 1) === 1) return false;
    if (this.live.length >= shellCap(this.host.styleCapScale())) {
      this.stats.capped++;
      return false;
    }
    const cam = this.host.camera();
    if (!cam) return false;
    cam.updateMatrixWorld();
    // 没有 eject 挂点：主相机局部 (0.16, −0.1, 0.5)（Unity 的 z 朝前 = 三的 −z），方向 = 右 + 0.5 上 − 0.1 前
    const right = _a.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = _b.setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    const fwd = _c.setFromMatrixColumn(cam.matrixWorld, 2).normalize().negate();
    const s = this.pool.pop() ?? { kind: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Quaternion(), spin: new THREE.Vector3(), length: 0, age: 0, life: 1 };
    s.kind = k;
    s.pos.set(0.16, -0.1, -0.5).applyMatrix4(cam.matrixWorld);
    const dir = _s.copy(right).addScaledVector(up, 0.5).addScaledVector(fwd, -0.1).normalize();
    s.vel.copy(dir).multiplyScalar(2.2 + Math.random() * 1.2).addScaledVector(up, 0.6 + Math.random() * 0.6);
    // Random.insideUnitSphere × 0.35
    let x = 0, y = 0, z = 0;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; } while (x * x + y * y + z * z > 1);
    s.vel.x += x * 0.35; s.vel.y += y * 0.35; s.vel.z += z * 0.35;
    s.vel.add(this.host.playerVelocity(_s.set(0, 0, 0)));
    s.length = SHELL_LENGTH[k];
    s.life = SHELL_LIFE * (0.9 + Math.random() * 0.2);
    s.age = 0;
    s.rot.setFromEuler(_e.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2));
    // MinMaxCurve(22, 曲线下限 −1→0, 曲线上限 1→0)：每颗在两条曲线之间取一个固定的随机比例
    s.spin.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
    this.live.push(s);
    this.stats.ejected++;
    return true;
  }

  update(dt: number): void {
    if (!(dt > 0)) {
      this.upload();
      return;
    }
    const now = this.host.now();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
        this.pool.push(s);
        continue;
      }
      const t = s.age / s.life;
      s.vel.y -= SHELL_GRAVITY * dt;
      s.pos.addScaledVector(s.vel, dt);
      const spin = shellSpinK(t);
      if (spin > 0) {
        _q.setFromEuler(_e.set(s.spin.x * SHELL_SPIN[0] * spin * dt, s.spin.y * SHELL_SPIN[1] * spin * dt, s.spin.z * SHELL_SPIN[2] * spin * dt));
        s.rot.multiply(_q);
      }
      const radius = (s.length * SHELL_RADIUS_SCALE) / 2;
      const gy = this.host.groundY(s.pos.x, s.pos.y + 0.5, s.pos.z, 3);
      if (Number.isFinite(gy) && s.pos.y - radius < gy && s.vel.y < 0) {
        const speed = s.vel.length();
        s.pos.y = gy + radius;
        const bounce = SHELL_BOUNCE[0] + Math.random() * (SHELL_BOUNCE[1] - SHELL_BOUNCE[0]);
        const damp = 1 - (SHELL_DAMPEN[0] + Math.random() * (SHELL_DAMPEN[1] - SHELL_DAMPEN[0]));
        s.vel.y = -s.vel.y * bounce;
        s.vel.x *= damp;
        s.vel.z *= damp;
        if (Math.abs(s.vel.y) < 0.15) s.vel.y = 0;
        if (speed >= CLINK_MIN_SPEED && now - this.lastClink >= CLINK_GAP) {
          this.lastClink = now;
          this.stats.clinks++;
          this.host.clink(s.pos, clinkVolume(speed), 1.9 + Math.random() * 0.5);
        }
      }
    }
    this.upload();
  }

  private upload(): void {
    const n = [0, 0, 0, 0];
    for (const s of this.live) {
      const m = this.meshes[s.kind - 1];
      const k = s.length * shellSizeK(s.age / s.life);
      _m.compose(s.pos, s.rot, _s.set(k, k, k));
      m.setMatrixAt(n[s.kind - 1]++, _m);
    }
    for (let i = 0; i < 4; i++) {
      const m = this.meshes[i];
      if (m.count === 0 && n[i] === 0) continue;
      m.count = n[i];
      if (n[i] === 0) m.setMatrixAt(0, ZERO);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    for (const s of this.live) this.pool.push(s);
    this.live.length = 0;
    this.upload();
  }
}

/** 抛壳的颜色样本（测试用：亮金 / 深铜 / 壳红，sRGB） */
export const SHELL_COLORS: Readonly<Record<'brass' | 'brassDark' | 'red' | 'mouth' | 'hullMouth', FxRgba>> = {
  brass: fromHex(0xffd95e), brassDark: fromHex(0x8a5a16), red: fromHex(0xe03a22), mouth: fromHex(0x2a1a0c), hullMouth: fromHex(0x8c1e12),
};
