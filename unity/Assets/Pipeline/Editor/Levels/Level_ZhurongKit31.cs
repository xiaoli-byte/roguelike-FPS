using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Spiritfire.Game;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.AI;
using static Spiritfire.Art.Editor.Levels.Landform;
using static Spiritfire.Game.InfernoSquads;
using Object = UnityEngine.Object;

namespace Spiritfire.Art.Editor.Levels
{
    /// <summary>
    /// 祝融火狱 3-1「熔湖关隘」场景套件的样板场景（docs/art/zhurong-kit-31.md）：只用这套 Tripo 大中小件 + 地形 + 熔岩搭出概念图
    /// （art/reviews/ch3-zhurong-scene-concepts/3-1-molten-lake-pass-v3.webp）那一屏，验收套件能不能拼出完整场景。
    /// 纯美术场景：没有玩家、遭遇、NavMesh；不进构建设置。世界坐标 x 向东、z 向北，熔岩面 y = 0。
    ///   南沿眺台（镜头）→ 左前渡口关楼 + 石码头台 → 两段双拱堤 → 湖心税关 → 一段堤 → 北岸码头 → 程序大台阶 → 宫门（主焦点）+ 宫墙 + 一高一矮两座鼓楼
    ///   → 崖顶祝融像（次焦点）；右侧镇鼎墩 + 楚式升鼎，四条巨链拉到东崖和墩角；远景是程序生成的峡谷崖壁 / 尖峰 / 渡槽（看得见走不到的件不走 Tripo）；前景黑岩压暗框景。
    /// 远处另摆一排全套件（Kit Lineup），截套件总览。
    /// 构图规则：docs/art/composition.md（先大块面 → 引导线 → 光 → 色 → 小件最后摆）；色彩脚本：docs/art/ch3-look.md。
    /// 生成：bridge.sh level zr31（或 Spiritfire ▸ Levels ▸ Build ZR31）；截图 Assets/Art/_Review/zr31_*。
    /// </summary>
    [LevelBuilder("zr31", ScenePath)]
    public static class Level_ZhurongKit31
    {
        public const string Dir = "Assets/Levels/ZR31_MoltenLakePass";
        public const string ScenePath = "Assets/Scenes/ZR31_MoltenLakePass.unity";
        const string Name = "ZR31";
        const float Base = 12f, HeightRange = 80f, PlainY = 8f;
        static readonly Vector2 Origin = new(-200, -200), Size = new(400, 400);
        const float LavaY = 0f, BedY = -1.2f;

        const string K = "SM_Tripo_Zhurong";
        const string Statue = K + "Statue", Gate = K + "PalaceGate", Ferry = K + "FerryTower", Fort = K + "CustomsFort", Pier = K + "DingPier",
            Spire = K + "CliffSpire", Ding = K + "Ding", Drum = K + "DrumTower", Wall = K + "PalaceWall", Bridge = K + "ArchBridge",
            Landing = K + "Landing", Boulders = K + "Boulders", Lantern = K + "ParapetLantern", Brazier = K + "Brazier";
        const string ChainLinkId = "SM_Prop_InfernoChainLink";

        /// <summary>登记尺寸（缺 Prefab 时的白盒）</summary>
        static readonly Dictionary<string, Vector3> Reg = new()
        {
            [Statue] = new(14.6f, 28, 9.3f), [Gate] = new(22, 18, 8.2f), [Ferry] = new(14, 20, 12), [Fort] = new(29.3f, 14, 20.4f), [Pier] = new(14, 8, 14),
            [Spire] = new(43.6f, 45, 21.7f), [Ding] = new(6, 8, 4.5f), [Drum] = new(7, 20, 7), [Wall] = new(16.6f, 12, 4.8f), [Bridge] = new(24.7f, 7, 4.2f),
            [Landing] = new(14, 4, 10), [Boulders] = new(8, 4, 6), [Lantern] = new(1.05f, 1.6f, 1.05f), [Brazier] = new(2.1f, 1.4f, 2.1f),
        };

        // 布局（世界 XZ，米）
        static readonly Vector2 CraterC = new(5, 14), CraterR = new(70, 88);
        static readonly Vector2 Eye = new(-4, -60);
        const float LookoutY = 12f, ShelfY = 3f, IslandY = 2f, QuayY = 2f, TerraceY = 10f, CliffY = 34f;

        // 概念机位 = 概念图的镜头：竖直 FOV 55°（游戏里 70° 太广，地标全缩成小件），朝北偏西 13°、俯 6°，眼高 ≈ 熔岩面上 14.7 m。
        // 左前关楼、中间湖心税关、右前镇鼎、右后宫门与祝融像都按它们在概念图里的画面横坐标反算成「相对视轴的角度 + 距离」摆，
        // 宫门 / 祝融像 / 大台阶不动（它们在这个机位下正好落在概念图的位置），所以视轴偏西 13° 是由宫门和像的连线反推出来的
        const float ConceptYaw = -13f, ConceptPitch = -6f, ConceptFov = 55f, ConceptLift = 1f;
        static Vector2 FromEye(float rel, float d)
        {
            float a = (ConceptYaw + rel) * Mathf.Deg2Rad;
            return Eye + d * new Vector2(Mathf.Sin(a), Mathf.Cos(a));
        }
        // 关楼：画面左 1/4（相对视轴 −36°）、35 m（再近屋顶就出画）；税关：画面中线偏右（+4°）、70 m；镇鼎墩：画面右缘（+35°）、43 m
        static readonly Vector2 FerryAt = FromEye(-36, 35), IslandC = FromEye(4, 70), PierAt = FromEye(35, 43);
        // 长拱桥从关楼前的石码头伸向税关西南角（两段首尾相接、四个拱，侧面朝镜头）；第二段从税关东北角接北岸码头
        // 桥走北偏东约 21°（和视轴差 34°）：概念图里桥斜着横过画面、侧面的拱朝镜头；正北走向只看得到桥面
        static readonly Vector2 QuayAt = FromEye(-32, 25);
        // 桥尾落在湖心岛南侧的码头环（+2）上——税关墩是整座岛大的台子、四面垛墙只有正面一个台阶口（ch3-v2 §5.1：码头环 +2 / 台阶 / 税亭台）
        static readonly Vector2 CauseA = FromEye(-28, 30), CauseB = new(-14.5f, -12.8f);   // 桥尾停在码头环南沿外，石阶顺下去落在环上
        // 东堤（用户画的路线：从税关墩右侧出来、往右拐、上大台阶）：岛东岸 → 拐角石台（路遇）→ 大台阶脚
        static readonly Vector2 IslandEastAt = new(4.5f, 8), BendAt = new(16, 17), StairFootAt = new(10, 35);
        const float QuayDeckY = ShelfY + 0.05f, RingY = 2f, BendY = RingY, BendHalf = 4.5f;
        // 码头环：岛南侧一段（桥尾 → 东南角）+ 东侧一段（东南角 → 东堤头）
        static readonly Vector2 RingSW = new(-17, -9), RingSE = new(4.5f, -9);
        // 左崖岩架上的两座望楼（概念图左中，看得见走不到）
        static readonly Vector2 FortT1 = FromEye(-27, 108), FortT2 = FromEye(-20, 116);
        const float FortLedgeY = 24f;
        const float StairX0 = 2, StairX1 = 18, StairZ0 = 38, StairZ1 = 52;
        static readonly Vector2 GateAt = new(10, 64), StatueAt = new(14, 94);
        // 西北峡口（概念图中线偏左那道峡谷 + 远处渡槽，相对视轴 −11°）：沿视线方向切穿火口壁，谷底从熔岩河升到远处平地
        static readonly Vector2 GorgeAt = new(-56, 57), GorgeDir = new Vector2(-0.407f, 0.914f).normalized;
        const float GorgeHalfW = 10, GorgeEdge = 14, AqueductAlong = 45;
        static float GorgeFloor(float along) => Mathf.Lerp(BedY, PlainY, Smooth(4, 70, along));

        static LevelKit.TerrainSet ts;

        [MenuItem("Spiritfire/Levels/Build ZR31 熔湖关隘套件样板", priority = 90)]
        public static void BuildMenu() => Build(true);

        static Vector3 G(Vector2 q, float dy = 0) => ts.OnGround(q.x, q.y, dy);
        static Vector3 At(Vector2 q, float y) => new(q.x, y, q.y);
        static float YawZ(Vector2 d) => Mathf.Atan2(d.x, d.y) * Mathf.Rad2Deg;

        // ───────────── 地形 ─────────────

        static float Disc(Vector2 q, Vector2 c, float r, float edge) => 1 - Smooth(r - edge, r, Vector2.Distance(q, c));

        static LevelKit.Sample Eval(Vector2 q)
        {
            var s = new LevelKit.Sample();
            float n = Fbm(q, 40, 3, 11);
            float h = BedY + n * 0.2f;

            // 火口壁：椭圆外 12% 内陡升到 +30 – 40；南侧（镜头身后）也是崖
            float e = new Vector2((q.x - CraterC.x) / CraterR.x, (q.y - CraterC.y) / CraterR.y).magnitude;
            float wallTop = 30 + Fbm(q, 70, 3, 3) * 10;
            float wall = Mathf.Lerp(BedY, wallTop, Smooth(0.98f, 1.12f, e));
            h = Mathf.Max(h, wall);
            float rock = Smooth(0.99f, 1.04f, e);

            // 南沿：只留左边（关楼码头那侧）的岸台 +3 和镜头脚下的眺台 +12；镜头右前方是熔岩（概念图下缘中间、右下角是熔岩 + 黑岩）
            float leftLand = 1 - Smooth(-16, -6, q.x);
            float shelf = Mathf.Lerp(BedY, ShelfY + n * 0.4f, (1 - Smooth(-46, -40, q.y)) * leftLand);
            float lookout = Mathf.Lerp(BedY, LookoutY, (1 - Smooth(-58, -50, q.y)) * (1 - Smooth(7, 14, Mathf.Abs(q.x - Eye.x))));
            if (q.y < -40) h = Mathf.Max(h, Mathf.Max(shelf, lookout));
            // 渡口西岸、湖心岛（岛体主要由税关自带的岩基撑起，地形只给岸）
            h = Mathf.Max(h, Mathf.Lerp(BedY, ShelfY, Disc(q, FerryAt, 18, 6)));
            h = Mathf.Max(h, Mathf.Lerp(BedY, IslandY + n, Disc(q, IslandC, 17, 7)));
            // 北岸：码头 +2（z > 58）→ 台地 +10（z > 78，大台阶两侧是陡坎）→ 宫后崖 +34（z > 112）
            float quay = Mathf.Lerp(BedY, QuayY, Smooth(30, 36, q.y));
            float terrace = Mathf.Lerp(QuayY, TerraceY, Smooth(50, 53, q.y));
            float cliff = Mathf.Lerp(TerraceY, CliffY + Fbm(q, 50, 3, 8) * 6, Smooth(78, 90, q.y));
            if (q.y > 26) h = Mathf.Max(h, q.y > 76 ? Mathf.Max(terrace, cliff) : Mathf.Max(quay, terrace));
            // 西北峡口：沿 GorgeDir 切穿火口壁和北岸台地 / 宫后崖（这两项横贯全宽，所以要在它们之后切）；谷壁边缘加点噪声，不是一刀切的直槽
            var gq = q - GorgeAt;
            float along = Vector2.Dot(gq, GorgeDir), across = Mathf.Abs(gq.x * GorgeDir.y - gq.y * GorgeDir.x);
            if (along > -12)
            {
                float cut = (1 - Smooth(GorgeHalfW, GorgeHalfW + GorgeEdge, across + Fbm(q, 18, 2, 21) * 4)) * Smooth(-12, 0, along);
                h = Mathf.Lerp(h, Mathf.Min(h, GorgeFloor(along) + n * 0.3f), cut);
            }
            // 左崖的崖墙岩架（概念图左中：沿崖的一段城墙 + 两座望楼）：沿 FortT1–FortT2 压平到 FortLedgeY
            var fd = FortT2 - FortT1;
            float ft = Mathf.Clamp01(Vector2.Dot(q - FortT1, fd) / fd.sqrMagnitude);
            h = Mathf.Lerp(h, FortLedgeY + n * 0.2f, 1 - Smooth(6, 11, Vector2.Distance(q, FortT1 + fd * ft)));
            // 祝融像崖台（平顶）
            h = Mathf.Max(h, Mathf.Lerp(h, CliffY, Disc(q, StatueAt, 16, 6)));

            s.h = h + Base;   // 高度场的 0 对应世界 y = −Base（LevelKit.TerrainSpec.baseHeight）
            s.fluid = h < 0.3f ? 1 : 0;
            s.shore = Mathf.Clamp01(1 - Mathf.Abs(h - 0.8f) / 1.6f) * (1 - s.fluid);
            s.rock = Mathf.Max(rock, Smooth(4, 12, h) * Smooth(0.85f, 1, e));
            s.packed = (q.y > 34 && q.y < 76 && Mathf.Abs(q.x - GateAt.x) < 30) || (q.y < -50 && Mathf.Abs(q.x - Eye.x) < 14) ? 0.8f : 0;
            return s;
        }

