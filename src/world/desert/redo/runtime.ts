import * as THREE from 'three';
import { UnityLevelLibrary, type UnitySceneDocument } from '../../UnityLevelLibrary';
import { createUnityTerrainMesh } from '../../UnityTerrainMesh';
import { createUnityWaterMaterial } from '../../UnityWaterMaterial';
import { createStylizedLit } from '../../UnityStylizedLit';
import { createFarLayer } from '../farLayer';
import { setStylizedEnvironment, stylizeTerrain, terrainStyle } from '../../UnityStylizedLit';
import { provideBoundaryField } from '../../mechanisms/MechanismData';
import { WHITEBOXES, compactMapper } from '../whitebox';
import { mapFx } from './compactConfig';
import { buildDeadPoplars, buildPoplars } from '../pieces/flora';
import { buildCamelBones } from '../pieces/bones';
import { redoFx } from './fx';
import { REDO_FX } from './fxMaps';
import type { BuiltPiece, PieceBox, PieceContext } from '../pieces/types';
import type { DesertMapArt, DesertPart } from '../spec';
import { MARGIN, boundaryUrl, compileWhitebox, redoLight, type CompiledMap, type PieceRequest } from './compile';
import { REDO_MAPS } from './maps';
import { roomsFx } from '../rooms/config';
import { roomsParts } from '../rooms/runtime';
import { roomsMapImage } from '../rooms/mapImage';
import { onRoomsSeed } from '../rooms/active';
import type { VolumeOverrides } from '../../../render/UrpVolume';
import { patchDesertDocument } from '../document';

/**
 * 第一章重做的运行时：进关前（StageDirector → desertDocument / prepareDesertArt）把白盒编成场景文档、建好新做的件，
 * 场景文档整份由这里给（redoDocument），场景搭好后（build）铺地形网格、挂新件；机关数据（mechanisms）也整份由编译器生成。
 * 不读 Unity 导出的任何东西（用户 2026-11-26：「以后unity是要删除的」）：玩法数据在 play.ts，地形贴图在 public/assets/desert/terrain。
 */

/** 地形四层贴图（起伏沙 / 黑戈壁砾石 / 龟裂土 / 赭红岩层，从旧沙漠地形搬到第一章自己的目录）和每张盖多少米 */
/**
 * 地形四层贴图的调色（饱和度倍率、明度倍率）：照构图概念图——能走的砾石地、土路是去了饱和的灰褐，
 * 只有沙丘的沙保留暖黄（原贴图整片又橙又艳，2026-11-27 逐图还原时压的）
 */
// 砾石 / 土路两层 2026-11-27 换成了照概念图近景重出的贴图（art/pipeline/desert_terrain_textures.py），颜色已经对，不再调
// 明度：风格化地形是阶梯受光（低太阳角下平地也按满光算），贴图本色要压一档才落在概念图近景的明度上
// 2026-11-28 放大对比：土路层（新贴图偏深棕）、砾石层再去饱和——概念图的路面、砾石滩是灰褐（彩度 0.16–0.24，游戏 0.34–0.44）
// 2026-11-29 按验收清单第 10 条量色（docs/art/concepts/ch1-routes/audit/）：赭红岩层的彩度落在点缀档（Lab C* 45–55，比幡还艳），
// 1-1 ②、1-2、1-3 塌坑里占到画面的 16–54%（概念图同机位 2–11%）；岩是纯背景，饱和度 0.85 → 0.6 压回辅色档
const LAYER_TONE: [number, number][] = [[0.82, 0.97], [0.8, 0.76], [0.65, 0.9], [0.6, 1]];
const LAYER_KEYS = ['sand', 'gravel', 'earth', 'rock'] as const;
/** 这张图的四层调色 = 全章的 LAYER_TONE × 这张图自己的倍率（REDO_MAPS[图].layerTone） */
function layerTone(id: string): [number, number][] {
  const own = REDO_MAPS[id]?.layerTone;
  return LAYER_TONE.map(([sat, val], k) => { const m = own?.[LAYER_KEYS[k]]; return m ? [sat * m[0], val * m[1]] : [sat, val]; });
}
/** 这张图的四层颜色倍率 = 全章的 LAYER_TINT × 这张图自己的（REDO_MAPS[图].layerTint，能挪色相：比如 1-A 的岩层往金赭挪） */
function layerTint(id: string): [number, number, number][] {
  const own = REDO_MAPS[id]?.layerTint;
  return LAYER_TINT.map((t, k) => { const m = own?.[LAYER_KEYS[k]]; return m ? [t[0] * m[0], t[1] * m[1], t[2] * m[2]] : [t[0], t[1], t[2]]; });
}
/**
 * 每层的颜色倍率（乘在调过饱和度的贴图上）：五张图的概念图里沙都是偏桃红的（色相 24–25°），游戏里的沙偏黄（31–34°）——
 * 沙层压一点绿、蓝，往橙红里挪。
 * 土层（土路的八成）往黄挪一点（2026-11-29 冷暖分离之后）：环境光和暗部色调调冷以后，受光的土路色相从 21 掉到 17–18（概念图 24–26），
 * 再往下就读成粉灰
 */
