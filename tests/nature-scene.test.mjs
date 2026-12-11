// 现行发布契约（art/README.md，2026-10-25 起）：每个资产只有一级 LOD（<资产ID>_LOD0），不减面，面数只记录、不是闸门。
// 「actual / published」开头的用例读 public/assets 里真正发布的 GLB（tests/published-glb.mjs，照文件声明的压缩解码），
// 并断言每件只有 LOD0；贴图 1024² / ORM 打包、900 KiB 文件预算、Hunyuan 来源登记照旧断言。
// 删掉的断言（只对多级 LOD 有意义）：三级节点齐全、各级面数预算（5000 / 1600 / 500）、面数逐级递减、
// 切换距离 [0, 18, 42]、远景必须用 LOD2（现在是「最后一级」，也就是 LOD0）。
// 2026-12-11：旧地图的场景布景（SceneDressing / SceneBackdrop / ScenePropFit）随手写白盒、程序化地图一起删了，测它们的用例
// （落地与碰撞包络、视觉上限、远景岩壁、近景 LOD 切换）跟着删；这里只留这六件环境资产的发布 / 来源登记，和手绘表面处理（details-lab 的道具检视还在用）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { loadPublished, singleLodViolations, toGeometry } from './published-glb.mjs';

// Published-asset checks intentionally require all three manifest entries. Before
// publication, run only: node --test --test-name-pattern="bounds-only|fixture|painted" tests/nature-scene.test.mjs
// Fresh clones use tracked metadata, small generation graphs and runtime GLBs.
// ART_LOCAL_SOURCE_AUDIT=1 additionally verifies ignored highpolys and input PNGs.
const localSourceAudit = process.env.ART_LOCAL_SOURCE_AUDIT === '1';
const ids = ['SM_Env_DesertSandstone', 'SM_Env_FrostPine', 'SM_Env_InfernoBasalt'];
const bindings = ['desert.rock', 'frost.pine', 'inferno.rock'];
const landmarkIds = ['SM_Env_DesertRuin', 'SM_Env_FrostWayshrine', 'SM_Env_InfernoFoundry'];
const environmentIds = [...ids, ...landmarkIds];
const environmentBindings = [...bindings, 'desert.landmark', 'frost.landmark', 'inferno.landmark'];
const manifest = JSON.parse(await readFile(new URL('../public/assets/manifest.json', import.meta.url), 'utf8')).assets;
const json = async url => JSON.parse(await readFile(url, 'utf8'));
const sourceFile = (id, relative) => new URL(`../art/source/props/${id}/${relative}`, import.meta.url);
const stageVersion = (state, name, version) => {
  const stage = state.stages[name];
  const record = stage?.versions.find(v => v.version === (version ?? stage.current));
  assert.ok(record, `${state.id}: missing ${name} provenance`);
  return record;
};
function highpolyFile(record, name) {
  const file = record.files[name];
  assert.ok(file, `missing registered Hunyuan source: ${name}`);
  assert.equal(file.path, `02_highpoly/${name}`, `${name}: unexpected source path`);
  assert.match(file.sha256, /^[0-9a-f]{64}$/, `${name}: missing SHA-256 provenance`);
  return file;
}
const dataModule = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
async function tsModule(path, imports = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'), { mode: 'transform' });
  for (const [key, value] of Object.entries(imports)) source = source.replaceAll(`'${key}'`, `'${value}'`);
  source = source.replaceAll("'three'", `'${new URL('../node_modules/three/build/three.module.js', import.meta.url).href}'`);
  return dataModule(source);
}
const { applyHandPaintedEnvironment } = await import(await tsModule('../src/world/SceneSurfaceMaterial.ts'));

function glbDocument(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
  const document = JSON.parse(bytes.subarray(20, 20 + length));
  assert.equal(bytes.readUInt32LE(24 + length), 0x004e4942);
  return { document, bin: bytes.subarray(28 + length) };
}


