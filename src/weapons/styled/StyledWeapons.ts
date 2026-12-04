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
import { TESLA_ARC, TESLA_LAYOUT, TeslaArc } from './TeslaArc';
import { setFireBirdModel, setGlaiveModel } from '../../combat/ProjectileVisuals';

interface StyledSpec {
  url: string;
  build: (scene: THREE.Group, rarity: Rarity, element: Element) => GunModel;
  /** 和枪模一起开始读的附属资源（例如朱雀吐息的火鸟弹体） */
  preload?: () => void;
  /** 枪模读完后调一次（例如把月轮法器架上的月轮交给投射物外观当弹体） */
  onLoaded?: (scene: THREE.Group) => void;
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

/**
 * 发光遮罩盖住的地方，底色再乘上这个颜色（材质 userData.maskDim，白 = 原样）。给遮罩把发光件整片盖住的枪用
 * （特斯拉的仪表盘 / 光带、月轮法器的符纹：底色贴图里它们本身就是亮青、亮蓝，只调暗自发光的话「没电」时还是亮的）。
 * 朱雀的遮罩只盖住火纹最亮的芯，所以它走上面按色相选的那一路
 */
function maskDimOf(m: THREE.Material): { value: THREE.Color } {
  return (m.userData.maskDim ??= { value: new THREE.Color(1, 1, 1) }) as { value: THREE.Color };
}

function addVolume(m: THREE.MeshToonMaterial, rimColor: readonly [number, number, number] = STYLED_VOLUME.rimColor): void {
  const V = STYLED_VOLUME;
  const glowDim = glowDimOf(m);
  const maskDim = maskDimOf(m);
  m.userData.styRim = rimColor;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStyGlowDim = glowDim;
    shader.uniforms.uStyMaskDim = maskDim;
    shader.uniforms.uStyAmbient = { value: V.ambient };
    shader.uniforms.uStyUnder = { value: V.under };
    shader.uniforms.uStyRim = { value: new THREE.Color(rimColor[0], rimColor[1], rimColor[2]).multiplyScalar(V.rim) };
    shader.uniforms.uStyKey = { value: V.key };
    shader.uniforms.uStyKeyDir = { value: new THREE.Vector3(V.keyDir[0], V.keyDir[1], V.keyDir[2]).normalize() };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uStyAmbient;\nuniform float uStyUnder;\nuniform vec3 uStyRim;\nuniform float uStyKey;\nuniform vec3 uStyKeyDir;\nuniform vec3 uStyGlowDim;\nuniform vec3 uStyMaskDim;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef USE_EMISSIVEMAP
          diffuseColor.rgb *= mix(vec3(1.0), uStyMaskDim, clamp(max(emissiveColor.r, max(emissiveColor.g, emissiveColor.b)), 0.0, 1.0));
        #endif`)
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
 *
 * 2026-12-04 用户试玩：「你这把枪都把准星挡住了！」——我定的那组（0.95 倍、偏航 0.45）枪口正好盖在准星上（把枪的顶点投到屏幕上量：
 * 离准星 0.1% 屏高），当时只凭截图估「枪口在准星下面」。下面是用户自己在调参页（gun-tune.html）里定的值：枪缩到 0.61 倍、拉近、
 * 偏航收到 0.253，离准星 16.7% 屏高。以后改这组数先量准星周围留没留空（腰射 ≥ 8% 屏高）。
 */
export const TESLA_VIEW = { scale: 0.61, shift: [-0.03, 0.115, 0.13] as [number, number, number], yaw: 0.253, pitch: 0.03, roll: -0.079 };
/**
 * 开镜（shift 叠在腰射摆位上，转角过渡到这里的值）。武器定义里的开镜位置（aimOffset）是给细长的程序化枪模定的——
 * 把瞄具抬到屏幕正中；这把枪 30 厘米宽、后端是一整面仪表鼓，照搬过去整只鼓正好糊在准星上（2026-12-02 实机核对时才发现）。
 * 所以开镜不往中间抬：shift 先把定义里的那段位移抵掉，再摆到比腰射更靠近准星、离镜头更近的位置；放大靠视野收窄（aimFov）。
 * 2026-12-04：12-02 定的那组也压着准星（离中心 0.2% 屏高），这组是配用户的新腰射重定的——枪口在准星右下，
 * 比腰射近 5 厘米、往中间靠 9 厘米，离准星 7% 屏高（开镜至少留 6%）。位移是叠在腰射上的，腰射的 shift 改了这里要跟着重定
 */
export const TESLA_AIM = { shift: [0.15, -0.165, -0.13] as [number, number, number], yaw: 0.253, pitch: 0.03, roll: -0.06 };
/**
 * 两只手怎么对到枪上（2026-12-04 用户：「再把手正确的拿枪补上就好」）。手臂是攥拳 / 托掌的静态网格，尺寸不跟着枪缩放，
 * 所以落点按「枪模上的位置 × 整枪缩放 + 手自己的尺寸」算（枪模上的位置在 TESLA_LAYOUT 的 grip / bracket），调参页改「大小」手也跟着对：
 *   右手  握把比拳心粗（0.61 倍时中段还有 5.8 厘米宽，拳心只有 4 厘米上下），照握把中线摆手指全埋在握把里，
 *         玩家看到的左侧只剩一根光握把。所以按握把的左侧面摆：手往左挪到指尖露出左侧面 fingers 米
 *         （fingerTip = 攥着的手指在手臂节点坐标里伸到的 x），drop / palmZ = 手臂节点相对握把顶端再低、再靠后多少
 *   左手  掌心向上的托手，托住前下方 D 形支架的下横杆：手臂节点比横杆底面高 rest 米（横杆落进掌心、指头搭在两边），
 *         比横杆前端靠后 ahead 米（指头兜住支架的前下角）
 */
export const TESLA_HANDS = { fingers: 0.019, fingerTip: -0.01, drop: -0.012, palmZ: -0.007, rest: 0.025, ahead: 0.013 } as const;
/**
 * 活动件（节点名见 art/pipeline/tripo_studio/build_thunderfork.py）：
 *   coil    铜线圈绕枪轴转：平时慢转，开火后猛转再落回（弧度 / 秒；rate = 趋近率）；没电时（换弹中、空仓、还没上电）慢慢停下
 *   needle  后端面仪表的指针：跟弹匣余量摆（满 = 往右打到 full，空 = 往左倒到 empty，相对建模时的角度），开火时抖一下
 *   cell_*  三只电容：从前往后各管三分之一弹匣，打空的那只暗下去（dark = 暗到原来的多少）；正在放电的那只随开火闪
 * 枪身上的电弧（导轨间的天梯、开火的放电、上电、落座的火花）在 ./TeslaArc.ts
 */
export const TESLA_PARTS = {
  coilIdle: 1.4, coilFire: 30, coilRate: 6,
  needleFull: -0.75, needleEmpty: 1.25, needleKick: 0.22, needleRate: 9,
  // dark 压得很低：电容的自发光开得高，0.2 倍截图里看着还是一只亮着的青罐，分不出打空没有
  cellDark: 0.07, cellFlash: 0.6,
} as const;
/**
 * 换弹分镜（2026-12-02 细抠；第一版是左手伸上去压在电容上不动、电容自己弹起落回，手和电容没有因果）。
 * 这把枪的「弹匣」是顶上三只电容，没有枪栓，所以换弹 = 泄压 → 捶回去 → 上电，每一下都是手和零件碰出来的：
 *   0.05–0.17  泄压：三只电容从最前面那只（最先打空的）起依次「砰」地弹起（lift）、熄灭，指针倒向空、线圈慢慢停转；
 *              左手同时离开前下方的支架往枪背上伸（Viewmodel 的 0–0.14）
 *   0.20–0.58  捶回去：左手握拳，从最靠后那只起一拳一只往前捶（slam 是拳头把电容捶到底的时刻）：抬手蓄势（windup）→ 砸下（strike，
 *              前 contact 的行程是拳头落到弹起的电容顶上，之后带着它一起下去）→ 到底时电容多陷一点再弹回（sink）、座圈迸电火花、
 *              枪口被捶得一沉（dip / drop）→ 拳头弹起来挪到下一只上方（rebound）
 *   0.62–0.78  左手从枪左侧绕回支架（back；往左让出 swing 米，不从枪身里穿过去）
 *   0.78       上电（powerAt，和加弹是同一下）：三只电容从后往前间隔 powerStep 冲亮（flash），线圈猛转、指针甩到满、
 *              枪身上一阵电弧乱窜、枪口一扬（kickUp）
 * 时间点是换弹进度（0–1，总长 WeaponDefs.reloadTime 1.9 秒）；电容的行程（lift / sink）是枪模坐标（米，缩放前，跟着枪缩放）。
 * 左手怎么跟：枪模里放一个空节点当「弹匣」（GunModel.mag），Viewmodel 换弹时把左手摆在它的位置上，这里每帧按分镜挪它。
 * hover = 拳心悬在弹起的电容顶上多高，raise = 蓄势再抬多高，palm = 拳心到拳底的距离（拳底碰电容顶），swing = 回支架时往左让出多少——
 * 这四个是手的尺寸和动作幅度，单位是真实的米，不跟着枪缩放（整枪缩到 0.61 倍后拳头还是那么大）
 */
export const TESLA_RELOAD = {
  pop: [0.05, 0.085, 0.12] as [number, number, number], popTime: 0.05, lift: 0.06,
  slam: [0.3, 0.44, 0.58] as [number, number, number], windup: 0.07, strike: 0.032, contact: 0.45, rebound: 0.04,
  hover: 0.028, raise: 0.048, palm: 0.033, sink: 0.007,
  dip: 0.05, drop: 0.012,
  back: [0.62, 0.78] as [number, number], swing: 0.066,
  powerAt: 0.78, powerStep: 0.022, flash: 1.5, kickUp: 0.07,
} as const;
/**
 * 空仓（弹匣打空、还没上电）：三只电容全暗、线圈停转、指针倒在空的一头发抖（tremble 弧度、trembleHz），
 * 枪身上的发光件压到 glow 倍并且一明一灭地闪（flicker 幅度、flickerHz）——不看弹数也知道没电了。rate = 暗下去的快慢
 */
export const TESLA_EMPTY = { glow: 0.16, flicker: 0.5, flickerHz: 2.2, tremble: 0.05, trembleHz: 11, rate: 7 } as const;
/**
 * 拔枪分镜（「上电自检」；开局、捡枪、切回这把枪时，枪从画面下面抬上来。切枪时长是全部武器通用的，这里只管抬起后身上怎么亮）。
 * 从开始抬起那一刻自己计时（秒）：
 *   0–0.10     没电：电容、仪表全黑，线圈不转，指针倒在空的一头
 *   cells      三只电容从后往前依次亮起（只亮有电的），每只一声轻响
 *   needle     指针从空甩过头再落到余量上
 *   surgeAt    上电：线圈猛转、枪身上电弧一窜、枪口微微一扬（pop）
 * 收枪（切到另一把，这把往下沉）是反着来的：跟着下沉整把暗下去。中途开火，cut 秒内让出去。弹匣空着时不亮也不窜（空仓的样子）
 */
export const TESLA_DRAW = {
  length: 0.6, cells: [0.1, 0.17, 0.24] as [number, number, number], needle: [0.1, 0.34] as [number, number],
  surgeAt: 0.3, pop: 0.05, cut: 0.1,
} as const;
/** 枪身上发光件（仪表盘、鼓上的光带、小灯）的亮度倍数：照朱雀的放大倍数整面仪表盘会亮成一片、看不见刻度和指针；电容用独享材质，不受它影响 */
export const TESLA_BODY_GLOW = 0.4;
/** 没电时仪表盘、光带这些发光件的底色压成的颜色（暗青灰；乘在底色贴图上） */
const TESLA_OFF: readonly [number, number, number] = [0.2, 0.27, 0.3];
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
      // 着色器里的调色量（glowDim / maskDim）要自己的一份：照原样拷回调的话，它闭包里拿的还是原材质的那几个
      made.userData = {};
      addVolume(made, src.userData.styRim as readonly [number, number, number] | undefined);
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
  const bodyMats = owned.filter((mat) => !cells.some((c) => c.mat === mat)) as THREE.MeshToonMaterial[];
  const bodyDim = bodyMats.map((mat) => maskDimOf(mat));
  const needleRest = needle.rotation.z;
  const P = TESLA_PARTS;
  const m = blankStyled(root, node('muzzle'));
  // 两只手（TESLA_HANDS）：右手握住握把、手指露在左侧面；左手托住前下方 D 形支架的下横杆
  const HN = TESLA_HANDS, sc = view.scale;
  m.rightHand = new THREE.Vector3(TESLA_LAYOUT.grip.left * sc - HN.fingers - HN.fingerTip, HN.drop, TESLA_LAYOUT.grip.z * sc + HN.palmZ);
  m.leftHand = new THREE.Vector3(node('left_grip').position.x * sc, TESLA_LAYOUT.bracket.bottom * sc + HN.rest, TESLA_LAYOUT.bracket.front * sc + HN.ahead);
  /** 左手的握点换到枪模坐标（换弹捶完电容回到这里） */
  const grip = m.leftHand.clone().divideScalar(sc);
  m.loadStay = true; // 没有枪栓：左手捶完电容直接回支架
  // 换弹时左手跟着走的空节点（TESLA_RELOAD）：Viewmodel 把它当弹匣，左手摆在它的位置上（抓握偏移为零）
  const hand = new THREE.Object3D();
  hand.name = 'reload_hand';
  model.add(hand);
  m.mag = hand;
  m.loadGrab = new THREE.Vector3();
  const cellTop = TESLA_LAYOUT.cellTop;
  const cleanup: (() => void)[] = [];
  const arc = new TeslaArc(model, m.muzzle, cells.map((c) => c.obj.position.z), owned, cleanup);
  const pose = { lift: [0, 0, 0], jolt: 0 };
  const handAt = new THREE.Vector3();
  const c0x = cells[0].obj.position.x;
  let spin: number = P.coilIdle, needleA = 0, kick = 0, lastSince = 99, prevP = -1, dead = 0;
  // 拔枪 / 收枪（TESLA_DRAW）：记法同朱雀
  let drawAt = -1e9, drawCut = -1, prevD = 99, lastAnim = -1e9, prevLower = 0, lowering = false;
  const anim: StyledAnim = (s, dt, time, sfx) => {
    const R = TESLA_RELOAD, D = TESLA_DRAW, E = TESLA_EMPTY;
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p);
    const live = p >= 0;
    const ammo = clamp01(s.ammoFrac ?? 1);
    // 拔枪计时：这把刚重新显示出来而且还沉在下面，或者沉到了底 → 从头上一遍电
    if ((time - lastAnim > 0.1 && s.lowerT > 0.3) || s.lowerT >= 0.98) { drawAt = time; drawCut = -1; prevD = -1; }
    lastAnim = time;
    if (s.lowerT > prevLower + 1e-5) lowering = true;
    else if (s.lowerT < prevLower - 1e-5 || s.lowerT <= 0) lowering = false;
    prevLower = s.lowerT;
    const dT = time - drawAt;
    const drawing = dT < D.length;
    if (fired && drawCut < 0 && drawing) drawCut = dT;
    const drawK = !drawing ? 0 : drawCut < 0 ? 1 : 1 - ramp(0, D.cut, dT - drawCut);
    const lowE = clamp01(s.lowerT), sunk = lowering ? lowE * lowE * (3 - 2 * lowE) : 0;
    // 换弹里「没电」的那一段：第一只电容弹起到上电之间
    const vented = live && rp >= R.pop[0] && rp < R.powerAt;
    // 空仓：弹匣空着、新电还没上。暗下去是缓的，上电那一下立刻放开
    const dry = ammo <= 0 && !(live && rp >= R.powerAt);
    dead = dry ? dead + (1 - dead) * (1 - Math.exp(-dt * E.rate)) : 0;

    // ── 枪身姿态：开镜补偿 + 换弹时被捶的那几下 + 上电 / 拔枪的一扬 ──
    const t = Math.min(1, Math.max(0, s.aimT)), k = t * t * (3 - 2 * t);
    const aim = TESLA_AIM;
    teslaReloadPose(p, pose);
    const power = live ? pulse(R.powerAt, R.powerAt + 0.04, R.powerAt + 0.16, rp) : 0;
    const wake = drawK * pulse(D.surgeAt, D.surgeAt + 0.06, D.surgeAt + 0.22, dT);
    const pitchR = -R.dip * pose.jolt + R.kickUp * power + D.pop * wake;
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k - R.drop * pose.jolt, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k + pitchR, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k);

