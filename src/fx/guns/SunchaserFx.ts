/**
 * 逐日机铳的专属特效（约定见 ./kit.ts）：
 *   · 散热片的热浪火星（sunHeat；玩法侧热着的时候每帧调，这里按热度限流）：枪身两侧一左一右往上飘的小火星，热度 0.3 起冒、越热越密
 *     （每秒 5 → 16 颗，过载 25 颗）、颜色从橙红烧到亮金；热度过六成再带几缕很淡的热气；过载时火星里夹着往外窜的细丝；
 *   · 过载的日芒（sunOverdrive；过载期间每发一次）：枪口垂直于射向甩出一圈长短相间的细光丝 + 一颗小星芒——「放射状」是它和普通枪口焰的区别。
 *     刚进过载的那一下（ignite）：更大更久的一圈、一枚小闪光球、几颗星芒、借一盏短灯；
 *   · 过载命中（sunHit；过载那一发每打中一名敌人一次）：朝射手这一侧迸的几颗金火星 + 一颗星芒，告诉玩家「这一发是过载的」；
 *   · 停火回落（sunVent；从热的状态开始回落的那一下）：枪身两侧各喷一口白汽（往外、再往上散）、喷口两道白丝、几颗掉下去的余火。
 * 过载加粗的曳光走通用的 ctx.fx.tracer（Firing 按 Ballistics.tracerScale 加粗：0.018 → 0.026，特意停在「重枪」那一档之下——
 *     重枪每发都掀地上的尘，过载一秒十三发会在脚前攒成尘雾；见 WeaponDefs 里这把枪的注释）；
 * 枪管从暗红烧到亮金、散热片开合、枪口那一轮日芒的「形」在枪模里（WeaponModels.buildSunchaser 的 anim），这里出的是飞出去的那部分。
 *
 * 位置：入口给的 pos 是枪口（主场景里、镜头前约 0.9 米）。第一人称枪模画在另一层、盖在主场景上面，所以「枪身两侧」取枪口沿射向往回退
 * 0.2–0.38 米再往左右各偏几厘米——屏幕上正好落在机匣两边，被枪模挡住的那部分本来也该被挡住。
 * 这些都在镜头前一米内：颗粒要小（火星 2–3 厘米、汽团 3–5 厘米起）、寿命要短（日芒 0.05 秒、汽 0.5 秒内散完），不放大光团，别糊屏。
 * 颜色：火星 / 日芒直接进粒子池（不走 ctx.fx.burst，不会被当成尘土色改走烟尘池）；蒸汽用偏冷的浅灰白。
 * 限流（每帧）：火星 2 处、日芒 2 圈（ignite 不占名额）、命中 4 处、喷汽 1 口；都在 update 里清零。没有自己的池化网格。
 */
import * as THREE from 'three';
import { FADE_SMOKE, SHAPE_SMOKE, STYLE_EMBER, STYLE_GLINT, STYLE_SKITTER, type ParticleStyle } from '../Particles';
import { WHITE, finite3, hexToColor, jitter, mixColor, rand, randomDir } from '../shared';
import type { GunFx, GunFxKit, GunFxLab } from './kit';

const HEAT_PER_FRAME = 2;
const BURST_PER_FRAME = 2;
const HIT_PER_FRAME = 4;
const VENT_PER_FRAME = 1;
/** 散热片开始冒火星的热度（同 weapons/arsenal/SunRamp.ts 的 SUN_RAMP.EmberHeat：玩法侧低于它不调，这里再挡一遍） */
const EMBER_HEAT = 0.3;
/** 带热气的热度 */
const HAZE_HEAT = 0.6;

/** 火星：微温时的橙红 → 满热的亮金 */
const EMBER_COOL = 0xff5a1c;
const EMBER_HOT = 0xffc23a;
/** 蒸汽：偏冷的浅灰白 */
const STEAM = 0xd8dde2;
/** 热气：很淡的暖白 */
const HAZE = 0xfff3dc;

