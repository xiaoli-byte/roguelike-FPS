/**
 * 颙（yong，第一章精英）：《山海经·南山经》「其状如枭，人面四目而有耳，其名曰颙，其鸣自号也，见则天下大旱」。设计稿 docs/ch1-elites-bosses.md 第 5 节。
 * 另一只大旱的征兆。不出声、有耐心，只是盯着。天生精英（rank: 'elite'）：约 2.6 米高的人面大猫头鹰。
 *
 * - 盯：栖在高处（塔顶、残墩、帐篷顶——从高处往下取顶面，比这间房的地面高 2.6–11.5 米：塔顶 11 米取得到，四周 12 米往上的崖顶取不到；离出生点 26 米以内），不落地。
 *   找不到栖点就扑着翅膀悬在人斜上方。只要看得见你，你的护盾就一直被抽干、不回复（渴）；
 *   眼睛到你之间一根若有若无的金线。它整只在栖点上转身对着你，绕背没用；隔一阵头歪到一边（猫头鹰那种诡异的歪头）。
 * - 四目：平时只睁上面一对（亮金）。下面一对也睁开（蓄 1.2 秒，四目全亮、一条瞄准线跟着你慢半拍）后射一道日光，掩体挡得住。
 *   蓄的时候打眼睛（爆头）：累计打掉一成血里的六成（6% 最大生命）它就闭眼、从栖点上跌下来，在地上扑腾 3 秒（头的判定变大）。
 * - 鸣：叫一声「颙——」（张翅、仰头）换一处高点栖；飞过去的路线从人身边掠过，擦到人就抓一爪。你躲进掩体它看不见你 2 秒，也会叫一声换个看得见你的地方。
 * 弱点：头 / 眼睛（四目全睁时打它跌下来）。
 *
 * 状态机：cry → fly → perch ⇄ eyes → perch；eyes 被打眼 → fall → grounded → fly；perch 久了 / 看不见人 → cry → fly
 */
import * as THREE from 'three';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import type { ScaledEnemyDef } from '../EnemyBase';
import { StandardEnemy } from '../StandardEnemy';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { HazardSet } from '../bosses/Hazards';
import type { BeamMesh } from '../bosses/Visuals';
import { Geo, flat, joint, part } from '../Models';
import { rayCapsuleEnter, raySphereEnter, WEAKPOINT_WINDOW } from '../../combat/HitZone';

export const YONG_DEF: ScaledEnemyDef = {
  id: 'yong',
  name: '颙',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数
  hp: 640,
  armor: 40,
  speed: 7,
  radius: 0.75,
  height: 2.0,
  damage: 26,
  coins: [18, 26],
  essence: 6,
  headY: 1.74,
  headRadius: 0.34,
  knockbackResist: 1,
  color: 0xe0a040,
  scale: 0.95,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'head',
  role: 'ranged',
  placement: 'precision',
  flying: true,
};

const C = { feather: 0xd8902c, red: 0xc0402c, green: 0x4f8a5a, face: 0xf0d8b8, eye: 0xffd040, eyeHot: 0xfff4c0, thread: 0xffe08a, sun: 0xffc040, sunHot: 0xfff6d0, dust: 0xd8b888 };

// 盯
const DRAIN = 0.12;
const DRAIN_RANGE = 45;
const BLIND_MOVE = 2.2;
// 四目
const EYES_COOLDOWN = [6.5, 9] as const;
const EYES_TIME = 1.2;
const EYES_LOCK = 0.22;
const SUN_RANGE = 42;
const SUN_RADIUS = 0.5;
const SUN_DAMAGE = 1.0;
const EYE_BREAK = 0.06;
// 鸣 / 飞
const MOVE_COOLDOWN = [9, 13] as const;
const CRY_TIME = 0.6;
const FLY_SPEED = 10;
const CLAW_RADIUS = 1.7;
const CLAW_DAMAGE = 0.6;
const PERCH_RISE = [2.6, 11.5] as const;
const PERCH_RANGE = [7, 30] as const;
/** 栖点离出生点多远以内（出生点在这间房的场地里：不栖到房间外面的崖顶上） */
const PERCH_HOME = 26;
// 跌
const FALL_TIME = 0.55;
const GROUNDED_TIME = 3;
const GROUNDED_HEAD = 1.6;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _h = new THREE.Vector3();
const _s = new THREE.Vector3();

const _ray = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };

let dotTex: THREE.DataTexture | null = null;
function softDot(): THREE.DataTexture {
  if (dotTex) return dotTex;
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
    const i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.round(Math.max(0, 1 - r) ** 2 * 255);
  }
  dotTex = new THREE.DataTexture(d, n, n);
  dotTex.needsUpdate = true;
  return dotTex;
}

