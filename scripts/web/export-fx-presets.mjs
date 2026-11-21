// 特效预设（Unity FxPreset 三十多份 + 风格组）→ 网页：src/fx/engine/presetData.ts；特效贴图 → public/assets/fx/*.png。
//
//   node scripts/web/export-fx-presets.mjs            写
//   node scripts/web/export-fx-presets.mjs --check    只核对发布的文件是不是由当前 Unity 源码生成的（不写；不一致退出码 1）
//
// 为什么要编译：预设是 C# 构造函数里的对象初始化式，还有循环 / switch / 改写（ExplosionElements 按三档火爆炸一层层改出四种元素、
// RxKit / ExplosionKit 这类小工厂）。手抄会漏，正则解析不了，所以把 Unity 源码原样交给 Unity 自带的 Roslyn 编译、在 Unity 自带的
// .NET 运行时里跑一遍，反射取出 Registry<FxPreset> 的全部条目（同 Defs.cs 的排序：Order → 类型全名 → 产出顺序），序列化成 JSON。
//
//   编译的源文件：Fx/FxPreset.cs、Fx/FxTrail.cs（拖尾预设的基类）、Fx/Presets/*.cs（全部原样）；
//   它们引用到的外部成员（Fx 的默认色、FrostPalette 以外的调色板、FxToon 的材质名 / 帧号、FxDecalKind…）由下面的 LIFT 表
//   从 Unity 源文件里按成员名原样摘出来（整条声明，不改一个字），拼进一份生成的 C#；UnityEngine 只给 Vector2/3/4、Color、Mathf 的最小实现。
//   摘不到 / 编不过就报错退出：说明 Unity 那边改了结构，要更新 LIFT 表。
//
// 需要 Unity 编辑器自带的 dotnet + Roslyn（同 scripts/unity/csc_check.py；环境变量 UNITY_EDITOR_DATA 可改 Editor/Data 目录）。
// 没有时 --check 只跳过（打印原因、退出码 0），不当成不一致：网页构建和测试只读生成的 presetData.ts。
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPTS = join(ROOT, 'unity/Assets/Game/Scripts');
const FX = join(SCRIPTS, 'Fx');
const ART_FX = join(ROOT, 'unity/Assets/Art/Fx');
const OUT_TS = join(ROOT, 'src/fx/engine/presetData.ts');
const OUT_TEX = join(ROOT, 'public/assets/fx');
const UNITY = process.env.UNITY_EDITOR_DATA ?? 'S:/Unity Hub/Editor/6000.5.4f1/Editor/Data';

const check = process.argv.includes('--check');

/** 网页要用的特效贴图（Unity FxBuilder / fx_blast_atlas.py 生成、入库的 PNG，原样发布） */
const TEXTURES = ['T_FxAtlas', 'T_Fx_DecalAtlas', 'T_Fx_Blast', 'T_Fx_Glow', 'T_Fx_Line', 'T_Fx_Band', 'T_Fx_BeamFade', 'T_Fx_Muzzle'];

/**
 * 预设源码引用到的外部成员：从哪个文件、哪个类型里按名字摘（整条声明）。
 * members：静态字段 / 常量 / 表达式体方法（一条声明里逗号连写的多个字段整条摘）；type：整个类型（枚举、小的静态类）。
 */
const LIFT = [
  { file: 'Core/Defs.cs', type: 'Hex' },
  { file: 'Combat/Damage.cs', type: 'Element' },
  { file: 'Combat/Damage.cs', type: 'DamageLayer' },
  { file: 'Combat/ReactionSystem.cs', type: 'Reaction' },
  { file: 'Fx/FxDecals.cs', type: 'FxDecalKind' },
  { file: 'Fx/FxDecals.cs', cls: 'FxDecals', members: ['ScorchLife'] },
  { file: 'Combat/CombatTuning.cs', cls: 'CombatTuning', members: ['ReactionColors'] },
  {
    file: 'Fx/Fx.cs', cls: 'Fx',
    members: ['ImpactColor', 'HitColor', 'TracerColor', 'ExplosionColor', 'RingColor', 'WarningColor', 'BeamColor', 'LightningColor', 'EnemyColor', 'ShotWarm',
      'ShieldColor', 'FireColor', 'ElementColor', 'ShotColor', 'LayerColor', 'AbyssColor'],
  },
  { file: 'Fx/Fx.Spring.cs', cls: 'Fx', members: ['SpringMain'] },
  { file: 'Fx/Fx.Shot.cs', cls: 'Fx', members: ['CritGold'] },
  { file: 'Fx/FxToon.cs', cls: 'FxToon', members: ['Fire', 'Flame', 'Smoke', 'Glow', 'FireFirst', 'RingFrame', 'Seq'] },
  { file: 'Weapons/DemonBlade/BladeMeshes.cs', cls: 'BladeMeshes', members: ['Purple'] },
];

