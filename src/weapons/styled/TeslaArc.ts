/**
 * 特斯拉连弧铳枪身上的放电（2026-12-02），画在第一人称这一层：
 *   · 雅各布天梯：上下两根导轨之间的缝里，一道道小电弧从线圈那头往叉尖爬（枪有电就一直在爬——这把枪「活着」的样子）；
 *     刚开过火爬得快，换弹 / 空仓 / 枪沉下去时没有。
 *   · 开火（{@link TeslaArc.fire}）：正在放电的那只电容顶上窜出一道粗电弧，沿枪背跳到线圈、顺着上轨到叉尖，在叉尖横着打穿那道缝，
 *     再往准星方向岔出三股叉火——读得出「电从电容经线圈放到叉尖」。亮 85 毫秒，这期间天梯全灭（电放出去了），之后从根上重新爬。
 *   · 上电（{@link TeslaArc.surge}；换弹收尾、拔枪）：三只电容之间、线圈上、缝里一阵乱窜。
 *   · 电容落座（{@link TeslaArc.spark}）：座圈上迸一小簇电火花。
 * 程序化的旧枪模上也有天梯和叉火（WeaponModels.buildArcchain），换成 Tripo 建的新枪模后要按新枪的结构重摆，就是这里。
 * 世界里的枪口分叉电火（fx/guns/ArcChainFx.chainMuzzle）和主弹道的电光（ctx.fx.tracer）照旧，从枪口空节点出。
 *
 * 位置都是枪模坐标（缩放前，原点 = 右手握把顶端，枪口朝 −Z），照 SM_Weapon_ThunderFork.glb 量的（{@link TESLA_LAYOUT}）：
 * 枪模重建后要重新量。
 */
import * as THREE from 'three';
import { ArcBolts, seedRandom, seeded } from './ArcBolts';

/** 枪模上放电要搭的那几处（枪模坐标，米） */
export const TESLA_LAYOUT = {
  /** 上下两根导轨之间的缝：下轨顶面 y0、上轨底面 y1（靠线圈那头缝更宽：wide）；缝从 root 通到 tip，两侧开口在 ±side 往里一点 */
  slot: { y0: 0.086, y1: 0.112, wide: [0.073, 0.126] as [number, number], wideUntil: -0.49, root: -0.452, tip: -0.572, side: 0.09 },
  /** 上轨的顶面、前端面的上沿 */
  railTop: 0.178, railNose: 0.154,
  /** 铜线圈：圆心与外沿半径 */
  coil: { x: 0.006, y: 0.1015, z: -0.387, r: 0.125 },
  /** 电容：顶面高度、半径；机匣顶面（电容座）的高度 */
  cellTop: 0.305, cellR: 0.055, deck: 0.19,
  /** 握把中段：左侧面的 x、前后中心的 z（右手照它摆） */
  grip: { left: -0.0426, z: 0.018 },
  /** 前下方 D 形支架的下横杆：底面的 y、前端的 z（左手托在它下面） */
  bracket: { bottom: -0.136, front: -0.451 },
} as const;

export const TESLA_ARC = {
  /** 开火放电亮多久（秒）、多久重新折一次 */
  fireTime: 0.085, fireJitter: 0.028,
  /** 天梯：多久重新折一次、平时 / 刚开过火每秒爬几趟、同时几道 */
  ladderJitter: 0.045, climbIdle: 0.9, climbHot: 3.2, rungs: 3,
  /** 叉火：三股的长度范围（米）、岔开的程度、朝准星前方多远对准（米）、起点从枪口正中往左挪多少 */
  fork: [0.12, 0.2] as [number, number], spread: 0.42, reach: 0.9, forkSide: 0.075,
  /** 上电乱窜多久、电容落座的火花亮多久（秒） */
  surgeTime: 0.3, sparkTime: 0.075,
  /** 芯宽（米）：开火主弧、天梯、上电、火花 */
  width: { fire: 0.011, ladder: 0.005, surge: 0.0065, spark: 0.005 },
} as const;

