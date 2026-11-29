"""朱雀步枪（朱雀吐息的样板枪模，2026-11-28；11-29 换成薄参考图重出的模型）：Tripo 多视图模型 → 游戏用分件 GLB。

    blender -b -P art/pipeline/tripo_studio/build_zhuque_rifle.py -- <tripo.glb> <out.glb> --seg <seg.glb> [glow_preview.png]

输入是 Tripo MCP multiview_to_model 出的整块模型（任务 01a225ff-a04e，智能网格 Nexus v2、三角面约 2.2 万、对称、去光贴图）。
11-29 用户：「你用MCP重新做一个，传一个不那么厚的参考图」——旧模型（Studio 任务 e38a3ea4）从正后方看宽和高差不多，
以前靠这里分段横向压扁凑合（压完翼块变薄、葫芦成扁片、贴图横向挤）。这次把四视图里的俯视、仰视两张横向压到 0.55（葫芦球按原样贴回），
侧视不动，让 Tripo 直接出窄的枪：两翼段最宽约 0.17 m，鸟头、握把、葫芦都是建模时的原样，这里不再做任何横向缩放。
四视图按枪立起、鸟喙朝上出，Blender 导入后 喙朝 +Z、枪背朝 +Y、枪的左侧朝 +X。这里做五件事：

1. 转到游戏坐标：喙（枪口方向）→ −Z，枪背 → +Y，枪的左侧 → −X；整枪长 LENGTH 米；原点放在右手握把顶端
   （同 src/weapons/WeaponModels.ts 的约定：原点 = 持枪手位置，枪管沿 −Z）。
2. 拆出会动的件：左右翼块（开火时向外扇开）、葫芦球（换弹时卸下装上）；其余是枪身。每件的原点放在它的转轴 / 挂点上。
   按 Tripo 拆件分（11-28 用户：「你这把枪都没有拆件」）：拆件版是同一张网格按部件分组（位置不变、但每件重新展了 UV、
   各带一张小贴图），所以只拿它给原模型的每个面贴部件标签——原模型每个面找拆件版里面心重合的面，部件按包围盒归到
   枪身 / 左翼 / 右翼 / 葫芦（role_of），再按标签切原模型：切口落在部件边界上（整片翎羽、整个球），原 UV 和贴图不变。
   左右翼按拆件各 8 / 4 件（分法不同，面数一样：各 878 面）。
   拆件来源：Tripo MCP segment_model（detailed，任务 01a22601-66d6，76 件）。
3. 加一个空节点 muzzle 放在鸟喙口（火鸟从这里飞出）。
4. 贴图缩到 2048（第一人称够用），材质改成不反光（游戏里另套卡通光照）。
5. 自发光遮罩：贴图里画出来的发光线（翼上的金黄线、眼睛、喙内）。

尺寸与切分阈值来自游戏坐标下的侧视 / 俯视量图（Blender 里前 +Y、上 +Z，单位米，枪托底在 y = 0）：
握把从枪身下方 y≈0.38 往后下方斜伸到 y≈0.29、z≈−0.10；扳机护圈在 y≈0.42；两翼贴在躯干两侧 y 0.40–0.74、|x| 0.02–0.087，
前缘是金色人字甲片；葫芦球挂在鸟头下，球心 y≈0.667、z≈−0.10、直径约 0.15，流苏垂到 y≈0.50；喙口在 y≈0.90、z≈−0.05。
"""
import sys
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

LENGTH = 0.95
GRIP_TOP = Vector((0.0, 0.375, -0.015))      # Blender 游戏帧（前 +Y、上 +Z）里的右手握把顶端
MUZZLE = Vector((0.0, 0.90, -0.05))
WING_HINGE = Vector((0.03, 0.70, 0.11))       # 右翼转轴点（左翼取 x 负）：翼块内上缘靠前
GOURD_HANG = Vector((0.0, 0.68, -0.035))      # 葫芦挂点：球顶（绳环下）
TEX_SIZE = 2048
GLOW_R, GLOW_G, GLOW_B = 0.92, 0.55, 0.42     # 自发光遮罩阈值（贴图 sRGB 值）

ARGS = sys.argv[sys.argv.index("--") + 1:]
if "--seg" not in ARGS:
    sys.exit("build_zhuque_rifle: 需要 --seg <拆件版 glb>（按 Tripo 拆件切活动件）")
SEG = ARGS[ARGS.index("--seg") + 1]
POS = [a for i, a in enumerate(ARGS) if a != "--seg" and (i == 0 or ARGS[i - 1] != "--seg")]
src, dst = POS[:2]
PREVIEW = POS[2] if len(POS) > 2 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
for o in list(bpy.context.scene.objects):
    if o is not obj:
        bpy.data.objects.remove(o, do_unlink=True)
me = obj.data

# 1. Tripo 坐标（Blender 导入后：喙 +Z、枪背 +Y、左侧 +X）→ Blender 游戏帧（喙 +Y、枪背 +Z、左侧 −X），缩放、平移到枪托底 y = 0
R = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
me.transform(R @ obj.matrix_world)
obj.matrix_world = Matrix.Identity(4)
co = np.array([v.co[:] for v in me.vertices]); lo, hi = co.min(0), co.max(0)
s = LENGTH / (hi[1] - lo[1])
TO_GAME = Matrix.Translation((-(lo[0] + hi[0]) / 2 * s, -lo[1] * s, 0)) @ Matrix.Scale(s, 4)
me.transform(TO_GAME)