        // ───────────── 构建 ─────────────

        public static int Build(bool review)
        {
            var theme = ShowcaseTheme.Inferno;
            ShowcaseSceneBuilder.ConfigureProject();
            Directory.CreateDirectory(Dir);
            LevelKit.ResetCache();
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var env = new GameObject("Environment").transform;
            var big = new GameObject("Kit · 大").transform;
            var mid = new GameObject("Kit · 中").transform;
            var small = new GameObject("Kit · 小").transform;
            var fx = new GameObject("Lights").transform;
            var world = new GameObject("World").transform;
            var rep = new LevelKit.Report();
            rep.Line("ZR31 熔湖关隘 · 套件样板场景");

            ShowcaseSceneBuilder.BuildLighting(theme, Dir);
            ConceptLook(rep);
            ts = LevelKit.BuildTerrainSet(new LevelKit.TerrainSpec
            {
                dir = Dir, name = Name, size = Size, origin = Origin, baseHeight = Base, heightRange = HeightRange,
                heightRes = 513, splatRes = 1024, tiles = new Vector2Int(2, 2), ground = LevelKit.Ground.Inferno, eval = Eval,
            }, env);
            try
            {
                var backdrop = LevelKit.BackdropFor(theme, Dir, Name, CraterC, PlainY, 760, 7);
                LevelKit.Backdrop(backdrop, env);
                LevelKit.FarGround(Dir, Name, env, new Rect(Origin, Size), PlainY, theme.groundA, 3000);
                var lava = LevelKit.PlaceLava(Dir, new LevelKit.LavaSpec
                {
                    name = "Molten Lake", center = new Vector3(CraterC.x, LavaY, CraterC.y), shape = LavaShape.Box, size = CraterR * 2.1f, depth = 2.5f, depthShore = true,
                }, world);
                if (lava.surface && LevelKit.Ch3LavaCrust(Dir, "LakeCrust", molten: -0.6f, crack: 0.035f, emission: 1.0f, plateScale: 0.045f) is { } crust)
                {
                    // 概念图的熔湖 = 暗紫灰硬壳 + 几道细亮缝。近处的亮斑来自三处：热区化开的熔池（molten < 0 关掉）、
                    // 热区自动加宽的裂缝（_HeatCrackWiden 0.1 → 0.015）、壳上的冒泡亮点（_BubbleAmount 0.45 → 0.06）。
                    // 壳色：比默认的近黑亮一点、偏冷的暗紫黑（太亮在暖主光下会照成红褐）
                    crust.SetFloat("_HeatCrackWiden", 0.015f);
                    crust.SetFloat("_BubbleAmount", 0.06f);
                    crust.SetColor("_CrustColor", new Color(0.12f, 0.09f, 0.15f));
                    EditorUtility.SetDirty(crust);
                    AssetDatabase.SaveAssetIfDirty(crust);
                    lava.surface.sharedMaterial = crust;
                }

                // 1. 大块面：远景（程序崖壁 / 尖峰 / 渡槽 + 崖上望楼）、宫门、关楼、税关、鼎墩、祝融像
                BuildFarLayers(big, rep);
                var gate = PutH(Gate, big, G(GateAt, -0.2f), 180, 24, rep);
                var ferryYaw = YawZ(Eye - FerryAt) - 10;
                var ferry = PutH(Ferry, big, G(FerryAt, -0.3f), ferryYaw, 22, rep);
                var fort = PutH(Fort, big, At(IslandC, -0.8f), YawZ(Eye - IslandC) + 8, 17f, rep);
                float pierYaw = YawZ(Eye - PierAt) - 4;
                var pier = PutH(Pier, big, At(PierAt, -1.4f), pierYaw, 11f, rep);
                var statue = PutH(Statue, big, G(StatueAt, -0.3f), 180, 38, rep);

                // 2. 引导线：石码头（关楼脚下、伸进熔岩）→ 长拱桥 → 湖心税关 → 北岸，大台阶直指宫门
                // 渡口码头：关楼前的铺石台面（和关楼岸台同高，伸进熔岩接桥头）；码头台件的台面只在 45% 高、后面一堵挡墙、三面有栏，接不了桥，不放在路线上
                float quayDeck = QuayDeckY;
                var quayFrom = FerryAt + (Eye - FerryAt).normalized * 5;
                OBox(mid, "Quay (procedural)", quayFrom, CauseA + (CauseA - quayFrom).normalized * 2, 10, -1.5f, QuayDeckY);
                // 长拱桥（程序：四孔半圆拱、平桥面 5 m、栏板上的方柱顶放栏墩灯）——拱堤件桥面两端和正中各立一根占满桥宽的方柱，人走不过去，也和概念图不符
                var bridges = new List<GameObject> { ProcBridge(mid, "Long Bridge", CauseA, CauseB, quayDeck, 4, rep) };
                // 湖心岛码头环 +2（南、东两段），火鼍 / 炭童从这圈爬上岸
                OBox(mid, "Dock Ring S (procedural)", RingSW, RingSE, 4.5f, -1.5f, RingY);
                OBox(mid, "Dock Ring E (procedural)", RingSE, IslandEastAt + new Vector2(0, 2), 4.5f, -1.5f, RingY);
                // 东堤两段 + 拐角石台（路遇的小场地）；桥面和石台同高，接地处差多少补多少级石阶（ConnectRoute）
                Box(mid, "Bend Pad (procedural)", At(BendAt - Vector2.one * BendHalf, -1.5f), At(BendAt + Vector2.one * BendHalf, BendY),
                    StoneTex());
                bridges.Add(ProcBridge(mid, "East Causeway A", IslandEastAt, BendAt, BendY, 3, rep));
                bridges.Add(ProcBridge(mid, "East Causeway B", BendAt, StairFootAt, BendY, 4, rep));
                GrandStairs(mid);
                Walls(mid, gate, rep);

                // 3. 鼎 + 链（鼎墩顶上的阶式鼎座）
                if (pier)
                {
                    float top = TopAt(pier, PierAt + new Vector2(0, -1.5f), WorldBounds(pier).max.y);
                    var ding = PutH(Ding, mid, At(PierAt + new Vector2(0, -1.5f), top - 0.15f), pierYaw, 11f, rep);
                    if (ding)
                    {
                        var b = WorldBounds(ding);
                        var hi = new Vector3(b.center.x, b.max.y - 0.6f, b.center.z);
                        var side = Quaternion.Euler(0, pierYaw, 0) * Vector3.right * (b.extents.x * 0.85f);
                        int links = Chain(mid, "east-high", hi + side, new Vector3(74, 22, -4), 6, 2.2f)
                                  + Chain(mid, "east-low", hi + side, new Vector3(70, 15, -34), 5, 2.2f)
                                  + Chain(mid, "pier-W", hi - side, At(PierAt + new Vector2(-7, -6), top - 0.2f), 1.5f, 1.6f)
                                  + Chain(mid, "pier-N", hi - side, At(PierAt + new Vector2(-6, 7), top - 0.2f), 1.5f, 1.6f);
                        rep.Line($"镇湖鼎：鼎座顶 {top:F1}，四链共 {links} 环");
                    }
                }

                // 4. 小件最后摆：前景岩堆、火盆、栏墩灯（只放焦点和路线节点附近）
                // 前景黑岩只压住画面左右下角（概念图下缘中间是熔岩；第一版三大堆把下缘占满了）；北岸两堆留着
                foreach (var (at, yaw, hgt) in new[] { (FromEye(-36, 14), 30f, 5.5f), (FromEye(33, 15), 200f, 7f),
                                                       (new Vector2(32, 30), 250f, 6f), (new Vector2(-34, 36), 160f, 7f) })
                    PutH(Boulders, small, G(at, -0.6f), yaw, hgt, rep);
                foreach (var at in new[] { new Vector2(StairX0 - 1.2f, StairZ1 + 1.2f), new Vector2(StairX1 + 1.2f, StairZ1 + 1.2f) })
                {
                    PutH(Brazier, small, G(at, 0), 180, 1.5f, rep);
                    PointLight(fx, "Brazier", G(at, 2.4f), LevelKit.InfernoPalette.FireLight, 9, 2.2f);
                }
                if (gate)
                {
                    var gb = WorldBounds(gate);
                    foreach (var sx in new[] { -0.33f, 0.33f })
                    {
                        var p = new Vector3(gb.center.x + gb.size.x * sx, TopAt(gate, new Vector2(gb.center.x + gb.size.x * sx, gb.center.z), gb.max.y), gb.center.z);
                        PointLight(fx, "Gate glow", p + Vector3.up * 1.5f + Vector3.back * 3, LevelKit.InfernoPalette.FireLight, 14, 2.5f);
                    }
                    PointLight(fx, "Gate door", new Vector3(gb.center.x, gb.min.y + 6, gb.min.z - 4), LevelKit.InfernoPalette.FireLight, 16, 1.6f);
                }
                // 栏墩灯：大台阶脚两盏 + 码头四角 + 长拱桥栏板上每根方柱（概念图桥上一路灯柱）
                var quayDir = (CauseA - quayFrom).normalized;
                var quaySide = new Vector2(quayDir.y, -quayDir.x) * 4.4f;
                var lampAt = new List<Vector2> { new(StairX0 - 2, StairZ0 - 1), new(StairX1 + 2, StairZ0 - 1),
                                                 quayFrom + quayDir * 2.5f + quaySide, quayFrom + quayDir * 2.5f - quaySide, CauseA + quaySide, CauseA - quaySide };   // 近端两角让开关楼底座
                // 桥上只在外侧（朝镜头那侧）隔一根柱放一盏：每根柱都放时三座桥三十多盏亮黄方块，画面全是灯
                foreach (var b in bridges)
                    if (b) foreach (Transform post in b.transform)
                        if (post.name.StartsWith("Post") && post.name.EndsWith("_R") && int.Parse(post.name.Split('_')[1]) % 2 == 0)
                            lampAt.Add(new Vector2(post.position.x, post.position.z));
                foreach (var at in lampAt)
                {
                    var p = SurfaceBelow(at, 14f);   // 不取屋檐：码头角就在关楼挑檐下面
                    if (p.y < LavaY + 0.3f) { rep.Line($"栏墩灯 {at} 脚下是熔岩，跳过"); continue; }
                    var lamp = PutH(Lantern, small, p, 180, 1.6f, rep);
                    // 灯罩是满亮的黄：这个场景里发光压到 45%（像灯，不像贴在画面上的图标）
                    if (lamp)
                        foreach (var lr in lamp.GetComponentsInChildren<Renderer>())
                        {
                            if (!lr.sharedMaterial || !lr.sharedMaterial.HasProperty("_EmissionColor")) continue;
                            var mpb = new MaterialPropertyBlock();
                            lr.GetPropertyBlock(mpb);
                            mpb.SetColor("_EmissionColor", lr.sharedMaterial.GetColor("_EmissionColor") * 0.45f);
                            lr.SetPropertyBlock(mpb);
                        }
                    PointLight(fx, "Lantern", p + Vector3.up * 1.3f, LevelKit.InfernoPalette.LampLight, 6, 1.4f);
                }
                if (statue) PointLight(fx, "Statue crown", WorldBounds(statue).max - new Vector3(WorldBounds(statue).extents.x, 4, WorldBounds(statue).extents.z), LevelKit.InfernoPalette.FireLight, 22, 2f);
                if (ferry)
                {
                    // 关楼：楼阁里透出的火光 + 门洞暖光（概念图里关楼是左侧最暖的一块）
                    var fb = WorldBounds(ferry);
                    var toEye = (G(Eye) - fb.center).normalized;
                    PointLight(fx, "Ferry pavilion", new Vector3(fb.center.x, fb.max.y - fb.size.y * 0.3f, fb.center.z), LevelKit.InfernoPalette.FireLight, 14, 3f);
                    PointLight(fx, "Ferry door", new Vector3(fb.center.x, fb.min.y + 4, fb.center.z) + toEye * (fb.extents.x + 3), LevelKit.InfernoPalette.FireLight, 16, 3f);
                    PointLight(fx, "Ferry face", new Vector3(fb.center.x, fb.center.y, fb.center.z) + toEye * (fb.extents.x + 6), LevelKit.InfernoPalette.FireLight, 20, 2.5f);
                }
                // 熔岩反光：熔岩自发光不照物体，在拱下、税关和鼎墩脚下贴着熔岩面放几盏低矮的橙色点光，拱洞和墙脚才有概念图那圈火光
                foreach (var at in new[] { Vector2.Lerp(CauseA, CauseB, 0.3f), Vector2.Lerp(CauseA, CauseB, 0.75f), IslandC + new Vector2(-4, -13), PierAt + new Vector2(-6, -6) })
                    PointLight(fx, "Lava bounce", At(at, 0.6f), LevelKit.InfernoPalette.FireLight, 12, 2.2f);

                // 5. 低雾带 + 火星（光影、雾气定氛围）
                Atmosphere(fx, rep);

                // 6. 玩法：路线连通 + 出生 / 场地 / 入场锚点 + 导航验证（docs/level-design/ch3-v2.md §5.1 的结构落到这一屏）
                ConnectRoute(mid, quayDeck, rep);
                BuildPlay(world, ferry, fort, gate, rep);

                // 套件总览（远处一排）
                Lineup(rep);

                EditorSceneManager.SaveScene(scene, ScenePath);
                ShowcaseSceneBuilder.BakeEnvironmentLighting(theme, Dir);
                EditorSceneManager.SaveScene(scene, ScenePath);

                rep.Line(rep.failures == 0 ? "全部通过" : $"不合格 {rep.failures} 项");
                rep.Save($"{LevelKit.ReviewDir}/zr31_report.txt");
                if (review) Review(statue, gate);
                EditorSceneManager.SaveScene(scene, ScenePath);
                return rep.failures;
            }
            finally
            {
                ts = null;
            }
        }

