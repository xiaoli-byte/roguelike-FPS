import * as THREE from 'three';
import { Atmosphere, ATMOSPHERE_WIND_GLSL, atmosphereNoise } from './Atmosphere';

/**
 * 云天（docs/art/composition.md 第 8 节）：叠在原有天空（渐变天球 / 天空盒 / 纯色背景）之上的三层云，只画在天空像素上。
 *   低云  读的就是 Atmosphere 的云影图，按云底高度沿光线投回天上：天上的云和地上的影子是同一批、同向同速——
 *         影子从谷那头走过来的时候，抬头能看到那朵云。边缘和内部用共用噪声撕出团块。
 *   中云  噪声生成的大片碎云，更高、风更大，但离得远，看上去比低云慢（层与层之间有视差）。
 *   高云  顺风拉成丝的卷云，最高最慢，很薄。
 * 光：从下面看云——厚的地方是云底，偏冷偏暗（空气色）；薄的边缘透光，朝太阳的一侧偏暖发亮，太阳附近的薄边有一圈银边。
 *     越靠近地平线越淡、越偏雾色（云也吃空气透视）。
 * 熔火章的天是烟：white = 0 时不发白，亮面只到雾色，底下被地面的火映红（ember），不要白云。
 * 团块积云（puff / crisp / bulk / cover / reach，第一章重做版用）：低云画成一团团轮廓清楚、顶亮底柔的白积云；不给时走原来的分支。
 * 日晕（sunGlow）：烘焙的天空盒里往往没有太阳，开了之后在平行光的方向画日盘和光晕，被云遮住；
 *     逆光的光柱（SunShafts）就是从这块够亮的天取光的。原天空已经画了太阳的图给 0。
 *     天空盒（scene.background 是立方体贴图）里画没画太阳会自己查一遍：六个面里有一小团烧白的像素就算有，
 *     这时不再画日晕——天空盒里的太阳和平行光往往不在一个方向（2-1），再画一个就是两个太阳。
 * 颜色是显示空间的（和 Atmosphere 一样，直接出到画布）。
 *
 * 用法（先 Atmosphere.bind；风、时间、日光、雾色都读它的，不用每帧调别的）：
 *   const clouds = new CloudSky(cloudSkyForChapter(chapter));
 *   group.add(clouds.mesh);
 *   clouds.dispose();   // 卸载这张图时
 */
export interface CloudSkyProfile {
  /** 低云（投下云影的那一层）的浓度 0..1。0 = 没有低云（熔火章） */
  low: number;
  /** 中云的云量 0..1 */
  mid: number;
  /** 高云（卷云）的云量 0..1 */
  high: number;
  /** 低云云底的高度（Atmosphere 基准高度以上，m）。中云在它的 2.2 倍高，高云 5 倍高 */
  height: number;
  /** 亮面发白的程度 0..1：1 = 白云（日光色往白里偏），0 = 烟（亮面只到雾色） */
  white: number;
  /** 亮面的亮度倍率 */
  lit: number;
  /** 云底 / 背阳面 = 空气色 × 这个倍率（偏冷） */
  shade: number;
  /** 烟的底下被地面的火映上的颜色（显示空间）；白云给 [0, 0, 0] */
  ember: [number, number, number];
  /** 日盘和光晕的强度；原天空已经有太阳的图给 0 */
  sunGlow: number;
  /**
   * 以下是低云的「团块积云」画法（第一章概念图：淡蓝天上一团团轮廓分明的白积云，顶亮底柔、团间露蓝天）。
   * 都不给（或都是 0）时着色器走原来的分支，画面和原来一模一样（高原、海子、检视页靠这个不变）。
   * 团块化程度 0..1：云影图取两级模糊（并成一大团的外形 + 团边一个个云块），边上用鼓包噪声长出圆鼓的小团（花椰菜顶），
   * 代替原来的撕碎；云层近地平线微微弯成穹顶（不压成细条），远处只剩稀疏的大团
   */
  puff?: number;
  /** 轮廓锐度 0..1：0 = 原来那道很宽的软边，1 = 一两个像素的清楚轮廓（背光的那一侧仍留一点软） */
  crisp?: number;
  /**
   * 体积感 0..1：按「朝光那边还有多少云」打明暗——迎光的一侧（高日下就是团的上半）亮白、带一点日光的暖，
   * 背光的下半（团底）退到云底色（淡紫灰），每个小鼓包也各有亮暗面。0 = 不打这套明暗，整团都是亮面色
   */
  bulk?: number;
  /** 团块云的云量 0..1：0.5 = 和地上的云影一样大，往上团更大、并得更多，往下团更小、蓝天更多 */
  cover?: number;
  /** 低云一直画到多远（水平距离，云影图格数）。原来 3.4 格外淡掉交给中云；团块云想一排排压到地平线就给大一点 */
  reach?: number;
  /**
   * 团更大更圆、成簇 0..1：团的外形改由一层圆团（云底上约 300 m 一个）决定，云影图只管「这一片云多不多」——云影密处圆团长大并成一簇，
   * 稀处缩小或没有；不再有云块连成的长链（拉丝）和碎块。0 = 现在的样子；建议 0 或 1（中间值两套都要算，贵一些）
   */
  round?: number;
  /**
   * 画面上圆的鼓包 0..1：鼓包噪声改在天球坐标上取（画面上各向同性，低仰角也不压成横丝），跟着云飘；数值是鼓包的强弱。
   * 0 = 现在的平面鼓包噪声
   */
  lobe?: number;
  /** 团底平 0..1：团底那一圈不长鼓包、轮廓顺着团体走，整片压成云底色（淡紫灰），边缘留软。0 = 现在的样子 */
  flat?: number;
}

