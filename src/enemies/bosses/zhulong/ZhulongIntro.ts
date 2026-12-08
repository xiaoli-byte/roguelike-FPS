/**
 * 烛龙 · 登场「其瞑乃晦」（5.4 s）：
 *   0.0–2.0 establish 玩家身后高处，天是黑的，看点从玩家前方移到湖心——石柱上盘着一条发着金光的身子
 *   0.3     生成（烛龙闭着眼，身上的金箍亮着；Zhulong.introTick 把天压暗）
 *   2.0–3.8 reveal 低机位仰拍它的脸；2.2 s 睁眼——天一下亮了（太阳推高）
 *   2.6     名字卡「烛龙 · 人面蛇身 · 其瞑乃晦」
 *   3.8–5.4 land 过肩机位 → 推进
 */
import * as THREE from 'three';
import { Anchors, at, BossIntroScript, Cue, IntroShot } from '../intro/BossIntroScript';
import { addLand } from '../lords/LordIntros';
import { ZhulongDef } from './ZhulongDef';
import { ZhulongPalette } from './ZhulongPlans';

export function buildZhulongIntro(): BossIntroScript {
  const s = new BossIntroScript();
  s.id = ZhulongDef.Id;
  s.spawnAt = 0.3;
  s.epithet = '第一章 · 鸣沙山月牙泉';
  s.shots.push(IntroShot.make('establish', 2.0)
    .move(at(Anchors.Player, 0, 9, -9), at(Anchors.Player, 0, 8.5, -8))
    .look(at(Anchors.Player, 0, 0, 12), at(Anchors.Boss, 0, 3, 0))
    .fov(55).blend(0.5).hand(0.1));
  s.shots.push(IntroShot.make('reveal', 1.8)
    .move(at(Anchors.Boss, 6, -2.5, -15), at(Anchors.Boss, 4.5, -2.0, -13))
    .look(at(Anchors.Boss, 0, 5.5, 0), at(Anchors.Boss, 0, 6.2, 0))
    .fov(52).hand(0.25));
  addLand(s, 1.6);
  s.cues.push(Cue.every(0.6, 2.2, 0.2, 'night motes', c => {
    const p = c.anchor(Anchors.Boss);
    c.fx?.burst(new THREE.Vector3(p.x + c.random(-7, 7), p.y + c.random(-3, 3), p.z + c.random(-7, 7)), ZhulongPalette.Band, 2, 0.8, 1.2, 0.15, -0.3);
  }));
  s.cues.push(Cue.every(2.2, 3.4, 0.15, 'dawn dust', c => {
    const p = c.anchor(Anchors.Boss);
    c.fx?.burst(new THREE.Vector3(p.x + c.random(-8, 8), p.y - 4.5, p.z + c.random(-8, 8)), ZhulongPalette.Salt, 3, 1.5, 0.9, 0.12, 2);
  }));
  s.cues.push(Cue.nameCard(2.6, 2.4));
  return s;
}

export const zhulongIntro = buildZhulongIntro();