    // ── 左手跟着走的点 ──
    teslaHandPath(p, cells, cellTop, grip, handAt, 1 / view.scale);
    hand.position.copy(handAt);

    // ── 线圈：开火 / 上电时猛转，再落回慢转；没电时停下 ──
    const surged = (live && rp >= R.powerAt && prevP < R.powerAt) || (drawK > 0.5 && dT >= D.surgeAt && prevD < D.surgeAt && ammo > 0);
    if (fired || surged) spin = P.coilFire * (fired ? 1 : 0.8);
    const asleep = drawK * (1 - ramp(D.surgeAt - 0.04, D.surgeAt, dT));
    const unpowered = vented || dead > 0.5 || asleep > 0.5 || sunk > 0.5;
    spin += ((unpowered ? 0 : P.coilIdle) - spin) * (1 - Math.exp(-dt * (unpowered ? 3 : P.coilRate)));
    coil.rotation.z += spin * dt;

    // ── 指针：跟余弹走，开火时往空的一边抖一下；换弹泄压后倒向空，上电 / 拔枪时甩过头再落回；空仓时发抖 ──
    if (fired) kick = P.needleKick;
    if (surged) kick = -1.6 * P.needleKick;
    kick *= Math.exp(-dt * 14);
    const shownAmmo = vented ? 0 : ammo * (1 - drawK * (1 - ramp(D.needle[0], D.needle[1], dT))) * (1 - sunk);
    const tremble = dead * E.tremble * Math.sin(time * Math.PI * 2 * E.trembleHz) * (0.6 + 0.4 * Math.sin(time * 5.3));
    const target = P.needleEmpty + (P.needleFull - P.needleEmpty) * shownAmmo + kick;
    needleA += (target - needleA) * (1 - Math.exp(-dt * P.needleRate));
    needle.rotation.z = needleRest + needleA + tremble;