/**
 * 章节默认值。沙寺：云少、高处有丝；霜山：云厚、偏冷；熔火：没有白云，两层慢慢滚的烟、底下映红；雪域：一朵朵清楚的积云、天最透。
 */
export const CLOUD_SKY_PROFILES = {
  desert: { low: 0.7, mid: 0.3, high: 0.55, height: 520, white: 1, lit: 1, shade: 0.82, ember: [0, 0, 0], sunGlow: 0.7 },
  frost: { low: 0.7, mid: 0.5, high: 0.3, height: 430, white: 0.9, lit: 0.9, shade: 0.74, ember: [0, 0, 0], sunGlow: 0.5 },
  inferno: { low: 0, mid: 0.8, high: 0.65, height: 380, white: 0, lit: 0.8, shade: 0.42, ember: [0.26, 0.08, 0.03], sunGlow: 0 },
  plateau: { low: 0.95, mid: 0.22, high: 0.4, height: 650, white: 1, lit: 1.04, shade: 0.84, ember: [0, 0, 0], sunGlow: 0.7 },
} satisfies Record<string, CloudSkyProfile>;

/** 按章节号（1 沙寺 / 2 霜山 / 3 熔火 / 4 雪域）取一份新的默认值 */
export function cloudSkyForChapter(chapter: number): CloudSkyProfile {
  const p = chapter === 2 ? CLOUD_SKY_PROFILES.frost : chapter === 3 ? CLOUD_SKY_PROFILES.inferno : chapter === 4 ? CLOUD_SKY_PROFILES.plateau : CLOUD_SKY_PROFILES.desert;
  return { ...p, ember: [...p.ember] as [number, number, number] };
}

const VERTEX = /* glsl */ `
uniform float uOn;
varying vec3 vDir;
void main() {
	vDir = position;
	// 只取视图矩阵的旋转：天球永远以相机为中心；z = w 落在远裁面上，只有没被任何东西盖住的天空像素过得了深度测试
	vec4 clip = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position = uOn > 0.5 ? clip.xyww : vec4( 2.0, 2.0, 2.0, 1.0 );
}
`;

