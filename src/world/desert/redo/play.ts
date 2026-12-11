// 第一章的玩法数据（波次、奖励、先后关系、藏宝、首领、环境光、沙暴模板、软边界参数、水体参数、调色）。
// 2026-11-26 从 Unity 导出的旧场景一次性搬来（搬运脚本已删）；用户：「以后unity是要删除的」「不能有任何依赖unity的代码」——
// 重做版只读这份，以后要改波次 / 奖励 / 调色就直接改这里。
import type { UnityEnvironment, UnityWave } from '../../UnityLevelLibrary';
import type { QuicksandData, SoftBoundaryTuning, WeatherRegionData } from '../../mechanisms/MechanismData';
import type { VolumeOverrides } from '../../../render/UrpVolume';

export interface PlayEncounter {
  title: string;
  optional: boolean;
  /** 先清哪些据点才开（据点名） */
  requires: string[];
  reward: string;
  chestOffset: [number, number, number];
  difficulty: number;
  triggerRadius: number;
  arenaRadius: number;
  entryDepth: number;
  requireSight: boolean;
  autoTrigger: boolean;
  roadside: boolean;
  /** 站位角色序列（0 自动 / 1 正面 / 2 侧袭 / 3 远程 / 4 狙击 / 5 炮手 / 6 辅助）和刷怪道：编译时按白盒场地重摆锚点 */
  roles: number[];
  lanes: number[];
  waves: UnityWave[];
}

export interface MapPlay {
  title: string;
  encounters: PlayEncounter[];
  caches: { title: string; reward: string; guard: string | null }[];
  bosses: { id: string; radius: number }[];
  /** 光 / 雾 / 环境光（天空盒去掉了） */
  environment: UnityEnvironment;
  weather: { baseFogColor: [number, number, number, number]; baseFogStart: number; baseFogEnd: number; theme: string; whiteoutProfile: string; baseWind: number; region: Omit<WeatherRegionData, 'center' | 'radius' | 'from'> | null } | null;
  boundaryTuning: SoftBoundaryTuning | null;
  /** 流沙的参数模板（位置按白盒） */
  quicksand: Omit<QuicksandData, 'scenePath' | 'position' | 'rotation' | 'scale' | 'yaw' | 'matrix'> | null;
  camp: { safeRadius: number; openShop: boolean; restoreOnArrive: boolean } | null;
  safeZone: { radius: number; height: number; pushMargin: number; carveNavMesh: boolean } | null;
  /** 后期调色（旧场景 Volume 混好的结果） */
  grade: VolumeOverrides | null;
  /** 水体的参数模板（浅 / 深阈值、蹚水减速、深水危险）；形状按白盒的水面多边形 */
  water: { shallow: number; deep: number; wadeSlow: number; deepIsHazard: boolean; drownBurst: number } | null;
}

