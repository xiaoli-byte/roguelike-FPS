// 在真实选人页载入的发布模型上，逐帧核查登场、待机、三个小动作。
// CDP 在游戏页面中执行此函数。测试结束前不修改角色存档或用户设置。
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

async function measureHero(heroId, fps) {
  const { buildHeroModel } = await import('/src/ui/heroPreview/heroes/index.ts');
  const { buildDisplayProp } = await import('/src/ui/heroPreview/heroes/displayProp.ts');
  const { makeSurfaceCheck } = await import('/scripts/web/hero-surface-review.mjs');
  const hero = window.__ctx.heroes.find(h => h.id === heroId);
  const rig = buildHeroModel(hero.id, hero.color);
  const { root, show, hand } = rig;
  if (!show) throw new Error('缺少发布的蒙皮模型 ' + hero.id);
  const prop = buildDisplayProp(hero.startingWeapon);
  hand.add(prop);
  const bones = new Map();
  let skin;
  root.traverse(o => {
    if (o.isBone) bones.set(o.name.replace(/^mixamorig[:_]?/, ''), o);
    if (!skin && o.isSkinnedMesh) skin = o;
  });
  const vec = () => root.position.clone().set(0, 0, 0);
  const pos = key => bones.get(key).getWorldPosition(vec());
  const p = vec();
  const { skinIndex, skinWeight, position } = skin.geometry.attributes;
  const soles = [[], []], tail = [];
  for (let i = 0; i < position.count; i++) {
    const id = skinIndex.getX(i);
    const name = skin.skeleton.bones[id].name;
    if (/Foot|Toe/.test(name) && skinWeight.getX(i) > .15) soles[name.includes('Left') ? 0 : 1].push(i);
    if (/tail_/i.test(name)) tail.push(i);
  }
  if (soles.some(a => !a.length)) throw new Error('未找到脚底蒙皮顶点');
  root.updateMatrixWorld(true);
  const surfaceCheck = makeSurfaceCheck(skin, prop, root);
  const floorOf = (indices) => {
    let floor = Infinity;
    for (const i of indices) {
      skin.getVertexPosition(i, p).applyMatrix4(skin.matrixWorld);
      floor = Math.min(floor, p.y);
    }
    return floor;
  };
  // 道具除逐帧查表面相交外，也独立取样检查封闭网格内部，防止整个部件落进胸腔或头内。
  const samples = [];
  prop.traverseVisible(o => {
    if (!o.isMesh || o.material.transparent) return;
    const a = o.geometry.attributes.position;
    for (let i = 0; i < a.count; i += Math.max(1, Math.ceil(a.count / 32))) {
      samples.push(hand.worldToLocal(o.localToWorld(vec().fromBufferAttribute(a, i))));
    }
  });
  const step = 1 / fps;
  let t = 0;
  const tick = () => { t += step; rig.update(step, t); };
  const records = [];
  show.manual = true;
  const fixed = (x) => Math.round(x * 10000) / 10000;
  const checks = ['LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'RightHandMiddle1', 'LeftHandMiddle1', 'RightFoot', 'LeftFoot', 'Head'];
  try {
    for (let i = 0; i < fps; i++) tick();
    for (const [index, title] of ['登场', '待机', ...show.gestures].entries()) {
      if (index === 0) rig.playIntro();
      else show.cue(index - 2);
      const record = { id: heroId, title, frames: 0, lowest: 1, floating: 0, contact: 0, body: 1, head: 1, handCore: 1,
        leftFloor: 1, rightFloor: 1, tailFloor: 1, tailAt: 0, footSlide: 0, tip: 0, tipAt: 0, turns: 0, turnAt: 0, turnJoint: '',
        handHeadHits: 0, handBodyHits: 0, propHeadHits: 0, propBodyHits: 0, extraHits: 0, handHeadGap: null, supportElbow: null, contactSamples: 0, support: 0, supportSamples: 0, step: 0, joint: '', at: 0, propStep: 0, propAt: 0, fast: [], propSamples: samples.length };
      const idle = heroId === 'bear' ? 8 : heroId === 'fox' ? 6 : 5;
      const previous = new Map(), orientations = new Map();
      const contacts = [null, null];
      let lastProp;
      do {
        tick();
        const frame = record.frames++;
        const time = (frame + 1) * step;
        const unfolded = skin.parent.visible;
        const feetOnGround = unfolded && (index !== 0 || heroId !== 'falcon' || time >= .8);
        if (index === 0 && heroId === 'bear' && unfolded !== (time >= .55)) {
          throw new Error('磐的鳞球与本体切换时机错误');
        }
        if (index === 0 && heroId === 'falcon' && time < .99 && hand.visible) throw new Error('鼯滑翔时道具提前出现');
        if (unfolded && tail.length) {
          const low = floorOf(tail);
          if (low < record.tailFloor) { record.tailFloor = low; record.tailAt = time; }
        }
        const head = pos('Head'), torso = pos('Spine2'), hips = pos('Hips');
        const belly = torso.clone().lerp(hips, .52);
        const feet = unfolded ? soles.map(floorOf) : [];
        const floor = Math.min(...feet);
        if (unfolded) record.lowest = Math.min(record.lowest, floor);
        if (feetOnGround) {
          for (const [i, key] of ['LeftFoot', 'RightFoot'].entries()) {
            const foot = pos(key);
            if (feet[i] > .004) { contacts[i] = null; continue; }
            if (!contacts[i]) contacts[i] = foot;
            const { x, z } = contacts[i];
            record.footSlide = Math.max(record.footSlide, Math.hypot(foot.x - x, foot.z - z));
          }
          record.leftFloor = Math.min(record.leftFloor, feet[0]);
          record.rightFloor = Math.min(record.rightFloor, feet[1]);
          record.floating = Math.max(record.floating, floor);
        }
        if (unfolded) {
          const { hits, gap, bodyHits, propHead, propBody, extra } = surfaceCheck();
          if (extra.length) record.extraHits++;
          if (bodyHits) record.handBodyHits++;
          if (propHead) record.propHeadHits++;
          if (propBody) record.propBodyHits++;
          if (hits) record.handHeadHits++;
          if (gap !== null) record.handHeadGap = Math.min(record.handHeadGap ?? Infinity, gap);
        }
        const grip = root.userData.gripAudit.Right;
        if (grip.weight > .999 && hand.visible) {
          record.contact = Math.max(record.contact, grip.contactError);
          record.contactSamples++;
        }
        const support = root.userData.gripAudit.Left;
        if (support.weight > .999 && hand.visible) {
          const elbow = pos('LeftForeArm').sub(torso);
          record.supportElbow = Math.min(record.supportElbow ?? Infinity, Math.hypot(elbow.x, elbow.z));
          record.support = Math.max(record.support, support.knuckleError);
          record.supportSamples++;
        }
        if (hand.visible) {
          const at = hand.getWorldPosition(vec());
          if (lastProp && lastProp.distanceTo(at) > record.propStep) {
            record.propStep = lastProp.distanceTo(at);
            record.propAt = time;
          }
          lastProp = at;
          for (const sample of samples) {
            p.copy(sample).applyMatrix4(hand.matrixWorld);
            record.head = Math.min(record.head, p.distanceTo(head) / rig.height);
            record.body = Math.min(record.body, p.distanceTo(torso) / rig.height, p.distanceTo(belly) / rig.height);
          }
        } else lastProp = null;
        for (const key of checks) {
          const q = pos(key);
          if (key.includes('Hand')) {
            record.handCore = Math.min(record.handCore, q.distanceTo(belly) / rig.height, q.distanceTo(torso) / rig.height);
          }
          // 躯干坐标排除滑翔本身的速度，仍检查滑翔期间的双手相对位移。
          if (key.includes('Hand')) {
            const rel = q.clone().sub(torso);
            const prev = previous.get(key + 'rel');
            if (prev && prev.distanceTo(rel) > record.tip) { record.tip = prev.distanceTo(rel); record.tipAt = time; }
            previous.set(key + 'rel', rel);
          }
          const rot = bones.get(key).quaternion;
          const prior = orientations.get(key);
          if (prior && prior.angleTo(rot) > record.turns) {
            record.turns = prior.angleTo(rot); record.turnAt = time; record.turnJoint = key;
          }
          orientations.set(key, rot.clone());
          const last = previous.get(key);
          if (last) {
            const distance = last.distanceTo(q);
            if (distance > record.step) { record.step = distance; record.at = time; record.joint = key; }
            if (feetOnGround && distance > .092 && record.fast.length < 10) record.fast.push([key, fixed(time), fixed(distance)]);
          }
          previous.set(key, q);
        }
      } while (record.frames < fps * 12 && (index === 1 ? record.frames < fps * idle : show.motion !== 1));
      for (const k in record) if (typeof record[k] === 'number') record[k] = fixed(record[k]);
      records.push(record);
      for (let i = 0; i < fps / 3; i++) tick();
    }
    // 帧间隔会随负载和慢放倍率改变。登场时连点两段，再从每个动作的中段切到下一个。
    const rates = [20, 120, 45, 30, 60, 80];
    let n = 0;
    const advance = (done, limit) => {
      const end = t + limit;
      while (!done()) {
        if (t >= end) throw new Error(heroId + ' 点播/收势超时，当前动作 ' + show.motion);
        const dt = 1 / rates[n++ % rates.length];
        t += dt;
        rig.update(dt, t);
        if (skin.parent.visible) {
          const { hits, bodyHits, propHead, propBody, extra } = surfaceCheck();
          if (extra.length) throw new Error(heroId + ' 动作切换时小道具穿插 ' + extra[0].join(' / '));
          if (propHead || propBody) throw new Error(heroId + ' 动作切换时道具穿过角色，进度 ' + fixed(show.progress));
          if (hits) throw new Error(heroId + ' 动作切换时手部与头部相交');
          if (bodyHits) throw new Error(heroId + ' 动作切换时手部穿过身体或腰饰，进度 ' + fixed(show.progress));
        }
        if (!checks.every(key => Number.isFinite(pos(key).lengthSq()))) throw new Error(heroId + ' 切换动作丢失骨骼');
      }
    };
    const visible = name => !!root.getObjectByName(name)?.visible;
    const checkFx = index => {
      const expected = {
        'pangolin-shell': false,
        'firecracker': heroId === 'fox' && index === 0,
        'plumb-loop': heroId === 'bear' && index === 1,
        'plumb-bob': heroId === 'bear' && index === 1,
        'forge-ember': (heroId === 'bear' && index === 0) || (heroId === 'fox' && index === 2),
      };
      for (const [key, value] of Object.entries(expected)) {
        if (visible(key) !== value) throw new Error(heroId + ' 动作 ' + index + ' 道具显示状态错误 ' + key);
      }
      if (!hand.visible || !skin.parent.visible) throw new Error(heroId + ' 落地后丢失模型或道具');
    };
    rig.playIntro();
    show.cue(2);
    show.cue(0);
    for (let i = 0; i < 3; i++) {
      advance(() => show.motion === i + 2 && show.progress > .45, i === 0 ? show.intro + 2 : 2);
      checkFx(i);
      show.cue(i === 2 ? -1 : i + 1);
    }
    advance(() => show.motion === 1 && show.progress === 1, .4);
    checkFx(-1);
    // 抛接的收手点会随呼吸和换重心而动。同一段从不同待机相位开始，尤其检查回到腰灯的半秒。
    if (heroId === 'fox') {
      for (const phase of [0, 1.5, 3, 4.5]) {
        t = Math.ceil(t / 6) * 6 + phase;
        rig.update(0, t);
        show.cue(0);
        for (let frame = 0; frame < 2.6 * fps; frame++) {
          tick();
          if (frame < 1.8 * fps) continue;
          const { bodyHits, extra } = surfaceCheck();
          if (bodyHits || extra.length) throw new Error('燎在换重心时收手穿模 ' + phase + ' s / ' + frame);
        }
      }
    }
    return records;
  } finally {
    prop.removeFromParent();
    prop.releasePreview();
    rig.dispose();
  }
}

export async function reviewMotions(b, dir) {
  const data = [];
  for (const id of ['fox', 'falcon', 'bear']) {
    const entries = await b.eval('(' + measureHero.toString() + ')(' + JSON.stringify(id) + ',60)');
    data.push(...entries);
    console.log(id, entries.map(e => e.title + ' ' + e.frames + ' 帧').join('、'));
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'motions.json'), JSON.stringify(data, null, 2));
  assert.equal(data.length, 15);
  for (const m of data) {
    const msg = m.id + ' / ' + m.title;
    assert.ok(m.frames >= 60 && m.frames < 720, msg + ' 时长异常');
    assert.ok(m.propSamples > 0, msg + ' 缺少手持道具');
    assert.equal(m.handHeadHits, 0, msg + ' 手部与头部网格相交');
    assert.equal(m.propHeadHits, 0, msg + ' 道具与头部网格相交');
    assert.equal(m.propBodyHits, 0, msg + ' 道具与躯干、腰饰或大腿相交');
    assert.equal(m.extraHits, 0, msg + ' 爆竹或垂线与手、头部或身体相交');
    assert.equal(m.handBodyHits, 0, msg + ' 手部与躯干、腰饰或大腿相交');
    if (m.id === 'falcon' && ['轻扶风镜', '登场'].includes(m.title)) {
      assert.ok(m.handHeadGap !== null && m.handHeadGap < .007, msg + ' 指尖未接近镜带');
    }
    assert.ok(m.lowest >= -.0001 && m.floating < .0008, msg + ' 双脚与台面分离');
    assert.ok(m.fast.length === 0 && m.propStep < .065, msg + ' 关节或道具异常跳动');
    assert.ok(m.tailFloor > 0 && m.footSlide < .006, msg + ' 尾尖穿台或支撑脚滑动');
    assert.ok(m.turns < .57 && m.tip < .089, msg + ' 相邻帧发生手部突变');
    assert.ok(m.contactSamples > 0 && m.contact <= .001, msg + ' 握持时主手与道具分离');
    if (m.id === 'falcon') {
      assert.ok(m.supportSamples && m.support < .005, msg + ' 辅助手偏离');
      assert.ok(m.supportElbow > .20, msg + ' 辅助手的手肘过分内收，飞膜可能被拉入躯干');
    }
    assert.ok(m.body > .085 && m.head > .122 && m.handCore > .06, msg + ' 穿过躯干或头部中心');
  }
  console.log('通过 15 组实机动作，共 ' + data.reduce((n, e) => n + e.frames, 0) + ' 帧，另测 9 次变帧率动作打断及道具复位、4 个换重心时刻的抛接收手');
}