const FRAGMENT = /* glsl */ `
${ATMOSPHERE_WIND_GLSL}
uniform sampler2D sfCloudTex;
uniform sampler2D tNoise;
uniform vec4 sfCloud;      // x 1 / 云影图边长, yz 漂移偏移
uniform vec4 sfCloudSlope; // xy 太阳方向 xz / y
uniform vec4 sfAtmoA;      // z 基准高度
uniform vec4 sfAtmoSunDir;
uniform vec4 sfSunLight;
uniform vec4 sfDaylight;   // x 主光能量 × 太阳在地平线上的份额, y 环境亮度（都相对接上时）
uniform vec4 sfAtmoAir;
uniform vec4 sfAtmoMist;
uniform vec4 uCover; // 低, 中, 高, 发白
uniform vec4 uShape; // 云底高度（基准以上）, 亮面倍率, 暗面倍率, 日晕
uniform vec3 uEmber;
varying vec3 vDir;

// 低云：云影图沿光线投回云底高度。云影图的边是硬的（影子要清楚），云要的是厚度：取模糊过的那几级（边缘成了一道缓坡，
// 零碎的小云絮被抹掉，只剩大块），再用噪声把缓坡撕成团块。噪声的坐标在云影图自己的平铺空间里，跟着云一起走
float lowCloud( vec2 p, float h ) {
	vec2 uv = ( p - sfCloudSlope.xy * h ) * sfCloud.x + sfCloud.yz;
	float m = 1.0 - texture2D( sfCloudTex, uv, 3.6 ).r;
	vec4 n = texture2D( tNoise, uv * 2.0 );
	return m + ( n.r * 0.6 + n.b * 0.4 - 0.5 ) * 0.6 + ( n.a - 0.5 ) * 0.22 - 0.34;
}
float midCloud( vec2 q ) {
	vec4 n = texture2D( tNoise, q );
	return ( n.r * 0.6 + n.b * 0.22 + n.a * 0.18 - mix( 0.86, 0.34, uCover.y ) ) * 2.2;
}
float highCloud( vec2 q ) {
	vec4 n = texture2D( tNoise, q );
	return smoothstep( 0.0, 0.36, n.g * 0.62 + n.r * 0.38 - mix( 0.9, 0.36, uCover.z ) );
}
#ifdef CLOUD_PUFF
uniform vec4 uPuff;  // x 团块化, y 轮廓锐度, z 体积感, w 云量
uniform vec4 uPuff2; // x 低云画到多远（格）, y 团更大更圆, z 画面上圆的鼓包, w 团底平
uniform sampler2D tPuff; // 圆球堆的鼓包图（r 三层球叠起来、g 只有大球那层），见 puffTexture()
// 团块积云的「体」：同一张云影图取两级模糊——糊得多的那级把相邻的云块并成一大团（团的外形），糊得少的那级留着团里
// 一个个云块（团边上的大鼓包）；远处（fd → 1）只剩大团。团块化为 0 时两级都退回原来的 3.6 级（= 原来的那一个取样）
float puffBody( vec2 uv, float fd ) {
	float b = 0.0;
	if ( uPuff2.y < 1.0 ) {
		float mc = 1.0 - texture2D( sfCloudTex, uv, mix( 3.6, 4.0, uPuff.x ) ).r;
		float mb = 1.0 - texture2D( sfCloudTex, uv, mix( 3.6, 2.4, uPuff.x ) ).r;
		b = 0.5 * ( mc + mb ) + uPuff.x * ( 0.05 * mc + 0.15 * mb + ( mc - mb ) * 0.6 * fd );
	}
	// 团更大更圆（uPuff2.y）：团的外形改由鼓包图里那层大圆球（云底平面上约 300 m 一个，画面上是扁圆）决定，
	// 云影图糊到只剩「这一片云影多不多」——云影密的地方圆团长大、并成一簇，稀的地方缩小或没有（和地上的影子大体对得上）
	if ( uPuff2.y > 0.0 ) {
		float dens = 1.0 - texture2D( sfCloudTex, uv, 5.2 ).r;
		float ball = texture2D( tPuff, uv * 0.6 + vec2( 0.13, 0.71 ) ).g;
		b = mix( b, 1.25 * ball * ( 0.35 + 0.9 * dens ), uPuff2.y );
	}
	return b;
}
// 体 → 轮廓：门槛附近拉成一道固定宽度的坡（−1 云外 … 1 云里）。鼓包噪声只能在这道坡里推轮廓：
// 晴空里不会冒出碎云点，糊开的大团也不会被噪声撕成一片碎鳞
float puffBand( float m, float macro ) { return smoothstep( -1.0, 1.0, ( m + macro ) / 0.45 ) * 2.0 - 1.0; }
// 鼓包：噪声 a 通道是脊状 fbm，0.5 − a 就是「圆鼓包 + 尖折痕」——轮廓长出一个个圆鼓的小团（花椰菜边），折痕处凹进去
float puffLobes( vec4 n, float fd ) { return ( ( 0.5 - n.a ) * 0.9 + ( n.r - 0.5 ) * 0.25 + ( n.b - 0.5 ) * 0.1 ) * ( 1.0 - 0.6 * fd ); }
// 画面上圆的鼓包（uPuff2.z）：平面上的噪声在低仰角被压成横丝，而且噪声里本来就没有「圆球」。改用一张圆球堆的高度图
// （大中小三层圆球叠起来：球上长小球，就是花椰菜），取在天球的「方位角 × 墨卡托仰角」上——这套坐标在画面上各向同性，
// 鼓包在哪个仰角都是圆的；方位角一圈正好 7 格（无缝，大球约 5°、小球 1° 多）。云在飘：按这一点上云的角速度做两相交替的
// 流动贴图（每相 8 秒，交叉淡入淡出、按方差补回对比度），鼓包跟着团一起走
const float SKY_LOBE_S = 1.11408; // 7 / 2π
// 返回 xy 处、和往 dir 挪一步处的鼓包高度（同一套两相，每个小球的亮暗面拿这两份比）
vec2 skyPuff( vec2 xy, vec2 vel, vec2 dir ) {
	float t = sfWind.w / 8.0;
	float p1 = fract( t ), p2 = fract( t + 0.5 );
	float k1 = floor( t ), k2 = floor( t + 0.5 ) + 17.0;
	vec2 c1 = xy - vel * ( p1 * 8.0 ) + fract( vec2( 0.754877, 0.569840 ) * k1 ) * 7.0;
	vec2 c2 = xy - vel * ( p2 * 8.0 ) + fract( vec2( 0.754877, 0.569840 ) * k2 ) * 7.0;
	float w = abs( 2.0 * p1 - 1.0 ); // 第一相在 p1 = 0.5 时最满，换相的那一刻权重是 0（看不出跳）
	float norm = 1.0 / sqrt( w * w + ( 1.0 - w ) * ( 1.0 - w ) );
	// 取样糊半级多：球与球之间的折痕不硬，亮暗面是圆的
	vec2 hh = vec2( mix( texture2D( tPuff, c1, 0.7 ).r, texture2D( tPuff, c2, 0.7 ).r, w ), mix( texture2D( tPuff, c1 + dir, 0.7 ).r, texture2D( tPuff, c2 + dir, 0.7 ).r, w ) );
	return 0.58 + ( hh - 0.58 ) * norm;
}
#endif
// 低云 / 中云返回的是「云量超出门槛多少」：刚过门槛就不透明（云的轮廓），再往里才慢慢变厚（明暗的渐变）
float cloudAlpha( float raw ) { return smoothstep( -0.04, 0.4, raw ); }
float cloudThick( float raw ) { return smoothstep( 0.0, 0.95, raw ); }
// 一层云的颜色：raw 这一点、toSun 往太阳方向挪一步之后的云量（那边更薄 = 这一点朝着太阳）
vec3 shadeCloud( float raw, float toSun, vec3 lit, vec3 shade, float rim ) {
	// 薄处透光最亮，越厚越接近云底的颜色；朝太阳的一侧再亮一点。底限 0.25：云底也不是一块灰板
	float thick = cloudThick( raw ), edge = cloudAlpha( raw );
	float bright = clamp( 1.0 - thick * 0.72 + ( thick - cloudThick( toSun ) ) * 1.3, 0.25, 1.0 );
	return min( mix( shade, lit, bright ) + sfSunLight.rgb * ( rim * edge * ( 1.0 - thick ) * 1.2 ), vec3( 0.95 ) );
}

void main() {
	vec3 d = normalize( vDir );
	float up = d.y;
	vec3 sun = sfAtmoSunDir.xyz;
	float toward = max( dot( d, sun ), 0.0 ), t2 = toward * toward, t4 = t2 * t2, t16 = t4 * t4 * t4 * t4;
	vec3 fog = sfAtmoMist.rgb, sunColor = sfSunLight.rgb;
	// 云的亮面靠主光（七成）和天光（三成）：主光被压暗时（首领日蚀压到一成多）白云不能还是白的，跟着暗到接近云底
	float day = clamp( 0.3 * sfDaylight.y + 0.7 * sfDaylight.x, 0.1, 1.2 );
	float sunPeak = max( sunColor.r, max( sunColor.g, sunColor.b ) );
	vec3 sunHue = sunPeak > 1e-3 ? sunColor / sunPeak : vec3( 1.0 );
	vec3 lit = mix( fog, mix( vec3( 1.0 ), sunHue, 0.5 ) * day, uCover.w ) * uShape.y;
	// 云底：空气色往蓝灰里偏（云下偏冷）；烟（white = 0）不偏，就是雾色压暗
	vec3 air = mix( fog, sfAtmoAir.rgb, 0.6 );
	vec3 shade = mix( air, vec3( 0.86, 0.93, 1.08 ) * dot( air, vec3( 0.3, 0.5, 0.2 ) ), 0.6 * uCover.w ) * uShape.z;
	// 亮面不比云底暗（压得很暗时两者接近，别反过来）
	lit = max( lit, shade * 1.04 );
	float rim = t16 * uCover.w * 0.45;

	vec3 color = vec3( 0.0 );
	float alpha = 0.0;
	if ( up > 0.004 ) {
		float base = uShape.x, rise = 1.0 / max( up, 0.03 );
		vec2 heading = sfWind.xy, drift = heading * ( sfWind.z * sfWind.w ), sunXZ = sun.xz / max( length( sun.xz ), 1e-3 );
		float horizon = smoothstep( 0.012, 0.17, up );

		// 高云：顺风拉成丝（沿风向 9 km 一格、横向 2.4 km 一格），最薄
		if ( uCover.z > 0.0 ) {
			float h = base * 5.0;
			vec2 p = cameraPosition.xz + d.xz * ( h * rise ) - drift * 1.6;
			float rho = highCloud( vec2( dot( p, heading ) / 9000.0, dot( p, vec2( -heading.y, heading.x ) ) / 2400.0 ) ) * 0.55 * horizon;
			vec3 c = mix( shade, lit, 0.8 ) + sunColor * ( rim * 0.5 );
			color = c * rho;
			alpha = rho;
		}
		// 中云：大片碎云，3.4 km 一格
		if ( uCover.y > 0.0 ) {
			float h = base * 2.2;
			vec2 p = ( cameraPosition.xz + d.xz * ( h * rise ) - drift * 1.3 ) / 3400.0;
			float raw = midCloud( p ), rho = cloudAlpha( raw );
			float a = rho * 0.92 * horizon;
			vec3 c = shadeCloud( raw, midCloud( p + sunXZ * 0.022 ), lit, shade, rim ) + uEmber * ( rho * ( 1.0 - up ) * ( 1.0 - up ) );
			color = color * ( 1.0 - a ) + c * a;
			alpha = alpha * ( 1.0 - a ) + a;
		}
#ifdef CLOUD_PUFF
		// 低云（团块积云）：同一张云影图、同一个投影，天上的团和地上的影子还是同一批
		if ( uCover.x > 0.0 ) {
			float h = sfAtmoA.z + base;
			// 云层微微弯成穹顶（像落在一层球壳上）：抬头 20° 以上和平面几乎一样（天上的团对得上地上的影子），
			// 越近地平线越比平面近、压扁得越少——平面上的团在 10° 以下会被压成一道道细条，积云在地平线上还是一个个有厚度的小团
			float reach = max( h - cameraPosition.y, 0.0 ) / sqrt( up * up + 0.0169 * uPuff.x * uPuff.x + 1e-6 );
			vec2 p = cameraPosition.xz + d.xz * reach;
			vec2 uv = ( p - sfCloudSlope.xy * h ) * sfCloud.x + sfCloud.yz;
			float flatLen = length( d.xz ), dist = reach * flatLen * sfCloud.x, far = uPuff2.x;
			// 远处：小块淡掉只剩大团（fd），团也稀下去——地平线上是一排排小团，不是一整片碎鳞
			float fd = smoothstep( 0.25 * far, 0.75 * far, dist ) * uPuff.x;
			// 一片片的疏密（约 400 m 一块）：团扎堆、中间空出大块蓝天，也打散平铺的重复
			float region = texture2D( tNoise, uv * 0.29 + vec2( 0.53, 0.21 ) ).g - 0.5;
			float macro = -0.34 + ( uPuff.w - 0.5 ) * 1.4 + ( region * ( 0.9 + 0.3 * uPuff2.y ) - smoothstep( 0.3 * far, far, dist ) ) * uPuff.x;
			// 光从哪边来（在云底这张面上）：太阳的水平方向 + 「上方」——从下往上看一团云，团的上半在画面上方，
			// 落到面上就是离相机更近的一侧（−视线水平方向）。高日时光从团顶照下来，低日时从太阳那侧照过来
			vec2 L = sun.xz - ( d.xz / max( flatLen, 1e-3 ) ) * ( sun.y * smoothstep( 0.05, 0.35, flatLen ) );
			L /= max( length( L ), 1e-3 );
			// 朝光走一大步看团体：离迎光的那道边（高日下是团顶）多远
			float s2 = puffBand( puffBody( uv + L * 0.045, fd ), macro );
			// 往远处走一步（画面上往下）：离团底那道边多远——团底退到云底色、轮廓留软
			float s3 = puffBand( puffBody( uv + ( d.xz / max( flatLen, 1e-3 ) ) * 0.06, fd ), macro );
			float litEdge = 1.0 - smoothstep( -0.7, 0.5, s2 ), darkEdge = 1.0 - smoothstep( -0.7, 0.6, s3 );
			float m0 = puffBody( uv, fd ), s0 = puffBand( m0, macro );
			vec4 n;
			float lobe0, bump;
			if ( uPuff2.z > 0.0 ) {
				// 画面上圆的鼓包：天球坐标 + 这一点上云的角速度（风吹着云底平面上的点走，换算成方位角 / 仰角的变化率）
				float cosE = max( flatLen, 0.05 ), sinE = clamp( up, 0.0, 0.98 );
				vec2 xy = vec2( atan( d.z, d.x ), 0.5 * log( ( 1.0 + sinE ) / ( 1.0 - sinE ) ) ) * SKY_LOBE_S;
				vec2 rh = d.xz / max( flatLen, 1e-3 ), wv = sfWind.xy * sfWind.z;
				float R = max( reach * flatLen, 1.0 ), hr = max( h - cameraPosition.y, 1.0 );
				vec2 vel = vec2( dot( wv, vec2( -rh.y, rh.x ) ) / R, -hr * dot( wv, rh ) / ( ( R * R + hr * hr ) * cosE ) ) * SKY_LOBE_S;
				// 每个小球朝光的一面亮：天球坐标里往太阳那边挪一小步再取一次，比两处的高低
				float sunE = clamp( sun.y, 0.0, 0.98 ), dPhi = atan( sun.z, sun.x ) - atan( d.z, d.x );
				dPhi -= 6.2831853 * floor( ( dPhi + 3.1415927 ) / 6.2831853 );
				vec2 toSunSky = vec2( dPhi * SKY_LOBE_S, 0.5 * log( ( 1.0 + sunE ) / ( 1.0 - sunE ) ) * SKY_LOBE_S - xy.y );
				toSunSky /= max( length( toSunSky ), 1e-3 );
				vec2 ph = skyPuff( xy, vel, toSunSky * 0.012 );
				n = vec4( ph.x );
				lobe0 = ( ph.x - 0.58 ) * 1.1 * uPuff2.z * ( 1.0 - 0.6 * fd );
				// 团里面的小球亮暗压轻一点（团顶那一圈最清楚），不然整团满是小折痕
				bump = clamp( ( ph.x - ph.y ) * 9.0 * uPuff2.z, -0.22, 0.22 ) * ( 0.45 + 0.55 * litEdge );
			} else {
				vec2 nuv = uv * 3.3 + vec2( 0.37, 0.11 );
				n = texture2D( tNoise, nuv );
				lobe0 = puffLobes( n, fd );
				// 朝光一小步看鼓包：每个小团朝光的一面亮、背光的一面（团与团之间的折痕）暗
				bump = clamp( ( lobe0 - puffLobes( texture2D( tNoise, nuv + L * 0.033 ), fd ) ) * 2.2, -0.28, 0.28 );
			}
			// 鼓包长在迎光的团顶上（花椰菜顶），背光的团底收平；团底平（uPuff2.w）：团底那一圈不长鼓包、轮廓顺着团体走
			float bottom = darkEdge * ( 1.0 - litEdge );
			float lobes = lobe0 * ( 0.5 + 1.5 * litEdge ) * ( 1.0 - uPuff2.w * bottom );
			float erode = ( n.r * 0.6 + n.b * 0.4 - 0.5 ) * 0.6 + ( n.a - 0.5 ) * 0.22;
			// 折痕只把轮廓往里压，团里面不会被压出窟窿
			float raw = mix( m0 + erode + macro, max( s0 * 0.5 + lobes * smoothstep( -1.0, -0.3, s0 ), s0 * 0.5 - 0.12 ), uPuff.x );
			// 轮廓：锐度给的窄窗 + 至少一个多像素宽（不闪）；背光的那道边（团底）留软
			float lo = mix( -0.04, 0.0, uPuff.y ), wid = mix( 0.44, 0.06, uPuff.y ) * ( 1.0 + darkEdge * ( 1.0 - litEdge ) * 5.0 * uPuff.y );
			wid = max( wid, fwidth( raw ) * 1.5 );
			float rho = smoothstep( lo, lo + wid, raw );
			float a = rho * uCover.x * horizon * ( 1.0 - smoothstep( mix( 0.55, 0.8, uPuff.x ) * far, mix( 1.0, 1.25, uPuff.x ) * far, dist ) );
			// 明暗：团身是亮的；迎光的那道边最亮，背光的那道边（高日下就是团底）退到云底色，小鼓包朝光的一面亮、背光的一面暗
			// 体积感 = 这套明暗的对比：0 时整团都是亮面色
			float bright = 1.0 - uPuff.z * ( 1.0 - clamp( 0.58 + 0.42 * litEdge - 0.8 * darkEdge * ( 1.0 - litEdge ) + bump, 0.0, 1.0 ) );
			// 团底平：底下那一圈整片压成云底色（淡紫灰），和上面亮的团身分开
			bright *= 1.0 - 0.5 * uPuff2.w * uPuff.z * smoothstep( 0.2, 0.7, bottom );
			// 云底：云底色往淡紫蓝里偏，并且不比亮面暗太多（概念图的云底是淡紫灰，不是灰板）
			vec3 under = mix( shade, lit * vec3( 0.74, 0.76, 0.88 ), 0.4 );
			float thin = 1.0 - cloudThick( raw );
			vec3 vol = mix( under, lit, bright ) + sunColor * ( litEdge * thin * 0.2 + rim * rho * thin * 1.2 );
			vec3 c = vol + uEmber * ( rho * ( 1.0 - up ) * ( 1.0 - up ) );
			color = color * ( 1.0 - a ) + c * a;
			alpha = alpha * ( 1.0 - a ) + a;
		}
#else
		// 低云：和地上的云影是同一批。云影图是平铺的，远处会看出重复，三四格之外淡掉交给中云
		if ( uCover.x > 0.0 ) {
			float h = sfAtmoA.z + base;
			float reach = max( h - cameraPosition.y, 0.0 ) * rise;
			vec2 p = cameraPosition.xz + d.xz * reach;
			float raw = lowCloud( p, h ), rho = cloudAlpha( raw );
			float a = rho * uCover.x * horizon * ( 1.0 - smoothstep( 1.8, 3.4, reach * length( d.xz ) * sfCloud.x ) );
			vec3 c = shadeCloud( raw, lowCloud( p + sunXZ * ( 0.05 / sfCloud.x ), h ), lit, shade, rim ) + uEmber * ( rho * ( 1.0 - up ) * ( 1.0 - up ) );
			color = color * ( 1.0 - a ) + c * a;
			alpha = alpha * ( 1.0 - a ) + a;
		}
#endif
		// 云也吃空气透视：越靠近地平线越偏雾色
		color = mix( color, fog * alpha, ( 1.0 - horizon ) * 0.7 + 0.12 );
	}
	// 日盘和光晕：被云遮住；地平线以下收掉
	if ( uShape.w > 0.0 ) {
		float disc = smoothstep( 0.99988, 0.99994, toward );
		float glow = disc * 2.4 + pow( toward, 700.0 ) * 0.9 + pow( toward, 60.0 ) * 0.26 + t4 * t4 * 0.07;
		color += sunColor * ( glow * uShape.w * ( 1.0 - 0.88 * alpha ) * smoothstep( -0.03, 0.04, up ) );
	}
	if ( alpha < 0.002 && dot( color, vec3( 1.0 ) ) < 0.004 ) discard;
	gl_FragColor = vec4( color, alpha ); // 预乘：云盖住后面的天，日晕加上去
}
`;