/** 喷出来的汽：出口快、马上慢下来往上散，半秒内涨到两倍半就没了 */
const STYLE_STEAM: ParticleStyle = { gravity: -1.5, drag: 3.4, grow: 2.6, alpha: 0.34, shape: SHAPE_SMOKE, fade: FADE_SMOKE, bounce: false };
/** 热气：几乎看不见的一缕，往上走（只是让枪身上方的画面「动」一下） */
const STYLE_HAZE: ParticleStyle = { gravity: -1.8, drag: 2.2, grow: 1.8, alpha: 0.09, shape: SHAPE_SMOKE, fade: FADE_SMOKE, bounce: false };

const _c = new THREE.Color();
const _hot = new THREE.Color();
const _cool = new THREE.Color();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _X = new THREE.Vector3(1, 0, 0);

const clamp01 = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);

/**
 * 散热片相邻两颗火星隔多久（秒）：热度不到 0.3 不冒（Infinity）；0.3 → 1 从 0.2 秒缩到 0.06 秒；过载（热度满）0.04 秒。
 * 非法值按 0
 */
export function heatEmberGap(heat: number): number {
  const h = clamp01(Number.isFinite(heat) ? heat : 0);
  if (h < EMBER_HEAT) return Infinity;
  if (h >= 1) return 0.04;
  return 0.2 - 0.14 * ((h - EMBER_HEAT) / (1 - EMBER_HEAT));
}

export class SunchaserFx implements GunFx {
  private heatN = 0;
  private burstN = 0;
  private hitN = 0;
  private ventN = 0;
  /** 上一颗火星的特效时间 */
  private emberAt = -10;
  /** 下一颗火星从哪一侧冒（左右轮着来） */
  private side = 1;
  /** 冒了几颗（隔一颗带一缕热气） */
  private embers = 0;

  constructor(private readonly kit: GunFxKit) {}

  /** 散热片的热浪火星：pos = 枪口（主场景世界坐标），dir = 射击方向，heat 0..1。玩法侧每帧调，这里按热度限流 */
  sunHeat(pos: THREE.Vector3, dir: THREE.Vector3, heat: number): void {
    if (!basis(dir)) return;
    const h = clamp01(Number.isFinite(heat) ? heat : 0);
    const gap = heatEmberGap(h);
    if (!Number.isFinite(gap) || this.heatN >= HEAT_PER_FRAME) return;
    const kit = this.kit;
    const now = kit.now();
    // 特效时间回拨（换关清过）：从头数
    if (now < this.emberAt) this.emberAt = -10;
    // 画质低的少冒一些（间隔按粒子数的缩放比例拉长）
    const quality = Math.max(0.2, kit.count(20) / 20);
    if (now - this.emberAt < gap / quality) return;
    this.emberAt = now;
    this.heatN++;
    this.embers++;
    const side = this.side;
    this.side = -side;
    const od = h >= 1;
    // 机匣侧面：枪口往回退一截、往一侧偏几厘米、略高于枪管
    const back = rand(0.2, 0.38), out = side * rand(0.035, 0.06), lift = rand(0.01, 0.04);
    const x = pos.x - _dir.x * back + _right.x * out + _up.x * lift;
    const y = pos.y - _dir.y * back + _right.y * out + _up.y * lift;
    const z = pos.z - _dir.z * back + _right.z * out + _up.z * lift;
    const sv = side * rand(0.25, 0.7), uv = rand(0.5, 1.2), bv = rand(0, 0.3);
    const vx = _right.x * sv + _up.x * uv - _dir.x * bv, vy = _right.y * sv + _up.y * uv - _dir.y * bv, vz = _right.z * sv + _up.z * uv - _dir.z * bv;
    hexToColor(EMBER_COOL, _cool);
    hexToColor(EMBER_HOT, _hot);
    mixColor(_cool, _hot, (h - EMBER_HEAT) / (1 - EMBER_HEAT), _c);
    if (od) mixColor(_c, WHITE, 0.3, _c);
    kit.glow.spawn(STYLE_EMBER, x, y, z, vx, vy, vz, _c, rand(0.016, 0.026) * (1 + 0.4 * h), rand(0.3, 0.55));
    // 过载：再窜一道往外上方的细丝
    if (od) kit.sparks.spawn(x, y, z, vx * 3.2, vy * 2.4, vz * 3.2, _c, rand(0.07, 0.1), 0.006, -2);
    // 热气：隔一颗带一缕，很淡
    if (h >= HAZE_HEAT && (this.embers & 1) === 0) {
      hexToColor(HAZE, _cool);
      kit.smoke.spawn(STYLE_HAZE, x, y + 0.01, z, vx * 0.3, rand(0.5, 0.9), vz * 0.3, _cool, rand(0.03, 0.05), rand(0.3, 0.45));
    }
  }