const LAYER_TINT: [number, number, number][] = [[1, 0.89, 0.85], [1, 1, 1], [1, 1.03, 0.92], [1, 1, 1]];

/** 贴图在 canvas 上按亮度往灰里收（sat）、整体压暗（val），出一张新贴图（原图是缓存里共用的，不改它） */
function toneTexture(src: THREE.Texture, sat: number, val: number, tint: readonly number[] = [1, 1, 1]): THREE.Texture {
  const img = src.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img?.width || typeof document === 'undefined' || (sat === 1 && val === 1 && tint.every(t => t === 1))) return src;
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    for (let c = 0; c < 3; c++) p[i + c] = Math.max(0, Math.min(255, (l + (p[i + c] - l) * sat) * val * tint[c]));
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = src.colorSpace;
  t.wrapS = src.wrapS;
  t.wrapT = src.wrapT;
  t.flipY = src.flipY;
  t.anisotropy = src.anisotropy;
  t.needsUpdate = true;
  return t;
}

const LAYERS = [
  { url: 'assets/desert/terrain/sand.webp', tile: 9 },
  // 砾石、土路：照概念图近景重出的贴图（原图画的是约 3 m / 5 m 见方的地面）
  { url: 'assets/desert/terrain/gravel.webp', tile: 3.2 },
  { url: 'assets/desert/terrain/earth.webp', tile: 5.5 },
  { url: 'assets/desert/terrain/rock.webp', tile: 8 },
];

const compiled = new Map<string, CompiledMap>();
// 房间链换种子（每局、每张图）：白盒重拼了，编好的文档跟着作废
onRoomsSeed(() => { for (const [id, c] of [...compiled]) if (c.spec.rooms) compiled.delete(id); });
/** prepare 里建好、build 里挂上的新件（每次进关重建：卸载时会 dispose） */
const pending = new Map<string, { pieces: BuiltPiece[]; missing: string[] }>();

/** 一组新件建不出来时，用白盒体块的碰撞顶上（主线还是走得通，只是画面上缺件） */
function fallbackColliders(c: CompiledMap, need: string): UnitySceneDocument['colliders'] {
  const out: UnitySceneDocument['colliders'] = [];
  for (const b of c.terrain.blocks) {
    if ((b.needs ?? '').split('：')[0] !== need) continue;
    const ground = c.terrain.groundAt(b.at[0], b.at[1]);
    const bottom = b.canopy ? b.y0 : ground - 0.3, top = b.y1;
    const size: [number, number, number] = b.kind === 'cyl' ? [b.size[0] * 2, top - bottom, b.size[0] * 2] : [b.size[0], top - bottom, b.size[1]];
    out.push(boxCollider(`${need}（白盒）`, { center: [b.at[0], (bottom + top) / 2, b.at[1]], size, rotation: yawQuat(b.kind === 'cyl' ? 0 : b.rot ?? 0) }));
  }
  return out;
}

function yawQuat(deg: number): [number, number, number, number] {
  const r = deg * Math.PI / 360;
  return [0, Math.sin(r), 0, Math.cos(r)];
}

/** 件的碰撞盒 → 文档的 box 碰撞（AABB 按旋转后的八个角算） */
function boxCollider(name: string, b: PieceBox): UnitySceneDocument['colliders'][number] {
  const q = new THREE.Quaternion(...(b.rotation ?? [0, 0, 0, 1]));
  const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity), v = new THREE.Vector3();
  for (let k = 0; k < 8; k++) {
    v.set((k & 1 ? 0.5 : -0.5) * b.size[0], (k & 2 ? 0.5 : -0.5) * b.size[1], (k & 4 ? 0.5 : -0.5) * b.size[2]).applyQuaternion(q).add(new THREE.Vector3(...b.center));
    min.min(v);
    max.max(v);
  }
  return { kind: 'box', name, scenePath: `Redo/Pieces/${name}`, center: b.center, size: b.size, rotation: b.rotation ?? [0, 0, 0, 1], min: min.toArray(), max: max.toArray() };
}