    // ── 电容：最前面那只先打空；开火时正在放电的那只闪；换弹时弹起熄灭、捶回座上亮一下、上电才充满 ──
    const flash = Math.max(0, 1 - s.sinceShot / 0.12);
    // 正在放电的那只：弹匣三等分，这一发是从哪一等分里出的（打完这一发正好清空一只时，算刚清空的那只）
    const active = Math.min(2, Math.max(0, Math.ceil(ammo * 3 + 1e-3) - 1));
    cells.forEach((c, i) => {
      const charge = clamp01(ammo * 3 - i);
      let lit = P.cellDark + (1 - P.cellDark) * charge + (i === active && (ammo > 0 || flash > 0.6) ? P.cellFlash * flash : 0);
      if (live) {
        const popAt = R.pop[2 - i], onAt = R.powerAt + i * R.powerStep;
        if (rp >= onAt) lit += R.flash * pulse(onAt, onAt + 0.02, onAt + 0.14, rp);
        else if (rp >= R.slam[i]) lit = 0.32 + 0.9 * Math.exp(-(rp - R.slam[i]) * 22); // 落座：迸一下火花，留一点待机的微光
        else if (rp >= popAt) lit = P.cellDark * 0.5 + 0.9 * Math.exp(-(rp - popAt) * 40); // 泄压：闪一下就灭
      }
      // 拔枪：到自己的时刻才亮（亮的那一下过冲）；收枪 / 空仓：整只压暗
      const on = drawK > 0 ? 1 - drawK * (1 - ramp(D.cells[i], D.cells[i] + 0.04, dT)) : 1;
      lit = lit * on * (1 - 0.85 * sunk) + (drawK > 0 && charge > 0 ? 0.7 * drawK * pulse(D.cells[i], D.cells[i] + 0.03, D.cells[i] + 0.14, dT) : 0);
      c.obj.position.y = c.y + pose.lift[i];
      if (c.mat) {
        c.mat.emissiveIntensity = c.base * lit;
        c.mat.color.setScalar(Math.min(1, 0.12 + 0.88 * lit)); // 底色贴图本身是亮青色：只压自发光的话空罐还是亮的
      }
    });