        static void Review(GameObject statue, GameObject gate)
        {
            var eye = G(Eye, 1.7f);
            var gateC = gate ? WorldBounds(gate).center : At(GateAt, 18);
            var statueC = statue ? WorldBounds(statue).center : At(StatueAt, 48);
            var preview = PlayerRigBuilder.BuildPreview(PlayerRigBuilder.Liao, eye, Quaternion.LookRotation(gateC - eye), out var cam, out var fpRig);
            float playerFov = cam.fieldOfView;
            try
            {
                // 1 号图用概念图的镜头；其余机位用游戏视角（玩家实际看到的）
                var conceptPos = eye + Vector3.up * ConceptLift;
                float yaw = ConceptYaw * Mathf.Deg2Rad, pitch = ConceptPitch * Mathf.Deg2Rad;
                var conceptFwd = new Vector3(Mathf.Sin(yaw) * Mathf.Cos(pitch), Mathf.Sin(pitch), Mathf.Cos(yaw) * Mathf.Cos(pitch));
                cam.fieldOfView = ConceptFov;
                LevelKit.Capture(cam, fpRig, "zr31", new[] { ("Concept", conceptPos, conceptPos + conceptFwd * 100, false) });
                cam.fieldOfView = playerFov;
                LevelKit.Capture(cam, fpRig, "zr31", new[]
                {
                    ("Spawn", eye, gateC, false),
                    ("Causeway", At(CauseA + (CauseB - CauseA) * 0.05f, 7.5f), At(IslandC, 7), false),
                    ("Ding", At(CauseA + (CauseB - CauseA) * 0.5f, 9), At(PierAt, 12), false),
                    ("GateApproach", G(new Vector2(10, 34), 4.2f), gateC, false),
                    ("Statue", At(new Vector2(-22, 36), 10), statueC, false),
                    ("Aerial", new Vector3(-150, 150, -170), At(CraterC, 0), false),
                    ("Map", At(CraterC + new Vector2(0, -1), 360), At(CraterC, 0), false),
                    ("KitLarge", new Vector3((KitSplit + LineupX) * 0.5f, 16, -(KitSplit - LineupX) * 0.52f), new Vector3((KitSplit + LineupX) * 0.5f, 11, 0), false),
                    ("KitSmall", new Vector3((KitSplit + KitEnd) * 0.5f, 7, -(KitEnd - KitSplit) * 0.52f), new Vector3((KitSplit + KitEnd) * 0.5f, 3.5f, 0), false),
                }, firstIndex: 2);
            }
            finally
            {
                cam.fieldOfView = playerFov;
                Object.DestroyImmediate(preview);
            }
        }

        // ───────────── 摆件 ─────────────

        static Bounds WorldBounds(GameObject go)
        {
            var rs = go.GetComponentsInChildren<Renderer>();
            if (rs.Length == 0) return new Bounds(go.transform.position, Vector3.zero);
            var b = rs[0].bounds;
            foreach (var r in rs) b.Encapsulate(r.bounds);
            return b;
        }

        /// <summary>摆一件：底面中心 = basePos，按包围盒等比缩放到目标高度（米）。没有 Prefab 就放登记尺寸的白盒并记一条</summary>
        static GameObject PutH(string id, Transform parent, Vector3 basePos, float yaw, float targetH, LevelKit.Report rep)
        {
            if (!ShowcaseSceneBuilder.Prefab(id))
            {
                var size = Reg.TryGetValue(id, out var r) ? r * (targetH / r.y) : Vector3.one * targetH;
                var box = LevelKit.PlaceOrBox(id, parent, basePos, size, yaw, 1, LevelKit.Ch3Placeholder(Dir));
                rep.Warn($"缺少 Prefab {id}：放了白盒");
                return box;
            }
            var go = ShowcaseSceneBuilder.Place(id, parent, basePos, yaw, 1);
            float h = WorldBounds(go).size.y;
            if (h > 0.01f) go.transform.localScale *= targetH / h;
            go.transform.position = basePos;
            go.isStatic = true;
            return go;
        }

        /// <summary>从上往下打射线找可站立顶面（打不到就用给的回退高度）</summary>
        static float TopAt(GameObject go, Vector2 xz, float fallback)
        {
            Physics.SyncTransforms();
            var hits = Physics.RaycastAll(new Vector3(xz.x, 400, xz.y), Vector3.down, 500);
            float best = float.NegativeInfinity;
            foreach (var hit in hits)
                if (hit.collider.transform.IsChildOf(go.transform) && hit.point.y > best) best = hit.point.y;
            return float.IsNegativeInfinity(best) ? fallback : best;
        }

        /// <summary>某点（世界 XZ）往下打射线的最高可站立面：地形或已摆的件（不算触发器，熔岩判定体是触发器）</summary>
        static Vector3 Surface(Vector2 xz)
        {
            Physics.SyncTransforms();
            float best = float.NegativeInfinity;
            foreach (var hit in Physics.RaycastAll(new Vector3(xz.x, 400, xz.y), Vector3.down, 500, ~0, QueryTriggerInteraction.Ignore))
                if (hit.point.y > best) best = hit.point.y;
            return float.IsNegativeInfinity(best) ? G(xz) : new Vector3(xz.x, best, xz.y);
        }

        /// <summary>某点 maxY 以下的最高可站立面（射线从 maxY 往下打：屋顶、桥面这些更高的东西不算）</summary>
        static Vector3 SurfaceBelow(Vector2 xz, float maxY)
        {
            Physics.SyncTransforms();
            float best = float.NegativeInfinity;
            foreach (var hit in Physics.RaycastAll(new Vector3(xz.x, maxY, xz.y), Vector3.down, maxY + 50, ~0, QueryTriggerInteraction.Ignore))
                if (hit.point.y > best) best = hit.point.y;
            return float.IsNegativeInfinity(best) ? G(xz) : new Vector3(xz.x, best, xz.y);
        }

        // ───────────── 玩法：路线与遭遇（用户 11-08：「概念图和实际场景都要考虑到玩家的游玩路线，以及哪些地方能够安排怪物，
        // 哪些作为据点刷多轮怪物，哪些地方作为怪物入场点」）─────────────
        // 照 docs/level-design/ch3-v2.md §5.1（3-1 熔湖关隘）的结构落到 ZR31 这一屏、沿用户在概念图上画的路线：
        //   出生（渡口码头）→ ① 渡口关楼（两波：关楼门洞 / 西岸增援门、码头余烬）→ 长拱桥 → ② 税关墩（两波：四面熔岩爬出、税亭台埋伏、税亭门增援）
        //   → 东堤拐角石台（路遇：熔岩爬出）→ 大台阶脚（补给）→ ④ 宫门前台地（据点高潮：宫墙跃下、宫门增援、毕方飞临鼓楼）→ 宫门（出口）。
        // 镇鼎墩、崖上望楼是看得见走不到的。场景里是真的 EncounterSite / SpawnAnchor / PlayerSpawn（Gizmo 看得到），
        // 构建时烘一张试用导航网格验证：出生到每一站走得通（熔岩不算路）、地面站位在网格上、熔岩爬出点离岸 3–7 m。

        /// <summary>桥头 / 桥尾接地：从台面 end（高 deckY）沿 outward 往外，地面高差超过 0.35 m 就补一段石阶（每级 ≤ 0.28 m）</summary>
        static void Connect(Transform parent, string name, Vector2 end, Vector2 outward, float deckY, LevelKit.Report rep)
        {
            outward.Normalize();
            float ground = SurfaceBelow(end + outward * 3f, deckY + 2.5f).y;
            float dh = ground - deckY;
            if (Mathf.Abs(dh) < 0.35f) { rep.Line($"{name}：台面 {deckY:F1} ≈ 地面 {ground:F1}，直接接上"); return; }
            int n = Mathf.CeilToInt(Mathf.Abs(dh) / 0.28f);
            float run = n * 0.45f;
            Steps(parent, name, end + outward * 0.2f, deckY, end + outward * (0.2f + run), ground, 3.6f);
            rep.Line($"{name}：台面 {deckY:F1} → 地面 {ground:F1}，补 {n} 级石阶");
        }

        /// <summary>a（高 ya）到 b（高 yb）的一段石阶，宽 w：n 级实心块，每级顶面按高差均分</summary>
        static void Steps(Transform parent, string name, Vector2 a, float ya, Vector2 b, float yb, float w)
        {
            var root = new GameObject($"Steps · {name} (procedural)").transform;
            root.SetParent(parent, false);
            var mat = StoneTex();
            int n = Mathf.Max(1, Mathf.CeilToInt(Mathf.Abs(yb - ya) / 0.28f));
            var d = b - a;
            float len = d.magnitude;
            var dir = d / Mathf.Max(len, 1e-3f);
            float bottom = Mathf.Min(ya, yb) - 1.5f;
            for (int i = 0; i < n; i++)
            {
                float top = Mathf.Max(Mathf.Lerp(ya, yb, i / (float)n), Mathf.Lerp(ya, yb, (i + 1) / (float)n));
                var c = a + dir * (len * (i + 0.5f) / n);
                BoxGO(root, $"Step {i}", new Vector3(c.x, (top + bottom) * 0.5f, c.y), new Vector3(w, top - bottom, len / n + 0.02f),
                      Quaternion.LookRotation(new Vector3(dir.x, 0, dir.y)), mat);
            }
        }