  /** 过载时枪口的放射状日芒：垂直于射向的一圈长短相间的光丝 + 一颗星芒。ignite = 刚进过载的那一下（更大、更久、带一闪） */
  sunOverdrive(pos: THREE.Vector3, dir: THREE.Vector3, color: number, ignite = false): void {
    if (!basis(dir)) return;
    if (!ignite) {
      if (this.burstN >= BURST_PER_FRAME) return;
      this.burstN++;
    }
    const kit = this.kit;
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.55, _hot);
    const n = kit.count(ignite ? 16 : 7);
    const spin = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = spin + (i / n) * Math.PI * 2 + jitter(0.12);
      const long = (i & 1) === 0;
      const cs = Math.cos(a), sn = Math.sin(a);
      const rx = _right.x * cs + _up.x * sn, ry = _right.y * cs + _up.y * sn, rz = _right.z * cs + _up.z * sn;
      // 平时：长的飞出去约 20 厘米、短的 10 厘米，0.06 秒就没；进过载那一下飞得远、留得久
      const sp = ignite ? rand(4, 6.5) : long ? rand(3, 4.5) : rand(1.6, 2.4);
      const fwd = sp * 0.18;
      kit.sparks.spawn(
        pos.x + rx * 0.025 + _dir.x * 0.02, pos.y + ry * 0.025 + _dir.y * 0.02, pos.z + rz * 0.025 + _dir.z * 0.02,
        rx * sp + _dir.x * fwd, ry * sp + _dir.y * fwd, rz * sp + _dir.z * fwd,
        long ? _hot : _c, ignite ? rand(0.08, 0.12) : rand(0.045, 0.065), ignite ? 0.013 : 0.009, 0,
      );
    }
    // 日轮心上的一颗星芒
    kit.glow.spawn(STYLE_GLINT, pos.x + _dir.x * 0.04, pos.y + _dir.y * 0.04, pos.z + _dir.z * 0.04, _dir.x, _dir.y, _dir.z, _hot, ignite ? rand(0.09, 0.12) : rand(0.035, 0.05), ignite ? 0.16 : 0.07);
    if (!ignite) return;
    // 进过载：一枚小闪光球（拳头大小，不盖住准星）、四周几颗星芒、一盏短灯
    _p.copy(pos).addScaledVector(_dir, 0.05);
    kit.flashes.sphere(_p, 0.02, 0.09, color, 0.12);
    const stars = kit.count(4);
    for (let i = 0; i < stars; i++) {
      const a = spin + (i / stars) * Math.PI * 2 + 0.4;
      const cs = Math.cos(a), sn = Math.sin(a), sp = rand(1.2, 2.4);
      const rx = _right.x * cs + _up.x * sn, ry = _right.y * cs + _up.y * sn, rz = _right.z * cs + _up.z * sn;
      kit.glow.spawn(STYLE_GLINT, pos.x + rx * 0.06, pos.y + ry * 0.06, pos.z + rz * 0.06, rx * sp, ry * sp + 0.4, rz * sp, i & 1 ? _c : _hot, rand(0.04, 0.06), rand(0.18, 0.3));
    }
    kit.light(pos.x, pos.y, pos.z, color, 5, 3.5, 0.1);
  }

  /** 过载那一发打中敌人：朝射手这一侧迸几颗金火星 + 一颗星芒。pos = 落点，dir = 弹道方向 */
  sunHit(pos: THREE.Vector3, dir: THREE.Vector3, color: number): void {
    if (this.hitN >= HIT_PER_FRAME) return;
    this.hitN++;
    const kit = this.kit;
    // 往回迸：弹道方向的反向（方向不合法就往上）
    if (finite3(dir) && dir.lengthSq() > 1e-8) _dir.copy(dir).normalize().multiplyScalar(-1);
    else _dir.set(0, 1, 0);
    hexToColor(color, _c);
    mixColor(_c, WHITE, 0.5, _hot);
    const n = kit.count(3);
    for (let i = 0; i < n; i++) {
      randomDir(_p);
      if (_p.dot(_dir) < 0) _p.multiplyScalar(-1);
      const sp = rand(3.5, 8);
      kit.sparks.spawn(pos.x, pos.y, pos.z, (_p.x + _dir.x * 0.8) * sp, (_p.y + _dir.y * 0.8) * sp + 1, (_p.z + _dir.z * 0.8) * sp, i === 0 ? _hot : _c, rand(0.09, 0.16), 0.014, 9);
    }
    kit.glow.spawn(STYLE_GLINT, pos.x + _dir.x * 0.08, pos.y + _dir.y * 0.08, pos.z + _dir.z * 0.08, _dir.x * 0.8 + jitter(0.5), _dir.y * 0.8 + 0.4, _dir.z * 0.8 + jitter(0.5), _hot, rand(0.07, 0.11), rand(0.1, 0.16));
  }

  /** 散热片合上喷的一口蒸汽：heat = 回落前的热度（越高喷得越多） */
  sunVent(pos: THREE.Vector3, dir: THREE.Vector3, heat: number): void {
    if (!basis(dir) || this.ventN >= VENT_PER_FRAME) return;
    this.ventN++;
    const kit = this.kit;
    const k = clamp01(Number.isFinite(heat) ? heat : 0);
    const puffs = kit.count(2 + Math.round(3 * k));
    for (let s = -1; s <= 1; s += 2) {
      // 这一侧的喷口：机匣侧面
      const back = rand(0.22, 0.34);
      const ox = pos.x - _dir.x * back + _right.x * s * 0.05 + _up.x * 0.02;
      const oy = pos.y - _dir.y * back + _right.y * s * 0.05 + _up.y * 0.02;
      const oz = pos.z - _dir.z * back + _right.z * s * 0.05 + _up.z * 0.02;
      hexToColor(STEAM, _c);
      for (let i = 0; i < puffs; i++) {
        const along = jitter(0.07);
        const sv = s * rand(0.9, 1.9), uv = rand(0.2, 0.8), bv = rand(0, 0.4);
        kit.smoke.spawn(
          STYLE_STEAM, ox + _dir.x * along, oy + _dir.y * along, oz + _dir.z * along,
          _right.x * sv + _up.x * uv - _dir.x * bv, _right.y * sv + _up.y * uv - _dir.y * bv, _right.z * sv + _up.z * uv - _dir.z * bv,
          _c, rand(0.03, 0.055) * (0.8 + 0.4 * k), rand(0.32, 0.55),
        );
      }
      // 喷口的两道白丝：一眼读得出是「往两边喷」
      for (let i = 0; i < 2; i++) {
        const sv = s * rand(4, 7), uv = rand(0.4, 1.4);
        kit.sparks.spawn(ox, oy, oz, _right.x * sv + _up.x * uv, _right.y * sv + _up.y * uv, _right.z * sv + _up.z * uv, WHITE, rand(0.06, 0.09), 0.006, 0);
      }
    }
    // 几颗掉下去的余火（落地会蹦两下）
    hexToColor(EMBER_COOL, _cool);
    hexToColor(EMBER_HOT, _hot);
    const embers = kit.count(1 + Math.round(3 * k));
    for (let i = 0; i < embers; i++) {
      const s = i & 1 ? 1 : -1, back = rand(0.2, 0.36), sv = s * rand(0.4, 1.2);
      kit.glow.spawn(
        STYLE_SKITTER, pos.x - _dir.x * back + _right.x * s * 0.05, pos.y - _dir.y * back + _right.y * s * 0.05, pos.z - _dir.z * back + _right.z * s * 0.05,
        _right.x * sv, rand(0.2, 0.9), _right.z * sv, i & 1 ? _hot : _cool, rand(0.015, 0.025), rand(0.4, 0.7),
      );
    }
  }

  update(_dt: number): void {
    this.heatN = this.burstN = this.hitN = this.ventN = 0;
  }

  clear(): void {
    this.heatN = this.burstN = this.hitN = this.ventN = 0;
    this.emberAt = -10;
    this.side = 1;
    this.embers = 0;
  }
}