ROLE_BODY, ROLE_GOURD, ROLE_WING_R, ROLE_WING_L = 0, 1, 2, 3


def role_of(lo, hi, c):
    """拆件版的一个部件归到哪一组（游戏帧：x 横向（左负）、y 向前（枪托 0 → 喙 0.95）、z 向上）"""
    if c[2] < -0.035 and 0.47 < c[1] < 0.80 and abs(c[0]) < 0.09:   # 挂在鸟头下的葫芦、绳、珠子、流苏
        # 换弹件只有葫芦球本体（球 + 箍在球腰上的细带：拆件 2 / 26 号）——11-29 用户：「换弹这个球不是单独做了部件拆分吗？
        # 为什么换弹还影响到了其他模型部分」。绕在球上方的珠串绳环、珠子、绳结、流苏留在枪上
        if c[2] < -0.09 and 0.60 < c[1] < 0.74 and hi[1] - lo[1] > 0.12:
            return ROLE_GOURD
        return ROLE_BODY
    # 贴在躯干两侧的翎羽块和翼前缘的金色人字甲片：整件在中线一侧（不跨中线）、离中线够远（|c.x| > 0.035：
    # 贴着枪芯的小金片 52 / 53 / 54 / 60 / 68 号留在枪身）、从机匣上方开始（lo.y > 0.38）、不越过鸟头（hi.y < 0.79）——
    # 11-29 用户：「枪械这一块不要泵动，只是翅膀部分泵动」，鸟头两侧的甲片不进翅膀组
    one_side = lo[0] > -0.005 or hi[0] < 0.005
    if one_side and abs(c[0]) > 0.035 and lo[1] > 0.38 and hi[1] < 0.79 and lo[2] > -0.06:
        return ROLE_WING_R if c[0] > 0 else ROLE_WING_L
    return ROLE_BODY


def label_faces_from_segmentation(path):
    """给原模型每个面写部件组标签（面属性 zq_role），返回各组面数"""
    from mathutils.kdtree import KDTree
    before = set(bpy.context.scene.objects)
    mats_before, imgs_before = set(bpy.data.materials), set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=path)
    parts = [o for o in bpy.context.scene.objects if o not in before and o.type == "MESH"]
    cents, roles = [], []
    for o in parts:
        pm = o.data
        pm.transform(TO_GAME @ R @ o.matrix_world)
        pco = np.array([v.co[:] for v in pm.vertices])
        r = role_of(pco.min(0), pco.max(0), pco.mean(0))
        for f in pm.polygons:
            cents.append(f.center[:]); roles.append(r)
    for o in [o for o in bpy.context.scene.objects if o not in before]:
        bpy.data.objects.remove(o, do_unlink=True)
    for m in set(bpy.data.materials) - mats_before:
        bpy.data.materials.remove(m)
    for im in set(bpy.data.images) - imgs_before:
        bpy.data.images.remove(im)
    kd = KDTree(len(cents))
    for i, c in enumerate(cents):
        kd.insert(c, i)
    kd.balance()
    attr = me.attributes.new("zq_role", "INT", "FACE")
    far = 0
    for f in me.polygons:
        _, i, d = kd.find(f.center)
        attr.data[f.index].value = roles[i]
        far += d > 1e-3
    counts = np.bincount([a.value for a in attr.data], minlength=4)
    print(f"segmentation labels: {len(parts)} parts, faces body/gourd/wing_r/wing_l = {counts.tolist()}, unmatched {far}")
    return counts


label_faces_from_segmentation(SEG)


def split(name, role):
    """把标签为 role 的面拆成新物体（返回新物体）"""
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.scene.objects:
        o.select_set(o is obj)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    layer = bm.faces.layers.int.get("zq_role")
    for f in bm.faces:
        f.select = f[layer] == role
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


# 2. 拆件
gourd = split("gourd", ROLE_GOURD)
wing_r = split("wing_r", ROLE_WING_R)
wing_l = split("wing_l", ROLE_WING_L)
obj.name = "body"
set_origin(gourd, GOURD_HANG)
set_origin(wing_r, WING_HINGE)
set_origin(wing_l, Vector((-WING_HINGE.x, WING_HINGE.y, WING_HINGE.z)))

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
    if PREVIEW:   # 第三个位置参数：把遮罩存一张预览图
        prev = bpy.data.images.new("glow_preview", w, h); prev.pixels[:] = em.ravel()
        prev.filepath_raw = PREVIEW; prev.file_format = "PNG"; prev.save()

for o in bpy.context.scene.objects:
    if o.type == "MESH" and "zq_role" in o.data.attributes:
        o.data.attributes.remove(o.data.attributes["zq_role"])   # 拆件标签只在切分时用，不进 GLB
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_apply=False,
                          export_image_format="JPEG", export_jpeg_quality=90, export_yup=True)
print("exported", dst)