export const PLAY: Record<string, MapPlay> = {
 "1-4": {
  "title": "鸣沙山月牙泉 · 旱魃",
  "encounters": [],
  "caches": [],
  "bosses": [
   {
    "id": "boss_hanba",
    "radius": 44
   }
  ],
  "environment": {
   "fog": {
    "enabled": true,
    "mode": 1,
    "color": [
     0.88,
     0.76,
     0.6,
     1
    ],
    "start": 70,
    "end": 420,
    "density": 0.01
   },
   "ambient": {
    "mode": 1,
    "sky": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "equator": [
     0.58,
     0.5,
     0.42,
     1
    ],
    "ground": [
     0.34,
     0.27,
     0.21,
     1
    ],
    "light": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "intensity": 1
   },
   "sun": {
    "forward": [
     -0.7568,
     -0.515,
     0.4024
    ],
    "color": [
     1,
     0.87,
     0.7,
     1
    ],
    "intensity": 1.595,
    "shadows": 2,
    "shadowStrength": 1
   },
   "sky": null,
   "lights": []
  },
  "weather": {
   "baseFogColor": [
    0.88,
    0.76,
    0.6,
    1
   ],
   "baseFogStart": 70,
   "baseFogEnd": 420,
   "theme": "Desert",
   "whiteoutProfile": "",
   "baseWind": 0.25,
   "region": null
  },
  "boundaryTuning": {
   "softStart": 0,
   "windRamp": 14,
   "pushBase": 4,
   "pushGain": 18,
   "hazeLead": 6,
   "failsafe": 26,
   "navInset": 2,
   "tetherSlack": 2,
   "tetherGrace": 1.2
  },
  "quicksand": null,
  "camp": null,
  "safeZone": {
   "radius": 11,
   "height": 6,
   "pushMargin": 1.5,
   "carveNavMesh": true
  },
  "grade": {
   "Bloom": {
    "threshold": 1,
    "intensity": 0.496,
    "scatter": 0.65,
    "clamp": 65472,
    "tint": [
     1,
     0.9,
     0.78,
     1
    ],
    "highQualityFiltering": false,
    "filter": 0,
    "downscale": 0,
    "maxIterations": 6,
    "dirtIntensity": 0
   },
   "Tonemapping": {
    "mode": 1
   },
   "ColorAdjustments": {
    "postExposure": -0.919,
    "contrast": 24.4,
    "colorFilter": [
     1,
     1,
     1,
     1
    ],
    "hueShift": 0,
    "saturation": -11
   },
   "WhiteBalance": {
    "temperature": -9.5,
    "tint": -0.5
   },
   "LiftGammaGain": {
    "lift": [
     1,
     1,
     1,
     -0.007
    ],
    "gamma": [
     1,
     1,
     1,
     0.258
    ],
    "gain": [
     1,
     1,
     1,
     -0.084
    ]
   },
   "ShadowsMidtonesHighlights": {
    "shadows": [
     1,
     1,
     1,
     0
    ],
    "midtones": [
     1,
     1,
     1,
     0
    ],
    "highlights": [
     1,
     1,
     1,
     0
    ],
    "shadowsStart": 0,
    "shadowsEnd": 0.3,
    "highlightsStart": 0.55,
    "highlightsEnd": 1
   },
   "Vignette": {
    "color": [
     0,
     0,
     0,
     1
    ],
    "center": [
     0.5,
     0.5
    ],
    "intensity": 0.276,
    "smoothness": 0.45,
    "rounded": false
   },
   "ChromaticAberration": {
    "intensity": 0
   },
   "FirstPersonExposure": {
    "multiplier": 2.755,
    "gamma": 1.2,
    "effects": 1.3,
    "effectsSaturation": 1.15,
    "flash": 1
   }
  },
  "water": {
   "shallow": 0.15,
   "deep": 1.3,
   "wadeSlow": 0.55,
   "deepIsHazard": true,
   "drownBurst": 0.05
  }
 },
} as unknown as Record<string, MapPlay>;

/**
 * 房间链的四张图（1-1 / 1-2 / 1-3 / 1-A）的玩法底子：光 / 雾 / 环境光、天气、软边界、流沙和水体的参数模板、补给营、调色——照这几张图从前手写大图时的。
 * 遭遇由 rooms/play.ts 按房间模块出（奖励写在 rooms/generate.ts 的配方里）；手写大图和它们的遭遇 / 藏宝 / 首领数据 2026-12-11 删了（tag open-world-final）
 */
export type RoomPlayBase = Omit<MapPlay, 'encounters' | 'caches' | 'bosses'>;

