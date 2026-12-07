/**
 * 蜃 · 登场「海市」（5.2 s）：
 *   0.0–1.8 establish 玩家身后高处俯瞰干涸的盐湖，看点从玩家前方移到湖心那只合着的大蚌（壳缝里透出一线光）
 *   0.3     生成（蜃合着壳伏在湖心；1.2 s 起壳缝冒蜃气、壳顶的海市一点点显出来）
 *   1.8–3.6 reveal 低机位绕到侧前方（离蚌 16 m、高 2 m），2.4 s 壳张开、蜃珠亮
 *   2.6     名字卡「蜃 · 海市主」
 *   3.6–5.2 land 过肩机位 → 推进眼睛
 */
import * as THREE from 'three';
import { Anchors, at, BossIntroScript, Cue, IntroShot } from '../intro/BossIntroScript';
import { addLand } from '../lords/LordIntros';
import { ShenDef } from './ShenDef';
import { ShenPalette } from './ShenPlans';

export function buildShenIntro(): BossIntroScript {
  const s = new BossIntroScript();
  s.id = ShenDef.Id;
  s.spawnAt = 0.3;
  s.epithet = '第一章 · 鸣沙山月牙泉';
  s.shots.push(IntroShot.make('establish', 1.8)
    .move(at(Anchors.Player, 0, 9, -9), at(Anchors.Player, 0, 8, -8))
    .look(at(Anchors.Player, 0, 0, 12), at(Anchors.Boss, 0, 2, 0))
    .fov(55).blend(0.5).hand(0.1));
  s.shots.push(IntroShot.make('reveal', 1.8)
    .move(at(Anchors.Boss, 9, 2.2, -15), at(Anchors.Boss, 7, 2.0, -13))
    .look(at(Anchors.Boss, 0, 2.6, 0), at(Anchors.Boss, 0, 3.4, 0))
    .fov(50).hand(0.25));
  addLand(s, 1.6);
  s.cues.push(Cue.every(1.0, 3.2, 0.25, 'salt motes', c => {
    const p = c.anchor(Anchors.Boss);
    c.fx?.burst(new THREE.Vector3(p.x + c.random(-6, 6), p.y + 0.3, p.z + c.random(-6, 6)), ShenPalette.Salt, 3, 1.5, 0.9, 0.12, 2);
  }));
  s.cues.push(Cue.sfx(2.3, 'boss_roar', Anchors.Boss, 0.45, 0.55));
  s.cues.push(Cue.nameCard(2.6, 2.4));
  return s;
}

export const shenIntro = buildShenIntro();