    // ── 枪身上的发光件（仪表盘、鼓上的光带、小灯）：泄压后暗一半，上电冲亮；空仓压暗、一明一灭；没上电 / 收枪时几乎全黑 ──
    const flick = 1 + E.flicker * Math.sin(time * Math.PI * 2 * E.flickerHz) * (Math.sin(time * 13.7) > -0.3 ? 1 : 0.2);
    let glow = vented ? 0.45 : 1;
    glow += (E.glow * flick - glow) * dead;
    glow *= (1 - 0.9 * asleep) * (1 - 0.85 * sunk);
    glow += 0.9 * power + 0.6 * wake;
    for (const mat of bodyMats) mat.emissiveIntensity = fullGlow * TESLA_BODY_GLOW * glow;
    // 底色贴图里仪表盘和光带本身是亮青色：没电时连底色一起压成暗青灰（按平方走：半亮时底色已经明显暗下来）
    const lit = clamp01(glow) ** 2;
    for (const d of bodyDim) d.value.setRGB(TESLA_OFF[0] + (1 - TESLA_OFF[0]) * lit, TESLA_OFF[1] + (1 - TESLA_OFF[1]) * lit, TESLA_OFF[2] + (1 - TESLA_OFF[2]) * lit);

    // ── 电弧 ──
    if (fired) arc.fire(active);
    if (surged) arc.surge();
    if (live) for (let i = 0; i < 3; i++) if (rp >= R.slam[i] && prevP < R.slam[i]) arc.spark(c0x, cells[i].y, cells[i].obj.position.z);
    const hasPower = !live && ammo > 0 && asleep < 0.5 && sunk < 0.3;
    arc.update(dt, hasPower, Math.max(0, 1 - (s.sinceShot - TESLA_ARC.fireTime) / 0.3));

    // ── 声音节点（换弹开始、加弹那两声由武器系统放）──
    if (live) {
      for (let i = 0; i < 3; i++) {
        // 泄压：最前面那只先弹，一声比一声低；捶回去：一声闷的咔 + 一小声电响，一声比一声高
        if (rp >= R.pop[i] && prevP < R.pop[i]) sfx?.('weapon_switch', 0.24, 1.7 - i * 0.12);
        if (rp >= R.slam[i] && prevP < R.slam[i]) { sfx?.('reload_end', 0.42, 0.8 + i * 0.07); sfx?.('shock_zap', 0.16, 1.2 + i * 0.15); }
      }
      if (rp >= R.powerAt && prevP < R.powerAt) sfx?.('skill_shock', 0.3, 1.25);
    }
    if (drawK > 0.5 && ammo > 0) {
      for (let i = 0; i < 3; i++) if (clamp01(ammo * 3 - i) > 0 && dT >= D.cells[i] && prevD < D.cells[i]) sfx?.('shock_zap', 0.1, 1.5 + i * 0.2);
      if (dT >= D.surgeAt && prevD < D.surgeAt) sfx?.('shock_zap', 0.26, 0.9);
    }
    prevD = dT;
    prevP = p;
  };
  extras.set(root, { anim, mats: owned, cleanup });
  return m;
}

/** 换弹进度 p 时三只电容各弹起多高（枪模坐标）和枪身被捶的程度 jolt（0–1，每捶一下冲到 1 再衰减）；p < 0 = 没在换弹 */
export function teslaReloadPose(p: number, out: { lift: number[]; jolt: number }): void {
  const R = TESLA_RELOAD;
  out.jolt = 0;
  for (let i = 0; i < 3; i++) {
    const popAt = R.pop[2 - i], hitAt = R.slam[i], from = hitAt - R.strike * (1 - R.contact);
    if (p < popAt) out.lift[i] = 0;
    else if (p < from) out.lift[i] = R.lift * backOut((p - popAt) / R.popTime);
    else if (p < hitAt) out.lift[i] = R.lift * (1 - rampIn(from, hitAt, p));
    else {
      // 捶到底多陷一点再弹回；枪身跟着一沉
      out.lift[i] = -R.sink * Math.exp(-(p - hitAt) * 45) * Math.cos((p - hitAt) * 110);
      out.jolt += Math.exp(-(p - hitAt) * 28);
    }
  }
  out.jolt = Math.min(1, out.jolt);
}

/**
 * 换弹进度 p 时左手（拳心）在哪（枪模坐标，写进 out）：悬在最靠后那只电容上 → 一拳一只往前捶 → 从枪左侧绕回支架。
 * 伸上去（0–0.14）和最后落回握点由 Viewmodel 的通用时间线接，这里只给「手该跟着的那个点」。
 * unit = 1 米在枪模坐标里是多少（= 1 ÷ 整枪缩放）：手的尺寸和动作幅度是真实的米，换到枪模坐标要乘它
 */
