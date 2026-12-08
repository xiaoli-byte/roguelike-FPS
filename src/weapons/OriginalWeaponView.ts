import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedOriginalWeapon, OriginalMotionData } from '../assets/OriginalWeaponLibrary';
import { applyArtEnvironment } from '../assets/ArtEnvironment';
import type { ViewmodelState } from './Viewmodel';

type Vec3Data = { x: number; y: number; z: number };

/**
 * 两条手臂是在这里重新绑的（2026-12-08，用户：「修复一下这个手和枪的位置不匹配的问题」——画面上一只拳头悬在枪左边、什么都没握）。
 * 冻结的 GLB（导出器已退役，不能重导；tests/unity-web-sync 钉着它的 sha256）里手臂有四处不对：
 *   1. `<枪>_Right` 才是原作完整的双手持枪绑定：骨架两条手臂都有，右手握把、左手托护木 / 托枪身，待机、开火、换弹三段动画里
 *      左手一直跟着枪走（换弹时抽弹匣、装弹）。但导出时这套骨架上只留了右臂网格。
 *      `<枪>_Left` 是双持时左手那把枪的绑定，枪没导出，只剩一只攥着空气的拳头——以前显示的「左手」就是它。
 *   2. 右臂网格（hero_fpp_101_A_R，1122 顶点）绑的是另一副比例的骨架（它的绑定姿势里上臂 0.35、前臂 0.24；这套骨骼是 0.55、0.45），
 *      套上来整条手臂被扯成几片。
 *   3. 蒙皮的 joints 顺序抄的是各把枪 Prefab 里渲染器的骨骼表，和网格自己的骨骼顺序不一定一致（左轮的左臂就错位）。
 *   4. 根节点 x 缩放是负的（照抄 Unity 的 localScale）：整套模型左右镜像，握枪的「右手」看着是一只从左边伸过来的左手。
 * 所以：不镜像；只用 `<枪>_Right` 这一套骨架和动画；左臂网格（hero_fpp_101_A_L，完好）按它自己的骨骼顺序（{@link ARM_BONES}）
 * 绑到这套骨架的左臂骨上，再镜像一份绑到右臂骨上当右臂；`<枪>_Left` 整个拿掉。
 */

/** 整套模型的缩放（Unity GunfireOriginalWeapon.Instantiate 的 0.24；x 不取负） */
export const ORIGINAL_SCALE = 0.24;

/**
 * 左臂网格（hero_fpp_101_A_L）自己的骨骼顺序：第 i 个逆绑定矩阵、顶点的第 i 号骨骼对应的骨骼名。
 * 两份 GLB 里是同一个网格，顺序相同（tests/unity-web-sync 按「父子骨骼在绑定姿势里的相对位置 = 骨骼本地位置」逐根核对）。
 * 右臂把名字里的 L 换成 R
 */
export const ARM_BONES = [
  'Bip001 L ForeTwist1', 'Bip001 LUpArmTwist', 'Bip001 LUpArmTwist1', 'Bip001 L ForeTwist', 'Bip001 L Hand',
  'Bip001 L Finger2', 'Bip001 L Finger21', 'Bip001 L Finger3', 'Bip001 L Finger31',
  'Bip001 L Finger0', 'Bip001 L Finger01', 'Bip001 L Finger02', 'Bip001 L Finger32', 'Bip001 L Finger22',
  'Bip001 L Finger1', 'Bip001 L Finger11', 'Bip001 L Finger12',
] as const;

/**
 * 上臂往哪指（相机空间的肩点，腰射位；x 右、y 上、z 朝后，米）。原作的第一人称骨架不是人体比例：「肩」在镜头前方 0.2–0.3 米、
 * 画面里面，手臂网格到上臂中段就断了，原作靠更窄的武器视野把断口裁在画面外；我们的武器相机是 60°，断口会露在画面底边
 * （左轮的左臂上臂几乎正对着镜头，单纯拉长也藏不住）。所以上臂不跟骨架走：每帧绕肘转到「肘 → 肩点」的方向，
 * 断口那一圈直接放到肩点上（肩点在镜头后下方，袖子从画面底边出去）。肩点跟着枪走（存在枪的局部空间里）
 */
export const ARM_SHOULDER = { L: [-0.16, -0.3, 0.08], R: [0.32, -0.3, 0.08] } as const;

type Side = 'L' | 'R';

interface ArmRig {
  mesh: THREE.SkinnedMesh;
  /** 肘（前臂骨）和骨架上原来的两根上臂骨 */
  forearm: THREE.Object3D;
  twist: THREE.Object3D;
  twist1: THREE.Object3D;
  /** 顶替那两根上臂骨的骨骼（挂在持枪绑定的根下，矩阵每帧手写） */
  aimed: THREE.Bone;
  aimed1: THREE.Bone;
  /** 肩点（持枪绑定根的局部空间） */
  shoulder: THREE.Vector3;
}