const SPARKS = 4;
const TAU = Math.PI * 2;
const jit = (): number => seeded() * 2 - 1;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Vector3();
const _t = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _mid = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class TeslaArc {
  private readonly bolts: ArcBolts;
  private cam: THREE.Camera | null = null;
  /** 自己的时钟（折法的拍子从它来）、天梯爬到第几趟 */
  private clock = 0;
  private phase = 1;
  private fireAge = 99;
  private fireCell = 0;
  private surgeAge = 99;
  private readonly sparks: { x: number; y: number; z: number; age: number }[] = [];
  private sparkNext = 0;

  /** model = 枪模节点（电弧挂在它下面、用它的坐标）；muzzle = 枪口空节点；cellZ = 三只电容的前后位置（从后往前） */
  constructor(private readonly model: THREE.Object3D, private readonly muzzle: THREE.Object3D, private readonly cellZ: readonly number[],
    owned: THREE.Material[], cleanup: (() => void)[]) {
    this.bolts = new ArcBolts(96, owned, cleanup);
    model.add(this.bolts.root);
    for (let i = 0; i < SPARKS; i++) this.sparks.push({ x: 0, y: 0, z: 0, age: 99 });
  }

  /** 开火：cell = 正在放电的那只电容（0 = 最靠后） */
  fire(cell: number): void {
    this.fireAge = 0;
    this.fireCell = Math.max(0, Math.min(this.cellZ.length - 1, cell | 0));
    this.phase = 0;
  }

  /** 上电：电容之间、线圈上、缝里一阵乱窜 */
  surge(): void {
    this.surgeAge = 0;
    this.phase = 0;
  }

  /** 一小簇电火花（电容落座的那一下；枪模坐标） */
  spark(x: number, y: number, z: number): void {
    const s = this.sparks[this.sparkNext];
    this.sparkNext = (this.sparkNext + 1) % SPARKS;
    s.x = x; s.y = y; s.z = z; s.age = 0;
  }

  /** 这一帧画了几段（调试 / 测试读） */
  get segments(): number {
    return this.bolts.count;
  }

  /** 每帧：power = 有电（没在换弹、弹匣不空、枪没沉下去）；hot = 刚开过火的程度 0–1（天梯爬得快） */
  update(dt: number, power: boolean, hot: number): void {
    const A = TESLA_ARC, b = this.bolts;
    this.clock += dt;
    this.fireAge += dt;
    this.surgeAge += dt;
    b.begin();
    const firing = this.fireAge < A.fireTime;
    if (firing) this.drawFire(1 - this.fireAge / A.fireTime);
    else if (power) {
      this.phase += dt * (A.climbIdle + (A.climbHot - A.climbIdle) * Math.min(1, Math.max(0, hot)));
      this.drawLadder();
    }
    if (this.surgeAge < A.surgeTime) this.drawSurge(1 - this.surgeAge / A.surgeTime);
    for (const s of this.sparks) {
      if (s.age >= A.sparkTime) continue;
      this.drawSpark(s, 1 - s.age / A.sparkTime);
      s.age += dt;
    }
    b.end();
  }

  /** 缝在 z 处的下沿 / 上沿（靠线圈那头更宽） */
  private slotAt(z: number, out: [number, number]): void {
    const S = TESLA_LAYOUT.slot;
    const k = z > S.wideUntil ? Math.min(1, (z - S.wideUntil) / (S.root - S.wideUntil)) : 0;
    out[0] = S.y0 + (S.wide[0] - S.y0) * k;
    out[1] = S.y1 + (S.wide[1] - S.y1) * k;
  }

  private drawLadder(): void {
    const A = TESLA_ARC, S = TESLA_LAYOUT.slot, b = this.bolts;
    const beat = Math.floor(this.clock / A.ladderJitter);
    for (let i = 0; i < A.rungs; i++) {
      // 几道相隔一趟的 1/n；刚放完电从根上重新起，后面的晚一点才出现
      const q = this.phase - i / A.rungs;
      if (q < 0) continue;
      const f = q - Math.floor(q);
      seedRandom(beat * 31 + i * 7 + 3);
      const z = S.root + (S.tip - S.root) * f;
      this.slotAt(z, _slot);
      // 两道在左侧开口（第一人称看得见的是枪的左侧面）、一道在右侧
      const x = (i === 1 ? 1 : -1) * (S.side + 0.006 + jit() * 0.006);
      const w = A.width.ladder * Math.min(1, f * 10, (1 - f) * 10);
      if (w < 0.0012) continue; // 刚起 / 快到头的那一下太细，暗边会剩一个小方块
      _a.set(x, _slot[0], z + jit() * 0.005);
      _b.set(x + jit() * 0.008, _slot[1], z + jit() * 0.005);
      b.bolt(_a, _b, 3, 0.005, w, w);
    }
  }

  /** 开火的那一道：k = 1 → 0（刚出手最粗，85 毫秒里变细） */
  private drawFire(k: number): void {
    const A = TESLA_ARC, L = TESLA_LAYOUT, S = L.slot, b = this.bolts;
    seedRandom(Math.floor(this.clock / A.fireJitter) * 131 + 17);
    const w = A.width.fire * (0.4 + 0.6 * k);
    const front = this.cellZ[this.cellZ.length - 1];
    // 整道走枪的左侧（−X）：第一人称里枪在画面右边、枪口朝准星偏，玩家看到的是左侧面，走中线会被电容和线圈挡住。
    // 电容左侧 →（贴着前面几只电容的左侧）→ 机匣顶的左前角 → 线圈的左上沿 → 上轨的左上棱 → 叉尖的左上角
    _a.set(-(L.cellR - 0.006), L.cellTop - 0.045 + jit() * 0.01, this.cellZ[this.fireCell] - 0.02 + jit() * 0.01);
    if (this.cellZ[this.fireCell] > front + 1e-4) {
      _b.set(-(L.cellR + 0.012), L.cellTop - 0.06 + jit() * 0.015, front + jit() * 0.01);
      b.bolt(_a, _b, 3, 0.012, w, w);
      _a.copy(_b);
    }
    _b.set(-0.09 + jit() * 0.012, L.deck + 0.014, front - L.cellR - 0.014);
    b.bolt(_a, _b, 2, 0.012, w, w);
    _a.set(L.coil.x - 0.71 * (L.coil.r + 0.008) + jit() * 0.012, L.coil.y + 0.71 * (L.coil.r + 0.008), L.coil.z + jit() * 0.012);
    b.bolt(_b, _a, 2, 0.01, w, w);
    _b.set(-(S.side + 0.014) + jit() * 0.008, L.railTop + 0.006, S.root + (S.tip - S.root) * 0.45);
    b.bolt(_a, _b, 2, 0.01, w, w * 0.9);
    _a.set(-(S.side + 0.006) + jit() * 0.008, L.railNose + 0.006, S.tip - 0.012);
    b.bolt(_b, _a, 2, 0.008, w * 0.9, w * 0.9);
    // 叉尖：在左侧开口处横着打穿那道缝（上轨 → 下轨）
    _b.set(-(S.side + 0.016) + jit() * 0.006, S.y0 - 0.006, S.tip - 0.004 + jit() * 0.006);
    b.bolt(_a, _b, 3, 0.007, w * 1.15, w * 0.9);
    // 线圈上再爬两小段
    this.coilSparks(2, w * 0.55);
    // 叉火：从枪口往准星方向岔三股，每股半路再岔一根；前 70% 的时间里往前窜
    if (!this.aim()) return;
    const grow = 0.55 + 0.45 * (1 - k);
    const turn = seeded() * TAU;
    for (let i = 0; i < 3; i++) {
      const a = turn + (i / 3) * TAU + jit() * 0.4;
      const side = A.spread * (0.45 + 0.55 * seeded());
      const len = (A.fork[0] + (A.fork[1] - A.fork[0]) * seeded()) * grow;
      _c.copy(_dir).addScaledVector(_u, Math.cos(a) * side).addScaledVector(_v, Math.sin(a) * side).multiplyScalar(len).add(_m);
      b.bolt(_m, _c, 3, 0.011, w * 0.9, 0.0012, _mid);
      const a2 = a + jit() * 1.2, far = A.spread * 2.2;
      _c.copy(_dir).multiplyScalar(0.6).addScaledVector(_u, Math.cos(a2) * far).addScaledVector(_v, Math.sin(a2) * far).multiplyScalar(len * 0.42).add(_mid);
      b.bolt(_mid, _c, 2, 0.007, w * 0.45, 0.001);
    }
  }

  /** 上电：k = 1 → 0 */
  private drawSurge(k: number): void {
    const A = TESLA_ARC, L = TESLA_LAYOUT, S = L.slot, b = this.bolts;
    seedRandom(Math.floor(this.clock / A.fireJitter) * 197 + 5);
    const w = A.width.surge * (0.35 + 0.65 * k);
    // 相邻两只电容之间（贴着左侧，一高一低地跳）
    for (let i = 0; i + 1 < this.cellZ.length; i++) {
      if (seeded() < 0.2) continue;
      _a.set(-(L.cellR + 0.006), L.cellTop - 0.02 - 0.07 * seeded(), this.cellZ[i] - 0.02);
      _b.set(-(L.cellR + 0.006), L.cellTop - 0.02 - 0.07 * seeded(), this.cellZ[i + 1] + 0.02);
      b.bolt(_a, _b, 3, 0.012, w, w);
    }
    this.coilSparks(3, w * 0.8);
    // 缝里：靠左侧开口随机两道
    for (let i = 0; i < 2; i++) {
      const z = S.root + (S.tip - S.root) * seeded();
      this.slotAt(z, _slot);
      const x = -(S.side + 0.006) + jit() * 0.008;
      _a.set(x, _slot[0], z);
      _b.set(x + jit() * 0.01, _slot[1], z + jit() * 0.008);
      b.bolt(_a, _b, 3, 0.006, w, w);
    }
  }

  /** 线圈外沿上爬的小电弧（从顶上到左侧那一段：第一人称看得见的） */
  private coilSparks(n: number, w: number): void {
    const C = TESLA_LAYOUT.coil, b = this.bolts;
    for (let i = 0; i < n; i++) {
      const th = 0.3 - seeded() * 2.2, span = -(0.3 + seeded() * 0.35), r = C.r + 0.007;
      _c.set(C.x + Math.sin(th) * r, C.y + Math.cos(th) * r, C.z + jit() * 0.028);
      _t.set(C.x + Math.sin(th + span) * r, C.y + Math.cos(th + span) * r, C.z + jit() * 0.028);
      b.bolt(_c, _t, 3, 0.007, w, w * 0.5);
    }
  }

  private drawSpark(s: { x: number; y: number; z: number }, k: number): void {
    const A = TESLA_ARC, R = TESLA_LAYOUT.cellR, b = this.bolts;
    seedRandom(Math.floor(this.clock / 0.025) * 61 + Math.round(s.z * 1000));
    const w = A.width.spark * (0.4 + 0.6 * k);
    const turn = seeded() * TAU, reach = 0.03 + 0.03 * (1 - k);
    for (let i = 0; i < 5; i++) {
      const a = turn + (i / 5) * TAU + jit() * 0.3, cs = Math.cos(a), sn = Math.sin(a);
      _a.set(s.x + cs * R, s.y + 0.004, s.z + sn * R);
      _b.set(s.x + cs * (R + reach), s.y + 0.004 + reach * (0.2 + 0.6 * seeded()), s.z + sn * (R + reach));
      b.bolt(_a, _b, 2, 0.006, w, 0.001);
    }
  }

  /** 枪口位置 _m、朝准星的方向 _dir 和垂直于它的 _u / _v（枪模坐标）；找不到相机（不是第一人称）返回 false */
  private aim(): boolean {
    if (!this.cam) {
      let o: THREE.Object3D | null = this.model.parent;
      while (o && !(o as THREE.Camera).isCamera) o = o.parent;
      this.cam = (o as THREE.Camera | null) ?? null;
      if (!this.cam) return false;
    }
    this.model.updateWorldMatrix(true, false);
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(_m);
    this.model.worldToLocal(_m);
    _m.x -= TESLA_ARC.forkSide; // 枪口正中被枪身自己挡着：从缝的左侧开口那头起
    _t.set(0, 0, -TESLA_ARC.reach);
    this.cam.localToWorld(_t);
    this.model.worldToLocal(_t);
    _dir.subVectors(_t, _m);
    if (_dir.lengthSq() < 1e-8) return false;
    _dir.normalize();
    _u.crossVectors(_dir, UP).normalize();
    _v.crossVectors(_dir, _u);
    return true;
  }
}

const _slot: [number, number] = [0, 0];