// ───────────────────────────── 摘 C# 声明 ─────────────────────────────

/** 从 i 起扫到深度 0 的 `;`（跳过字符串、字符、注释，花括号 / 圆括号 / 方括号计深度）；返回 `;` 之后的下标 */
function scanStatement(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) return src.length; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      i++;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    else if (c === ';' && depth === 0) return i + 1;
    i++;
  }
  throw new Error('声明没有结尾');
}

/** 整个类型（enum / class）：从声明行开头到配对的 `}` */
function liftType(src, name, file) {
  const m = new RegExp(`^[ \\t]*(?:public |internal )?(?:static |sealed )*(?:enum|class) ${name}\\b[^\\n]*$`, 'm').exec(src);
  if (!m) throw new Error(`${file} 里找不到类型 ${name}`);
  let i = src.indexOf('{', m.index);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(m.index, i + 1).replace(/^([ \t]*)(?![ \t]|public)/, '$1public ');
}

/** 成员声明（字段 / 常量 / 表达式体方法）：声明行开头到深度 0 的 `;`；private → public（生成的类里互相引用、反射序列化） */
function liftMember(src, name, file) {
  const re = new RegExp(`^[ \\t]*(?:(?:public|internal|private|static|readonly|const)\\s+)+[\\w<>\\[\\]?, ]+?\\b${name}\\b\\s*(?:=|\\(|,)`, 'm');
  let m = re.exec(src);
  // 逗号连写的多字段（public static readonly Color A = …, B = …;）：名字不在第一位时按整行找
  if (!m) m = new RegExp(`^[ \\t]*(?:(?:public|internal|private|static|readonly|const)\\s+)+[^\\n;]*?[,\\s]${name}\\s*=`, 'm').exec(src);
  if (!m) throw new Error(`${file} 里找不到成员 ${name}`);
  const end = scanStatement(src, m.index);
  return src.slice(m.index, end).trim().replace(/^(?:(?:public|internal|private)\s+)?/, 'public ');
}

function liftAll() {
  const byClass = new Map();
  const types = [];
  for (const L of LIFT) {
    const src = readFileSync(join(SCRIPTS, L.file), 'utf8');
    if (src.startsWith('%TSD-Header')) throw new Error(`${L.file} 被透明加密（先跑 node scripts/unity/dlp-unity-fix.mjs）`);
    if (L.type) {
      types.push(`// ${L.file}\n${liftType(src, L.type, L.file)}`);
      continue;
    }
    const list = byClass.get(L.cls) ?? [];
    for (const name of L.members) {
      const decl = liftMember(src, name, L.file);
      if (!list.includes(decl)) list.push(`// ${L.file}\n        ${decl}`);
    }
    byClass.set(L.cls, list);
  }
  const classes = [...byClass].map(([cls, members]) => `    public static partial class ${cls}\n    {\n        ${members.join('\n        ')}\n    }`);
  return `using System;\nusing UnityEngine;\n\nnamespace Spiritfire.Game\n{\n${types.join('\n\n')}\n\n${classes.join('\n\n')}\n}\n`;
}

// ───────────────────────────── UnityEngine 最小实现 + 导出程序 ─────────────────────────────