/** GLTFLoader 会把节点名里的空格换掉、重名的加后缀，原名留在 userData.name */
const sourceName = (object: THREE.Object3D): string => (object.userData.name as string | undefined) ?? object.name;

/** 右臂是左臂的镜像：骨骼本地的 z 取反（两侧骨骼的本地位置只有 z 反号） */
const MIRROR = new THREE.Matrix4().makeScale(1, 1, -1);

/** 镜像后三角形的绕向反了：共用顶点数据，只换一份反绕向的索引（按源几何体缓存，实例之间共享、常驻） */
const flipped = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function flippedGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry = flipped.get(source);
  if (geometry) return geometry;
  geometry = new THREE.BufferGeometry();
  for (const name of Object.keys(source.attributes)) geometry.setAttribute(name, source.attributes[name]);
  const index = source.index!.array.slice();
  for (let i = 0; i < index.length; i += 3) {
    const b = index[i + 1];
    index[i + 1] = index[i + 2];
    index[i + 2] = b;
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  flipped.set(source, geometry);
  return geometry;
}

/**
 * 在持枪绑定（right）上重建两条手臂，返回它们；左臂网格取自双持绑定（left）。原来那条错位的右臂拿掉。
 * 找不到网格或骨骼（资产对不上）时返回空表：枪照常显示，只是没有手臂
 */
function rebuildArms(right: THREE.Object3D, left: THREE.Object3D): ArmRig[] {
  const isArm = (object: THREE.Object3D): object is THREE.SkinnedMesh => (object as THREE.SkinnedMesh).isSkinnedMesh && sourceName(object).startsWith('hero_fpp_');
  let source: THREE.SkinnedMesh | null = null;
  left.traverse((object) => {
    if (isArm(object)) source = object;
  });
  const broken: THREE.Object3D[] = [];
  const bones = new Map<string, THREE.Object3D>();
  right.traverse((object) => {
    if (isArm(object)) broken.push(object);
    if (!bones.has(sourceName(object))) bones.set(sourceName(object), object);
  });
  for (const object of broken) object.removeFromParent();
  const mesh = source as THREE.SkinnedMesh | null;
  if (!mesh || !mesh.geometry.index || mesh.skeleton.boneInverses.length !== ARM_BONES.length) {
    console.warn('[assets] 原作武器的左臂网格对不上，手臂不显示');
    return [];
  }
  const arms: ArmRig[] = [];
  for (const side of ['L', 'R'] as const) {
    const name = (bone: string): string => (side === 'L' ? bone : bone.replace('Bip001 L', 'Bip001 R'));
    const forearm = bones.get(name('Bip001 L Forearm'));
    const list = ARM_BONES.map((bone) => bones.get(name(bone)));
    if (!forearm || list.some((bone) => !bone)) {
      console.warn(`[assets] 原作武器的持枪骨架缺 ${side} 侧手臂骨骼，这条手臂不显示`);
      continue;
    }
    // 两根上臂骨换成手写矩阵的骨骼（每帧指向肩点，见 ARM_SHOULDER）
    const aimed = new THREE.Bone(), aimed1 = new THREE.Bone();
    aimed.name = `arm_${side}_upper`;
    aimed1.name = `arm_${side}_upper1`;
    aimed.matrixAutoUpdate = aimed1.matrixAutoUpdate = false;
    right.add(aimed, aimed1);
    const twistAt = ARM_BONES.indexOf('Bip001 LUpArmTwist'), twist1At = ARM_BONES.indexOf('Bip001 LUpArmTwist1');
    const twist = list[twistAt]!, twist1 = list[twist1At]!;
    const joints = list.map((bone, i) => (i === twistAt ? aimed : i === twist1At ? aimed1 : bone)) as THREE.Bone[];
    const inverses = mesh.skeleton.boneInverses.map((inverse) => (side === 'L' ? inverse.clone() : MIRROR.clone().multiply(inverse)));
    const arm = new THREE.SkinnedMesh(side === 'L' ? mesh.geometry : flippedGeometry(mesh.geometry), mesh.material);
    arm.name = `arm_${side}`;
    right.add(arm);
    arm.bind(new THREE.Skeleton(joints, inverses), new THREE.Matrix4());
    arms.push({ mesh: arm, forearm, twist, twist1, aimed, aimed1, shoulder: new THREE.Vector3() });
  }
  return arms;
}

const _elbow = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _swing = new THREE.Quaternion();
const _turn = new THREE.Matrix4();
const _shift = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _m1 = new THREE.Matrix4();