/** 新做的件（运行时建）：认得的种类建出来，认不得的（件还没做好）记下名字，碰撞退回白盒体块 */
async function buildPieces(c: CompiledMap, ctx: PieceContext): Promise<{ pieces: BuiltPiece[]; missing: string[] }> {
  const pieces: BuiltPiece[] = [], missing: string[] = [];
  const named = NAMED_BUILDERS;
  for (const req of c.pieces) {
    try {
      const built = await buildOne(req, ctx, named);
      if (built) pieces.push(built);
      else missing.push(req.kind === 'named' || req.kind === 'stair' ? req.name : req.kind);
    } catch (err) {
      console.error('[desert/redo] 新件没建起来', req, err);
      missing.push(req.kind === 'named' || req.kind === 'stair' ? req.name : req.kind);
    }
  }
  return { pieces, missing };
}

/** 木构件（月泉阁、望楼、栈梯）：pieces/ 里的模块按约定导出 REDO_BUILDERS（件名 → 建件函数）；还没有就退回白盒 */
type NamedBuilder = (ctx: PieceContext, req: PieceRequest) => BuiltPiece | Promise<BuiltPiece>;
const NAMED_BUILDERS: Record<string, NamedBuilder> = {};
const MODULES: Record<string, () => Promise<unknown>> = import.meta.env ? import.meta.glob('../pieces/*.ts') : {};
let namedLoaded: Promise<void> | null = null;
function loadNamedBuilders(): Promise<void> {
  namedLoaded ??= Promise.all(Object.values(MODULES).map(async load => {
    const mod = await load() as { REDO_BUILDERS?: Record<string, NamedBuilder> };
    Object.assign(NAMED_BUILDERS, mod.REDO_BUILDERS ?? {});
  })).then(() => undefined);
  return namedLoaded;
}

async function buildOne(req: PieceRequest, ctx: PieceContext, named: Record<string, NamedBuilder>): Promise<BuiltPiece | null> {
  switch (req.kind) {
    case 'poplars': return buildPoplars(req.trees.map(t => ({ ...t, tint: req.tint })), ctx);
    case 'deadPoplars': return buildDeadPoplars(req.trees, ctx);
    case 'camelBones': return buildCamelBones(req.at, req.y, req.rot, ctx);
    case 'named':
    case 'stair': {
      const fn = named[req.name] ?? (req.kind === 'stair' ? named['木栈梯'] : undefined);
      return fn ? await fn(ctx, req) : null;
    }
  }
}

/** 进关前：编译（缓存）+ 建新件（每次重建） */
export async function prepareRedo(id: string, low = false): Promise<void> {
  const spec = WHITEBOXES[id];
  if (!spec) return;
  let c = compiled.get(id);
  // 登记表里的图换了（房间链重拼）：重编
  if (c && c.spec !== spec) c = undefined;
  if (!c) {
    const t0 = performance.now();
    c = compileWhitebox(spec);
    console.info(`[desert/redo] ${id} 编译 ${Math.round(performance.now() - t0)} ms：渲染件 ${c.doc.renderers.length}、碰撞 ${c.doc.colliders.length}、导航三角形 ${c.doc.navigation.indices.length / 3}`, c.notes);
    compiled.set(id, c);
    provideBoundaryField(boundaryUrl(id), c.boundary.field);
  }
  // 这一次进关的件已经建好、还没挂上（取文档时 prepare 过一次，搭场景前又 prepare 一次）：不重建
  if (pending.has(id)) return;
  await loadNamedBuilders();
  const groundAt = (x: number, z: number): number => c!.terrain.groundAt(x, z);
  pending.set(id, await buildPieces(c, { ground: groundAt, low, environment: c.doc.environment }));
}

/** 整份场景文档（已改好：版面 + 新件的碰撞），StageDirector 直接用它进关 */
export function redoDocument(id: string): UnitySceneDocument {
  const c = compiled.get(id);
  if (!c) throw new Error(`[desert/redo] ${id} 没有先 prepare`);
  return patchDesertDocument(c.doc, redoArt(id));
}