const UNITY_STUB = String.raw`
using System;
namespace UnityEngine
{
    public struct Vector2
    {
        public float x, y;
        public Vector2(float x, float y) { this.x = x; this.y = y; }
        public static Vector2 one => new(1, 1);
        public static Vector2 zero => new(0, 0);
        public static Vector2 operator *(Vector2 a, float k) => new(a.x * k, a.y * k);
        public static Vector2 operator *(float k, Vector2 a) => new(a.x * k, a.y * k);
        public static Vector2 operator +(Vector2 a, Vector2 b) => new(a.x + b.x, a.y + b.y);
        public static bool operator ==(Vector2 a, Vector2 b) => a.x == b.x && a.y == b.y;
        public static bool operator !=(Vector2 a, Vector2 b) => !(a == b);
        public override bool Equals(object o) => o is Vector2 v && v == this;
        public override int GetHashCode() => x.GetHashCode() ^ y.GetHashCode();
    }
    public struct Vector3
    {
        public float x, y, z;
        public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static Vector3 up => new(0, 1, 0);
        public static Vector3 zero => new(0, 0, 0);
        public static Vector3 one => new(1, 1, 1);
    }
    public struct Vector4
    {
        public float x, y, z, w;
        public Vector4(float x, float y, float z, float w) { this.x = x; this.y = y; this.z = z; this.w = w; }
    }
    public struct Color
    {
        public float r, g, b, a;
        public Color(float r, float g, float b, float a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; }
        public static Color white => new(1, 1, 1, 1);
        public static Color black => new(0, 0, 0, 1);
        public static Color clear => new(0, 0, 0, 0);
        public static Color Lerp(Color a, Color b, float t) { t = Mathf.Clamp01(t); return new(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t); }
        public static Color operator *(Color c, float k) => new(c.r * k, c.g * k, c.b * k, c.a * k);
        public static bool operator ==(Color a, Color b) => a.r == b.r && a.g == b.g && a.b == b.b && a.a == b.a;
        public static bool operator !=(Color a, Color b) => !(a == b);
        public override bool Equals(object o) => o is Color c && c == this;
        public override int GetHashCode() => r.GetHashCode() ^ g.GetHashCode() ^ b.GetHashCode();
    }
    public static class Mathf
    {
        public const float PI = (float)Math.PI, Deg2Rad = PI / 180f, Rad2Deg = 180f / PI;
        public static float Max(float a, float b) => a > b ? a : b;
        public static int Max(int a, int b) => a > b ? a : b;
        public static float Min(float a, float b) => a < b ? a : b;
        public static int Min(int a, int b) => a < b ? a : b;
        public static float Clamp(float v, float a, float b) => v < a ? a : v > b ? b : v;
        public static int Clamp(int v, int a, int b) => v < a ? a : v > b ? b : v;
        public static float Clamp01(float v) => Clamp(v, 0, 1);
        public static float Abs(float v) => Math.Abs(v);
        public static float Pow(float a, float b) => (float)Math.Pow(a, b);
        public static float Sqrt(float a) => (float)Math.Sqrt(a);
        public static float Sin(float a) => (float)Math.Sin(a);
        public static float Cos(float a) => (float)Math.Cos(a);
        public static float Lerp(float a, float b, float t) => a + (b - a) * Clamp01(t);
        public static float InverseLerp(float a, float b, float v) => a != b ? Clamp01((v - a) / (b - a)) : 0;
        public static int CeilToInt(float v) => (int)Math.Ceiling(v);
        public static int FloorToInt(float v) => (int)Math.Floor(v);
        public static int RoundToInt(float v) => (int)Math.Round(v, MidpointRounding.ToEven);
        public static bool Approximately(float a, float b) => Math.Abs(b - a) < Math.Max(1e-6f * Math.Max(Math.Abs(a), Math.Abs(b)), float.Epsilon * 8);
    }
}
namespace UnityEngine.Scripting { public class PreserveAttribute : System.Attribute { } }
namespace Spiritfire.Game
{
    using System.Collections.Generic;
    public interface IDef { string Id { get; } }
    [AttributeUsage(AttributeTargets.Class, Inherited = false)]
    public sealed class DefsAttribute : UnityEngine.Scripting.PreserveAttribute
    {
        public int Order { get; set; }
        public DefsAttribute() { }
        public DefsAttribute(int order) => Order = order;
    }
    public interface IDefSource<out T> where T : class, IDef { IEnumerable<T> Create(); }
}
`;

