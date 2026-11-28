using System.Collections.Generic;
using System.Linq;
using Spiritfire.Game;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Spiritfire.Art.Editor.Levels
{
    /// <summary>
    /// 3-3 首领场「火神殿」（2026-11-08，docs/art/fire-temple-33.md；概念图 art/reviews/ch3-fire-temple/fire-temple-v2-1.webp）。
    /// 旧神范台（岩塔圆环 + 熔岩柱）换成：殿前广场（领主战，玩法契约不动：首领矩形、十字浅渠 + 熔池漫溢、熔铁闸、入场区）
    /// → 北边 10 m 高台（三层收分的石壁）+ 中央丹陛大阶（中间一道熔槽：熔铜从火门下的兽首口流出、五级熔池跌到广场的南北渠）
    /// → 台上火神殿（Tripo）+ 火门里的空王座与两条铜龙（Tripo），右前一根斜靠殿檐的断柱（不对称破口）。魔将在高台前沿登场，跃下广场开打。
    /// 射击场景件按掩体高度分级，远远看轮廓就认得出：
    ///   全掩体（≥ 2.6 m，圆形铜器 / 横卧铜柱）：楚式升鼎（3-1 套件复用）、横卧断柱；
    ///   半掩体（1.1 m，石栏 + 铜压顶）：广场四周的石栏、象限里的短栏、鼓台和高台边的女墙；
    ///   可翻越（0.7 m，素面浅色拜石）；不可通行：熔渠、高台石壁。
    ///   高点：广场西北 / 东北两座鼓台（+3.5 m，坡道上），高台前沿（+10 m，大阶上）。
    /// </summary>
    public static partial class Level_3_3
    {
        // ───────────── 火神殿：布局 ─────────────
        const string HallId = "SM_Tripo_ZhurongHall", ThroneId = "SM_Tripo_ZhurongThrone", FallenColumnId = "SM_Tripo_ZhurongFallenColumn",
            CenserId = "SM_Tripo_ZhurongDing", TempleBrazierId = "SM_Tripo_ZhurongBrazier", RubbleId = "SM_Tripo_ZhurongBoulders";
        /// <summary>这一版新做的三件（缺了算不合格）；升鼎 / 火盆 / 岩堆是 3-1 套件复用（缺了只提示）</summary>
        static readonly string[] TempleNewKit = { HallId, ThroneId, FallenColumnId };
        static readonly string[] TempleReuseKit = { CenserId, TempleBrazierId, RubbleId };

        /// <summary>高台台面高；高台矩形（地形可走区，见 Zones「火神殿台」）</summary>
        const float TempleTop = 10f, TerraceX0 = 110f, TerraceX1 = 194f, TerraceZ0 = 200f, TerraceZ1 = 252f;
        /// <summary>殿身：底面中心、目标高（台面到正脊）；缺件白盒的尺寸</summary>
        static readonly Vector2 HallAt = new(152, 234);
        const float HallHeight = 28f;
        static readonly Vector3 HallBox = new(66, 28, 32), ThroneBox = new(12.5f, 7.5f, 7.3f);
        /// <summary>丹陛大阶：x 140–164、z 186 → 200（40 级，每级 0.25 × 0.35），两侧 4 m 垂带，中间 3 m 熔槽（两侧 0.6 m 路缘）</summary>
        const float StairX0 = 140f, StairX1 = 164f, StairZ0 = 186f, StairZ1 = 200f, CheekW = 4f, ChuteHalf = 1.5f, CurbW = 0.6f;
        const int StairSteps = 40, ChutePools = 5;
        /// <summary>掩体分级的高度（composition.md 第 6 节第 2 条）：半掩体 1.1（眼高 1.62 越过栏顶开枪），可翻越 0.7，全掩体 ≥ 2.6</summary>
        const float HalfCoverH = 1.1f, VaultH = 0.7f, FullCoverMin = 2.6f;
        /// <summary>火门中心（构建时按殿身实测；领主登场镜头、地标视线、截图看它）</summary>
        static Vector3 templeGate = new(152, TempleTop + 7f, 219f);
        static float templeFront = 218f;
        static Vector3 TempleRoof => new(152, TempleTop + HallHeight * 0.8f, HallAt.y - 4f);

        static float ChutePoolLava(int k) => TempleTop / ChutePools * k - 0.25f;

        // ───────────── 火神殿：构建 ─────────────

        sealed class Temple
        {
            public GameObject root, hall, throne;
            public readonly List<LavaVolume> chute = new();
            public readonly List<Renderer> molten = new();
            public int steps;
        }

        /// <summary>高台、大阶 + 熔槽、殿身、王座、火门（火幕 + 火焰 + 光）、断柱、高台女墙、火盆、引导灯、侧面熔瀑、氛围；返回带 FireGodThrone 的根</summary>
        static Temple BuildFireTemple(LevelKit.TerrainSet set, Transform arch, Transform props)
        {
            var t = new Temple();
            var root = new GameObject("FireTemple · 火神殿").transform;
            root.SetParent(arch, false);
            t.root = root.gameObject;
            var controller = root.gameObject.AddComponent<FireGodThrone>();
            // 石色取 ZR31 大台阶 / 宫墙洗过的底色（暖灰石），两档交替砌块；半掩体压一道铜顶（视觉标签）
            var stone = TempleStone("TempleStone");
            var stoneAlt = TempleStone("TempleStoneAlt");
            var stoneDeep = TempleStone("TempleStoneDeep");
            var bronze = TempleBronze();

            BuildTerraceFacade(root, stone, stoneAlt);
            Paving(root, "高台铺石", TempleTop, new[] { new Rect(TerraceX0, TerraceZ0 + 0.9f, TerraceX1 - TerraceX0, TerraceZ1 - TerraceZ0 - 1.4f) });
            BuildGrandStair(t, root, stone, stoneDeep);
            BuildTerraceParapets(root, stone, bronze);

            // 殿身 + 火门里的王座：王座的深度按门洞实测（门洞太浅就摆在门前的台面上）
            t.hall = PutTempleH(HallId, root, new Vector3(HallAt.x, TempleTop - 0.05f, HallAt.y), 180, HallHeight, HallBox, "火神殿");
            var hb = TempleBounds(t.hall);
            float front = hb.size.z > 1 ? hb.min.z : HallAt.y - HallBox.z * 0.5f;
            float floor = FloorBelow(new Vector2(152, front + 3f), TempleTop + 4f, TempleTop);
            float recess = RecessDepth(new Vector3(152, floor + 3f, front - 2f), 14f) - 2f;
            float throneZ = recess >= ThroneBox.z + 1f ? front + ThroneBox.z * 0.5f + 0.6f : front - ThroneBox.z * 0.5f - 1.5f;
            t.throne = PutTempleH(ThroneId, root, new Vector3(152, recess >= ThroneBox.z + 1f ? floor : TempleTop, throneZ), 180, ThroneBox.y, ThroneBox, "火神王座");
            templeGate = new Vector3(152, floor + 4.5f, front + 0.5f);
            templeFront = front;
            Debug.Log($"[Level] 3-3 火神殿：殿身 {hb.size.x:F1} × {hb.size.y:F1} × {hb.size.z:F1} m，前檐 z {front:F1}，殿内地面 {floor:F2}，门洞深 {recess:F1} m，王座 z {throneZ:F1}");

            // 火门：王座背后一面往上涌的熔火幕 + 门口一排火焰（Fx 预设，世界空间常驻）+ 门前 / 门内两盏火光
            float curtainZ = recess >= ThroneBox.z + 1f ? front + Mathf.Min(recess, ThroneBox.z + 3f) : front + 0.8f;
            var curtain = NewMeshObject("火门 · 熔火幕", root, CurtainMesh(10.5f, 8.8f), FireCurtainMat(), $"{Dir}/Throne/Mesh_TempleFireCurtain.asset");
            curtain.transform.SetPositionAndRotation(new Vector3(152, floor - 0.2f, curtainZ), Quaternion.identity);
            curtain.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            t.molten.Add(curtain.GetComponent<MeshRenderer>());
            TempleEmitter(root, "Blaze", "火门 · 火焰", new Vector3(152, floor + 0.3f, curtainZ - 1.2f), 0, new Vector3(9.5f, 1.2f, 0.5f), 90, 1.4f, (1.6f, 3.2f), (1.2f, 2.6f), -0.15f, new Color(1f, 0.55f, 0.2f));
            TempleEmitter(root, "EnvEmber", "火门 · 火星", new Vector3(152, floor + 1f, curtainZ - 2f), 0, new Vector3(9f, 3f, 2f), 120, 4f, (0.12f, 0.25f), (0.8f, 1.6f), -0.05f, new Color(1f, 0.5f, 0.18f));
            var gateLight = LightAt(root, "火门 · 门前火光", new Vector3(152, floor + 4f, front - 3f), 14f, 36f);
            LightAt(root, "火门 · 门内火光", new Vector3(152, floor + 3f, curtainZ - 1.5f), 10f, 16f);
            LightAt(root, "火门 · 殿檐逆光", new Vector3(152, TempleTop + HallHeight + 4f, front + 10f), 8f, 46f);

            // 斜靠殿檐的断柱（概念图右前的破口）+ 柱脚碎石；广场上的横卧断柱在 BuildArenaProps
            var lean = PutTempleH(FallenColumnId, root, new Vector3(171, TempleTop - 0.4f, front - 5.6f), 0, 12.5f, new Vector3(2.8f, 12.5f, 2.8f), "斜靠断柱");
            if (lean)
            {
                lean.transform.rotation = Quaternion.Euler(27f, -18f, 0f);
                foreach (var tr in lean.GetComponentsInChildren<Transform>(true)) tr.gameObject.isStatic = true;
            }
            PutTempleH(RubbleId, root, new Vector3(173.5f, TempleTop - 0.3f, front - 7f), 40, 2.2f, new Vector3(4.4f, 2.2f, 3.3f), "断柱碎石");

            // 高台：门前两只火盆（夹着出口）、大阶上下四角的青金引导灯（交战区内压暗一档）
            foreach (float x in new[] { 141.5f, 162.5f })
            {
                PutTempleH(TempleBrazierId, props, new Vector3(x, TempleTop, front - 4f), 180, 1.5f, new Vector3(2.1f, 1.4f, 2.1f), "火门火盆");
                AddLocalLight(props, "火门火盆光", new Vector3(x, TempleTop + 2.4f, front - 4f), LevelKit.InfernoPalette.FireLight, 2.2f, 10f);
            }
            var lamps = new GameObject("Guide Lamps · 丹陛").transform;
            lamps.SetParent(props, false);
            var lampSpots = new List<(Vector3, float)>
            {
                (new Vector3(StairX0 - CheekW * 0.5f, 0f, StairZ0 - 1.2f), 180f), (new Vector3(StairX1 + CheekW * 0.5f, 0f, StairZ0 - 1.2f), 180f),
                (new Vector3(StairX0 - CheekW * 0.5f, TempleTop, StairZ1 + 1.4f), 180f), (new Vector3(StairX1 + CheekW * 0.5f, TempleTop, StairZ1 + 1.4f), 180f),
            };
            foreach (var lamp in LevelKit.GuideLamps(Dir, lamps, lampSpots)) LevelKit.DimGuideLamp(Dir, lamp);

            BuildTempleFalls(root);

            // 氛围：殿顶上空的烟、熔槽脚下的火星；熔岩轰鸣挂在火门
            var air = root.gameObject.AddComponent<FireGodAtmosphere>();
            air.smokeAt = new Vector3(152, TempleTop + HallHeight + 8f, HallAt.y + 2f);
            air.embersAt = new Vector3(152, 0f, StairZ0 - 2f);
            air.emberRate = 6f;
            var rumble = new GameObject("火神殿 · 熔岩轰鸣").AddComponent<AudioSource>();
            rumble.transform.SetParent(root, false);
            rumble.transform.position = templeGate;
            rumble.clip = Resources.Load<AudioClip>("Audio/Music/amb_inferno");
            rumble.loop = true;
            rumble.playOnAwake = true;
            rumble.volume = 0.32f;
            rumble.spatialBlend = 0.85f;
            rumble.rolloffMode = AudioRolloffMode.Logarithmic;
            rumble.minDistance = 9f;
            rumble.maxDistance = 85f;

            // 运行时联动（FireGodThrone）：领主漫溢时熔槽和火幕更亮、更翻滚；大阶脚的熔岩光跟着涨
            var footLight = LightAt(root, "火神殿 · 熔槽落点光", new Vector3(152, 2f, StairZ0 - 1f), 8f, 30f);
            controller.fallRenderers = t.molten.ToArray();
            controller.fallLight = footLight;
            controller.ringLight = null;
            _ = gateLight;
            BuildFireGodGrade(root);
            return t;
        }

        /// <summary>
        /// 高台正面石壁（中式台基：须弥座式的底座 + 直墙 + 压顶，大块砌石）。第一版三层收分读成了阶梯金字塔，改成直墙；
        /// 墙面 10 m 直上直下（二段跳 2.68 m 上不去），底座外凸 0.7 m、高 1.2 m，压顶外挑 0.35 m。大阶和垂带那一段留空
        /// </summary>
        static void BuildTerraceFacade(Transform root, Material a, Material b)
        {
            var parent = new GameObject("Terrace Facade · 高台石壁").transform;
            parent.SetParent(root, false);
            float face = TerraceZ0 - 3.2f;
            foreach (var (x0, x1) in new[] { (TerraceX0 - 0.5f, StairX0 - CheekW), (StairX1 + CheekW, TerraceX1 + 0.5f) })
            {
                TempleBox(parent, "台基底座", new Vector3(x0, -1.5f, face - 0.7f), new Vector3(x1, 1.2f, TerraceZ0 + 0.8f), b);
                TempleBox(parent, "台基墙身", new Vector3(x0, 1.2f, face), new Vector3(x1, TempleTop - 0.45f, TerraceZ0 + 0.8f), a);
                TempleBox(parent, "台基压顶", new Vector3(x0, TempleTop - 0.45f, face - 0.35f), new Vector3(x1, TempleTop + 0.02f, TerraceZ0 + 0.8f), b);
            }
        }

        /// <summary>
        /// 丹陛大阶（一张网格 + 网格碰撞：40 级踏步、两侧垂带、熔槽路缘、熔槽底）+ 熔槽五级熔池（静止熔岩判定）+ 级间小熔瀑 + 台沿兽首熔流口。
        /// 熔槽底按熔池分五段压平（每段 8 级、落 2 m），池面比两侧踏步低一截，路缘挡着走不进去；跳进去就是熔岩
        /// </summary>
        static void BuildGrandStair(Temple t, Transform root, Material stone, Material deep)
        {
            var parent = new GameObject("Grand Stair · 丹陛大阶").transform;
            parent.SetParent(root, false);
            float rise = TempleTop / StairSteps, run = (StairZ1 - StairZ0) / StairSteps;
            float cx = (StairX0 + StairX1) * 0.5f, c0 = cx - ChuteHalf, c1 = cx + ChuteHalf;
            var V = new List<Vector3>();
            var U = new List<Vector2>();
            var T = new List<int>();
            var VD = new List<Vector3>();
            var UD = new List<Vector2>();
            var TD = new List<int>();
            for (int i = 0; i < StairSteps; i++)
            {
                float y = rise * (i + 1), z0 = StairZ0 + run * i, z1 = i == StairSteps - 1 ? StairZ1 + 0.8f : z0 + run;
                BoxN(V, U, T, new Vector3(StairX0, -1.5f, z0), new Vector3(c0 - CurbW, y, z1));
                BoxN(V, U, T, new Vector3(c1 + CurbW, -1.5f, z0), new Vector3(StairX1, y, z1));
                BoxN(VD, UD, TD, new Vector3(c0 - CurbW, -1.5f, z0), new Vector3(c0, y + 0.8f, z1));
                BoxN(VD, UD, TD, new Vector3(c1, -1.5f, z0), new Vector3(c1 + CurbW, y + 0.8f, z1));
                t.steps++;
            }
            // 垂带：两侧各一条斜顶的厚石（顶面比踏步口连线高 0.9 m，脚下一截平头），中式大阶的样子
            foreach (var (x0, x1) in new[] { (StairX0 - CheekW, StairX0), (StairX1, StairX1 + CheekW) })
                WedgeN(VD, UD, TD, x0, x1, StairZ0 - 0.8f, StairZ1 + 0.8f, -1.5f, 0.9f, TempleTop + 0.9f);
            // 熔槽底：五段压平（池面下 0.6 m）
            float poolLen = (StairZ1 - StairZ0) / ChutePools;
            for (int k = 0; k < ChutePools; k++)
            {
                float z0 = StairZ0 + poolLen * k - (k == 0 ? 1f : 0f), z1 = StairZ0 + poolLen * (k + 1);
                BoxN(VD, UD, TD, new Vector3(c0, -1.5f, z0), new Vector3(c1, ChutePoolLava(k) - 0.6f, z1));
            }
            StairObject(parent, "丹陛踏步", V, U, T, stone, "Mesh_TempleStairSteps");
            StairObject(parent, "丹陛垂带 / 路缘 / 熔槽底", VD, UD, TD, deep, "Mesh_TempleStairCheeks");

            // 熔池（静止熔岩，往南流）
            var lavaRoot = new GameObject("丹陛熔槽 · 熔池").transform;
            lavaRoot.SetParent(parent, false);
            var crust = ChuteCrust();
            for (int k = 0; k < ChutePools; k++)
            {
                float z0 = StairZ0 + poolLen * k - (k == 0 ? 1f : 0f), z1 = StairZ0 + poolLen * (k + 1);
                var v = LevelKit.PlaceLava(Dir, new LevelKit.LavaSpec
                {
                    name = $"丹陛熔槽 {k + 1}", center = new Vector3(cx, ChutePoolLava(k), (z0 + z1) * 0.5f), shape = LavaShape.Box,
                    size = new Vector2(ChuteHalf * 2f, z1 - z0), depth = 0.6f, depthShore = false, flow = new Vector2(0, -0.5f),
                }, lavaRoot);
                if (v.surface && crust) v.surface.sharedMaterial = crust;
                t.chute.Add(v);
                foreach (var r in v.GetComponentsInChildren<Renderer>()) t.molten.Add(r);
            }
            // 级间小熔瀑（上一池 → 下一池落 2 m）+ 台沿兽首口 → 第五池
            var fallMat = TempleFallMat();
            for (int k = 0; k < ChutePools; k++)
            {
                float lipZ = StairZ0 + poolLen * (k + 1);
                float top = k == ChutePools - 1 ? TempleTop - 0.35f : ChutePoolLava(k + 1);
                var go = NewMeshObject($"丹陛熔瀑 {k + 1}", lavaRoot, CascadeMesh(0.7f, top - ChutePoolLava(k), ChuteHalf - 0.1f), fallMat,
                    $"{Dir}/Lava/Mesh_TempleChuteFall_{k + 1}.asset");
                go.transform.SetPositionAndRotation(new Vector3(cx, top, lipZ), Quaternion.LookRotation(Vector3.back));
                go.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                t.molten.Add(go.GetComponent<MeshRenderer>());
            }
            TempleBox(parent, "兽首熔流口", new Vector3(c0 - 0.9f, TempleTop - 1.8f, StairZ1 - 0.3f), new Vector3(c1 + 0.9f, TempleTop - 0.05f, StairZ1 + 1.2f), TempleBronze());
        }

        /// <summary>高台前沿的女墙（半掩体：站在台上往广场打；大阶口留空）</summary>
        static void BuildTerraceParapets(Transform root, Material stone, Material cap)
        {
            var parent = new GameObject("Terrace Parapets · 高台女墙").transform;
            parent.SetParent(root, false);
            foreach (var (x0, x1) in new[] { (TerraceX0 + 1f, StairX0 - CheekW), (StairX1 + CheekW, TerraceX1 - 1f) })
                HalfCover(parent, "高台女墙", new Vector3(x0, TempleTop, TerraceZ0 + 0.1f), new Vector3(x1, TempleTop, TerraceZ0 + 0.9f), stone, cap);
        }

        /// <summary>
        /// 侧面熔瀑（概念图两侧的熔瀑，只有画面）：西侧从火山口壁顶泻进主渠渠头（炉闸背后），东侧从东壁泻下、落进壁脚的岩缝里
        /// </summary>
        static void BuildTempleFalls(Transform root)
        {
            var parent = new GameObject("Temple Falls · 侧面熔瀑").transform;
            parent.SetParent(root, false);
            var mat = TempleFallMat();
            foreach (var (name, at, dir, run, drop, half) in new[]
                     {
                         ("西壁熔瀑", new Vector3(100f, 22f, 226f), new Vector2(0, -1), 7f, 23f, 3.2f),
                         ("东壁熔瀑", new Vector3(207f, 20f, 214f), new Vector2(-1, 0), 6f, 21f, 2.6f),
                     })
            {
                var go = NewMeshObject(name, parent, CascadeMesh(run, drop, half), mat, $"{Dir}/Lava/Mesh_Temple_{(dir.x < 0 ? "East" : "West")}Fall.asset");
                go.transform.SetPositionAndRotation(at, Quaternion.LookRotation(new Vector3(dir.x, 0, dir.y)));
                go.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                LightAt(parent, $"{name} · 光", at + new Vector3(dir.x, 0, dir.y) * (run + 2f) + Vector3.down * (drop * 0.6f), 6f, 30f);
            }
        }

        // ───────────── 射击场景件（掩体分级）─────────────

        /// <summary>半掩体：a → b 一道 1.1 m 石栏（栏身石色 + 0.15 m 铜压顶，远看一条亮边 = 半掩体），厚 0.8 m；a / b 是底面两端（取 x、z 的包围盒）</summary>
        static void HalfCover(Transform parent, string name, Vector3 a, Vector3 b, Material stone, Material cap)
        {
            var min = new Vector3(Mathf.Min(a.x, b.x), a.y, Mathf.Min(a.z, b.z));
            var max = new Vector3(Mathf.Max(a.x, b.x), a.y, Mathf.Max(a.z, b.z));
            if (max.x - min.x < 0.8f) { min.x -= 0.4f; max.x += 0.4f; }
            if (max.z - min.z < 0.8f) { min.z -= 0.4f; max.z += 0.4f; }
            TempleBox(parent, $"{name} · 栏身", new Vector3(min.x, a.y - 0.4f, min.z), new Vector3(max.x, a.y + HalfCoverH - 0.15f, max.z), stone);
            TempleBox(parent, $"{name} · 铜压顶", new Vector3(min.x - 0.06f, a.y + HalfCoverH - 0.15f, min.z - 0.06f), new Vector3(max.x + 0.06f, a.y + HalfCoverH, max.z + 0.06f), cap);
        }

        /// <summary>可翻越的素面拜石（0.7 m，浅色无铜顶）</summary>
        static void VaultBlock(Transform parent, LevelKit.TerrainSet set, Vector2 at, float yaw, Material m)
        {
            var go = LevelKit.Box("拜石（可翻越）", parent, set.OnGround(at.x, at.y), new Vector3(2.4f, VaultH, 1.4f), yaw, m, 0.3f);
            go.isStatic = true;
        }

        /// <summary>横卧断柱（全掩体）：竖着建模的断柱件放倒（局部 +Y → 水平），按柱身直径定缩放，底面贴地</summary>
        static GameObject LyingColumn(Transform parent, LevelKit.TerrainSet set, Vector2 at, float yaw, float diameter, string what)
        {
            var basePos = set.OnGround(at.x, at.y);
            var go = PutTempleH(FallenColumnId, parent, basePos, 0, 12.5f, new Vector3(2.8f, 12.5f, 2.8f), what);
            if (!go) return null;
            var b0 = TempleBounds(go);
            float d = Mathf.Max(0.5f, Mathf.Min(b0.size.x, b0.size.z));
            go.transform.localScale *= diameter / d;
            go.transform.rotation = Quaternion.Euler(0f, yaw, 90f);
            var b = TempleBounds(go);
            go.transform.position += new Vector3(basePos.x - b.center.x, basePos.y - 0.25f - b.min.y, basePos.z - b.center.z);
            foreach (var tr in go.GetComponentsInChildren<Transform>(true)) tr.gameObject.isStatic = true;
            return go;
        }

        /// <summary>
        /// 铺石（只有画面、没有碰撞）：在平整的台面 / 广场上铺一层大块砌石面（y + 2 cm），地形还是物理地面。
        /// 广场的地形贴图是暗紫玄武岩石板，读不出「殿前广场」，铺石以后才像殿庭
        /// </summary>
        static void Paving(Transform parent, string name, float y, IEnumerable<Rect> rects)
        {
            var V = new List<Vector3>();
            var U = new List<Vector2>();
            var T = new List<int>();
            foreach (var r in rects)
            {
                if (r.width < 0.5f || r.height < 0.5f) continue;
                int i = V.Count;
                foreach (var (x, z) in new[] { (r.xMin, r.yMin), (r.xMin, r.yMax), (r.xMax, r.yMax), (r.xMax, r.yMin) })
                {
                    V.Add(new Vector3(x, y + 0.02f, z));
                    U.Add(new Vector2(x, z) / AshlarTile);
                }
                T.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 3 });
            }
            if (V.Count == 0) return;
            var mesh = new Mesh { name = $"Mesh_TemplePaving_{name}" };
            mesh.SetVertices(V);
            mesh.SetUVs(0, U);
            mesh.SetTriangles(T, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = new GameObject($"{name}（铺石，只有画面）");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = TempleStone("TemplePaving");
            go.isStatic = true;
        }

        // ───────────── 摆件 / 几何工具 ─────────────

        /// <summary>摆一件：底面中心 = basePos，按包围盒等比缩放到目标高（米）；缺件放 box 尺寸（按目标高等比）的占位白盒。名字补「 · 用途」</summary>
        static GameObject PutTempleH(string id, Transform parent, Vector3 basePos, float yaw, float targetH, Vector3 box, string what)
        {
            GameObject go;
            if (!ShowcaseSceneBuilder.Prefab(id))
            {
                go = LevelKit.PlaceOrBox(id, parent, basePos, box * (targetH / Mathf.Max(0.01f, box.y)), yaw, 1f, PlaceholderMat);
                Label(go, id, what);
                return go;
            }
            go = ShowcaseSceneBuilder.Place(id, parent, basePos, yaw, 1f);
            if (!go) return null;
            float h = TempleBounds(go).size.y;
            if (h > 0.01f) go.transform.localScale *= targetH / h;
            go.transform.position = basePos;
            go.isStatic = true;
            Label(go, id, what);
            return go;
        }

        static Bounds TempleBounds(GameObject go)
        {
            if (!go) return default;
            var rs = go.GetComponentsInChildren<Renderer>();
            if (rs.Length == 0) return new Bounds(go.transform.position, Vector3.zero);
            var b = rs[0].bounds;
            foreach (var r in rs) b.Encapsulate(r.bounds);
            return b;
        }

        /// <summary>(x, z) 处 maxY 以下最高的可站立面（射线从 maxY 往下：屋顶不算）；打不到用 fallback</summary>
        static float FloorBelow(Vector2 xz, float maxY, float fallback)
        {
            Physics.SyncTransforms();
            float best = float.NegativeInfinity;
            foreach (var hit in Physics.RaycastAll(new Vector3(xz.x, maxY, xz.y), Vector3.down, maxY + 30f, ~0, QueryTriggerInteraction.Ignore))
                if (hit.point.y > best) best = hit.point.y;
            return float.IsNegativeInfinity(best) ? fallback : best;
        }

        /// <summary>从门前往北水平打一条射线，量门洞（殿身碰撞）有多深；打不到返回 maxDepth</summary>
        static float RecessDepth(Vector3 from, float maxDepth)
        {
            Physics.SyncTransforms();
            return Physics.Raycast(from, Vector3.forward, out var hit, maxDepth, ~0, QueryTriggerInteraction.Ignore) ? hit.distance : maxDepth;
        }

        /// <summary>方块（网格 + 盒碰撞）：UV 按世界坐标 / 砌石一铺的尺寸，相邻的块砌缝对得上</summary>
        static GameObject TempleBox(Transform parent, string name, Vector3 min, Vector3 max, Material m)
        {
            var c = (min + max) * 0.5f;
            var V = new List<Vector3>();
            var U = new List<Vector2>();
            var T = new List<int>();
            BoxN(V, U, T, min, max);
            for (int i = 0; i < V.Count; i++) V[i] -= c;
            var mesh = new Mesh { name = name };
            mesh.SetVertices(V);
            mesh.SetUVs(0, U);
            mesh.SetTriangles(T, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.position = c;
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = m;
            go.AddComponent<BoxCollider>().size = max - min;
            go.isStatic = true;
            return go;
        }

        const string AshlarPath = "Assets/Art/Textures/T_TempleAshlar.png";
        /// <summary>砌石贴图一铺的边长（米），见 art/tools/gen_temple_ashlar.py</summary>
        const float AshlarTile = 6f;

        /// <summary>
        /// 火神殿的石材：砌石贴图 × 暖灰着色（贴图本身亮度约 0.53）。石壁暗、踏步略亮、垂带最暗——三档明度压在一条窄带里，
        /// 明度对比留给怪（composition.md 第 6 节第 4 条）；暗部偏紫来自第三章的阴影色
        /// </summary>
        static Material TempleStone(string name)
        {
            var tint = name switch
            {
                "TempleStoneAlt" => new Color(0.44f, 0.43f, 0.44f),
                "TempleStoneDeep" => new Color(0.38f, 0.37f, 0.38f),
                "TempleVaultStone" => new Color(0.66f, 0.63f, 0.6f),
                "TemplePaving" => new Color(0.47f, 0.46f, 0.47f),
                _ => new Color(0.5f, 0.49f, 0.5f),
            };
            var m = LevelKit.Mat(Dir, name, tint, 0.9f);
            m.SetColor("_BaseColor", tint);
            var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(AshlarPath);
            if (tex) m.SetTexture("_BaseMap", tex);
            m.SetColor("_ShadowTint", LevelKit.InfernoPalette.ShadowTint);
            m.SetFloat("_RimStrength", 0.08f);
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            return m;
        }

        /// <summary>半掩体的铜压顶 / 熔流口：暗古铜（第一版太亮，在暖光下读成一条橙线）</summary>
        static Material TempleBronze()
        {
            var m = LevelKit.Mat(Dir, "TempleBronzeCap", new Color(0.27f, 0.2f, 0.13f), 0.5f);
            m.SetColor("_BaseColor", new Color(0.27f, 0.2f, 0.13f));
            m.SetFloat("_Metallic", 0.35f);
            m.SetColor("_ShadowTint", LevelKit.InfernoPalette.ShadowTint);
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            return m;
        }

        static void StairObject(Transform parent, string name, List<Vector3> V, List<Vector2> U, List<int> T, Material m, string asset)
        {
            var mesh = new Mesh { name = asset };
            if (V.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(V);
            mesh.SetUVs(0, U);
            mesh.SetTriangles(T, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = NewMeshObject(name, parent, mesh, m, $"{Dir}/Throne/{asset}.asset");
            go.AddComponent<MeshCollider>().sharedMesh = mesh;
            go.isStatic = true;
        }

        /// <summary>斜顶楔块（垂带）：x0–x1 宽，z0 → z1 长，底 yb，顶面从 z0 处 y0 斜升到 z1 处 y1；六个面（两侧是梯形）</summary>
        static void WedgeN(List<Vector3> V, List<Vector2> U, List<int> T, float x0, float x1, float z0, float z1, float yb, float y0, float y1)
        {
            void Face(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n)
            {
                int i = V.Count;
                V.Add(p0); V.Add(p1); V.Add(p2); V.Add(p3);
                foreach (var p in new[] { p0, p1, p2, p3 })
                    U.Add(Mathf.Abs(n.y) > 0.5f ? new Vector2(p.x, p.z) / AshlarTile : Mathf.Abs(n.x) > 0.5f ? new Vector2(p.z, p.y) / AshlarTile : new Vector2(p.x, p.y) / AshlarTile);
                if (Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), n) >= 0) T.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 3 });
                else T.AddRange(new[] { i, i + 2, i + 1, i, i + 3, i + 2 });
            }
            Vector3 P(float x, float y, float z) => new(x, y, z);
            var up = Vector3.Cross(new Vector3(0, y1 - y0, z1 - z0), Vector3.right).normalized;
            if (up.y < 0) up = -up;
            Face(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z1), P(x0, y1, z1), up);
            Face(P(x0, yb, z0), P(x1, yb, z0), P(x1, y0, z0), P(x0, y0, z0), Vector3.back);
            Face(P(x0, yb, z1), P(x1, yb, z1), P(x1, y1, z1), P(x0, y1, z1), Vector3.forward);
            Face(P(x0, yb, z0), P(x1, yb, z0), P(x1, yb, z1), P(x0, yb, z1), Vector3.down);
            Face(P(x0, yb, z0), P(x0, y0, z0), P(x0, y1, z1), P(x0, yb, z1), Vector3.left);
            Face(P(x1, yb, z0), P(x1, y0, z0), P(x1, y1, z1), P(x1, yb, z1), Vector3.right);
        }

        /// <summary>轴对齐方块的六个面（每面独立顶点，硬边），法线朝外；UV = 世界坐标在该面上的投影 / 砌石一铺</summary>
        static void BoxN(List<Vector3> V, List<Vector2> U, List<int> T, Vector3 a, Vector3 b)
        {
            void Quad(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n)
            {
                int i = V.Count;
                V.Add(p0); V.Add(p1); V.Add(p2); V.Add(p3);
                foreach (var p in new[] { p0, p1, p2, p3 })
                    U.Add(Mathf.Abs(n.y) > 0.5f ? new Vector2(p.x, p.z) / AshlarTile : Mathf.Abs(n.x) > 0.5f ? new Vector2(p.z, p.y) / AshlarTile : new Vector2(p.x, p.y) / AshlarTile);
                if (Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), n) >= 0) T.AddRange(new[] { i, i + 1, i + 2, i, i + 2, i + 3 });
                else T.AddRange(new[] { i, i + 2, i + 1, i, i + 3, i + 2 });
            }
            Vector3 P(float x, float y, float z) => new(x, y, z);
            Quad(P(a.x, a.y, b.z), P(b.x, a.y, b.z), P(b.x, b.y, b.z), P(a.x, b.y, b.z), Vector3.forward);
            Quad(P(a.x, a.y, a.z), P(b.x, a.y, a.z), P(b.x, b.y, a.z), P(a.x, b.y, a.z), Vector3.back);
            Quad(P(b.x, a.y, a.z), P(b.x, a.y, b.z), P(b.x, b.y, b.z), P(b.x, b.y, a.z), Vector3.right);
            Quad(P(a.x, a.y, a.z), P(a.x, a.y, b.z), P(a.x, b.y, b.z), P(a.x, b.y, a.z), Vector3.left);
            Quad(P(a.x, b.y, a.z), P(b.x, b.y, a.z), P(b.x, b.y, b.z), P(a.x, b.y, b.z), Vector3.up);
            Quad(P(a.x, a.y, a.z), P(b.x, a.y, a.z), P(b.x, a.y, b.z), P(a.x, a.y, b.z), Vector3.down);
        }

        /// <summary>火幕网格（本地：XY 平面、原点在底边中点，朝 −Z 也朝 +Z 双面）：uv 按熔岩着色器约定，流向 +v（往上涌）</summary>
        static Mesh CurtainMesh(float width, float height)
        {
            var verts = new List<Vector3>();
            var uv0 = new List<Vector2>();
            var uv1 = new List<Vector4>();
            var uv2 = new List<Vector4>();
            var tris = new List<int>();
            const int Rows = 6, Cols = 4;
            for (int j = 0; j <= Rows; j++)
            for (int i = 0; i <= Cols; i++)
            {
                float x = (i / (float)Cols - 0.5f) * width, y = j / (float)Rows * height;
                verts.Add(new Vector3(x, y, 0));
                uv0.Add(new Vector2(x, y));
                uv1.Add(new Vector4(width * 0.5f, 1000f, 0, 0));
                uv2.Add(new Vector4(0, 1.8f, 0.61f, 0));
            }
            for (int j = 0; j < Rows; j++)
            for (int i = 0; i < Cols; i++)
            {
                int a = j * (Cols + 1) + i, b = a + 1, c = a + Cols + 1, d = c + 1;
                tris.AddRange(new[] { a, c, b, b, c, d, b, c, a, d, c, b });
            }
            var mesh = new Mesh();
            mesh.SetVertices(verts);
            mesh.SetTriangles(tris, 0);
            mesh.SetUVs(0, uv0);
            mesh.SetUVs(1, uv1);
            mesh.SetUVs(2, uv2);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Material FireCurtainMat()
        {
            var mat = new Material(LevelKit.LavaMaterial()) { name = "M_TempleFireCurtain" };
            mat.SetColor("_DeepColor", new Color(0.6f, 0.06f, 0.01f));
            mat.SetColor("_HotColor", new Color(1f, 0.3f, 0.03f));
            mat.SetColor("_CoreColor", new Color(1f, 0.7f, 0.32f));
            mat.SetFloat("_Emission", 1.7f);
            mat.SetFloat("_MoltenAmount", 0.8f);
            mat.SetFloat("_CrackWidth", 0.08f);
            mat.SetFloat("_ShoreWidth", 0f);
            mat.SetFloat("_ShoreDepth", 0f);
            LevelKit.SaveAsset(mat, $"{Dir}/M_WB_TempleFireCurtain.mat");
            return mat;
        }

        /// <summary>熔槽熔池：暗壳 + 几道亮缝（火门才是全画面最亮的地方，熔槽只当引向它的线）</summary>
        static Material ChuteCrust()
        {
            var m = LevelKit.Ch3LavaCrust(Dir, "TempleChuteCrust", molten: 0.25f, crack: 0.06f, emission: 1.15f, plateScale: 0.22f);
            if (!m) return null;
            m.SetColor("_CrustColor", new Color(0.12f, 0.08f, 0.1f));
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            return m;
        }

        /// <summary>
        /// 广场十字浅渠、中央熔池、浅渠桥下：换成暗壳熔岩（还留一些开口熔流和亮缝，一眼认得出是熔岩；漫溢时 FoundryChannels 只抬液面，材质不变）。
        /// 原来用的共享熔岩是黑底亮黄的满屏龟裂，在火神殿的中轴视角里是全画面最亮、最饱和的一块，压过了火门
        /// </summary>
        static void ApplyArenaCrust(LavaSet lava)
        {
            var m = LevelKit.Ch3LavaCrust(Dir, "TempleArenaCrust", molten: 0.3f, crack: 0.05f, emission: 1.2f, plateScale: 0.14f);
            if (!m) return;
            m.SetColor("_CrustColor", new Color(0.11f, 0.075f, 0.1f));
            EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssetIfDirty(m);
            foreach (var v in lava.surge.Concat(lava.still.Where(v => v && v.name.Contains("神范"))))
                if (v && v.surface) v.surface.sharedMaterial = m;
        }

        /// <summary>鼓台三面的砌石台壁（台是地形抬起来的，侧面原来是一团暗色土坡）：南面让开坡道口</summary>
        static void DrumFacade(Transform parent, Platform pl, Material stone, Material coping)
        {
            float top = pl.Top, t = 0.7f, rx = pl.ramps[0].top.x, rw = pl.ramps[0].width * 0.5f + 0.2f;
            void Wall(string name, Vector3 min, Vector3 max)
            {
                TempleBox(parent, $"{pl.name} · {name}", min, new Vector3(max.x, top - 0.3f, max.z), stone);
                TempleBox(parent, $"{pl.name} · {name}压顶", new Vector3(min.x - 0.15f, top - 0.3f, min.z - 0.15f), new Vector3(max.x + 0.15f, top + 0.02f, max.z + 0.15f), coping);
            }
            Wall("南壁 西", new Vector3(pl.min.x - t, -0.6f, pl.min.y - t), new Vector3(rx - rw, 0, pl.min.y));
            Wall("南壁 东", new Vector3(rx + rw, -0.6f, pl.min.y - t), new Vector3(pl.max.x + t, 0, pl.min.y));
            Wall("西壁", new Vector3(pl.min.x - t, -0.6f, pl.min.y), new Vector3(pl.min.x, 0, pl.max.y));
            Wall("东壁", new Vector3(pl.max.x, -0.6f, pl.min.y), new Vector3(pl.max.x + t, 0, pl.max.y));
        }

        static Material TempleFallMat()
        {
            var path = $"{Dir}/M_WB_TempleFall.mat";
            // 一次构建里调两次（熔槽、侧面熔瀑）：已经是这一版参数就直接用，免得第二次存盘把第一次摆上去的材质顶掉
            var cached = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (cached && Mathf.Abs(cached.GetFloat("_Emission") - 0.95f) < 0.01f) return cached;
            var mat = new Material(LevelKit.LavaMaterial()) { name = "M_TempleFall" };
            // 小熔瀑正面看是一片片竖着的面，和火门一样亮就抢了焦点：压暗、开口少一些（火门才是全画面最亮）
            mat.SetColor("_DeepColor", new Color(0.42f, 0.04f, 0.01f));
            mat.SetColor("_HotColor", new Color(0.9f, 0.2f, 0.02f));
            mat.SetColor("_CoreColor", new Color(1f, 0.55f, 0.2f));
            mat.SetFloat("_Emission", 0.95f);
            mat.SetFloat("_MoltenAmount", 0.45f);
            mat.SetFloat("_ShoreWidth", 0f);
            mat.SetFloat("_ShoreDepth", 0f);
            LevelKit.SaveAsset(mat, path);
            return mat;
        }

        /// <summary>从 Fx 预设复制一个常驻的世界空间发射器（同 ZR31 的低雾 / 火星）：盒形区域（宽 × 长 × 高，长沿 yaw）里往上发，预热好</summary>
        static bool TempleEmitter(Transform parent, string preset, string name, Vector3 center, float yaw, Vector3 box, int max, float life,
                                  (float, float) size, (float, float) speed, float gravity, Color color)
        {
            var src = Resources.Load<GameObject>($"Fx/Presets/{preset}");
            if (!src) return false;
            var go = Object.Instantiate(src, parent);
            go.name = name;
            go.transform.SetPositionAndRotation(center, Quaternion.Euler(0, yaw, 0));
            go.transform.localScale = Vector3.one;
            var ps = go.GetComponent<ParticleSystem>();
            if (!ps)
            {
                Object.DestroyImmediate(go);
                return false;
            }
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
            main.startColor = color;
            var em = ps.emission;
            em.enabled = true;
            em.rateOverTime = max / life;
            var sh = ps.shape;
            sh.enabled = true;
            sh.shapeType = ParticleSystemShapeType.Box;
            sh.rotation = new Vector3(-90, 0, 0);
            sh.position = Vector3.zero;
            sh.scale = box;
            return true;
        }

        // ───────────── 自查 ─────────────

        static void CheckFireTemple(LevelKit.Report rep, Temple t)
        {
            rep.Section("火神殿（3-3 首领场，docs/art/fire-temple-33.md）");
            var missNew = TempleNewKit.Where(id => !ShowcaseSceneBuilder.Prefab(id)).ToList();
            var missReuse = TempleReuseKit.Where(id => !ShowcaseSceneBuilder.Prefab(id)).ToList();
            if (missNew.Count > 0) rep.Fail($"火神殿新件缺 Prefab（放了白盒）：{string.Join("、", missNew)}");
            else rep.Line($"✓ 火神殿新件都有 Prefab：{string.Join("、", TempleNewKit)}");
            if (missReuse.Count > 0) rep.Warn($"复用的 3-1 套件缺 Prefab：{string.Join("、", missReuse)}");
            var hb = TempleBounds(t.hall);
            rep.Line($"殿身 {hb.size.x:F1} × {hb.size.y:F1} × {hb.size.z:F1} m（前檐 z {hb.min.z:F1}），王座 {(t.throne ? TempleBounds(t.throne).center.ToString("F1") : "—")}，火门 {templeGate:F1}");
            if (hb.min.z < TerraceZ0 + 12f) rep.Fail($"殿身前檐 z {hb.min.z:F1} 离台沿太近（应 ≥ {TerraceZ0 + 12f}：魔将在台沿 z {BossSpawnAt.y} 落地，登场镜头在落点后 13–15 m）");
            if (hb.max.y < TempleTop + HallHeight - 1f) rep.Fail($"殿身顶 y {hb.max.y:F1}（应 ≈ {TempleTop + HallHeight}）");
            if (t.steps != StairSteps) rep.Fail($"丹陛踏步 {t.steps} 级（应 {StairSteps}）");
            if (t.chute.Count != ChutePools) rep.Fail($"熔槽熔池 {t.chute.Count} 段（应 {ChutePools}）");
            else rep.Line($"✓ 丹陛大阶 {t.steps} 级（{TempleTop / StairSteps:F2} × {(StairZ1 - StairZ0) / StairSteps:F2} m），熔槽 {t.chute.Count} 级熔池、熔岩画面 {t.molten.Count} 块接 FireGodThrone");
            var c = t.root.GetComponent<FireGodThrone>();
            if (!c || c.fallRenderers.Length == 0 || !c.fallLight) rep.Fail("FireGodThrone 没接上熔槽 / 火幕 / 落点光");
        }
    }
}