/** 第一章重做的图：编好的文档整份换掉旧场景的版面 */
export function redoArt(id: string): DesertMapArt | null {
  const spec = WHITEBOXES[id];
  if (!spec) return null;
  return {
    id, mood: spec.mood, wind: spec.wind, rooms: !!spec.rooms,
    patchDocument(doc: UnitySceneDocument): void {
      const c = compiled.get(id);
      if (!c) { console.error(`[desert/redo] ${id} 没有先 prepare`); return; }
      const fresh = structuredClone(c.doc);
      const built = pending.get(id);
      const pieceColliders = (built?.pieces ?? []).flatMap((p, k) => p.colliders.map((b, j) => boxCollider(b.name ?? `件${k}_${j}`, b)));
      const fallback = (built?.missing ?? []).flatMap(name => fallbackColliders(c, name));
      if (built?.missing.length) console.warn(`[desert/redo] ${id} 这些新件还没做好，先用白盒体块的碰撞：${built.missing.join('、')}`);
      Object.assign(doc, fresh, { colliders: [...fresh.colliders, ...pieceColliders, ...fallback] });
      // 旧场景的小地图是旧版面，不能留；房间链按这一局的布局现画一张（房间轮廓、房名、主线、裂缝）
      delete doc.map;
      if (spec.rooms) {
        const m = roomsMapImage(spec.rooms);
        doc.map = { url: m.url, area: m.area };
      }
    },
    mechanisms() {
      const c = compiled.get(id);
      if (!c) throw new Error(`[desert/redo] ${id} 没有先 prepare`);
      return structuredClone(c.mechanisms);
    },
    // 光影雾（maps.ts 的 look）：空气透视 / 云天 / 光柱给 UnityEnvironmentView，逆光轮廓给风格化材质，调色叠在旧场景调色上，雾带摆位给氛围层
    light: redoLight(spec, REDO_MAPS[id] ?? { margin: { rise: 0, dunes: 0 } }),
    atmosphere: REDO_MAPS[id]?.look?.atmosphere,
    clouds: REDO_MAPS[id]?.look?.clouds,
    shafts: REDO_MAPS[id]?.look?.shafts,
    rimBack: REDO_MAPS[id]?.look?.rimBack,
    layout: REDO_MAPS[id]?.look?.layout,
    get grade() {
      return mergeGrade(mergeGrade(compiled.get(id)?.grade ?? undefined, CHAPTER_GRADE), REDO_MAPS[id]?.look?.grade);
    },
    async build(b): Promise<DesertPart[]> {
      const c = compiled.get(id);
      if (!c) return [];
      const parts: DesertPart[] = [await terrainPart(b.document, c, b.group), ...waterParts(b.document, c, b.group), await farGroundPart(b.document, c, b.group)];
      const outer = await outerPart(b.document, c, b.group);
      if (outer) parts.push(outer);
      for (const p of c.config.paving ?? []) parts.push(await pavingPart(c, b.group, p));
      // 远景剪影环：一排排沙丘 / 台地 / 雅丹退进雾里（farLayer.ts）
      const far = REDO_MAPS[id]?.look?.far;
      if (far) {
        const layer = createFarLayer({
          center: [c.spec.size[0] / 2, c.spec.size[1] / 2], baseY: c.field.baseY, wind: spec.wind,
          rows: far.rows, veils: far.veils, look: far.look,
        });
        b.group.add(layer.group);
        parts.push(layer);
      }
      const built = pending.get(id);
      pending.delete(id);
      for (const p of built?.pieces ?? []) {
        b.group.add(p.object);
        parts.push({ update: p.update?.bind(p), dispose: () => { p.object.removeFromParent(); p.dispose(); } });
      }
      // 特效（fx.ts）：沙脊吹沙、狼烟、尘卷风、落沙、贴地流沙、旗幡、落叶
      const live = c.spec;
      parts.push(...redoFx(b, live, live.rooms ? roomsFx(REDO_FX[id], live.rooms) : mapFx(REDO_FX[id], compactMapper(id)), c.field.baseY, c.terrain));
      const rock = toneTexture(await UnityLevelLibrary.loadTexture(LAYERS[3].url, true), ...layerTone(id)[3], layerTint(id)[3]);
      // 房间链：结界、清场、补给站的商人、金色裂缝和地窟（rooms/runtime.ts）。封石、洞顶用崖壁那一层的贴图（古城是夯土层，其余是岩层）
      if (live.rooms) {
        const k = live.rooms.theme === 'city' ? 2 : 3;
        const wall = k === 3 ? rock : toneTexture(await UnityLevelLibrary.loadTexture(LAYERS[k].url, true), ...layerTone(id)[k], layerTint(id)[k]);
        parts.push(...roomsParts(b, live, live.rooms, c.terrain, { texture: wall, tile: LAYERS[k].tile }));
      }
      parts.push(propAo(b.group, { texture: rock, tile: LAYERS[3].tile }));
      return parts;
    },
  };
}

/**
 * Tripo 件自带的 AO 贴图很重（平均只有 0.5–0.6），环境光再被它压掉一半：背光的夯土墙、店铺立面在游戏里发黑成深褐，
 * 概念图里背光面还看得清浅黄夯土和壁画（2026-11-28 游戏内复核 1-3）。场景里的件是异步载入的，头几秒每秒扫一遍，AO 减半
 */