let puffTex: THREE.DataTexture | null = null;

/**
 * 团块积云的鼓包图（RG8，256² 可平铺，第一次要的时候才生成）：大中小三层圆球，每层是一片抖动网格上的球（同层取最高）。
 * r = 三层的球面高度 √(r² − d²) 按 1 : 0.55 : 0.2 叠起来——大球上长中球、中球上长小球（花椰菜）；g = 只有大球那一层（圆团的外形）。
 * 确定性（整数哈希）。
 */
function puffTexture(): THREE.DataTexture {
  if (puffTex) return puffTex;
  const N = 256, SOFT = 10, total = new Float32Array(N * N), layerH = new Float32Array(N * N), big = new Float32Array(N * N);
  const hash = (x: number, y: number, s: number): number => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const layer = (cells: number, r0: number, r1: number, weight: number, seed: number): void => {
    layerH.fill(0);
    for (let cj = 0; cj < cells; cj++) for (let ci = 0; ci < cells; ci++) {
      const cx = (ci + 0.5 + (hash(ci, cj, seed) - 0.5) * 0.9) / cells * N, cy = (cj + 0.5 + (hash(ci, cj, seed + 1) - 0.5) * 0.9) / cells * N;
      const r = (r0 + (r1 - r0) * hash(ci, cj, seed + 2)) * N, rr = r * r;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, q = rr - dx * dx - dy * dy;
        if (q <= 0) continue;
        const k = (((y % N) + N) % N) * N + (((x % N) + N) % N);
        layerH[k] += Math.exp(SOFT * Math.sqrt(q) / (r1 * N));
      }
    }
    // 同层的球取「软的最高」（log Σ exp）：球与球之间的折痕是圆的，打亮暗面时不出硬棱
    for (let k = 0; k < N * N; k++) layerH[k] = Math.max(0, Math.log(Math.max(layerH[k], 1)) / SOFT);
    for (let k = 0; k < N * N; k++) total[k] += layerH[k] * weight;
    if (weight === 1) big.set(layerH);
  };
  layer(5, 0.1, 0.16, 1, 11);
  layer(10, 0.05, 0.08, 0.55, 23);
  layer(20, 0.025, 0.04, 0.2, 37);
  let hi = 0;
  for (let k = 0; k < N * N; k++) hi = Math.max(hi, total[k]);
  const px = new Uint8Array(N * N * 2);
  for (let k = 0; k < N * N; k++) {
    px[k * 2] = Math.round(255 * total[k] / hi);
    px[k * 2 + 1] = Math.round(255 * Math.min(1, big[k]));
  }
  puffTex = new THREE.DataTexture(px, N, N, THREE.RGFormat, THREE.UnsignedByteType);
  puffTex.wrapS = puffTex.wrapT = THREE.RepeatWrapping;
  puffTex.magFilter = THREE.LinearFilter;
  puffTex.minFilter = THREE.LinearMipmapLinearFilter;
  puffTex.generateMipmaps = true;
  puffTex.colorSpace = THREE.NoColorSpace;
  puffTex.needsUpdate = true;
  return puffTex;
}