const PROGRAM = String.raw`
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Text;
using UnityEngine;
using Spiritfire.Game;

static class Export
{
    static string F(float v)
    {
        if (float.IsPositiveInfinity(v)) return "\"Infinity\"";
        if (float.IsNegativeInfinity(v)) return "\"-Infinity\"";
        return v.ToString("R", CultureInfo.InvariantCulture);
    }
    static string S(string s) => s == null ? "null" : "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";

    static string Value(object v)
    {
        switch (v)
        {
            case null: return "null";
            case string s: return S(s);
            case bool b: return b ? "true" : "false";
            case float f: return F(f);
            case int i: return i.ToString(CultureInfo.InvariantCulture);
            case Enum e: return S(e.ToString());
            case Vector2 p: return "[" + F(p.x) + "," + F(p.y) + "]";
            case Color c: return "[" + F(c.r) + "," + F(c.g) + "," + F(c.b) + "," + F(c.a) + "]";
            case FxScale k: return k.set ? "[" + F(k.c) + "," + F(k.k) + "," + F(k.p) + "," + F(k.min) + "," + F(k.max) + "]" : "null";
            case string[] arr: return "[" + string.Join(",", arr.Select(S)) + "]";
            case FxLayer[] layers: return "[" + string.Join(",", layers.Select(l => Obj(l, DefaultLayer))) + "]";
            default: return Obj(v, null);
        }
    }

    static readonly FxLayer DefaultLayer = new FxLayer();

    /** 公共字段 / 属性逐个写；给了 defaults 时只写和默认值不同的（层的默认值另外整份写进 defaults.layer） */
    static string Obj(object o, object defaults)
    {
        var parts = new List<string>();
        var t = o.GetType();
        foreach (var f in t.GetFields(BindingFlags.Public | BindingFlags.Instance))
        {
            var v = f.GetValue(o);
            if (defaults != null && Equals(Value(v), Value(f.GetValue(defaults)))) continue;
            parts.Add(S(f.Name) + ":" + Value(v));
        }
        return "{" + string.Join(",", parts) + "}";
    }

    static string Preset(FxPreset p)
    {
        var parts = new List<string> { "\"id\":" + S(p.Id) };
        if (p.Particle != null) parts.Add("\"particle\":" + Obj(p.Particle, new FxParticle()));
        if (p.Layers.Length > 0) parts.Add("\"layers\":" + Value(p.Layers));
        if (p.Includes != null && p.Includes.Length > 0) parts.Add("\"includes\":" + Value(p.Includes));
        if (p.Light != null) parts.Add("\"light\":" + Obj(p.Light, null));
        if (p.Ring != null) parts.Add("\"ring\":" + Obj(p.Ring, null));
        if (p.Shake != null) parts.Add("\"shake\":" + Obj(p.Shake, null));
        if (p.Decal != null) parts.Add("\"decal\":" + Obj(p.Decal, null));
        if (p is FxTrailPreset tp && tp.Trail != null) parts.Add("\"trail\":" + Obj(tp.Trail, null));
        parts.Add("\"defaultColor\":" + Value(p.DefaultColor));
        parts.Add("\"scaleMin\":" + F(p.ScaleMin));
        parts.Add("\"scaleMax\":" + F(p.ScaleMax));
        return "{" + string.Join(",", parts) + "}";
    }

    /** 网页要对照 / 复用的颜色：这些静态类里的 Color / Color[] 字段（含私有），加上按元素 / 主题求值的几个方法 */
    static string Colors()
    {
        var parts = new List<string>();
        var asm = typeof(FxPreset).Assembly;
        foreach (var name in new[] { "Fx", "FrostPalette", "InfernoPalette", "ExplosionKit", "CombatTuning", "BladeMeshes" })
        {
            var t = asm.GetType("Spiritfire.Game." + name);
            if (t == null) throw new Exception("找不到类型 " + name);
            foreach (var f in t.GetFields(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static).OrderBy(f => f.Name, StringComparer.Ordinal))
            {
                if (f.FieldType == typeof(Color)) parts.Add(S(name + "." + f.Name) + ":" + Value(f.GetValue(null)));
                else if (f.FieldType == typeof(Color[])) parts.Add(S(name + "." + f.Name) + ":[" + string.Join(",", ((Color[])f.GetValue(null)).Select(c => Value(c))) + "]");
            }
        }
        foreach (Element e in Enum.GetValues(typeof(Element)))
        {
            parts.Add(S("Fx.ElementColor(" + e + ")") + ":" + Value(Fx.ElementColor(e)));
            parts.Add(S("Fx.ShotColor(" + e + ")") + ":" + Value(Fx.ShotColor(e)));
        }
        foreach (DamageLayer l in Enum.GetValues(typeof(DamageLayer))) parts.Add(S("Fx.LayerColor(" + l + ")") + ":" + Value(Fx.LayerColor(l)));
        foreach (BlastTheme t in Enum.GetValues(typeof(BlastTheme)))
        {
            parts.Add(S("BlastPalette.Core(" + t + ")") + ":" + Value(BlastPalette.Core(t)));
            parts.Add(S("BlastPalette.Smoke(" + t + ")") + ":" + Value(BlastPalette.Smoke(t)));
        }
        return "{" + string.Join(",", parts) + "}";
    }

    static int Main()
    {
        // 同 Core/Defs.cs Registry<T>.Ensure：[Defs] 类按 Order → 类型全名 → 产出顺序
        var found = new List<(int order, string type, int index, FxPreset def)>();
        foreach (var type in typeof(FxPreset).Assembly.GetTypes())
        {
            if (!type.IsClass || type.ContainsGenericParameters) continue;
            var attr = type.GetCustomAttribute<DefsAttribute>(false);
            if (attr == null) continue;
            IEnumerable<FxPreset> made;
            if (typeof(IDefSource<FxPreset>).IsAssignableFrom(type)) made = ((IDefSource<FxPreset>)Activator.CreateInstance(type, true)).Create();
            else if (typeof(FxPreset).IsAssignableFrom(type) && !type.IsAbstract) made = new[] { (FxPreset)Activator.CreateInstance(type, true) };
            else continue;
            int index = 0;
            foreach (var d in made) if (d != null) found.Add((attr.Order, type.FullName, index++, d));
        }
        found.Sort((a, b) =>
        {
            int c = a.order.CompareTo(b.order);
            if (c == 0) c = string.CompareOrdinal(a.type, b.type);
            return c != 0 ? c : a.index.CompareTo(b.index);
        });
        var ids = new HashSet<string>();
        foreach (var f in found) if (!ids.Add(f.def.Id)) throw new Exception("预设 id 重复：" + f.def.Id);
        var sb = new StringBuilder();
        sb.Append("{\"defaults\":{\"layer\":").Append(Obj(new FxLayer(), null)).Append(",\"particle\":").Append(Obj(new FxParticle(), null)).Append("},\n");
        sb.Append("\"colors\":").Append(Colors()).Append(",\n\"presets\":[\n");
        sb.Append(string.Join(",\n", found.Select(f => Preset(f.def))));
        sb.Append("\n]}");
        Console.OutputEncoding = Encoding.UTF8;
        Console.Write(sb.ToString());
        return 0;
    }
}
`;