const PROP_AO = 0.5;
/**
 * Tripo 岩件换上地形的岩层（2026-11-29 自查）：岩拱、雅丹这几件自带的底色贴图是糊的红白粗条纹（1-2 出口机位站在岩拱两条拱脚中间，
 * 两边是两大片模糊的红褐色块），旁边地形崖面是清楚的水平岩层，一张图两种画风。底色改成按世界坐标三向投影地形那张岩层图
 * （层理水平、和崖面同一个平铺尺寸、同一套调色），法线贴图照旧用件自己的（形体细节还在）
 */
/**
 * 个别 Tripo 件的固有色倍率（2026-11-29 自查）：佛龛崖壁（1-A）按 Tripo 管线压过彩度（v003 ×0.8），贴图仍偏橙红，进游戏后受光处色相 13–15、
 * 背光处是猪肝红（亮度 0.16、彩度 0.65）；概念图的千佛崖是被斜阳照亮的金赭砂岩（色相 25–28）→ 往黄里挪、提亮。只乘材质颜色，贴图不动
 */
const PROP_TINT: Record<string, [number, number, number]> = { SM_Tripo_DesertCliffNiches: [1.08, 1.4, 1.2] };
const ROCK_SKIN = new Set(['SM_Tripo_DesertRockArch', 'SM_Tripo_DesertYardangFleet', 'SM_Tripo_DesertYardangMedium', 'SM_Tripo_DesertYardangSmall']);
function rockSkinned(src: THREE.MeshStandardMaterial, rock: { texture: THREE.Texture; tile: number }): THREE.MeshStandardMaterial {
  const m = src.clone();
  m.map = rock.texture;
  m.onBeforeCompile = shader => {
    shader.uniforms.uRockTile = { value: 1 / rock.tile };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;\nvarying vec3 vRockN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRockN = mat3(modelMatrix) * objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;\nvarying vec3 vRockN;\nuniform float uRockTile;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += rockLift;')
      .replace('#include <map_fragment>', [
        // 地形的岩面在影里有一层暖色抬亮（stylizeTerrain 的 shadowTint），这几件是普通材质没有：拱脚内侧背光时黑成猪肝色（亮度 0.12–0.15、
        // 色相 9–11），概念图背光的崖壁还是暖橙（0.27–0.35、色相 18–20）→ 底色往橙里推一点 + 一层随岩色的暖自发光
        'vec3 rockLift = vec3(0.0);',
        '#ifdef USE_MAP',
        '  vec3 rockW = pow(abs(normalize(vRockN)), vec3(4.0));',
        '  rockW /= max(1e-4, rockW.x + rockW.y + rockW.z);',
        '  vec3 rockC = texture2D(map, vec2(vRockPos.z, vRockPos.y) * uRockTile).rgb * rockW.x',
        '    + texture2D(map, vRockPos.xz * uRockTile).rgb * rockW.y',
        '    + texture2D(map, vec2(vRockPos.x, vRockPos.y) * uRockTile).rgb * rockW.z;',
        '  diffuseColor.rgb *= rockC * vec3(1.18, 1.04, 0.9);',
        '  rockLift = rockC * vec3(0.3, 0.19, 0.11);',
        '#endif',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'desert-rock-skin';
  return m;
}
function propAo(group: THREE.Object3D, rock?: { texture: THREE.Texture; tile: number }): DesertPart {
  let wait = 0, left = 12;
  const done = new WeakSet<THREE.Material>();
  const skins = new Map<THREE.Material, THREE.MeshStandardMaterial>(), skinned = new WeakSet<THREE.Material>(), tinted = new WeakSet<THREE.Material>();
  return {
    update(dt: number): void {
      if (left <= 0 || (wait -= dt) > 0) return;
      wait = 1;
      left--;
      let root: THREE.Object3D = group;
      while (root.parent) root = root.parent;
      root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (rock && !Array.isArray(mesh.material) && (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial
          && ROCK_SKIN.has(mesh.name.replace(/_LOD\d+$/, '')) && !skinned.has(mesh.material)) {
          const src = mesh.material as THREE.MeshStandardMaterial;
          let skin = skins.get(src);
          if (!skin) {
            skin = rockSkinned(src, rock);
            skins.set(src, skin);
            skinned.add(skin);
          }
          mesh.material = skin;
        }
        const tint = PROP_TINT[mesh.name.replace(/_LOD\d+$/, '')];
        if (tint) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std.color || tinted.has(std)) continue;
          tinted.add(std);
          std.color.multiply(new THREE.Color(...tint));
        }
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std.aoMap || done.has(std)) continue;
          done.add(std);
          std.aoMapIntensity *= PROP_AO;
        }
      });
    },
    dispose(): void { left = 0; },
  };
}