function imageDimensions(document, bin, index) {
  const image = document.images[index], view = document.bufferViews[image.bufferView];
  const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  if (image.mimeType === 'image/png') {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  assert.equal(image.mimeType, 'image/webp');
  return webpDimensions(bytes);
}

// https://developers.google.com/speed/webp/docs/riff_container
function webpDimensions(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const end = bytes.readUInt32LE(4) + 8;
  assert.ok(end <= bytes.length, 'truncated WebP container');
  for (let offset = 12; offset + 8 <= end;) {
    const kind = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4);
    const payload = offset + 8;
    assert.ok(payload + length <= end, 'truncated WebP chunk');
    if (kind === 'VP8X') {
      assert.ok(length >= 10);
      return { width: 1 + bytes.readUIntLE(payload + 4, 3), height: 1 + bytes.readUIntLE(payload + 7, 3) };
    }
    if (kind === 'VP8L') {
      assert.ok(length >= 5); assert.equal(bytes[payload], 0x2f);
      const dimensions = bytes.readUInt32LE(payload + 1);
      return { width: 1 + (dimensions & 0x3fff), height: 1 + ((dimensions >>> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') {
      assert.ok(length >= 10);
      assert.equal(bytes.subarray(payload + 3, payload + 6).toString('hex'), '9d012a');
      return { width: bytes.readUInt16LE(payload + 6) & 0x3fff, height: bytes.readUInt16LE(payload + 8) & 0x3fff };
    }
    offset = payload + length + (length % 2);
  }
  assert.fail('WebP has no supported dimension header');
}

function textureImage(document, index) {
  const texture = document.textures[index];
  const image = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
  assert.ok(Number.isInteger(image) && image >= 0 && image < document.images.length, 'texture image source missing');
  return image;
}

const actualAssets = new Map();
async function publishedAssets(selected = ids) {
  for (const id of selected) assert.ok(manifest[id], `${id}: publish the generated asset before running this check`);
  const missing = selected.filter(id => !actualAssets.has(id));
  if (!missing.length) return actualAssets;
  for (const id of missing) {
    const published = await loadPublished(id);
    assert.deepEqual(singleLodViolations(published), []);
    const bytes = published.bytes, { document, bin } = glbDocument(bytes);
    const maps = document.images.map((_, i) => new THREE.Texture(imageDimensions(document, bin, i)));
    const materials = document.materials.map(m => new THREE.MeshStandardMaterial({
      map: maps[textureImage(document, m.pbrMetallicRoughness.baseColorTexture.index)],
      normalMap: maps[textureImage(document, m.normalTexture.index)],
      roughnessMap: maps[textureImage(document, m.pbrMetallicRoughness.metallicRoughnessTexture.index)],
    }));
    const lods = published.lods.map(({ name, primitives, matrix }) => {
      assert.equal(primitives.length, 1, `${name}: one material, one primitive`);
      const mesh = new THREE.Mesh(toGeometry(primitives[0]), materials[primitives[0].material]);
      mesh.name = name;
      mesh.applyMatrix4(matrix); mesh.updateMatrixWorld(true);
      return mesh;
    });
    actualAssets.set(id, { id, entry: manifest[id], lods, bytes, document, bin, maps, materials });
  }
  return actualAssets;
}

test('bounds-only references contain dimensions and never create a procedural blockout mesh', async () => {
  for (const id of environmentIds) {
    const state = await json(sourceFile(id, 'asset.json'));
    const record = stageVersion(state, 'blockout', manifest[id]?.version.blockout);
    assert.equal(record.reference_mode, 'bounds_only');
    assert.equal(record.geometry_created, false);
    assert.ok(Object.keys(record.files).every(name => !/\.(glb|gltf|blend|obj|ply|fbx|stl)$/i.test(name)));
    const meta = await json(sourceFile(id, record.files[`BO_${id}_v${String(record.version).padStart(3, '0')}.json`].path));
    assert.equal(meta.reference_mode, 'bounds_only');
    assert.deepEqual(meta.joints, []);
    assert.equal(meta.bounds.min[1], 0);
    assert.ok(meta.bounds.max.every((v, axis) => Number.isFinite(v) && v > meta.bounds.min[axis]));
    assert.ok((await readdir(sourceFile(id, '00_blockout/'))).every(name => !/\.(glb|gltf|blend|obj|ply|fbx|stl)$/i.test(name)), `${id}: unexpected artistic blockout`);
  }
});

test('published nature and landmark assets meet single-LOD, 1024 PBR, file budget and local Hunyuan provenance', async () => {
  const assets = await publishedAssets(environmentIds);
  let totalBytes = 0;
  for (const [i, id] of environmentIds.entries()) {
    const asset = assets.get(id), { entry, document, bytes, bin } = asset;
    assert.equal(entry.kind, 'static'); assert.equal(entry.class, 'nature_prop');
    assert.deepEqual(entry.bind, { source: 'scene', id: environmentBindings[i] });
    assert.deepEqual(entry.lodDistance, [0]);
    assert.equal(bytes.length, entry.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
    assert.ok(bytes.length <= 900 * 1024, `${id}: exceeds 900KiB`); totalBytes += bytes.length;
    assert.equal(asset.lods.length, 1); assert.equal(document.meshes.length, 1);
    assert.equal(document.skins?.length ?? 0, 0);
    const triangles = asset.lods.map(m => m.geometry.index.count / 3);
    for (const [lod, count] of triangles.entries()) assert.ok(count > 0, `${id}/LOD${lod}: ${count} triangles`);
    for (const m of document.materials) {
      assert.equal(m.alphaMode ?? 'OPAQUE', 'OPAQUE', `${id}: foliage must use solid geometry`);
      const pbr = m.pbrMetallicRoughness;
      assert.ok(pbr.baseColorTexture && pbr.metallicRoughnessTexture && m.normalTexture && m.occlusionTexture, `${id}: missing PBR channel`);
      assert.equal(pbr.metallicRoughnessTexture.index, m.occlusionTexture.index, `${id}: ORM packing changed`);
    }
    assert.equal(document.images.length, 3);
    document.images.forEach((_, index) => assert.deepEqual(imageDimensions(document, bin, index), { width: 1024, height: 1024 }));
    const state = await json(sourceFile(id, 'asset.json'));
    const build = stageVersion(state, 'build', entry.version.build);
    assert.equal(build.from.highpoly, entry.version.highpoly);
    assert.equal(build.from.blockout, entry.version.blockout);
    assert.equal(build.from.concept, entry.version.concept);
    const hp = stageVersion(state, 'highpoly', entry.version.highpoly);
    assert.notEqual(hp.quality_status, 'failed', `${id}: interrupted inference became a published mesh`);
    for (const failed of state.stages.highpoly.versions.filter(version => version.quality_status === 'failed')) {
      assert.notEqual(failed.version, hp.version);
      for (const file of Object.values(failed.files).filter(file => /_(graph|failure)\.json$/.test(file.path))) {
        assert.equal(createHash('sha256').update(await readFile(sourceFile(id, file.path))).digest('hex'), file.sha256,
          `${id}: failed inference evidence changed`);
      }
    }
    assert.equal(hp.from_concept, entry.version.concept);
    assert.match(hp.tool, /Hunyuan3D/); assert.match(hp.checkpoint, /hunyuan[_-]?3d/i);
    assert.deepEqual(entry.generator, { tool: hp.tool, mode: hp.mode, checkpoint: hp.checkpoint });
    assert.equal(entry.license, hp.license, `${id}: published license differs from the actual generator`);
    assert.notEqual(build.quality_status, 'failed', `${id}: rejected build became a runtime asset`);
    assert.ok(hp.comfyui && /cuda.*NVIDIA/i.test(hp.gpu), `${id}: local ComfyUI/GPU provenance missing`);
    const stem = `HP_${id}_v${String(hp.version).padStart(3, '0')}`;
    const graphFile = highpolyFile(hp, `${stem}_graph.json`);
    const graphBytes = await readFile(sourceFile(id, graphFile.path));
    assert.equal(createHash('sha256').update(graphBytes).digest('hex'), graphFile.sha256);
    const graph = JSON.parse(graphBytes);
    assert.ok(Object.values(graph).some(n => /Hunyuan3D/i.test(n.class_type)), `${id}: missing Hunyuan generation graph`);
    assert.ok(Object.values(graph).some(n => n.inputs?.ckpt_name === hp.checkpoint));
    const inputNames = hp.mode === 'multiview'
      ? ['front', 'left', 'back', 'right'].map(view => `${stem}_input_${view}.png`)
      : [`${stem}_input.png`];
    const inputFiles = inputNames.map(name => highpolyFile(hp, name));
    if (id === ids[1]) {
      assert.ok(hp.version > 1, 'the rejected single-view pine was published again');
      assert.equal(hp.mode, 'multiview');
    }
    if (hp.mode === 'multiview') {
      const conditioning = Object.entries(graph).find(([, node]) => node.class_type === 'Hunyuan3Dv2ConditioningMultiView');
      assert.ok(conditioning, `${id}: graph has no four-view conditioning`);
      const sampler = Object.values(graph).find(node => node.class_type === 'KSampler');
      assert.deepEqual(sampler?.inputs.positive, [conditioning[0], 0]);
      assert.deepEqual(sampler?.inputs.negative, [conditioning[0], 1]);
      const loaders = new Set();
      for (const view of ['front', 'left', 'back', 'right']) {
        const encoding = graph[conditioning[1].inputs[view]?.[0]];
        assert.equal(encoding?.class_type, 'CLIPVisionEncode', `${id}: ${view} is not encoded into conditioning`);
        const loaderId = encoding.inputs.image?.[0], loader = graph[loaderId];
        assert.equal(loader?.class_type, 'LoadImage', `${id}: missing connected ${view} image`);
        assert.equal(loader.inputs.image.split('/').at(-1), `${stem}_input_${view}.png`);
        loaders.add(loaderId);
      }
      assert.equal(loaders.size, 4, `${id}: must condition on four distinct view images`);
    }
    const hpFile = highpolyFile(hp, `${stem}.glb`);
    if (localSourceAudit) {
      for (const input of inputFiles) {
        const bytes = await readFile(sourceFile(id, input.path));
        assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert.equal(createHash('sha256').update(bytes).digest('hex'), input.sha256);
      }
      assert.equal(createHash('sha256').update(await readFile(sourceFile(id, hpFile.path))).digest('hex'), hpFile.sha256);
    }
    const reference = stageVersion(state, 'blockout', entry.version.blockout).bounds;
    for (const mesh of asset.lods) {
      const bounds = new THREE.Box3(), positions = mesh.geometry.getAttribute('position'), vertex = new THREE.Vector3();
      for (let index = 0; index < positions.count; index++) bounds.expandByPoint(vertex.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld));
      for (const [axis, key] of ['x', 'y', 'z'].entries()) assert.ok(bounds.max[key] - bounds.min[key] >=
        (reference.max[axis] - reference.min[axis]) * .25 - 1e-6, `${id}/${mesh.name}: thin generated geometry violates the volume minimum`);
    }
  }
  assert.ok(totalBytes <= environmentIds.length * 900 * 1024, 'combined environment assets exceed their file budget');
});

test('rejected thin pine retains failed validation evidence and stays unpublished', async () => {
  const id = ids[1], state = await json(sourceFile(id, 'asset.json'));
  const failedBuild = stageVersion(state, 'build', 1);
  assert.equal(failedBuild.quality_status, 'failed');
  assert.ok(failedBuild.quality_errors.some(error => /自然三维体量 Z/.test(error)));
  const original = stageVersion(state, 'validate', 1);
  assert.equal(original.from_build, 1); assert.equal(original.passed, true);
  const failed = state.stages.validate.versions.find(version => version.from_build === 1 && version.passed === false);
  assert.ok(failed && failed.errors > 0, 'thin-pine failure record was lost');
  const originalFile = Object.values(original.files)[0], failedFile = Object.values(failed.files)[0];
  assert.notEqual(originalFile.path, failedFile.path, 'failure revalidation overwrote original QA evidence');
  for (const file of [originalFile, failedFile]) {
    assert.equal(createHash('sha256').update(await readFile(sourceFile(id, file.path))).digest('hex'), file.sha256);
  }
  const report = await json(sourceFile(id, failedFile.path));
  assert.ok(report.some(check => check.level === 'error' && /自然三维体量 Z/.test(check.check)));
  if (manifest[id]) {
    assert.ok(manifest[id].version.highpoly > 1 && manifest[id].version.build > 1, 'rejected pine v001 became published');
  }
  const config = (await readFile(new URL('../art/pipeline/pipeline.toml', import.meta.url), 'utf8'))
    .split('[classes.nature_prop]')[1].split(/\n\[/)[0];
  assert.ok(Number(/min_reference_span_fraction\s*=\s*([\d.]+)/.exec(config)?.[1]) >= .25,
    'natural assets lost their automatic thin-geometry rejection');
});

test('WebP header fixture reads VP8, VP8L and VP8X dimensions and extension-only image sources', () => {
  for (const [width, height] of [[1024, 1024], [1537, 769]]) for (const kind of ['VP8 ', 'VP8L', 'VP8X']) {
    const payload = Buffer.alloc(kind === 'VP8L' ? 5 : 10);
    if (kind === 'VP8 ') {
      Buffer.from('9d012a', 'hex').copy(payload, 3);
      payload.writeUInt16LE(width | 0xc000, 6); payload.writeUInt16LE(height | 0x4000, 8);
    } else if (kind === 'VP8L') {
      payload[0] = 0x2f;
      payload.writeUInt32LE(((width - 1) | ((height - 1) << 14) | (1 << 28)) >>> 0, 1);
    } else {
      payload.writeUIntLE(width - 1, 4, 3); payload.writeUIntLE(height - 1, 7, 3);
    }
    // A leading odd-sized unknown chunk verifies RIFF padding before the dimension chunk.
    const bytes = Buffer.alloc(12 + 10 + 8 + payload.length + payload.length % 2);
    bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WEBP', 8);
    bytes.write('TEST', 12); bytes.writeUInt32LE(1, 16);
    bytes.write(kind, 22); bytes.writeUInt32LE(payload.length, 26); payload.copy(bytes, 30);
    assert.deepEqual(webpDimensions(bytes), { width, height });
    const document = { images: [{ mimeType: 'image/webp', bufferView: 0 }],
      bufferViews: [{ byteLength: bytes.length }], textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }] };
    assert.equal(textureImage(document, 0), 0);
    assert.deepEqual(imageDimensions(document, bytes, textureImage(document, 0)), { width, height });
  }
});

// 原来经 SceneDressing 测（场景布景给每件资产克隆材质再上手绘处理）；布景删了，直接测处理本身——同样的数值断言
test('painted finish changes only the six environment assets and preserves shared ORM maps and legacy metal', () => {
  const legacyId = 'SM_Prop_DesertReliquary';
  for (const id of [...environmentIds, legacyId]) {
    const packed = new THREE.Texture(), normal = new THREE.Texture();
    const copy = new THREE.MeshStandardMaterial({ roughness: .7, metalness: .6,
      roughnessMap: packed, metalnessMap: packed, normalMap: normal, normalScale: new THREE.Vector2(.8, .8) });
    let disposed = 0;
    for (const resource of [packed, normal]) resource.addEventListener('dispose', () => disposed++);
    applyHandPaintedEnvironment(copy, id);
    assert.equal(copy.normalMap, normal);
    assert.equal(copy.metalnessMap, packed);
    if (id === legacyId) {
      assert.equal(copy.roughnessMap, packed); assert.equal(copy.roughness, .7);
      assert.equal(copy.metalness, .6); assert.deepEqual(copy.normalScale.toArray(), [.8, .8]);
    } else {
      assert.equal(copy.roughnessMap, null, 'packed green channel must not restore glossy surface patches');
      assert.ok(copy.roughness >= .82); assert.equal(copy.metalness, 0);
      assert.deepEqual(copy.normalScale.toArray(), [.22, .22]);
    }
    assert.equal(disposed, 0, 'the finish must not dispose the library\'s shared maps');
    copy.dispose(); packed.dispose(); normal.dispose();
  }
});
