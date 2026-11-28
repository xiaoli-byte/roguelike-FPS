using System;
using System.Collections.Generic;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Spiritfire.Art.Editor.Levels
{
    /// <summary>
    /// 第二章的崖面画面件（docs/level-design/maps/2-1.md §11、2-2.md §13）：逆行出口祭坛背后那面光秃的绝壁加中景层次——
    /// 崖面石刻龛（石框 + 暗龛 + 小碑 + 红漆檐 + 雪檐）、龛檐下的冰挂、经幡索（<see cref="LevelKit.PrayerFlags"/>）、立在地上的经幡杆。
    /// 崖面件看得见走不到，全部程序化（memory far-layer-procedural），去掉碰撞（不进导航烘焙、不挡子弹）；经幡杆在地上，留碰撞。
    /// </summary>
    static class Ch2Dressing
    {
        // 石框和崖面同一个蓝灰色系（外框比崖面略深、内框略浅，读成凿出来的阶梯框，不是贴上去的白框）；龛口是深蓝灰（不是纯黑），碑压暗
        static readonly Color Stone = new(0.4f, 0.44f, 0.52f), StoneInner = new(0.48f, 0.52f, 0.59f), Shadow = new(0.16f, 0.18f, 0.24f),
            Snow = new(0.93f, 0.96f, 1f), Lacquer = new(0.5f, 0.15f, 0.12f), Wood = new(0.32f, 0.21f, 0.13f), Stele = new(0.33f, 0.36f, 0.42f);

        /// <summary>
        /// 从 start 沿水平方向 dir 往崖里走，找地面高到 targetY 的点（崖面上的点，y = targetY）；maxRun 米内没找到就取尽头
        /// </summary>
        public static Vector3 CliffPoint(Func<float, float, float> groundY, Vector2 start, Vector2 dir, float targetY, float maxRun = 30f)
        {
            dir = dir.normalized;
            for (float t = 0; t <= maxRun; t += 0.25f)
            {
                var p = start + dir * t;
                if (groundY(p.x, p.y) >= targetY) return new Vector3(p.x, targetY, p.y);
            }
            var e = start + dir * maxRun;
            return new Vector3(e.x, targetY, e.y);
        }

        /// <summary>
        /// 一座崖面石刻龛：at = 龛底中心（崖面上），face = 龛面朝向（水平，指向游玩区），龛口 w × h 米。
        /// 石框整块往崖里埋 3 m（崖面再陡也不露缝），龛口是一块暗面，里面立一块浅色小碑；上面一道红漆檐 + 雪檐，檐下挂三根冰挂。返回龛的根物体
        /// </summary>
        public static GameObject Niche(Transform parent, string dir, string name, Vector3 at, Vector2 face, float w, float h)
        {
            var root = new GameObject($"Cliff Niche · {name}").transform;
            root.SetParent(parent, false);
            float yaw = Mathf.Atan2(face.x, face.y) * Mathf.Rad2Deg;
            var rot = Quaternion.Euler(0, yaw, 0);
            Vector3 W(float x, float y, float z) => at + rot * new Vector3(x, y, z);
            var stone = LevelKit.Mat(dir, "Ch2NicheStone", Stone);
            var inner = LevelKit.Mat(dir, "Ch2NicheStoneInner", StoneInner);
            var dark = LevelKit.Mat(dir, "Ch2NicheShadow", Shadow);
            var snow = LevelKit.Mat(dir, "Ch2NicheSnow", Snow, 0.85f);
            var red = LevelKit.Mat(dir, "Ch2NicheLacquer", Lacquer);
            var stele = LevelKit.Mat(dir, "Ch2NicheStele", Stele);
            // 外框：一整块往崖里埋（前脸只比崖面突出 0.15 m）；内框一圈浅一点、再突出 0.15 m（阶梯框）
            LevelKit.Box("Frame", root, W(0, -0.8f, -1.35f), new Vector3(w + 1.8f, h + 2.4f, 3f), yaw, stone, 0);
            LevelKit.Box("Frame Inner", root, W(0, -0.3f, -1.2f), new Vector3(w + 0.8f, h + 1.0f, 3f), yaw, inner, 0);
            // 龛口暗面 + 两侧壁柱 + 门楣 + 龛台
            LevelKit.Box("Recess", root, W(0, 0, 0.34f), new Vector3(w, h, 0.06f), yaw, dark, 0);
            LevelKit.Box("Post L", root, W(-(w * 0.5f + 0.2f), 0, 0.45f), new Vector3(0.4f, h, 0.3f), yaw, inner, 0);
            LevelKit.Box("Post R", root, W(w * 0.5f + 0.2f, 0, 0.45f), new Vector3(0.4f, h, 0.3f), yaw, inner, 0);
            LevelKit.Box("Lintel", root, W(0, h - 0.05f, 0.5f), new Vector3(w + 0.9f, 0.45f, 0.4f), yaw, inner, 0);
            LevelKit.Box("Sill", root, W(0, -0.3f, 0.55f), new Vector3(w + 0.7f, 0.3f, 0.6f), yaw, inner, 0);
            // 龛里的小碑（石刻），压暗，只在龛口里读出一个轮廓
            LevelKit.Box("Stele", root, W(0, 0, 0.42f), new Vector3(w * 0.3f, h * 0.58f, 0.2f), yaw, stele, 0);
            // 红漆檐 + 雪檐（檐口挑出崖面 1.4 m）
            LevelKit.Box("Eave", root, W(0, h + 0.75f, 0.9f), new Vector3(w + 2.6f, 0.32f, 1.7f), yaw, red, 0);
            LevelKit.Box("Eave Snow", root, W(0, h + 1.07f, 0.85f), new Vector3(w + 2.8f, 0.28f, 1.8f), yaw, snow, 0);
            // 檐下冰挂（第二章冰挂件，缩到 0.4–0.55 倍，顶贴着檐底）
            const string IcicleId = "SM_Tripo_FrostIcicle";
            var icicle = new Vector3(2.02f, 4.54f, 1.63f);
            int i = 0;
            foreach (float x in new[] { -w * 0.38f, 0.05f, w * 0.36f })
            {
                float s = i == 1 ? 0.55f : 0.42f;
                LevelKit.PlaceOrBox(IcicleId, root, W(x, h + 0.75f - icicle.y * s, 1.3f), icicle * s, yaw + i * 40f, s);
                i++;
            }
            StripColliders(root.gameObject);
            return root.gameObject;
        }

        /// <summary>
        /// 一排小龛（千佛龛）：崖面上同一高度的一串小龛口（w × h），只有一圈浅框 + 暗龛口，没有檐；positions = 各龛底中心（崖面上）
        /// </summary>
        public static void SmallNiches(Transform parent, string dir, string name, IEnumerable<Vector3> positions, Vector2 face, float w = 0.9f, float h = 1.3f)
        {
            var root = new GameObject($"Small Niches · {name}").transform;
            root.SetParent(parent, false);
            float yaw = Mathf.Atan2(face.x, face.y) * Mathf.Rad2Deg;
            var rot = Quaternion.Euler(0, yaw, 0);
            var inner = LevelKit.Mat(dir, "Ch2NicheStoneInner", StoneInner);
            var dark = LevelKit.Mat(dir, "Ch2NicheShadow", Shadow);
            int i = 0;
            foreach (var at in positions)
            {
                Vector3 W(float x, float y, float z) => at + rot * new Vector3(x, y, z);
                LevelKit.Box($"Small Frame {i}", root, W(0, -0.2f, -1.4f), new Vector3(w + 0.4f, h + 0.4f, 1.6f), yaw, inner, 0);
                LevelKit.Box($"Small Recess {i}", root, W(0, 0, 0.22f), new Vector3(w, h, 0.05f), yaw, dark, 0);
                i++;
            }
            StripColliders(root.gameObject);
        }

        /// <summary>立在地上的经幡杆（木杆 + 顶上一小截宝顶），底面在 ground；返回杆顶</summary>
        public static Vector3 Pole(Transform parent, string dir, string name, Vector3 ground, float height = 5.2f)
        {
            var wood = LevelKit.Mat(dir, "Ch2PoleWood", Wood);
            var stone = LevelKit.Mat(dir, "Ch2NicheStone", Stone);
            LevelKit.Box($"Pole · {name}", parent, ground, new Vector3(0.18f, height, 0.18f), 0, wood, 0.3f);
            LevelKit.Box($"Pole Cap · {name}", parent, ground + Vector3.up * height, new Vector3(0.34f, 0.3f, 0.34f), 45, stone, 0);
            LevelKit.Box($"Pole Base · {name}", parent, ground, new Vector3(0.9f, 0.5f, 0.9f), 20, stone, 0.25f);
            return ground + Vector3.up * (height - 0.1f);
        }

        /// <summary>几条经幡索合成一个网格（五色小旗，不带碰撞、不投影）</summary>
        public static GameObject Flags(Transform parent, string dir, string name, Vector2 wind, IEnumerable<(Vector3 a, Vector3 b)> lines, float sag = 0.05f)
        {
            var flags = new LevelKit.PrayerFlags { wind = wind };
            foreach (var (a, b) in lines) flags.Line(a, b, sag, 0.46f, 0.56f);
            var go = flags.Build(dir, name, parent);
            go.name = $"Prayer Flags · {name}";
            return go;
        }

        static void StripColliders(GameObject go)
        {
            foreach (var c in go.GetComponentsInChildren<Collider>(true)) Object.DestroyImmediate(c);
        }
    }
}