        static void ConnectRoute(Transform parent, float quayDeck, LevelKit.Report rep)
        {
            rep.Section("路线接地（桥头 / 桥尾 / 石台）");
            Connect(parent, "长拱桥尾 → 码头环", CauseB, CauseB - CauseA, quayDeck, rep);
            Connect(parent, "东堤 → 大台阶脚", StairFootAt, StairFootAt - BendAt, BendY, rep);
            // 码头环 → 税关墩正面台阶：沿正面中轴从环北沿往里探，台阶面升到环高的地方铺平台接上（升不到、起步就高就补石阶）
            var toEye = (Eye - IslandC).normalized;
            float tRing = (IslandC.y - (RingSW.y + 2.25f)) / -toEye.y;      // 中轴和码头环北沿的交点
            float yardY = SurfaceBelow(IslandC + toEye * 5, 8).y;
            var prof = new List<string>();
            float tHit = float.NaN, hHit = 0;
            for (float t = tRing - 0.5f; t > 5; t -= 0.5f)
            {
                float h = SurfaceBelow(IslandC + toEye * t, yardY + 1).y;
                prof.Add($"{h:F1}");
                if (h >= RingY - 0.15f) { tHit = t; hHit = h; break; }
            }
            rep.Line($"码头环 → 税关墩台阶剖面（环北沿往里每 0.5 m）：{string.Join(" ", prof)}");
            if (float.IsNaN(tHit)) rep.Warn("税关墩正面一路都低于码头环：没接上");
            else if (hHit <= RingY + 0.4f)
            {
                OBox(parent, "Ring → Toll Stair (procedural)", IslandC + toEye * (tRing + 0.5f), IslandC + toEye * tHit, 5f, -1.5f, RingY);
                rep.Line($"码头环 → 税关墩台阶：铺 {tRing - tHit + 0.5f:F1} m 平台接到台阶 {hHit:F1} 处");
            }
            else
            {
                Steps(parent, "码头环 → 税关墩台阶", IslandC + toEye * tRing, RingY, IslandC + toEye * tHit, hHit, 4.5f);
                rep.Line($"码头环 → 税关墩台阶：起步 {hHit:F1} 比环高，补石阶");
            }
        }

        static void BuildPlay(Transform parent, GameObject ferry, GameObject fort, GameObject gate, LevelKit.Report rep)
        {
            var root = new GameObject("Play · 路线与遭遇（ch3-v2 §5.1）").transform;
            root.SetParent(parent, false);
            Physics.SyncTransforms();
            // 先烘一张试用人形导航网格（不存盘）：熔岩爬出点按离岸距离摆，最后验路线，用完删掉
            var nav = ProbeNav(root);
            var filter = LavaField.WalkerFilter(NavMesh.AllAreas & ~(1 << LavaField.LavaArea));
            Vector3 LavaPoint(Vector2 from, Vector2 dir)
            {
                dir.Normalize();
                var q = from;
                for (int i = 0; i < 120; i++)
                {
                    q += dir * 0.5f;
                    if (!NavMesh.SamplePosition(At(q, LavaY + 1), out _, 4f, filter)) break;   // 离最近的岸 ≥ 4 m
                }
                return At(q, LavaY);
            }
            var groundAnchors = new List<SpawnAnchor>();
            var lavaAnchors = new List<SpawnAnchor>();
            Transform Point(Transform under, string name, Vector3 at)
            {
                var t = new GameObject(name).transform;
                t.SetParent(under, false);
                t.position = at;
                return t;
            }
            Transform A(string name, Vector3 at, StationRole role, SpawnMode mode, bool elevated = false, Vector3? gateAt = null, Vector3? dropFrom = null, Vector3? entry = null)
            {
                var t = Point(root, $"Anchor · {name}", at);
                var a = t.gameObject.AddComponent<SpawnAnchor>();
                a.role = role;
                a.mode = mode;
                a.elevated = elevated;
                if (gateAt.HasValue) a.gate = Point(t, "gate", gateAt.Value);
                if (dropFrom.HasValue) a.dropFrom = Point(t, "dropFrom", dropFrom.Value);
                if (entry.HasValue) a.entry = Point(t, "entry", entry.Value);
                if (mode == SpawnMode.LavaCrawl) lavaAnchors.Add(a);
                else if (!elevated && mode != SpawnMode.FlyIn) groundAnchors.Add(a);
                return t;
            }
            EncounterSite Site(int index, string title, Vector3 center, float trigger, float arena, EncounterSpec spec, string reward, params Transform[] anchors)
            {
                var site = new GameObject($"Site {index} · {title}").AddComponent<EncounterSite>();
                site.transform.SetParent(root, false);
                site.transform.position = center;
                site.title = title;
                site.triggerRadius = trigger;
                site.arenaRadius = arena;
                site.spec = spec;
                site.reward = reward;
                site.requires = Array.Empty<EncounterSite>();
                site.anchors = anchors;
                return site;
            }

            // 出生：渡口码头台面，面朝长拱桥和湖心税关
            var quayFrom = FerryAt + (Eye - FerryAt).normalized * 5;
            var quayMid = Vector2.Lerp(quayFrom, CauseA, 0.5f);
            var quaySide = new Vector2((CauseA - quayFrom).y, -(CauseA - quayFrom).x).normalized;
            var spawn = SurfaceBelow(Vector2.Lerp(quayFrom, CauseA, 0.3f) - quaySide * 2, 8) + Vector3.up * 0.05f;
            LevelKit.SpawnMarker("PlayerSpawn · 渡口码头", root, spawn, At(IslandC, spawn.y));

            // ① 渡口关楼：关楼脚 + 码头。一：黑犬从关楼门洞、西岸两条 lane 冲出；二：码头渣堆余烬起身
            var fb = ferry ? WorldBounds(ferry) : new Bounds(At(FerryAt, 10), Vector3.one * 12);
            float fy = YawZ(Eye - FerryAt) - 10;
            var front = new Vector2(Mathf.Sin(fy * Mathf.Deg2Rad), Mathf.Cos(fy * Mathf.Deg2Rad));
            var s1c = G(FerryAt + front * 9);
            var s1 = Site(1, "渡口关楼", s1c, 16, 18, EncounterSpec.Of(G02(), G01().After(1, 1.6f)).Gather(0.6f).Distance(8, 26), "weapon",
                A("① 关楼门洞 · 增援门", G(FerryAt + front * 8), StationRole.Assault, SpawnMode.Gate, gateAt: G(FerryAt)),
                A("① 西岸 · 增援门", G(FerryAt + new Vector2(-8, 6)), StationRole.Flank, SpawnMode.Gate, gateAt: G(FerryAt + new Vector2(-12, 7))),
                A("① 码头渣堆东 · 余烬", SurfaceBelow(quayMid + quaySide * 3, 8), StationRole.Auto, SpawnMode.Ember),
                A("① 码头渣堆西 · 余烬", SurfaceBelow(quayMid - quaySide * 2, 8), StationRole.Auto, SpawnMode.Ember),
                A("① 关楼 · 跃下", G(FerryAt + front * 11 + new Vector2(front.y, -front.x) * 4), StationRole.Ranged, SpawnMode.Drop,
                  dropFrom: new Vector3(fb.center.x, fb.min.y + fb.size.y * 0.55f, fb.center.z)));

            // ② 税关墩：岛上台面。一：火鼍 + 炭童从四面熔岩爬出；二：马面埋伏在税亭前、黑犬从税亭门冲出、炭童爬出
            var toEye = (Eye - IslandC).normalized;
            var yard = IslandC + toEye * 5;
            float yardY = SurfaceBelow(yard, 8).y;
            var s2c = new Vector3(yard.x, yardY, yard.y);
            var s2 = Site(2, "税关墩", s2c, 16, 17, EncounterSpec.Of(
                    G03(tuo: 1, mamian: 0, tantong: 3).Named("湖中伏鼍").Hint("火鼍潜在墩边的熔岩里——别背对熔岩站，引它上岸打脊背"),
                    G03(tuo: 0, mamian: 1, tantong: 3).Plus(EncounterSpec.E(Huodou, 2).As(StationRole.Flank).Via(SpawnMode.Gate)).Named("狱卒巡岸")
                        .Hint("马面在税亭前甩勾魂索——射断链子，别站在它和熔岩之间").After(1, 1.8f))
                .Gather(0.6f).Distance(8, 26), "scroll",
                A("② 南岸 · 熔岩爬出", LavaPoint(IslandC, new Vector2(0.15f, -1)), StationRole.Auto, SpawnMode.LavaCrawl),
                A("② 东南 · 熔岩爬出", LavaPoint(IslandC, new Vector2(1, -0.8f)), StationRole.Flank, SpawnMode.LavaCrawl),
                A("② 西岸 · 熔岩爬出", LavaPoint(IslandC, new Vector2(-1, -0.2f)), StationRole.Flank, SpawnMode.LavaCrawl),
                A("② 西南 · 熔岩爬出", LavaPoint(IslandC, new Vector2(-0.8f, -1)), StationRole.Auto, SpawnMode.LavaCrawl),
                A("② 税亭前 · 马面埋伏", SurfaceBelow(IslandC + toEye * 1.5f, yardY + 3), StationRole.Ranged, SpawnMode.Ambush),
                A("② 税亭门 · 增援门", SurfaceBelow(IslandC + toEye * 3.5f, yardY + 1.5f), StationRole.Flank, SpawnMode.Gate, gateAt: SurfaceBelow(IslandC, yardY + 1.5f)));

            // 东堤拐角石台：路遇（熔岩爬出的伏兵，不计目标）
            var bend = At(BendAt, BendY);
            var r13 = Site(13, "东堤拐角 · 熔流伏兵", bend, 11, 14, EncounterSpec.Of(G11()).Gather(0.3f).Distance(6, 20), "",
                A("拐角东 · 熔岩爬出", LavaPoint(BendAt, new Vector2(1, -0.3f)), StationRole.Auto, SpawnMode.LavaCrawl),
                A("拐角南 · 熔岩爬出", LavaPoint(BendAt, new Vector2(0.2f, -1)), StationRole.Auto, SpawnMode.LavaCrawl),
                A("拐角西北 · 熔岩爬出", LavaPoint(BendAt, new Vector2(-0.6f, 1)), StationRole.Flank, SpawnMode.LavaCrawl))
                .AsRoadside(11f, 14f);

            // 大台阶脚：补给（火盆已摆在台阶顶两侧）
            Point(root, "Supply · 大台阶脚", G(StairFootAt + new Vector2(0, 2)));

            // ④ 宫门前台地：据点高潮（两波）。一：马面从宫墙跃下、炭童从火盆边余烬起身、黑犬从宫门冲出；二：宫门增援（精英祸斗）+ 毕方飞临两座鼓楼
            var gb = gate ? WorldBounds(gate) : new Bounds(At(GateAt, 18), new Vector3(22, 18, 9));
            var s4c = G(new Vector2(GateAt.x, StairZ1 + 6));
            float wallX = gb.extents.x + 6;
            float towerX = gb.extents.x + 27;
            var s4 = Site(4, "宫门前台地", s4c, 18, 22, EncounterSpec.Of(
                    EncounterSpec.Wave("守城",
                            EncounterSpec.E(Mamian, 2).As(StationRole.Ranged).Via(SpawnMode.Drop),
                            EncounterSpec.E(Tantong, 3).Via(SpawnMode.Ember),
                            EncounterSpec.E(Huodou, 1).Via(SpawnMode.Gate).NoHoldBack())
                        .Hint("马面从宫墙上跳下来——别贴着墙根站"),
                    G02(huodou: 4, tantong: 0, eliteAffix: Swift).Plus(EncounterSpec.E(Bifang, 2).As(StationRole.Precision).Via(SpawnMode.FlyIn))
                        .Named("宫门增援").Hint("宫门熔铁闸升起，精英祸斗领着黑犬冲出来——毕方落在鼓楼上").After(1, 2f))
                .Gather(0.6f).Distance(8, 30), "upgrade",
                A("④ 宫门 · 增援门", G(new Vector2(GateAt.x, gb.min.z - 3)), StationRole.Assault, SpawnMode.Gate, gateAt: G(new Vector2(GateAt.x, gb.max.z + 3))),
                A("④ 西墙 · 跃下", G(new Vector2(GateAt.x - wallX, StairZ1 + 5)), StationRole.Ranged, SpawnMode.Drop, dropFrom: Surface(new Vector2(GateAt.x - wallX, GateAt.y + 1.5f))),
                A("④ 东墙 · 跃下", G(new Vector2(GateAt.x + wallX, StairZ1 + 5)), StationRole.Ranged, SpawnMode.Drop, dropFrom: Surface(new Vector2(GateAt.x + wallX, GateAt.y + 1.5f))),
                A("④ 西火盆 · 余烬", G(new Vector2(StairX0 - 4, StairZ1 + 3)), StationRole.Auto, SpawnMode.Ember),
                A("④ 东火盆 · 余烬", G(new Vector2(StairX1 + 4, StairZ1 + 3)), StationRole.Auto, SpawnMode.Ember),
                A("④ 西鼓楼 · 毕方飞临", Surface(new Vector2(GateAt.x - towerX, GateAt.y + 1.5f)), StationRole.Precision, SpawnMode.FlyIn, elevated: true,
                  entry: At(new Vector2(GateAt.x - towerX - 10, GateAt.y + 40), 45)),
                A("④ 东鼓楼 · 毕方飞临", Surface(new Vector2(GateAt.x + towerX, GateAt.y + 1.5f)), StationRole.Precision, SpawnMode.FlyIn, elevated: true,
                  entry: At(new Vector2(GateAt.x + towerX + 10, GateAt.y + 40), 45)));
            Point(root, "Exit · 宫门", G(new Vector2(GateAt.x, gb.min.z - 1.5f)));

            var objective = new GameObject("Level Objective").AddComponent<LevelObjective>();
            objective.transform.SetParent(root, false);
            objective.title = "破熔湖关隘（ZR31 样板）";
            objective.required = new[] { s1, s2, s4 };
            objective.optional = Array.Empty<EncounterSite>();
            objective.autoCollect = false;

            rep.Section("遭遇（InfernoSquads 自查：每波 ≤ 3 种、远程 ≤ 3）");
            foreach (var s in new[] { s1, s2, r13, s4 })
            {
                InfernoSquads.Check(s.spec, s.title, rep.Fail);
                rep.Line($"· {s.title}{(s.roadside ? "（路遇）" : "")}：{s.spec.Total} 只、{s.spec.waves.Length} 波、{s.anchors.Length} 个入场点 — " +
                         string.Join("；", s.spec.waves.Select(InfernoSquads.Describe)));
            }
            CheckRoute(root, rep, new (string, Vector3)[]
            {
                ("出生 · 渡口码头", spawn), ("① 渡口关楼", s1c), ("长拱桥中段", Surface(Vector2.Lerp(CauseA, CauseB, 0.4f))), ("② 税关墩", s2c),
                ("东堤拐角", bend), ("大台阶脚", G(StairFootAt + new Vector2(0, 2))), ("④ 宫门前台地", s4c), ("宫门", G(new Vector2(GateAt.x, gb.min.z - 1.5f))),
            }, groundAnchors, lavaAnchors, filter);
            nav.RemoveData();
            Object.DestroyImmediate(nav.gameObject);
        }