/** 地形网格：高度场三角化 + 旧沙漠地形的四层贴图，权重图是白盒材质（分层图的 u 是镜像的、行从 z 大的一头起：整张倒过来） */
async function terrainPart(doc: UnitySceneDocument, c: CompiledMap, group: THREE.Group): Promise<DesertPart> {
  const n = c.field.n, src = c.control, data = new Uint8Array(src.length);
  for (let k = 0; k < n * n; k++) data.set(src.subarray((n * n - 1 - k) * 4, (n * n - k) * 4), k * 4);
  const control = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  control.magFilter = THREE.LinearFilter;
  control.minFilter = THREE.LinearFilter;
  control.colorSpace = THREE.NoColorSpace;
  control.needsUpdate = true;
  const raw = await Promise.all(LAYERS.map(l => UnityLevelLibrary.loadTexture(l.url, true)));
  const tone = layerTone(doc.id);
  const tint = layerTint(doc.id);
  const layers = raw.map((t, k) => toneTexture(t, ...tone[k], tint[k]));
  for (const layer of layers) { layer.anisotropy = 8; layer.needsUpdate = true; }
  // 着色器按 vMapUv 采样分层图：材质要挂一张 map 才有这个 varying
  const material = new THREE.MeshStandardMaterial({ map: control });
  // 暗部色调缺省比沙漠章原来的 [0.7, 0.64, 0.82] 暖一档：铺地在阴影里不发紫灰
  // 地形暗部色调缺省 [0.7, 0.65, 0.72] → [0.52, 0.62, 0.98]（2026-11-29 冷暖分离：原来偏暖紫，影子成了暖灰；概念图影子是冷的蓝灰。
  // 暗部 = 暗部色调 × 主光色 × 抬亮，主光挪到金色以后要更蓝才抵得掉）
  const style = terrainStyle(doc.id), shadow = REDO_MAPS[doc.id]?.look?.terrainShadow ?? ([0.52, 0.62, 0.98, 1] as [number, number, number, number]);
  // 陡坡三平面（2026-11-28 游戏内复核 1-1 ②）：雅丹陡壁、千佛崖、塌坑坑壁上分层权重混进了砾石 / 沙，从顶上往下投、被竖着拉成碎砾纹；
  // 打开后陡坡上的砾石 / 沙退给岩层（水平层理的岩层贴图三向投影），其余层也按三平面采样，不再拉长
  stylizeTerrain(material, { control, layers, tiles: LAYERS.map(l => l.tile) }, { ...style, shadowTint: shadow, steepTriplanar: true }, doc.environment);
  setStylizedEnvironment(doc.environment);
  const source = new THREE.Group();
  source.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
  // 可玩范围（外扩 24 m）照原样，走不到的外围沙山放稀（UnityTerrainMesh 的 TerrainDetail）
  const bounds = doc.bounds;
  const mesh = createUnityTerrainMesh(doc.heightfields[0], source, bounds ? { min: [bounds.min[0], bounds.min[2]], max: [bounds.max[0], bounds.max[2]] } : undefined);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  group.add(mesh);
  return {
    dispose(): void {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
      control.dispose();
    },
  };
}

/**
 * 中景地形环（maps.ts 的 outer，compile.ts buildOuter）：高度场外面一圈看得见走不到的台地 / 沙山，和地形同一套风格化四层材质
 * （陡坡三平面出岩层），离得远、不投影。高度场那一块挖掉（往里留一格压在高度场最外一圈底下，不留缝）
 */
async function outerPart(doc: UnitySceneDocument, c: CompiledMap, group: THREE.Group): Promise<DesertPart | null> {
  const o = c.outer;
  if (!o) return null;
  const n = o.n, data = new Uint8Array(o.control.length);
  for (let k = 0; k < n * n; k++) data.set(o.control.subarray((n * n - 1 - k) * 4, (n * n - k) * 4), k * 4);
  const control = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  control.magFilter = THREE.LinearFilter;
  control.minFilter = THREE.LinearFilter;
  control.colorSpace = THREE.NoColorSpace;
  control.needsUpdate = true;
  const raw = await Promise.all(LAYERS.map(l => UnityLevelLibrary.loadTexture(l.url, true)));
  const tone = layerTone(doc.id), tint = layerTint(doc.id);
  const layers = raw.map((t, k) => toneTexture(t, ...tone[k], tint[k]));
  const material = new THREE.MeshStandardMaterial({ map: control });
  const style = terrainStyle(doc.id), shadow = REDO_MAPS[doc.id]?.look?.terrainShadow ?? ([0.52, 0.62, 0.98, 1] as [number, number, number, number]);
  stylizeTerrain(material, { control, layers, tiles: LAYERS.map(l => l.tile) }, { ...style, shadowTint: shadow, steepTriplanar: true }, doc.environment);
  const source = new THREE.Group();
  source.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
  const mesh = createUnityTerrainMesh(o.heightfield, source);
  // 挖洞：四个角都落在高度场里（往里缩一格半）的格子不要
  const [W, D] = c.spec.size, [x0, , z0] = o.heightfield.origin, [sx, , sz] = o.heightfield.scale;
  const inside = (i: number, j: number): boolean => {
    const x = x0 + i * sx, z = z0 + j * sz;
    return x > -MARGIN + sx * 1.5 && x < W + MARGIN - sx * 1.5 && z > -MARGIN + sz * 1.5 && z < D + MARGIN - sz * 1.5;
  };
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (inside(i, j) && inside(i + 1, j) && inside(i, j + 1) && inside(i + 1, j + 1)) continue;
    const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
    idx.push(a, cc, b, b, cc, d);
  }
  mesh.geometry.setIndex(idx);
  mesh.name = 'Terrain_Outer';
  mesh.position.y = -0.06;
  mesh.receiveShadow = true;
  group.add(mesh);
  return {
    dispose(): void {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
      control.dispose();
    },
  };
}