export function teslaHandPath(p: number, cells: readonly { obj: THREE.Object3D; y: number }[], cellTop: number, grip: THREE.Vector3, out: THREE.Vector3,
  unit = 1): void {
  const R = TESLA_RELOAD;
  const palm = R.palm * unit, raise = R.raise * unit;
  const x = (i: number): number => cells[i].obj.position.x, z = (i: number): number => cells[i].obj.position.z;
  /** 拳心悬在弹起的电容上方 / 捶到底时的高度 */
  const hoverY = cellTop + R.lift + palm + R.hover * unit, downY = cellTop + palm;
  out.set(x(0), hoverY, z(0));
  if (p < 0) return;
  for (let i = 0; i < 3; i++) {
    const hitAt = R.slam[i], strikeAt = hitAt - R.strike, windAt = strikeAt - R.windup;
    if (p < windAt) return;
    if (p < strikeAt) {
      // 抬手蓄势
      out.set(x(i), hoverY + raise * ramp(windAt, strikeAt, p), z(i));
      return;
    }
    if (p < hitAt) {
      // 砸下：前一段落到弹起的电容顶上，后一段带着它一起到底
      const u = (p - strikeAt) / R.strike;
      const y = u < R.contact
        ? hoverY + raise + (cellTop + R.lift + palm - hoverY - raise) * (u / R.contact) ** 2
        : downY + R.lift * (1 - rampIn(R.contact, 1, u));
      out.set(x(i), y, z(i));
      return;
    }
    const next = i < 2 ? R.slam[i + 1] - R.strike - R.windup : R.back[0];
    if (p < next || i === 2) {
      // 弹起来，挪到下一只上方（最后一只：原地弹起，等着回支架）
      const u = ramp(hitAt, Math.min(next, hitAt + R.rebound), p), j = Math.min(2, i + 1);
      out.set(x(i) + (x(j) - x(i)) * u, downY + (hoverY - downY) * u, z(i) + (z(j) - z(i)) * u);
      if (i < 2 || p < R.back[0]) return;
    }
  }
  // 回支架：从枪左侧绕下去
  const u = ramp(R.back[0], R.back[1], p);
  out.set(out.x + (grip.x - out.x) * u - R.swing * unit * Math.sin(Math.PI * u), out.y + (grip.y - out.y) * u, out.z + (grip.z - out.z) * u);
}

// ───────────────────────────── 月轮法器（回雪环刃 glaive） ─────────────────────────────

/**
 * 第一人称里的大小与摆位（含义同 ZHUQUE_VIEW）。单手武器：只有右手，法器比长枪举得高、靠中间一点，
 * 像举着一把决斗手枪；枪口偏向准星、微微上扬，往左翻一点让浪头上的雪花和悬着的月轮都看得见。
 * 网址 ?mrview=scale,x,y,z,yaw,pitch,roll、?mraim=x,y,z,yaw,pitch,roll 可以临时覆盖。
 *
 * 2026-12-04 用户试玩时在截图上框了位置：整把往右挪到画面右侧（第二个框：左缘在准星右边 0.37 屏高、右缘 0.84）。
 * 原来月牙架的左角贴在准星右边（离准星 4.1% 屏高）；现在往右 21 厘米，量出来左缘 0.364 / 右缘 0.828 屏高，和框的位置对上。
 */
export const MOON_VIEW = { scale: 1.15, shift: [0.12, 0.09, 0.03] as [number, number, number], yaw: 0.22, pitch: 0.12, roll: -0.1 };
/**
 * 开镜：伸直手臂把法器举到准星下方，月牙架和悬着的冰晶托在瞄点下面（同样先抵掉武器定义里往屏幕正中抬的那段位移：
 * 原来白玉握把整块挡在准星上）。2026-12-04：12-02 定的那组月牙架还压着准星（离中心 1.8% 屏高），往下让了 9 厘米，
 * 现在离准星 6.9% 屏高。位移是叠在腰射上的：腰射往右挪了 21 厘米，这里的 x 跟着减回去
 */
export const MOON_AIM = { shift: [-0.036, -0.24, -0.246] as [number, number, number], yaw: 0.14, pitch: 0.1, roll: -0.06 };
/**
 * 活动件（节点名见 art/pipeline/tripo_studio/build_moonrack.py）：
 *   ring     月轮绕竖轴转：平时慢转，掷出 / 接住后猛转再落回（弧度 / 秒）；环刃掷出去时架上是空的（ViewmodelState.bladeOut），
 *            下一枚从冰晶里凝出来（formTime 秒内从 0 弹到过冲再回落）；接住飞回的那枚时再从 catchScale 倍弹回原大小（catchTime 秒内）
 *   crystal  冰晶在环心上下浮（bob 米、bobHz 次 / 秒），自己慢慢反着转；月轮不在时它暗下去
 */
export const MOON_PARTS = {
  spinIdle: 2.4, spinFire: 34, spinRate: 4,
  tilt: 0.42,   // 月轮朝玩家倾的角度（弧度）：水平悬着时玩家正好看到环的侧棱，倾过来才看得见环面和环孔
  tint: 0.86,   // 本体底色乘的系数：白玉和银在卡通光照 + 亮边下容易过曝
  catchScale: 1.35, catchTime: 0.22, formTime: 0.14,
  bob: 0.006, bobHz: 0.9, crystalSpin: -0.9, crystalDim: 0.35,
} as const;
/**
 * 掷出的那一下（2026-12-02）：单手往前一甩腕——枪口往下点（flick 弧度）、整把往前送（push 米），snap 秒到顶、recover 秒带一点回弹收回，
 * 冰晶同时亮一下（flash 倍）。武器定义里的后坐（WeaponDefs.kick，往后顶）给这把压得很小：掷东西是往前送，不是被顶回来
 */
export const MOON_THROW = { flick: 0.2, push: 0.035, snap: 0.045, recover: 0.3, flash: 1.4 } as const;
/**
 * 换弹分镜「凝月」（2026-12-02；第一版是法器绕握把在手里翻一整圈，握把会从攥着的拳头里穿过去、中途还把底面和流苏怼到镜头前，不合逻辑）。
 * 这把法器的「弹药」是冰晶凝出来的月轮，单手，没有可换的弹匣，所以换弹 = 举起法器让冰晶重新凝月：
 *   0–0.14     举起：法器抬到面前、枪口上扬（月牙架和悬着的冰晶转向玩家：raise 里的位移和转角叠在通用的换弹姿态上）
 *   0.14–0.74  聚雪：冰晶升高、转快、变亮；雪屑（motes 颗）从月牙架四周绕着卷进冰晶（「回雪」）
 *   pulses     弹匣四发 = 四枚月轮：一圈光环一枚一枚收拢进冰晶（pulseTime 一枚），每枚一声更高的「叮」
 *   formAt     新月轮凝成（加弹在 0.78）：从 0 弹到过冲再回落、猛转，冰晶冲亮（flash），雪屑炸开
 *   lower      落回持枪位
 * 时间点是换弹进度（0–1，总长 WeaponDefs.reloadTime 1.8 秒）；位移是相机空间（x 右、y 上、z 朝后，米），角度是弧度
 */