/** 给了团块积云的参数（任一个大于 0）：着色器编进 CLOUD_PUFF 分支 */
function puffy(p: CloudSkyProfile): boolean {
  return (p.puff ?? 0) > 0 || (p.crisp ?? 0) > 0 || (p.bulk ?? 0) > 0;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/** 立方体天空盒里是不是已经画了太阳：每个面缩到 48×48，有三个以上烧白的像素（亮度 ≥ 0.95）就算有 */
function skyboxHasSun(texture: THREE.CubeTexture): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return false;
    for (const image of texture.image as CanvasImageSource[]) {
      context.drawImage(image, 0, 0, 48, 48);
      const data = context.getImageData(0, 0, 48, 48).data;
      let hot = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] * 0.3 + data[i + 1] * 0.5 + data[i + 2] * 0.2 >= 243) hot++;
      if (hot >= 3) return true;
    }
  } catch {
    // 读不了像素（没有 DOM、跨域贴图）：当作没有
  }
  return false;
}

export class CloudSky {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 可以随时改字段，下一帧生效 */
  readonly profile: CloudSkyProfile;
  /** 当前的天空盒里已经画了太阳（这时不画日晕）；检视 / 调试用 */
  skyboxSun = false;
  private checked: unknown = undefined;

  constructor(profile: CloudSkyProfile) {
    this.profile = profile;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tNoise: { value: atmosphereNoise() }, uOn: { value: 0 },
        uCover: { value: new THREE.Vector4() }, uShape: { value: new THREE.Vector4() }, uEmber: { value: new THREE.Vector3() },
        uPuff: { value: new THREE.Vector4() }, uPuff2: { value: new THREE.Vector4() }, tPuff: { value: null as THREE.Texture | null },
      },
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      // 团块积云的分支只在给了 puff / crisp / bulk 时编进去；不给时预处理后就是原来的着色器
      defines: puffy(profile) ? { CLOUD_PUFF: '' } : {},
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    });
    // 空气透视的共享 uniform 原样挂上（不克隆）：云影图、风、时间、日光、雾色
    Object.assign(material.uniforms, Atmosphere.uniforms);
    // 只要地平线以上的半球，往下多留一点给日晕落山
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), material);
    this.mesh.name = 'CloudSky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -900; // 透明队列里最先画：后面的雾带、水面、粒子都叠在云上
    this.mesh.onBeforeRender = (_renderer, scene) => {
      const p = this.profile, u = material.uniforms, background = (scene as THREE.Scene).background;
      // 天空盒是异步换上的：每次换了就重新查一遍里面有没有太阳
      if (background !== this.checked) {
        this.checked = background;
        this.skyboxSun = background instanceof THREE.CubeTexture && skyboxHasSun(background);
      }
      u.uOn.value = Atmosphere.active ? 1 : 0;
      u.uCover.value.set(p.low, p.mid, p.high, p.white);
      u.uShape.value.set(p.height, p.lit, p.shade, this.skyboxSun ? 0 : p.sunGlow);
      u.uEmber.value.fromArray(p.ember);
      // 运行中改了团块参数（检视页拖滑杆）：分支开关变了就重编一次
      const on = puffy(p);
      if (on !== 'CLOUD_PUFF' in material.defines) {
        if (on) material.defines.CLOUD_PUFF = '';
        else delete material.defines.CLOUD_PUFF;
        material.needsUpdate = true;
      }
      if (on) {
        u.uPuff.value.set(clamp01(p.puff ?? 0), clamp01(p.crisp ?? 0), clamp01(p.bulk ?? 0), clamp01(p.cover ?? 0.5));
        u.uPuff2.value.set(Math.max(0.5, p.reach ?? 3.4), clamp01(p.round ?? 0), clamp01(p.lobe ?? 0), clamp01(p.flat ?? 0));
        if (((p.lobe ?? 0) > 0 || (p.round ?? 0) > 0) && !u.tPuff.value) u.tPuff.value = puffTexture();
      }
    };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
