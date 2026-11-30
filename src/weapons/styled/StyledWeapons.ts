/**
 * 按新画风（《枪火重生》式：低多边形大块面、卡通光照、描边）做的武器模型（2026-11-28 起，docs/art/weapon-structures.md）。
 *
 * 和 AssetLibrary 的「美术件挂到程序化骨架上」不同：这类枪是独立设计的，结构跟程序化枪模不对应，
 * 所以整把枪直接用 GLB 的分件节点（枪身 / 活动件 / muzzle 空节点），动画按节点名驱动（GunModel.parts + anim）。
 *
 * 读法：第一次要这把枪的模型时开始读（styledGunModel 返回 null，调用方先用程序化枪模）；
 * 读完后 styledPending 的 Promise 兑现，第一人称（Viewmodel.upgradeWhenStyled）和掉落模型（buildWorldModel）原地换上。
 * 几何体与贴图在实例之间共享、常驻；每个实例的卡通材质是独享的，随模型释放。
 * 活动件动画和独享材质按模型根节点记在本模块的表里（styledAnimate / disposeStyled，由 Viewmodel 每帧 / 释放时调），
 * 不往 GunModel 上加字段。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Element, Rarity, SfxId } from '../../core/types';
import type { GunModel } from '../WeaponModels';
import type { ViewmodelState } from '../Viewmodel';
import { FlameJet } from './FlameJet';
import { setFireBirdModel } from '../../combat/ProjectileVisuals';

interface StyledSpec {
  url: string;
  build: (scene: THREE.Group, rarity: Rarity, element: Element) => GunModel;
  /** 和枪模一起开始读的附属资源（例如朱雀吐息的火鸟弹体） */
  preload?: () => void;
}

const loaded = new Map<string, THREE.Group>();

/** 动画在动作节点上出声（Viewmodel 给，接到 ctx.audio） */
export type StyledSfx = (id: SfxId, volume: number, pitch: number) => void;
type StyledAnim = (s: Readonly<ViewmodelState>, dt: number, time: number, sfx?: StyledSfx) => void;
/** 每个实例的活动件动画、独享材质与其他要释放的东西（特效几何体等），按 GunModel.root 记 */
const extras = new WeakMap<THREE.Object3D, { anim: StyledAnim | null; mats: THREE.Material[]; cleanup: (() => void)[] }>();

/** 第一人称每帧调一次：驱动新画风枪模的活动件（不是新画风枪模时什么都不做） */
export function styledAnimate(gun: GunModel, s: Readonly<ViewmodelState>, dt: number, time: number, sfx?: StyledSfx): void {
  extras.get(gun.root)?.anim?.(s, dt, time, sfx);
}

/** 模型移除时调：释放这个实例独享的卡通材质和特效（枪模几何体与贴图是共享的，不动） */
export function disposeStyled(gun: GunModel): void {
  const x = extras.get(gun.root);
  if (!x) return;
  for (const m of x.mats) m.dispose();
  for (const f of x.cleanup) f();
  extras.delete(gun.root);
}
const loading = new Map<string, Promise<void>>();