/** node 相对 top 的矩阵（top 是它的祖先；沿途的本地矩阵按当前的位置 / 旋转 / 缩放现算，不依赖世界矩阵是否更新过） */
function relativeMatrix(node: THREE.Object3D, top: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  out.identity();
  for (let object: THREE.Object3D | null = node; object && object !== top; object = object.parent) {
    object.updateMatrix();
    out.premultiply(object.matrix);
  }
  return out;
}

/** 上臂绕肘转到「肘 → 肩点」的方向，断口那一圈放到肩点上（动画更新之后调；都在持枪绑定根的局部空间里算） */
function aimUpperArm(arm: ArmRig, top: THREE.Object3D): void {
  _elbow.setFromMatrixPosition(relativeMatrix(arm.forearm, top, _m));
  relativeMatrix(arm.twist1, top, _m1);
  _joint.setFromMatrixPosition(relativeMatrix(arm.twist, top, _m));
  _from.subVectors(_elbow, _joint);
  _to.subVectors(_elbow, arm.shoulder);
  if (_from.lengthSq() > 1e-10 && _to.lengthSq() > 1e-10) {
    _swing.setFromUnitVectors(_from.normalize(), _to.normalize());
    _turn.makeRotationFromQuaternion(_swing);
    _turn.premultiply(_shift.makeTranslation(_elbow.x, _elbow.y, _elbow.z)).multiply(_shift.makeTranslation(-_elbow.x, -_elbow.y, -_elbow.z));
    _m.premultiply(_turn).setPosition(arm.shoulder);
    _m1.premultiply(_turn);
  }
  arm.aimed.matrix.copy(_m);
  arm.aimed1.matrix.copy(_m1);
  arm.aimed.matrixWorldNeedsUpdate = arm.aimed1.matrixWorldNeedsUpdate = true;
}

function step(value: THREE.Vector3, velocity: THREE.Vector3, target: THREE.Vector3, stiffness: number, damping: number, dt: number): void {
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    velocity.x += (target.x - value.x) * (stiffness * 60 * h);
    velocity.y += (target.y - value.y) * (stiffness * 60 * h);
    velocity.z += (target.z - value.z) * (stiffness * 60 * h);
    const decay = Math.exp(-damping * 60 * h);
    velocity.multiplyScalar(decay);
    value.addScaledVector(velocity, h);
  }
}

function clampRecoil(value: THREE.Vector3, max: Vec3Data): void {
  value.set(
    Math.min(max.x, Math.max(-max.x, value.x)),
    Math.min(max.y, Math.max(-max.y, value.y)),
    Math.min(max.z, Math.max(-max.z, value.z)),
  );
}

export class OriginalRecoil {
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Vector3();
  private readonly positionTarget = new THREE.Vector3();
  private readonly rotationTarget = new THREE.Vector3();
  private readonly positionVelocity = new THREE.Vector3();
  private readonly rotationVelocity = new THREE.Vector3();
  private lastFire = -100;
  private time = 0;

  constructor(private readonly source: OriginalMotionData) {}

  fire(): void {
    const motion = this.source;
    if (this.time - this.lastFire < motion.MotionRecoilInterval) return;
    this.lastFire = this.time;
    if (!motion.FixedPoint) {
      this.positionTarget.x += motion.MotionPositionRecoil.x;
      this.positionTarget.y += motion.MotionPositionRecoil.y;
      this.positionTarget.z -= motion.MotionPositionRecoil.z;
    }
    this.rotationTarget.x -= motion.MotionRotationRecoil.x * THREE.MathUtils.DEG2RAD;
    this.rotationTarget.y -= motion.MotionRotationRecoil.y * THREE.MathUtils.DEG2RAD;
    this.rotationTarget.z += motion.MotionRotationRecoil.z * THREE.MathUtils.DEG2RAD;
    clampRecoil(this.positionTarget, motion.MotionPositionMaxState);
    if (this.rotationTarget.length() < motion.MotionRotationRecoilDeadZone * THREE.MathUtils.DEG2RAD) this.rotationTarget.set(0, 0, 0);
  }

  update(dt: number): void {
    this.time += dt;
    const motion = this.source;
    this.positionTarget.multiplyScalar(Math.exp(-motion.MotionPositionReset * dt));
    this.rotationTarget.multiplyScalar(Math.exp(-motion.MotionRotationReset * dt));
    step(this.position, this.positionVelocity, this.positionTarget, motion.PositionSpring2Stiffness, motion.PositionSpring2Damping, dt);
    step(this.rotation, this.rotationVelocity, this.rotationTarget, motion.RotationSpring2Stiffness, motion.RotationSpring2Damping, dt);
  }

  reset(): void {
    this.positionTarget.set(0, 0, 0);
    this.rotationTarget.set(0, 0, 0);
    this.position.set(0, 0, 0);
    this.rotation.set(0, 0, 0);
    this.positionVelocity.set(0, 0, 0);
    this.rotationVelocity.set(0, 0, 0);
    this.lastFire = -100;
  }
}