export const MOON_RELOAD = {
  raise: [0, 0.14] as [number, number], lower: [0.82, 0.97] as [number, number],
  shift: [-0.02, 0.035, 0.03] as [number, number, number], pitch: 0.4, yaw: -0.1, roll: -0.12,
  gather: [0.14, 0.74] as [number, number], turns: 3.2,
  pulses: [0.24, 0.36, 0.48, 0.6] as [number, number, number, number], pulseTime: 0.1,
  formAt: 0.76, flash: 2.6,
  crystalRise: 0.012, crystalSpin: 10, glow: 1.9,
  motes: 8, moteR: 0.085, moteSize: 0.008,
} as const;
/**
 * 空仓（月轮全在外面 / 打空了还没凝出新的）：架上本来就是空的，冰晶沉下去一点（sink 米）、暗下去，
 * 身上的符纹压到 glow 倍、慢慢呼吸（breathe 幅度、breatheHz）。rate = 暗下去的快慢；接住一枚或凝月那一下立刻亮回来
 */
export const MOON_EMPTY = { glow: 0.22, breathe: 0.3, breatheHz: 0.7, sink: 0.006, rate: 6 } as const;
/**
 * 拔枪分镜（开局、捡枪、切回这把）：从开始抬起那一刻自己计时（秒）。
 *   0–wake[0]  睡着：符纹和冰晶都是暗的，架上没有月轮
 *   wake       符纹、冰晶亮起来
 *   formAt     冰晶凝出月轮（弹匣里有才凝），法器微微一扬（pop）
 * 收枪是反着来的：跟着下沉暗下去。中途掷出，cut 秒内让出去
 */
export const MOON_DRAW = { length: 0.5, wake: [0.06, 0.2] as [number, number], formAt: 0.18, pop: 0.07, cut: 0.1 } as const;
/** 符纹暗下去时底色压成的颜色（灰蓝；乘在底色贴图上） */
const MOON_OFF: readonly [number, number, number] = [0.4, 0.46, 0.58];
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
  const ring = node('ring') as THREE.Mesh, crystal = node('crystal'), pivot = node('ring_pivot');
  pivot.rotation.x = MOON_PARTS.tilt;
  for (const mat of owned) (mat as THREE.MeshToonMaterial).color.multiplyScalar(MOON_PARTS.tint);
  // 月轮、冰晶各用一份独享材质（各自明暗）；剩下的是本体（符纹的发光跟着空仓 / 拔枪走）
  const bodyMats = owned.map((mat) => ({ mat: mat as THREE.MeshToonMaterial, base: (mat as THREE.MeshToonMaterial).emissiveIntensity, dim: maskDimOf(mat) }));
  const ringMat = ownMaterial(ring, owned);
  const ringBase = ringMat?.emissiveIntensity ?? 1;
  const crystalMat = ownMaterial(crystal, owned);
  const crystalBase = crystalMat?.emissiveIntensity ?? 1;
  const crystalY = crystal.position.y;
  const P = MOON_PARTS;
  const m = blankStyled(root, node('muzzle'));
  m.loadStay = true; // 单手、没有枪栓：没有左手的收尾动作
  // 凝月的雪屑和收拢的光环（MOON_RELOAD）：挂在月轮的支点下，跟着它一起倾
  const cleanup: (() => void)[] = [];
  const snow = new MoonSnow(pivot, ring.isMesh ? ring.geometry : null, owned);
  let spin: number = P.spinIdle, lastSince = 99, prevP = -1, formT = 9, present = true, dead = 0;
  // 拔枪 / 收枪（MOON_DRAW）：记法同朱雀
  let drawAt = -1e9, drawCut = -1, prevD = 99, lastAnim = -1e9, prevLower = 0, lowering = false;
  const anim: StyledAnim = (s, dt, time, sfx) => {
    const R = MOON_RELOAD, D = MOON_DRAW, E = MOON_EMPTY, T = MOON_THROW;
    const t = Math.min(1, Math.max(0, s.aimT)), k = t * t * (3 - 2 * t);
    const aim = MOON_AIM;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p);
    const live = p >= 0;
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    const caught = (s.sinceCatch ?? 99) < P.catchTime;
    // 拔枪计时
    if ((time - lastAnim > 0.1 && s.lowerT > 0.3) || s.lowerT >= 0.98) { drawAt = time; drawCut = -1; prevD = -1; }
    lastAnim = time;
    if (s.lowerT > prevLower + 1e-5) lowering = true;
    else if (s.lowerT < prevLower - 1e-5 || s.lowerT <= 0) lowering = false;
    prevLower = s.lowerT;
    const dT = time - drawAt;
    const drawing = dT < D.length;
    if (fired && drawCut < 0 && drawing) drawCut = dT;
    const drawK = !drawing ? 0 : drawCut < 0 ? 1 : 1 - ramp(0, D.cut, dT - drawCut);
    const lowE = clamp01(s.lowerT), sunk = lowering ? lowE * lowE * (3 - 2 * lowE) : 0;
    const asleep = Math.max(drawK * (1 - ramp(D.wake[0], D.wake[1], dT)), sunk);

    // ── 姿态：开镜补偿 + 掷出的甩腕 + 换弹举起 + 拔枪 / 凝成时的一扬 ──
    const up = live ? ramp(R.raise[0], R.raise[1], rp) * (1 - ramp(R.lower[0], R.lower[1], rp)) : 0;
    const since = s.sinceShot;
    const flick = since < T.snap + T.recover
      ? (since < T.snap ? rampIn(0, T.snap, since) : 1 - backOut((since - T.snap) / T.recover))
      : 0;
    const formPop = (live ? pulse(R.formAt, R.formAt + 0.03, R.formAt + 0.14, rp) : 0)
      + drawK * pulse(D.formAt, D.formAt + 0.06, D.formAt + 0.24, dT);
    root.position.set(
      view.shift[0] + aim.shift[0] * k + R.shift[0] * up,
      view.shift[1] + aim.shift[1] * k + R.shift[1] * up - 0.012 * flick,
      view.shift[2] + aim.shift[2] * k + R.shift[2] * up - T.push * flick,
    );
    root.rotation.set(
      view.pitch + (aim.pitch - view.pitch) * k + R.pitch * up - T.flick * flick + D.pop * formPop,
      view.yaw + (aim.yaw - view.yaw) * k + R.yaw * up,
      view.roll + (aim.roll - view.roll) * k + R.roll * up,
    );

    // ── 月轮在不在架上：掷出去了 / 弹匣空了就不在；换弹时在 formAt 凝出新的；拔枪时到 formAt 才凝 ──
    const want = live ? rp >= R.formAt : !s.bladeOut && !(drawK > 0.5 && dT < D.formAt) && sunk < 0.6;
    if (want && !present) formT = 0;
    present = want;
    formT += dt;
    const pop = caught ? 1 + (P.catchScale - 1) * (1 - (s.sinceCatch ?? 0) / P.catchTime) : 1;
    const shown = present ? backOut(formT / P.formTime) : 0;
    ring.visible = shown > 0.02;
    ring.scale.setScalar(Math.max(1e-3, shown * pop));
    // 刚掷出 / 接住 / 凝成：猛转再落回
    if (fired || caught || (present && formT <= dt)) spin = P.spinFire;
    spin += (P.spinIdle - spin) * (1 - Math.exp(-dt * P.spinRate));
    ring.rotation.y += spin * dt;

    // ── 空仓：弹匣空着、新月轮还没凝出来 ──
    const dry = (s.ammoFrac ?? 1) <= 0 && !(live && rp >= R.formAt);
    dead = dry ? dead + (1 - dead) * (1 - Math.exp(-dt * E.rate)) : 0;

    // ── 冰晶：上下浮、慢慢反转；聚雪时升高、转快、变亮；月轮不在时暗下去，空仓再沉一点 ──
    const gather = live ? ramp(R.gather[0], R.gather[0] + 0.08, rp) * (1 - ramp(R.formAt, R.formAt + 0.1, rp)) : 0;
    const formFlash = (live ? pulse(R.formAt - 0.01, R.formAt + 0.02, R.formAt + 0.16, rp) : 0)
      + drawK * ((s.ammoFrac ?? 1) > 0 ? pulse(D.formAt - 0.02, D.formAt + 0.03, D.formAt + 0.2, dT) : 0);
    let beat = 0;
    if (live) for (const at of R.pulses) beat = Math.max(beat, pulse(at + R.pulseTime * 0.6, at + R.pulseTime, at + R.pulseTime + 0.06, rp));
    crystal.position.y = crystalY
      + (Math.sin(time * Math.PI * 2 * P.bobHz) * P.bob * (1 - gather) + R.crystalRise * gather - E.sink * dead) / Math.max(1e-3, view.scale);
    crystal.rotation.y += (P.crystalSpin + (R.crystalSpin - P.crystalSpin) * gather) * dt;
    const throwFlash = since < 0.18 ? T.flash * (1 - since / 0.18) : 0;
    if (crystalMat) {
      const lit = P.crystalDim + (1 - P.crystalDim) * Math.min(1, shown) + (R.glow - 1) * gather + 0.9 * beat + R.flash * formFlash + (caught ? 0.8 : 0) + throwFlash;
      crystalMat.emissiveIntensity = crystalBase * lit * (1 - 0.8 * asleep);
    }
    if (ringMat) ringMat.emissiveIntensity = ringBase * (1 + 1.6 * formFlash + (caught ? 1.2 * (1 - (s.sinceCatch ?? 0) / P.catchTime) : 0));
    // 本体的符纹：空仓压暗、慢慢呼吸；睡着（拔枪前段 / 收枪）几乎全暗；凝成那一下跟着亮一下
    const breathe = 1 + E.breathe * Math.sin(time * Math.PI * 2 * E.breatheHz);
    const glow = (1 + (E.glow * breathe - 1) * dead) * (1 - 0.85 * asleep) + 0.5 * formFlash;
    const lit = clamp01(glow) ** 2;
    for (const g of bodyMats) {
      g.mat.emissiveIntensity = g.base * glow;
      // 符纹的底色本身是亮蓝：暗下去时连底色一起压成灰蓝
      g.dim.value.setRGB(MOON_OFF[0] + (1 - MOON_OFF[0]) * lit, MOON_OFF[1] + (1 - MOON_OFF[1]) * lit, MOON_OFF[2] + (1 - MOON_OFF[2]) * lit);
    }

    // ── 雪屑和收拢的光环 ──
    snow.update(live ? rp : -1, time);

    // ── 声音节点 ──
    if (live) {
      if (rp >= R.gather[0] && prevP < R.gather[0]) sfx?.('blade_swing', 0.2, 0.85);
      // 四枚月轮：一声比一声高的「叮」（和接住飞回的环刃是同一种声音）
      R.pulses.forEach((at, i) => { if (rp >= at + R.pulseTime && prevP < at + R.pulseTime) sfx?.('reload_end', 0.2, 1.7 * 1.07 ** i); });
      if (rp >= R.formAt && prevP < R.formAt) sfx?.('blade_recall', 0.32, 1.5);
    }
    if (drawK > 0.5 && (s.ammoFrac ?? 1) > 0 && dT >= D.formAt && prevD < D.formAt) sfx?.('blade_recall', 0.18, 1.75);
    prevD = dT;
    prevP = p;
  };
  extras.set(root, { anim, mats: owned, cleanup });
  return m;
}