/**
 * 画面上的水面：白盒的水面多边形铺成一张平面（水体盒管玩法，这张只管看）。1-4 的叫 CrescentSpring Surface——
 * UnityWaterView 按这个名字找到它，旱魃吸干泉水时让它跟着水位落下去、见底时藏起来。
 */
function waterParts(doc: UnitySceneDocument, c: CompiledMap, group: THREE.Group): DesertPart[] {
  return (c.spec.water ?? []).map((w, k) => {
    const shape = new THREE.Shape(w.pts.map(p => new THREE.Vector2(p[0], -p[1])));
    // ShapeGeometry 在 XY 平面：绕 x 转 −90° 放平（y 取反抵掉，z = 白盒的 z）
    const geometry = new THREE.ShapeGeometry(shape, 8).rotateX(-Math.PI / 2);
    const source = new THREE.MeshStandardMaterial();
    source.userData = {
      unityShader: 'Spiritfire/Water',
      // 泉水：浅处青绿、深处蓝，全画面唯一的冷色
      // 反射色（_AmbientColor，再乘环境光强度）给天的淡青（2026-11-29 自查）：缺省取环境光的地平线色——1-4 是暖米色 × 2.2，
      // 观景台斜着看下去菲涅尔占了大半，泉水被冲成发白的米灰；概念图泉水是一汪青绿
      unityColors: { _ShallowColor: [0.16, 0.76, 0.66, 0.6], _DeepColor: [0.03, 0.4, 0.44, 0.92], _AmbientColor: [0.2, 0.33, 0.4, 1] },
      unityFloats: { _Alpha: 0.85, _WaveScale: 3, _WaveSpeed: 0.5, _WaveHeight: 0.02, _Sparkle: 1.2 },
    };
    const material = createUnityWaterMaterial(source, doc.environment);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = c.spec.id === '1-4' ? `CrescentSpring Surface ${k + 1}` : `Water Surface ${k + 1}`;
    mesh.position.y = w.level;
    mesh.renderOrder = 2;
    group.add(mesh);
    return {
      update(_dt: number, t: number): void { material.uniforms.uTime.value = t; },
      dispose(): void { mesh.removeFromParent(); geometry.dispose(); material.dispose(); },
    };
  });
}

/** 调色：play.ts 里旧场景 Volume 的结果打底，这张图 look.grade 里给了的组件参数逐项盖上去 */
/**
 * 全章共用的调色（各图 look.grade 可以再盖）：暗前景（2026-11-29 自查）——概念图 631 构图的前景大多落在影里，
 * 五张图 27 个机位画面底部 15% / 中景的亮度比平均 0.73，游戏 0.94（加了以后 0.82）。下沿压暗 25%、去一点饱和、偏冷，到画面 45% 高处收掉，枪模不压
 */
// 暗调偏冷（2026-11-29 冷暖分离，docs/art/stylized-level-art.md 2.3）：分离色调——暗部往蓝压，亮部留给金色主光
const CHAPTER_GRADE: VolumeOverrides = {
  // 暗前景色调 [0.93, 0.96, 1.04] → [0.95, 0.96, 1.0]、暗调范围 0.3 → 0.12（线性亮度）：0.3 时受光的中间调路面也被压蓝，
  // 橙褐 + 蓝 = 紫灰（1-1 出生路面色相 21 → 15、1-A ④ 21 → 10）——只冷真正的影子
  GroundShade: { intensity: 0.25, height: 0.45, desaturate: 0.2, tint: [0.95, 0.96, 1.0, 1] },
  ShadowsMidtonesHighlights: { shadows: [0.93, 0.98, 1.1, 0], shadowsEnd: 0.12 },
};
function mergeGrade(base: VolumeOverrides | undefined, over: VolumeOverrides | undefined): VolumeOverrides | undefined {
  if (!over) return base;
  const out: Record<string, Record<string, unknown>> = structuredClone((base ?? {}) as Record<string, Record<string, unknown>>);
  for (const [k, v] of Object.entries(over)) out[k] = { ...(out[k] ?? {}), ...(v as Record<string, unknown>) };
  return out as VolumeOverrides;
}

