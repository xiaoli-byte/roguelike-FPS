/**
 * 4-A 虎座的实机样片（sample-lab.html?map=4-A）：场景（tigerStand.ts）+ 雷暴 + 全章规则「雷落鼓响」。
 * 和第四章进游戏那一层（plateau/stage/layer.ts）不同的两处：不开天空环境光（头顶是朱漆的鼓肚子，不是天：半球光的天色就是鼓肚子的反光，
 * 另挂一盏从水面往上打的反光）；不下雨（鼓底下是干的）。
 * 倒数：鼓沿一圈铜钉 3.5 s 里一颗颗亮过去，亮满一圈起一次落雷（劈在鼓外的缺口里）；劈下来时鼓响、电顺着四条虎腿下来，
 * 从四只爪底下各推出一圈水环。截图的 at = 倒数停在第几秒（0..7：3.5 s 亮满、再 1.2 s 劈下来）。
 */
import * as THREE from 'three';
import { WORLD_UNIFORMS } from '../plateau/materials';
import { Weather } from '../plateau/weather';
import type { SampleModule, SampleRig } from '../samples/types';
import { TIGER, TIGER_VIEWS, buildTigerStand } from './tigerStand';

const L = TIGER.light;
const CYCLE = 7, SWEEP = 3.5;

export const TIGER_SAMPLE: SampleModule = {
  light: {
    sunDir: L.sunDir, sun: L.sun, sunIntensity: L.sunIntensity,
    hemiSky: L.hemiSky, hemiGround: L.hemiGround, hemiIntensity: L.hemiIntensity,
    bounce: { color: L.bounce, intensity: L.bounceIntensity, dir: [0, 1, -0.35] },
    horizon: L.horizon, fog: L.fog, exposure: L.exposure,
  },
  build(rig: SampleRig) {
    const { camera, sun, hemi, fog } = rig;
    const stand = buildTigerStand(...rig.reflectSize());
    const { water, terrain, world } = stand;
    // 雷暴：天、雾、闪光照高原天气；不下雨；落雷只由倒数起，落在鼓外（镜头前方那半圈的缺口里）
    const weather = new Weather({
      scene: rig.scene, sun, hemi, fog, clearFog: { color: fog.color.clone(), near: fog.near, far: fog.far }, stormFog: new THREE.Color(L.stormHorizon),
    }, terrain, stand.conductors);
    weather.builtinRain = false;
    weather.autoStrike = false;
    // 闪电是按 20–110 m 外落雷做的，这里在 300 m 外：加粗
    weather.boltScale = 9;
    weather.stormy = new URLSearchParams(location.search).get('storm') !== '0';
    let seed = 3;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    weather.attract = () => {
      const fwd = camera.getWorldDirection(new THREE.Vector3());
      const a = Math.atan2(fwd.x, -fwd.z) + (rand() - 0.5) * 0.7, d = TIGER.rimR + 40 + rand() * 50;
      return new THREE.Vector3(Math.sin(a) * d, TIGER.water, -Math.cos(a) * d);
    };
    weather.onStrike = at => {
      water.ring(at.x, at.z, 0.8);
      for (const [x, z] of stand.paws) water.ring(x, z, 1);
    };
    let cycleT = 0;
    return {
      id: '4-A', title: '雷泽夔鼓 · 4-A 虎座',
      subtitle: '镜面浅水、四条漆虎腿、头顶的鼓肚子；倒数的铜钉、劈在缺口里的雷、从虎爪底下推出的水环',
      group: stand.group, sky: stand.sky, terrain, world,
      bound: (x, z) => Math.hypot(x, z) - TIGER.playR,
      views: TIGER_VIEWS,
      shots: [
        { name: '4-A_key', view: 'key', at: 0.2, after: 0.3 },
        { name: '4-A_key_countdown', view: 'key', at: 2.4, after: 0.3 },
        { name: '4-A_key_bolt', view: 'key', at: 3.46, after: 1.23 },
        { name: '4-A_key_ring', view: 'key', at: 3.4, after: 2.6 },
        { name: '4-A_paw', view: 'paw', at: 0.2, after: 0.3 },
        { name: '4-A_chain', view: 'chain', at: 0.2, after: 0.3 },
        { name: '4-A_hole', view: 'hole', at: 0.2, after: 0.3 },
        { name: '4-A_up', view: 'up', at: 0.2, after: 0.3 },
        { name: '4-A_key_nopost', view: 'key', at: 0.2, after: 0.3, post: false },
      ],
      options: [{ id: 'storm', label: '雷暴（落雷、鼓沿铜钉倒数、水环）', value: weather.stormy, set: on => { weather.stormy = on; } }],
      update(dt, time) {
        if (weather.stormy && weather.level > 0.6) {
          const before = cycleT;
          cycleT = (cycleT + dt) % CYCLE;
          stand.setCountdown(Math.min(1, cycleT / SWEEP) * (cycleT < SWEEP + 1.2 ? 1 : Math.max(0, 1 - (cycleT - SWEEP - 1.2) * 2)));
          if (before < SWEEP && cycleT >= SWEEP) weather.strikeNow(camera.position);
        } else stand.setCountdown(0);
        weather.update(dt, camera.position);
        // 主光：雷暴满档 Weather 会把太阳压到两成；这里要「雷暴在鼓外，鼓底下还斜透进一道低角度的光」，只压三成五
        sun.intensity = L.sunIntensity * (1 - 0.35 * weather.level);
        // 闪光满档会把天整个漂白（按近处落雷定的）；雷在 300 m 外，只留四成
        WORLD_UNIFORMS.uFlash.value *= 0.4;
        water.update(fog);
        stand.update(dt, time);
      },
      prepareShot(shot) { cycleT = shot.at ?? 0; },
      resize() { water.resize(...rig.reflectSize()); },
      hud: () => `雷暴 ${(weather.level * 100).toFixed(0)}%`,
      stats: stand.stats,
    };
  },
};
