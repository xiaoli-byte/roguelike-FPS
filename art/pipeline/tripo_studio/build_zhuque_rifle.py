"""朱雀步枪（朱雀吐息的样板枪模，2026-11-28）：Tripo 多视图模型 → 游戏用分件 GLB。

    blender -b -P art/pipeline/tripo_studio/build_zhuque_rifle.py -- <tripo.glb> <out.glb>

输入是 Tripo Studio 导出的整块模型（任务 e38a3ea4，智能网格 P2.0 三角面 2 万、去光 4K 贴图；四视图按枪立起、鸟喙朝上出的，
Tripo 坐标里喙朝 +Y、枪背朝 +X、枪的左侧朝 +Z）。这里做四件事：

1. 转到游戏坐标：喙（枪口方向）→ −Z，枪背 → +Y，枪的左侧 → −X；整枪长 LENGTH 米；原点放在右手握把顶端
   （同 src/weapons/WeaponModels.ts 的约定：原点 = 持枪手位置，枪管沿 −Z）。
2. 按位置拆出会动的件：左右翼块（开火时向外扇开）、火葫芦连流苏（换弹时卸下装上）；其余是枪身。
   每件的原点放在它的转轴 / 挂点上，游戏里直接转节点就行。
3. 加一个空节点 muzzle 放在鸟喙口（火焰从这里喷出）。
4. 贴图从 4096 缩到 2048（第一人称够用，包体小一半多），材质改成不反光（游戏里另套卡通光照）。
5. 横向收窄（11-28 用户：「这个模型建出来太宽了」）：Tripo 出的枪从正后方看宽和高差不多（两翼段宽 0.32 m、占全长 1/3），
   不像步枪。按离中线的距离分段收：枪芯（|x| < NARROW_CORE）只收到 NARROW_K_CORE，外侧收到 NARROW_K_OUT——
   鸟头、握把基本不变形，翼块往里靠、变薄；葫芦单独整体收 GOURD_K（别压成扁片）。法线按非均匀缩放换算，低多边形的硬边保留。
   最后整体再乘 WIDTH_K（用户在调参页 zhuque-tune.html 拖「宽度」定的值，11-28 定 0.5）。
   最宽处 0.32 → 约 0.10 m。贴图 UV 不动：侧面（翼上的发光线）不变形，顶 / 底面的贴图横向挤。

尺寸与切分阈值来自游戏坐标下的侧视 / 俯视量图（Blender 里前 +Y、上 +Z，单位米，枪托底在 y = 0）：
握把从枪身下方 y≈0.38 往后下方斜伸到 y≈0.30、z≈−0.10；扳机护圈在 y≈0.435；两翼贴在躯干两侧 y 0.40–0.74、|x| 0.06–0.16；
火葫芦挂在鸟头下 y≈0.67、z≈−0.12，流苏垂到 y≈0.50；喙口在 y≈0.88、z≈−0.07（鸟头微低，口朝前下）。
"""
import sys
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

LENGTH = 0.95
GRIP_TOP = Vector((0.0, 0.375, -0.015))      # Blender 游戏帧（前 +Y、上 +Z）里的右手握把顶端
MUZZLE = Vector((0.0, 0.895, -0.065))
WING_X, WING_Y = 0.065, (0.385, 0.755)        # 翼块：|x| 大于 WING_X、y 在区间内、z 高于 WING_ZMIN 的面
WING_ZMIN = -0.06
WING_HINGE = Vector((0.055, 0.70, 0.12))      # 右翼转轴点（左翼取 x 负）：翼块内上缘靠前
GOURD_Y, GOURD_ZMAX, GOURD_X = (0.47, 0.765), -0.052, 0.085
GOURD_HANG = Vector((0.0, 0.70, -0.058))      # 葫芦挂点（绳结）
TEX_SIZE = 2048
NARROW_CORE, NARROW_K_CORE, NARROW_K_OUT = 0.05, 0.85, 0.53   # 横向收窄：枪芯半宽、枪芯 / 外侧的收缩倍数
GOURD_K = 0.8
WIDTH_K = 0.5                                                 # 调参页定的横向再缩放（整枪一起乘）
GLOW_R, GLOW_G, GLOW_B = 0.92, 0.55, 0.42     # 自发光遮罩阈值（贴图 sRGB 值）

src, dst = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
for o in list(bpy.context.scene.objects):
    if o is not obj:
        bpy.data.objects.remove(o, do_unlink=True)
me = obj.data

# 1. Tripo 坐标（Blender 导入后：喙 +Z、枪背 +X、左侧 −Y）→ Blender 游戏帧（喙 +Y、枪背 +Z、左侧 −X），缩放、平移到枪托底 y = 0
R = Matrix(((0, 1, 0, 0), (0, 0, 1, 0), (1, 0, 0, 0), (0, 0, 0, 1)))
me.transform(R @ obj.matrix_world)
obj.matrix_world = Matrix.Identity(4)
co = np.array([v.co[:] for v in me.vertices]); lo, hi = co.min(0), co.max(0)
s = LENGTH / (hi[1] - lo[1])
me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2 * s, -lo[1] * s, 0)) @ Matrix.Scale(s, 4))


def split(pred, name):
    """把面心满足 pred 的面拆成新物体（返回新物体）"""
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.scene.objects:
        o.select_set(o is obj)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    for f in bm.faces:
        f.select = pred(f.calc_center_median())
    n = sum(1 for f in bm.faces if f.select)
    bm.to_mesh(obj.data); bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    new = next(o for o in bpy.context.selected_objects if o is not obj)
    new.name = name
    print(f"split {name}: {n} faces")
    return new