/**
 * 远景地面：图外地形最外一圈收回到 baseY，接一大片同高的沙地一直铺到相机远裁面之外（远景剪影的脚下雾融进它在远处的雾色）。
 * 沙层贴图按 9 m 一张平铺；只受光、不投影。
 */
/** 石板铺地：矩形里按 1 m 一格贴着地形铺一张面片（抬 3 cm、多边形偏移防闪），石板贴图按 tile 米平铺 */
async function pavingPart(c: CompiledMap, group: THREE.Group, p: { rect: [number, number, number, number]; tile?: number }): Promise<DesertPart> {
  const [x0, z0, x1, z1] = p.rect, tile = p.tile ?? 4;
  const nx = Math.max(1, Math.round(x1 - x0)), nz = Math.max(1, Math.round(z1 - z0));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
      pos.push(x, c.terrain.groundAt(x, z) + 0.03, z);
      uv.push(x / tile, -z / tile);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + nx + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const tex = await UnityLevelLibrary.loadTexture('assets/desert/terrain/paving.webp', true);
  const map = tex.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;
  // 地形是风格化材质（暗部偏暖、抬亮 0.22），这张面片是普通材质：阴影里只吃到偏蓝的天光、发蓝黑 → 按贴图色加一点暖的自发光补暗部
  const material = new THREE.MeshStandardMaterial({
    map, roughness: 1, metalness: 0, emissiveMap: map, emissive: new THREE.Color(0.24, 0.2, 0.16),
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'Redo_Paving';
  mesh.receiveShadow = true;
  group.add(mesh);
  return { dispose: () => { mesh.removeFromParent(); geo.dispose(); material.dispose(); map.dispose(); } };
}

async function farGroundPart(doc: UnitySceneDocument, c: CompiledMap, group: THREE.Group): Promise<DesertPart> {
  const size = 7000;
  const sand = toneTexture(await UnityLevelLibrary.loadTexture(LAYERS[0].url, true), ...layerTone(doc.id)[0], layerTint(doc.id)[0]).clone();
  sand.wrapS = sand.wrapT = THREE.RepeatWrapping;
  sand.repeat.set(size / LAYERS[0].tile, size / LAYERS[0].tile);
  sand.needsUpdate = true;
  const material = createStylizedLit(new THREE.MeshStandardMaterial({ map: sand, roughness: 1, metalness: 0 }), doc.environment);
  // 只铺在高度场外面：中间挖掉高度场那一块（往里缩 1 m，钻到高度场最外一圈底下，不留缝）。
  // 不挖的话这张平面会从低处穿出来（1-4 的泉、1-A 的河床都比远景地面低），把泉水和盆底盖住
  // 有中景地形环时洞开到环的外沿（环的最外一圈已经收回到 baseY）
  const [W, D] = c.spec.size, M = MARGIN + (c.outer?.reach ?? 0) - 1, half = size / 2, cx = W / 2, cz = D / 2;
  const shape = new THREE.Shape([new THREE.Vector2(-half, -half), new THREE.Vector2(half, -half), new THREE.Vector2(half, half), new THREE.Vector2(-half, half)]);
  // ShapeGeometry 在 XY 平面、绕 x 转 −90° 放平：平面上的 (x, y) → 世界 (x, 0, −y)
  shape.holes.push(new THREE.Path([
    new THREE.Vector2(-M - cx, -(-M - cz)), new THREE.Vector2(-M - cx, -(D + M - cz)), new THREE.Vector2(W + M - cx, -(D + M - cz)), new THREE.Vector2(W + M - cx, -(-M - cz)),
  ]));
  const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  // ShapeGeometry 的 uv = 顶点坐标（米）：换成 0..1，沙层贴图按 repeat 平铺
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + half) / size, (uv.getY(i) + half) / size);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Far Ground';
  mesh.position.set(cx, c.field.baseY - 0.05, cz);
  mesh.receiveShadow = true;
  group.add(mesh);
  return {
    dispose(): void {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      sand.dispose();
    },
  };
}