        static Unity.AI.Navigation.NavMeshSurface ProbeNav(Transform parent)
        {
            var go = new GameObject("NavMesh (route probe)");
            go.transform.SetParent(parent, false);
            var nav = go.AddComponent<Unity.AI.Navigation.NavMeshSurface>();
            nav.collectObjects = Unity.AI.Navigation.CollectObjects.All;
            nav.useGeometry = NavMeshCollectGeometry.PhysicsColliders;
            int fp = LayerMask.NameToLayer(ShowcaseSceneBuilder.FirstPersonLayer), ch = LayerMask.NameToLayer(ShowcaseSceneBuilder.CharacterLayer);
            nav.layerMask = ~((fp >= 0 ? 1 << fp : 0) | (ch >= 0 ? 1 << ch : 0));
            nav.BuildNavMesh();
            return nav;
        }

        /// <summary>试烘人形导航网格（同 LevelKit.BakeNavMesh 的设置，不存盘）验路线：出生到每一站的完整路径（熔岩区不走），地面站位在网格上，熔岩爬出点离岸 3–7 m</summary>
        static void CheckRoute(Transform parent, LevelKit.Report rep, (string name, Vector3 at)[] stops, List<SpawnAnchor> ground, List<SpawnAnchor> lava, NavMeshQueryFilter filter)
        {
            rep.Section("路线连通（人形导航网格，熔岩不算路）");
            if (!NavMesh.SamplePosition(stops[0].at, out var from, 3f, filter)) { rep.Fail($"出生点不在导航网格上（{stops[0].at}）"); return; }
            var path = new NavMeshPath();
            float total = 0;
            for (int i = 1; i < stops.Length; i++)
            {
                if (!NavMesh.SamplePosition(stops[i].at, out var to, 3f, filter)) { rep.Fail($"{stops[i].name} 不在导航网格上（{stops[i].at}）"); continue; }
                NavMesh.CalculatePath(from.position, to.position, filter, path);
                float len = 0;
                for (int k = 1; k < path.corners.Length; k++) len += Vector3.Distance(path.corners[k - 1], path.corners[k]);
                if (path.status == NavMeshPathStatus.PathComplete) { rep.Line($"✓ 出生 → {stops[i].name}：{len:F0} m"); total = Mathf.Max(total, len); }
                else rep.Fail($"出生 → {stops[i].name} 走不通：路径停在 {(path.corners.Length > 0 ? path.corners[^1].ToString("F1") : "起点")}");
            }
            int bad = 0;
            foreach (var a in ground)
                if (!NavMesh.SamplePosition(a.transform.position, out _, 2f, filter)) { bad++; rep.Fail($"站位 {a.name} 不在导航网格上（2 m 内）"); }
                else if (a.gate && !NavMesh.SamplePosition(a.gate.position, out _, 2.5f, filter)) rep.Warn($"站位 {a.name} 的门后点不在导航网格上（门要先开）");
            foreach (var a in lava)
            {
                if (!NavMesh.SamplePosition(a.transform.position + Vector3.up, out var shore, 9f, filter)) { bad++; rep.Fail($"熔岩爬出点 {a.name} 9 m 内没有岸"); continue; }
                float d = Vector2.Distance(new Vector2(shore.position.x, shore.position.z), new Vector2(a.transform.position.x, a.transform.position.z));
                if (d < 2.5f || d > 7.5f) rep.Warn($"熔岩爬出点 {a.name} 离岸 {d:F1} m（应 3–7 m）");
            }
            if (bad == 0) rep.Line($"✓ 地面站位 {ground.Count} 个都在网格上、熔岩爬出点 {lava.Count} 个都靠岸；出生到最远一站约 {total:F0} m");
        }

        // ───────────── 远景：程序几何（用户 11-08：「看得见走不到的场景件就用程序化建模把场景建起来就好了」）─────────────
        // 概念图的远景按层拆：两侧一层层陡直的峡谷崖壁（左三层 + 最远一层、右两层）、税关背后的尖山、峡口深处两座远山、峡口高拱渡槽、
        // 左崖岩架上的崖墙 + 两座望楼（复用鼓楼 / 宫墙件）。崖壁和尖峰是多棱竖柱拼的硬边几何，平涂暗炭灰；不投影（不挡逆光），层次靠雾。
        // 之前用 Tripo 的「玄武岩峰」（圆鼓鼓的孤立岩堆）顶替崖壁、拱堤放大顶替渡槽，形和层次都不对（用户：「远近景物件拆分完全不到位」）。

        static void BuildFarLayers(Transform parent, LevelKit.Report rep)
        {
            var root = new GameObject("Far Layers (procedural)").transform;
            root.SetParent(parent, false);
            // 三档石色：近层暖灰、中层略亮偏冷、远层更亮更冷——每层先按远近定好明度（画家的空气透视），雾再叠一层。
            // 只用一种暗色时，100 m 的近崖雾很薄、逆光下是一整块死黑
            var rockNear = TexMat("FarRockNear", RockTexPath, new Color(1.05f, 1f, 0.98f), new Color(0.31f, 0.29f, 0.29f));
            var rockMid = TexMat("FarRockMid", RockTexPath, new Color(1.2f, 1.12f, 1.22f), new Color(0.36f, 0.33f, 0.36f));
            var rockFar = TexMat("FarRockFar", RockTexPath, new Color(1.4f, 1.3f, 1.5f), new Color(0.43f, 0.39f, 0.45f));
            var stone = StoneTex();
            foreach (var m in new[] { rockNear, rockMid, rockFar }) { m.SetFloat("_Cull", 0); EditorUtility.SetDirty(m); }
            Material RockFor(float d) => d < 120 ? rockNear : d < 200 ? rockMid : rockFar;
            int n = 0;
            void Rock(string name, float rel, float d, float w, float h, int seed, bool peak = false, float baseY = float.NaN)
            {
                var at = FromEye(rel, d);
                float y = float.IsNaN(baseY) ? G(at).y - 6 : baseY;
                var mesh = peak ? PeakMesh(w, h, seed) : CliffMesh(w, h, seed);
                FarObject(root, name, mesh, RockFor(d), new Vector3(at.x, y, at.y), YawZ(Eye - at));
                n++;
            }
            // 左：关楼背后高耸出画的三层崖壁（近 → 远），第三层前面是崖墙岩架；再远一层最淡
            Rock("left edge", -50, 80, 44, 105, 3);
            Rock("left near", -38, 100, 48, 95, 1);
            Rock("left fort", -25, 132, 40, 82, 2);
            Rock("left far", -31, 205, 72, 120, 4);
            // 中：税关背后的尖山（峡口右壁），峡口深处两座远山（地形外，立在远处平地上）
            Rock("center peak", -2, 178, 46, 72, 5, true);
            Rock("gorge far A", -13, 290, 52, 62, 6, true, PlainY - 2);
            Rock("gorge far B", -7, 345, 64, 78, 7, true, PlainY - 2);
            // 右：宫门右后方两层陡崖，像身后一道低山
            Rock("right near", 44, 140, 50, 115, 10);
            Rock("right far", 30, 188, 60, 105, 9);
            Rock("behind statue", 16, 245, 82, 52, 8);
            // 其他方向（别的机位看得到的火口外沿）
            FarObject(root, "east rim", CliffMesh(70, 85, 11), rockMid, new Vector3(82, G(new Vector2(82, 10)).y - 6, 10), YawZ(CraterC - new Vector2(82, 10)));
            FarObject(root, "west rim", CliffMesh(60, 80, 12), rockMid, new Vector3(-84, G(new Vector2(-84, -32)).y - 6, -32), YawZ(CraterC - new Vector2(-84, -32)));
            n += 2;
            // 峡口渡槽：五个高窄拱横跨峡谷、两头埋进谷壁，正面朝镜头
            var aq = GorgeAt + GorgeDir * AqueductAlong;
            FarObject(root, "aqueduct", AqueductMesh(5, 6f, 2.4f, 16f, 20f, 3f), stone, At(aq, GorgeFloor(AqueductAlong) - 1f), YawZ(-GorgeDir));
            // 左崖岩架上的崖墙 + 两座望楼（看得见走不到；复用鼓楼 / 宫墙件，缩小成远处的尺度）
            PutH(Drum, root, G(FortT1, -0.3f), YawZ(Eye - FortT1), 16, rep);
            PutH(Drum, root, G(FortT2, -0.3f), YawZ(Eye - FortT2), 13, rep);
            var fm = Vector2.Lerp(FortT1, FortT2, 0.5f);
            PutH(Wall, root, G(fm, -0.3f), YawZ(FortT2 - FortT1) - 90, 9, rep);
            rep.Line($"远景：{n} 片程序崖壁 / 尖峰 + 五拱渡槽 + 崖上望楼两座");
        }