/**
 * 以射向 d 定一组正交基，写进 _dir（单位射向）/ _right（射手的右手边）/ _up（垂直于射向、朝上的那个方向）；d 不合法返回 false。
 * 射向接近竖直时右手边退回世界 X 轴
 */
function basis(d: THREE.Vector3): boolean {
  if (!finite3(d) || d.lengthSq() < 1e-8) return false;
  _dir.copy(d).normalize();
  _right.crossVectors(_dir, Math.abs(_dir.y) < 0.95 ? _UP : _X).normalize();
  _up.crossVectors(_right, _dir).normalize();
  return true;
}

/**
 * fxLab 的演示（fx-lab.html?play=sunchaser）：照游戏里的节奏从冷枪按住打三秒多——
 * 射速 7 → 13.3 发 / 秒，散热片的火星越冒越密；2.2 秒进过载（一圈大日芒），之后每发粗曳光 + 日芒、穿过近处那个打到后面那个，两处都迸金星；
 * 松手 0.5 秒后热度开始回落，喷一口汽，火星渐渐稀下去。
 */
export function sunchaserLab(lab: GunFxLab): void {
  const WARM = 0xffd9a0, GOLD = 0xffc23a;
  const RATE = 7, MAX_RATE = 1.9, TIME = 2.2, HOLD = 3.2, COOL_DELAY = 0.5, COOL_RATE = 2.5;
  const aim = lab.v(0, -0.05, -1).normalize();
  const front = lab.v(0, 0, 1);
  const near = lab.foe(0), far = lab.foe(1);
  // 一发一发排出去
  let t = 0, last = 0;
  while (t < HOLD) {
    const heat = Math.min(1, t / TIME);
    const od = heat >= 1;
    lab.after(t, () => {
      const to = lab.v(near.x + lab.rnd(0.18), near.y + lab.rnd(0.3), near.z + 0.3);
      if (!od) {
        lab.fx.tracer(lab.muzzle(), to, WARM, 0.018);
        lab.fx.impact(to, front, WARM, 0.55);
        return;
      }
      // 过载：多穿一个
      const through = lab.v(far.x + lab.rnd(0.18), far.y + lab.rnd(0.3), far.z + 0.3);
      lab.fx.tracer(lab.muzzle(), through, WARM, 0.026);
      lab.fx.sunOverdrive?.(lab.muzzle(), aim, GOLD, false);
      lab.fx.sunHit?.(to, aim, GOLD);
      lab.fx.sunHit?.(through, aim, GOLD);
    });
    last = t;
    t += 1 / (RATE * (1 + (MAX_RATE - 1) * heat));
  }
  // 进过载的那一下
  lab.after(TIME, () => lab.fx.sunOverdrive?.(lab.muzzle(), aim, GOLD, true));
  // 散热片的火星：游戏里是热着的时候每帧调（这里每 1/60 秒一次），热度照升温 / 回落的曲线走
  const coolFrom = last + COOL_DELAY;
  for (let s = 0; s < coolFrom + 1 / COOL_RATE; s += 1 / 60) {
    const heat = s <= coolFrom ? Math.min(1, s / TIME) : Math.max(0, 1 - (s - coolFrom) * COOL_RATE);
    lab.after(s, () => lab.fx.sunHeat?.(lab.muzzle(), aim, heat));
  }
  // 开始回落：喷汽
  lab.after(coolFrom, () => lab.fx.sunVent?.(lab.muzzle(), aim, 1));
}
