using System.Collections.Generic;
using Spiritfire.Game;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Spiritfire.Art.Editor.Levels
{
    public static partial class Level_3_3
    {

        /// <summary>
        /// 3-3 的天：在第三章主题（暗紫靛烟天顶、贴地平线一窄条暖橙）上往参考图（user_ref_throne_of_fire_god.png）偏一点——
        /// 地平线的暖橙烟雾带比主题宽（地平线锐度 6、辉光 0.5，主题是 14 / 0.5），天顶是带一点紫褐的靛紫；雾是暖一点的紫褐烟（远处的岩塔、岩峰隐进暖烟里，像参考图），
        /// 近处的岩和地仍是主题的冷暗紫——冷暖对比在「近冷远暖」。王座视角的暖意再加上王座的局部调色（色温 +12、饱和 +10）和熔岩柱、圆环、熔渠；
        /// 提亮靠熔岩点光和暖烟，不靠曝光。环境光的地面一侧是熔岩盆地的暖反光；暗部仍是紫，不是死黑。
        /// 主光 / 环境光的强弱跟主题一个思路：主光定阴影形状，环境光只托住暗部（明度要拉得开，不靠曝光提亮）。
        /// 2026-11-04 美术清理：以前是整片饱和红天（天顶 0.18/0.07/0.12、地平线 0.58/0.19/0.09、曝光 1.2）+ 橙色主光 + 红褐雾，非王座区一片浑红
        /// </summary>
        static void ConfigureFireGodSky()
        {
            if (RenderSettings.skybox && RenderSettings.skybox.shader.name == "Spiritfire/SkyGradient")
            {
                // 2026-11-08 火神殿：天顶往概念图的靛紫靠（原来偏紫褐，殿后一片暗红），地平线暖橙收窄一点
                RenderSettings.skybox.SetColor("_TopColor", new Color(0.14f, 0.11f, 0.24f));
                RenderSettings.skybox.SetColor("_HorizonColor", new Color(0.62f, 0.3f, 0.16f));
                RenderSettings.skybox.SetColor("_BottomColor", new Color(0.12f, 0.08f, 0.12f));
                // 烟里的太阳只是一团暗暖光晕（不是 HDR 白盘：抬头时它会是画面里最亮的东西，抢了怪）
                RenderSettings.skybox.SetColor("_SunColor", new Color(0.22f, 0.13f, 0.08f));
                RenderSettings.skybox.SetFloat("_HorizonSharpness", 9f);
                RenderSettings.skybox.SetFloat("_HorizonGlow", 0.5f);
                RenderSettings.skybox.SetFloat("_Exposure", 1f);
            }
            if (RenderSettings.sun)
            {
                RenderSettings.sun.color = new Color(0.93f, 0.84f, 0.84f);
                RenderSettings.sun.intensity = 1.4f;
            }
            RenderSettings.ambientSkyColor = new Color(0.2f, 0.17f, 0.3f);
            RenderSettings.ambientEquatorColor = new Color(0.25f, 0.18f, 0.24f);
            RenderSettings.ambientGroundColor = new Color(0.38f, 0.19f, 0.11f);
            RenderSettings.fogColor = new Color(0.27f, 0.19f, 0.26f);
            RenderSettings.fogStartDistance = 40f;
            RenderSettings.fogEndDistance = 320f;
        }

        static void ConfigureFireGodBackdrop(LevelKit.BackdropSpec backdrop)
        {
            // 远山：暗紫剪影压在暖橙烟雾带前面，峰顶一点被火光照到的暖紫
            backdrop.silhouette = new Color(0.13f, 0.09f, 0.15f);
            backdrop.top = new Color(0.27f, 0.15f, 0.18f);
            backdrop.horizon = RenderSettings.fogColor;
            backdrop.rings = new[]
            {
                new LevelKit.BackdropRing { style = LevelKit.BackdropStyle.Ridges, radius = 420, height = 75, haze = 0.24f, freq = 19, seed = 31 },
                new LevelKit.BackdropRing { style = LevelKit.BackdropStyle.Ridges, radius = 650, height = 140, haze = 0.46f, freq = 15, seed = 37 },
                new LevelKit.BackdropRing { style = LevelKit.BackdropStyle.Ridges, radius = 900, height = 230, haze = 0.68f, freq = 11, seed = 43 },
            };
        }

        static Transform Anchor(string name, Transform parent, Vector3 position)
        {
            var t = new GameObject(name).transform;
            t.SetParent(parent, false);
            t.localPosition = position;
            return t;
        }

        static Light LightAt(Transform parent, string name, Vector3 at, float intensity, float range)
        {
            var light = new GameObject(name).AddComponent<Light>();
            light.transform.SetParent(parent, false);
            light.transform.position = at;
            light.type = LightType.Point;
            light.color = new Color(1f, 0.32f, 0.08f);
            light.intensity = intensity;
            light.range = range;
            light.shadows = LightShadows.None;
            return light;
        }

        /// <summary>
        /// 王座区的局部调色（盆地 136 m 见方，边缘 48 m 渐变）：只做焦点强化——比章节底色暖一点、饱和一点（参考图的暖橙烟火），
        /// 曝光不覆盖（跟章节底色一样 +0.25，先把曝光定死），亮度交给王座的熔岩点光（BuildFireGodThrone）；Bloom 阈值仍高于受光的岩面（只给熔岩柱、圆环、裂缝）。
        /// 2026-11-04 美术清理：以前 曝光 +0.65 / 饱和 +8 / 色温 +15 / Bloom 阈值 0.85、强度 1.25，盆地整片泛红光
        /// </summary>
        static void BuildFireGodGrade(Transform parent)
        {
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            LevelKit.SaveAsset(profile, $"{Dir}/VP_FireGodThrone.asset");
            var color = profile.Add<ColorAdjustments>(true);
            color.postExposure.overrideState = false;
            color.contrast.Override(26f);
            color.saturation.Override(10f);
            var white = profile.Add<WhiteBalance>(true);
            white.temperature.Override(12f);
            white.tint.Override(2f);
            var bloom = profile.Add<Bloom>(true);
            bloom.threshold.Override(0.95f);
            bloom.intensity.Override(0.95f);
            bloom.scatter.Override(0.7f);
            var vignette = profile.Add<Vignette>(true);
            vignette.intensity.Override(0.25f);
            vignette.smoothness.Override(0.48f);
            ShowcaseSceneBuilder.PersistVolumeComponents(profile);

            var go = new GameObject("Local Volume · 火神殿");
            go.transform.SetParent(parent, false);
            go.transform.position = new Vector3(Basin.x, 28f, Basin.y + 14f);
            var box = go.AddComponent<BoxCollider>();
            box.isTrigger = true;
            box.size = new Vector3(136f, 100f, 136f);
            var volume = go.AddComponent<Volume>();
            volume.isGlobal = false;
            volume.sharedProfile = profile;
            volume.priority = 20f;
            volume.weight = 1f;
            volume.blendDistance = 48f;
        }

        static GameObject NewMeshObject(string name, Transform parent, Mesh mesh, Material material, string path)
        {
            mesh.name = System.IO.Path.GetFileNameWithoutExtension(path);
            LevelKit.SaveAsset(mesh, path);
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = true;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            go.isStatic = true;
            return go;
        }

        static Mesh CragMesh(float radius, float height, int seed, float depth)
        {
            const int Sides = 9;
            float[] levels = { 0f, 0.18f, 0.45f, 0.72f, 0.9f, 1f };
            float[] widths = { 1f, 0.91f, 0.76f, 0.58f, 0.31f, 0.025f };
            var rings = new Vector3[Sides][];
            for (int j = 0; j < levels.Length; j++)
            {
                rings[j] = new Vector3[Sides];
                float shiftX = (Landform.Hash(j, 3, seed) - 0.5f) * radius * 0.2f * levels[j];
                float shiftZ = (Landform.Hash(j, 5, seed) - 0.5f) * radius * 0.16f * levels[j];
                for (int i = 0; i < Sides; i++)
                {
                    float a = (i / (float)Sides + j * 0.008f) * Mathf.PI * 2f;
                    float r = widths[j] * Mathf.Lerp(0.88f, 1.1f, Landform.Hash(i, j, seed));
                    rings[j][i] = new Vector3(Mathf.Cos(a) * radius * r + shiftX, levels[j] * height,
                        Mathf.Sin(a) * radius * depth * r + shiftZ);
                }
            }
            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            void Face(Vector3 a, Vector3 b, Vector3 c)
            {
                int n = vertices.Count;
                vertices.Add(a); vertices.Add(b); vertices.Add(c);
                triangles.Add(n); triangles.Add(n + 1); triangles.Add(n + 2);
            }
            for (int j = 0; j + 1 < levels.Length; j++)
            for (int i = 0; i < Sides; i++)
            {
                int k = (i + 1) % Sides;
                Face(rings[j][i], rings[j + 1][i], rings[j][k]);
                Face(rings[j][k], rings[j + 1][i], rings[j + 1][k]);
            }
            var top = new Vector3(0, height * 1.015f, 0);
            for (int i = 0; i < Sides; i++) Face(rings[levels.Length - 1][i], top, rings[levels.Length - 1][(i + 1) % Sides]);
            var mesh = new Mesh();
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh CrackMesh(float height, float width, int seed)
        {
            const int Segments = 12;
            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            for (int i = 0; i <= Segments; i++)
            {
                float v = i / (float)Segments;
                float x = (Landform.Hash(i, 3, seed) - 0.5f) * width * 4f;
                float half = width * Mathf.Lerp(0.65f, 1.15f, Landform.Hash(i, 7, seed));
                float z = 10.5f * v - 0.35f;
                vertices.Add(new Vector3(x - half, v * height, z));
                vertices.Add(new Vector3(x + half, v * height, z));
            }
            for (int i = 0; i < Segments; i++)
            {
                int a = i * 2;
                triangles.AddRange(new[] { a, a + 2, a + 1, a + 1, a + 2, a + 3, a + 1, a + 2, a, a + 3, a + 2, a + 1 });
            }
            var mesh = new Mesh();
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh RingMesh(float radius, float tube)
        {
            const int Major = 64, Minor = 8;
            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            for (int i = 0; i < Major; i++)
            for (int j = 0; j < Minor; j++)
            {
                float u = i * Mathf.PI * 2 / Major, v = j * Mathf.PI * 2 / Minor;
                float r = radius + tube * Mathf.Cos(v);
                vertices.Add(new Vector3(r * Mathf.Cos(u), r * Mathf.Sin(u), tube * Mathf.Sin(v)));
                int a = i * Minor + j, b = ((i + 1) % Major) * Minor + j, c = i * Minor + (j + 1) % Minor, d = ((i + 1) % Major) * Minor + (j + 1) % Minor;
                triangles.Add(a); triangles.Add(b); triangles.Add(c);
                triangles.Add(b); triangles.Add(d); triangles.Add(c);
            }
            var mesh = new Mesh();
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh FallMesh(float height)
        {
            const int Rows = 32, Cols = 2;
            var vertices = new List<Vector3>();
            var uv0 = new List<Vector2>();
            var uv1 = new List<Vector4>();
            var uv2 = new List<Vector4>();
            var triangles = new List<int>();
            for (int plane = 0; plane < 2; plane++)
            for (int j = 0; j <= Rows; j++)
            {
                float v = j / (float)Rows;
                float half = Mathf.Lerp(1.65f, 1.25f, v) * (1f + 0.055f * Mathf.Sin(v * 13f));
                float center = 0.08f * Mathf.Sin(v * 9f);
                for (int i = 0; i <= Cols; i++)
                {
                    float u = -1f + 2f * i / Cols;
                    float x = center + u * half;
                    vertices.Add(plane == 0 ? new Vector3(x, v * height, 0) : new Vector3(0, v * height, x));
                    uv0.Add(new Vector2(x * 3f, v * height));
                    uv1.Add(new Vector4(half * 3f, 1000f, 0, 0));
                    uv2.Add(new Vector4(0, -2.2f, 0.37f, 0));
                }
            }
            int planeVerts = (Rows + 1) * (Cols + 1);
            for (int plane = 0; plane < 2; plane++)
            for (int j = 0; j < Rows; j++)
            for (int i = 0; i < Cols; i++)
            {
                int a = plane * planeVerts + j * (Cols + 1) + i, b = a + 1, c = a + Cols + 1, d = c + 1;
                triangles.AddRange(new[] { a, c, b, b, c, d, b, c, a, d, c, b });
            }
            var mesh = new Mesh();
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.SetUVs(0, uv0);
            mesh.SetUVs(1, uv1);
            mesh.SetUVs(2, uv2);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}
