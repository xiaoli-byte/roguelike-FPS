// Hero-select performances (src/ui/heroPreview/heroes/heroShows.ts): every pose channel stays finite and inside the
// skin's range of motion measured by art/tools/review_native_rig.py (tail ≤ ~15° per joint, ears ≤ ~20° + spring slack).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPose, redPandaShow, pangolinShow, flyingSquirrelShow } from '../src/ui/heroPreview/heroes/heroShows.ts';

const L = { s: 1, shoulderL: [0.17, 1.1, 0], shoulderR: [-0.17, 1.1, 0], hipL: [0.1, 0.72, 0], hipR: [-0.1, 0.72, 0], chest: [0, 1.0, 0], head: [0, 1.25, 0] };
const SHOWS = { fox: redPandaShow, bear: pangolinShow, falcon: flyingSquirrelShow };
const TAIL_JOINTS = 6;

function* frames(show) {
  for (let u = 0; u <= show.intro; u += 1 / 30) yield [u, 4 + u, null];
  for (let t = 4; t < 16; t += 1 / 15) yield [-1, t, null];
  for (let i = 0; i < show.fidgets.length; i++)
    for (let u = 0; u <= show.fidgets[i]; u += 1 / 30) yield [-1, 20 + u, { index: i, u, w: Math.min(1, u / 0.3, (show.fidgets[i] - u) / 0.3) }];
}

for (const [id, make] of Object.entries(SHOWS)) test(`${id}: show poses are finite and within the rig's range of motion`, () => {
  const show = make(L);
  assert.ok(show.intro > 1.5 && show.intro < 3.5, 'intro length');
  assert.ok(['rise', 'self'].includes(show.entrance));
  const P = createPose();
  let n = 0;
  for (const [u, t, fid] of frames(show)) {
    show.pose(P, u, t, fid);
    const nums = [...Object.values(P.root), ...Object.values(P.hips), ...P.footL, ...P.footR, ...P.spine, ...P.neck, ...P.head,
      ...Object.values(P.gun), P.right.onGun, P.left.onGun, P.right.curl, P.left.curl, P.right.roll, P.left.roll, ...P.right.pole, ...P.left.pole, ...P.right.target, ...P.left.target,
      ...Object.values(P.tail), P.earL, P.earR, ...Object.values(P.fx)];
    for (const x of nums) assert.ok(Number.isFinite(x), `${id} non-finite pose value at u=${u} t=${t}`);
    const perJoint = Math.abs(P.tail.pitch) / TAIL_JOINTS + Math.abs(P.tail.curl) + Math.abs(P.tail.wave);
    assert.ok(perJoint <= 0.3, `${id} tail bends ${perJoint.toFixed(2)} rad per joint at u=${u}`);
    assert.ok(Math.abs(P.earL) <= 0.45 && Math.abs(P.earR) <= 0.45, `${id} ear flick out of range at u=${u}`);
    assert.ok(P.hips.drop >= -0.05 && P.hips.drop <= 0.4, `${id} hips drop ${P.hips.drop}`);
    n++;
  }
  assert.ok(n > 300);
});

for (const [id, make] of Object.entries(SHOWS)) test(`${id}: gallery cues settle to the same idle pose without stale channels`, () => {
  const show = make(L);
  assert.equal(show.gestures.length, 3);
  assert.equal(new Set(show.gestures).size, show.fidgets.length);
  const used = createPose();
  show.pose(used, .7, 1, null);
  for (const [index, duration] of show.fidgets.entries()) {
    for (const u of [.61, duration * .6, duration - .24]) {
      show.pose(used, -1, 3, { index, u, w: 1 });
      show.pose(used, -1, 3, { index, u, w: 0 });
      for (const key of ['ember', 'bob', 'crackerSize', 'sparks', 'shock', 'lamp', 'swat']) {
        assert.equal(used.fx[key], 0, id + ' retained ' + key);
      }
      show.pose(used, -1, 4, null);
      const clean = createPose();
      show.pose(clean, -1, 4, null);
      for (const k of Object.keys(clean)) if (k !== 'fx') assert.deepEqual(used[k], clean[k]);
      for (const k of Object.keys(used.fx)) assert.equal(used.fx[k], clean.fx[k]);
    }
  }
});

test('falcon: no prop in flight, both feet land together, then the knees absorb the descent', () => {
  const show = flyingSquirrelShow(L), P = createPose();
  let previousY, previousReveal = 0;
  for (let i = 0; i <= 144; i++) {
    const u = i / 60;
    show.pose(P, u, u, null);
    assert.ok(P.fx.assemble >= previousReveal && P.fx.assemble <= 1);
    previousReveal = P.fx.assemble;
    if (u < .95) assert.equal(P.fx.assemble, 0);
    if (u >= .8) {
      assert.equal(P.root.y, 0);
      for (const x of [...P.footL, ...P.footR]) assert.ok(Math.abs(x) < 1e-6);
    }
    const y = P.root.y - P.hips.drop;
    if (u > .62) assert.ok(Math.abs(previousY - y) < .04, 'discontinuous landing at ' + u);
    previousY = y;
  }
  assert.equal(previousReveal, 1);
});

test('bear: keep a supporting foot planted while stamping and move the prop outside the torso', () => {
  const show = pangolinShow(L), P = createPose();
  let lifted = false;
  for (let i = 0; i <= 156; i++) {
    const u = i / 60;
    show.pose(P, u, u, null);
    assert.equal(P.footL[1], 0);
    assert.equal(P.right.onGun, 1);
    if (P.footR[1] > .1) lifted = true;
    if (P.fx.stomp) assert.equal(P.footR[1], 0);
    if (u >= 1.3 && u < 1.8) assert.ok(P.gun.outset > .08);
    if (u > .55) assert.equal(P.fx.ball, 0);
  }
  assert.ok(lifted);
});

test('fox: turn the palm up before the toss and keep rotating the prop through its apex', () => {
  const show = redPandaShow(L), P = createPose();
  let last = 0;
  for (let i = 0; i <= 144; i++) {
    const u = i / 60;
    show.pose(P, -1, u, { index: 0, u, w: 1 });
    const toss = P.fx.crackerToss;
    assert.ok(toss >= last);
    if (toss > 0 && toss < 1) {
      assert.ok(P.left.roll < -1.5);
      assert.equal(P.fx.cracker, 1);
    }
    last = toss;
  }
  assert.equal(last, 1);
});