export const ROOM_PLAY: Record<string, RoomPlayBase> = {
 "1-1": {
  "title": "古道穿越戈壁",
  "environment": {
   "fog": {
    "enabled": true,
    "mode": 1,
    "color": [
     0.88,
     0.76,
     0.6,
     1
    ],
    "start": 40,
    "end": 260,
    "density": 0.01
   },
   "ambient": {
    "mode": 1,
    "sky": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "equator": [
     0.58,
     0.5,
     0.42,
     1
    ],
    "ground": [
     0.34,
     0.27,
     0.21,
     1
    ],
    "light": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "intensity": 1
   },
   "sun": {
    "forward": [
     -0.6861,
     -0.5878,
     0.4287
    ],
    "color": [
     1,
     0.91,
     0.8,
     1
    ],
    "intensity": 1.45,
    "shadows": 2,
    "shadowStrength": 0.9
   },
   "sky": null,
   "lights": []
  },
  "weather": {
   "baseFogColor": [
    0.88,
    0.76,
    0.6,
    1
   ],
   "baseFogStart": 40,
   "baseFogEnd": 260,
   "theme": "Desert",
   "whiteoutProfile": "",
   "baseWind": 0.25,
   "region": {
    "name": "④ 驼队营地沙暴",
    "fade": 24,
    "profile": "sandstorm",
    "calm": 22,
    "warn": 7,
    "storm": 18,
    "abate": 6,
    "firstDelay": 6,
    "armRadius": 85,
    "loop": true
   }
  },
  "boundaryTuning": {
   "softStart": 0,
   "windRamp": 14,
   "pushBase": 4,
   "pushGain": 18,
   "hazeLead": 6,
   "failsafe": 26,
   "navInset": 2,
   "tetherSlack": 2,
   "tetherGrace": 1.2
  },
  "quicksand": null,
  "camp": null,
  "safeZone": null,
  "grade": {
   "Bloom": {
    "threshold": 1,
    "intensity": 0.496,
    "scatter": 0.65,
    "clamp": 65472,
    "tint": [
     1,
     0.9,
     0.78,
     1
    ],
    "highQualityFiltering": false,
    "filter": 0,
    "downscale": 0,
    "maxIterations": 6,
    "dirtIntensity": 0
   },
   "Tonemapping": {
    "mode": 1
   },
   "ColorAdjustments": {
    "postExposure": -0.919,
    "contrast": 24.4,
    "colorFilter": [
     1,
     1,
     1,
     1
    ],
    "hueShift": 0,
    "saturation": -11
   },
   "WhiteBalance": {
    "temperature": -9.5,
    "tint": -0.5
   },
   "LiftGammaGain": {
    "lift": [
     1,
     1,
     1,
     -0.007
    ],
    "gamma": [
     1,
     1,
     1,
     0.258
    ],
    "gain": [
     1,
     1,
     1,
     -0.084
    ]
   },
   "ShadowsMidtonesHighlights": {
    "shadows": [
     1,
     1,
     1,
     0
    ],
    "midtones": [
     1,
     1,
     1,
     0
    ],
    "highlights": [
     1,
     1,
     1,
     0
    ],
    "shadowsStart": 0,
    "shadowsEnd": 0.3,
    "highlightsStart": 0.55,
    "highlightsEnd": 1
   },
   "Vignette": {
    "color": [
     0,
     0,
     0,
     1
    ],
    "center": [
     0.5,
     0.5
    ],
    "intensity": 0.276,
    "smoothness": 0.45,
    "rounded": false
   },
   "ChromaticAberration": {
    "intensity": 0
   },
   "FirstPersonExposure": {
    "multiplier": 2.755,
    "gamma": 1.2,
    "effects": 1.3,
    "effectsSaturation": 1.15,
    "flash": 1
   }
  },
  "water": null
 },
 "1-2": {
  "title": "雅丹迷城",
  "environment": {
   "fog": {
    "enabled": true,
    "mode": 1,
    "color": [
     0.88,
     0.76,
     0.6,
     1
    ],
    "start": 60,
    "end": 360,
    "density": 0.01
   },
   "ambient": {
    "mode": 1,
    "sky": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "equator": [
     0.58,
     0.5,
     0.42,
     1
    ],
    "ground": [
     0.34,
     0.27,
     0.21,
     1
    ],
    "light": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "intensity": 1
   },
   "sun": {
    "forward": [
     -0.6861,
     -0.5878,
     0.4287
    ],
    "color": [
     1,
     0.91,
     0.8,
     1
    ],
    "intensity": 1.45,
    "shadows": 2,
    "shadowStrength": 0.9
   },
   "sky": null,
   "lights": []
  },
  "weather": {
   "baseFogColor": [
    0.88,
    0.76,
    0.6,
    1
   ],
   "baseFogStart": 60,
   "baseFogEnd": 360,
   "theme": "Desert",
   "whiteoutProfile": "",
   "baseWind": 0.3,
   "region": null
  },
  "boundaryTuning": {
   "softStart": 0,
   "windRamp": 14,
   "pushBase": 4,
   "pushGain": 18,
   "hazeLead": 6,
   "failsafe": 26,
   "navInset": 2,
   "tetherSlack": 2,
   "tetherGrace": 1.2
  },
  "quicksand": {
   "radius": 4.5,
   "coreRadius": 1.8,
   "pullEdge": 1.2,
   "pullCore": 4.5,
   "slowEdge": 0.7,
   "slowCore": 0.3,
   "sinkTime": 2.2,
   "burst": 0.08,
   "above": 0.8,
   "below": 1.5,
   "surface": true
  },
  "camp": null,
  "safeZone": null,
  "grade": {
   "Bloom": {
    "threshold": 1,
    "intensity": 0.496,
    "scatter": 0.65,
    "clamp": 65472,
    "tint": [
     1,
     0.9,
     0.78,
     1
    ],
    "highQualityFiltering": false,
    "filter": 0,
    "downscale": 0,
    "maxIterations": 6,
    "dirtIntensity": 0
   },
   "Tonemapping": {
    "mode": 1
   },
   "ColorAdjustments": {
    "postExposure": -0.919,
    "contrast": 24.4,
    "colorFilter": [
     1,
     1,
     1,
     1
    ],
    "hueShift": 0,
    "saturation": -11
   },
   "WhiteBalance": {
    "temperature": -9.5,
    "tint": -0.5
   },
   "LiftGammaGain": {
    "lift": [
     1,
     1,
     1,
     -0.007
    ],
    "gamma": [
     1,
     1,
     1,
     0.258
    ],
    "gain": [
     1,
     1,
     1,
     -0.084
    ]
   },
   "ShadowsMidtonesHighlights": {
    "shadows": [
     1,
     1,
     1,
     0
    ],
    "midtones": [
     1,
     1,
     1,
     0
    ],
    "highlights": [
     1,
     1,
     1,
     0
    ],
    "shadowsStart": 0,
    "shadowsEnd": 0.3,
    "highlightsStart": 0.55,
    "highlightsEnd": 1
   },
   "Vignette": {
    "color": [
     0,
     0,
     0,
     1
    ],
    "center": [
     0.5,
     0.5
    ],
    "intensity": 0.276,
    "smoothness": 0.45,
    "rounded": false
   },
   "ChromaticAberration": {
    "intensity": 0
   },
   "FirstPersonExposure": {
    "multiplier": 2.755,
    "gamma": 1.2,
    "effects": 1.3,
    "effectsSaturation": 1.15,
    "flash": 1
   }
  },
  "water": null
 },
 "1-3": {
  "title": "沉沙古城",
  "environment": {
   "fog": {
    "enabled": true,
    "mode": 1,
    "color": [
     0.88,
     0.76,
     0.6,
     1
    ],
    "start": 40,
    "end": 260,
    "density": 0.01
   },
   "ambient": {
    "mode": 1,
    "sky": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "equator": [
     0.58,
     0.5,
     0.42,
     1
    ],
    "ground": [
     0.34,
     0.27,
     0.21,
     1
    ],
    "light": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "intensity": 1
   },
   "sun": {
    "forward": [
     -0.6861,
     -0.5878,
     0.4287
    ],
    "color": [
     1,
     0.91,
     0.8,
     1
    ],
    "intensity": 1.45,
    "shadows": 2,
    "shadowStrength": 0.9
   },
   "sky": null,
   "lights": []
  },
  "weather": {
   "baseFogColor": [
    0.88,
    0.76,
    0.6,
    1
   ],
   "baseFogStart": 40,
   "baseFogEnd": 260,
   "theme": "Desert",
   "whiteoutProfile": "",
   "baseWind": 0.3,
   "region": null
  },
  "boundaryTuning": {
   "softStart": 0,
   "windRamp": 14,
   "pushBase": 4,
   "pushGain": 18,
   "hazeLead": 6,
   "failsafe": 26,
   "navInset": 2,
   "tetherSlack": 2,
   "tetherGrace": 1.2
  },
  "quicksand": null,
  "camp": {
   "safeRadius": 10,
   "openShop": true,
   "restoreOnArrive": false
  },
  "safeZone": {
   "radius": 10,
   "height": 6,
   "pushMargin": 1.5,
   "carveNavMesh": true
  },
  "grade": {
   "Bloom": {
    "threshold": 1,
    "intensity": 0.496,
    "scatter": 0.65,
    "clamp": 65472,
    "tint": [
     1,
     0.9,
     0.78,
     1
    ],
    "highQualityFiltering": false,
    "filter": 0,
    "downscale": 0,
    "maxIterations": 6,
    "dirtIntensity": 0
   },
   "Tonemapping": {
    "mode": 1
   },
   "ColorAdjustments": {
    "postExposure": -0.919,
    "contrast": 24.4,
    "colorFilter": [
     1,
     1,
     1,
     1
    ],
    "hueShift": 0,
    "saturation": -11
   },
   "WhiteBalance": {
    "temperature": -9.5,
    "tint": -0.5
   },
   "LiftGammaGain": {
    "lift": [
     1,
     1,
     1,
     -0.007
    ],
    "gamma": [
     1,
     1,
     1,
     0.258
    ],
    "gain": [
     1,
     1,
     1,
     -0.084
    ]
   },
   "ShadowsMidtonesHighlights": {
    "shadows": [
     1,
     1,
     1,
     0
    ],
    "midtones": [
     1,
     1,
     1,
     0
    ],
    "highlights": [
     1,
     1,
     1,
     0
    ],
    "shadowsStart": 0,
    "shadowsEnd": 0.3,
    "highlightsStart": 0.55,
    "highlightsEnd": 1
   },
   "Vignette": {
    "color": [
     0,
     0,
     0,
     1
    ],
    "center": [
     0.5,
     0.5
    ],
    "intensity": 0.276,
    "smoothness": 0.45,
    "rounded": false
   },
   "ChromaticAberration": {
    "intensity": 0
   },
   "FirstPersonExposure": {
    "multiplier": 2.755,
    "gamma": 1.2,
    "effects": 1.3,
    "effectsSaturation": 1.15,
    "flash": 1
   }
  },
  "water": null
 },
 "1-A": {
  "title": "千佛崖",
  "environment": {
   "fog": {
    "enabled": true,
    "mode": 1,
    "color": [
     0.88,
     0.76,
     0.6,
     1
    ],
    "start": 70,
    "end": 420,
    "density": 0.01
   },
   "ambient": {
    "mode": 1,
    "sky": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "equator": [
     0.58,
     0.5,
     0.42,
     1
    ],
    "ground": [
     0.34,
     0.27,
     0.21,
     1
    ],
    "light": [
     0.44,
     0.52,
     0.7,
     1
    ],
    "intensity": 1
   },
   "sun": {
    "forward": [
     -0.6861,
     -0.5878,
     0.4287
    ],
    "color": [
     1,
     0.91,
     0.8,
     1
    ],
    "intensity": 1.45,
    "shadows": 2,
    "shadowStrength": 0.9
   },
   "sky": null,
   "lights": []
  },
  "weather": {
   "baseFogColor": [
    0.88,
    0.76,
    0.6,
    1
   ],
   "baseFogStart": 70,
   "baseFogEnd": 420,
   "theme": "Desert",
   "whiteoutProfile": "",
   "baseWind": 0.3,
   "region": null
  },
  "boundaryTuning": {
   "softStart": 0,
   "windRamp": 14,
   "pushBase": 4,
   "pushGain": 18,
   "hazeLead": 6,
   "failsafe": 26,
   "navInset": 2,
   "tetherSlack": 2,
   "tetherGrace": 1.2
  },
  "quicksand": null,
  "camp": null,
  "safeZone": null,
  "grade": {
   "Bloom": {
    "threshold": 1,
    "intensity": 0.496,
    "scatter": 0.65,
    "clamp": 65472,
    "tint": [
     1,
     0.9,
     0.78,
     1
    ],
    "highQualityFiltering": false,
    "filter": 0,
    "downscale": 0,
    "maxIterations": 6,
    "dirtIntensity": 0
   },
   "Tonemapping": {
    "mode": 1
   },
   "ColorAdjustments": {
    "postExposure": -0.919,
    "contrast": 24.4,
    "colorFilter": [
     1,
     1,
     1,
     1
    ],
    "hueShift": 0,
    "saturation": -11
   },
   "WhiteBalance": {
    "temperature": -9.5,
    "tint": -0.5
   },
   "LiftGammaGain": {
    "lift": [
     1,
     1,
     1,
     -0.007
    ],
    "gamma": [
     1,
     1,
     1,
     0.258
    ],
    "gain": [
     1,
     1,
     1,
     -0.084
    ]
   },
   "ShadowsMidtonesHighlights": {
    "shadows": [
     1,
     1,
     1,
     0
    ],
    "midtones": [
     1,
     1,
     1,
     0
    ],
    "highlights": [
     1,
     1,
     1,
     0
    ],
    "shadowsStart": 0,
    "shadowsEnd": 0.3,
    "highlightsStart": 0.55,
    "highlightsEnd": 1
   },
   "Vignette": {
    "color": [
     0,
     0,
     0,
     1
    ],
    "center": [
     0.5,
     0.5
    ],
    "intensity": 0.276,
    "smoothness": 0.45,
    "rounded": false
   },
   "ChromaticAberration": {
    "intensity": 0
   },
   "FirstPersonExposure": {
    "multiplier": 2.755,
    "gamma": 1.2,
    "effects": 1.3,
    "effectsSaturation": 1.15,
    "flash": 1
   }
  },
  "water": null
 }
} as unknown as Record<string, RoomPlayBase>;
