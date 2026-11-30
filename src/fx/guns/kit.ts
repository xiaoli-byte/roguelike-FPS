/**
 * 网页原创枪（连珠雷铳 / 回雪环刃 / 爆竹钉铳 / 逐日机铳）的专属特效共用的约定。
 *
 * 分工：
 *   · 入口声明在 src/fx/extras.ts 的 IFxExtras（每把枪一组可选方法），玩法侧一律写 fxExtras(ctx)?.xxx?.(...)（测试桩里没有就自动跳过）；
 *   · FxSystem（src/fx/Fx.ts）里每个入口只做一件事：转发给本目录的 <枪>Fx 实例（已经接好，不用再改 Fx.ts）；
 *   · 每把枪的实现只写在自己的 src/fx/guns/<枪>Fx.ts 里：一个类，构造函数拿 {@link GunFxKit}，另有 update(dt) / clear()。
 *
 * 能用什么（都经 kit 拿，全是 FxSystem 构造时一次建好的池，满了覆盖最旧的槽位，运行时零分配）：
 *   · kit.glow（加法粒子 4000）/ kit.smoke（普通混合粒子 1500）：spawn(style, x, y, z, vx, vy, vz, color, size, life, gravity?)，
 *     style 用 ../Particles 导出的 STYLE_*，或者在自己文件顶部写一个模块级 const ParticleStyle（只影响 CPU 端积分，不产生新着色器；
 *     shape 只能用 SHAPE_GLOW..SHAPE_GLYPH，fade 只能用 FADE_OUT / SMOKE / HOLD / FLICKER）；
 *   · kit.sparks（拉丝火花 1400）：spawn(x, y, z, vx, vy, vz, color, life, width?, gravity?)；
 *   · kit.trails：tracer(from, to, color, width) / lightning(from, to, color) / beam(...)（tracer 池 128、bolt 池 40、beam 池 32）；
 *   · kit.ground：ring(center, radius, color, duration, withBand) / circle / band / hole(point, normal, size, heat, life?)；
 *   · kit.flashes.sphere(center, r0, r1, color, life)（闪光球 16）；点光源只有两盏，一律走 kit.light（已节流、低画质不点），不要直接调 flashes.light。
 *   颜色：粒子 / 火花要线性空间的 THREE.Color——用 ../shared 的 hexToColor(hex, 模块级临时 Color)；trails / ground / flashes 直接收十六进制数。
 *
 * 不许做的事（玩法中出现会卡顿或让全场材质重编译）：new PointLight、new ShaderMaterial / 任何新材质、new 几何体、往场景里增删物体。
 * 真要一个池化的网格（例如钉在敌人身上的爆竹）：几何体和模板材质放模块级缓存，实例在构造函数里一次建好挂到 kit.root 下（visible = false 当空闲），
 * 换关时 FxSystem 的 warmUp 会连它一起预编译；clear() 里全部藏起来。
 *
 * 其他约定：
 *   · 入口先用 finite3 挡掉 NaN（FxSystem 的转发已经挡过一遍位置向量，这里只需要管自己算出来的量）；
 *   · 数量先过 kit.count(n)（按画质缩放，至少 1）；连射武器每帧可能调很多次，自己留一个「每帧上限」计数，在 update 里清零；
 *   · 模块级临时量（_c、_v…）各文件自己建，不要跨文件共享；
 *   · update(dt)：暂停 / 弹窗时 dt = 0（特效冻结），要按时间推进的队列只在 dt > 0 时走；
 *   · 元素余韵靠颜色精确相等判断（Fx.ts 的 EL_FIRE / EL_SHOCK / EL_CORRODE）：传给 ctx.fx.impact 的颜色想要余韵就别改亮度。
 *
 * 检视：src/dev/fxLab.ts 里四把枪各有一个动作名（arcchain / glaive / firecracker / sunchaser），内容是各自文件导出的 xxxLab(lab)，
 * 改演示只改自己那一个函数（fx-lab.html?play=arcchain&ground=dark）。
 */
import type * as THREE from 'three';
import type { FlashEffects } from '../Flash';
import type { GroundEffects } from '../Ground';
import type { ParticlePool } from '../Particles';
import type { SparkStreaks } from '../Sparks';
import type { TrailEffects } from '../Trails';
import type { IFxExtras } from '../extras';

/** FxSystem 交给每把枪的特效实现的那几样（池 + 小工具） */
export interface GunFxKit {
  /** 加法粒子（发光：火星、光团、光屑） */
  readonly glow: ParticlePool;
  /** 普通混合粒子（烟、尘、纸屑、碎屑） */
  readonly smoke: ParticlePool;
  /** 拉丝火花 */
  readonly sparks: SparkStreaks;
  /** 线状特效：曳光 / 光束 / 闪电 */
  readonly trails: TrailEffects;
  /** 贴地特效：冲击环 / 法阵 / 光柱 / 弹孔焦痕 */
  readonly ground: GroundEffects;
  /** 闪光球（点光源请走 light()） */
  readonly flashes: FlashEffects;
  /** fx 根节点：自己的池化网格挂这里（构造时一次建好） */
  readonly root: THREE.Group;
  /** 按画质缩放的粒子数（低 0.45 / 中 0.75 / 高 1，至少 1） */
  count(n: number): number;
  /** 特效时间（秒；暂停 / 弹窗时不走） */
  now(): number;
  /** 借一盏短灯：全场只有两盏、0.06 秒内不重复点、低画质不点 */
  light(x: number, y: number, z: number, color: number, peak: number, distance: number, life: number): void;
  /** (x, z) 处不高于 y 的地面高度（贴地的环 / 焦痕用） */
  groundBelow(p: THREE.Vector3): number;
}

/** 每把枪的特效实现都有的两个生命周期方法（FxSystem.update / clear 里统一调） */
export interface GunFx {
  /** 每帧；暂停 / 弹窗时 dt = 0 */
  update(dt: number): void;
  /** 换关 / 回菜单：清掉排队中的、藏起自己的池化网格 */
  clear(): void;
}

/** fxLab 给各把枪演示函数（xxxLab）的工具：都按特效时间推进，逐步截图时一样准 */
export interface GunFxLab {
  /** 特效入口（就是游戏里 fxExtras(ctx) 拿到的那一个）；通用的 impact / tracer / explosion / lightning 也在它身上 */
  readonly fx: IFxExtras & {
    impact(point: THREE.Vector3, normal: THREE.Vector3 | null, color?: number, size?: number): void;
    tracer(from: THREE.Vector3, to: THREE.Vector3, color?: number, width?: number): void;
    explosion(center: THREE.Vector3, radius: number, color?: number): void;
    lightning(from: THREE.Vector3, to: THREE.Vector3, color?: number): void;
    burst(pos: THREE.Vector3, color: number, count?: number, speed?: number, life?: number, size?: number, gravity?: number): void;
  };
  v(x: number, y: number, z: number): THREE.Vector3;
  /** delay 秒后执行（特效时间） */
  after(delay: number, run: () => void): void;
  /** 枪口位置（镜头右下前方） */
  muzzle(): THREE.Vector3;
  /** 第 i 个敌人剪影的胸口（0 = 8 米处那个，1 = 14 米处那个） */
  foe(i: number): THREE.Vector3;
  /** 对称随机 [−a, a) */
  rnd(a: number): number;
}