/** 卡通光照的三阶明暗（暗 / 中 / 亮），最近邻取样，阶与阶之间是硬边；暗阶压得比较深，块面的明暗对比才出得来 */
let gradient: THREE.DataTexture | null = null;
function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  gradient = new THREE.DataTexture(new Uint8Array([70, 160, 255]), 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

/** 自发光放大倍数：贴图里画的发光线要亮过泛光阈值，才有截图里那种光晕 */
export const STYLED_EMISSIVE_GAIN = 2.4;

/**
 * 体积感（11-29 用户：「现在看感觉会不会太扁平了」）：第一人称场景的半球天光很强，卡通材质的三阶明暗只作用在主光上，
 * 天光均匀铺上去，红色大面一片同色、看不出块面；场景主光又从右上来，玩家看的左侧面（美术重点）照不到。这里在光照算完后：
 * 环境光只留 ambient，补一盏左上前方的「补主光」（key，两档硬边：亮面 / 中间面 / 不加），朝下的面压到 under（甲片上亮下暗），
 * 轮廓边缘加一圈硬边的暖色亮边（rim × rimColor）。方向用相机空间：第一人称相机不转，就是世界方向。
 */
export const STYLED_VOLUME = {
  ambient: 0.5, under: 0.55, rim: 0.45, rimColor: [1, 0.75, 0.45] as [number, number, number],
  key: 0.42, keyDir: [-0.55, 0.75, 0.35] as [number, number, number],
} as const;

/**
 * 火纹底色乘上的颜色（材质 userData.glowDim，白 = 原样）：Tripo 的底色贴图里火纹本身就画成亮橙、亮黄，自发光遮罩
 * （T_*_E）只盖住最亮的黄芯（朱雀：占贴图 0.3%，火纹一共 1.3%），只调暗自发光的话火纹还是亮的、看不出「火灭了」。
 * 着色器里按底色选出火纹（线性空间：偏橙黄的色相、高饱和、够亮——红羽色相不够，米色甲片饱和不够，葫芦不够亮），
 * 把它们的底色乘上这个颜色（空仓用，见 ZHUQUE_EMPTY.char）。阈值是照朱雀的贴图量的，新枪的贴图配色差得远要重新量
 */
function glowDimOf(m: THREE.Material): { value: THREE.Color } {
  return (m.userData.glowDim ??= { value: new THREE.Color(1, 1, 1) }) as { value: THREE.Color };
}

function addVolume(m: THREE.MeshToonMaterial, rimColor: readonly [number, number, number] = STYLED_VOLUME.rimColor): void {
  const V = STYLED_VOLUME;
  const glowDim = glowDimOf(m);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStyGlowDim = glowDim;
    shader.uniforms.uStyAmbient = { value: V.ambient };
    shader.uniforms.uStyUnder = { value: V.under };
    shader.uniforms.uStyRim = { value: new THREE.Color(rimColor[0], rimColor[1], rimColor[2]).multiplyScalar(V.rim) };
    shader.uniforms.uStyKey = { value: V.key };
    shader.uniforms.uStyKeyDir = { value: new THREE.Vector3(V.keyDir[0], V.keyDir[1], V.keyDir[2]).normalize() };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uStyAmbient;\nuniform float uStyUnder;\nuniform vec3 uStyRim;\nuniform float uStyKey;\nuniform vec3 uStyKeyDir;\nuniform vec3 uStyGlowDim;\nvoid main() {')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float styHue = (diffuseColor.g - diffuseColor.b) / max(diffuseColor.r - diffuseColor.b, 0.001);
          float stySat = (diffuseColor.r - min(diffuseColor.g, diffuseColor.b)) / max(diffuseColor.r, 0.001);
          float styFire = smoothstep(0.03, 0.09, styHue) * smoothstep(0.82, 0.92, stySat) * smoothstep(0.5, 0.7, diffuseColor.r);
          diffuseColor.rgb *= mix(vec3(1.0), uStyGlowDim, styFire);
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= uStyAmbient;
        float styShade = mix(uStyUnder, 1.0, smoothstep(-0.55, 0.35, normal.y));
        reflectedLight.directDiffuse *= styShade;
        reflectedLight.indirectDiffuse *= styShade;
        float styKey = dot(normal, uStyKeyDir);
        reflectedLight.directDiffuse += diffuseColor.rgb * uStyKey * (styKey > 0.45 ? 1.0 : (styKey > 0.05 ? 0.5 : 0.0));
        float styRim = smoothstep(0.58, 0.66, 1.0 - abs(dot(normal, normalize(vViewPosition))));
        reflectedLight.directDiffuse += diffuseColor.rgb * uStyRim * styRim;`);
  };
  m.customProgramCacheKey = () => 'styled-volume';
}

/**
 * 把 GLB 的标准材质换成卡通材质（保留底色贴图与自发光遮罩，加体积感）；每个实例一份，记进 owned 随模型释放。
 * rimColor = 轮廓亮边的颜色（缺省是朱雀的暖色；冷色的枪给冷色，暖边会把银和青染脏）
 */
function toonize(root: THREE.Object3D, owned: THREE.Material[], rimColor?: readonly [number, number, number]): void {
  const made = new Map<THREE.Material, THREE.MeshToonMaterial>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    let m = made.get(src);
    if (!m) {
      m = new THREE.MeshToonMaterial({
        name: `${src.name}.toon`,
        color: src.color,
        map: src.map,
        emissive: src.emissive,
        emissiveMap: src.emissiveMap,
        emissiveIntensity: (src.emissiveIntensity ?? 1) * STYLED_EMISSIVE_GAIN,
        gradientMap: toonGradient(),
        side: THREE.DoubleSide, // 活动件拆下来的接缝处看得到背面：画背面，别露空洞
      });
      addVolume(m, rimColor);
      made.set(src, m);
      owned.push(m);
    }
    mesh.material = m;
  });
}

function blankStyled(root: THREE.Group, muzzle: THREE.Object3D): GunModel {
  return {
    root, muzzle, mag: null, cylinder: null, cylinderSteps: 6, spinner: null, pump: null,
    bolt: null, stringHalves: null, stringTip: null, energy: [], leftHand: null, leftParent: null, artGlow: null, blade: null,
  };
}

// ───────────────────────────── 朱雀步枪（朱雀吐息 flamer） ─────────────────────────────

/** 开火时两翼向外扇开的最大角度（弧度）与扇开 / 收拢的快慢（每秒趋近率） */
export const ZHUQUE_WING = { open: 0.42, lift: 0.1, flutter: 0.035, flutterHz: 6, openRate: 16, closeRate: 6 } as const;
/**
 * 第一人称里的大小与摆位（在 WeaponDefs.viewOffset 摆好的位置上再修，所以不碰武器定义；11-28 用户在调参页定的值）：
 * scale = 整枪缩放（以握把顶端为中心缩，手位跟着缩，右手仍在握把上）；
 * shift = 整把枪连手再挪多少（相机空间米：x 右、y 上、z 朝后）；yaw = 枪口往左偏（指向准星一侧）、pitch = 枪口上扬、
 * roll = 枪身往左翻（左侧面和翼块转向镜头），都是弧度，按 偏航 → 俯仰 → 横滚 的顺序转（绕握把顶端）。
 * 掉落模型按包围盒重新居中，shift / 转角对它不起作用，只有 scale 跟着缩。
 * 这几个对象是活的：摆位与转角每帧读（调参页 zhuque-tune.html 直接改它们）；scale 和左手在建模型时读，改了要重建。
 * width = 枪身横向再缩放（1 = GLB 原样；11-29 起枪模按横向压窄的参考图在 Tripo 里直接建窄，构建时不再压扁，这里只做微调）。
 * 网址 ?zqview=scale,x,y,z,yaw,pitch,roll,width、?zqaim=x,y,z,yaw,pitch,roll、?zqhand=x,y,z 可以临时覆盖（调参页「在游戏里看」用）
 */
export const ZHUQUE_VIEW = { scale: 1.04, shift: [0.055, 0.085, 0.185] as [number, number, number], yaw: 0.209, pitch: 0.323, roll: -0.096, width: 1 };
/**
 * 开镜时的补偿：武器定义里的开镜位置是给细长程序化枪模定的（往左 0.17、往上 0.12、拉近 0.18 米），朱雀块头大，
 * 照搬会盖住半个屏幕。开镜时 shift 叠在腰射摆位上，偏航 / 俯仰 / 横滚过渡到这里给的值（不是叠加）。
 * 11-29 定的姿势：枪收到准星右下、偏航归零（鸟喙指向准星，像顺着枪背瞄），枪口上扬一点、留一点左翻露出眼睛的光；
 * 往下压、往远推，让右手袖子沉到画面外
 */
export const ZHUQUE_AIM = { shift: [-0.01, -0.12, -0.1] as [number, number, number], yaw: 0, pitch: 0.2, roll: -0.18 };
/** 左手托在胸下（枪模坐标、缩放前，原点 = 右手握把顶端，枪口朝 −Z） */
export const ZHUQUE_HAND: [number, number, number] = [-0.02, -0.115, -0.335];
/**
 * 换弹分镜（11-29 用户：「换弹动作要考虑到武器的结构」，参考《枪火重生》的换弹：起势 → 一个干脆的主动作 → 接住时的过冲 → 回落，
 * 弹数在回落那一下才加）。朱雀吐息的「弹匣」是绳结挂在鸟头下的火葫芦，火从葫芦进鸟身、从鸟喙出，所以换弹按这条结构走：
 *   0–0.12 起势：枪口一沉、两翼收拢贴身、身上的火光暗下去（火用完了）
 *   0.14–0.24 摘葫芦：左手托住往下一拽（脱开绳结）、底朝镜头这边一歪、带一点拧
 *   0.24–0.40 甩掉：空葫芦往左下甩出画面，边甩边往左滚（不整个翻过去：底面朝镜头会落进卡通光照的暗阶，黑成一团）
 *   0.40–0.55 左手在画面下面取新葫芦
 *   0.55–0.70 新葫芦从下面送上来（歪着、拧着）
 *   0.70–0.78 挂上：往上一顶（顶过头再落回）、扶正拧回卡死；0.78 加弹 + 枪身一顿（WeaponHandling 的 loadAt / seatAt，不在这里）
 *   0.78–0.95 点火：火光从暗涌到过亮再回落、两翼猛地一张再收、鸟喙喷一口火、枪口一扬再落
 *   0.78–1.00 葫芦挂在绳上晃两下停住，枪回持枪位（Viewmodel 的换弹包络 0.82 起退出）
 * 时间点是换弹进度（0–1，总长 WeaponDefs.reloadTime）。左手跟着葫芦走：Viewmodel 按 gun.mag 的位置 + loadGrab 摆手，
 * 这里在 Viewmodel 摆完弹匣之后、摆手之前改葫芦的位置，手就跟着拧、甩、取、挂。
 * 位移是枪模坐标（x 右、y 上、z 朝后，缩放前），角度是弧度
 */
export const ZHUQUE_RELOAD = {
  dip: 0.07,                                              // 起势枪口下沉
  tuck: 0.14,                                             // 两翼收拢（向内）
  dim: 0.2,                                               // 火光暗到原来的多少
  pull: 0.025,                                            // 摘下时往下拽
  tip: 0.35,                                              // 摘下 / 送上时底朝镜头歪的角度
  twist: 0.5,                                             // 摘 / 挂时拧的角度
  toss: [-0.1, -0.48, 0.08] as [number, number, number],  // 空葫芦甩出去的位移
  roll: 0.9,                                              // 甩出时往左滚
  tumble: 0.6,                                            // 甩出时往镜头翻
  from: [-0.04, -0.42, 0.05] as [number, number, number], // 新葫芦从哪送上来
  seat: 0.006,                                            // 挂上时顶过头多少
  flare: 0.7,                                             // 点火时两翼张开
  flash: 2.6,                                             // 点火时火光过亮倍数
  pop: 0.1,                                               // 点火时枪口上扬
  swing: 0.22,                                            // 挂上后葫芦在绳上晃的幅度
} as const;
/**
 * 空仓（弹匣打空、新火还没点上）：身上的火光一直压在暗处，只剩一点余烬慢慢明灭，两翼微微垂拢——不看弹数也知道该换弹了。
 * 换弹的起势本来是「从亮暗下去」，空仓时已经是暗的，就从暗处接着走；挂上新葫芦点火（进度 0.78，弹数也是这一下加）照常涌亮。
 * 没有备弹、换不了弹时就一直是这副样子。
 * dim = 自发光压到原来的多少（自发光平时开到过曝，0.1 看着还是亮的，要压到接近没有），
 * char = 发光纹路的底色乘上的颜色（底色贴图里纹路本身画成亮橙色，不压的话自发光再暗纹路也还是亮的；压成暗红的余烬色），
 * ember / emberHz = 余烬明灭的幅度（占 char 的比例）和每秒次数，
 * droop = 两翼垂拢的角度（弧度），rate = 暗下去、垂下去的快慢（每秒趋近率；点火那一下是立刻放开的）
 */
export const ZHUQUE_EMPTY = {
  dim: 0.02, char: [0.3, 0.06, 0.035] as [number, number, number], ember: 0.4, emberHz: 0.9, droop: 0.09, rate: 7,
} as const;
/** 换弹进度过了这里算「新火点上了」（和 ZHUQUE_RELOAD 的点火节点、WeaponHandling 的加弹点是同一下） */
const ZHUQUE_IGNITE_AT = 0.78;
/**
 * 拔枪分镜（「火鸟醒来、展翅」）：开局、捡枪、切回这把枪时，枪从画面下面抬上来。
 * 切枪本身只有 0.35 秒（有旧枪时先收旧枪 0.14 秒、这把抬起 0.21 秒），抬完就能开火——这个时长是全部武器通用的，不动。
 * 醒来的动作从开始抬起那一刻自己计时（单位是秒，不是进度），抬到位后接着演完，不挡开火：中途开火，cut 秒内让给开火的扇翼。
 *   0–0.14     睡着：两翼收拢贴身、鸟喙低着、火纹是暗红的余烬（跟着枪抬上来）
 *   0.14–0.26  醒：鸟眼和火纹亮起来，冲到过亮；puffAt 鸟喙喷一小口火
 *   0.20–0.46  展翅：两翼猛地张到最大（0.30 到顶）再收，枪口跟着一扬
 *   0.46–0.75  收：两翼带两下余颤收回持枪位，火光落回平时
 * 收枪（切到另一把，这把往下沉）是反着来的：两翼跟着下沉收拢、火纹暗成余烬——睡回去。
 * 弹匣是空的时候照样醒、照样展翅，只是火点不起来（空仓的余烬压着），也不喷火。
 */
export const ZHUQUE_DRAW = {
  length: 0.75,
  tuck: 0.2,                                    // 睡着 / 收枪时两翼收拢（向内，弧度）
  dip: 0.14,                                    // 睡着时鸟喙低多少（弧度）
  wake: [0.14, 0.26] as [number, number],       // 醒：火纹从暗到亮
  flash: 2.2,                                   // 醒来时火光过亮倍数
  flashEnd: 0.5,                                // 过亮落回平时的时刻
  puffAt: 0.18,                                 // 鸟喙喷火
  flare: 0.85,                                  // 展翅张开的角度（弧度）
  spread: [0.2, 0.3, 0.46] as [number, number, number], // 展翅：起、到顶、收回
  pop: 0.1,                                     // 展翅时枪口上扬（弧度）
  cut: 0.1,                                     // 中途开火，这么多秒内让出去
} as const;

/**
 * 拔枪 dT 秒时的姿态分量（纯函数，dT 超出 length 全是 0）：
 * asleep 睡着的程度 0–1、flash 火光过亮的增量、flare 两翼张开的角度（含余颤）、pop 枪口上扬的角度
 */
export function zhuqueDrawPose(dT: number, out: { asleep: number; flash: number; flare: number; pop: number }): void {
  const D = ZHUQUE_DRAW;
  if (dT < 0 || dT >= D.length) { out.asleep = 0; out.flash = 0; out.flare = 0; out.pop = 0; return; }
  out.asleep = 1 - ramp(D.wake[0], D.wake[1], dT);
  out.flash = (D.flash - 1) * pulse(D.wake[0], D.wake[1], D.flashEnd, dT);
  // 余颤在收尾前衰减完（wobble 是指数衰减，末尾再压到 0，不留一下跳变）
  out.flare = D.flare * pulse(D.spread[0], D.spread[1], D.spread[2], dT)
    + 0.22 * D.flare * wobble(D.spread[2], dT, 6, 9) * (1 - ramp(D.length - 0.1, D.length, dT));
  out.pop = D.pop * pulse(D.spread[0] + 0.02, D.spread[1] + 0.02, 0.55, dT);
}

/**
 * 朱雀身上火光的亮度倍率（乘在各发光材质原来的自发光强度上）。
 * reloadP = 换弹进度 0–1（没在换弹传负数），empty = 空仓程度 0–1（{@link ZHUQUE_EMPTY}，已经做过缓动）。
 * 换弹：起势暗下去，挂上后涌到过亮再回落；空仓：压到几乎没有，换弹途中取两者里更暗的那个
 */
export function zhuqueFireGlow(reloadP: number, empty: number): number {
  const R = ZHUQUE_RELOAD;
  const reload = reloadP >= 0
    ? 1 - (1 - R.dim) * ramp(0.02, 0.14, reloadP) * (1 - ramp(0.77, 0.8, reloadP)) + (R.flash - 1) * pulse(ZHUQUE_IGNITE_AT, 0.81, 0.95, reloadP)
    : 1;
  if (empty <= 0) return reload;
  return reload + (Math.min(reload, ZHUQUE_EMPTY.dim) - reload) * Math.min(1, empty);
}

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
/** a → b 之间 0 → 1 的平滑过渡 */
const ramp = (a: number, b: number, p: number): number => { const t = clamp01((p - a) / (b - a)); return t * t * (3 - 2 * t); };
/** a → b 之间 0 → 1 的加速（甩出去） */
const rampIn = (a: number, b: number, p: number): number => { const t = clamp01((p - a) / (b - a)); return t * t; };
/** 0 → 1 → 0 的脉冲：a 起、peak 到顶、b 落回 */
const pulse = (a: number, peak: number, b: number, p: number): number => (p < peak ? ramp(a, peak, p) : 1 - ramp(peak, b, p));
/** 过冲到位（卡死那一下） */
const backOut = (t: number): number => { const u = clamp01(t) - 1, c = 1.9; return 1 + (c + 1) * u * u * u + c * u * u; };
/** 从 a 开始的衰减摆动（每单位进度 hz 个来回） */
const wobble = (a: number, p: number, hz: number, decay: number): number => (p < a ? 0 : Math.sin((p - a) * hz * Math.PI * 2) * Math.exp(-(p - a) * decay));

/** 换弹进度 p 时葫芦相对挂点的位移 / 转角与是否显示（p < 0 = 没在换弹） */
function zhuqueGourdPose(p: number, out: { pos: THREE.Vector3; rot: THREE.Vector3; visible: boolean }): void {
  const R = ZHUQUE_RELOAD;
  out.pos.set(0, 0, 0); out.rot.set(0, 0, 0); out.visible = true;
  if (p < 0) return;
  if (p < 0.4) {
    // 摘：往下一拽、底朝镜头（−x）歪、带一点拧；甩：加速往左下飞、往左滚
    const un = ramp(0.14, 0.24, p), t = rampIn(0.24, 0.4, p);
    out.pos.set(R.toss[0] * t, -R.pull * un + R.toss[1] * t, R.toss[2] * t);
    out.rot.set(R.tumble * t, -R.twist * un, -R.tip * un - R.roll * t);
  } else if (p < 0.55) {
    // 画面外：手从甩出去的地方挪到取新葫芦的地方（葫芦藏着，手跟着它的位置走）
    const t = ramp(0.4, 0.55, p);
    out.pos.set(R.toss[0] + (R.from[0] - R.toss[0]) * t, R.toss[1] + (R.from[1] - R.toss[1]) * t, R.toss[2] + (R.from[2] - R.toss[2]) * t);
    out.visible = false;
  } else if (p < 0.7) {
    // 送上来：减速停在挂点下面，还歪着、拧着
    const t = 1 - (1 - ramp(0.55, 0.7, p)) ** 2;
    out.pos.set(R.from[0] * (1 - t), -R.pull + (R.from[1] + R.pull) * (1 - t), R.from[2] * (1 - t));
    out.rot.set(0, -R.twist, -R.tip);
  } else if (p < 0.78) {
    // 挂上：往上一顶（顶过头再落回）、扶正、拧回
    const k = backOut((p - 0.7) / 0.08);
    out.pos.set(0, -R.pull * (1 - k) + R.seat * Math.max(0, k - 1) * 8, 0);
    out.rot.set(0, -R.twist * (1 - k), -R.tip * (1 - k));
  } else {
    const w = wobble(0.78, p, 7, 9);
    out.rot.set(0.35 * R.swing * w, 0, R.swing * w);
  }
}

/** 网址覆盖（只在模块读入时套一次，写进上面的活对象） */
function urlNumbers(key: string, min: number): number[] | null {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get(key) : null;
  const v = q?.split(',').map(Number);
  return v && v.length >= min && v.every((n) => Number.isFinite(n)) ? v : null;
}
{
  const v = urlNumbers('zqview', 4);
  if (v) Object.assign(ZHUQUE_VIEW, { scale: v[0], shift: [v[1], v[2], v[3]], yaw: v[4] ?? 0, pitch: v[5] ?? 0, roll: v[6] ?? 0, width: v[7] ?? 1 });
  const a = urlNumbers('zqaim', 4);
  if (a) Object.assign(ZHUQUE_AIM, { shift: [a[0], a[1], a[2]], yaw: a[3], pitch: a[4] ?? 0, roll: a[5] ?? 0 });
  const h = urlNumbers('zqhand', 3);
  if (h) ZHUQUE_HAND.splice(0, 3, h[0], h[1], h[2]);
}

function buildZhuque(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:flamer';
  const model = src.clone(true);
  root.add(model);
  const view = ZHUQUE_VIEW;
  model.scale.setScalar(view.scale);
  root.position.fromArray(view.shift);
  root.rotation.order = 'YXZ';
  root.rotation.set(view.pitch, view.yaw, view.roll);
  const owned: THREE.Material[] = [];
  toonize(model, owned);
  // 换弹时火光明暗按卡通材质的原始自发光强度乘（FlameJet 的材质后加进 owned，不在这里）
  const glowMats = owned.map((mat) => ({ mat: mat as THREE.MeshToonMaterial, base: (mat as THREE.MeshToonMaterial).emissiveIntensity, dim: glowDimOf(mat) }));
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const wingL = node('wing_l'), wingR = node('wing_r'), gourd = node('gourd');
  const gourdBase = gourd.position.clone(), gourdRot = gourd.rotation.clone();
  const gourdPose = { pos: new THREE.Vector3(), rot: new THREE.Vector3(), visible: true };
  let prevP = -1;
  const m = blankStyled(root, node('muzzle'));
  m.mag = gourd;
  // 口焰：每发火球从鸟喙迸一簇火舌（只有第一人称每帧驱动它；掉落模型上什么都不画）
  const cleanup: (() => void)[] = [];
  const jet = new FlameJet(root, m.muzzle, owned, cleanup);
  let lastSince = 99;
  m.leftHand = new THREE.Vector3().fromArray(ZHUQUE_HAND).multiplyScalar(view.scale);
  // 换弹时左手托着葫芦走：抓握点 = 平时左手的位置相对葫芦挂点的偏移（左手本来就托在葫芦下面），葫芦卸下、装回时手一直在它底下
  m.loadGrab = m.leftHand.clone().sub(gourd.position.clone().multiply(model.scale));
  // 这把枪没有枪栓：挂上葫芦后左手一直托着它，不去做「拉机柄」的收尾，结束时也不放那声咔哒
  m.loadStay = true;
  const restL = wingL.rotation.clone(), restR = wingR.rotation.clone();
  let open = 0;
  let empty = 0;
  // 拔枪 / 收枪（ZHUQUE_DRAW）：drawAt = 开始抬起的游戏时间，drawCut = 中途开火时已经演到第几秒（没开火 −1），
  // lastAnim = 上次被驱动的时间（隔了一阵 = 这把刚重新显示出来），lowering = 正在往下沉
  let drawAt = -1e9, drawCut = -1, prevD = 99, lastAnim = -1e9, prevLower = 0, lowering = false;
  const draw = { asleep: 0, flash: 0, flare: 0, pop: 0 };
  const anim: StyledAnim = (s, dt, time, sfx) => {
    model.scale.x = view.scale * view.width; // 横向微调（右手、左手都在中线上，不受影响）
    // 拔枪计时：这把刚重新显示出来而且还沉在下面，或者沉到了底 → 从头醒一遍
    const D = ZHUQUE_DRAW;
    if ((time - lastAnim > 0.1 && s.lowerT > 0.3) || s.lowerT >= 0.98) { drawAt = time; drawCut = -1; prevD = -1; }
    lastAnim = time;
    if (s.lowerT > prevLower + 1e-5) lowering = true;
    else if (s.lowerT < prevLower - 1e-5 || s.lowerT <= 0) lowering = false;
    prevLower = s.lowerT;
    const dT = time - drawAt;
    const fired = s.sinceShot < lastSince;
    if (fired && drawCut < 0 && dT < D.length) drawCut = dT;
    zhuqueDrawPose(dT, draw);
    const drawK = drawCut < 0 ? 1 : 1 - ramp(0, D.cut, dT - drawCut);
    // 睡着的程度：拔枪前段按分镜走，收枪时跟着下沉量走
    const lowE = clamp01(s.lowerT);
    const sleep = Math.max(draw.asleep * drawK, lowering ? lowE * lowE * (3 - 2 * lowE) : 0);
    // 开镜补偿（腰射摆位 → 开镜摆位，和 Viewmodel 一样按 smoothstep 过渡）
    const t = Math.min(1, Math.max(0, s.aimT)), k = t * t * (3 - 2 * t);
    const aim = ZHUQUE_AIM;
    // 换弹分镜（ZHUQUE_RELOAD）：p < 0 = 没在换弹
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const R = ZHUQUE_RELOAD;
    const rp = Math.max(0, p);
    const live = p >= 0 ? 1 : 0;
    // 枪：起势一沉，点火一扬再微微回落
    const pitchR = live * (-R.dip * pulse(0, 0.06, 0.16, rp) + R.pop * pulse(0.78, 0.83, 0.93, rp) - 0.3 * R.pop * pulse(0.9, 0.95, 1, rp));
    const liftR = live * (-0.012 * pulse(0, 0.06, 0.16, rp) + 0.014 * pulse(0.78, 0.83, 0.93, rp));
    // 拔枪：睡着时鸟喙低着，展翅时枪口一扬
    const pitchD = -D.dip * sleep + draw.pop * drawK;
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k + liftR, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k + pitchR + pitchD, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k);
    // 葫芦：摘、甩、取、挂、晃（Viewmodel 先按通用弹匣偏移摆过，这里整套覆盖；左手随后按它的位置摆）
    zhuqueGourdPose(p, gourdPose);
    gourd.position.copy(gourdBase).add(gourdPose.pos);
    gourd.rotation.set(gourdRot.x + gourdPose.rot.x, gourdRot.y + gourdPose.rot.y, gourdRot.z + gourdPose.rot.z);
    gourd.visible = gourdPose.visible;
    // 空仓：弹匣空着、新火还没点上。暗下去是缓的，点火那一下立刻放开（不然点火的过亮被它压住）
    const dry = (s.ammoFrac ?? 1) <= 0 && !(live && rp >= ZHUQUE_IGNITE_AT);
    empty = dry ? empty + (1 - empty) * (1 - Math.exp(-dt * ZHUQUE_EMPTY.rate)) : 0;
    // 火光：换弹时起势暗下去、挂上后涌到过亮再回落；空仓、睡着（拔枪前段 / 收枪）时压成余烬；拔枪醒来那一下冲到过亮
    const dark = Math.max(empty, sleep);
    const glow = zhuqueFireGlow(p, dark) * (1 + draw.flash * drawK);
    // 发光纹路的底色：空仓 / 睡着时染成暗红余烬，慢慢明灭
    const E = ZHUQUE_EMPTY;
    const ember = 1 + E.ember * Math.sin(time * Math.PI * 2 * E.emberHz);
    for (const g of glowMats) {
      g.mat.emissiveIntensity = g.base * glow;
      g.dim.value.setRGB(1 + (E.char[0] * ember - 1) * dark, 1 + (E.char[1] * ember - 1) * dark, 1 + (E.char[2] * ember - 1) * dark);
    }
    // 全自动武器的 s.firing 不置位（只有光束 / 机炮 / 蓄力才置），按「刚开过火」判断：每发火球后两翼扇开 0.15 秒再收拢
    const firing = s.firing || s.sinceShot < 0.15;
    const target = firing ? 1 : 0;
    open += (target - open) * (1 - Math.exp(-dt * (target > open ? ZHUQUE_WING.openRate : ZHUQUE_WING.closeRate)));
    const flutter = firing ? Math.sin(time * Math.PI * 2 * ZHUQUE_WING.flutterHz) * ZHUQUE_WING.flutter : 0;
    // 换弹：起势收拢贴身，点火时猛地一张再带两下余颤收回
    const wingReload = live * (-R.tuck * ramp(0.02, 0.12, rp) * (1 - ramp(0.76, 0.8, rp))
      + R.flare * pulse(0.78, 0.82, 0.94, rp) + 0.25 * R.flare * wobble(0.9, rp, 9, 14));
    // 空仓：两翼微微垂拢；换弹起势的收拢进来时让出去（两个都是往里收，不叠加）
    const droop = ZHUQUE_EMPTY.droop * empty * (1 - live * ramp(0.02, 0.12, rp));
    // 拔枪：睡着 / 收枪时收拢贴身，醒来猛地张到最大再带余颤收回
    const flare = draw.flare * drawK;
    const a = open * ZHUQUE_WING.open + flutter + wingReload - droop - D.tuck * sleep + flare;
    // 绕枪身长轴（z）向外翻：右翼 +、左翼 −；再绕横轴（x）微微上抬（展翅时抬得更明显）
    const lift = (open + 0.9 * Math.max(0, flare) / D.flare) * ZHUQUE_WING.lift;
    wingR.rotation.set(restR.x - lift, restR.y, restR.z + a);
    wingL.rotation.set(restL.x - lift, restL.y, restL.z - a);
    // 拔枪的声音节点：展翅破风的一下；火点得起来（弹匣不空）才有醒来那口火
    const awake = drawK > 0.5 && dT < D.length;
    if (awake && dT >= D.spread[0] && prevD < D.spread[0]) sfx?.('blade_swing', 0.2, 1.3);
    const puff = awake && empty < 0.5 && dT >= D.puffAt && prevD < D.puffAt;
    if (puff) sfx?.('skill_fire', 0.28, 1.4);
    prevD = dT;
    // 刚射出一发（sinceShot 归零）或换弹点火（进度跨过 0.8）：鸟喙口迸一簇火舌
    const ignite = (p >= 0.8 && prevP < 0.8) || puff;
    // 换弹的声音节点：摘葫芦（脱开绳结的一下）、甩出去、点火（挂上卡死那一声是加弹事件放的 reload_end）
    if (p >= 0.16 && prevP < 0.16) sfx?.('weapon_switch', 0.35, 0.8);
    if (p >= 0.27 && prevP < 0.27) sfx?.('blade_throw', 0.22, 1.35);
    if (p >= 0.8 && prevP < 0.8) sfx?.('skill_fire', 0.45, 1.15);
    prevP = p;
    jet.update(dt, fired || ignite);
    lastSince = s.sinceShot;
  };
  extras.set(root, { anim, mats: owned, cleanup });
  return m;
}

// ───────────────────────────── 特斯拉连弧铳（连珠雷铳 arcchain） ─────────────────────────────

/**
 * 第一人称里的大小与摆位（含义同 ZHUQUE_VIEW，叠在 WeaponDefs.viewOffset 上）。
 * 2026-12-01 用户在设计稿上标了两个握持处（前下方 D 形支架、后握把）：「视角要重点表现左手握持，枪的后部分握把靠在肩膀前的感觉」——
 * 所以整把枪拉近、靠右（后端的仪表鼓贴着镜头右侧），枪口偏向准星，再往左翻一点把左侧面和支架露出来。
 * 网址 ?tfview=scale,x,y,z,yaw,pitch,roll、?tfaim=x,y,z,yaw,pitch,roll 可以临时覆盖。
 */
export const TESLA_VIEW = { scale: 0.95, shift: [-0.085, 0.09, 0.0] as [number, number, number], yaw: 0.45, pitch: 0.03, roll: -0.05 };
/** 开镜：收到准星下方、偏航归零，退远一点别挡住半个屏幕（shift 叠在腰射摆位上，转角过渡到这里的值） */
export const TESLA_AIM = { shift: [-0.03, -0.03, -0.12] as [number, number, number], yaw: 0, pitch: 0.06, roll: -0.05 };
/**
 * 活动件（节点名见 art/pipeline/tripo_studio/build_thunderfork.py）：
 *   coil    铜线圈绕枪轴转：平时慢转，开火后猛转再落回（弧度 / 秒；rate = 趋近率）
 *   needle  后端面仪表的指针：跟弹匣余量摆（满 = 往右打到 full，空 = 往左倒到 empty，相对建模时的角度），开火时抖一下
 *   cell_*  三只电容：从前往后各管三分之一弹匣，打空的那只暗下去（dark = 暗到原来的多少）；正在放电的那只随开火闪
 * 换弹（进度 0–1，没有枪栓）：三只电容从后往前依次弹起（lift 米）、熄灭，再依次落回、带一下回弹、亮起；全部落座后线圈猛转一下
 */
export const TESLA_PARTS = {
  coilIdle: 1.4, coilFire: 30, coilRate: 6,
  needleFull: -0.75, needleEmpty: 1.25, needleKick: 0.22, needleRate: 9,
  cellDark: 0.2, cellFlash: 0.6,
  lift: 0.07, up: [0.08, 0.24] as [number, number], stagger: 0.07, down: [0.5, 0.64] as [number, number], spinAt: 0.8,
} as const;
/** 枪身上发光件（仪表盘、鼓上的光带、小灯）的亮度倍数：照朱雀的放大倍数整面仪表盘会亮成一片、看不见刻度和指针；电容用独享材质，不受它影响 */
export const TESLA_BODY_GLOW = 0.4;
/** 冷色的轮廓亮边（朱雀那圈暖边会把青色和灰染脏） */
const COLD_RIM: readonly [number, number, number] = [0.7, 0.92, 1];

{
  const v = urlNumbers('tfview', 4);
  if (v) Object.assign(TESLA_VIEW, { scale: v[0], shift: [v[1], v[2], v[3]], yaw: v[4] ?? 0, pitch: v[5] ?? 0, roll: v[6] ?? 0 });
  const a = urlNumbers('tfaim', 4);
  if (a) Object.assign(TESLA_AIM, { shift: [a[0], a[1], a[2]], yaw: a[3], pitch: a[4] ?? 0, roll: a[5] ?? 0 });
}

/** 把一个节点下所有网格的材质换成独享的一份（按件调明暗用），记进 owned */
function ownMaterial(node: THREE.Object3D, owned: THREE.Material[]): THREE.MeshToonMaterial | null {
  let made: THREE.MeshToonMaterial | null = null;
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!made) {
      const src = mesh.material as THREE.MeshToonMaterial;
      made = src.clone();
      made.onBeforeCompile = src.onBeforeCompile;
      made.customProgramCacheKey = src.customProgramCacheKey;
      made.userData = { ...src.userData };
      owned.push(made);
    }
    mesh.material = made;
  });
  return made;
}

function buildTesla(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:arcchain';
  const model = src.clone(true);
  root.add(model);
  const view = TESLA_VIEW;
  model.scale.setScalar(view.scale);
  root.position.fromArray(view.shift);
  root.rotation.order = 'YXZ';
  root.rotation.set(view.pitch, view.yaw, view.roll);
  const owned: THREE.Material[] = [];
  toonize(model, owned, COLD_RIM);
  const fullGlow = (owned[0] as THREE.MeshToonMaterial | undefined)?.emissiveIntensity ?? 1;
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const coil = node('coil'), needle = node('needle');
  // 三只电容从后往前：a、b、c。c 最先打空
  const cells = ['cell_a', 'cell_b', 'cell_c'].map((n) => {
    const obj = node(n);
    const mat = ownMaterial(obj, owned);
    return { obj, mat, base: fullGlow, y: obj.position.y };
  });
  // 电容已经各自换成独享材质；剩下共用的那份（枪身、线圈、指针）把发光压下来
  for (const mat of owned) if (!cells.some((c) => c.mat === mat)) (mat as THREE.MeshToonMaterial).emissiveIntensity = fullGlow * TESLA_BODY_GLOW;
  const needleRest = needle.rotation.z;
  const P = TESLA_PARTS;
  const m = blankStyled(root, node('muzzle'));
  // 左手托住前下方 D 形支架的下横杆（握点在横杆底面：左手的手掌在握点下面一点）
  m.leftHand = node('left_grip').position.clone().multiplyScalar(view.scale).add(new THREE.Vector3(0, -0.012, 0));
  m.loadStay = true; // 没有枪栓：左手换完电容直接回支架
  let spin: number = P.coilIdle, needleA = 0, kick = 0, lastSince = 99, prevP = -1;
  const anim: StyledAnim = (s, dt, _time, sfx) => {
    const t = Math.min(1, Math.max(0, s.aimT)), k = t * t * (3 - 2 * t);
    const aim = TESLA_AIM;
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k);
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p);
    const ammo = clamp01(s.ammoFrac ?? 1);
    // 线圈：开火 / 换弹收尾时猛转，再落回慢转
    if (fired || (p >= P.spinAt && prevP < P.spinAt)) spin = P.coilFire;
    spin += (P.coilIdle - spin) * (1 - Math.exp(-dt * P.coilRate));
    coil.rotation.z += spin * dt;
    // 指针：跟余弹走，开火时往空的一边抖一下
    if (fired) kick = P.needleKick;
    kick *= Math.exp(-dt * 14);
    const target = P.needleEmpty + (P.needleFull - P.needleEmpty) * ammo + kick;
    needleA += (target - needleA) * (1 - Math.exp(-dt * P.needleRate));
    needle.rotation.z = needleRest + needleA;
    // 电容：c、b、a 依次打空；换弹时弹起熄灭、落回亮起
    const flash = Math.max(0, 1 - s.sinceShot / 0.12);
    cells.forEach((c, i) => {
      const charge = clamp01(ammo * 3 - i);
      const active = charge > 0 && charge < 1 ? 1 : 0;
      let lit = P.cellDark + (1 - P.cellDark) * charge + P.cellFlash * flash * (active || (i === 0 && ammo > 0 && charge >= 1 && ammo * 3 <= 1 ? 1 : 0));
      let lift = 0;
      if (p >= 0) {
        const up = ramp(P.up[0] + i * P.stagger, P.up[1] + i * P.stagger, rp);
        const down = ramp(P.down[0] + i * P.stagger, P.down[1] + i * P.stagger, rp);
        lift = P.lift * (up - down) - 0.012 * wobble(P.down[1] + i * P.stagger, rp, 7, 16);
        // 弹起后是空罐，落座时才亮：亮度跟着「落下」的进度，落座那一下过亮
        lit = P.cellDark + (1 - P.cellDark) * Math.max(charge * (1 - up), down) + 0.8 * pulse(P.down[1] + i * P.stagger - 0.03, P.down[1] + i * P.stagger, P.down[1] + i * P.stagger + 0.12, rp);
      }
      c.obj.position.y = c.y + lift / Math.max(1e-3, view.scale);
      if (c.mat) {
        c.mat.emissiveIntensity = c.base * lit;
        c.mat.color.setScalar(Math.min(1, 0.12 + 0.88 * lit)); // 底色贴图本身是亮青色：只压自发光的话空罐还是亮的
      }
    });
    // 换弹的声音节点：三只电容弹起各一声、落座各一声（收尾那声由加弹事件放）
    if (p >= 0) {
      for (let i = 0; i < 3; i++) {
        const a = P.up[0] + i * P.stagger, b = P.down[1] + i * P.stagger;
        if (rp >= a && prevP < a) sfx?.('weapon_switch', 0.22, 1.5 + i * 0.12);
        if (rp >= b && prevP < b) sfx?.('shock_zap', 0.2, 1.1 + i * 0.15);
      }
    }
    prevP = p;
  };
  extras.set(root, { anim, mats: owned, cleanup: [] });
  return m;
}

// ───────────────────────────── 月轮法器（回雪环刃 glaive） ─────────────────────────────

/**
 * 第一人称里的大小与摆位（含义同 ZHUQUE_VIEW）。单手武器：只有右手，法器比长枪举得高、靠中间一点，
 * 像举着一把决斗手枪；枪口偏向准星、微微上扬，往左翻一点让浪头上的雪花和悬着的月轮都看得见。
 * 网址 ?mrview=scale,x,y,z,yaw,pitch,roll、?mraim=x,y,z,yaw,pitch,roll 可以临时覆盖。
 */
export const MOON_VIEW = { scale: 1.15, shift: [-0.09, 0.09, 0.03] as [number, number, number], yaw: 0.22, pitch: 0.12, roll: -0.1 };
export const MOON_AIM = { shift: [-0.04, 0.0, -0.06] as [number, number, number], yaw: 0, pitch: 0.04, roll: -0.04 };
/**
 * 活动件（节点名见 art/pipeline/tripo_studio/build_moonrack.py）：
 *   ring     月轮绕竖轴转：平时慢转，掷出 / 接住后猛转再落回（弧度 / 秒）；环刃掷出去时架上是空的（ViewmodelState.bladeOut），
 *            接住飞回的那枚时从 catchScale 倍弹回原大小（catchTime 秒内）
 *   crystal  冰晶在环心上下浮（bob 米、bobHz 次 / 秒），自己慢慢反着转；月轮不在时它暗下去
 * 换弹（进度 0–1，单手）：手往下一沉，法器在手里转一圈枪花（twirl 段，绕握把顶端的横轴整圈，手臂不跟着翻），冰晶在 formAt 凝出新月轮（从 0 弹到过冲再回落）
 */
export const MOON_PARTS = {
  spinIdle: 2.4, spinFire: 34, spinRate: 4,
  tilt: 0.42,   // 月轮朝玩家倾的角度（弧度）：水平悬着时玩家正好看到环的侧棱，倾过来才看得见环面和环孔
  tint: 0.86,   // 本体底色乘的系数：白玉和银在卡通光照 + 亮边下容易过曝
  catchScale: 1.35, catchTime: 0.22,
  bob: 0.006, bobHz: 0.9, crystalSpin: -0.9, crystalDim: 0.35,
  dip: 0.05, twirl: [0.12, 0.62] as [number, number], formAt: 0.68, formTime: 0.14,
} as const;
/** 月光色的轮廓亮边 */
const MOON_RIM: readonly [number, number, number] = [0.72, 0.86, 1];

{
  const v = urlNumbers('mrview', 4);
  if (v) Object.assign(MOON_VIEW, { scale: v[0], shift: [v[1], v[2], v[3]], yaw: v[4] ?? 0, pitch: v[5] ?? 0, roll: v[6] ?? 0 });
  const a = urlNumbers('mraim', 4);
  if (a) Object.assign(MOON_AIM, { shift: [a[0], a[1], a[2]], yaw: a[3], pitch: a[4] ?? 0, roll: a[5] ?? 0 });
}

function buildMoon(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:glaive';
  const model = src.clone(true);
  root.add(model);
  const view = MOON_VIEW;
  model.scale.setScalar(view.scale);
  root.position.fromArray(view.shift);
  root.rotation.order = 'YXZ';
  root.rotation.set(view.pitch, view.yaw, view.roll);
  const owned: THREE.Material[] = [];
  toonize(model, owned, MOON_RIM);
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const ring = node('ring'), crystal = node('crystal');
  node('ring_pivot').rotation.x = MOON_PARTS.tilt;
  for (const mat of owned) (mat as THREE.MeshToonMaterial).color.multiplyScalar(MOON_PARTS.tint);
  const crystalMat = ownMaterial(crystal, owned);
  const crystalBase = crystalMat?.emissiveIntensity ?? 1;
  const crystalY = crystal.position.y;
  const P = MOON_PARTS;
  const m = blankStyled(root, node('muzzle'));
  m.loadStay = true; // 单手、没有枪栓：没有左手的收尾动作
  let spin: number = P.spinIdle, lastSince = 99, prevP = -1, shown = 1;
  const anim: StyledAnim = (s, dt, time, sfx) => {
    const t = Math.min(1, Math.max(0, s.aimT)), k = t * t * (3 - 2 * t);
    const aim = MOON_AIM;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p);
    const live = p >= 0 ? 1 : 0;
    // 换弹：一沉，枪口朝上甩一整圈，落回
    const tw = ramp(P.twirl[0], P.twirl[1], rp);
    const twirl = live * tw * Math.PI * 2;
    const dip = live * P.dip * pulse(0, P.twirl[0] + 0.06, P.twirl[1] + 0.1, rp);
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k - dip, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k);
    // 只转法器（绕握把顶端 = 手心），手臂挂在 root 上不跟着翻：像在手里转了一圈枪花
    model.rotation.x = twirl;
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    const caught = (s.sinceCatch ?? 99) < P.catchTime;
    if (fired || caught) spin = P.spinFire;
    spin += (P.spinIdle - spin) * (1 - Math.exp(-dt * P.spinRate));
    ring.rotation.y += spin * dt;
    // 月轮在不在架上：掷出去了 / 弹匣空了就不在；换弹时在 formAt 凝出新的
    const formed = live ? rp >= P.formAt : true;
    const present = live ? formed : !s.bladeOut;
    shown += ((present ? 1 : 0) - shown) * (1 - Math.exp(-dt * 22));
    const form = live && formed ? backOut((rp - P.formAt) / P.formTime) : 1;
    const pop = caught ? 1 + (P.catchScale - 1) * (1 - (s.sinceCatch ?? 0) / P.catchTime) : 1;
    ring.visible = shown > 0.02;
    ring.scale.setScalar(Math.max(1e-3, shown * form * pop));
    // 冰晶：上下浮、慢慢反转；月轮不在时暗下去
    crystal.position.y = crystalY + Math.sin(time * Math.PI * 2 * P.bobHz) * P.bob / Math.max(1e-3, view.scale);
    crystal.rotation.y += P.crystalSpin * dt;
    if (crystalMat) crystalMat.emissiveIntensity = crystalBase * (P.crystalDim + (1 - P.crystalDim) * shown + (caught ? 0.8 : 0));
    // 换弹的声音节点：甩起来的破风、凝出月轮的一声
    if (p >= P.twirl[0] && prevP < P.twirl[0]) sfx?.('blade_swing', 0.25, 1.2);
    if (p >= P.formAt && prevP < P.formAt) sfx?.('blade_recall', 0.3, 1.5);
    prevP = p;
  };
  extras.set(root, { anim, mats: owned, cleanup: [] });
  return m;
}

// ───────────────────────────── 朱雀火鸟（朱雀吐息的弹体） ─────────────────────────────

/** Tripo 建模的火鸟（art/pipeline/tripo_studio/build_zhuque_firebird.py：鸟喙 +Z、背 +Y、翼展 ±1） */
const FIREBIRD_URL = 'assets/weapons/SM_Projectile_ZhuqueBird.glb';
let fireBirdLoading = false;

/** 读火鸟模型，交给投射物外观（combat/ProjectileVisuals 不能自己 import 加载器）；读不到时火鸟用卡通火球兜底 */
function loadFireBird(): void {
  if (fireBirdLoading) return;
  fireBirdLoading = true;
  new GLTFLoader().loadAsync(FIREBIRD_URL).then((gltf) => {
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const mesh = meshes[0];
    if (!mesh) return;
    gltf.scene.updateMatrixWorld(true);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld); // 节点变换烤进几何体
    setFireBirdModel(geometry, (mesh.material as THREE.MeshStandardMaterial).map ?? null);
  }).catch((err: unknown) => {
    fireBirdLoading = false;
    console.warn('[styled] 火鸟模型读取失败，弹体先用卡通火球', err);
  });
}

const SPECS: Record<string, StyledSpec> = {
  flamer: { url: 'assets/weapons/SM_Weapon_ZhuqueRifle.glb', build: buildZhuque, preload: loadFireBird },
  arcchain: { url: 'assets/weapons/SM_Weapon_ThunderFork.glb', build: buildTesla },
  glaive: { url: 'assets/weapons/SM_Weapon_MoonRack.glb', build: buildMoon },
};

/** 这把枪有新画风模型（不管读没读完） */
export function hasStyledModel(defId: string): boolean {
  return defId in SPECS;
}

function startLoad(defId: string): Promise<void> | null {
  const spec = SPECS[defId];
  spec?.preload?.();
  if (!spec || loaded.has(defId)) return null;
  let p = loading.get(defId);
  if (!p) {
    p = new GLTFLoader().loadAsync(spec.url).then((gltf) => {
      loaded.set(defId, gltf.scene);
    }).catch((err: unknown) => {
      console.warn(`[styled] ${defId} 模型读取失败，继续用程序化枪模`, err);
    }).finally(() => loading.delete(defId));
    loading.set(defId, p);
  }
  return p;
}

/** 正在读（或刚开始读）的 Promise；已读完 / 没有新画风模型时为 null */
export function styledPending(defId: string): Promise<void> | null {
  return startLoad(defId);
}

/** 新画风模型（读完了才有；没读完时顺便开始读并返回 null，调用方先用程序化枪模） */
export function styledGunModel(defId: string, rarity: Rarity, element: Element): GunModel | null {
  const scene = loaded.get(defId);
  if (!scene) {
    startLoad(defId);
    return null;
  }
  return SPECS[defId].build(scene, rarity, element);
}
