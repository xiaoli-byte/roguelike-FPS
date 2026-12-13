/**
 * 原版三套蒙皮脸把眼睛烘在头部材质里。沿绑定姿势的眼眶给上下睑做曲线，
 * 在蒙皮前抬高睑面，闭合部分改用毛色和睑缘法线。完全睁开时走原材质。
 */
import { Color, MathUtils, Vector3, Vector4, type Material } from 'three';

type Row = [number, number, number, number];
interface EyeFit {
  model: string;
  /** 面部中线 x、内眼角离中线的距离、基准 y、眼宽倒数（米制）。 */
  bounds: Row;
  /** 前后界限，避开后脑、耳朵和胡须。最后一项保护燎的白眉。 */
  depth: [number, number, number];
  /** 贴合眼眶的凸曲面，z = a + b·x + c·x²，在眼角渐隐。 */
  surface: [number, number, number];
  /** 从内到外的三次贝塞尔控制点，纵坐标以眼宽为单位。 */
  upper: Row;
  lower: Row;
  seam: Row;
  coat: number;
  cheek: number;
}

const eyes: Record<string, EyeFit> = {
  fox: {
    model: 'M_Hero_RedPanda',
    bounds: [-0.00081, 0.038048, 1.266095, 13.141427], depth: [0.387, 0.469, 1], surface: [.452, -.051, .018],
    upper: [0.1596, 0.5532, 0.766, 0.4574], lower: [-0.0638, -0.1915, -0.2234, 0.2872], seam: [0.1383, 0, -0.0106, 0.3191],
    coat: 0xaa4426, cheek: 0xa74522,
  },
  falcon: {
    model: 'M_Hero_FlyingSquirrel',
    bounds: [-0.001133, 0.05181, 1.241619, 9.083045], depth: [0.373, 0.4855, 0], surface: [.484, -.023, -.062],
    upper: [0.1618, 0.8088, 1.25, 0.6176], lower: [-0.0147, -0.1912, -0.3529, 0.3162], seam: [0.0515, 0, 0.0294, 0.4118],
    coat: 0xdca776, cheek: 0xf9d1a9,
  },
  bear: {
    model: 'M_Hero_Pangolin',
    bounds: [-0.00081, 0.049381, 1.578667, 10.294118], depth: [0.478, 0.652, 0], surface: [.608, -.042, -.037],
    upper: [0.05, 0.85, 0.975, 0.9583], lower: [-0.2833, -0.3333, -0.4167, 0.4417], seam: [-0.0917, 0, 0.0083, 0.4917],
    coat: 0xd18f62, cheek: 0xefc095,
  },
};

const params = /* glsl */ `
uniform vec4 lidBounds;
uniform vec3 lidDepth;
uniform vec3 lidSurface;
uniform float closing;
varying vec3 lidCoord;
`;

const shape = /* glsl */ `
  float dx = position.x - lidBounds.x;
  vec2 eye = (vec2(abs(dx), position.y) - lidBounds.yz) * lidBounds.w;
  lidCoord = vec3(eye, position.z);
  bool inLid = closing > 0.0 && position.z > lidDepth.x && position.z < lidDepth.y;
  if (inLid) {
    vec2 r = (eye - vec2(.49, .21)) * vec2(1.56, 1.45);
    float soft = 1. - smoothstep(.52, 1.20, dot(r,r));
    vec3 lidNorm = normalize(vec3(sign(dx) * (.54 + r.x * .38), r.y * .42, 1.));
    objectNormal = normalize(mix(objectNormal, lidNorm, soft * smoothstep(0., .58, closing)));
  }
`;
const lift = /* glsl */ `
  if (inLid) {
    vec2 r = (eye - vec2(.5, .17)) * vec2(1.65, 1.57);
    float z = dot(lidSurface, vec3(1., eye.x, eye.x*eye.x)) - .008*r.y*r.y;
    float cap = 1. - smoothstep(.41, 1.03, dot(r,r));
    transformed.z += clamp(z-position.z, .000, .009) * cap * closing;
  }
`;