export class OriginalWeaponView {
  readonly root: THREE.Group;
  readonly muzzle: THREE.Object3D;
  readonly hip = new THREE.Vector3();
  readonly aim = new THREE.Vector3();
  /** 持枪绑定（`<枪>_Right`）：枪、两条手臂和全部动画都在它下面 */
  private readonly rig: THREE.Object3D;
  private readonly arms: ArmRig[];
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips: Map<string, THREE.AnimationClip>;
  private current: THREE.AnimationAction | null = null;
  private reloading = false;

  constructor(asset: LoadedOriginalWeapon, renderer: THREE.WebGLRenderer, private readonly reloadTime: number) {
    this.root = clone(asset.gltf.scene) as THREE.Group;
    this.root.name = `unity.original.${asset.entry.weapon}`;
    this.root.scale.setScalar(ORIGINAL_SCALE);
    this.root.rotation.y = Math.PI;
    const right = this.root.getObjectByName(`${asset.entry.weapon}_Right`) ?? this.root;
    const left = this.root.getObjectByName(`${asset.entry.weapon}_Left`);
    this.rig = right;
    this.arms = left && right !== this.root ? rebuildArms(right, left) : [];
    left?.removeFromParent();
    this.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) applyArtEnvironment(material, renderer);
    });
    this.muzzle = right.getObjectByName('muzzle') ?? new THREE.Object3D();
    if (!this.muzzle.parent) this.root.add(this.muzzle);
    this.root.updateMatrixWorld(true);
    const muzzlePosition = this.muzzle.getWorldPosition(new THREE.Vector3());
    this.hip.set(0.2, -0.13, -0.6).sub(muzzlePosition);
    this.aim.set(0, -0.08, -0.65).sub(muzzlePosition);
    // 肩点：相机空间（腰射位，模型根在 hip）换到持枪绑定根的局部空间；此刻模型根在原点，所以先减掉 hip
    for (const arm of this.arms) {
      const side: Side = arm.mesh.name === 'arm_L' ? 'L' : 'R';
      right.worldToLocal(arm.shoulder.fromArray(ARM_SHOULDER[side]).sub(this.hip));
    }
    this.mixer = new THREE.AnimationMixer(right);
    this.clips = new Map(asset.gltf.animations.filter((clip) => clip.name.startsWith('Right_')).map((clip) => [clip.name, clip]));
    this.mixer.addEventListener('finished', ({ action }) => {
      if (this.current === action) this.play('Pose', 0.05);
    });
    this.play('Pose', 0);
    // 还没更新过一帧就被渲染（或被量位置）时也是持枪姿势，不是骨架的初始姿势
    this.mixer.update(0);
    this.poseArms();
  }

  private play(action: string, fade: number, duration?: number): THREE.AnimationAction | null {
    const clip = this.clips.get(`Right_${action}`);
    if (!clip) return null;
    const previous = this.current;
    const next = this.mixer.existingAction(clip) ?? this.mixer.clipAction(clip);
    next.reset();
    next.setLoop(action === 'Pose' ? THREE.LoopRepeat : THREE.LoopOnce, action === 'Pose' ? Infinity : 1);
    next.clampWhenFinished = true;
    next.timeScale = duration && clip.duration > 0 ? clip.duration / duration : 1;
    next.play();
    if (previous && previous !== next && fade > 0) previous.crossFadeTo(next, fade, false);
    else if (previous && previous !== next) previous.stop();
    this.current = next;
    return next;
  }

  /** 两条上臂摆到肩点上（骨架动过之后都要调一次） */
  private poseArms(): void {
    for (const arm of this.arms) aimUpperArm(arm, this.rig);
  }

  fire(fullCharge = false): void {
    this.reloading = false;
    this.play('Fire', 0.02);
  }

  update(dt: number, state: ViewmodelState): void {
    if (state.reloading && !state.shellMode) {
      const action = this.reloading ? this.current : this.play('Reload', 0.02, this.reloadTime);
      this.reloading = true;
      if (action) {
        const clip = action.getClip();
        action.time = Math.min(clip.duration, Math.max(0, state.reloadP) * clip.duration);
      }
    } else if (this.reloading) {
      this.reloading = false;
      this.play('Pose', 0.05);
    }
    this.mixer.update(dt);
    this.poseArms();
  }

  dispose(): void {
    this.mixer.stopAllAction();
    // 重建的手臂各有一份骨架（骨骼矩阵贴图）；几何体和材质是共享的，不动
    for (const arm of this.arms) arm.mesh.skeleton.dispose();
    this.root.removeFromParent();
  }
}