const moonMoteGeo = (() => {
  let g: THREE.BufferGeometry | null = null;
  return (): THREE.BufferGeometry => (g ??= new THREE.OctahedronGeometry(1, 0));
})();

/**
 * 月轮法器换弹「凝月」的雪屑和光环（MOON_RELOAD）：
 * 雪屑 = 几颗小菱晶，绕着月轮的轴一边转一边往冰晶上收（一颗收到头就从外圈重新起，接力成一股往里卷的雪）；
 * 光环 = 借月轮的几何体画的一圈半透明冰蓝薄带，每枚月轮一次，从外面收拢进冰晶；月轮凝成的那一下雪屑反过来往外炸开。
 * 都挂在月轮的支点下（坐标 = 支点的，y 是月轮的轴）。平时全藏着，不占绘制
 */
class MoonSnow {
  private readonly motes: THREE.Mesh[] = [];
  private readonly halo: THREE.Mesh | null = null;
  private readonly moteMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial | null = null;

  constructor(pivot: THREE.Object3D, ringGeo: THREE.BufferGeometry | null, owned: THREE.Material[]) {
    const R = MOON_RELOAD;
    // 雪屑是不透明的亮蓝白（不走色调映射，吃泛光）：亮沙地前也看得清，不用加法
    this.moteMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8f0ff).multiplyScalar(1.7), toneMapped: false, fog: false });
    owned.push(this.moteMat);
    for (let i = 0; i < R.motes; i++) {
      const mote = new THREE.Mesh(moonMoteGeo(), this.moteMat);
      mote.name = 'fx:moonMote';
      mote.visible = false;
      mote.renderOrder = 11;
      pivot.add(mote);
      this.motes.push(mote);
    }
    if (ringGeo) {
      // 普通混合的半透明冰蓝（不用加法、不提亮）：整圈月轮那么大一片，加法 + 泛光会在镜头前糊成一团白
      this.haloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xa9dcff), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false,
      });
      owned.push(this.haloMat);
      this.halo = new THREE.Mesh(ringGeo, this.haloMat);
      this.halo.name = 'fx:moonHalo';
      this.halo.visible = false;
      this.halo.renderOrder = 10;
      pivot.add(this.halo);
    }
  }

  /** p = 换弹进度（没在换弹传负数） */
  update(p: number, time: number): void {
    const R = MOON_RELOAD;
    const on = p >= R.gather[0] && p < R.formAt + 0.14;
    for (let i = 0; i < this.motes.length; i++) {
      const mote = this.motes[i];
      mote.visible = on;
      if (!on) continue;
      let r: number, y: number, size: number;
      const a = i * 2.399 + time * 2.2;
      if (p < R.formAt) {
        // 往里卷：q = 这一颗从外圈（0）收到冰晶（1）的进度；整段两头渐入渐出
        const g = (p - R.gather[0]) / (R.formAt - R.gather[0]);
        const q = (g * R.turns + i / this.motes.length) % 1;
        const env = Math.min(1, g * 6) * Math.min(1, (1 - g) * 10 + 0.35);
        r = 0.012 + R.moteR * (1 - q) ** 0.8;
        y = -0.02 + 0.03 * q + 0.012 * Math.sin(i * 1.7 + q * 6);
        size = R.moteSize * Math.sin(Math.PI * Math.min(1, q * 1.15)) ** 0.6 * env * (0.7 + 0.3 * Math.sin(i * 3.1));
        mote.position.set(Math.cos(a + q * 5.5) * r, y, Math.sin(a + q * 5.5) * r);
      } else {
        // 凝成：往外炸开，边飞边缩没
        const b = (p - R.formAt) / 0.14, e = 1 - (1 - b) ** 2;
        r = 0.02 + R.moteR * 1.5 * e;
        y = 0.004 + 0.03 * e * Math.sin(i * 2.3);
        size = R.moteSize * 1.2 * (1 - b);
        mote.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      }
      mote.scale.set(size, size * 1.7, size);
      mote.rotation.set(a * 1.3, a * 2.1, 0);
    }
    if (!this.halo || !this.haloMat) return;
    // 光环：每枚月轮一次，从 1.9 倍收到 0.35 倍，中段最亮
    let u = -1;
    if (p >= 0) for (const at of R.pulses) if (p >= at && p < at + R.pulseTime) u = (p - at) / R.pulseTime;
    this.halo.visible = u >= 0;
    if (u < 0) return;
    const s = 1.9 - 1.55 * u * u;
    this.halo.scale.set(s, 0.45, s); // 压成一圈薄带
    this.halo.rotation.y = time * 9;
    this.haloMat.opacity = 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.1)) ** 0.7;
  }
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