/** 四只眼在模型空间的位置（米，未乘体型；X = 左、Y = 上、Z = 前）：上面一对、下面一对 */
const EYES: readonly [number, number, number][] = [[0.16, 1.76, 0.6], [-0.16, 1.76, 0.6], [0.15, 1.62, 0.62], [-0.15, 1.62, 0.62]];

export class Yong extends StandardEnemy {
  private readonly hazards: HazardSet;
  /** 逻辑位置（栖点 / 飞行曲线上的点）：基类积分完以后覆盖回来 */
  private readonly at = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly flyFrom = new THREE.Vector3();
  private readonly flyVia = new THREE.Vector3();
  private readonly flyTo = new THREE.Vector3();
  private flyTime = 1;
  private clawed = false;
  private perched = false;
  private eyesCd = 3.5;
  private moveCd: number;
  private blindT = 0;
  private eyeDmg = 0;
  private readonly aimPt = new THREE.Vector3();
  private aimLine: BeamMesh | null = null;
  private thread: BeamMesh | null = null;
  private sunBeam: BeamMesh | null = null;
  private sunT = -1;
  private readonly sunFrom = new THREE.Vector3();
  private readonly sunTo = new THREE.Vector3();
  private readonly eyeSprites: THREE.Sprite[] = [];
  private restHeadRadius = 0;
  private fallFromY = 0;
  private fallToY = 0;
  // 姿态参数
  private pFold = 1;
  private pEyes = 0;
  private pCry = 0;
  private pFly = 0;
  private pGrab = 0;
  private pFallen = 0;
  private tiltT = 0;
  private flapPh = 0;
  // 白模
  private bodyPart!: THREE.Object3D;
  private headPart!: THREE.Object3D;
  private readonly wingParts: THREE.Object3D[] = [];

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, YONG_DEF, opts);
    this.state = 'cry';
    this.hazards = new HazardSet(ctx, this);
    this.moveCd = ctx.rng.range(MOVE_COOLDOWN[0], MOVE_COOLDOWN[1]);
    this.at.copy(this.position);
    this.home.copy(this.position);
  }

  /** 挨打不后仰（它的「受击」是四目被打、跌下来） */
  override get superArmor(): boolean {
    return true;
  }

  /**
   * 视线：从眼睛往目标那边先跳过一段再测（栖着时跳 4.5 米）——脚下那座塔、那段墙的碰撞盒常比模型大，从顶上往下看会先撞上自己脚下的盒子；
   * 人身边的掩体照样挡。true = 看得见
   */
  private clear(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const d = from.distanceTo(to);
    if (d < 1e-3) return true;
    const skip = this.perched ? Math.min(4.5, d * 0.5) : 0.3;
    return !this.ctx.world.segmentBlocked(_q.lerpVectors(from, to, skip / d), to);
  }

  override canSeePlayer(): boolean {
    this.eyeCenter(_h);
    return this.clear(_h, this.ctx.player.eye);
  }

  /** 正在吸你的护盾（看得见你、栖着或在蓄四目） */
  get staring(): boolean {
    return this.alive && (this.state === 'perch' || this.state === 'eyes') && this.sees && this.distToPlayerXZ() < DRAIN_RANGE;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const feather = flat(C.feather), red = flat(C.red), face = flat(C.face);
    this.bodyPart = joint(root, 0, 0.95, 0);
    part(this.bodyPart, Geo.ico(0.62, 1), feather, 0, 0, 0).scale.set(1, 1.15, 0.95);
    this.headPart = joint(this.bodyPart, 0, 0.55, 0.05);
    part(this.headPart, Geo.ico(0.36, 1), feather, 0, 0.25, 0);
    part(this.headPart, Geo.box(0.42, 0.42, 0.06), face, 0, 0.22, 0.32);
    for (const s of [1, -1]) {
      part(this.headPart, Geo.box(0.1, 0.3, 0.1, 'bottom'), red, s * 0.25, 0.5, 0).rotation.z = -s * 0.4;
      const w = joint(this.bodyPart, s * 0.55, 0.35, -0.05);
      part(w, Geo.box(0.9, 0.12, 0.6), feather, s * 0.45, -0.25, 0).rotation.z = s * -0.6;
      this.wingParts.push(w);
    }
    this.setHeadAnchor(this.headPart, 0, 0.22, 0.2);
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    const head = n?.pose.bone('head') ?? null;
    if (head) this.setHeadAnchor(head, 0, 0.3, 0.05);
    this.restHeadRadius = this.headRadius;
    // 四只眼的光：挂在头骨头上（此刻是绑定姿势，按头骨头的世界矩阵把模型空间的眼睛位置换成它的局部坐标）
    const host: THREE.Object3D = head ?? this.headPart;
    this.root.updateMatrixWorld(true);
    for (const [i, e] of EYES.entries()) {
      const sp = new THREE.Sprite(this.ownMaterial(new THREE.SpriteMaterial({
        map: softDot(), color: i < 2 ? C.eye : C.sun, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      })));
      sp.renderOrder = 5;
      const w = this.model.localToWorld(_p.set(e[0], e[1], e[2] + 0.03));
      host.worldToLocal(w);
      sp.position.copy(w);
      host.add(sp);
      this.eyeSprites.push(sp);
    }
    this.hazards.prewarm();
  }

  /** 命中：圆滚滚的身子一根竖胶囊、两只翅膀；头（暴击，跌在地上时更大） */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive) return false;
    if (this.age < this.spawnDuration) return super.raycastHit(origin, dir, maxDist, out);
    const s = this.sizeScale;
    let tb = -1;
    const take = (t: number): void => { if (t >= 0 && (tb < 0 || t < tb)) tb = t; };
    take(rayCapsuleEnter(origin, dir, this.localPoint(0, 0.5, 0, _a), this.localPoint(0, 1.3, 0.02, _b), 0.56 * s, maxDist));
    for (const x of [0.95, -0.95]) take(raySphereEnter(origin, dir, this.localPoint(x, 1.0 + 0.3 * this.pFly, -0.1, _a), 0.36 * s, maxDist));
    this.getHeadCenter(_h);
    const th = raySphereEnter(origin, dir, _h, this.headRadius, maxDist);
    if (th >= 0 && (tb < 0 || th <= tb)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW;
    return true;
  }

  override update(dt: number): void {
    super.update(dt);
    this.hazards.update(dt);
    this.tickSun(dt);
    if (!this.alive || this.age < this.spawnDuration) return;
    // 位置不走飞行积分：栖点、飞行曲线、跌落都由自己写
    this.position.copy(this.at);
    this.velocity.set(0, 0, 0);
    this.root.position.copy(this.at);
    this.visualLift = 0;
  }

  // ───────────── 栖点 ─────────────

  /**
   * 找一处栖点：在这间房的场地里撒点（离人 7–30 米），从高处往下取顶面（塔顶、残墩、帐篷顶），比人脚下高 2.6–15 米、四周一小圈一样高（不是旗杆尖）、
   * 站上去的眼睛看得见人、离上一处至少 6 米。找不到就悬在半空（人斜上方 6.5 米处）扑着翅膀。
   */
  private findPerch(out: THREE.Vector3): boolean {
    const pl = this.ctx.player.position, eye = this.ctx.player.eye, w = this.ctx.world;
    let best = -1, bestScore = Infinity;
    const cand = new THREE.Vector3();
    for (let k = 0; k < 64; k++) {
      // 围着这间房的场地（出生点）撒点，离人 7–30 米
      const a = this.ctx.rng.range(0, Math.PI * 2), rr = Math.sqrt(this.ctx.rng.next()) * PERCH_HOME;
      const x = this.home.x + Math.sin(a) * rr, z = this.home.z + Math.cos(a) * rr;
      const r = Math.hypot(x - pl.x, z - pl.z);
      if (r < PERCH_RANGE[0] || r > PERCH_RANGE[1]) continue;
      const top = w.groundHeight(x, z, this.home.y + 16);
      if (!Number.isFinite(top)) continue;
      const rise = top - this.home.y;
      if (rise < PERCH_RISE[0] || rise > PERCH_RISE[1]) continue;
      let flat = true;
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
        const t2 = w.groundHeight(x + dx, z + dz, this.home.y + 16);
        if (!Number.isFinite(t2) || Math.abs(t2 - top) > 0.35) { flat = false; break; }
      }
      if (!flat) continue;
      if (this.perched && Math.hypot(x - this.at.x, z - this.at.z) < 6) continue;
      const px = x, pz = z, ptop = top;
      _a.set(px, ptop + 1.9 * this.sizeScale, pz);
      if (!this.clearFromPerch(_a, eye)) continue;
      const score = Math.abs(r - 15) * 0.3 - rise * 0.15 + this.ctx.rng.range(0, 2);
      if (score < bestScore) { bestScore = score; best = k; cand.set(px, ptop, pz); }
    }
    if (best >= 0) {
      // 碰撞体常比看得见的东西大（塔是一个包住塔身的 8 米见方的盒子）：挪到同一块顶面的中心——塔就是塔尖正上方，残墩就是墙脊中线
      let sx = 0, sz = 0, cnt = 0;
      for (let ix = -10; ix <= 10; ix++) for (let iz = -10; iz <= 10; iz++) {
        const hx = cand.x + ix * 0.5, hz = cand.z + iz * 0.5, th = w.groundHeight(hx, hz, this.home.y + 16);
        if (Number.isFinite(th) && Math.abs(th - cand.y) < 0.25) { sx += hx; sz += hz; cnt++; }
      }
      if (cnt) {
        const cx = sx / cnt, cz = sz / cnt, ct = w.groundHeight(cx, cz, this.home.y + 16);
        if (Number.isFinite(ct) && Math.abs(ct - cand.y) < 0.3) cand.set(cx, ct, cz);
      }
      // 碰撞盒有时比模型高（塔的盒子比塔尖高两米多）：朝下对看得见的模型打一条射线，站到真正的顶上；
      // 那儿根本没有模型（悬在盒子角的空气里）就不栖，改成悬停
      const vis = this.visualTop(cand.x, cand.z, cand.y + 0.5, cand.y - 4);
      if (vis !== null) {
        if (vis < cand.y - 0.3) cand.y = vis;
        out.copy(cand);
        return true;
      }
    }
    // 悬停：人斜上方、看得见人的一个方向
    for (let k = 0; k < 8; k++) {
      const a = this.ctx.rng.range(0, Math.PI * 2);
      out.set(pl.x + Math.sin(a) * 13, pl.y + 6.5, pl.z + Math.cos(a) * 13);
      if (Math.hypot(out.x - this.home.x, out.z - this.home.z) > PERCH_HOME + 4) continue;
      _a.set(out.x, out.y + 1.9 * this.sizeScale, out.z);
      if (!w.segmentBlocked(_a, eye)) return false;
    }
    return false;
  }

  /**
   * 看得见的模型在 (x, z) 处从 fromY 往下的第一个交点高度（只找到 minY 为止）；跳过敌人、精灵、半透明的特效。
   * 只在选定栖点时打一条，不每帧用
   */
  /** 从栖点（眼睛高度）看目标：同 clear，按站在栖点上算 */
  private clearFromPerch(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const was = this.perched;
    this.perched = true;
    const ok = this.clear(from, to);
    this.perched = was;
    return ok;
  }

  private visualTop(x: number, z: number, fromY: number, minY: number): number | null {
    _ray.set(_p.set(x, fromY, z), _down);
    _ray.far = Math.max(0.1, fromY - minY);
    // 只测不透明的静态网格（精灵要相机才能测、敌人和特效不算）；先按包围球筛一遍只留竖线附近的
    const list: THREE.Object3D[] = [];
    const sphere = new THREE.Sphere();
    this.ctx.scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
      if (!mat || mat.transparent || mat.blending === THREE.AdditiveBlending) return;
      const g = m.geometry;
      if (!g) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingSphere) return;
      sphere.copy(g.boundingSphere).applyMatrix4(m.matrixWorld);
      if (Math.hypot(sphere.center.x - x, sphere.center.z - z) > sphere.radius + 0.5) return;
      list.push(m);
    });
    const hits = _ray.intersectObjects(list, false);
    return hits.length ? hits[0].point.y : null;
  }

  /** 叫一声、张翅，然后飞走 */
  private beginCry(): void {
    this.setState('cry');
    this.releaseThread();
    this.quench();
    this.ctx.audio.play('boss_roar', { position: this.at, volume: 0.75, pitch: 1.75 });
  }

  /** 飞向新栖点：二次贝塞尔，控制点拉到人身边（掠过时擦到人就抓一爪） */
  private beginFly(): void {
    const onPerch = this.findPerch(this.flyTo);
    this.perched = onPerch;
    this.flyFrom.copy(this.at);
    const pl = this.ctx.player.position;
    _a.lerpVectors(this.flyFrom, this.flyTo, 0.5);
    _b.set(pl.x, pl.y + 1.1, pl.z);
    const swoop = this.flyFrom.distanceTo(_b) < 30 ? 0.7 : 0.2;
    this.flyVia.lerpVectors(_a, _b, swoop);
    this.flyVia.y = Math.max(this.flyVia.y, pl.y + 0.9, Math.min(this.flyFrom.y, this.flyTo.y) - 3);
    const len = this.flyFrom.distanceTo(this.flyVia) + this.flyVia.distanceTo(this.flyTo);
    this.flyTime = THREE.MathUtils.clamp(len / FLY_SPEED, 1.1, 3);
    this.clawed = false;
    this.setState('fly');
    this.ctx.audio.play('dash', { position: this.at, volume: 0.6, pitch: 0.7 });
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate;
    this.eyesCd -= dt * rate;
    this.moveCd -= dt;
    this.glowTarget[0] = 0;
    const pl = this.ctx.player.position;
    switch (this.state) {
      case 'cry':
        this.faceTowards(pl, 4, dt);
        if (this.stateTime >= CRY_TIME) this.beginFly();
        break;
      case 'fly': {
        const u = clamp01(this.stateTime / this.flyTime), v = 1 - u;
        _a.copy(this.flyFrom).multiplyScalar(v * v).addScaledVector(this.flyVia, 2 * u * v).addScaledVector(this.flyTo, u * u);
        // 朝飞的方向（快到了转向人）
        const dx = _a.x - this.at.x, dz = _a.z - this.at.z;
        if (dx * dx + dz * dz > 1e-6) this.facing = Math.atan2(dx, dz);
        this.at.copy(_a);
        if (!this.clawed) {
          this.playerChest(_b);
          if (_b.distanceTo(_a) < CLAW_RADIUS * this.sizeScale) {
            this.clawed = true;
            this.hazards.blast(_a.x, _a.y - 1, _a.z, CLAW_RADIUS * this.sizeScale * 1.2, YONG_DEF.damage * CLAW_DAMAGE, { knockback: 7, knockUp: 3, maxHeight: 3 });
            this.ctx.audio.play('blade_hit', { position: _a, volume: 0.8, pitch: 0.8 });
            this.ctx.fx.burst(_b, C.red, 8, 4, 0.4, 0.07, 10);
          }
        }
        if (u >= 1) {
          this.setState('perch');
          this.moveCd = this.ctx.rng.range(MOVE_COOLDOWN[0], MOVE_COOLDOWN[1]);
          this.blindT = 0;
          this.ctx.fx.burst(_p.copy(this.at).setY(this.at.y + 0.1), C.dust, 8, 2.5, 0.5, 0.2 * this.sizeScale, 6);
        }
        break;
      }
      case 'perch': {
        this.faceTowards(pl, 2.2, dt);
        this.blindT = this.sees ? 0 : this.blindT + dt;
        this.stare(dt);
        if (this.blindT >= BLIND_MOVE || this.moveCd <= 0) { this.beginCry(); break; }
        if (this.eyesCd <= 0 && this.sees && this.requestAttack('ranged', EYES_TIME + 0.4)) this.beginEyes();
        break;
      }
      case 'eyes': {
        this.faceTowards(pl, 3, dt);
        this.stare(dt);
        // 瞄准点慢半拍地跟着人（最后 EYES_LOCK 秒锁死）
        if (this.stateTime < EYES_TIME - EYES_LOCK) {
          this.playerChest(_b);
          this.aimPt.lerp(_b, 1 - Math.exp(-4 * dt));
        }
        this.eyeCenter(_a);
        _b.subVectors(this.aimPt, _a).normalize();
        _q.copy(_b).multiplyScalar(this.perched ? 4.5 : 0.3).add(_a);
        const hit = this.ctx.world.raycast(_q, _b, SUN_RANGE);
        _q.addScaledVector(_b, hit ? hit.distance : SUN_RANGE);
        if (this.aimLine) {
          const k = this.stateTime / EYES_TIME;
          this.aimLine.set(_a, _q, 0.02 + 0.03 * k);
          this.aimLine.setOpacity(0.3 + 0.6 * k);
          this.aimLine.flicker(0.6 + 0.4 * Math.sin(this.age * 40));
        }
        if (this.stateTime >= EYES_TIME) this.fireSun();
        break;
      }
      case 'fall': {
        const u = clamp01(this.stateTime / FALL_TIME);
        this.at.y = mix(this.fallFromY, this.fallToY, u * u);
        if (u >= 1) {
          this.setState('grounded');
          this.headRadius = this.restHeadRadius * GROUNDED_HEAD;
          this.ctx.fx.burst(_p.copy(this.at).setY(this.at.y + 0.3), C.dust, 20, 4, 0.8, 0.35 * this.sizeScale, 6);
          this.ctx.fx.burst(_p, C.feather, 10, 3, 0.8, 0.12 * this.sizeScale, 4);
          this.ctx.audio.play('land', { position: this.at, volume: 1, pitch: 0.7 });
        }
        break;
      }
      case 'grounded':
        if (Math.random() < dt * 6) this.ctx.fx.burst(_p.copy(this.at).setY(this.at.y + 0.6), C.feather, 2, 2, 0.6, 0.1 * this.sizeScale, 4);
        if (this.stateTime >= GROUNDED_TIME) {
          this.headRadius = this.restHeadRadius;
          this.eyesCd = this.ctx.rng.range(EYES_COOLDOWN[0], EYES_COOLDOWN[1]);
          this.beginFly();
        }
        break;
      default:
        this.beginCry();
    }
  }

  /** 盯：看得见你就抽你的护盾，而且盾回不来（回盾速度按来源加一个很大的负数，夹到 0）；眼睛到你之间一根金线 */
  private stare(dt: number): void {
    const p = this.ctx.player;
    if (!this.staring || !p.alive) { this.releaseThread(); this.quench(); return; }
    if (!p.stats.hasSource(this.thirstSource)) p.stats.add('shieldRegenRate', -1e4, this.thirstSource);
    p.shield = Math.max(0, p.shield - p.maxShield() * DRAIN * dt);
    this.thread ??= this.hazards.beam(C.thread, 0xfff8e0);
    this.eyeCenter(_a);
    _b.copy(p.eye);
    _b.y -= 0.25;
    // 收在人眼前 1.5 米（不然贴着镜头的那一截糊满一屏）
    const len = _a.distanceTo(_b);
    if (len > 2) _b.lerp(_a, 1.5 / len);
    this.thread.set(_a, _b, 0.012);
    this.thread.setOpacity(0.28 + 0.12 * Math.sin(this.age * 5));
  }

  /** 不再盯着：回盾恢复 */
  private quench(): void {
    const st = this.ctx.player?.stats;
    if (st?.hasSource(this.thirstSource)) st.removeSource(this.thirstSource);
  }

  private get thirstSource(): string {
    return `yong-thirst-${this.id}`;
  }

  private releaseThread(): void {
    if (this.thread) { this.hazards.releaseBeam(this.thread); this.thread = null; }
  }

  private eyeCenter(out: THREE.Vector3): THREE.Vector3 {
    this.getHeadCenter(out);
    out.x += Math.sin(this.facing) * 0.25 * this.sizeScale;
    out.z += Math.cos(this.facing) * 0.25 * this.sizeScale;
    return out;
  }

  private beginEyes(): void {
    this.eyeDmg = 0;
    this.playerChest(this.aimPt);
    this.aimLine = this.hazards.beam(C.sun, C.sunHot);
    this.setState('eyes');
    this.ctx.audio.play('enemy_charge', { position: this.at, volume: 0.8, pitch: 1.5 });
  }

  /** 日光：沿锁定的方向一道光，打到墙 / 掩体就停 */
  private fireSun(): void {
    this.hazards.releaseBeam(this.aimLine);
    this.aimLine = null;
    this.eyeCenter(this.sunFrom);
    _b.subVectors(this.aimPt, this.sunFrom).normalize();
    const skip = this.perched ? 4.5 : 0.3;
    _q.copy(this.sunFrom).addScaledVector(_b, skip);
    const hit = this.ctx.world.raycast(_q, _b, SUN_RANGE);
    this.sunTo.copy(_q).addScaledVector(_b, hit ? hit.distance : SUN_RANGE);
    if (this.hazards.segmentHitsPlayer(this.sunFrom, this.sunTo, SUN_RADIUS)) this.hazards.hurt(YONG_DEF.damage * SUN_DAMAGE, 'fire', this.sunFrom);
    this.sunBeam = this.hazards.beam(C.sun, C.sunHot);
    this.sunT = 0;
    this.ctx.fx.burst(this.sunTo, C.sunHot, 16, 6, 0.5, 0.12, -1);
    this.ctx.fx.burst(this.sunTo, C.sun, 10, 4, 0.6, 0.18, 4);
    this.ctx.audio.play('shot_beam', { position: this.sunFrom, volume: 0.9, pitch: 1.4 });
    this.eyesCd = this.ctx.rng.range(EYES_COOLDOWN[0], EYES_COOLDOWN[1]);
    this.releaseAttack();
    this.setState('perch');
  }

  private tickSun(dt: number): void {
    if (this.sunT < 0 || !this.sunBeam) return;
    this.sunT += dt;
    const k = 1 - this.sunT / 0.4;
    if (k <= 0) { this.hazards.releaseBeam(this.sunBeam); this.sunBeam = null; this.sunT = -1; return; }
    this.sunBeam.set(this.sunFrom, this.sunTo, 0.32 * k + 0.06);
    this.sunBeam.setOpacity(k);
  }

  /** 四目被打：闭眼、从栖点上跌下来 */
  private beginFall(): void {
    this.hazards.releaseBeam(this.aimLine);
    this.aimLine = null;
    this.releaseThread();
    this.quench();
    this.releaseAttack();
    this.perched = false;
    this.fallFromY = this.at.y;
    const g = this.ctx.world.groundHeight(this.at.x, this.at.z, this.at.y - 0.5);
    this.fallToY = Number.isFinite(g) ? g : this.ctx.player.position.y;
    // 掉在台子上的话（还在高处）往外挪一点，落到地上
    if (this.at.y - this.fallToY < 0.5) this.fallToY = this.at.y;
    this.eyesCd = this.ctx.rng.range(EYES_COOLDOWN[0], EYES_COOLDOWN[1]);
    this.setState('fall');
    this.ctx.audio.play('boss_roar', { position: this.at, volume: 0.6, pitch: 2.1 });
  }

  protected override onHurt(r: DamageResult): void {
    super.onHurt(r);
    if (!this.alive || r.killed) return;
    if (this.state === 'eyes' && r.request.headshot && r.dealt > 0) {
      this.eyeDmg += r.dealt;
      if (this.eyeDmg >= this.maxHp * EYE_BREAK) this.beginFall();
    }
  }

  protected override cancelAttack(): void {
    if (this.state === 'eyes') {
      this.hazards.releaseBeam(this.aimLine);
      this.aimLine = null;
      this.setState('perch');
    }
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.releaseThread();
    this.quench();
    this.hazards.clear();
    this.aimLine = null;
    this.sunBeam = null;
    this.fallFromY = this.at.y;
    const g = this.ctx.world.groundHeight(this.at.x, this.at.z, this.at.y - 0.3);
    this.fallToY = Number.isFinite(g) ? g : this.at.y;
    if (attackDirector.purging) return;
    const c = this.getBodyCenter(new THREE.Vector3()), k = this.sizeScale;
    for (const col of [C.feather, C.red, C.green, C.feather]) this.ctx.fx.burst(c, col, 14, 5, 1.4, 0.13 * k, 2);
    this.ctx.audio.play('boss_roar', { position: c, volume: 0.7, pitch: 1.2 });
  }

  /** 死：从栖点上一头栽下来，羽毛飘一地 */
  protected override animateDeath(t: number): void {
    const s = this.sizeScale;
    this.position.y = mix(this.fallFromY, this.fallToY, smooth(t * 1.6));
    this.velocity.set(0, 0, 0);
    this.model.rotation.x = 1.2 * smooth(t * 1.6);
    this.model.scale.setScalar(s * Math.max(0.01, t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25));
    if (Math.random() < 0.4) { this.getBodyCenter(_p); this.ctx.fx.burst(_p, Math.random() < 0.5 ? C.feather : C.red, 2, 1.5, 1.2, 0.1 * s, 1); }
  }

  protected override onDispose(): void {
    super.onDispose();
    this.quench();
    this.hazards.clear();
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state;
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    const sitting = (st === 'perch' || st === 'eyes') && this.perched;
    const hovering = (st === 'perch' || st === 'eyes') && !this.perched;
    this.pFold = mix(this.pFold, sitting ? 1 : 0, k(4));
    this.pEyes = mix(this.pEyes, st === 'eyes' ? smooth(this.stateTime / EYES_TIME) : 0, k(st === 'eyes' ? 12 : 6));
    this.pCry = mix(this.pCry, st === 'cry' ? 1 : 0, k(10));
    this.pFly = mix(this.pFly, st === 'fly' || st === 'fall' ? 1 : hovering ? 0.7 : 0, k(8));
    const near = st === 'fly' ? clamp01(1 - (this.ctx.player.position.distanceTo(this.at) - 2) / 5) : 0;
    this.pGrab = mix(this.pGrab, near, k(10));
    this.pFallen = mix(this.pFallen, st === 'grounded' ? 1 : 0, k(st === 'grounded' ? 8 : 4));
    this.flapPh += dt * (st === 'fly' ? 9 : st === 'grounded' ? 13 : st === 'cry' ? 6 : hovering ? 7 : 0);
    // 悬停：身子随扇翅一起一伏
    if (hovering && this.alive) this.at.y += Math.sin(this.flapPh) * 0.25 * dt;
    // 诡异的歪头：栖着的时候每隔几秒头慢慢歪到一边、停一会儿、再回来
    this.tiltT += dt;
    if (this.nativeBody) this.poseNative(this.nativeBody);
    else this.poseBlockout();
    this.poseEyes();
  }

  private poseBlockout(): void {
    const flap = Math.sin(this.flapPh) * (this.pFly + this.pFallen);
    this.bodyPart.rotation.set(0.35 * this.pFallen, 0, 0.3 * this.pFallen);
    this.headPart.rotation.z = this.tilt();
    for (const [i, w] of this.wingParts.entries()) w.rotation.z = (i === 0 ? 1 : -1) * (0.5 * flap + 0.6 * this.pCry - 0.2 * this.pFold);
  }

  /** 头歪多少（侧倾，弧度）：栖着时一阵一阵地歪 */
  private tilt(): number {
    const cyc = this.tiltT % 7;
    const amt = cyc < 2 ? 0 : cyc < 3 ? smooth(cyc - 2) : cyc < 5 ? 1 : 1 - smooth(cyc - 5);
    const side = Math.floor(this.tiltT / 7) % 2 === 0 ? 1 : -1;
    return side * 0.34 * amt * this.pFold * (1 - this.pEyes);
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Yong.json；翅膀在翅根切开了，整块转）。模型空间：X = 左，Y = 上，Z = 前；
   * 左翅绕 +Z 正转 = 往上抬，右翅反过来。头只歪（侧倾）和微微转，转向靠整只转身（ROM：头转 0.12、歪 0.35）。
   */
  private poseNative(n: NativeBody): void {
    const P = n.pose;
    P.reset();
    const fold = this.pFold, eyes = this.pEyes, cry = this.pCry, fly = this.pFly, grab = this.pGrab, fallen = this.pFallen;
    const breathe = Math.sin(this.age * 1.6);
    // 身子：栖着轻轻起伏；蓄四目往前探；跌在地上侧躺
    P.translate('hips', 0, 0.015 * breathe * fold, 0);
    P.rotate('body', AX, 0.08 * eyes - 0.12 * cry - 0.15 * grab + 0.35 * fallen + 0.1 * fly);
    P.rotate('body', AZ, 0.3 * fallen + 0.08 * Math.sin(this.age * 9) * fallen);
    // 头：歪头；叫的时候仰头；跌在地上头乱甩
    P.rotate('head', AZ, this.tilt() - 0.2 * fallen + 0.1 * Math.sin(this.age * 11) * fallen);
    P.rotate('head', AX, -0.18 * cry - 0.06 * eyes - 0.2 * fallen);
    P.rotate('head', AY, 0.1 * Math.sin(this.age * 0.7) * fold * (1 - eyes));
    // 翅膀：栖着收拢；叫的时候张开；飞 / 扑腾时上下扇
    const beat = Math.sin(this.flapPh);
    for (const [side, w1, w2] of [[1, 'wing_L_1', 'wing_L_2'], [-1, 'wing_R_1', 'wing_R_2']] as const) {
      const up = (0.2 + 0.5 * beat) * Math.max(fly, fallen * 0.8) + 0.55 * cry + 0.15 * eyes;
      P.rotate(w1, AY, -side * 0.32 * fold * (1 - eyes));
      P.rotate(w1, AZ, side * (up - 0.12 * fold));
      P.rotate(w2, AZ, side * (0.25 * Math.sin(this.flapPh - 0.7) * Math.max(fly, fallen) + 0.25 * cry));
    }
    // 腿：掠过人的时候爪子往前伸
    for (const sd of ['L', 'R'] as const) {
      P.rotate(`leg_${sd}`, AX, -0.7 * grab - 0.3 * fly);
      P.rotate(`foot_${sd}`, AX, -0.4 * grab);
    }
    P.rotate('tail_1', AX, -0.25 * fly + 0.1 * fallen);
  }

  /** 四只眼：上面一对平时就亮着；蓄四目时下面一对也睁开亮起来、四只一起越来越亮；跌下来时闭眼（全灭） */
  private poseEyes(): void {
    const closed = this.state === 'fall' || this.state === 'grounded' || !this.alive;
    const pulse = 0.85 + 0.15 * Math.sin(this.age * 30);
    for (const [i, sp] of this.eyeSprites.entries()) {
      const upper = i < 2;
      const o = closed ? 0 : upper ? 0.45 + 0.55 * this.pEyes : this.pEyes;
      const m = sp.material as THREE.SpriteMaterial;
      m.opacity = o * (this.pEyes > 0.05 ? pulse : 1);
      sp.visible = m.opacity > 0.02;
      const host = sp.parent;
      if (!host) continue;
      host.getWorldScale(_s);
      sp.scale.setScalar(((upper ? 0.22 : 0.2) + 0.12 * this.pEyes) * this.sizeScale / Math.max(1e-3, _s.x));
    }
  }
}