        static void FarObject(Transform parent, string name, Mesh mesh, Material mat, Vector3 pos, float yaw)
        {
            string path = $"{Dir}/Far_{name.Replace(' ', '_')}.asset";
            if (AssetDatabase.LoadAssetAtPath<Mesh>(path)) AssetDatabase.DeleteAsset(path);
            AssetDatabase.CreateAsset(mesh, path);
            var go = new GameObject($"Far · {name}");
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(pos, Quaternion.Euler(0, yaw, 0));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;   // 远景不挡逆光
            go.isStatic = true;
        }

        /// <summary>峡谷崖壁：沿局部 X 并排几根高矮不一的多棱竖柱（两处最高），正面朝局部 +Z</summary>
        static Mesh CliffMesh(float width, float height, int seed)
        {
            var r = new System.Random(seed);
            var V = new List<Vector3>();
            var T = new List<int>();
            int cols = Mathf.Max(2, Mathf.RoundToInt(width / 16f));   // 粗而少：细高的柱子在别的机位读成一片片薄刀片
            float step = width / cols;
            int hi1 = cols / 3, hi2 = Mathf.Min(cols - 1, cols * 2 / 3 + 1);
            for (int i = 0; i < cols; i++)
            {
                float x = -width / 2 + step * (i + 0.5f) + R(r, -0.15f, 0.15f) * step;
                float h = height * (i == hi1 || i == hi2 ? R(r, 0.9f, 1f) : R(r, 0.6f, 0.86f));
                Prism(V, T, new Vector3(x, 0, R(r, -0.2f, 0.2f) * step), step * R(r, 0.66f, 0.84f), step * R(r, 0.56f, 0.76f), h, 7 + r.Next(2), r, false);
            }
            return BuildMesh(V, T, "Cliff", 10f);
        }

        /// <summary>尖峰：一根偏左收尖的多棱锥 + 右边一个矮肩</summary>
        static Mesh PeakMesh(float width, float height, int seed)
        {
            var r = new System.Random(seed);
            var V = new List<Vector3>();
            var T = new List<int>();
            Prism(V, T, Vector3.zero, width * 0.5f, width * 0.42f, height, 7, r, true);
            Prism(V, T, new Vector3(width * 0.32f, 0, width * 0.06f), width * 0.32f, width * 0.3f, height * 0.55f, 6, r, true);
            return BuildMesh(V, T, "Peak", 10f);
        }

        static float R(System.Random r, float a, float b) => a + (b - a) * (float)r.NextDouble();

        /// <summary>多棱竖柱：不规则 k 边形往上拉，约 60% 高处收一道岩架，顶部收成一个偏心的尖；每个面独立顶点（硬边）</summary>
        static void Prism(List<Vector3> V, List<int> T, Vector3 c, float rx, float rz, float h, int k, System.Random r, bool peak)
        {
            // 两道岩层收分（两圈窄岩架），比一道更像层叠的崖
            float[] ys = peak ? new[] { 0f, 0.3f, 0.34f, 0.56f, 0.6f, 0.82f } : new[] { 0f, 0.34f, 0.37f, 0.62f, 0.65f, 0.88f };
            float[] sc = peak ? new[] { 1f, 0.8f, 0.7f, 0.5f, 0.42f, 0.2f } : new[] { 1f, 0.95f, 0.84f, 0.78f, 0.64f, 0.42f };
            float lean = peak ? -0.18f * rx : 0;
            var ang = new float[k];
            var rad = new float[k];
            for (int j = 0; j < k; j++)
            {
                ang[j] = (j + R(r, -0.25f, 0.25f)) * Mathf.PI * 2 / k;
                rad[j] = R(r, 0.8f, 1.2f);
            }
            var ring = new Vector3[ys.Length, k];
            for (int i = 0; i < ys.Length; i++)
                for (int j = 0; j < k; j++)
                {
                    float y = h * ys[i] * (i == ys.Length - 1 ? R(r, 0.88f, 1.06f) : 1);
                    float s = sc[i] * rad[j];
                    ring[i, j] = c + new Vector3(Mathf.Cos(ang[j]) * rx * s + lean * ys[i], y, Mathf.Sin(ang[j]) * rz * s);
                }
            var apex = c + new Vector3(lean * 1.15f + R(r, -0.1f, 0.1f) * rx, h, R(r, -0.1f, 0.1f) * rz);
            for (int i = 0; i < ys.Length - 1; i++)
                for (int j = 0; j < k; j++)
                {
                    int j1 = (j + 1) % k;
                    Vector3 a = ring[i, j], b = ring[i, j1], d = ring[i + 1, j], e = ring[i + 1, j1];
                    var mid = (a + b + d + e) * 0.25f;
                    QuadN(V, T, a, b, e, d, new Vector3(mid.x - c.x, 0, mid.z - c.z));
                }
            int last = ys.Length - 1;
            for (int j = 0; j < k; j++) TriN(V, T, ring[last, j], ring[last, (j + 1) % k], apex, Vector3.up);
        }

        /// <summary>高拱渡槽：方墩 + 半圆拱（拱肩填到桥面）+ 桥面板 + 两道栏板；沿局部 X，正面朝局部 +Z</summary>
        static Mesh AqueductMesh(int arches, float span, float pier, float spring, float top, float depth)
        {
            var V = new List<Vector3>();
            var T = new List<int>();
            float L = arches * span + (arches + 1) * pier, hz = depth / 2, x = -L / 2;
            for (int i = 0; i <= arches; i++)
            {
                BoxN(V, T, new Vector3(x, 0, -hz), new Vector3(x + pier, top, hz));
                x += pier;
                if (i == arches) break;
                float rad = span / 2, xc = x + rad;
                const int S = 10;
                for (int s = 0; s < S; s++)
                {
                    float a0 = Mathf.PI * (1 - s / (float)S), a1 = Mathf.PI * (1 - (s + 1) / (float)S);
                    var p0 = new Vector2(xc + rad * Mathf.Cos(a0), spring + rad * Mathf.Sin(a0));
                    var p1 = new Vector2(xc + rad * Mathf.Cos(a1), spring + rad * Mathf.Sin(a1));
                    QuadN(V, T, new Vector3(p0.x, p0.y, hz), new Vector3(p1.x, p1.y, hz), new Vector3(p1.x, top, hz), new Vector3(p0.x, top, hz), Vector3.forward);
                    QuadN(V, T, new Vector3(p0.x, p0.y, -hz), new Vector3(p1.x, p1.y, -hz), new Vector3(p1.x, top, -hz), new Vector3(p0.x, top, -hz), Vector3.back);
                    var m = (p0 + p1) * 0.5f;
                    QuadN(V, T, new Vector3(p0.x, p0.y, -hz), new Vector3(p1.x, p1.y, -hz), new Vector3(p1.x, p1.y, hz), new Vector3(p0.x, p0.y, hz),
                          new Vector3(xc - m.x, spring - m.y, 0));
                }
                x += span;
            }
            BoxN(V, T, new Vector3(-L / 2 - 0.3f, top, -hz - 0.3f), new Vector3(L / 2 + 0.3f, top + 0.8f, hz + 0.3f));
            BoxN(V, T, new Vector3(-L / 2, top + 0.8f, hz - 0.5f), new Vector3(L / 2, top + 1.8f, hz + 0.3f));
            BoxN(V, T, new Vector3(-L / 2, top + 0.8f, -hz - 0.3f), new Vector3(L / 2, top + 1.8f, -hz + 0.5f));
            return BuildMesh(V, T, "Aqueduct");
        }

        static void BoxN(List<Vector3> V, List<int> T, Vector3 a, Vector3 b)
        {
            Vector3 P(float x, float y, float z) => new(x, y, z);
            QuadN(V, T, P(a.x, a.y, b.z), P(b.x, a.y, b.z), P(b.x, b.y, b.z), P(a.x, b.y, b.z), Vector3.forward);
            QuadN(V, T, P(a.x, a.y, a.z), P(b.x, a.y, a.z), P(b.x, b.y, a.z), P(a.x, b.y, a.z), Vector3.back);
            QuadN(V, T, P(b.x, a.y, a.z), P(b.x, a.y, b.z), P(b.x, b.y, b.z), P(b.x, b.y, a.z), Vector3.right);
            QuadN(V, T, P(a.x, a.y, a.z), P(a.x, a.y, b.z), P(a.x, b.y, b.z), P(a.x, b.y, a.z), Vector3.left);
            QuadN(V, T, P(a.x, b.y, a.z), P(b.x, b.y, a.z), P(b.x, b.y, b.z), P(a.x, b.y, b.z), Vector3.up);
            QuadN(V, T, P(a.x, a.y, a.z), P(b.x, a.y, a.z), P(b.x, a.y, b.z), P(a.x, a.y, b.z), Vector3.down);
        }