/**
 * 月轮法器的枪模读完后，把架上那枚月轮交给投射物外观当弹体（掷出去的就是架上那一枚，不再是程序化的月牙环）：
 * 几何体挪到圆心、缩成外沿半径 1（投射物外观按「半径 = 1」建模），贴图和发光遮罩共用枪模的
 */
function shareMoonRing(scene: THREE.Group): void {
  const ring = scene.getObjectByName('ring') as THREE.Mesh | undefined;
  if (!ring?.isMesh) return;
  const geo = ring.geometry.clone();
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  if (!(r > 1e-6)) return;
  geo.translate(-c.x, -c.y, -c.z).scale(1 / r, 1 / r, 1 / r);
  geo.computeBoundingSphere();
  const mat = ring.material as THREE.MeshStandardMaterial;
  setGlaiveModel(geo, mat.map ?? null, mat.emissiveMap ?? null);
}

const SPECS: Record<string, StyledSpec> = {
  flamer: { url: 'assets/weapons/SM_Weapon_ZhuqueRifle.glb', build: buildZhuque, preload: loadFireBird },
  arcchain: { url: 'assets/weapons/SM_Weapon_ThunderFork.glb', build: buildTesla },
  glaive: { url: 'assets/weapons/SM_Weapon_MoonRack.glb', build: buildMoon, onLoaded: shareMoonRing },
};

/** 这把枪有新画风模型（不管读没读完） */
export function hasStyledModel(defId: string): boolean {
  return defId in SPECS;
}

/** 读取失败的（这次打开网页不再重试，一直用程序化枪模）：第一人称在等模型时把枪压在画面下面，失败了要放它出来，不能反复重读卡住 */
const failed = new Set<string>();
/** 调试：网址 ?styledslow=毫秒 让每把枪模晚这么久才开始读（模拟慢网，看「没读完时枪压在画面下面、读完再抬起」对不对） */
const STYLED_SLOW_MS = Math.max(0, urlNumbers('styledslow', 1)?.[0] ?? 0);

function startLoad(defId: string): Promise<void> | null {
  const spec = SPECS[defId];
  spec?.preload?.();
  if (!spec || loaded.has(defId) || failed.has(defId)) return null;
  let p = loading.get(defId);
  if (!p) {
    const wait = STYLED_SLOW_MS > 0 ? new Promise<void>((resolve) => { setTimeout(resolve, STYLED_SLOW_MS); }) : Promise.resolve();
    p = wait.then(() => new GLTFLoader().loadAsync(spec.url)).then((gltf) => {
      loaded.set(defId, gltf.scene);
      spec.onLoaded?.(gltf.scene);
    }).catch((err: unknown) => {
      failed.add(defId);
      console.warn(`[styled] ${defId} 模型读取失败，继续用程序化枪模`, err);
    }).finally(() => loading.delete(defId));
    loading.set(defId, p);
  }
  return p;
}

/** 正在读（或刚开始读）的 Promise；已读完 / 读取失败 / 没有新画风模型时为 null */
export function styledPending(defId: string): Promise<void> | null {
  return startLoad(defId);
}

/**
 * 预读新画风枪模（2026-12-04）：不传 = 全部。读完（或失败）后兑现，不会拒绝。
 * 为什么要预读：没读完时第一人称和掉落物先用程序化的旧枪模（音叉步枪、臂弩……和新枪长得完全不一样），读完再换，看得到跳一下。
 * 三处一起把这个跳变堵掉——网页打开后后台读全部（本文件末尾）；开局过场黑屏时等手上这几把（Game → WeaponSystem.preloadModels）；
 * 万一还是没读完，第一人称把枪压在画面下面、读完再抬起（Viewmodel 的 awaitStyled）。
 */
export function preloadStyledModels(ids: readonly string[] = Object.keys(SPECS)): Promise<void> {
  return Promise.all(ids.map((id) => startLoad(id))).then(() => undefined);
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

/** 网页打开后隔这么久（毫秒）开始在后台预读全部新画风枪模：让开局要用的英雄 / 界面资源先走 */
const STYLED_PRELOAD_DELAY = 1200;
// 只在真的网页里读（node 里的测试、没有网址的环境不读）
if (typeof window !== 'undefined' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol ?? '')) {
  setTimeout(() => void preloadStyledModels(), STYLED_PRELOAD_DELAY);
}