// ───────────────────────────── 编译、运行 ─────────────────────────────

function toolchain() {
  const dotnet = join(UNITY, 'NetCoreRuntime/dotnet.exe');
  const sdk = join(UNITY, 'DotNetSdk/sdk');
  const ver = existsSync(sdk) ? readdirSync(sdk).sort().pop() : null;
  const csc = ver ? join(sdk, ver, 'Roslyn/bincore/csc.dll') : null;
  const shared = join(UNITY, 'NetCoreRuntime/shared/Microsoft.NETCore.App');
  const rt = existsSync(shared) ? readdirSync(shared).sort().pop() : null;
  if (!existsSync(dotnet) || !csc || !existsSync(csc) || !rt) return null;
  return { dotnet, csc, refDir: join(shared, rt), runtime: rt };
}

function runUnityPresets(tc) {
  // 编译产物放仓库里被忽略的 tests/.cache（系统临时目录所在的盘可能是满的）
  const cache = join(ROOT, 'tests/.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(existsSync(cache) ? cache : tmpdir(), 'fx-presets-'));
  try {
    writeFileSync(join(dir, 'UnityStub.cs'), UNITY_STUB);
    writeFileSync(join(dir, 'Lifted.cs'), liftAll());
    writeFileSync(join(dir, 'Program.cs'), PROGRAM);
    const sources = [join(FX, 'FxPreset.cs'), join(FX, 'FxTrail.cs'), ...readdirSync(join(FX, 'Presets')).filter(f => f.endsWith('.cs')).sort().map(f => join(FX, 'Presets', f))];
    for (const s of sources) if (readFileSync(s, 'utf8').startsWith('%TSD-Header')) throw new Error(`${s} 被透明加密（先跑 node scripts/unity/dlp-unity-fix.mjs）`);
    const refs = readdirSync(tc.refDir).filter(f => /^(System|netstandard|mscorlib|Microsoft\.CSharp)/.test(f) && f.endsWith('.dll') && !f.includes('Native'));
    const rsp = [
      '-nologo', '-nostdlib', '-preferreduilang:en-US', '-target:exe', '-langversion:latest', '-nowarn:CS0414,CS0169,CS0649,CS8632,CS0162', `-out:${join(dir, 'FxExport.dll')}`,
      ...refs.map(f => `-r:${join(tc.refDir, f)}`),
      join(dir, 'UnityStub.cs'), join(dir, 'Lifted.cs'), join(dir, 'Program.cs'), ...sources,
    ].map(a => `"${a}"`).join('\n');
    writeFileSync(join(dir, 'build.rsp'), rsp);
    try {
      execFileSync(tc.dotnet, [tc.csc, `@${join(dir, 'build.rsp')}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      const out = `${e.stdout ?? ''}${e.stderr ?? ''}`.split('\n').filter(l => l.includes('error')).slice(0, 40).join('\n');
      throw new Error(`编译 Unity 预设失败（Unity 那边改了结构？更新 LIFT 表）：\n${out}`);
    }
    writeFileSync(join(dir, 'FxExport.runtimeconfig.json'), JSON.stringify({
      runtimeOptions: { tfm: 'net8.0', framework: { name: 'Microsoft.NETCore.App', version: tc.runtime } },
    }));
    const json = execFileSync(tc.dotnet, [join(dir, 'FxExport.dll')], { encoding: 'utf8', maxBuffer: 64 << 20 });
    return JSON.parse(json);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ───────────────────────────── 生成 TS ─────────────────────────────

function render(data) {
  const lines = [
    '// 由 scripts/web/export-fx-presets.mjs 从 Unity Fx/FxPreset.cs + Fx/Presets/*.cs 生成，不要手改（改 Unity 源码后重跑；--check 核对）。',
    '// 每层只写和 FxLayer 默认值不同的字段（默认值在 defaults.layer）；FxScale = [c, k, p, min, max]（null = 没写，按常数 1）；颜色是 sRGB [r, g, b, a]。',
    '/* eslint-disable */',
    'import type { FxPresetData } from \'./types\';',
    '',
    `export const FX_PRESET_DATA: FxPresetData = ${JSON.stringify({ defaults: data.defaults, colors: data.colors, presets: [] }).replace('"presets":[]}', '"presets": [')}`,
    ...data.presets.map(p => `  ${JSON.stringify(p)},`),
    ']};',
    '',
  ];
  return lines.join('\n');
}

let failed = false;
const tc = toolchain();
if (!tc) {
  const msg = `找不到 Unity 自带的 dotnet / Roslyn（${UNITY}；可用环境变量 UNITY_EDITOR_DATA 指定 Editor/Data 目录）`;
  if (check) console.log(`跳过预设核对：${msg}`);
  else {
    console.error(msg);
    process.exit(1);
  }
} else {
  const data = runUnityPresets(tc);
  const text = render(data);
  if (check) {
    const cur = existsSync(OUT_TS) ? readFileSync(OUT_TS, 'utf8') : '';
    if (cur.replace(/\r\n/g, '\n') !== text) {
      console.error(`${OUT_TS} 不是由当前 Unity 预设生成的（重跑 node scripts/web/export-fx-presets.mjs）`);
      failed = true;
    } else console.log(`预设一致：${data.presets.length} 条`);
  } else {
    mkdirSync(dirname(OUT_TS), { recursive: true });
    writeFileSync(OUT_TS, text);
    console.log(`写了 ${OUT_TS}：${data.presets.length} 条预设`);
  }
}

for (const name of TEXTURES) {
  const src = join(ART_FX, `${name}.png`), dst = join(OUT_TEX, `${name}.png`);
  if (!existsSync(src)) {
    console.error(`缺 Unity 贴图 ${src}`);
    failed = true;
    continue;
  }
  const a = readFileSync(src);
  if (check) {
    if (!existsSync(dst) || !a.equals(readFileSync(dst))) {
      console.error(`${dst} 和 Unity 的 ${name}.png 不一样（重跑导出）`);
      failed = true;
    }
  } else {
    mkdirSync(OUT_TEX, { recursive: true });
    copyFileSync(src, dst);
  }
}
if (!check) console.log(`贴图 ${TEXTURES.length} 张 → ${OUT_TEX}`);
else if (!failed) console.log(`贴图一致：${TEXTURES.length} 张`);
process.exit(failed ? 1 : 0);