        /// <summary>四边形（a b c d 按边相连）：按给的朝外方向定绕序（Unity 正面法线 = Cross(b − a, c − a)），四个顶点只给这一面用</summary>
        static void QuadN(List<Vector3> V, List<int> T, Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 outward)
        {
            int i = V.Count;
            V.Add(a); V.Add(b); V.Add(c); V.Add(d);
            if (Vector3.Dot(Vector3.Cross(b - a, c - a), outward) >= 0) T.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 3 });
            else T.AddRange(new[] { i, i + 2, i + 1, i, i + 3, i + 2 });
        }

        static void TriN(List<Vector3> V, List<int> T, Vector3 a, Vector3 b, Vector3 c, Vector3 outward)
        {
            int i = V.Count;
            V.Add(a); V.Add(b); V.Add(c);
            if (Vector3.Dot(Vector3.Cross(b - a, c - a), outward) >= 0) T.AddRange(new[] { i, i + 1, i + 2 });
            else T.AddRange(new[] { i, i + 2, i + 1 });
        }

        static Mesh BuildMesh(List<Vector3> V, List<int> T, string name, float tile = 2.5f)
        {
            var m = new Mesh { name = name };
            if (V.Count > 65000) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            // 按面朝向的盒投影 UV（米 / tile）：每个面的顶点独立，同一面两个三角形投影一致
            var uv = new Vector2[V.Count];
            for (int t = 0; t + 2 < T.Count; t += 3)
            {
                var n = Vector3.Cross(V[T[t + 1]] - V[T[t]], V[T[t + 2]] - V[T[t]]);
                float ax = Mathf.Abs(n.x), ay = Mathf.Abs(n.y), az = Mathf.Abs(n.z);
                for (int k = 0; k < 3; k++)
                {
                    var q = V[T[t + k]];
                    uv[T[t + k]] = (ay >= ax && ay >= az ? new Vector2(q.x, q.z) : ax >= az ? new Vector2(q.z, q.y) : new Vector2(q.x, q.y)) / tile;
                }
            }
            m.SetVertices(V);
            m.SetUVs(0, uv);
            m.SetTriangles(T, 0);
            m.RecalculateNormals();
            m.RecalculateBounds();
            return m;
        }

        /// <summary>a → b 的石拱堤：n 段首尾相接（桥长沿局部 X，按段长等比缩放）</summary>
        static void Causeway(Transform parent, Vector2 a, Vector2 b, int n, LevelKit.Report rep, float widen = 1f, float deckY = float.NaN)
        {
            var d = b - a;
            float seg = d.magnitude / n;
            float yaw = YawZ(d) - 90;
            float targetH = Reg[Bridge].y * seg / Reg[Bridge].x;
            for (int i = 0; i < n; i++)
            {
                var c = a + d * ((i + 0.5f) / n);
                var go = PutH(Bridge, parent, At(c, -1.6f), yaw, targetH, rep);
                // 段短了等比缩放后桥面只剩 2 m 宽：沿桥宽方向（局部 Z）再拉宽，桥面贴图在宽度上略拉伸，拱面不受影响
                if (go && widen != 1f) go.transform.localScale = Vector3.Scale(go.transform.localScale, new Vector3(1, 1, widen));
                if (go && !float.IsNaN(deckY))
                {
                    // 桥面对齐到要接的台面（码头 / 拐角石台）：整段上下平移，拱脚在熔岩面下，看不出来
                    float deck = TopAt(go, c + d.normalized * (seg * 0.25f), float.NaN);   // 正中有一道横贯桥面的凸起，量四分之一处
                    if (!float.IsNaN(deck)) go.transform.position += Vector3.up * (deckY - deck);
                }
            }
            rep.Line($"堤 {a} → {b}：{n} 段 × {seg:F1} m");
        }

        /// <summary>宫门两翼：每侧两段宫墙，墙端一座鼓楼（西矮东高，地标不对称）</summary>
        static void Walls(Transform parent, GameObject gate, LevelKit.Report rep)
        {
            float halfGate = gate ? WorldBounds(gate).extents.x : 11;
            float segH = 15f, segW = Reg[Wall].x * segH / Reg[Wall].y;
            float z = GateAt.y + 1.5f;
            foreach (var side in new[] { -1, 1 })
            {
                for (int i = 0; i < 2; i++)
                {
                    float x = GateAt.x + side * (halfGate + segW * (i + 0.5f) - 0.6f);
                    var w = PutH(Wall, parent, G(new Vector2(x, z), -0.4f), 180, segH, rep);
                    if (w && i == 0) segW = WorldBounds(w).size.x;
                }
                float tx = GateAt.x + side * (halfGate + segW * 2 + 2.5f);
                PutH(Drum, parent, G(new Vector2(tx, z), -0.4f), 180, side < 0 ? 24f : 31f, rep);
            }
        }

        /// <summary>北岸大台阶（程序几何：台阶要和角色控制器尺度一致，不交给 Tripo）：码头 +2 → 台地 +10，两侧挡墙</summary>
        static void GrandStairs(Transform parent)
        {
            var root = new GameObject("Grand Stairs (procedural)").transform;
            root.SetParent(parent, false);
            // 石色取洗过贴图的宫墙底色中位数（亮面 / 暗 30%），台阶和宫墙读成同一种石头；第三章的紫灰玄武岩纯色在宫前读成一整块深紫
            var mat = StoneTex();
            var cap = StoneMat(LevelKit.Ch3BasaltDeep(Dir, "StairStoneDeep"), new Color(0.31f, 0.29f, 0.28f));
            int steps = 20;
            float rise = (TerraceY - QuayY) / steps, run = (StairZ1 - StairZ0) / steps;
            for (int i = 0; i < steps; i++)
            {
                float y1 = QuayY + rise * (i + 1), z0 = StairZ0 + run * i;
                Box(root, $"Step {i}", new Vector3(StairX0, QuayY - 1.5f, z0), new Vector3(StairX1, y1, StairZ1 + 1), mat);
            }
            foreach (var (x0, x1) in new[] { (StairX0 - 2.2f, StairX0), (StairX1, StairX1 + 2.2f) })
                for (int i = 0; i < 4; i++)
                {
                    float z0 = StairZ0 - 1 + i * (StairZ1 - StairZ0 + 1) / 4f, z1 = z0 + (StairZ1 - StairZ0 + 1) / 4f;
                    float top = QuayY + (TerraceY - QuayY) * (i + 1) / 4f + 1.1f;
                    Box(root, "Side wall", new Vector3(x0, QuayY - 1.5f, z0), new Vector3(x1, top, z1), cap);
                }
        }

        static Material StoneMat(Material m, Color c)
        {
            m.SetColor("_BaseColor", c);
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            return m;
        }

        /// <summary>
        /// 程序拱桥（走得到，带网格碰撞）：a → b，n 孔半圆拱（拱脚贴熔岩面），平桥面宽 5 m、顶在 deckY，两侧 1 m 栏板，
        /// 桥墩位置的栏板上立方柱（子物体 Post_*，调用方在柱顶放栏墩灯）。桥面两端不封，直接接码头 / 石台 / 石阶
        /// </summary>
        static GameObject ProcBridge(Transform parent, string name, Vector2 a, Vector2 b, float deckY, int arches, LevelKit.Report rep)
        {
            const float W = 5f, pier = 1.6f, slab = 0.6f;
            var d = b - a;
            float L = d.magnitude;
            float span = (L - (arches + 1) * pier) / arches, rad = span / 2, spring = deckY - slab - rad - 0.3f;
            var V = new List<Vector3>();
            var T = new List<int>();
            float hz = W / 2, x = 0;
            var posts = new List<float>();
            for (int i = 0; i <= arches; i++)
            {
                BoxN(V, T, new Vector3(x, -2.5f, -hz), new Vector3(x + pier, deckY - slab, hz));
                posts.Add(x + pier / 2);
                x += pier;
                if (i == arches) break;
                float xc = x + rad, top = deckY - slab;
                const int S = 10;
                for (int k = 0; k < S; k++)
                {
                    float a0 = Mathf.PI * (1 - k / (float)S), a1 = Mathf.PI * (1 - (k + 1) / (float)S);
                    var p0 = new Vector2(xc + rad * Mathf.Cos(a0), spring + rad * Mathf.Sin(a0));
                    var p1 = new Vector2(xc + rad * Mathf.Cos(a1), spring + rad * Mathf.Sin(a1));
                    QuadN(V, T, new Vector3(p0.x, p0.y, hz), new Vector3(p1.x, p1.y, hz), new Vector3(p1.x, top, hz), new Vector3(p0.x, top, hz), Vector3.forward);
                    QuadN(V, T, new Vector3(p0.x, p0.y, -hz), new Vector3(p1.x, p1.y, -hz), new Vector3(p1.x, top, -hz), new Vector3(p0.x, top, -hz), Vector3.back);
                    var m = (p0 + p1) * 0.5f;
                    QuadN(V, T, new Vector3(p0.x, p0.y, -hz), new Vector3(p1.x, p1.y, -hz), new Vector3(p1.x, p1.y, hz), new Vector3(p0.x, p0.y, hz),
                          new Vector3(xc - m.x, spring - m.y, 0));
                }
                // 拱脚以下到熔岩底：两墩之间填实（拱脚在熔岩面下时，拱洞下面是熔岩，不留穿帮的空洞）
                if (spring > -2.5f) BoxN(V, T, new Vector3(x, -2.5f, -hz), new Vector3(x + span, Mathf.Min(spring, -0.2f), hz));
                x += span;
            }
            BoxN(V, T, new Vector3(-0.2f, deckY - slab, -hz - 0.2f), new Vector3(L + 0.2f, deckY, hz + 0.2f));
            BoxN(V, T, new Vector3(0, deckY, hz - 0.45f), new Vector3(L, deckY + 1f, hz + 0.1f));
            BoxN(V, T, new Vector3(0, deckY, -hz - 0.1f), new Vector3(L, deckY + 1f, -hz + 0.45f));
            foreach (float px in posts)
                foreach (float sz in new[] { hz - 0.2f, -hz + 0.2f })
                    BoxN(V, T, new Vector3(px - 0.55f, deckY, sz - 0.55f), new Vector3(px + 0.55f, deckY + 1.3f, sz + 0.55f));
            var mesh = BuildMesh(V, T, name);
            string path = $"{Dir}/Bridge_{name.Replace(' ', '_')}.asset";
            if (AssetDatabase.LoadAssetAtPath<Mesh>(path)) AssetDatabase.DeleteAsset(path);
            AssetDatabase.CreateAsset(mesh, path);
            var go = new GameObject($"{name} (procedural)");
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(At(a, 0), Quaternion.Euler(0, YawZ(d) - 90, 0));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = StoneTex();
            go.AddComponent<MeshCollider>().sharedMesh = mesh;
            go.isStatic = true;
            for (int i = 0; i < posts.Count; i++)
                foreach (float sz in new[] { hz - 0.2f, -hz + 0.2f })
                {
                    var t = new GameObject($"Post_{i}_{(sz > 0 ? "L" : "R")}").transform;
                    t.SetParent(go.transform, false);
                    t.localPosition = new Vector3(posts[i], deckY + 1.3f, sz);
                }
            rep.Line($"{name}：{L:F1} m、{arches} 孔（拱跨 {span:F1} m）、桥面 {deckY:F2}");
            return go;
        }

        /// <summary>沿 a → b 的长条台（宽 w、底 y0、顶 y1），石色同大台阶</summary>
        static GameObject OBox(Transform root, string name, Vector2 a, Vector2 b, float w, float y0, float y1)
        {
            var d = b - a;
            var c = (a + b) * 0.5f;
            return BoxGO(root, name, new Vector3(c.x, (y0 + y1) * 0.5f, c.y), new Vector3(w, y1 - y0, d.magnitude + w * 0.5f),
                         Quaternion.LookRotation(new Vector3(d.x, 0, d.y)), StoneTex());
        }

        static GameObject Box(Transform root, string name, Vector3 min, Vector3 max, Material m) =>
            BoxGO(root, name, (min + max) * 0.5f, max - min, Quaternion.identity, m);

        /// <summary>程序结构的石块贴图 / 远景岩石贴图（docs/art/zhurong-kit-31.md 第 11 节；按世界尺度平铺）</summary>
        const string StoneTexPath = Dir + "/Textures/T_ZR31_StoneBlocks.png", RockTexPath = Dir + "/Textures/T_ZR31_Rock.png";
        static Material TexMat(string name, string texPath, Color tint, Color fallback)
        {
            var m = LevelKit.Ch3Basalt(Dir, name);
            var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(texPath);
            m.SetTexture("_BaseMap", tex);
            m.SetColor("_BaseColor", tex ? tint : fallback);
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            return m;
        }
        /// <summary>码头、码头环、石台、石阶、大台阶、拱桥、渡槽的石块：手绘错缝砌，1 张 = 2.5 m</summary>
        static Material StoneTex() => TexMat("StoneBlocks", StoneTexPath, new Color(1f, 0.97f, 0.94f), new Color(0.39f, 0.365f, 0.345f));

        /// <summary>一块盒子网格（按面朝向展世界尺度 UV，盒碰撞）：程序结构都用它，不用拉伸的 Cube（拉伸会把贴图扯花）</summary>
        static GameObject BoxGO(Transform parent, string name, Vector3 center, Vector3 size, Quaternion rot, Material mat, float tile = 2.5f)
        {
            var V = new List<Vector3>();
            var T = new List<int>();
            BoxN(V, T, -size * 0.5f, size * 0.5f);
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(center, rot);
            go.AddComponent<MeshFilter>().sharedMesh = BuildMesh(V, T, name, tile);
            go.AddComponent<MeshRenderer>().sharedMaterial = mat;
            go.AddComponent<BoxCollider>().size = size;
            go.isStatic = true;
            return go;
        }

        /// <summary>
        /// 概念图的冷暖分法，只改 ZR31（第三章主题 ShowcaseTheme.Inferno 不动——3-x 关卡为了战斗可读性刻意用冷的淡紫白主光）：
        ///   主光：逆光——宫门 / 祝融像背后贴地平线的暖光（顺光的琥珀色主光把地形、熔岩壳照成红褐，构成自检报主色不够安静；逆光只给轮廓和顶面）。固有色已经洗成暖灰石（texture_clean.py），暖光照上去是概念图里那种米金色受光面，紫色只留在环境光和暗部；
        ///   雾：70 → 250 m、淡紫（接近天色），100 m 外的岩峰一层层退进紫雾（概念图的空气透视），宫门 / 祝融像在 120–150 m 还保留六七成；
        ///   天：天顶灰紫、地平线一窄条橙色辉光（概念图宫门后、峡口里那圈火光）；天和雾都压低饱和——composition.md 的主色要安静（低饱和 ≥ 45%）。
        /// </summary>
        static void ConceptLook(LevelKit.Report rep)
        {
            if (RenderSettings.sun)
            {
                // 逆光（用户 11-08：「光影、雾气对氛围的塑造非常重要」）：主光从宫门 / 祝融像背后、贴着地平线（仰角 10°）照过来——
                // 天上的日晕正好落在像后，像、宫门、鼓楼压成剪影带一圈暖轮廓；朝镜头的面落进紫色环境光，靠灯和熔岩补光点暖（概念图就是这样）
                RenderSettings.sun.color = new Color(1f, 0.74f, 0.5f);
                RenderSettings.sun.intensity = 1.6f;
                RenderSettings.sun.transform.rotation = Quaternion.Euler(SunPitch, SunYaw, 0);
            }
            // 背光面不能黑：环境光托高一档，地面反弹偏暖（熔湖在下面）
            RenderSettings.ambientSkyColor = new Color(0.24f, 0.2f, 0.38f);
            RenderSettings.ambientEquatorColor = new Color(0.32f, 0.24f, 0.36f);
            RenderSettings.ambientGroundColor = new Color(0.38f, 0.2f, 0.12f);
            RenderSettings.fogColor = new Color(0.3f, 0.24f, 0.36f);
            RenderSettings.fogStartDistance = 70;
            RenderSettings.fogEndDistance = 250;
            if (RenderSettings.skybox is { } sky && sky.shader && sky.shader.name == "Spiritfire/SkyGradient")
            {
                sky.SetColor("_TopColor", new Color(0.16f, 0.14f, 0.26f));
                sky.SetColor("_HorizonColor", new Color(0.72f, 0.36f, 0.2f));
                sky.SetColor("_BottomColor", new Color(0.12f, 0.08f, 0.14f));
                sky.SetFloat("_HorizonSharpness", 14f);
                sky.SetFloat("_HorizonGlow", 0.9f);
                // 像后的日晕：小日面（大半被像挡住）+ 一大团暖光晕，Bloom 再晕开一圈——全画面最亮的地方在主焦点背后
                sky.SetColor("_SunColor", new Color(0.95f, 0.5f, 0.24f));
                sky.SetFloat("_SunSize", 0.0015f);   // 日面半径约 3°（0.02 是 11°，成了一个月亮大的圆盘）
                sky.SetFloat("_SunHalo", 1.0f);
                EditorUtility.SetDirty(sky);
                AssetDatabase.SaveAssetIfDirty(sky);
            }
            else rep.Warn("天空不是 Spiritfire/SkyGradient：概念图的地平线辉光没加上");
            // 熔湖反光的暖补光：从镜头一侧、自下往上（仰角 −12°）打的方向光，不投影——朝镜头的立面和挑檐底被照暖（概念图里关楼、鼎墩正面的金色），
            // 顶面照不到，逆光的轮廓不受影响
            var fill = new GameObject("Lava Bounce Fill").AddComponent<Light>();
            fill.type = LightType.Directional;
            fill.color = new Color(1f, 0.64f, 0.44f);
            fill.intensity = 0.45f;
            fill.shadows = LightShadows.None;
            fill.transform.rotation = Quaternion.Euler(-12f, ConceptYaw, 0);
        }

        // 主光方向：从主机位看像在方位 ≈ +8°（世界北偏东），光从那边、仰角 10° 照向镜头
        const float SunPitch = 10f, SunYaw = 188f;

        /// <summary>
        /// 低雾带和火星（参考图的手法：贴地 / 贴水的雾把前、中、远景切开，小点缀让画面活）。用 Fx 预设（Resources/Fx/Presets）的粒子系统，
        /// 改成场景里常驻的世界空间发射器；审核截图会把粒子模拟 14 s，所以截得到。运行时由 EnvFxHost 另外加跟镜头的氛围粒子，这里只放定点的雾和火星。
        /// </summary>
        static void Atmosphere(Transform parent, LevelKit.Report rep)
        {
            var root = new GameObject("Atmosphere").transform;
            root.SetParent(parent, false);
            var mist = new Color(0.66f, 0.56f, 0.64f, 0.55f);
            var mistFar = new Color(0.6f, 0.54f, 0.66f, 0.7f);
            int n = 0;
            // 湖面：贴着熔岩的一层淡雾（2 m 高），整片湖读成「隔着热气」
            n += Emitter(root, "EnvMist", "lake", new Vector3(CraterC.x, 1.2f, CraterC.y - 6), 0, new Vector3(120, 130, 2), 140, 22, (10, 20), (0.05f, 0.2f), -0.01f, mist) ? 1 : 0;
            // 宫前台地脚：把湖心税关（中景）和宫门（远景）切开
            n += Emitter(root, "EnvMist", "terrace foot", new Vector3(8, 3.5f, 33), 0, new Vector3(140, 8, 3), 70, 20, (9, 16), (0.05f, 0.15f), -0.008f, mist) ? 1 : 0;
            // 峡口：雾顺着峡谷往外涌，渡槽半隐在雾里
            var gorge = GorgeAt + GorgeDir * 30;
            n += Emitter(root, "EnvMist", "gorge", new Vector3(gorge.x, 6, gorge.y), YawZ(GorgeDir), new Vector3(22, 70, 6), 60, 24, (12, 22), (0.05f, 0.2f), -0.01f, mistFar) ? 1 : 0;
            // 火口崖脚三面：远处的崖底泡在雾里，崖身才像退到后面
            n += Emitter(root, "EnvMist", "west foot", new Vector3(-62, 5, 20), 0, new Vector3(16, 120, 6), 60, 24, (14, 24), (0.05f, 0.2f), -0.01f, mistFar) ? 1 : 0;
            n += Emitter(root, "EnvMist", "east foot", new Vector3(70, 5, 20), 0, new Vector3(16, 120, 6), 60, 24, (14, 24), (0.05f, 0.2f), -0.01f, mistFar) ? 1 : 0;
            n += Emitter(root, "EnvMist", "north foot", new Vector3(10, 30, 104), 0, new Vector3(140, 14, 8), 60, 24, (14, 26), (0.05f, 0.2f), -0.01f, mistFar) ? 1 : 0;
            // 火星：从近、中景的熔岩上慢慢升起（远处一颗几厘米的火星看不见，只铺镜头前 70 m）
            n += Emitter(root, "EnvEmber", "embers", new Vector3(-4, 0.6f, -18), 0, new Vector3(70, 60, 1), 320, 6, (0.2f, 0.4f), (0.4f, 1.2f), 0f, new Color(1f, 0.5f, 0.18f)) ? 1 : 0;
            rep.Line($"氛围：{n} 个定点发射器（湖面 / 台地脚 / 峡口 / 崖脚三面低雾 + 火星）");
        }

        /// <summary>从 Fx 预设复制一个常驻发射器：盒形区域（宽 × 长 × 高，长沿 yaw 方向）里往上发，预热好</summary>
        static bool Emitter(Transform parent, string preset, string name, Vector3 center, float yaw, Vector3 box, int max, float life,
                            (float, float) size, (float, float) speed, float gravity, Color color)
        {
            var src = Resources.Load<GameObject>($"Fx/Presets/{preset}");
            if (!src) return false;
            var go = Object.Instantiate(src, parent);
            go.name = $"Atmosphere · {name}";
            go.transform.SetPositionAndRotation(center, Quaternion.Euler(0, yaw, 0));
            go.transform.localScale = Vector3.one;
            var ps = go.GetComponent<ParticleSystem>();
            if (!ps) { Object.DestroyImmediate(go); return false; }
            var main = ps.main;
            main.loop = true;
            main.prewarm = true;
            main.playOnAwake = true;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.duration = Mathf.Max(5, life);
            main.maxParticles = max;
            main.startLifetime = new ParticleSystem.MinMaxCurve(life * 0.8f, life * 1.2f);
            main.startSize = new ParticleSystem.MinMaxCurve(size.Item1, size.Item2);
            main.startSpeed = new ParticleSystem.MinMaxCurve(speed.Item1, speed.Item2);
            if (gravity != 0) main.gravityModifier = gravity;
            if (color != Color.white) main.startColor = color;
            var em = ps.emission;
            em.enabled = true;
            em.rateOverTime = max / life;
            var sh = ps.shape;
            sh.enabled = true;
            sh.shapeType = ParticleSystemShapeType.Box;
            sh.rotation = new Vector3(-90, 0, 0);   // 盒子的 +Z（发射方向）朝上；局部 x → 世界宽，局部 y → 世界长（沿 yaw），局部 z → 世界高
            sh.position = Vector3.zero;
            sh.scale = box;
            return true;
        }

        static void PointLight(Transform parent, string name, Vector3 at, Color c, float range, float intensity)
        {
            var go = new GameObject($"Light · {name}");
            go.transform.SetParent(parent, false);
            go.transform.position = at;
            var l = go.AddComponent<Light>();
            l.type = LightType.Point;
            l.color = c;
            l.range = range;
            l.intensity = intensity;
            l.shadows = LightShadows.None;
        }

        /// <summary>巨链（SM_Prop_InfernoChainLink）：a → b 一条下垂的链，纯装饰、拆掉碰撞。返回链环数（同 Level_3_1.Chain）</summary>
        static int Chain(Transform parent, string name, Vector3 a, Vector3 b, float sag, float scale)
        {
            if (!ShowcaseSceneBuilder.Prefab(ChainLinkId)) return 0;
            var root = new GameObject($"Chain · {name}").transform;
            root.SetParent(parent, false);
            root.gameObject.isStatic = true;
            Vector3 P(float u) => Vector3.Lerp(a, b, u) - Vector3.up * (sag * 4 * u * (1 - u));
            const int samples = 240;
            var pts = new Vector3[samples + 1];
            var cum = new float[samples + 1];
            for (int i = 0; i <= samples; i++)
            {
                pts[i] = P(i / (float)samples);
                if (i > 0) cum[i] = cum[i - 1] + Vector3.Distance(pts[i - 1], pts[i]);
            }
            float pitch = 0.68f * scale, half = 0.495f * scale;
            int n = 0, seg = 0;
            for (float sd = half; sd < cum[samples] - half * 0.5f; sd += pitch, n++)
            {
                while (seg + 1 < samples && cum[seg + 1] < sd) seg++;
                float l = cum[seg + 1] - cum[seg];
                var c = Vector3.Lerp(pts[seg], pts[seg + 1], l > 1e-5f ? (sd - cum[seg]) / l : 0);
                var tan = (pts[seg + 1] - pts[seg]).normalized;
                var side = Vector3.Cross(tan, Vector3.up);
                if (side.sqrMagnitude < 1e-4f) side = Vector3.right;
                var fwd = Vector3.Cross(side.normalized, tan);
                var rot = Quaternion.LookRotation(fwd, tan) * Quaternion.AngleAxis((n & 1) * 90f, Vector3.up);
                var link = ShowcaseSceneBuilder.Place(ChainLinkId, root, c - tan * half, 0, scale);
                if (!link) break;
                link.transform.rotation = rot;
                PrefabUtility.UnpackPrefabInstance(link, PrefabUnpackMode.Completely, InteractionMode.AutomatedAction);
                foreach (var col in link.GetComponentsInChildren<Collider>(true)) Object.DestroyImmediate(col);
                foreach (var r in link.GetComponentsInChildren<Renderer>(true)) r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                link.isStatic = true;
            }
            return n;
        }

        // ───────────── 套件总览 ─────────────

        const float LineupX = 300;
        static float KitSplit = 400, KitEnd = 500;

        /// <summary>远处一块平台上按 大 → 中 → 小 一字排开，原始比例（缩放 1），截 Kit 总览</summary>
        static void Lineup(LevelKit.Report rep)
        {
            var root = new GameObject("Kit Lineup").transform;
            Box(root, "Lineup floor", new Vector3(LineupX - 20, -1, -40), new Vector3(LineupX + 300, 0, 40), LevelKit.Ch3BasaltDeep(Dir));
            float x = LineupX;
            foreach (var id in new[] { Statue, Gate, Ferry, Fort, Pier, Spire, Ding, Drum, Wall, Bridge, Landing, Boulders, Lantern, Brazier })
            {
                if (!ShowcaseSceneBuilder.Prefab(id)) { rep.Warn($"总览缺 {id}"); continue; }
                var go = ShowcaseSceneBuilder.Place(id, root, new Vector3(x, 0, 0), 180, 1);
                var b = WorldBounds(go);
                go.transform.position += new Vector3(x - b.min.x, 0, 0);
                b = WorldBounds(go);
                rep.Line($"{id}：{b.size.x:F1} × {b.size.y:F1} × {b.size.z:F1} m");
                x = b.max.x + 3;
                if (id == Spire) KitSplit = x - 1.5f;
                KitEnd = x;
            }
        }
    }
}