const tint = /* glsl */ `
  float lidCover = 0.0;
  float aa = clamp(fwidth(lidCoord.y), .009, .074);
  if (closing > 0.0 && lidCoord.x > 0.0 && lidCoord.x < 1.0 && abs(lidCoord.y) < 1.35 &&
      lidCoord.z > lidDepth.x && lidCoord.z < lidDepth.y) {
    float x = lidCoord.x, y = lidCoord.y, q = 1.0 - x;
    vec4 weights = vec4(q*q*q, 3.*q*q*x, 3.*q*x*x, x*x*x);
    float top = dot(lidUpper, weights), bottom = dot(lidLower, weights), seam = dot(lidSeam, weights);
    float ends = smoothstep(0., .064, min(x,q));
    float mask = ends * smoothstep(bottom-.071, bottom+.007, y) * (1.-smoothstep(top+.015, top+.13, y));
    mask *= 1. - lidDepth.z * smoothstep(.25, .62, diffuseColor.g) * smoothstep(top-.057, top+.003, y);
    float upper = mix(top+.147, seam-.006, closing);
    float lower = mix(bottom-.085, seam+.006, closing);
    float cover = smoothstep(-aa, aa, max(y-upper, lower-y)+.01);
    vec3 fur = mix(lidCheek, lidCoat, smoothstep(seam-.008, top+.061, y));
    float lineWidth = .009 + .017*sqrt(x*q*4.);
    float lash = 1.-smoothstep(lineWidth-aa*.45, lineWidth+aa, abs(y-upper));
    float relief = smoothstep(-.12, .03, y-upper);
    fur *= mix(1.03, .99, relief) - .18*(1.-smoothstep(.01, .16, abs(y-upper)));
    vec3 lid = mix(fur, vec3(.03, .009, .006), lash);
    lidCover = max(cover, lash) * mask * smoothstep(0., .27, closing);
    diffuseColor.rgb = mix(diffuseColor.rgb, lid, lidCover);
  }
`;

function blink(t: number, start: number, hold = .046): number {
  const u = t - start;
  return MathUtils.smoothstep(u, 0, .072) * (1 - MathUtils.smoothstep(u, .072 + hold, .206 + hold));
}

type Gesture = { index: number; u: number; w: number };
/** 与动作共用时间，暂停、单步、慢放时一起停走。 */
export function blinkAmount(id: string, idle: number, intro: number, f: Gesture | null): number {
  if (intro >= 0) return blink(intro, id === 'fox' ? .71 : id === 'falcon' ? .78 : 1.27);
  const t = idle % (id === 'fox' ? 11.9 : id === 'falcon' ? 10.5 : 13.8);
  let rest: number;
  if (id === 'falcon') rest = Math.max(blink(t, 1.28), blink(t, 4.67), blink(t, 4.99, .026), blink(t, 8.78));
  else if (id === 'bear') rest = Math.max(blink(t, 2.12, .075), blink(t, 6.32), blink(t, 11.48, .088));
  else rest = Math.max(blink(t, 1.66), blink(t, 5.93, .068), blink(t, 9.23));
  if (f) {
    // 接住爆竹后、火苗窜起时，护腕放电或嗅风时，以及武僧点头、伸懒腰时。
    const { index, u, w } = f;
    let reaction: number;
    if (id === 'fox') reaction = index === 1 ? blink(u, .86, .12) : blink(u, index === 0 ? 1.62 : .73);
    else if (id === 'falcon') reaction = index === 0 ? blink(u, .94, .09) : blink(u, index === 1 ? .65 : .61);
    else reaction = index === 2 ? blink(u, .95, .34) : blink(u, index === 0 ? 1.65 : 2.26);
    return MathUtils.lerp(rest, reaction, w);
  }
  return rest;
}

/** 只改当前实例的克隆材质。旧原型或其他模型继续使用自己的眼睛。 */
export function bindEyelids(id: string, materials: readonly Material[]) {
  const fit = eyes[id];
  if (!fit) return;
  const faces = materials.filter(m => m.name === fit.model && m.type === 'MeshStandardMaterial');
  if (!faces.length) return;
  const closing = { value: 0 };
  const uniforms = {
    closing,
    lidBounds: { value: new Vector4(...fit.bounds) }, lidDepth: { value: new Vector3(...fit.depth) },
    lidSurface: { value: new Vector3(...fit.surface) },
    lidUpper: { value: new Vector4(...fit.upper) }, lidLower: { value: new Vector4(...fit.lower) },
    lidSeam: { value: new Vector4(...fit.seam) },
    lidCoat: { value: new Color(fit.coat) }, lidCheek: { value: new Color(fit.cheek) },
  };
  for (const material of faces) {
    material.customProgramCacheKey = () => 'court-eyelids-v1';
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = params + shader.vertexShader
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + shape)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + lift);
      shader.fragmentShader = params + /* glsl */ `
        uniform vec4 lidUpper, lidLower, lidSeam;
        uniform vec3 lidCoat, lidCheek;
      ` + shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + tint)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
          vec3 lidBeforeMap = normal * faceDirection;
          #include <normal_fragment_maps>
          if (lidCover > 0.) {
            normal = normalize(mix(normal, lidBeforeMap, lidCover));
            roughnessFactor = mix(roughnessFactor, .91, lidCover);
            metalnessFactor *= 1.-lidCover;
          }
        `)
        .replace('#include <aomap_fragment>', /* glsl */ `
          vec3 priorBounce = reflectedLight.indirectDiffuse;
          #include <aomap_fragment>
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, priorBounce, .96*lidCover);
        `);
    };
  }
  let idle = 0;
  return (dt: number, intro: number, gesture: Gesture | null) => {
    idle = intro >= 0 ? 0 : idle + dt;
    closing.value = blinkAmount(id, idle, intro, gesture);
  };
}
