/** Real published Hunyuan art regressions. All nine assets are required; no skips. */
// 现行发布契约（art/README.md，2026-10-25 起）：每个资产只有一级 LOD（<资产ID>_LOD0），不减面，面数只记录、不是闸门。
// 读发布的 GLB 走 tests/published-glb.mjs（照文件声明的压缩解码，每件断言只有 LOD0）。1024² PBR、900 KiB、Hunyuan 来源登记照旧断言。
// 2026-12-11：旧地图的场景布景（SceneArchitecture / AdventureTerrain）随手写白盒、程序化地图一起删了，测它们摆放的三条用例
// （门洞净空、实例包围盒 = 碰撞包络、断崖共享资源）跟着删；这里只留九件建筑 / 断崖资产本身的发布与来源登记。
// 删掉的断言（只对多级 LOD 有意义）：三级节点齐全、各级面数预算（5000 / 1600 / 500）、面数逐级递减、
// 切换距离 [0, 18, 42]、巨崖近景用 LOD1 / 远景 42 m 换 LOD2（现在近远都是 LOD0，只有一档）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { loadPublished, singleLodViolations, toGeometry } from './published-glb.mjs';

const themes = ['desert', 'frost', 'inferno'];
const prefixes = ['Desert', 'Frost', 'Inferno'];
const ids = prefixes.flatMap(prefix => ['Wall', 'Gate', 'Cliff'].map(kind => `SM_Env_${prefix}${kind}`));
const manifest = JSON.parse(await readFile(new URL('../public/assets/manifest.json', import.meta.url), 'utf8')).assets;
const sourceFile = (id, relative) => new URL(`../art/source/props/${id}/${relative}`, import.meta.url);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const localSourceAudit = process.env.ART_LOCAL_SOURCE_AUDIT === '1';
function documentOf(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF'); assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a); assert.equal(bytes.readUInt32LE(24 + length), 0x004e4942);
  return { document: JSON.parse(bytes.subarray(20, 20 + length)), bin: bytes.subarray(28 + length) };
}
function imageDimensions(document, bin, index) {
  const image = document.images[index], view = document.bufferViews[image.bufferView];
  assert.ok(view, 'all runtime texture bytes must be embedded');
  const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  if (image.mimeType === 'image/png') {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  assert.equal(image.mimeType, 'image/webp');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const end = bytes.readUInt32LE(4) + 8; assert.ok(end <= bytes.length);
  for (let offset = 12; offset + 8 <= end;) {
    const kind = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), payload = offset + 8;
    assert.ok(payload + length <= end);
    if (kind === 'VP8X') return [1 + bytes.readUIntLE(payload + 4, 3), 1 + bytes.readUIntLE(payload + 7, 3)];
    if (kind === 'VP8L') {
      assert.equal(bytes[payload], 0x2f); const size = bytes.readUInt32LE(payload + 1);
      return [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
    }
    if (kind === 'VP8 ') {
      assert.equal(bytes.subarray(payload + 3, payload + 6).toString('hex'), '9d012a');
      return [bytes.readUInt16LE(payload + 6) & 0x3fff, bytes.readUInt16LE(payload + 8) & 0x3fff];
    }
    offset = payload + length + (length % 2);
  }
  assert.fail('missing supported image header');
}
function textureImage(document, index) {
  const texture = document.textures[index], image = texture.extensions?.EXT_texture_webp?.source ?? texture.source;
  assert.ok(Number.isInteger(image) && image >= 0 && image < document.images.length); return image;
}
const loaded = new Map();
async function publishedAssets(selected) {
  for (const id of selected) assert.ok(manifest[id], `${id}: publish the approved local Hunyuan asset before final validation`);
  for (const id of selected.filter(id => !loaded.has(id))) {
    const published = await loadPublished(id);
    assert.deepEqual(singleLodViolations(published), []);
    const entry = manifest[id], bytes = published.bytes, { document, bin } = documentOf(bytes);
    const maps = document.images.map((_, i) => {
      const [width, height] = imageDimensions(document, bin, i); return new THREE.Texture({ width, height });
    });
    const materials = document.materials.map(m => new THREE.MeshStandardMaterial({
      map: maps[textureImage(document, m.pbrMetallicRoughness.baseColorTexture.index)],
      normalMap: maps[textureImage(document, m.normalTexture.index)],
      roughnessMap: maps[textureImage(document, m.pbrMetallicRoughness.metallicRoughnessTexture.index)],
    }));
    const lods = published.lods.map(({ name, primitives, matrix }) => {
      assert.equal(primitives.length, 1, `${name}: one material, one primitive`);
      const mesh = new THREE.Mesh(toGeometry(primitives[0]), materials[primitives[0].material]);
      mesh.name = name; mesh.applyMatrix4(matrix); mesh.updateMatrixWorld(true); return mesh;
    });
    loaded.set(id, { id, entry, bytes, document, bin, maps, materials, lods });
  }
  return loaded;
}
function stageVersion(state, name, version) {
  const record = state.stages[name]?.versions.find(r => r.version === version);
  assert.ok(record, `${state.id}: missing ${name} version ${version}`); return record;
}
async function verifyFile(id, file) {
  assert.match(file.sha256, /^[0-9a-f]{64}$/); assert.equal(digest(await readFile(sourceFile(id, file.path))), file.sha256, `${id}: changed ${file.path}`);
}

test('nine actual published buildings and cliffs meet single-LOD/PBR budgets and unwaived local Hunyuan provenance', async () => {
  const assets = await publishedAssets(ids);
  for (const id of ids) {
    const { entry, bytes, document, bin, lods } = assets.get(id);
    assert.equal(entry.kind, 'static'); assert.equal(entry.class, 'nature_prop'); assert.equal(entry.keepGlow, 'none');
    const theme = themes[prefixes.findIndex(prefix => id.includes(prefix))], kind = id.replace(/^SM_Env_(Desert|Frost|Inferno)/, '').toLowerCase();
    assert.deepEqual(entry.bind, { source: 'scene', id: `${theme}.${kind}` }); assert.deepEqual(entry.lodDistance, [0]);
    assert.equal(bytes.length, entry.bytes); assert.equal(digest(bytes), entry.sha256); assert.ok(bytes.length <= 900 * 1024, `${id}: exceeds 900KiB`);
    assert.equal(document.meshes.length, 1); assert.equal(lods.length, 1); assert.equal(document.materials.length, 1); assert.equal(document.skins?.length ?? 0, 0);
    const counts = lods.map(m => m.geometry.index.count / 3);
    for (const [lod, count] of counts.entries()) {
      assert.ok(count > 0, `${id}/LOD${lod}: ${count} triangles`);
      assert.ok(lods[lod].geometry.getAttribute('normal') && lods[lod].geometry.getAttribute('uv'));
      const node = document.nodes.find(n => n.name === `${id}_LOD${lod}`);
      const primitive = document.meshes[node.mesh].primitives;
      assert.equal(primitive.length, 1); assert.equal(primitive[0].material, 0);
    }
    const material = document.materials[0], pbr = material.pbrMetallicRoughness;
    assert.equal(material.alphaMode ?? 'OPAQUE', 'OPAQUE');
    assert.ok(pbr.baseColorTexture && pbr.metallicRoughnessTexture && material.normalTexture && material.occlusionTexture);
    assert.equal(pbr.metallicRoughnessTexture.index, material.occlusionTexture.index);
    assert.equal(document.images.length, 3);
    document.images.forEach((_, index) => assert.deepEqual(imageDimensions(document, bin, index), [1024, 1024]));
    const state = JSON.parse(await readFile(sourceFile(id, 'asset.json'), 'utf8'));
    const blockout = stageVersion(state, 'blockout', entry.version.blockout), concept = stageVersion(state, 'concept', entry.version.concept);
    const hp = stageVersion(state, 'highpoly', entry.version.highpoly), build = stageVersion(state, 'build', entry.version.build);
    assert.equal(blockout.reference_mode, 'bounds_only'); assert.equal(blockout.geometry_created, false);
    assert.ok((await readdir(sourceFile(id, '00_blockout/'))).every(name => !/\.(glb|gltf|blend|obj|ply|fbx|stl)$/i.test(name)), `${id}: procedural artistic reference created`);
    assert.equal(concept.from_blockout, blockout.version); assert.equal(concept.review?.verdict, 'approved');
    assert.equal(hp.from_concept, concept.version); assert.notEqual(hp.quality_status, 'failed');
    assert.match(hp.tool, /Hunyuan3D/); assert.match(hp.checkpoint, /hunyuan[_-]?3d/i); assert.ok(['single', 'multiview'].includes(hp.mode));
    assert.ok(hp.comfyui && /cuda.*NVIDIA/i.test(hp.gpu), `${id}: local ComfyUI GPU provenance missing`);
    assert.deepEqual(entry.generator, { tool: hp.tool, mode: hp.mode, checkpoint: hp.checkpoint }); assert.equal(entry.license, hp.license);
    assert.equal(build.quality_status, 'passed'); assert.deepEqual(build.quality_errors, []);
    assert.deepEqual([build.from.blockout, build.from.concept, build.from.highpoly], [blockout.version, concept.version, hp.version]);
    // 发布文件不再和 build 导出的 GLB 逐字节相同：strip_lods.py 去掉了 LOD1 / LOD2，LOD0 原样保留（导出 GLB 不入库，没法在这里逐字节比）。
    // 能核对的是 build 记录登记的 LOD0 面数与发布文件一致；asset.json 没登记这次重新发布，见文件末尾的 test.todo。
    const exported = Object.values(build.files).find(file => file.path.endsWith('.glb'));
    assert.match(exported?.sha256 ?? '', /^[0-9a-f]{64}$/, `${id}: approved build export is not registered`);
    assert.equal(counts[0], build.lods[0].tris, `${id}: published LOD0 is not the approved build's LOD0`);
    const validation = state.stages.validate.versions.find(r => r.from_build === build.version && r.passed);
    const review = state.stages.review.versions.find(r => r.from_build === build.version && r.review?.verdict === 'approved');
    assert.ok(validation && review, `${id}: unreviewed/rejected build published`);
    assert.equal(validation.errors, 0); assert.deepEqual(validation.waived, []); assert.equal(review.review.by, 'Codex AI visual review');
    for (const file of Object.values(validation.files)) await verifyFile(id, file);
    const stem = `HP_${id}_v${String(hp.version).padStart(3, '0')}`, graphFile = hp.files[`${stem}_graph.json`];
    assert.ok(graphFile && graphFile.path === `02_highpoly/${stem}_graph.json`); await verifyFile(id, graphFile);
    const graph = JSON.parse(await readFile(sourceFile(id, graphFile.path), 'utf8'));
    assert.ok(Object.values(graph).some(n => /Hunyuan3D/i.test(n.class_type)));
    assert.ok(Object.values(graph).some(n => n.inputs?.ckpt_name === hp.checkpoint));
    const inputNames = hp.mode === 'multiview' ? ['front', 'left', 'back', 'right'].map(view => `${stem}_input_${view}.png`) : [`${stem}_input.png`];
    for (const name of [...inputNames, `${stem}.glb`]) {
      assert.ok(hp.files[name]); assert.equal(hp.files[name].path, `02_highpoly/${name}`); assert.match(hp.files[name].sha256, /^[0-9a-f]{64}$/);
    }
    if (hp.mode === 'multiview') {
      const conditioning = Object.entries(graph).find(([, n]) => n.class_type === 'Hunyuan3Dv2ConditioningMultiView'); assert.ok(conditioning);
      const sampler = Object.values(graph).find(n => n.class_type === 'KSampler');
      assert.deepEqual(sampler.inputs.positive, [conditioning[0], 0]); assert.deepEqual(sampler.inputs.negative, [conditioning[0], 1]);
      const loaders = new Set();
      for (const view of ['front', 'left', 'back', 'right']) {
        const encoder = graph[conditioning[1].inputs[view]?.[0]]; assert.equal(encoder?.class_type, 'CLIPVisionEncode');
        const loaderId = encoder.inputs.image?.[0], loader = graph[loaderId]; assert.equal(loader?.class_type, 'LoadImage');
        assert.equal(loader.inputs.image.split('/').at(-1), `${stem}_input_${view}.png`); loaders.add(loaderId);
      }
      assert.equal(loaders.size, 4);
    }
    if (localSourceAudit) for (const record of [blockout, concept, hp, build, validation, review])
      for (const file of Object.values(record.files)) await verifyFile(id, file);
  }
});

// 真问题（登记缺口，不是资产或运行时的错）：strip_lods.py 改写了发布的 GLB 和 manifest 的 sha256 / bytes，但没有在
// art/source/props/<ID>/asset.json 的 publish 阶段登记新版本——那里记的还是三级 LOD 时的 sha256，对不上 manifest。
test.todo('asset.json publish records register the strip_lods re-publication (publish sha256 === manifest sha256)');

test.after(() => {
  for (const asset of loaded.values()) for (const resource of [...asset.lods.map(m => m.geometry), ...asset.materials, ...asset.maps]) resource.dispose();
});