def set_origin(o, p):
    o.data.transform(Matrix.Translation(-p))
    o.location = p


# 2. 拆件（先葫芦后翼，避免葫芦的绳挂进翼块）
gourd = split(lambda c: GOURD_Y[0] < c.y < GOURD_Y[1] and c.z < GOURD_ZMAX and abs(c.x) < GOURD_X, "gourd")
wing_r = split(lambda c: c.x > WING_X and WING_Y[0] < c.y < WING_Y[1] and c.z > WING_ZMIN, "wing_r")
wing_l = split(lambda c: c.x < -WING_X and WING_Y[0] < c.y < WING_Y[1] and c.z > WING_ZMIN, "wing_l")
obj.name = "body"


def narrow_x(a):
    """离中线的距离 a（≥ 0）→ 收窄后的距离；返回 (新距离, 该处的横向缩放倍数)"""
    if a <= NARROW_CORE:
        return a * NARROW_K_CORE * WIDTH_K, NARROW_K_CORE * WIDTH_K
    return (NARROW_CORE * NARROW_K_CORE + (a - NARROW_CORE) * NARROW_K_OUT) * WIDTH_K, NARROW_K_OUT * WIDTH_K


def squeeze(o, fn):
    """横向收窄一个物体的网格：fn(x) → (新 x, 该处 x 向缩放倍数)；拐角法线按 (nx / k, ny, nz) 归一化（非均匀缩放的逆转置）"""
    me = o.data
    ks = np.ones(len(me.vertices))
    for v in me.vertices:
        nx, k = fn(v.co.x)
        v.co.x = nx
        ks[v.index] = k
    if me.has_custom_normals:
        normals = []
        for loop in me.loops:
            n = Vector(me.corner_normals[loop.index].vector)
            n.x /= ks[loop.vertex_index]
            normals.append(n.normalized())
        me.normals_split_custom_set(normals)
    me.update()


def body_fn(x):
    a, k = narrow_x(abs(x))
    return (a if x >= 0 else -a), k


for o in (obj, wing_r, wing_l):
    squeeze(o, body_fn)
squeeze(gourd, lambda x: (x * GOURD_K * WIDTH_K, GOURD_K * WIDTH_K))
hinge_x = narrow_x(WING_HINGE.x)[0]
set_origin(gourd, GOURD_HANG)
set_origin(wing_r, Vector((hinge_x, WING_HINGE.y, WING_HINGE.z)))
set_origin(wing_l, Vector((-hinge_x, WING_HINGE.y, WING_HINGE.z)))

# 3. 原点移到握把顶端：整组相对 GRIP_TOP 平移；根节点 + muzzle 空节点
root = bpy.data.objects.new("SM_Weapon_ZhuqueRifle", None)
bpy.context.scene.collection.objects.link(root)
for o in (obj, gourd, wing_r, wing_l):
    o.location -= GRIP_TOP
    o.parent = root
muzzle = bpy.data.objects.new("muzzle", None)
bpy.context.scene.collection.objects.link(muzzle)
muzzle.location = MUZZLE - GRIP_TOP
muzzle.parent = root
# body 的网格原点在枪托底：location 平移到 −GRIP_TOP 后，握把顶端正好落在根节点原点

# 4. 贴图缩小、材质不反光
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Metallic"].default_value = 0.0
            n.inputs["Roughness"].default_value = 0.85
        if n.type == "TEX_IMAGE" and n.image and n.image.size[0] > TEX_SIZE:
            n.image.scale(TEX_SIZE, TEX_SIZE)   # 导出器按缩小后的像素写 JPEG

# 5. 自发光遮罩：贴图里画出来的发光线（翼上的金黄线、眼睛、喙内）——又亮又暖、蓝通道低的像素；
#    铜饰（R≈0.7–0.85）亮度不够、不进遮罩。游戏里自发光叠泛光，就是截图里那种「发光件带光晕」
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    tex = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image), None)
    if not bsdf or not tex:
        continue
    img = tex.image
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    glow = (r > GLOW_R) & (g > GLOW_G) & (b < GLOW_B) & ((r - b) > 0.45)
    em = np.zeros_like(px); em[..., 3] = 1.0
    em[glow, :3] = px[glow, :3]
    print(f"glow mask: {glow.mean() * 100:.2f}% of texels")
    e_img = bpy.data.images.new("T_Weapon_ZhuqueRifle_E", w, h)
    e_img.pixels[:] = em.ravel()
    e_img.file_format = "JPEG"
    e_node = nt.nodes.new("ShaderNodeTexImage"); e_node.image = e_img
    uv_src = tex.inputs["Vector"].links[0].from_socket if tex.inputs["Vector"].links else None
    if uv_src:
        nt.links.new(uv_src, e_node.inputs["Vector"])
    nt.links.new(e_node.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    if len(sys.argv) > sys.argv.index("--") + 3:   # 第三个参数：把遮罩存一张预览图
        prev = bpy.data.images.new("glow_preview", w, h); prev.pixels[:] = em.ravel()
        prev.filepath_raw = sys.argv[sys.argv.index("--") + 3]; prev.file_format = "PNG"; prev.save()

for o in bpy.context.scene.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_apply=False,
                          export_image_format="JPEG", export_jpeg_quality=90, export_yup=True)
print("exported", dst)
